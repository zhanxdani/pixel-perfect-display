-- Tests for the order of the tour types:
-- supabase/migrations/20261026220000_cc_category_order.sql (docs/living-home.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_category_order_test.sql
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

-- The order of the categories as the site shows it: names, comma-separated.
create function pg_temp.shown() returns text language sql as $$
  select string_agg(name_ru, ', ' order by sort_order, created_at) from public.categories
$$;

-- ---------- fixtures: names as an admin may have typed them ----------
delete from public.categories;
insert into public.categories (name_ru, name_en, slug, sort_order, is_active) values
  ('Прочее', 'Other', 'cc-order-other', 1, true),
  ('Тур. фирмы', 'Agencies', 'cc-order-agencies', 2, true),
  ('Лошади', 'Horses', 'cc-order-horses', 3, true),
  ('Конные туры', 'Horse tours', 'cc-order-horse-tours', 4, true),
  ('ВОДА', 'Water', 'cc-order-water', 5, true),
  ('Озёра', 'Lakes', 'cc-order-lakes', 6, true),
  ('Походы', 'Hikes', 'cc-order-hikes', 7, true),
  ('Горы', 'Mountains', 'cc-order-mountains', 8, true),
  ('Кочевая жизнь', 'Nomad life', 'cc-order-nomad', 9, true),
  ('Все для туриста', 'For travellers', 'cc-order-gear', 10, true),
  ('Экскурсии', 'Excursions', 'cc-order-excursions', 11, true),
  ('Снег', 'Snow', 'cc-order-snow', 12, true),
  ('Архив', 'Archive', 'cc-order-archive', 13, false);

create temp table result as select * from public.apply_category_order();

-- ---------- 1) the order ----------
select pg_temp.check(
  pg_temp.shown() = 'Походы, Горы, ВОДА, Снег, Экскурсии, Лошади, Кочевая жизнь, '
    || 'Все для туриста, Тур. фирмы, Прочее, Конные туры, Озёра, Архив',
  '1) the list first, the rest after it in their old order');
select pg_temp.check(
  (select sort_order from public.categories where slug = 'cc-order-hikes') = 10
    and (select sort_order from public.categories where slug = 'cc-order-agencies') = 130
    and (select sort_order from public.categories where slug = 'cc-order-other') = 1010,
  '1) places are 10 … 130, the rest from 1010');

-- ---------- 2) matching ----------
select pg_temp.check(
  (select category from result where pos = 3) = 'ВОДА',
  '2) case and spacing do not matter; the name wins over an older one (Озёра)');
select pg_temp.check(
  (select category from result where pos = 7) = 'Лошади',
  '2) «Лошади» itself, not the older «Конные туры»');
select pg_temp.check(
  (select category from result where pos = 13) = 'Тур. фирмы',
  '2) «Тур.фирмы» found as «Тур. фирмы»');
select pg_temp.check(
  (select category from result where pos = 1) = 'Походы'
    and (select category from result where pos = 11) = 'Кочевая жизнь',
  '2) older names count when the new one is not there');
select pg_temp.check(
  (select array_agg(wanted order by pos) from result where category is null)
    = array['Воздух', 'Авто', 'Мото', 'Вело'],
  '2) missing ones are reported with a null category');
select pg_temp.check((select count(*) from result) = 13, '2) one row per place');

-- ---------- 3) again ----------
select pg_temp.check(
  (select string_agg(coalesce(category, '—'), ',' order by pos) from public.apply_category_order())
    = (select string_agg(coalesce(category, '—'), ',' order by pos) from result),
  '3) running it again finds the same');
select pg_temp.check(
  pg_temp.shown() = 'Походы, Горы, ВОДА, Снег, Экскурсии, Лошади, Кочевая жизнь, '
    || 'Все для туриста, Тур. фирмы, Прочее, Конные туры, Озёра, Архив',
  '3) and keeps the order');

-- ---------- 4) access ----------
select pg_temp.check(
  not has_function_privilege('anon', 'public.apply_category_order()', 'execute')
    and not has_function_privilege('authenticated', 'public.apply_category_order()', 'execute'),
  '4) only the owner runs it');

rollback;
