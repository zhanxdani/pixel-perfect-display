-- Tests for «Другая дата» on the day of a departure —
-- supabase/migrations/20261126220000_cc_departure_custom_date.sql
-- (docs/departures.md, «Места»; health audit HA-0015).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_departure_custom_date_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …». Only
-- this migration runs here again: it is the newest that touches the trigger.

begin;

\ir ../migrations/20261126220000_cc_departure_custom_date.sql
\ir ../migrations/20261126220000_cc_departure_custom_date.sql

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

-- An organizer, six travellers (one booking a tour each), a group tour.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-00000000fa01', 'org-custom@test.kg', now()),
  ('00000000-0000-4000-8000-00000000fb01', 'trav1-custom@test.kg', now()),
  ('00000000-0000-4000-8000-00000000fb02', 'trav2-custom@test.kg', now()),
  ('00000000-0000-4000-8000-00000000fb03', 'trav3-custom@test.kg', now()),
  ('00000000-0000-4000-8000-00000000fb04', 'trav4-custom@test.kg', now()),
  ('00000000-0000-4000-8000-00000000fb05', 'trav5-custom@test.kg', now()),
  ('00000000-0000-4000-8000-00000000fb06', 'trav6-custom@test.kg', now());
insert into public.organizer_profiles (id, user_id, display_name, type, phone)
values ('00000000-0000-4000-8000-00000000fc01', '00000000-0000-4000-8000-00000000fa01',
  'Дата Трек', 'company', '+996 555 000 444');
insert into public.tours (id, organizer_id, slug, title, price_kgs, duration_hours, format, status,
  published_at, max_participants)
values ('00000000-0000-4000-8000-00000000fd01', '00000000-0000-4000-8000-00000000fc01',
  'custom-date-test', 'Поход к Ала-Куль', 5000, 48, 'group', 'published', now(), 10);

-- Departures: 2 seats, 3 seats, 4 seats, one closed, one cancelled.
select pg_temp.act_as('00000000-0000-4000-8000-00000000fa01');
select public.organizer_add_departures('00000000-0000-4000-8000-00000000fd01', array[pg_temp.day(10)], 2);
select public.organizer_add_departures('00000000-0000-4000-8000-00000000fd01', array[pg_temp.day(17)], 3);
select public.organizer_add_departures('00000000-0000-4000-8000-00000000fd01', array[pg_temp.day(24)], 4);
select public.organizer_add_departures('00000000-0000-4000-8000-00000000fd01', array[pg_temp.day(31)], 5);
select public.organizer_add_departures('00000000-0000-4000-8000-00000000fd01', array[pg_temp.day(38)], 5);
select pg_temp.act_as_system();
insert into ids
select 'd' || (d.starts_on - pg_temp.day(0)), d.id
from public.tour_departures d where d.tour_id = '00000000-0000-4000-8000-00000000fd01';
update public.tour_departures set status = 'closed' where id = (select id from ids where name = 'd31');
update public.tour_departures set status = 'cancelled' where id = (select id from ids where name = 'd38');

-- A booking for one's own date on the tour.
create function pg_temp.custom(_who uuid, _day integer, _people integer) returns uuid language plpgsql as $$
declare _id uuid;
begin
  perform pg_temp.act_as(_who);
  _id := public.create_booking('00000000-0000-4000-8000-00000000fd01', 'Турист', '+996 700 123 456',
    null, pg_temp.day(_day), _people, null);
  perform pg_temp.act_as_system();
  return _id;
end $$;
create function pg_temp.departure_of(_booking text) returns uuid language sql as $$
  select departure_id from public.bookings where id = (select id from ids where name = _booking)
$$;

-- ---------- 1) a full departure ----------
select pg_temp.act_as('00000000-0000-4000-8000-00000000fb01');
select public.book_departure((select id from ids where name = 'd10'), 'Айбек', '+996 700 111 222', null, 2, null);
select pg_temp.act_as_system();
select pg_temp.check_error(
  $$select pg_temp.custom('00000000-0000-4000-8000-00000000fb02', 10, 1)$$,
  'departure_full', '1) «Другая дата» on the day of a full departure: no seats');
select pg_temp.check(pg_temp.taken('d10') = 2
    and not exists (select 1 from public.bookings b
      where b.tour_id = '00000000-0000-4000-8000-00000000fd01' and b.desired_date = pg_temp.day(10)
        and b.tourist_id = '00000000-0000-4000-8000-00000000fb02'),
  '1) …and no booking for the sold day');

-- ---------- 2) a departure with seats ----------
insert into ids values ('c17', pg_temp.custom('00000000-0000-4000-8000-00000000fb02', 17, 2));
select pg_temp.check(pg_temp.departure_of('c17') = (select id from ids where name = 'd17')
    and pg_temp.taken('d17') = 2,
  '2) a booking for the day of a departure with seats is a booking on the departure');
select pg_temp.check_error(
  $$select pg_temp.custom('00000000-0000-4000-8000-00000000fb03', 17, 2)$$,
  'departure_not_enough_seats', '2) two more people into the one seat left: refused');
select pg_temp.check(
  (select (d -> 'seats_left')::int = 1
   from jsonb_array_elements(public.get_tour_departures('00000000-0000-4000-8000-00000000fd01') -> 'departures') d
   where d ->> 'id' = (select id::text from ids where name = 'd17')),
  '2) the tour page counts it: one seat left');

-- ---------- 3) a closed departure, a cancelled one, a day without one ----------
select pg_temp.check_error(
  $$select pg_temp.custom('00000000-0000-4000-8000-00000000fb03', 31, 1)$$,
  'departure_closed', '3) the day of a departure the organizer closed: refused');
insert into ids values ('c38', pg_temp.custom('00000000-0000-4000-8000-00000000fb03', 38, 1));
select pg_temp.check(pg_temp.departure_of('c38') is null,
  '3) the day of a cancelled departure: a booking for one''s own date, as before');
insert into ids values ('c12', pg_temp.custom('00000000-0000-4000-8000-00000000fb05', 12, 6));
select pg_temp.check(pg_temp.departure_of('c12') is null,
  '3) a day without a departure: as before, no seats counted');

-- ---------- 4) «Другая дата» off ----------
update public.tours set allow_custom_date = false where id = '00000000-0000-4000-8000-00000000fd01';
select pg_temp.check_error(
  $$select pg_temp.custom('00000000-0000-4000-8000-00000000fb04', 13, 1)$$,
  'custom_date_off', '4) «Другая дата» off: a day without a departure is refused, as before');
insert into ids values ('c24', pg_temp.custom('00000000-0000-4000-8000-00000000fb04', 24, 1));
select pg_temp.check(pg_temp.departure_of('c24') = (select id from ids where name = 'd24'),
  '4) …the day of a departure is a booking on it');
update public.tours set allow_custom_date = true where id = '00000000-0000-4000-8000-00000000fd01';

-- ---------- 5) a trip with friends for the day of a departure ----------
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

select pg_temp.act_as('00000000-0000-4000-8000-00000000fb06');
insert into ids select 'g24', (public.create_group_trip('00000000-0000-4000-8000-00000000fd01',
  pg_temp.day(24)) ->> 'id')::uuid;
select pg_temp.friend_joins('g24', '00000000-0000-4000-8000-00000000fb02');
select pg_temp.act_as('00000000-0000-4000-8000-00000000fb06');
select public.send_trip_booking((select id from ids where name = 'g24'), 'Бакыт', '+996 700 333 444');
select pg_temp.act_as_system();
select pg_temp.check(
  (select b.departure_id = (select id from ids where name = 'd24') and b.participants_count = 2
   from public.bookings b where b.group_trip_id = (select id from ids where name = 'g24'))
    and pg_temp.taken('d24') = 3,
  '5) a trip with friends for the day of a departure: its booking is on the departure, seats counted');

rollback;
