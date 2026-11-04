-- Tests for «Тур.фирмы» → «Вокруг света»:
-- supabase/migrations/20261104120000_cc_category_around_world.sql (docs/living-home.md).
-- The category is set up as on the site, then the migration runs (twice).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_category_around_world_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if _ok is distinct from true then
    raise exception 'FAIL: %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

-- ---------- fixtures: the two last types as on the site ----------
delete from public.categories where slug in ('type-agencies', 'type-gear');
insert into public.categories (name_ru, name_en, names, slug, icon, sort_order, is_active, synonyms) values
  ('Все для туриста', 'Travel gear', '{"ky": "Саякатчыга керектүүлөр"}', 'type-gear', 'backpack', 120, true,
   array['Снаряжение']),
  ('Тур.фирмы', 'Tour agencies', '{"ky": "Турфирмалар"}', 'type-agencies', 'plane', 130, true,
   array['Турфирмы', 'Турагентства', 'Авиабилеты', 'Билеты на самолёт']);

\ir ../migrations/20261104120000_cc_category_around_world.sql

-- ---------- 1) names ----------
select pg_temp.check(
  (select name_ru = 'Вокруг света' and name_en = 'Around the world' and names ->> 'ky' = 'Дүйнө кыдыруу'
   from public.categories where slug = 'type-agencies'),
  '1) the names in three languages');
select pg_temp.check(
  (select icon = 'plane' and sort_order = 130 and is_active from public.categories where slug = 'type-agencies'),
  '1) the slug, icon and place stay');
select pg_temp.check(
  (select name_ru = 'Все для туриста' and synonyms = array['Снаряжение']
   from public.categories where slug = 'type-gear'),
  '1) another type is left as it was');

-- ---------- 2) synonyms ----------
select pg_temp.check(
  (select synonyms = array['Турфирмы', 'Турагентства', 'Авиабилеты', 'Билеты на самолёт',
                           'Тур.фирмы', 'Tour agencies', 'Турфирмалар']
   from public.categories where slug = 'type-agencies'),
  '2) the old names are added to the search words, the words it had stay first, nothing twice');

-- ---------- 3) again ----------
\ir ../migrations/20261104120000_cc_category_around_world.sql
select pg_temp.check(
  (select cardinality(synonyms) = 7 and name_ru = 'Вокруг света'
   from public.categories where slug = 'type-agencies'),
  '3) running it again changes nothing');

rollback;
