-- Tests for «Погода и сезон» —
-- supabase/migrations/20261202100000_cc_weather_season.sql (docs/weather.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_weather_season_test.sql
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

-- True when _sql fails with the error code _code («code: text») or the SQLSTATE _code.
create function pg_temp.fails(_sql text, _code text) returns boolean language plpgsql as $$
begin
  execute _sql;
  return false;
exception when others then
  return sqlerrm like _code || ':%' or sqlstate = _code;
end $$;

-- …01 an admin, …02 and …03 organizers, …04 a traveller.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7f000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.o(_n integer) returns uuid language sql immutable as $$
  select ('7f200000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.loc(_n integer) returns uuid language sql immutable as $$
  select ('7f400000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.tour(_n integer) returns uuid language sql immutable as $$
  select ('7f600000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'weather-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 4) n;
update public.profiles set is_admin = true where id = pg_temp.u(1);
insert into public.organizer_profiles (id, user_id, display_name, type) values
  (pg_temp.o(2), pg_temp.u(2), 'Сон-Куль Тур', 'company'),
  (pg_temp.o(3), pg_temp.u(3), 'Другой организатор', 'individual');
insert into public.regions (id, name_ru, name_en, slug) values
  ('7f300000-0000-4000-8000-000000000001', 'Нарынская область', 'Naryn', 'weather-test-naryn');
insert into public.locations (id, region_id, name_ru, name_en, slug) values
  (pg_temp.loc(1), '7f300000-0000-4000-8000-000000000001', 'Озеро', 'Lake', 'weather-test-lake'),
  (pg_temp.loc(2), '7f300000-0000-4000-8000-000000000001', 'Перевал', 'Pass', 'weather-test-pass');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status) values
  (pg_temp.tour(1), pg_temp.o(2), 'weather-test-tour', 'Тур на озеро', 5000, 'draft');

-- ====================================================================
-- 0) Columns, checks, rights
-- ====================================================================
select pg_temp.check(
  (select count(*) = 3 from information_schema.columns
   where table_schema = 'public' and table_name = 'locations'
     and column_name in ('lat', 'lng', 'altitude'))
  and (select data_type = 'ARRAY' from information_schema.columns
   where table_schema = 'public' and table_name = 'tours' and column_name = 'season_months'),
  '0) locations.lat, lng, altitude and tours.season_months are there');
select pg_temp.check(
  has_column_privilege('anon', 'public.locations', 'lat', 'select')
  and has_column_privilege('anon', 'public.tours', 'season_months', 'select')
  and not has_table_privilege('authenticated', 'public.locations', 'update'),
  '0) guests read the coordinates and the season, nobody writes them past the functions');
select pg_temp.check(
  not has_function_privilege('anon', 'public.admin_set_location_point(uuid, numeric, numeric, integer)', 'execute')
  and not has_function_privilege('anon', 'public.set_tour_season(uuid, integer[])', 'execute')
  and has_function_privilege('authenticated', 'public.admin_set_location_point(uuid, numeric, numeric, integer)', 'execute')
  and has_function_privilege('authenticated', 'public.set_tour_season(uuid, integer[])', 'execute'),
  '0) the functions are for the signed-in only');
select pg_temp.check(
  (select audience = 'off' from public.site_flags where key = 'weather_widget'),
  '0) the flag weather_widget is there and off');

-- The ranges: the table itself refuses what the form would.
select pg_temp.check(pg_temp.fails(
  format('update public.locations set lat = 91, lng = 75 where id = %L', pg_temp.loc(1)), '23514'),
  '0) latitude above 90 is refused');
select pg_temp.check(pg_temp.fails(
  format('update public.locations set lat = 41, lng = -181 where id = %L', pg_temp.loc(1)), '23514'),
  '0) longitude below -180 is refused');
select pg_temp.check(pg_temp.fails(
  format('update public.locations set lat = 41, lng = null where id = %L', pg_temp.loc(1)), '23514'),
  '0) one coordinate without the other is refused');
select pg_temp.check(pg_temp.fails(
  format('update public.locations set altitude = 3000 where id = %L', pg_temp.loc(1)), '23514'),
  '0) a height without coordinates is refused');
select pg_temp.check(pg_temp.fails(
  format('update public.locations set lat = 41, lng = 75, altitude = 9500 where id = %L', pg_temp.loc(1)), '23514'),
  '0) a height above 9000 m is refused');
select pg_temp.check(pg_temp.fails(
  format('update public.tours set season_months = ''{0,6}'' where id = %L', pg_temp.tour(1)), '23514')
  and pg_temp.fails(
  format('update public.tours set season_months = ''{}'' where id = %L', pg_temp.tour(1)), '23514'),
  '0) a month outside 1–12 and an empty season are refused');

-- ====================================================================
-- 1) The ram's points are filled by slug
-- ====================================================================
-- The migration's update, again on a place made after it (the seed of a
-- fresh database comes later): «ala-archa» gets the ram's point.
insert into public.locations (id, region_id, name_ru, name_en, slug) values
  (pg_temp.loc(3), '7f300000-0000-4000-8000-000000000001', 'Ала-Арча', 'Ala-Archa', 'ala-archa')
on conflict (slug) do nothing;
update public.locations set lat = null, lng = null, altitude = null where slug = 'ala-archa';
update public.locations l set lat = p.lat, lng = p.lng, altitude = p.altitude
from (values ('ala-archa', 42.56, 74.48, 2150)) as p(slug, lat, lng, altitude)
where l.slug = p.slug and l.lat is null;
select pg_temp.check(
  (select lat = 42.56 and lng = 74.48 and altitude = 2150 from public.locations where slug = 'ala-archa'),
  '1) ala-archa: 42.56, 74.48, 2150 m');

-- ====================================================================
-- 2) admin_set_location_point
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails(
  format('select public.admin_set_location_point(%L, 41.8, 75.1, 3000)', pg_temp.loc(1)), '42501'),
  '2) an organizer cannot set coordinates');

select pg_temp.act_as(pg_temp.u(1));
select public.admin_set_location_point(pg_temp.loc(1), 41.834567, 75.129, 3016);
select pg_temp.owner();
select pg_temp.check(
  (select lat = 41.83457 and lng = 75.129 and altitude = 3016 from public.locations where id = pg_temp.loc(1)),
  '2) the admin sets the point, rounded to 5 decimals');
select pg_temp.check(
  (select count(*) = 1 from public.admin_audit_log
   where action = 'location.update' and entity_id = pg_temp.loc(1)
     and admin_id = pg_temp.u(1) and new_value ->> 'altitude' = '3016'),
  '2) the change is in the audit log');

select pg_temp.act_as(pg_temp.u(1));
select public.admin_set_location_point(pg_temp.loc(1), 41.83457, 75.129, 3016);
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 1 from public.admin_audit_log
   where action = 'location.update' and entity_id = pg_temp.loc(1)),
  '2) the same point again is not logged twice');

select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.fails(
  format('select public.admin_set_location_point(%L, 95, 75, null)', pg_temp.loc(1)), 'location_invalid_point'),
  '2) latitude 95: location_invalid_point');
select pg_temp.check(pg_temp.fails(
  format('select public.admin_set_location_point(%L, 41, 190, null)', pg_temp.loc(1)), 'location_invalid_point'),
  '2) longitude 190: location_invalid_point');
select pg_temp.check(pg_temp.fails(
  format('select public.admin_set_location_point(%L, 41, null, null)', pg_temp.loc(1)), 'location_invalid_point'),
  '2) a latitude alone: location_invalid_point');
select pg_temp.check(pg_temp.fails(
  format('select public.admin_set_location_point(%L, null, null, 2000)', pg_temp.loc(1)), 'location_invalid_point'),
  '2) a height alone: location_invalid_point');
select pg_temp.check(pg_temp.fails(
  'select public.admin_set_location_point(''7f400000-0000-4000-8000-0000000000ff'', 41, 75, null)',
  'location_not_found'),
  '2) an unknown place: location_not_found');

select public.admin_set_location_point(pg_temp.loc(1), null, null, null);
select pg_temp.owner();
select pg_temp.check(
  (select lat is null and lng is null and altitude is null from public.locations where id = pg_temp.loc(1)),
  '2) null, null, null clears the point');

-- ====================================================================
-- 3) set_tour_season
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  public.set_tour_season(pg_temp.tour(1), array[9, 6, 7, 6, 8]) = array[6, 7, 8, 9],
  '3) the organizer sets the season: sorted, once each');
select pg_temp.owner();
select pg_temp.check(
  (select season_months = array[6, 7, 8, 9] from public.tours where id = pg_temp.tour(1)),
  '3) the season is saved on the tour');

select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails(
  format('select public.set_tour_season(%L, array[0, 5])', pg_temp.tour(1)), 'tour_invalid_season')
  and pg_temp.fails(
  format('select public.set_tour_season(%L, array[13])', pg_temp.tour(1)), 'tour_invalid_season')
  and pg_temp.fails(
  format('select public.set_tour_season(%L, array[5, null])', pg_temp.tour(1)), 'tour_invalid_season'),
  '3) 0, 13 and null months: tour_invalid_season');

select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.fails(
  format('select public.set_tour_season(%L, array[1])', pg_temp.tour(1)), 'tour_not_found'),
  '3) another organizer: tour_not_found');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.fails(
  format('select public.set_tour_season(%L, array[1])', pg_temp.tour(1)), 'organizer_required'),
  '3) a traveller: organizer_required');

select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  public.set_tour_season(pg_temp.tour(1), array[6, 7, 8, 9]) = array[6, 7, 8, 9],
  '3) the same season again: no error');
select pg_temp.check(public.set_tour_season(pg_temp.tour(1), '{}') is null,
  '3) an empty list clears the season');
select pg_temp.owner();
select pg_temp.check(
  (select season_months is null from public.tours where id = pg_temp.tour(1)),
  '3) the tour has no season of its own');

update public.profiles set status = 'blocked' where id = pg_temp.u(2);
select pg_temp.act_as(pg_temp.u(2));
-- my_organizer_id() is null for a blocked account: organizer_required comes first.
select pg_temp.check(
  pg_temp.fails(format('select public.set_tour_season(%L, array[1])', pg_temp.tour(1)), 'account_blocked')
  or pg_temp.fails(format('select public.set_tour_season(%L, array[1])', pg_temp.tour(1)), 'organizer_required'),
  '3) a blocked organizer cannot set the season');

select pg_temp.owner();
select pg_temp.check(
  exists (select 1 from public.cc_migration_marks where name = '20261202100000_cc_weather_season'),
  '4) the migration left its mark');

rollback;
