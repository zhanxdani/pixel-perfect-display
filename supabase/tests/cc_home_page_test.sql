-- Tests for get_home_page, the home page's six parts in one read —
-- supabase/migrations/20261105120000_cc_home_page.sql (docs/seo.md, «Ответ сервера»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_home_page_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …». The
-- migration runs here (twice), so the database may have it or not.

begin;

\ir ../migrations/20261105120000_cc_home_page.sql
\ir ../migrations/20261105120000_cc_home_page.sql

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

-- ---------- fixtures ----------
-- Two shown partners (b before a by sort order) and a hidden one; saved titles.
insert into public.partners (slug, name, logo_url, sort_order, is_active, description_ru) values
  ('cc-hp-a', 'Партнёр А', '/a.png', 2, true, 'Описание А'),
  ('cc-hp-b', 'Партнёр Б', '/b.png', 1, true, null),
  ('cc-hp-hidden', 'Скрытый', '/h.png', 0, false, null);
insert into public.home_hero_settings (id, title_ru, subtitle_en)
values (1, 'Заголовок', 'Subtitle')
on conflict (id) do update set title_ru = excluded.title_ru, subtitle_en = excluded.subtitle_en,
  title_en = null, subtitle_ru = null;

-- ---------- 1) the parts are what the separate reads give ----------
select pg_temp.act_as_anon();
create temp table cc_pages as
  select l.lang, public.get_home_page(l.lang) as p from (values ('ru'), ('en'), ('ky')) l(lang);

select pg_temp.check(
  (select bool_and(p -> 'feed' = public.get_home_feed(lang)) from cc_pages),
  '1) feed = get_home_feed, in every language');
select pg_temp.check(
  (select bool_and(p -> 'hero_data' = public.get_hero_data(lang)) from cc_pages),
  '1) hero_data = get_hero_data, in every language');
select pg_temp.check(
  (select bool_and(p -> 'featured' = public.get_featured()) from cc_pages),
  '1) featured = get_featured');
select pg_temp.check(
  (select bool_and(p -> 'collections' = coalesce(public.get_world_collections(lang), '[]'::jsonb)) from cc_pages),
  '1) collections = get_world_collections, in every language');

-- ---------- 2) the titles and the partners ----------
select pg_temp.check(
  (select p -> 'hero_settings' = '{"title_ru": "Заголовок", "title_en": null, "subtitle_ru": null, "subtitle_en": "Subtitle"}'::jsonb
     from cc_pages where lang = 'ru'),
  '2) hero_settings: the saved titles, only the four texts');
select pg_temp.check(
  (select array_agg(x ->> 'slug' order by n) from cc_pages,
     jsonb_array_elements(p -> 'partners') with ordinality y(x, n)
   where lang = 'ru' and x ->> 'slug' like 'cc-hp-%') = array['cc-hp-b', 'cc-hp-a'],
  '2) partners: the shown ones in their order, not the hidden one');
select pg_temp.check(
  (select x ->> 'description_ru' = 'Описание А' and x ->> 'highlight' = 'none' and (x -> 'is_active')::boolean
          and x ? 'logo_url' and x ? 'website_url' and not x ? 'created_at'
     from cc_pages, jsonb_array_elements(p -> 'partners') x
    where lang = 'ru' and x ->> 'slug' = 'cc-hp-a'),
  '2) a partner: the row''s columns, highlight included, no timestamps');

-- ---------- 3) access ----------
select pg_temp.act_as_system();
select pg_temp.check(
  has_function_privilege('anon', 'public.get_home_page(text)', 'execute')
    and has_function_privilege('authenticated', 'public.get_home_page(text)', 'execute')
    and not (select prosecdef from pg_proc where oid = 'public.get_home_page(text)'::regprocedure),
  '3) guests and signed-in users call it; it reads with their own rights');
delete from public.home_hero_settings;
select pg_temp.act_as_anon();
select pg_temp.check(
  (select (public.get_home_page('ru') -> 'hero_settings') = 'null'::jsonb),
  '3) nothing saved: hero_settings null (the site''s own texts)');

rollback;
