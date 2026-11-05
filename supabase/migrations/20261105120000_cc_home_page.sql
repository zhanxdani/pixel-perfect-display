-- One read for the home page's server (docs/seo.md, «Ответ сервера»).
--
-- get_home_page(p_lang): everything the home page's loader read in six
-- requests, in one — the hero's titles (home_hero_settings), get_hero_data,
-- the shown partners, get_home_feed, get_featured and get_world_collections.
-- On a freshly started server process every request to Supabase opens its own
-- connection, so one request instead of six saves a few round trips.
--
-- SECURITY INVOKER: the titles and the partners are read with the caller's
-- rights, as the separate reads did; the other functions are what they were.
-- Any part failing fails the whole call: the page then reads the parts one by
-- one, as before.
--
-- Re-running changes nothing.

create or replace function public.get_home_page(p_lang text default 'ru')
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'hero_settings', (
      select jsonb_build_object(
        'title_ru', s.title_ru,
        'title_en', s.title_en,
        'subtitle_ru', s.subtitle_ru,
        'subtitle_en', s.subtitle_en)
      from public.home_hero_settings s
      limit 1),
    'hero_data', public.get_hero_data(p_lang),
    'partners', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'slug', p.slug,
          'name', p.name,
          'logo_url', p.logo_url,
          'highlight', p.highlight,
          'description_ru', p.description_ru,
          'description_en', p.description_en,
          'description_ky', p.description_ky,
          'website_url', p.website_url,
          'instagram_url', p.instagram_url,
          'telegram_url', p.telegram_url,
          'is_active', p.is_active,
          'sort_order', p.sort_order)
        order by p.sort_order, p.name)
      from public.partners p
      where p.is_active), '[]'::jsonb),
    'feed', public.get_home_feed(p_lang),
    'featured', public.get_featured(),
    'collections', coalesce(public.get_world_collections(p_lang), '[]'::jsonb)
  )
$$;

revoke all on function public.get_home_page(text) from public;
grant execute on function public.get_home_page(text) to anon, authenticated;
