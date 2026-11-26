-- The sitemap of «Магазин для туристов» lists a shop only while it has a thing
-- on the site (docs/shop.md, «Поиск и карта сайта»; health audit HA-0021).
--
-- The page of a shop without things is noindex (src/lib/shopSeo.ts: «a shop
-- without things is not worth a search result»), and get_shop_home leaves such
-- a shop out of the list, but shop_sitemap listed every active shop. Rent off
-- (20261121100000_cc_shop_staff_only.sql) made the case common: switching it
-- off takes every «rent only» thing off the site, and a rental shop stays in
-- the sitemap with a page closed to search.
--
-- Replaced, from its definition in 20261119180000_cc_shop.sql (kept there for a
-- rollback): shop_sitemap(). A shop is listed when it has a thing shown as
-- get_shop_home shows it — the thing active, its kind active. The things' own
-- lines are as before. Running this again changes nothing.

create or replace function public.shop_sitemap()
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  select coalesce(jsonb_agg(x.page order by x.path), '[]'::jsonb)
  from (
    select '/shop/sellers/' || s.slug as path,
      jsonb_build_object('path', '/shop/sellers/' || s.slug, 'updated_at', s.updated_at,
        'langs', to_jsonb(array['ru']
          || case when nullif(btrim(s.description_en), '') is not null then array['en'] else '{}'::text[] end
          || case when nullif(btrim(s.description_ky), '') is not null then array['ky'] else '{}'::text[] end)) as page
    from public.shop_sellers s
    where s.is_active
      and exists (
        select 1 from public.shop_items i
        join public.shop_categories c on c.id = i.category_id and c.is_active
        where i.seller_id = s.id and i.is_active)
    union all
    select '/shop/' || s.slug || '/' || i.slug,
      jsonb_build_object('path', '/shop/' || s.slug || '/' || i.slug, 'updated_at', i.updated_at,
        'langs', to_jsonb(array['ru']
          || case when nullif(btrim(i.title_en), '') is not null then array['en'] else '{}'::text[] end
          || case when nullif(btrim(i.title_ky), '') is not null then array['ky'] else '{}'::text[] end))
    from public.shop_items i
    join public.shop_sellers s on s.id = i.seller_id and s.is_active
    join public.shop_categories c on c.id = i.category_id and c.is_active
    where i.is_active
  ) x
$function$;

revoke all on function public.shop_sitemap() from public;
grant execute on function public.shop_sitemap() to anon, authenticated, service_role;
