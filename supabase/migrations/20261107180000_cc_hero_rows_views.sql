-- docs/living-home.md, «Hero на главной» → «Две строки категорий». The hero's
-- category rows stand still and scroll sideways; the categories whose tours
-- were viewed most in the last 30 days come first. get_hero_data() gets
-- `views_30d` per category (the sum of tour_daily_stats.views over the
-- category's visible tours) and orders by it, then by sort_order as before.
-- The same order feeds the phone's «stories» strip.

create or replace function public.get_hero_data(p_lang text default 'ru')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with lang as (select public.i18n_lang(p_lang) as code),
  visible as materialized (select * from public.living_visible_tours(p_lang)),
  counts as (
    select tc.category_id, count(*)::int as n, max(v.published_at) as latest_published_at
    from public.tour_categories tc join visible v on v.id = tc.tour_id
    group by tc.category_id
  ),
  views as (
    select tc.category_id, sum(s.views)::int as views_30d
    from public.tour_daily_stats s
    join public.tour_categories tc on tc.tour_id = s.tour_id
    join visible v on v.id = s.tour_id
    where s.day >= current_date - 29
    group by tc.category_id
  )
  select jsonb_build_object(
    'media', (
      select jsonb_build_object(
        'id', h.id,
        'kind', h.kind,
        'image_url', h.image_url,
        'mobile_image_url', h.mobile_image_url,
        'video_mp4_url', h.video_mp4_url,
        'video_webm_url', h.video_webm_url,
        'poster_url', h.poster_url,
        'alt', case when lang.code = 'en' then coalesce(nullif(btrim(h.alt_en), ''), h.alt_ru) else h.alt_ru end,
        'place_label', case when lang.code = 'en' then coalesce(nullif(btrim(h.place_label_en), ''), h.place_label_ru)
                            else h.place_label_ru end,
        'place_href', h.place_href,
        'focal_x', h.focal_x,
        'focal_y', h.focal_y)
      from public.site_hero_media h cross join lang
      where h.is_active
      limit 1),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', c.id,
          'slug', c.slug,
          'name', public.i18n_ref_name(c.name_ru, c.name_en, c.names, p_lang),
          'icon', c.icon,
          'sort_order', c.sort_order,
          'tours_count', coalesce(n.n, 0),
          'views_30d', coalesce(vw.views_30d, 0),
          'photo_url', ph.photo ->> 'url',
          'photo_alt', ph.photo ->> 'alt',
          'photo_focal_x', (ph.photo ->> 'focal_x')::int,
          'photo_focal_y', (ph.photo ->> 'focal_y')::int,
          'photo_source', ph.photo ->> 'source',
          'catalog_query', 'category=' || c.id,
          'latest_published_at', n.latest_published_at)
        order by coalesce(vw.views_30d, 0) desc, c.sort_order, c.name_ru)
      from public.categories c
      left join counts n on n.category_id = c.id
      left join views vw on vw.category_id = c.id
      cross join lateral (select public.category_photo(c, p_lang) as photo) ph
      where c.is_active), '[]'::jsonb),
    'tours_total', (select count(*)::int from visible)
  )
$$;

revoke all on function public.get_hero_data(text) from public;
grant execute on function public.get_hero_data(text) to anon, authenticated;
