-- Tests for the tour types' names and the missing ones:
-- supabase/migrations/20261026230000_cc_category_types.sql (docs/living-home.md).
-- The categories are set up as on the site after cc_category_order, then the
-- migration runs (twice).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_category_types_test.sql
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

create function pg_temp.shown() returns text language sql as $$
  select string_agg(name_ru, ', ' order by sort_order, created_at)
  from public.categories where is_active
$$;

-- ---------- fixtures: the site after cc_category_order ----------
delete from public.categories;
insert into public.categories (name_ru, name_en, names, slug, icon, sort_order, is_active) values
  ('Хайкинг', 'Hiking tours', '{"ky": "Хайкинг"}', 'hiking', null, 10, true),
  ('Горные туры', 'Mountain tours', '{"ky": "Тоо турлары"}', 'mountain', 'mountain-snow', 20, true),
  ('Водные туры', 'Water tours', '{}', 'water', null, 30, true),
  ('Экскурсии', 'Excursions', '{"ky": "Экскурсиялар"}', 'excursions', 'landmark', 60, true),
  ('Конные туры', 'Horse tours', '{}', 'horses', null, 70, true),
  ('Джип-туры', 'Jeep tours', '{}', 'jeep', 'car', 80, true),
  ('Автопутешествия', 'Road trips', '{}', 'road-trips', null, 1010, true),
  ('Природа', 'Nature', '{}', 'nature', null, 1020, true),
  ('Культурный туризм', 'Culture', '{}', 'culture', null, 1030, true),
  ('Исторические места', 'History', '{}', 'history', null, 1040, true),
  ('Гастрономические туры', 'Food', '{}', 'food', null, 1050, true),
  ('Приключения', 'Adventure', '{}', 'adventure', null, 1060, true),
  ('Семейные туры', 'Family', '{}', 'family', null, 1070, true);

\ir ../migrations/20261026230000_cc_category_types.sql

-- ---------- 1) the order ----------
select pg_temp.check(
  pg_temp.shown() = 'Пешие, Горы, Вода, Воздух, Снег, Экскурсии, Лошади, Авто, Мото, Вело, '
    || 'Дом кочевника, Все для туриста, Тур.фирмы, Джип-туры, Природа, Культурный туризм, '
    || 'Исторические места, Гастрономические туры, Приключения, Семейные туры',
  '1) the 13 types first, the rest after them in their order');

-- ---------- 2) renames ----------
select pg_temp.check(
  (select name_en = 'Hiking' and names ->> 'ky' = 'Жөө саякат' and 'Хайкинг' = any (synonyms)
     and slug = 'hiking'
   from public.categories where name_ru = 'Пешие'),
  '2) Хайкинг → Пешие in three languages; the old name is a synonym, the slug stays');
select pg_temp.check(
  (select name_en = 'By car' and 'Автопутешествия' = any (synonyms)
   from public.categories where name_ru = 'Авто'),
  '2) place 8 is Автопутешествия, renamed to Авто');
select pg_temp.check(
  exists (select 1 from public.categories where name_ru = 'Джип-туры' and sort_order > 1000),
  '2) Джип-туры keeps its name and goes after the list');
select pg_temp.check(
  (select icon from public.categories where name_ru = 'Горы') = 'mountain-snow'
    and (select icon from public.categories where name_ru = 'Лошади') = 'paw-print',
  '2) an icon is kept, a missing one is set');
select pg_temp.check(
  (select names ->> 'ky' from public.categories where name_ru = 'Экскурсии') = 'Экскурсиялар',
  '2) a category that already has its name is left as it was');

-- ---------- 3) new types ----------
select pg_temp.check(
  (select count(*) from public.categories where slug like 'type-%' and is_active) = 7,
  '3) seven new types, shown');
select pg_temp.check(
  (select name_en = 'Tour agencies' and names ->> 'ky' = 'Турфирмалар' and icon = 'plane'
     and 'Авиабилеты' = any (synonyms)
   from public.categories where slug = 'type-agencies'),
  '3) a new type has its names, icon and search words');

-- ---------- 4) again ----------
\ir ../migrations/20261026230000_cc_category_types.sql
select pg_temp.check((select count(*) from public.categories) = 20, '4) running it again adds nothing');
select pg_temp.check(
  pg_temp.shown() like 'Пешие, Горы, Вода, Воздух, Снег, Экскурсии, Лошади, Авто, %',
  '4) and keeps the order');

-- ---------- 5) today's names ----------
-- The later file (docs/hotels-plan.md, О1): the homes' kind became «Отели», hidden.
\ir ../migrations/20261222130000_cc_hotels_replace_homes.sql
select pg_temp.check(
  pg_temp.shown() like '%Вело, Все для туриста, Тур.фирмы, %'
    and (select name_ru = 'Отели' and sort_order = 110 and not is_active
         from public.categories where slug = 'type-hotels'),
  '5) «Отели» keep the place in the order and stay hidden');

rollback;
