-- Tests for the ticket of a confirmed booking —
-- supabase/migrations/20261218150000_cc_wallet_tickets.sql (docs/ios-wallet.md;
-- docs/ios-native-plan.md, step 6).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_wallet_tickets_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if not coalesce(_ok, false) then
    raise exception 'FAIL %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.act_as(_uid uuid, _role text default 'authenticated') returns void language plpgsql as $$
begin
  perform set_config('role', _role, true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', _role)::text end, true);
end $$;

create function pg_temp.owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.fails(_sql text, _code text) returns boolean language plpgsql as $$
begin
  execute _sql;
  return false;
exception when others then
  return sqlerrm like _code || ':%' or sqlstate = _code;
end $$;

-- …01 the traveller, …02 the tour's organizer, …03 another organizer,
-- …04 another traveller, …05 an administrator.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7f000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
-- Bookings of the traveller: …11 accepted in 10 days, …12 new, …13 accepted
-- yesterday, …14 accepted a month ago, …15 cancelled; …16 the other traveller's.
create function pg_temp.b(_n integer) returns uuid language sql immutable as $$
  select ('7f100000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.tour() returns uuid language sql immutable as $$
  select '7f300000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.ids(_list jsonb) returns text language sql as $$
  select coalesce(string_agg(right(x ->> 'booking_id', 2), ',' order by n), '')
  from jsonb_array_elements(_list) with ordinality as t (x, n) $$;
create function pg_temp.today() returns date language sql stable as $$
  select (now() at time zone 'Asia/Bishkek')::date $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'wallet-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 5) n;
update public.profiles set is_admin = true where id = pg_temp.u(5);
insert into public.organizer_profiles (id, user_id, display_name, type, phone, whatsapp, telegram)
values
  ('7f200000-0000-4000-8000-000000000002', pg_temp.u(2), 'Ала-Арча Тур', 'company', ' +996555000002 ', '', 'alaarcha'),
  ('7f200000-0000-4000-8000-000000000003', pg_temp.u(3), 'Другой организатор', 'company', null, null, null);
insert into public.tours (id, organizer_id, slug, title, price_kgs, status, start_point, duration_hours)
values (pg_temp.tour(), '7f200000-0000-4000-8000-000000000002',
  'wallet-tour', 'Озеро Ала-Куль', 9000, 'published', '  Бишкек, Ала-Тоо  ', 10);
insert into public.tour_translations (tour_id, lang, title)
values (pg_temp.tour(), 'en', 'Ala-Kul Lake')
on conflict do nothing;
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, participants_count, status, status_changed_at)
values
  (pg_temp.b(11), pg_temp.tour(), pg_temp.u(1), 'Айжан', '+996555000001', pg_temp.today() + 10, 3, 'accepted', now()),
  (pg_temp.b(12), pg_temp.tour(), pg_temp.u(1), 'Айжан', '+996555000001', pg_temp.today() + 5, 1, 'new', now()),
  (pg_temp.b(13), pg_temp.tour(), pg_temp.u(1), 'Айжан', '+996555000001', pg_temp.today() - 1, 1, 'accepted', now()),
  (pg_temp.b(14), pg_temp.tour(), pg_temp.u(1), 'Айжан', '+996555000001', pg_temp.today() - 30, 1, 'accepted', now()),
  (pg_temp.b(15), pg_temp.tour(), pg_temp.u(1), 'Айжан', '+996555000001', pg_temp.today() + 7, 1, 'cancelled', now()),
  (pg_temp.b(16), pg_temp.tour(), pg_temp.u(4), 'Бакыт', '+996555000004', pg_temp.today() + 3, 2, 'accepted', now());

-- ====================================================================
-- 0) The migration and the rights
-- ====================================================================
select pg_temp.check(exists (select 1 from public.cc_migration_marks where name = '20261218150000_cc_wallet_tickets'),
  '0) the migration''s mark');
select pg_temp.check(
  not has_table_privilege('anon', 'public.tour_meeting', 'select')
  and not has_table_privilege('authenticated', 'public.tour_meeting', 'select')
  and not has_table_privilege('authenticated', 'public.tour_meeting', 'insert')
  and not has_table_privilege('authenticated', 'public.tour_meeting', 'update')
  and (select relrowsecurity from pg_class where oid = 'public.tour_meeting'::regclass),
  '0) tour_meeting: closed to the API');
select pg_temp.check(
  not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'),
  '0) ' || f || ': signed-in only')
from unnest(array['public.my_tour_tickets(text, uuid)', 'public.get_tour_meeting(uuid)',
  'public.set_tour_meeting(uuid, text, double precision, double precision, text)']) f;
select pg_temp.check(
  not has_function_privilege('authenticated', f, 'execute'), '0) ' || f || ': not for the API')
from unnest(array['public._tour_meeting_assert(uuid)', 'public._tour_meeting_json(uuid)']) f;

-- ====================================================================
-- 1) A ticket without the hour and the coordinates
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.ids(public.my_tour_tickets()) = '13,11',
  '1) the traveller''s accepted bookings from yesterday on, the nearest first; new, cancelled, '
  || 'long past and another person''s bookings are not tickets');
select pg_temp.check(
  (select x ->> 'reference' = '7F100000' and x ->> 'date' = (pg_temp.today() + 10)::text
      and (x ->> 'people')::int = 3 and x ->> 'traveller' = 'Айжан'
      and x -> 'tour' ->> 'slug' = 'wallet-tour' and x -> 'tour' ->> 'title' = 'Озеро Ала-Куль'
      and (x ->> 'duration_hours')::numeric = 10
      and x -> 'meeting' ->> 'place' = 'Бишкек, Ала-Тоо'
      and x -> 'meeting' -> 'time' = 'null'::jsonb and x -> 'meeting' -> 'starts_at' = 'null'::jsonb
      and x -> 'meeting' -> 'lat' = 'null'::jsonb and x -> 'meeting' ->> 'time_zone' = 'Asia/Bishkek'
      -- Midnight in Bishkek (UTC+6) is 18:00 UTC of the day before.
      and (x -> 'meeting' ->> 'day_starts_at')::timestamptz
        = ((pg_temp.today() + 9)::text || ' 18:00:00+00')::timestamptz
      and x -> 'ends_at' = 'null'::jsonb
      and x -> 'organizer' ->> 'name' = 'Ала-Арча Тур' and x -> 'organizer' ->> 'phone' = '+996555000002'
      and x -> 'organizer' -> 'whatsapp' = 'null'::jsonb and x -> 'organizer' ->> 'telegram' = 'alaarcha'
      and x ->> 'version' ~ '^[0-9]{8}T[0-9]{6}Z$'
   from jsonb_array_elements(public.my_tour_tickets(p_booking_id => pg_temp.b(11))) x),
  '1) one ticket: the reference, the date, the people, the tour, the place as text, the organizer''s '
  || 'contacts trimmed and empty ones null; no hour, no coordinates, no end');
select pg_temp.check(
  (select x -> 'tour' ->> 'title' = 'Ala-Kul Lake'
   from jsonb_array_elements(public.my_tour_tickets('en', pg_temp.b(11))) x),
  '1) the tour''s title in the traveller''s language');
select pg_temp.check(pg_temp.ids(public.my_tour_tickets(p_booking_id => pg_temp.b(14))) = '14',
  '1) a booking asked for by id is given whatever its date');
select pg_temp.check(
  public.my_tour_tickets(p_booking_id => pg_temp.b(12)) = '[]'::jsonb
  and public.my_tour_tickets(p_booking_id => pg_temp.b(15)) = '[]'::jsonb,
  '1) a new and a cancelled booking have no ticket');
select pg_temp.check(
  public.my_tour_tickets(p_booking_id => pg_temp.b(16)) = '[]'::jsonb
  and public.my_tour_tickets(p_booking_id => gen_random_uuid()) = '[]'::jsonb,
  '1) another person''s booking and a booking that does not exist answer alike: nothing');

select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.ids(public.my_tour_tickets()) = '16'
  and public.my_tour_tickets(p_booking_id => pg_temp.b(11)) = '[]'::jsonb,
  '1) the other traveller sees their own ticket and not this one');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.my_tour_tickets(p_booking_id => pg_temp.b(11)) = '[]'::jsonb,
  '1) the tour''s organizer has no ticket of the traveller''s booking');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.fails('select public.my_tour_tickets()', '42501'),
  '1) a guest is refused');

-- ====================================================================
-- 2) The organizer sets the hour and the place
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  public.get_tour_meeting(pg_temp.tour())
    = '{"time": null, "time_zone": "Asia/Bishkek", "lat": null, "lng": null}'::jsonb,
  '2) nothing is set at first');
select pg_temp.check(
  public.set_tour_meeting(pg_temp.tour(), ' 07:30 ', 42.8746, 74.5698)
    = '{"time": "07:30", "time_zone": "Asia/Bishkek", "lat": 42.8746, "lng": 74.5698}'::jsonb,
  '2) the organizer sets the hour and the coordinates; Bishkek time when no zone is given');
select pg_temp.check(public.get_tour_meeting(pg_temp.tour()) ->> 'time' = '07:30',
  '2) and reads them back');
select pg_temp.check(pg_temp.fails(
  format('select public.set_tour_meeting(%L, %L)', pg_temp.tour(), '7:30'), 'meeting_invalid_time')
  and pg_temp.fails(format('select public.set_tour_meeting(%L, %L)', pg_temp.tour(), '24:00'), 'meeting_invalid_time'),
  '2) the hour is HH:MM');
select pg_temp.check(pg_temp.fails(
  format('select public.set_tour_meeting(%L, null, 42.8)', pg_temp.tour()), 'meeting_invalid_place')
  and pg_temp.fails(format('select public.set_tour_meeting(%L, null, 91, 74)', pg_temp.tour()), 'meeting_invalid_place')
  and pg_temp.fails(format('select public.set_tour_meeting(%L, null, 42, 181)', pg_temp.tour()), 'meeting_invalid_place'),
  '2) both coordinates, inside the globe');
select pg_temp.check(pg_temp.fails(
  format('select public.set_tour_meeting(%L, %L, null, null, %L)', pg_temp.tour(), '07:30', 'Mars/Olympus'),
  'meeting_invalid_zone'),
  '2) an unknown time zone is refused');
select pg_temp.check(public.get_tour_meeting(pg_temp.tour()) ->> 'time' = '07:30',
  '2) a refused change leaves what was set');

select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  pg_temp.fails(format('select public.set_tour_meeting(%L, %L)', pg_temp.tour(), '09:00'), 'forbidden')
  and pg_temp.fails(format('select public.get_tour_meeting(%L)', pg_temp.tour()), 'forbidden'),
  '2) another organizer can neither set nor read it');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  pg_temp.fails(format('select public.set_tour_meeting(%L, %L)', pg_temp.tour(), '09:00'), 'forbidden'),
  '2) a traveller cannot set it');
select pg_temp.check(
  pg_temp.fails(format('select public.set_tour_meeting(%L, %L)', gen_random_uuid(), '09:00'), 'tour_not_found'),
  '2) a tour that does not exist');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(public.get_tour_meeting(pg_temp.tour()) ->> 'time' = '07:30',
  '2) an administrator reads it');

-- ====================================================================
-- 3) A ticket with the hour and the coordinates
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select x -> 'meeting' ->> 'time' = '07:30'
      and (x -> 'meeting' ->> 'lat')::float8 = 42.8746 and (x -> 'meeting' ->> 'lng')::float8 = 74.5698
      -- 07:30 in Bishkek (UTC+6) is 01:30 UTC; the tour lasts ten hours.
      and (x -> 'meeting' ->> 'starts_at')::timestamptz
        = ((pg_temp.today() + 10)::text || ' 01:30:00+00')::timestamptz
      and (x ->> 'ends_at')::timestamptz = ((pg_temp.today() + 10)::text || ' 11:30:00+00')::timestamptz
   from jsonb_array_elements(public.my_tour_tickets(p_booking_id => pg_temp.b(11))) x),
  '3) the ticket carries the hour, the moment it starts and ends, and the coordinates');

select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  public.set_tour_meeting(pg_temp.tour(), '09:00', null, null, 'Asia/Tokyo') ->> 'time_zone' = 'Asia/Tokyo',
  '3) a tour abroad keeps its own zone');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select (x -> 'meeting' ->> 'starts_at')::timestamptz
        = ((pg_temp.today() + 10)::text || ' 00:00:00+00')::timestamptz
      and x -> 'meeting' -> 'lat' = 'null'::jsonb
   from jsonb_array_elements(public.my_tour_tickets(p_booking_id => pg_temp.b(11))) x),
  '3) 09:00 in Tokyo is midnight UTC; the coordinates were taken away');

select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  public.set_tour_meeting(pg_temp.tour()) ->> 'time' is null,
  '3) setting nothing clears it');
select pg_temp.owner();
select pg_temp.check(not exists (select 1 from public.tour_meeting where tour_id = pg_temp.tour()),
  '3) the row is gone');

rollback;
