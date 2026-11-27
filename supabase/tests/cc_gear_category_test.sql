-- Tests for «Снаряжение» among the kinds of tours —
-- supabase/migrations/20261127100000_cc_gear_category.sql (docs/shop.md,
-- «Снаряжение среди видов туров»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_gear_category_test.sql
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

-- The kinds as on the live site (a stand built from the seed has other slugs).
insert into public.categories (name_ru, name_en, names, slug, icon, sort_order, is_active)
select v.ru, v.en, jsonb_build_object('ky', v.ky), v.slug, v.icon, v.pos, true
from (values
  ('Все для туриста', 'Travel gear', 'Саякатчыга керектүүлөр', 'type-gear', 'backpack', 120),
  ('Снег', 'Snow', 'Кар', 'type-snow', 'snowflake', 50),
  ('Пешие', 'Hiking', 'Жөө', 'type-walk-test', 'footprints', 10)
) as v (ru, en, ky, slug, icon, pos)
where not exists (select 1 from public.categories c where c.slug = v.slug);

-- Before the migration (as on the live site): the old name and two tours of this kind,
-- a winter one and another.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000ae001', 'gear-org@test.kg');
insert into public.organizer_profiles (id, user_id, display_name, type)
values ('00000000-0000-4000-8000-0000000ae002', '00000000-0000-4000-8000-0000000ae001', 'Гир Тур', 'company');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status) values
  ('00000000-0000-4000-8000-0000000ae011', '00000000-0000-4000-8000-0000000ae002',
    'zimnyaya-skazka-kyrgyzstana-test', 'Зимняя сказка Кыргызстана', 30000, 'published'),
  ('00000000-0000-4000-8000-0000000ae012', '00000000-0000-4000-8000-0000000ae002',
    'palatka-naprokat-test', 'Палатка напрокат', 500, 'published');
drop trigger if exists tour_categories_not_shop on public.tour_categories;
update public.categories set name_ru = 'Все для туриста', name_en = 'Travel gear',
  names = '{"ky": "Саякатчыга керектүүлөр"}' where slug = 'type-gear';
insert into public.tour_categories (tour_id, category_id)
select t, (select id from public.categories where slug = 'type-gear')
from unnest(array['00000000-0000-4000-8000-0000000ae011', '00000000-0000-4000-8000-0000000ae012']::uuid[]) t;

\ir ../migrations/20261127100000_cc_gear_category.sql
\ir ../migrations/20261127100000_cc_gear_category.sql

select pg_temp.check(
  (select name_ru = 'Снаряжение' and name_en = 'Gear' and names ->> 'ky' = 'Жабдуулар'
      and 'Все для туриста' = any (synonyms) and is_active
   from public.categories where slug = 'type-gear'),
  '1) «Снаряжение» / Gear / «Жабдуулар», the old name kept for search, still shown');
select pg_temp.check(
  (select array_agg(c.slug) = array['type-snow']
   from public.tour_categories tc join public.categories c on c.id = tc.category_id
   where tc.tour_id = '00000000-0000-4000-8000-0000000ae011'),
  '2) the winter tour is in «Снег» now');
select pg_temp.check(
  not exists (select 1 from public.tour_categories where tour_id = '00000000-0000-4000-8000-0000000ae012'),
  '2) another tour of the kind has none (its organizer picks one)');
select pg_temp.check(
  not exists (select 1 from public.tour_categories tc join public.categories c on c.id = tc.category_id
    where c.slug = 'type-gear'),
  '2) no tour left in «Снаряжение»');

select pg_temp.check_error(
  $$insert into public.tour_categories (tour_id, category_id)
    values ('00000000-0000-4000-8000-0000000ae012', (select id from public.categories where slug = 'type-gear'))$$,
  'category_is_shop', '3) a tour cannot be put into «Снаряжение» again');
select pg_temp.check_error(
  $$update public.tour_categories set category_id = (select id from public.categories where slug = 'type-gear')
    where tour_id = '00000000-0000-4000-8000-0000000ae011'$$,
  'category_is_shop', '3) …nor moved there');
insert into public.tour_categories (tour_id, category_id)
values ('00000000-0000-4000-8000-0000000ae012', (select id from public.categories where slug = 'type-walk-test'));
select pg_temp.check(
  exists (select 1 from public.tour_categories where tour_id = '00000000-0000-4000-8000-0000000ae012'),
  '3) any other kind is fine');

rollback;
