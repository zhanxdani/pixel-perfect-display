-- Tests for the countries' own tiles in «Подборки за границей» —
-- supabase/migrations/20261114170000_cc_world_country_collections.sql
-- (docs/world-tours.md, «Главная»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_world_country_collections_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …». The
-- migration runs here (twice). Tours of the database itself may be there: the
-- checks look at the countries of this test (Япония, Испания, Мексика, Перу)
-- and at the order of this test's tiles.

begin;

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

\ir ../migrations/20261114170000_cc_world_country_collections.sql
\ir ../migrations/20261114170000_cc_world_country_collections.sql

-- The tiles of the page in this language.
create function pg_temp.tiles(_lang text default 'ru') returns setof jsonb language sql as $$
  select x from jsonb_array_elements(public.get_world_collections(_lang)) x
$$;
create function pg_temp.tile(_id text, _lang text default 'ru') returns jsonb language sql as $$
  select x from pg_temp.tiles(_lang) x where x ->> 'id' = _id
$$;
-- The ids of this test's tiles, in the page's order.
create function pg_temp.order_of() returns jsonb language sql as $$
  select coalesce(jsonb_agg(x ->> 'id' order by n), '[]'::jsonb)
  from jsonb_array_elements(public.get_world_collections('ru')) with ordinality as e(x, n)
  where x ->> 'id' in ('country-jp', 'country-es')
     or x ->> 'name' like 'Тест подборка%'
$$;

-- ---------- fixtures ----------
insert into public.categories (name_ru, name_en, slug, sort_order, is_active)
select 'Вокруг света', 'Around the world', 'type-agencies', 130, true
where not exists (select 1 from public.categories where slug = 'type-agencies');

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('ac000000-0000-0000-0000-000000000001', 'wcc-organizer@test.kg', '{"name": "Турфирма"}', now());
insert into public.organizer_profiles (id, user_id, display_name) values
  ('ac300000-0000-0000-0000-000000000001', 'ac000000-0000-0000-0000-000000000001', 'Мир за окном');

-- jp_es: Япония and Испания, rated 5, with a photo; jp: Япония only, rated 4;
-- mx_draft: a draft to Мексика; pe_local: a published tour to Перу of
-- another type (not «Вокруг света»).
create function pg_temp.tour(_key text, _status text, _rating numeric, _world boolean, _countries text[])
returns void language plpgsql as $$
declare
  _id uuid := gen_random_uuid();
begin
  insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
    duration_hours, max_participants, format, status, published_at, average_rating)
  values (_id, 'ac300000-0000-0000-0000-000000000001', 'wcc-' || _key, 'Тур ' || _key, 'Коротко', 'Подробно',
    90000, 168, 15, 'group', _status, case when _status = 'published' then now() end, _rating);
  insert into public.tour_media (tour_id, url, is_cover, sort_order)
  values (_id, 'https://x.test/' || _key || '.webp', true, 0);
  insert into public.tour_categories (tour_id, category_id)
  select _id, c.id from public.categories c
  where c.slug = case when _world then 'type-agencies' else (
    select slug from public.categories where slug <> 'type-agencies' and is_active order by sort_order limit 1) end;
  insert into public.tour_stops (tour_id, position, country_code)
  select _id, n, c from unnest(_countries) with ordinality as u(c, n);
end $$;

select pg_temp.tour('jp_es', 'published', 5, true, array['JP', 'ES']);
select pg_temp.tour('jp', 'published', 4, true, array['JP']);
select pg_temp.tour('mx_draft', 'draft', 0, true, array['MX']);
select pg_temp.tour('pe_local', 'published', 0, false, array['PE']);

-- ---------- 1) a country without a collection gets a tile ----------
select pg_temp.act_as_anon();
select pg_temp.check(
  pg_temp.tile('country-jp') ->> 'name' = 'Япония'
    and pg_temp.tile('country-jp') ->> 'emoji' = '🇯🇵'
    and pg_temp.tile('country-jp') -> 'countries' = '["JP"]'::jsonb
    and pg_temp.tile('country-jp') -> 'continents' = '[]'::jsonb
    and pg_temp.tile('country-jp') -> 'activities' = '[]'::jsonb
    and pg_temp.tile('country-jp') ->> 'flight' = 'false'
    and pg_temp.tile('country-jp') ->> 'all_inclusive' = 'false'
    and (pg_temp.tile('country-jp') ->> 'tours_count')::int = 2
    and pg_temp.tile('country-jp') ->> 'cover_url' = 'https://x.test/jp_es.webp'
    and (pg_temp.tile('country-jp') ->> 'category_id')::uuid
      = (select id from public.categories where slug = 'type-agencies'),
  '1) a country of a published tour abroad: flag, name, its tours, the best tour''s photo, the link');
select pg_temp.check(
  (pg_temp.tile('country-es') ->> 'tours_count')::int = 1
    and pg_temp.tile('country-es') ->> 'emoji' = '🇪🇸',
  '1) every country of the route gets one');
select pg_temp.check(
  pg_temp.tile('country-mx') is null and pg_temp.tile('country-pe') is null,
  '1) not a draft''s country nor a country of a tour of another type');
select pg_temp.check(
  pg_temp.tile('country-jp', 'en') ->> 'name' = 'Japan'
    and pg_temp.tile('country-jp', 'ky') ->> 'name' = 'Жапония',
  '1) the name in the page''s language');
select pg_temp.check(pg_temp.order_of() = '["country-jp", "country-es"]'::jsonb,
  '1) the most tours first');

-- ---------- 2) a moderator's collection that is shown takes the country ----------
select pg_temp.act_as_system();
insert into public.tour_collections (name_ru, countries, sort_order)
values ('Тест подборка Япония', array['JP'], 5);
select pg_temp.act_as_anon();
select pg_temp.check(
  pg_temp.tile('country-jp') is null
    and (select count(*) from pg_temp.tiles() x where x ->> 'name' = 'Тест подборка Япония') = 1
    and pg_temp.tile('country-es') is not null,
  '2) a country of a shown collection has no tile of its own; the others keep theirs');
select pg_temp.check(
  pg_temp.order_of() ->> 0 like 'country-%' is false
    and pg_temp.order_of() ->> 1 = 'country-es',
  '2) the moderator''s collections come first');
select pg_temp.check(
  (select bool_and(n_country > n_manual)
   from (select
     (select max(n) from jsonb_array_elements(public.get_world_collections('ru')) with ordinality e(x, n)
       where x ->> 'id' not like 'country-%') as n_manual,
     (select min(n) from jsonb_array_elements(public.get_world_collections('ru')) with ordinality e(x, n)
       where x ->> 'id' like 'country-%') as n_country) s
   where n_manual is not null and n_country is not null) is not false,
  '2) every country tile after every collection');

-- ---------- 3) a collection that is not shown does not ----------
select pg_temp.act_as_system();
update public.tour_collections set flight = true where name_ru = 'Тест подборка Япония';
select pg_temp.act_as_anon();
select pg_temp.check(
  (pg_temp.tile('country-jp') ->> 'tours_count')::int = 2
    and (select count(*) from pg_temp.tiles() x where x ->> 'name' = 'Тест подборка Япония') = 0,
  '3) a collection without tours (here «с перелётом») leaves the country its tile');
select pg_temp.act_as_system();
update public.tour_collections set flight = false, is_active = false where name_ru = 'Тест подборка Япония';
select pg_temp.act_as_anon();
select pg_temp.check(pg_temp.tile('country-jp') is not null,
  '3) so does a switched-off one');

-- ---------- 4) the tour leaves, the tile goes ----------
select pg_temp.act_as_system();
update public.tours set status = 'hidden' where slug in ('wcc-jp_es', 'wcc-jp');
select pg_temp.act_as_anon();
select pg_temp.check(pg_temp.tile('country-jp') is null and pg_temp.tile('country-es') is null,
  '4) no published tours there, no tile');

-- ---------- 5) access ----------
select pg_temp.check(
  has_function_privilege('anon', 'public.get_world_collections(text)', 'execute')
    and has_function_privilege('authenticated', 'public.get_world_collections(text)', 'execute')
    and not has_function_privilege('anon', 'public.collection_tour_ids(text[], text[], text[], boolean, boolean)', 'execute'),
  '5) guests read the tiles; the rule''s helper stays closed');

rollback;
