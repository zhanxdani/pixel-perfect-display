-- The home page answers faster, and its destinations do not repeat a photo
-- (docs/seo.md, «Ответ сервера»; docs/carousels.md, «Направления»).
--
-- 1) get_home_feed: each destination tile takes the most preferred photo no
--    earlier tile has (the covers of the tours there, best-rated first, then
--    their other photos); only when every photo there is taken, the most
--    preferred one anyway. Everything else as before (the definition is the
--    live one with only the destinations' part changed).
-- 2) tour_reviews_by_slug: the reviews of the tour page by its address, so
--    the page's server reads them together with the tour, not after it.
--
-- Re-running changes nothing.

CREATE OR REPLACE FUNCTION public.get_home_feed(p_lang text DEFAULT 'ru'::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with recursive lang as (
    select public.i18n_lang(p_lang) as code
  ),
  visible as materialized (
    select
      t.id, t.slug, coalesce(tt.title, t.title) as title, t.average_rating, t.total_reviews, t.published_at, t.duration_hours,
      (t.is_promoted and coalesce(t.promoted_until > now(), false)) as is_promoted
    from public.tours t
    join public.organizer_profiles o on o.id = t.organizer_id
    join public.profiles p on p.id = o.user_id
    cross join lang
    left join public.tour_translations tt
      on tt.tour_id = t.id and tt.lang = lang.code and lang.code <> t.original_language
    where t.status = 'published'
      and t.deleted_at is null
      and p.status = 'active'
  ),
  -- Bishkek (city) and the Chuy region around it, matched by name or slug:
  -- reference data is edited in the admin panel, ids are not fixed.
  near_bishkek as (
    select coalesce(array_agg(r.id order by r.name_ru), '{}') as ids
    from public.regions r
    where r.name_ru ilike any (array['Бишкек%', 'бишкек%', 'Чуй%', 'чуй%'])
       or r.slug ~* '^(bishkek|chuy|chui)'
  ),
  horse as (
    select c.id
    from public.categories c
    where c.is_active
      and (c.name_ru ilike any (array['Конн%', 'конн%']) or c.slug ~* '^(horse|konn)')
    order by c.sort_order, c.name_ru
    limit 1
  ),
  -- Rating order: rating, then number of reviews, then newest.
  ranked as (
    select 'recommended' as key, v.id,
      row_number() over (order by v.average_rating desc, v.total_reviews desc, v.published_at desc nulls last, v.id) as n
    from visible v where v.is_promoted
    union all
    select 'top_rated', v.id,
      row_number() over (order by v.average_rating desc, v.total_reviews desc, v.published_at desc nulls last, v.id)
    from visible v where v.total_reviews >= 3
    union all
    select 'one_day', v.id,
      row_number() over (order by v.average_rating desc, v.total_reviews desc, v.published_at desc nulls last, v.id)
    from visible v where v.duration_hours <= 24
    union all
    select 'near_bishkek', v.id,
      row_number() over (order by v.average_rating desc, v.total_reviews desc, v.published_at desc nulls last, v.id)
    from visible v
    where exists (
      select 1 from public.tour_locations tl
      join public.locations l on l.id = tl.location_id
      where tl.tour_id = v.id and l.region_id in (select unnest(nb.ids) from near_bishkek nb))
    union all
    select 'horse', v.id,
      row_number() over (order by v.average_rating desc, v.total_reviews desc, v.published_at desc nulls last, v.id)
    from visible v
    where exists (
      select 1 from public.tour_categories tc
      where tc.tour_id = v.id and tc.category_id = (select id from horse))
    union all
    select 'new', v.id, row_number() over (order by v.published_at desc nulls last, v.id)
    from visible v
  ),
  picked as (
    select * from ranked where n <= 12
  ),
  cards as materialized (
    select
      c.id,
      jsonb_build_object(
        'id', c.id,
        'slug', c.slug,
        'title', c.title,
        'region_name', c.region_name,
        'duration_hours', c.duration_hours,
        'max_participants', c.max_participants,
        'format', c.format,
        'price_kgs', c.price_kgs,
        'average_rating', c.average_rating,
        'total_reviews', c.total_reviews,
        'is_promoted', c.is_promoted,
        'organizer_display_name', c.organizer_display_name,
        'organizer_slug', c.organizer_slug,
        'organizer_logo_url', c.organizer_logo_url,
        'organizer_average_rating', c.organizer_average_rating,
        'photos', to_jsonb(c.photos),
        'is_translated', c.is_translated,
        'original_language', c.original_language
      ) as card
    from public.get_tour_cards(array(select distinct id from picked), p_lang) c
  ),
  sections as (
    select
      d.ord, d.key,
      case (select code from lang) when 'en' then d.title_en else d.title end as title,
      d.see_all_query, d.min_items,
      coalesce((
        select jsonb_agg(c.card order by p.n)
        from picked p join cards c on c.id = p.id
        where p.key = d.key
      ), '[]'::jsonb) as items
    from (values
      (1, 'recommended', 'Рекомендуем', 'Recommended', 'promoted=1&sort=rating', 1),
      (2, 'top_rated', 'Лучшие туры', 'Top-rated tours', 'min_reviews=3&sort=rating', 3),
      (3, 'one_day', 'Однодневные поездки', 'Day trips', 'max_hours=24&sort=rating', 3),
      (4, 'near_bishkek', 'Рядом с Бишкеком', 'Near Bishkek',
        'region=' || array_to_string((select ids from near_bishkek), ',') || '&sort=rating', 3),
      (5, 'horse', 'Конные туры', 'Horse riding tours',
        'category=' || coalesce((select id::text from horse), '') || '&sort=rating', 3),
      (6, 'new', 'Новые на Tourricon', 'New on Tourricon', 'sort=new', 3)
    ) as d(ord, key, title, title_en, see_all_query, min_items)
  ),
  destinations as (
    select
      l.id as location_id,
      l.slug as location_slug,
      public.i18n_ref_name(l.name_ru, l.name_en, l.names, lang.code) as name,
      public.i18n_ref_name(r.name_ru, r.name_en, r.names, lang.code) as region_name,
      count(*) as tours_count
    from visible v
    join public.tour_locations tl on tl.tour_id = v.id
    join public.locations l on l.id = tl.location_id
    join public.regions r on r.id = l.region_id
    cross join lang
    group by l.id, l.slug, l.name_ru, l.name_en, l.names, r.name_ru, r.name_en, r.names, lang.code
    order by count(*) desc, public.i18n_ref_name(l.name_ru, l.name_en, l.names, lang.code)
    limit 8
  ),
  destinations_in_order as (
    select d.*, row_number() over (order by d.tours_count desc, d.name) as ord
    from destinations d
  ),
  -- Every photo of the public tours there, the preferred first: the covers of
  -- the tours (the best-rated tour first), then their second photos, and so
  -- on (each tour's photos in the card's order).
  destination_photos as (
    select d.ord, x.url,
      row_number() over (partition by d.ord order by x.photo_n, x.tour_n) as pref
    from destinations_in_order d
    cross join lateral (
      select m.url,
        row_number() over (
          partition by v.id order by m.is_cover desc, m.sort_order, m.created_at, m.id) as photo_n,
        dense_rank() over (
          order by v.average_rating desc, v.total_reviews desc, v.published_at desc nulls last, v.id) as tour_n
      from public.tour_locations tl
      join visible v on v.id = tl.tour_id
      join public.tour_media m on m.tour_id = v.id
      where tl.location_id = d.location_id
    ) x
  ),
  -- Tile by tile in the order they are shown (docs/carousels.md, «Направления»):
  -- the most preferred photo no earlier tile has; when every photo there is
  -- taken already, the most preferred one anyway.
  destination_picks as (
    select 0::bigint as ord, null::text as url, '{}'::text[] as used
    union all
    select p.ord + 1, n.url, case when n.url is null then p.used else p.used || n.url end
    from destination_picks p
    cross join lateral (
      select coalesce(
        (select c.url from destination_photos c
          where c.ord = p.ord + 1 and not (c.url = any (p.used))
          order by c.pref limit 1),
        (select c.url from destination_photos c
          where c.ord = p.ord + 1
          order by c.pref limit 1)) as url
    ) n
    where p.ord < (select count(*) from destinations_in_order)
  ),
  destination_covers as (
    select d.*, pk.url as cover_url
    from destinations_in_order d
    left join destination_picks pk on pk.ord = d.ord
  ),
  featured_reviews as (
    select *
    from (
      select
        rv.id,
        rv.rating,
        btrim(rv.text) as text,
        rv.language,
        rv.created_at,
        -- First name only, as on the tour page.
        nullif(split_part(btrim(coalesce(p.name, '')), ' ', 1), '') as tourist_name,
        p.avatar_url as tourist_avatar_url,
        v.title as tour_title,
        v.slug as tour_slug,
        row_number() over (partition by rv.tour_id order by rv.created_at desc, rv.id) as nth_for_tour
      from public.reviews rv
      join visible v on v.id = rv.tour_id
      left join public.profiles p on p.id = rv.tourist_id
      where rv.status = 'published'
        and rv.rating >= 4
        and char_length(btrim(coalesce(rv.text, ''))) >= 80
        and (p.id is null or p.status = 'active')
    ) x
    where x.nth_for_tour <= 2
    order by x.created_at desc, x.id
    limit 10
  )
  select jsonb_build_object(
    'sections', coalesce((
      select jsonb_agg(
        jsonb_build_object('key', s.key, 'title', s.title, 'see_all_query', s.see_all_query, 'items', s.items)
        order by s.ord)
      from sections s
      where jsonb_array_length(s.items) >= s.min_items
    ), '[]'::jsonb),
    'destinations', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'location_slug', d.location_slug,
          'name', d.name,
          'region_name', d.region_name,
          'tours_count', d.tours_count,
          'cover_url', d.cover_url)
        order by d.tours_count desc, d.name)
      from destination_covers d
    ), '[]'::jsonb),
    'reviews', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', f.id,
          'rating', f.rating,
          'text', f.text,
          'language', f.language,
          'created_at', f.created_at,
          'tourist_name', f.tourist_name,
          'tourist_avatar_url', f.tourist_avatar_url,
          'tour_title', f.tour_title,
          'tour_slug', f.tour_slug)
        order by f.created_at desc, f.id)
      from featured_reviews f
    ), '[]'::jsonb)
  )
$function$;

revoke all on function public.get_home_feed(text) from public;
grant execute on function public.get_home_feed(text) to anon, authenticated;

-- The same reviews as tour_reviews(_tour_id), found by the tour's slug.
create or replace function public.tour_reviews_by_slug(_slug text, _limit integer default 100)
returns table (
  id uuid,
  rating integer,
  text text,
  organizer_reply text,
  created_at timestamptz,
  author_name text,
  language text
)
language sql
stable
security definer
set search_path = public
as $$
  select r.id, r.rating, r.text, r.organizer_reply, r.created_at,
         nullif(split_part(btrim(coalesce(p.name, '')), ' ', 1), ''),
         r.language
  from public.tours t
  join public.reviews r on r.tour_id = t.id
  left join public.profiles p on p.id = r.tourist_id
  where t.slug = _slug
    and t.status = 'published'
    and t.deleted_at is null
    and r.status = 'published'
  order by r.created_at desc
  limit least(greatest(coalesce(_limit, 50), 1), 200)
$$;

revoke all on function public.tour_reviews_by_slug(text, integer) from public;
grant execute on function public.tour_reviews_by_slug(text, integer) to anon, authenticated;
