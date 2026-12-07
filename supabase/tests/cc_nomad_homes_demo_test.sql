-- Tests for the demo homes of «Дом кочевника» —
-- supabase/migrations/20261207223200_cc_nomad_homes_demo.sql (docs/nomad-homes.md, «Демо-дома»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_nomad_homes_demo_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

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

-- …1 and …2 demo organizers, …3 a real organizer, …4 a traveller.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7a000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.o(_n integer) returns uuid language sql immutable as $$
  select ('7d000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;

delete from public.nomad_homes;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'nhd-' || n || '@test.kg',
  jsonb_build_object('name', (array['Демо один', 'Демо два', 'Настоящий', 'Турист'])[n]), now()
from generate_series(1, 4) n;
insert into public.organizer_profiles (id, user_id, display_name, type, created_at) values
  (pg_temp.o(1), pg_temp.u(1), 'Демо один', 'company', now() - interval '2 days'),
  (pg_temp.o(2), pg_temp.u(2), 'Демо два', 'company', now() - interval '1 day'),
  (pg_temp.o(3), pg_temp.u(3), 'Настоящий', 'individual', now());

-- Regions of the site, tied to the oblasts as the battle does.
insert into public.regions (id, name_ru, name_en, slug) values
  ('7b000000-0000-4000-8000-000000000001', 'Нарын (демо)', 'Naryn (demo)', 'nhd-naryn'),
  ('7b000000-0000-4000-8000-000000000002', 'Иссык-Куль (демо)', 'Issyk-Kul (demo)', 'nhd-issyk-kul'),
  ('7b000000-0000-4000-8000-000000000003', 'Джалал-Абад (демо)', 'Jalal-Abad (demo)', 'nhd-jalal-abad');
update public.battle_regions set region_id = null where code in ('naryn', 'issyk_kul', 'jalal_abad');
update public.battle_regions set region_id = '7b000000-0000-4000-8000-000000000001' where code = 'naryn';
update public.battle_regions set region_id = '7b000000-0000-4000-8000-000000000002' where code = 'issyk_kul';
insert into public.locations (id, region_id, slug, name_ru, name_en) values
  ('7c000000-0000-4000-8000-000000000001', '7b000000-0000-4000-8000-000000000001', 'nhd-son-kul', 'Озеро Сон-Куль',
    'Son-Kul lake');

-- ====================================================================
-- 1) No demo organizer: nothing is added
-- ====================================================================
\ir ../migrations/20261207223200_cc_nomad_homes_demo.sql
select pg_temp.check((select count(*) from public.nomad_homes) = 0, 'no demo organizers: no demo homes');

-- ====================================================================
-- 2) Demo organizers: the homes whose oblast is tied, by turns; again — nothing new
-- ====================================================================
update public.organizer_profiles set is_demo = true where id in (pg_temp.o(1), pg_temp.o(2));
\ir ../migrations/20261207223200_cc_nomad_homes_demo.sql

select pg_temp.check((select count(*) from public.nomad_homes) = 5,
  'five homes: the one in an untied oblast (Jalal-Abad) is skipped');
select pg_temp.check(not exists (select 1 from public.nomad_homes where slug = 'demo-arslanbob-walnut-cabin'),
  'Arslanbob skipped');
select pg_temp.check((select bool_and(is_sample and status = 'published' and is_active and slug like 'demo-%'
    and sort_order >= 1000 and description like 'Пример дома.%' and description_en like 'Sample home.%'
    and description_ky like 'Үйдүн үлгүсү.%' and title_en is not null and title_ky is not null
    and published_at is not null)
  from public.nomad_homes), 'every demo home: a published sample, in three languages');
select pg_temp.check((select organizer_id from public.nomad_homes where slug = 'demo-son-kul-yurt') = pg_temp.o(1)
  and (select organizer_id from public.nomad_homes where slug = 'demo-tash-rabat-yurt') = pg_temp.o(2)
  and (select organizer_id from public.nomad_homes where slug = 'demo-bokonbaev-eagle-yurt') = pg_temp.o(1),
  'the demo organizers by turns');
select pg_temp.check(not exists (select 1 from public.nomad_homes where organizer_id = pg_temp.o(3)),
  'a real organizer gets none');
select pg_temp.check((select location_id from public.nomad_homes where slug = 'demo-son-kul-yurt')
    = '7c000000-0000-4000-8000-000000000001'
  and (select location_id from public.nomad_homes where slug = 'demo-kochkor-shyrdak-house') is null,
  'the place from the reference when there is one');
select pg_temp.check((select photos from public.nomad_homes where slug = 'demo-son-kul-yurt')
    = array['/demo/homes/son-kul-1.jpg', '/demo/homes/son-kul-2.jpg'],
  'photos are files of the site');
select pg_temp.check((select season_months from public.nomad_homes where slug = 'demo-karakol-winter-house')
    = '{12,1,2,3}'::smallint[]
  and (select min_nights from public.nomad_homes where slug = 'demo-karakol-winter-house') = 2,
  'the winter house: December to March, two nights at least');
select pg_temp.check(not exists (select 1 from public.nomad_home_reviews), 'no made-up reviews');

\ir ../migrations/20261207223200_cc_nomad_homes_demo.sql
select pg_temp.check((select count(*) from public.nomad_homes) = 5, 'running it again adds nothing');

-- ====================================================================
-- 3) On the site: listed after the real homes, no requests
-- ====================================================================
update public.site_flags set audience = 'all', is_on = true where key = 'nomad_homes';
insert into public.nomad_homes (organizer_id, slug, kind, title, region_id, price_night, status, is_active,
    published_at)
values (pg_temp.o(3), 'nhd-real-home', 'guest_house', 'Настоящий дом', '7b000000-0000-4000-8000-000000000001',
  2000, 'published', true, now());

select pg_temp.act_as(null, 'anon');
select pg_temp.check((select (public.get_nomad_homes('ru') -> 'items' -> 0 ->> 'slug')) = 'nhd-real-home',
  'a real home comes first');
select pg_temp.check((select (public.get_nomad_homes('en') -> 'items' -> 1 ->> 'is_sample')::boolean
    and public.get_nomad_homes('en') -> 'items' -> 1 ->> 'title' = 'Yurt on the shore of Son-Kul'),
  'the samples after it, in the page''s language');
select pg_temp.check((public.get_nomad_home('demo-tash-rabat-yurt', 'ky') ->> 'title') = 'Таш-Рабаттын жанындагы боз үйлөр',
  'the page of a demo home');

select pg_temp.owner();
create temp table ids (name text primary key, id uuid);
grant select on ids to authenticated;
insert into ids select 'sample', id from public.nomad_homes where slug = 'demo-son-kul-yurt';
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error(
  $$select public.submit_home_request((select id from ids where name = 'sample'),
    (now() at time zone 'Asia/Bishkek')::date + 40, (now() at time zone 'Asia/Bishkek')::date + 42, 2,
    'Турист', '+996555000444', null, 'ru')$$,
  'homes_sample', 'no request for a demo home');
select pg_temp.owner();

select pg_temp.check((select name from public.cc_migration_marks
    where name = '20261207223200_cc_nomad_homes_demo') is not null, 'the migration''s mark');

rollback;
