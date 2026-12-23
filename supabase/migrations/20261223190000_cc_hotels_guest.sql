-- «Отели» для гостя (docs/hotels-plan.md, О5).
--
--   1. Вид «Отели» (type-hotels) включён: его плитку на главной открывает флаг
--      `hotels`, а пока он закрыт, сайт её прячет (HeroCategoryStrip.tsx).
--      Положить туда тур по-прежнему нельзя (category_is_hotels).
--   2. Карточка объекта говорит, на каких языках он написан (`langs`): в поиске
--      только они, перевод без текста — та же русская страница.
--   3. Карта сайта: hotels_sitemap(), как shop_sitemap() у магазина.
--
-- Повторный запуск ничего не меняет.

update public.categories set is_active = true where slug = 'type-hotels' and not is_active;

create or replace function public._hotel_langs(h public.hotels)
returns text[]
language sql
immutable
set search_path = public
as $$
  select array['ru']
    || case when nullif(btrim(h.title_en), '') is not null then array['en'] else '{}'::text[] end
    || case when nullif(btrim(h.title_ky), '') is not null then array['ky'] else '{}'::text[] end
$$;
revoke all on function public._hotel_langs(public.hotels) from public, anon, authenticated;

create or replace function public._hotel_card(h public.hotels, _lang text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', h.id,
    'slug', h.slug,
    'kind', h.kind,
    'title', public.shop_text(_lang, h.title, h.title_en, h.title_ky),
    'langs', to_jsonb(public._hotel_langs(h)),
    'region_id', h.region_id,
    'region', public._hotel_region_name(h.region_id, _lang),
    'place', h.place,
    'photo', h.photos[1],
    'amenities', to_jsonb(h.amenities),
    'season_months', to_jsonb(h.season_months),
    'rating_avg', h.rating_avg,
    'rating_count', h.rating_count,
    'is_sample', h.is_sample,
    'price_from', u.price,
    'price_basis', u.price_basis,
    'unit_kinds', (select coalesce(jsonb_agg(distinct x.kind), '[]'::jsonb) from public.hotel_units x
      where x.hotel_id = h.id and x.is_active)
  )
  from (select 1) one
  left join lateral (
    select x.price, x.price_basis from public.hotel_units x
    where x.hotel_id = h.id and x.is_active order by x.price, x.sort_order, x.id limit 1
  ) u on true
$$;
revoke all on function public._hotel_card(public.hotels, text) from public, anon, authenticated;

-- Страницы объектов для карты сайта: только то, что видит гость. Закрытый раздел — пусто.
create or replace function public.hotels_sitemap()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'path', '/hotels/' || h.slug,
      'updated_at', h.updated_at,
      'langs', to_jsonb(public._hotel_langs(h)),
      'is_sample', h.is_sample) order by h.slug), '[]'::jsonb)
  from public.hotels h
  where public._hotels_on() and public._hotel_visible(h)
    and exists (select 1 from public.hotel_units u where u.hotel_id = h.id and u.is_active)
$$;
revoke all on function public.hotels_sitemap() from public;
grant execute on function public.hotels_sitemap() to anon, authenticated, service_role;

insert into public.cc_migration_marks(name) values ('20261223190000_cc_hotels_guest') on conflict do nothing;
