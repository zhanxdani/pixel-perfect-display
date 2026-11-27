-- «Снаряжение» среди видов туров (docs/shop.md, «Снаряжение среди видов туров»).
--
-- Вид тура «Все для туриста» (type-gear) дублировал магазин: гиды могли
-- выложить снаряжение как тур. Теперь это место магазина в ряду видов: плитка
-- на главной и чип в каталоге ведут в /shop (src/lib/shopCategory.ts), форма
-- тура и фильтры каталога его не показывают.
--
-- 1) Название: «Снаряжение» / Gear / «Жабдуулар»; прежние названия — в
--    синонимах (поиск). Фото, иконка и порядок остаются, их меняет админ.
-- 2) Туры этого вида переходят к своему: «Зимняя сказка Кыргызстана» — в
--    «Снег». Другие (их не было) теряют вид — организатор выберет новый.
-- 3) Ни один тур больше не попадает в этот вид: триггер на tour_categories.
--
-- Повторный запуск ничего не меняет.

-- 1) Название.
update public.categories
set name_ru = 'Снаряжение',
    name_en = 'Gear',
    names = coalesce(names, '{}'::jsonb) || jsonb_build_object('ky', 'Жабдуулар'),
    synonyms = array['Все для туриста', 'Всё для туриста', 'Магазин для туристов',
      'Прокат снаряжения', 'Прокат']
where slug = 'type-gear';

-- 2) Туры этого вида — к своему.
do $$
declare
  _gear uuid := (select id from public.categories where slug = 'type-gear');
  _snow uuid := (select id from public.categories where slug = 'type-snow');
  _winter uuid[];
begin
  if _gear is null then
    return;
  end if;
  -- Зимний тур (на сайте он один в этом виде на 27 ноября 2026) — в «Снег».
  select coalesce(array_agg(t.id), '{}') into _winter
  from public.tours t
  join public.tour_categories tc on tc.tour_id = t.id and tc.category_id = _gear
  where t.slug like 'zimnyaya-skazka-kyrgyzstana%';
  delete from public.tour_categories where category_id = _gear;
  if _snow is not null and cardinality(_winter) > 0 then
    insert into public.tour_categories (tour_id, category_id)
    select x, _snow from unnest(_winter) x
    on conflict do nothing;
  end if;
end
$$;

-- 3) Тур в «Снаряжение» больше не кладётся.
create or replace function public._tour_categories_not_shop()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if exists (select 1 from public.categories c where c.id = new.category_id and c.slug = 'type-gear') then
    raise exception 'category_is_shop: «Снаряжение» — это магазин, а не вид тура. Выберите другой вид'
      using errcode = '22023', hint = 'category_is_shop';
  end if;
  return new;
end
$function$;

revoke all on function public._tour_categories_not_shop() from public, anon, authenticated;

drop trigger if exists tour_categories_not_shop on public.tour_categories;
create trigger tour_categories_not_shop before insert or update of category_id on public.tour_categories
  for each row execute function public._tour_categories_not_shop();
