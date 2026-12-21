-- Tests for «Паспорт путешественника» —
-- supabase/migrations/20261221100000_cc_passport.sql (docs/ios-passport.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_passport_test.sql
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

-- …01 the traveller, …02 the organizer, …03 another traveller.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7e000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
-- Places: …01 Сон-Куль and …02 Кочкор (Naryn), …03 Каракол (Issyk-Kul),
-- …04 a place in a region the battle does not know.
create function pg_temp.loc(_n integer) returns uuid language sql immutable as $$
  select ('7e400000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
-- Tours: …01 goes to Сон-Куль and Кочкор, …02 to Каракол, …03 to the unknown place.
create function pg_temp.tour(_n integer) returns uuid language sql immutable as $$
  select ('7e300000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.stamp(_p jsonb, _key text) returns jsonb language sql as $$
  select x from jsonb_array_elements(_p -> 'stamps') x where x ->> 'key' = _key $$;
create function pg_temp.keys(_p jsonb) returns text language sql as $$
  select coalesce(string_agg(x ->> 'name', ',' order by n), '')
  from jsonb_array_elements(_p -> 'stamps') with ordinality as t (x, n) $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'passport-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 3) n;
insert into public.regions (id, name_ru, name_en, slug) values
  ('7e500000-0000-4000-8000-000000000001', 'Нарын (тест)', 'Naryn (test)', 'passport-naryn'),
  ('7e500000-0000-4000-8000-000000000002', 'Иссык-Куль (тест)', 'Issyk-Kul (test)', 'passport-issyk-kul'),
  ('7e500000-0000-4000-8000-000000000003', 'Где-то', 'Somewhere', 'passport-somewhere');
update public.battle_regions set region_id = null
where region_id is not null and code in ('naryn', 'issyk_kul');
update public.battle_regions set region_id = '7e500000-0000-4000-8000-000000000001' where code = 'naryn';
update public.battle_regions set region_id = '7e500000-0000-4000-8000-000000000002' where code = 'issyk_kul';
insert into public.locations (id, region_id, name_ru, name_en, slug) values
  (pg_temp.loc(1), '7e500000-0000-4000-8000-000000000001', 'Сон-Куль', 'Son-Kul', 'passport-son-kul'),
  (pg_temp.loc(2), '7e500000-0000-4000-8000-000000000001', 'Кочкор', 'Kochkor', 'passport-kochkor'),
  (pg_temp.loc(3), '7e500000-0000-4000-8000-000000000002', 'Каракол', 'Karakol', 'passport-karakol'),
  (pg_temp.loc(4), '7e500000-0000-4000-8000-000000000003', 'Где-то', 'Somewhere', 'passport-somewhere');
insert into public.organizer_profiles (id, user_id, display_name, type)
values ('7e200000-0000-4000-8000-000000000002', pg_temp.u(2), 'Нарын Тур', 'company');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status) values
  (pg_temp.tour(1), '7e200000-0000-4000-8000-000000000002', 'passport-son-kul', 'Сон-Куль', 9000, 'published'),
  (pg_temp.tour(2), '7e200000-0000-4000-8000-000000000002', 'passport-karakol', 'Каракол', 7000, 'published'),
  (pg_temp.tour(3), '7e200000-0000-4000-8000-000000000002', 'passport-somewhere', 'Где-то', 5000, 'published');
insert into public.tour_locations (tour_id, location_id) values
  (pg_temp.tour(1), pg_temp.loc(1)), (pg_temp.tour(1), pg_temp.loc(2)),
  (pg_temp.tour(2), pg_temp.loc(3)), (pg_temp.tour(3), pg_temp.loc(4));
-- The traveller: Сон-Куль completed twice, Каракол only accepted (not yet
-- been), the unknown place completed. The other traveller: Каракол completed.
insert into public.bookings (tour_id, tourist_id, contact_name, contact_phone, desired_date, participants_count, status, status_changed_at)
values
  (pg_temp.tour(1), pg_temp.u(1), 'Айжан', '+996555000001', '2026-07-10', 1, 'completed', now()),
  (pg_temp.tour(1), pg_temp.u(1), 'Айжан', '+996555000001', '2026-08-20', 1, 'completed', now()),
  (pg_temp.tour(2), pg_temp.u(1), 'Айжан', '+996555000001', '2026-09-01', 1, 'accepted', now()),
  (pg_temp.tour(3), pg_temp.u(1), 'Айжан', '+996555000001', '2026-06-01', 1, 'completed', now()),
  (pg_temp.tour(2), pg_temp.u(3), 'Бакыт', '+996555000003', '2026-07-01', 1, 'completed', now());
-- Check-ins of the traveller: Сон-Куль again (approved, a lake), a peak typed
-- in by hand in Issyk-Kul (approved), and one still waiting.
insert into public.xp_claims (user_id, kind, location_id, place_text, region_code, hike_date, status) values
  (pg_temp.u(1), 'lake', pg_temp.loc(1), null, null, '2026-06-15', 'approved'),
  (pg_temp.u(1), 'peak', null, '  Пик Каракол  ', 'issyk_kul', '2026-09-05', 'approved'),
  (pg_temp.u(1), 'pass', pg_temp.loc(3), null, null, '2026-09-10', 'pending');

-- ====================================================================
-- 0) The migration and the rights
-- ====================================================================
select pg_temp.check(exists (select 1 from public.cc_migration_marks where name = '20261221100000_cc_passport'),
  '0) the migration''s mark');
select pg_temp.check(
  not has_function_privilege('anon', 'public.my_passport(text)', 'execute')
  and has_function_privilege('authenticated', 'public.my_passport(text)', 'execute'),
  '0) my_passport: signed-in only');

-- ====================================================================
-- 1) The stamps
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.keys(public.my_passport()) = 'Пик Каракол,Кочкор,Сон-Куль,Где-то',
  '1) one stamp a place, newest first; an accepted tour and a waiting check-in give none');
select pg_temp.check(
  (select s ->> 'region' = 'naryn' and s ->> 'first_at' = '2026-06-15'
      and (s ->> 'visits')::int = 3 and (s ->> 'tours')::int = 2 and (s ->> 'hikes')::int = 1
      and s ->> 'kind' = 'lake' and s ->> 'location_id' = pg_temp.loc(1)::text
   from pg_temp.stamp(public.my_passport(), 'loc:' || pg_temp.loc(1)) s),
  '1) Сон-Куль: two tours and a check-in are one stamp, from the first day, with the kind of the check-in');
select pg_temp.check(
  (select s ->> 'region' = 'naryn' and s -> 'kind' = 'null'::jsonb and (s ->> 'tours')::int = 2
   from pg_temp.stamp(public.my_passport(), 'loc:' || pg_temp.loc(2)) s),
  '1) Кочкор: a place of the same tour, no kind');
select pg_temp.check(
  (select s ->> 'name' = 'Пик Каракол' and s ->> 'region' = 'issyk_kul' and s -> 'location_id' = 'null'::jsonb
      and s ->> 'kind' = 'peak'
   from pg_temp.stamp(public.my_passport(), 'place:issyk_kul:пик каракол') s),
  '1) a check-in typed in by hand: its own stamp, trimmed, in the region it was sent with');
select pg_temp.check(
  (select s -> 'region' = 'null'::jsonb from pg_temp.stamp(public.my_passport(), 'loc:' || pg_temp.loc(4)) s),
  '1) a place outside the battle''s regions has a stamp and no region');
select pg_temp.check(pg_temp.keys(public.my_passport('en')) = 'Пик Каракол,Kochkor,Son-Kul,Somewhere',
  '1) the names in English; a typed-in place stays as typed');

-- ====================================================================
-- 2) The regions
-- ====================================================================
select pg_temp.check(
  (select string_agg(x ->> 'code' || ':' || (x ->> 'stamps'), ',' order by n)
   from jsonb_array_elements(public.my_passport() -> 'regions') with ordinality as t (x, n))
  = 'naryn:2,issyk_kul:1',
  '2) the regions with their stamps, in the order they were first visited');

-- ====================================================================
-- 3) Only one's own
-- ====================================================================
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.keys(public.my_passport()) = 'Каракол',
  '3) the other traveller sees only his own stamp');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.my_passport() = '{"stamps": [], "regions": []}'::jsonb,
  '3) someone who has been nowhere: an empty passport');
select pg_temp.owner();

rollback;
