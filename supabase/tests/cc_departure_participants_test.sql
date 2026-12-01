-- Tests for the participants of a departure —
-- supabase/migrations/20261201170000_cc_departure_participants.sql
-- (docs/departures.md, «Участники выезда»; docs/improvement-plan.md, O1).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_departure_participants_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …». The
-- migration runs here twice more: applying it again is safe.

begin;

\ir ../migrations/20261201170000_cc_departure_participants.sql
\ir ../migrations/20261201170000_cc_departure_participants.sql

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

create function pg_temp.day(_n integer) returns date language sql as $$
  select (now() at time zone 'Asia/Bishkek')::date + _n
$$;

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated, anon;

-- Two organizers, three travellers, a group tour with a start point.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-0000000a1a01', 'org-part@test.kg', now()),
  ('00000000-0000-4000-8000-0000000a1a02', 'org2-part@test.kg', now()),
  ('00000000-0000-4000-8000-0000000a1b01', 'trav1-part@test.kg', now()),
  ('00000000-0000-4000-8000-0000000a1b02', 'trav2-part@test.kg', now()),
  ('00000000-0000-4000-8000-0000000a1b03', 'trav3-part@test.kg', now());
insert into public.organizer_profiles (id, user_id, display_name, type, phone) values
  ('00000000-0000-4000-8000-0000000a1c01', '00000000-0000-4000-8000-0000000a1a01',
    'Участники Трек', 'company', '+996 555 000 101'),
  ('00000000-0000-4000-8000-0000000a1c02', '00000000-0000-4000-8000-0000000a1a02',
    'Чужой Трек', 'company', '+996 555 000 102');
insert into public.tours (id, organizer_id, slug, title, price_kgs, duration_hours, format, status,
  published_at, max_participants, start_point)
values ('00000000-0000-4000-8000-0000000a1d01', '00000000-0000-4000-8000-0000000a1c01',
  'participants-test', 'Поход к Сон-Кулю', 5000, 48, 'group', 'published', now(), 10,
  'Бишкек, филармония');

select pg_temp.act_as('00000000-0000-4000-8000-0000000a1a01');
select public.organizer_add_departures('00000000-0000-4000-8000-0000000a1d01', array[pg_temp.day(3)], 10);
select pg_temp.act_as_system();
insert into ids select 'dep', d.id from public.tour_departures d
where d.tour_id = '00000000-0000-4000-8000-0000000a1d01';

-- Traveller 1: three people, accepted. Traveller 2: one, new. Traveller 3:
-- two, rejected — not on the list. Then traveller 3 books «Другая дата».
select pg_temp.act_as('00000000-0000-4000-8000-0000000a1b01');
insert into ids values ('b1', public.book_departure((select id from ids where name = 'dep'),
  'Айбек', '+996 700 111 222', 'aibek@test.kg', 3, 'Едем с детьми'));
select pg_temp.act_as('00000000-0000-4000-8000-0000000a1b02');
insert into ids values ('b2', public.book_departure((select id from ids where name = 'dep'),
  'Bob', '+996 700 333 444', null, 1, null));
select pg_temp.act_as('00000000-0000-4000-8000-0000000a1b03');
insert into ids values ('b3', public.book_departure((select id from ids where name = 'dep'),
  'Нурлан', '+996 700 555 666', null, 2, null));
select pg_temp.act_as('00000000-0000-4000-8000-0000000a1a01');
select public.change_booking_status((select id from ids where name = 'b1'), 'accepted', null);
select public.change_booking_status((select id from ids where name = 'b3'), 'rejected', 'Группа собрана');
select pg_temp.act_as('00000000-0000-4000-8000-0000000a1b03');
insert into ids values ('b4', public.create_booking('00000000-0000-4000-8000-0000000a1d01', 'Нурлан',
  '+996 700 555 666', null, pg_temp.day(5), 2, 'Другая дата'));
select pg_temp.act_as_system();
update public.bookings set language = 'en' where id = (select id from ids where name = 'b2');

-- ---------- 1) the owner sees the departure's list ----------
select pg_temp.act_as('00000000-0000-4000-8000-0000000a1a01');
create temp table list1 as
select public.organizer_departure_participants((select id from ids where name = 'dep')) as j;
select pg_temp.act_as_system();

select pg_temp.check((select j #>> '{tour,title}' from list1) = 'Поход к Сон-Кулю'
    and (select j #>> '{tour,start_point}' from list1) = 'Бишкек, филармония'
    and (select (j ->> 'date')::date from list1) = pg_temp.day(3)
    and (select (j #>> '{departure,seats}')::int from list1) = 10
    and (select (j #>> '{departure,taken}')::int from list1) = 4,
  '1) the header: tour, start point, date, seats taken (3 accepted + 1 new)');
select pg_temp.check((select jsonb_array_length(j -> 'accepted') from list1) = 1
    and (select j #>> '{accepted,0,contact_name}' from list1) = 'Айбек'
    and (select j #>> '{accepted,0,contact_phone}' from list1) = '+996 700 111 222'
    and (select j #>> '{accepted,0,contact_email}' from list1) = 'aibek@test.kg'
    and (select (j #>> '{accepted,0,participants_count}')::int from list1) = 3
    and (select j #>> '{accepted,0,comment}' from list1) = 'Едем с детьми'
    and (select j #> '{accepted,0,attendance}' from list1) = 'null'::jsonb,
  '1) confirmed: name, phone, email, people, comment, no mark yet');
select pg_temp.check((select jsonb_array_length(j -> 'new') from list1) = 1
    and (select j #>> '{new,0,contact_name}' from list1) = 'Bob'
    and (select j #>> '{new,0,language}' from list1) = 'en',
  '1) new requests apart, with their language');
select pg_temp.check((select (j ->> 'going')::int from list1) = 3
    and (select (j ->> 'waiting')::int from list1) = 1,
  '1) «едет 3 человека», one more waits for an answer; the rejected one is not counted');
select pg_temp.check((select (j ->> 'can_mark')::boolean from list1) = false,
  '1) the day has not come: no marks yet');
select pg_temp.check(not exists (select 1 from list1,
    jsonb_array_elements((j -> 'accepted') || (j -> 'new')) e
    where e ->> 'id' = (select id::text from ids where name = 'b4')),
  '1) a booking for another date is not on the departure''s list');

-- ---------- 2) a date without a departure ----------
select pg_temp.act_as('00000000-0000-4000-8000-0000000a1a01');
create temp table list2 as
select public.organizer_date_participants('00000000-0000-4000-8000-0000000a1d01', pg_temp.day(5)) as j;
select pg_temp.act_as_system();
select pg_temp.check((select j -> 'departure' from list2) = 'null'::jsonb
    and (select (j ->> 'date')::date from list2) = pg_temp.day(5)
    and (select jsonb_array_length(j -> 'new') from list2) = 1
    and (select j #>> '{new,0,contact_name}' from list2) = 'Нурлан'
    and (select jsonb_array_length(j -> 'accepted') from list2) = 0,
  '2) «Другая дата»: the bookings of that day by desired_date');

-- ---------- 3) nobody else sees the list ----------
select pg_temp.act_as('00000000-0000-4000-8000-0000000a1a02');
select pg_temp.check_error(
  $$select public.organizer_departure_participants((select id from ids where name = 'dep'))$$,
  'departure_not_found', '3) another organizer: no departure list');
select pg_temp.check_error(
  $$select public.organizer_date_participants('00000000-0000-4000-8000-0000000a1d01', pg_temp.day(5))$$,
  'tour_not_found', '3) another organizer: no date list');
select pg_temp.check_error(
  $$select public.organizer_mark_attendance((select id from ids where name = 'b1'), 'present')$$,
  'booking_not_found', '3) another organizer: no mark');
select pg_temp.act_as('00000000-0000-4000-8000-0000000a1b01');
select pg_temp.check_error(
  $$select public.organizer_departure_participants((select id from ids where name = 'dep'))$$,
  'departure_not_found', '3) the traveller: no departure list');
select pg_temp.check_error(
  $$select public.organizer_date_participants('00000000-0000-4000-8000-0000000a1d01', pg_temp.day(5))$$,
  'tour_not_found', '3) the traveller: no date list');
select pg_temp.check_error(
  $$select public.organizer_mark_attendance((select id from ids where name = 'b1'), 'present')$$,
  'booking_not_found', '3) the traveller cannot mark their own booking');
select pg_temp.act_as_anon();
select pg_temp.check_error(
  $$select public.organizer_departure_participants((select id from ids where name = 'dep'))$$,
  'permission denied', '3) a guest cannot call it');
select pg_temp.check_error(
  $$select public.organizer_mark_attendance((select id from ids where name = 'b1'), 'present')$$,
  'permission denied', '3) a guest cannot mark');
select pg_temp.act_as('00000000-0000-4000-8000-0000000a1b01');
select pg_temp.check_error($$select * from public.booking_attendance$$, 'permission denied',
  '3) the table is closed for the client');
select pg_temp.act_as_system();

-- ---------- 4) marks: before the day — an error ----------
select pg_temp.act_as('00000000-0000-4000-8000-0000000a1a01');
select pg_temp.check_error(
  $$select public.organizer_mark_attendance((select id from ids where name = 'b1'), 'present')$$,
  'attendance_too_early', '4) a mark before the day of the departure is an error');
select pg_temp.check_error(
  $$select public.organizer_mark_attendance((select id from ids where name = 'b2'), 'present')$$,
  'attendance_not_accepted', '4) a new request cannot be marked');
select pg_temp.check_error(
  $$select public.organizer_mark_attendance((select id from ids where name = 'b1'), 'maybe')$$,
  'attendance_invalid_status', '4) an unknown mark');
select pg_temp.act_as_system();
select pg_temp.check(not exists (select 1 from public.booking_attendance), '4) nothing written');

-- ---------- 5) on the day: marks ----------
-- The departure is today (as if the days had passed).
update public.tour_departures set starts_on = pg_temp.day(0) where id = (select id from ids where name = 'dep');
update public.bookings set desired_date = pg_temp.day(0)
where departure_id = (select id from ids where name = 'dep');

select pg_temp.act_as('00000000-0000-4000-8000-0000000a1a01');
select pg_temp.check(
  public.organizer_mark_attendance((select id from ids where name = 'b1'), 'present') ->> 'status' = 'present',
  '5) «Пришёл» on the day of the departure');
select pg_temp.act_as_system();
select pg_temp.check((select a.status = 'present' and a.marked_by = '00000000-0000-4000-8000-0000000a1a01'
    from public.booking_attendance a where a.booking_id = (select id from ids where name = 'b1')),
  '5) the mark is kept with who made it');

select pg_temp.act_as('00000000-0000-4000-8000-0000000a1a01');
create temp table list5 as
select public.organizer_departure_participants((select id from ids where name = 'dep')) as j;
select pg_temp.act_as_system();
select pg_temp.check((select (j ->> 'can_mark')::boolean from list5)
    and (select j #>> '{accepted,0,attendance}' from list5) = 'present'
    and (select j #>> '{accepted,0,marked_at}' from list5) is not null
    and (select (j ->> 'present')::int from list5) = 3,
  '5) the list shows the mark and «пришли: 3»');

select pg_temp.act_as('00000000-0000-4000-8000-0000000a1a01');
select public.organizer_mark_attendance((select id from ids where name = 'b1'), 'no_show');
select pg_temp.act_as_system();
select pg_temp.check((select count(*) = 1 and min(status) = 'no_show' from public.booking_attendance),
  '5) «Не пришёл» replaces the mark');

select pg_temp.act_as('00000000-0000-4000-8000-0000000a1a01');
select public.organizer_mark_attendance((select id from ids where name = 'b1'), null);
select pg_temp.act_as_system();
select pg_temp.check(not exists (select 1 from public.booking_attendance), '5) null takes the mark back');

-- A day later still works (completed bookings too).
update public.tour_departures set starts_on = pg_temp.day(-1) where id = (select id from ids where name = 'dep');
update public.bookings set desired_date = pg_temp.day(-1)
where departure_id = (select id from ids where name = 'dep');
select pg_temp.act_as('00000000-0000-4000-8000-0000000a1a01');
select public.change_booking_status((select id from ids where name = 'b1'), 'completed', null);
select pg_temp.check(
  public.organizer_mark_attendance((select id from ids where name = 'b1'), 'present') ->> 'status' = 'present',
  '5) a day later, a completed trip: still marked');
select pg_temp.check(
  jsonb_array_length(public.organizer_departure_participants((select id from ids where name = 'dep')) -> 'accepted') = 1,
  '5) a completed booking stays on the list of those who go');
select pg_temp.act_as_system();

-- ---------- 6) grants ----------
select pg_temp.check(not has_function_privilege('anon', f, 'execute')
    and has_function_privilege('authenticated', f, 'execute'),
  '6) ' || f || ': signed-in users only')
from unnest(array['public.organizer_departure_participants(uuid)',
  'public.organizer_date_participants(uuid, date)',
  'public.organizer_mark_attendance(uuid, text)']) f;
select pg_temp.check(not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('authenticated', f, 'execute'),
  '6) ' || f || ': nobody from the client')
from unnest(array['public._participants_lists(uuid, date, uuid)',
  'public._participants_tour(public.tours)']) f;
select pg_temp.check(
  (select relrowsecurity from pg_class where oid = 'public.booking_attendance'::regclass)
    and not has_table_privilege('authenticated', 'public.booking_attendance', 'select')
    and not has_table_privilege('anon', 'public.booking_attendance', 'select'),
  '6) booking_attendance: row level security on, no rights for the client');

rollback;
