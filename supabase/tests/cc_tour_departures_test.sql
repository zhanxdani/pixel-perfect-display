-- Tests for departures and seats — supabase/migrations/20261126100000_cc_tour_departures.sql
-- (docs/departures.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_tour_departures_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …». It runs
-- on a database with every migration (scripts/sql-tests.sh) and does not
-- apply its migration again: a later one replaced parts of it.

begin;

create function pg_temp.act_as(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', 'authenticated')::text end, true);
end $$;

create function pg_temp.act_as_anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.act_as_system() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if _ok is distinct from true then
    raise exception 'FAIL: %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.check_error(_sql text, _code text, _name text) returns void
language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    if position(_code in sqlerrm) <> 1 then
      raise exception 'FAIL: % — unexpected error: %', _name, sqlerrm;
    end if;
    raise notice 'PASS % (%)', _name, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % — no error, expected «%»', _name, _code;
end $$;

-- The day after tomorrow and later in Bishkek: the departures' dates.
create function pg_temp.day(_n integer) returns date language sql as $$
  select (now() at time zone 'Asia/Bishkek')::date + _n
$$;

-- People: an organizer, three travellers (the third has the bot), a stranger.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-00000000da01', 'org-dep@test.kg', now()),
  ('00000000-0000-4000-8000-00000000db01', 'trav1-dep@test.kg', now()),
  ('00000000-0000-4000-8000-00000000db02', 'trav2-dep@test.kg', now()),
  ('00000000-0000-4000-8000-00000000db03', 'trav3-dep@test.kg', now()),
  ('00000000-0000-4000-8000-00000000db04', 'stranger-dep@test.kg', now());
update public.profiles set preferred_language = 'ky' where id = '00000000-0000-4000-8000-00000000db03';
insert into public.organizer_profiles (id, user_id, display_name, type, phone)
values ('00000000-0000-4000-8000-00000000dc01', '00000000-0000-4000-8000-00000000da01',
  'Выезды Трек', 'company', '+996 555 000 222');
insert into public.tours (id, organizer_id, slug, title, price_kgs, duration_hours, format, status,
  published_at, max_participants)
values
  ('00000000-0000-4000-8000-00000000dd01', '00000000-0000-4000-8000-00000000dc01',
    'departures-test', 'Поход к Ала-Кулю', 5000, 48, 'group', 'published', now(), 10),
  ('00000000-0000-4000-8000-00000000dd02', '00000000-0000-4000-8000-00000000dc01',
    'departures-private', 'Индивидуальный тур', 9000, 8, 'individual', 'published', now(), 4),
  ('00000000-0000-4000-8000-00000000dd03', '00000000-0000-4000-8000-00000000dc01',
    'departures-draft', 'Черновик', 3000, 8, 'group', 'draft', null, 10);
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message, notify_bookings, bot_blocked_at)
values ('00000000-0000-4000-8000-00000000db03', 991003, 991003, true, true, null);

-- ---------- 1) the organizer adds departures ----------

select pg_temp.act_as('00000000-0000-4000-8000-00000000da01');
select pg_temp.check(
  public.organizer_add_departures('00000000-0000-4000-8000-00000000dd01',
    array[pg_temp.day(10), pg_temp.day(17), pg_temp.day(10)], 4) = 2,
  '1) two dates added (the repeated one once)');
select pg_temp.check(
  public.organizer_add_departures('00000000-0000-4000-8000-00000000dd01',
    array[pg_temp.day(17), pg_temp.day(24), pg_temp.day(31)], 6) = 2,
  '1) a series: a date already there is skipped');
select pg_temp.check(
  (select (d ->> 'seats')::int from jsonb_array_elements(
     public.organizer_tour_departures('00000000-0000-4000-8000-00000000dd01') -> 'departures') d
   where (d ->> 'starts_on')::date = pg_temp.day(17)) = 4,
  '1) the skipped date keeps its seats');
select pg_temp.check_error(
  $$select public.organizer_add_departures('00000000-0000-4000-8000-00000000dd01', array[pg_temp.day(0)], 4)$$,
  'departure_invalid_dates', '1) not today');
select pg_temp.check_error(
  $$select public.organizer_add_departures('00000000-0000-4000-8000-00000000dd01', array[pg_temp.day(800)], 4)$$,
  'departure_invalid_dates', '1) not more than two years ahead');
select pg_temp.check_error(
  $$select public.organizer_add_departures('00000000-0000-4000-8000-00000000dd01', array[pg_temp.day(40)], 0)$$,
  'departure_invalid_seats', '1) seats from 1');
select pg_temp.check_error(
  $$select public.organizer_add_departures('00000000-0000-4000-8000-00000000dd02', array[pg_temp.day(40)], 4)$$,
  'departure_group_only', '1) an individual tour has no departures');
select pg_temp.check(
  public.organizer_add_departures('00000000-0000-4000-8000-00000000dd03', array[pg_temp.day(12)], 5) = 1,
  '1) a draft can get departures before it is published');

select pg_temp.act_as('00000000-0000-4000-8000-00000000db04');
select pg_temp.check_error(
  $$select public.organizer_add_departures('00000000-0000-4000-8000-00000000dd01', array[pg_temp.day(40)], 4)$$,
  'tour_not_found', '1) not someone else''s tour');
select pg_temp.check_error(
  $$select public.organizer_tour_departures('00000000-0000-4000-8000-00000000dd01')$$,
  'tour_not_found', '1) nor its list');

-- ---------- 2) the tour page ----------

select pg_temp.act_as_anon();
select pg_temp.check(
  (select jsonb_array_length(x -> 'departures') = 4 and (x ->> 'allow_custom_date')::boolean
      and (x -> 'departures' -> 0 ->> 'starts_on')::date = pg_temp.day(10)
      and (x -> 'departures' -> 0 ->> 'seats_left')::int = 4
      and x -> 'departures' -> 0 ->> 'status' = 'open'
      and not (x -> 'departures' -> 0 ->> 'waiting')::boolean
    from public.get_tour_departures('00000000-0000-4000-8000-00000000dd01') x),
  '2) a guest sees four departures, the nearest first, with seats left');
select pg_temp.check(
  jsonb_array_length(public.get_tour_departures('00000000-0000-4000-8000-00000000dd03') -> 'departures') = 0,
  '2) a draft shows none');
select pg_temp.check_error(
  $$select * from public.tour_departures$$, 'permission denied', '2) the table itself is closed to guests');

select pg_temp.act_as('00000000-0000-4000-8000-00000000db01');
select pg_temp.check_error(
  $$select * from public.tour_departures$$, 'permission denied', '2) …and to the signed in');
select pg_temp.check_error(
  $$select * from public.departure_waitlist$$, 'permission denied', '2) the waitlist too');

-- ---------- 3) booking a departure ----------

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;
select pg_temp.act_as_system();
insert into ids select 'd10', id from public.tour_departures
  where tour_id = '00000000-0000-4000-8000-00000000dd01' and starts_on = pg_temp.day(10);
insert into ids select 'd17', id from public.tour_departures
  where tour_id = '00000000-0000-4000-8000-00000000dd01' and starts_on = pg_temp.day(17);
insert into ids select 'd31', id from public.tour_departures
  where tour_id = '00000000-0000-4000-8000-00000000dd01' and starts_on = pg_temp.day(31);

select pg_temp.act_as('00000000-0000-4000-8000-00000000db01');
insert into ids select 'b1', public.book_departure((select id from ids where name = 'd10'),
  'Айгуль', '+996 700 111 222', null, 3, 'Нас трое');
select pg_temp.act_as_system();
select pg_temp.check(
  (select b.departure_id = (select id from ids where name = 'd10') and b.desired_date = pg_temp.day(10)
      and b.status = 'new' and b.participants_count = 3
    from public.bookings b where b.id = (select id from ids where name = 'b1')),
  '3) the booking: the departure, its date, new');
select pg_temp.check(
  exists (select 1 from public.booking_emails e
    where e.dedupe_key = 'booking_new:' || (select id from ids where name = 'b1')),
  '3) the organizer is told as for any booking');
select pg_temp.check(current_setting('tourricon.departure', true) = '',
  '3) the departure does not stick to later inserts');

select pg_temp.act_as('00000000-0000-4000-8000-00000000db02');
select pg_temp.check(
  (select (d ->> 'seats_left')::int = 1 from jsonb_array_elements(
     public.get_tour_departures('00000000-0000-4000-8000-00000000dd01') -> 'departures') d
   where d ->> 'id' = (select id::text from ids where name = 'd10')),
  '3) one seat left');
select pg_temp.check_error(
  $$select public.book_departure((select id from ids where name = 'd10'), 'Бакыт', '+996 700 333 444', null, 2, null)$$,
  'departure_not_enough_seats', '3) two people do not fit into one seat');
insert into ids select 'b2', public.book_departure((select id from ids where name = 'd10'),
  'Бакыт', '+996 700 333 444', null, 1, null);
select pg_temp.check(
  (select d ->> 'status' = 'full' and (d ->> 'seats_left')::int = 0 from jsonb_array_elements(
     public.get_tour_departures('00000000-0000-4000-8000-00000000dd01') -> 'departures') d
   where d ->> 'id' = (select id::text from ids where name = 'd10')),
  '3) full');

select pg_temp.act_as('00000000-0000-4000-8000-00000000db03');
select pg_temp.check_error(
  $$select public.book_departure((select id from ids where name = 'd10'), 'Нуриза', '+996 700 555 666', null, 1, null)$$,
  'departure_full', '3) a full departure takes nobody');

select pg_temp.act_as('00000000-0000-4000-8000-00000000da01');
select pg_temp.check_error(
  $$select public.book_departure((select id from ids where name = 'd17'), 'Сам', '+996 700 000 000', null, 1, null)$$,
  'own_tour_booking', '3) not on one''s own tour');

-- ---------- 4) the waitlist and «Освободилось место» ----------

select pg_temp.act_as('00000000-0000-4000-8000-00000000db03');
select pg_temp.check(public.set_departure_waitlist((select id from ids where name = 'd10'), true),
  '4) the third traveller waits for a seat');
select pg_temp.check(
  (select (d ->> 'waiting')::boolean from jsonb_array_elements(
     public.get_tour_departures('00000000-0000-4000-8000-00000000dd01') -> 'departures') d
   where d ->> 'id' = (select id::text from ids where name = 'd10')),
  '4) the page knows they wait');

-- The organizer turns the second traveller down: their seat is free again.
select pg_temp.act_as('00000000-0000-4000-8000-00000000da01');
select public.change_booking_status((select id from ids where name = 'b2'), 'rejected', 'Группа собрана');
select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) = 1 from public.social_notifications n
   where n.recipient_id = '00000000-0000-4000-8000-00000000db03' and n.kind = 'seat_free'
     and n.tour_id = '00000000-0000-4000-8000-00000000dd01'
     and n.data ->> 'departure_id' = (select id::text from ids where name = 'd10')
     and (n.data ->> 'seats_left')::int = 1),
  '4) the bell: a seat is free');
select pg_temp.check(
  (select count(*) = 1 from public.telegram_notifications m
   where m.kind = 'seat_free' and m.chat_id = 991003 and m.lang = 'ky'
     and m.data ->> 'tour_slug' = 'departures-test'
     and m.data ->> 'departure_id' = (select id::text from ids where name = 'd10')),
  '4) Telegram, in the traveller''s language');
select pg_temp.check(
  (select count(*) = 0 from public.social_notifications n
   where n.kind = 'seat_free' and n.recipient_id <> '00000000-0000-4000-8000-00000000db03'),
  '4) nobody else is told');

-- Another seat frees within six hours: no second message.
select pg_temp.act_as('00000000-0000-4000-8000-00000000db01');
select public.change_booking_status((select id from ids where name = 'b1'), 'cancelled', 'Не получается');
select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) = 1 from public.social_notifications n where n.kind = 'seat_free'),
  '4) at most once in six hours');

-- The old telegram-notify does not get seat_free; the new one does.
select pg_temp.check(
  (select count(*) from jsonb_array_elements(public.telegram_notifications_claim(100, true, true, true)) j
   where j ->> 'kind' = 'seat_free') = 0,
  '4) the claim without p_seat_free leaves it');
select pg_temp.check(
  (select count(*) from jsonb_array_elements(public.telegram_notifications_claim(100, true, true, true, true)) j
   where j ->> 'kind' = 'seat_free') = 1,
  '4) …with it, hands it out');
select pg_temp.check(
  not has_function_privilege('authenticated', 'public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean)', 'execute')
    and has_function_privilege('service_role', 'public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean)', 'execute'),
  '4) the claim: service_role only');

-- Booking the departure takes the person off the waitlist.
select pg_temp.act_as('00000000-0000-4000-8000-00000000db03');
insert into ids select 'b3', public.book_departure((select id from ids where name = 'd10'),
  'Нуриза', '+996 700 555 666', null, 2, null);
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from public.departure_waitlist w where w.user_id = '00000000-0000-4000-8000-00000000db03'),
  '4) booked — off the waitlist');

-- ---------- 5) seats and closing the booking ----------

select pg_temp.act_as('00000000-0000-4000-8000-00000000da01');
select pg_temp.check_error(
  $$select public.organizer_update_departure((select id from ids where name = 'd10'), 1, null)$$,
  'departure_seats_below_taken', '5) not fewer seats than people booked');
select public.organizer_update_departure((select id from ids where name = 'd10'), 8, 'closed');
select pg_temp.check(
  (select d ->> 'status' = 'closed' and (d ->> 'seats')::int = 8 and (d ->> 'taken')::int = 2
     and (d ->> 'new_count')::int = 1
   from jsonb_array_elements(public.organizer_tour_departures('00000000-0000-4000-8000-00000000dd01') -> 'departures') d
   where d ->> 'id' = (select id::text from ids where name = 'd10')),
  '5) the cabinet: 8 seats, 2 taken, one new booking, closed');
select pg_temp.act_as('00000000-0000-4000-8000-00000000db02');
select pg_temp.check_error(
  $$select public.book_departure((select id from ids where name = 'd10'), 'Бакыт', '+996 700 333 444', null, 1, null)$$,
  'departure_closed', '5) a closed departure takes nobody');
select pg_temp.check(
  (select d ->> 'status' = 'closed' from jsonb_array_elements(
     public.get_tour_departures('00000000-0000-4000-8000-00000000dd01') -> 'departures') d
   where d ->> 'id' = (select id::text from ids where name = 'd10')),
  '5) the page says closed');

-- ---------- 6) «Другая дата» off ----------

select pg_temp.act_as('00000000-0000-4000-8000-00000000da01');
select pg_temp.check(not public.set_tour_allow_custom_date('00000000-0000-4000-8000-00000000dd01', false),
  '6) the organizer turns «Другая дата» off');
select pg_temp.act_as('00000000-0000-4000-8000-00000000db02');
select pg_temp.check_error(
  $$select public.create_booking('00000000-0000-4000-8000-00000000dd01', 'Бакыт', '+996 700 333 444', null,
      pg_temp.day(20), 1, null)$$,
  'custom_date_off', '6) a booking for one''s own date is refused');
insert into ids select 'b4', public.book_departure((select id from ids where name = 'd17'),
  'Бакыт', '+996 700 333 444', null, 2, null);
select pg_temp.check((select id from ids where name = 'b4') is not null, '6) a departure is still bookable');
select pg_temp.act_as_system();
select pg_temp.check_error(
  $$insert into public.group_trips (code, tour_id, host_id, desired_date, seats)
    values ('aaaaaaaaaaaaaaaaaaaa', '00000000-0000-4000-8000-00000000dd01',
      '00000000-0000-4000-8000-00000000db04', pg_temp.day(20), 3)$$,
  'custom_date_off', '6) a trip with friends for one''s own date too');
select pg_temp.act_as('00000000-0000-4000-8000-00000000db04');
select pg_temp.check(
  public.create_booking('00000000-0000-4000-8000-00000000dd02', 'Чужой', '+996 700 999 999', null,
    pg_temp.day(20), 1, null) is not null,
  '6) individual tours are not touched');
select pg_temp.act_as_anon();
select pg_temp.check(
  not (public.get_tour_departures('00000000-0000-4000-8000-00000000dd01') ->> 'allow_custom_date')::boolean,
  '6) the page knows');

-- ---------- 7) cancelling a departure ----------

select pg_temp.act_as('00000000-0000-4000-8000-00000000da01');
-- The d10 booking is accepted first: a cancellation then cancels it.
select public.change_booking_status((select id from ids where name = 'b3'), 'accepted', null);
select pg_temp.check_error(
  $$select public.organizer_cancel_departure((select id from ids where name = 'd10'), null)$$,
  'departure_reason_required', '7) bookings on it: a reason is needed');
select pg_temp.check(
  public.organizer_cancel_departure((select id from ids where name = 'd10'), 'Перевал закрыт') = 1,
  '7) one booking cancelled');
select pg_temp.act_as_system();
select pg_temp.check(
  (select b.status = 'cancelled' and b.cancel_reason = 'Перевал закрыт'
   from public.bookings b where b.id = (select id from ids where name = 'b3')),
  '7) the accepted booking is cancelled with the reason');
select pg_temp.check(
  (select d.status = 'cancelled' from public.tour_departures d where d.id = (select id from ids where name = 'd10')),
  '7) the departure stays, cancelled');
select pg_temp.check(
  (select count(*) = 1 from public.social_notifications n where n.kind = 'seat_free'),
  '7) a cancelled departure tells the waitlist nothing');

select pg_temp.act_as('00000000-0000-4000-8000-00000000da01');
-- d17 has a new booking (b4): it is turned down.
select pg_temp.check(
  public.organizer_cancel_departure((select id from ids where name = 'd17'), 'Мало людей') = 1,
  '7) a new booking is turned down');
select pg_temp.act_as_system();
select pg_temp.check(
  (select b.status = 'rejected' from public.bookings b where b.id = (select id from ids where name = 'b4')),
  '7) …rejected');
select pg_temp.act_as('00000000-0000-4000-8000-00000000da01');
select pg_temp.check(
  public.organizer_cancel_departure((select id from ids where name = 'd31'), null) = 0,
  '7) no bookings: no reason needed');
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from public.tour_departures d
    where d.tour_id = '00000000-0000-4000-8000-00000000dd01' and d.starts_on = pg_temp.day(31)),
  '7) …and the date is simply removed');
select pg_temp.act_as_anon();
select pg_temp.check(
  (select array_agg((d ->> 'starts_on')::date) = array[pg_temp.day(24)]
   from jsonb_array_elements(public.get_tour_departures('00000000-0000-4000-8000-00000000dd01') -> 'departures') d),
  '7) the page shows the one departure left');

-- ---------- 8) rights ----------

select pg_temp.check(
  has_function_privilege('anon', 'public.get_tour_departures(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.book_departure(uuid, text, text, text, integer, text)', 'execute')
    and not has_function_privilege('anon', 'public.organizer_add_departures(uuid, date[], integer)', 'execute')
    and not has_function_privilege('anon', 'public.set_departure_waitlist(uuid, boolean)', 'execute'),
  '8) guests: only the list');
select pg_temp.check(
  not has_function_privilege('authenticated', 'public._departure_seat_free(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public._departure_taken(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public._own_tour(uuid)', 'execute'),
  '8) the helpers are the server''s');

rollback;
