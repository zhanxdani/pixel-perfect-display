-- «Разное» — категория снаряжения для вещей, которым не нашлось другой
-- (docs/shop.md, «Категории»).
--
-- 1) Категория other: «Разное», «Other», «Ар түрдүү», значок «Коробка».
-- 2) Она всегда последняя: списки идут по sort_order, а новая категория
--    админки получает «самый большой + 1». Триггер после записи другой
--    категории отодвигает «Разное» за неё.
--
-- Админ может переименовать её, выключить или скрыть, как любую категорию;
-- последней она остаётся, пока её адрес other.
--
-- Только добавляет. Повторный запуск ничего не меняет.

insert into public.shop_categories (slug, name_ru, name_en, name_ky, icon, sort_order)
values ('other', 'Разное', 'Other', 'Ар түрдүү', 'package',
  coalesce((select max(c.sort_order) from public.shop_categories c where c.slug <> 'other'), 0) + 1)
on conflict (slug) do nothing;

create or replace function public._shop_category_other_last()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _last integer;
begin
  if new.slug = 'other' then
    return null;
  end if;
  select max(c.sort_order) into _last from public.shop_categories c where c.slug <> 'other';
  update public.shop_categories c
  set sort_order = _last + 1
  where c.slug = 'other' and c.sort_order <= _last;
  return null;
end
$$;

revoke all on function public._shop_category_other_last() from public, anon, authenticated;

drop trigger if exists shop_categories_other_last on public.shop_categories;
create trigger shop_categories_other_last after insert or update of sort_order, slug on public.shop_categories
  for each row execute function public._shop_category_other_last();

-- Если до этой миграции «Разное» уже завели вручную под адресом other — тоже в конец.
update public.shop_categories c
set sort_order = (select max(x.sort_order) from public.shop_categories x where x.slug <> 'other') + 1
where c.slug = 'other'
  and c.sort_order <= (select max(x.sort_order) from public.shop_categories x where x.slug <> 'other');
