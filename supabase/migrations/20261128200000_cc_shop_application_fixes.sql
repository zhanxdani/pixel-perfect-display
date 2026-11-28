-- Анкета «Стать продавцом»: исправления по аудиту 2026-11-28 (docs/shop.md).
--
-- 1) HA-0030. Адрес страницы нового магазина строится из названия
--    (shop_seller_slug), а адреса на «demo-» закреплены за примерами магазинов
--    (shop_sample_slug, 20261126230000_cc_shop_closed_rules.sql). Анкету
--    «Демо-спорт» было нельзя одобрить. Теперь адрес, который получился бы
--    «demo» или «demo-…», получает приставку «shop-»: «shop-demo-sport».
--    Примеру магазина адрес на «demo-» команда по-прежнему вписывает сама.
-- 2) HA-0031. Лимит «не больше трёх непривязанных файлов» в shop-documents
--    считался внутри проверки каждой вставки, и параллельные загрузки друг
--    друга не видели. Теперь загрузки одного аккаунта идут по очереди
--    (pg_advisory_xact_lock по аккаунту): следующая считает файлы после того,
--    как предыдущая завершилась.
--
-- Заменяет shop_seller_slug (20261120100000_cc_shop_sellers.sql) и
-- shop_document_upload_allowed (20261127130000_cc_shop_applications_open.sql).
-- Повторный запуск ничего не меняет.

-- ---------- 1) адрес без «demo-» ----------
create or replace function public.shop_seller_slug(_name text, _skip uuid default null)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _base text := rtrim(left(public.slugify(_name), 56), '-');
  _slug text;
  _n integer := 1;
begin
  if _base = '' or _base = 'sellers' then
    _base := 'shop';
  end if;
  -- «demo-…» — только у примеров магазинов.
  if _base = 'demo' or _base like 'demo-%' then
    _base := rtrim(left('shop-' || _base, 56), '-');
  end if;
  _slug := _base;
  while exists (select 1 from public.shop_sellers s where s.slug = _slug and s.id is distinct from _skip) loop
    _n := _n + 1;
    _slug := _base || '-' || _n;
  end loop;
  return _slug;
end
$$;

-- ---------- 2) загрузки одного аккаунта — по очереди ----------
-- Может ли вошедший сейчас загрузить документ анкеты. Не stable: берёт
-- блокировку до конца транзакции и считает файлы уже после неё.
create or replace function public.shop_document_upload_allowed()
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
begin
  if _uid is null then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('shop-documents:' || _uid::text, 0));
  return public.is_active_user(_uid)
    and (public.site_flag('shop') or coalesce(public.is_moderator(), false))
    and not exists (select 1 from public.shop_sellers s where s.user_id = _uid)
    and not exists (select 1 from public.shop_seller_applications a
      where a.user_id = _uid and a.status = 'new')
    and (select count(*) from storage.objects o
      where o.bucket_id = 'shop-documents'
        and o.name like _uid::text || '/%'
        and not exists (select 1 from public.shop_seller_applications a where a.document_path = o.name)) < 3;
end
$$;

revoke all on function public.shop_document_upload_allowed() from public, anon;
grant execute on function public.shop_document_upload_allowed() to authenticated;
