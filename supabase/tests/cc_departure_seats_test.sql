-- Tests for the seats of a departure against «Поехать с друзьями» —
-- supabase/migrations/20261126140000_cc_departure_seats.sql (docs/departures.md,
-- «Места»; health audit HA-0001).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_departure_seats_test.sql
--
-- On a database built from every migration (e2e/run.sh builds one). One
-- transaction, rolled back at the end. Each check prints «PASS …». Only this
-- migration runs here again: it is the newest that touches these triggers.

begin;

\ir ../migrations/20261126140000_cc_departure_seats.sql
\ir ../migrations/20261126140000_cc_departure_seats.sql

create function pg_temp.act_as(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', 'authenticated')::text end, true);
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

create function pg_temp.day(_n integer) returns date language sql as $$
  select (now() at time zone 'Asia/Bishkek')::date + _n
$$;

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;

-- Seats and people of a departure, as the organizer's cabinet counts them.
create function pg_temp.taken(_name text) returns integer language sql as $$
  select public._departure_taken((select id from ids where name = _name))
$$;

-- People: an organizer, a host, two friends of the host, a traveller.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-00000000ea01', 'org-seats@test.kg', now()),
  ('00000000-0000-4000-8000-00000000eb01', 'host-seats@test.kg', now()),
  ('00000000-0000-4000-8000-00000000eb02', 'friend1-seats@test.kg', now()),
  ('00000000-0000-4000-8000-00000000eb03', 'friend2-seats@test.kg', now()),
  ('00000000-0000-4000-8000-00000000eb04', 'other-seats@test.kg', now());
insert into public.organizer_profiles (id, user_id, display_name, type, phone)
values ('00000000-0000-4000-8000-00000000ec01', '00000000-0000-4000-8000-00000000ea01',
  'Места Трек', 'company', '+996 555 000 333');
insert into public.tours (id, organizer_id, slug, title, price_kgs, duration_hours, format, status,
  published_at, max_participants)
values ('00000000-0000-4000-8000-00000000ed01', '00000000-0000-4000-8000-00000000ec01',
  'seats-test', 'Поход на Сон-Куль', 5000, 48, 'group', 'published', now(), 10);

-- Three departures: 2 seats, 3 seats, 4 seats.
select pg_temp.act_as('00000000-0000-4000-8000-00000000ea01');
select public.organizer_add_departures('00000000-0000-4000-8000-00000000ed01', array[pg_temp.day(10)], 2);
select public.organizer_add_departures('00000000-0000-4000-8000-00000000ed01', array[pg_temp.day(17)], 3);
select public.organizer_add_departures('00000000-0000-4000-8000-00000000ed01', array[pg_temp.day(24)], 4);
select pg_temp.act_as_system();
insert into ids
select case d.seats when 2 then 'd2' when 3 then 'd3' else 'd4' end, d.id
from public.tour_departures d where d.tour_id = '00000000-0000-4000-8000-00000000ed01';

-- A friend comes into the host's trip by its link (invited by the host).
create function pg_temp.friend_joins(_trip text, _friend uuid) returns void language plpgsql as $$
begin
  perform pg_temp.act_as_system();
  insert into public.group_trip_members (trip_id, user_id, status, seats)
  values ((select id from ids where name = _trip), _friend, 'invited', 1);
  perform pg_temp.act_as(_friend);
  perform public.trip_link_join((select g.code from public.group_trips g
    where g.id = (select id from ids where name = _trip)));
end $$;

-- ---------- 1) a new booking: friends are added to its people ----------

-- The departure of 2 seats: the host and another traveller, one seat each.
select pg_temp.act_as('00000000-0000-4000-8000-00000000eb01');
insert into ids select 'b1', public.book_departure((select id from ids where name = 'd2'),
  'Айбек', '+996 700 111 222', null, 1, null);
select pg_temp.act_as('00000000-0000-4000-8000-00000000eb04');
insert into ids select 'b4', public.book_departure((select id from ids where name = 'd2'),
  'Бакыт', '+996 700 333 444', null, 1, null);
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.taken('d2') = 2, '1) the departure of 2 seats is full');

select pg_temp.act_as('00000000-0000-4000-8000-00000000eb01');
insert into ids select 'g1', (public.create_group_trip('00000000-0000-4000-8000-00000000ed01',
  null, null, null, (select id from ids where name = 'b1')) ->> 'id')::uuid;
select pg_temp.friend_joins('g1', '00000000-0000-4000-8000-00000000eb02');

select pg_temp.act_as('00000000-0000-4000-8000-00000000eb01');
select pg_temp.check_error(
  $$select public.send_trip_booking((select id from ids where name = 'g1'), 'Айбек', '+996 700 111 222')$$,
  'departure_full', '1) a friend does not get into a full departure through the trip');
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.taken('d2') = 2
  and (select participants_count = 1 from public.bookings where id = (select id from ids where name = 'b1')),
  '1) …and the booking keeps its one person');

-- The other traveller leaves: now the friend fits.
select pg_temp.act_as('00000000-0000-4000-8000-00000000eb04');
select public.change_booking_status((select id from ids where name = 'b4'), 'cancelled', 'Планы изменились');
select pg_temp.act_as('00000000-0000-4000-8000-00000000eb01');
select pg_temp.check(
  (public.send_trip_booking((select id from ids where name = 'g1'), 'Айбек', '+996 700 111 222')
    ->> 'people')::int = 2,
  '1) with a seat free the friend is added');
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.taken('d2') = 2
  and (select participants_count = 2 and departure_id = (select id from ids where name = 'd2')
       from public.bookings where id = (select id from ids where name = 'b1')),
  '1) two people of two seats, in the same booking on the departure');

-- A second friend is one too many.
select pg_temp.friend_joins('g1', '00000000-0000-4000-8000-00000000eb03');
select pg_temp.act_as('00000000-0000-4000-8000-00000000eb01');
select pg_temp.check_error(
  $$select public.send_trip_booking((select id from ids where name = 'g1'), 'Айбек', '+996 700 111 222')$$,
  'departure_full', '1) a third person does not fit into two seats');

-- ---------- 2) an accepted booking: friends go into «Дополнение к группе» ----------

-- The departure of 3 seats: the host books 2, the organizer accepts.
select pg_temp.act_as_system();
update public.bookings set status = 'cancelled' where id = (select id from ids where name = 'b1');
select pg_temp.act_as('00000000-0000-4000-8000-00000000eb01');
insert into ids select 'b2', public.book_departure((select id from ids where name = 'd3'),
  'Айбек', '+996 700 111 222', null, 2, null);
select pg_temp.act_as('00000000-0000-4000-8000-00000000ea01');
select public.change_booking_status((select id from ids where name = 'b2'), 'accepted');

select pg_temp.act_as('00000000-0000-4000-8000-00000000eb01');
insert into ids select 'g2', (public.create_group_trip('00000000-0000-4000-8000-00000000ed01',
  null, null, null, (select id from ids where name = 'b2')) ->> 'id')::uuid;
select pg_temp.friend_joins('g2', '00000000-0000-4000-8000-00000000eb02');
select pg_temp.act_as('00000000-0000-4000-8000-00000000eb01');
insert into ids select 'a2', (public.send_trip_booking((select id from ids where name = 'g2'),
  'Айбек', '+996 700 111 222') ->> 'booking_id')::uuid;
select pg_temp.act_as_system();
select pg_temp.check(
  (select b.id <> (select id from ids where name = 'b2') and b.status = 'new' and b.participants_count = 1
     and b.departure_id = (select id from ids where name = 'd3')
   from public.bookings b where b.id = (select id from ids where name = 'a2')),
  '2) the addition to an accepted booking is on the same departure');
select pg_temp.check(pg_temp.taken('d3') = 3, '2) …and its person is counted: 3 of 3');

-- A second friend: the addition would grow past the seats.
select pg_temp.friend_joins('g2', '00000000-0000-4000-8000-00000000eb03');
select pg_temp.act_as('00000000-0000-4000-8000-00000000eb01');
select pg_temp.check_error(
  $$select public.send_trip_booking((select id from ids where name = 'g2'), 'Айбек', '+996 700 111 222')$$,
  'departure_full', '2) the addition does not grow past the seats');
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.taken('d3') = 3, '2) still 3 of 3');

-- Cancelling the departure cancels the addition with the booking.
select pg_temp.act_as('00000000-0000-4000-8000-00000000ea01');
select public.organizer_cancel_departure((select id from ids where name = 'd3'), 'Перевал закрыт');
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from public.bookings b
    where b.id in (select id from ids where name in ('b2', 'a2')) and b.status in ('new', 'accepted')),
  '2) a cancelled departure leaves no booking of the trip open');

-- ---------- 3) what the rule does not touch ----------

-- A trip on its own date («Другая дата») has no departure and no seat count.
select pg_temp.act_as('00000000-0000-4000-8000-00000000eb04');
insert into ids select 'g3', (public.create_group_trip('00000000-0000-4000-8000-00000000ed01',
  pg_temp.day(40), 6, null, null) ->> 'id')::uuid;
select pg_temp.friend_joins('g3', '00000000-0000-4000-8000-00000000eb02');
select pg_temp.friend_joins('g3', '00000000-0000-4000-8000-00000000eb03');
select pg_temp.act_as('00000000-0000-4000-8000-00000000eb04');
insert into ids select 'b3', (public.send_trip_booking((select id from ids where name = 'g3'),
  'Бакыт', '+996 700 333 444') ->> 'booking_id')::uuid;
select pg_temp.act_as_system();
select pg_temp.check(
  (select b.participants_count = 3 and b.departure_id is null
   from public.bookings b where b.id = (select id from ids where name = 'b3')),
  '3) a trip on its own date: three people, no departure');

-- Fewer seats than people already there: the organizer's own decision stays
-- possible to undo — fewer people and a rejection are never refused.
select pg_temp.act_as('00000000-0000-4000-8000-00000000eb02');
insert into ids select 'b5', public.book_departure((select id from ids where name = 'd4'),
  'Нуриза', '+996 700 555 666', null, 4, null);
select pg_temp.act_as_system();
update public.tour_departures set seats = 2 where id = (select id from ids where name = 'd4');
update public.bookings set participants_count = 3 where id = (select id from ids where name = 'b5');
select pg_temp.check(pg_temp.taken('d4') = 3, '3) fewer people in a departure over its seats: allowed');
select pg_temp.check_error(
  $$update public.bookings set participants_count = 4 where id = (select id from ids where name = 'b5')$$,
  'departure_full', '3) more people there: refused');
select pg_temp.act_as('00000000-0000-4000-8000-00000000ea01');
select public.change_booking_status((select id from ids where name = 'b5'), 'accepted');
select pg_temp.act_as_system();
select pg_temp.check(
  (select status = 'accepted' from public.bookings where id = (select id from ids where name = 'b5')),
  '3) accepting a booking that already holds its seats: allowed');

-- ---------- 4) rights ----------

select pg_temp.check(
  not has_function_privilege('anon', 'public._bookings_departure_seats()', 'execute')
    and not has_function_privilege('authenticated', 'public._bookings_departure_seats()', 'execute'),
  '4) the trigger''s function is the server''s');

rollback;
