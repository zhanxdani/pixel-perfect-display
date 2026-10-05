-- ============ carousels: data layer ============
-- One shape for every tour card (type public.tour_card, built by
-- get_tour_cards), the home page feed (get_home_feed), similar tours
-- (get_similar_tours) and the indexes they use.
-- Described in docs/carousels.md.

-- ============ tour cards ============
-- The single source of truth for tour card data: public.tour_card is the
-- shape, get_tour_cards() the only place that builds it. The catalog calls it
-- directly; get_home_feed() and get_similar_tours() call it for the tours
-- they picked.
--
-- A function, not a view. A view would have to be security_invoker (a
-- security definer view bypasses RLS and is flagged by the Supabase linter),
-- and then the RLS policies of tour_media, tour_locations and tour_categories
-- re-check the tour's visibility for every joined row: measured on 2,000
-- tours that made the catalog about twice as slow as before. This function
-- is security definer with the visibility rules written out, identical to
-- the "tours public read" policy (published, not deleted, organizer's account
-- active), and builds photos, locations and categories with set-based
-- aggregates. It selects public columns only — no contacts. PostgREST can
-- still filter, sort and page its result like a table.
create type public.tour_card as (
  id uuid,
  slug text,
  title text,
  region_name text,
  duration_hours integer,
  max_participants integer,
  format text,
  price_kgs integer,
  average_rating numeric,
  total_reviews integer,
  is_promoted boolean,
  organizer_display_name text,
  organizer_slug text,
  organizer_logo_url text,
  organizer_average_rating numeric,
  photos text[],
  -- Not part of the card itself: what the catalog searches and filters by.
  short_description text,
  published_at timestamptz,
  organizer_id uuid,
  region_ids uuid[],
  location_names text[],
  category_ids uuid[]
);

comment on type public.tour_card is 'One tour card, the same everywhere. See docs/carousels.md.';

-- p_ids: only these tours (still only the public ones); null: all public tours.
create or replace function public.get_tour_cards(p_ids uuid[] default null)
returns setof public.tour_card
language sql
stable
security definer
set search_path = public
as $$
  with visible as materialized (
    select
      t.id, t.slug, t.title, t.duration_hours, t.max_participants, t.format, t.price_kgs,
      t.average_rating, t.total_reviews, t.short_description, t.published_at, t.organizer_id,
      -- A promotion counts only while promoted_until is ahead.
      (t.is_promoted and coalesce(t.promoted_until > now(), false)) as is_promoted,
      o.display_name as organizer_display_name,
      o.slug as organizer_slug,
      o.logo_url as organizer_logo_url,
      o.average_rating as organizer_average_rating
    from public.tours t
    join public.organizer_profiles o on o.id = t.organizer_id
    join public.profiles p on p.id = o.user_id
    where t.status = 'published'
      and t.deleted_at is null
      and p.status = 'active'
      and (p_ids is null or t.id = any (p_ids))
  ),
  media as (
    -- Cover first, then by sort_order; at most 5.
    select
      m.tour_id,
      (array_agg(m.url order by m.is_cover desc, m.sort_order, m.created_at, m.id))[1:5] as photos
    from public.tour_media m
    where m.tour_id in (select id from visible)
    group by m.tour_id
  ),
  places as (
    select
      tl.tour_id,
      array_agg(distinct l.region_id) as region_ids,
      array_agg(l.name_ru order by l.name_ru) as location_names
    from public.tour_locations tl
    join public.locations l on l.id = tl.location_id
    where tl.tour_id in (select id from visible)
    group by tl.tour_id
  ),
  main_region as (
    -- The region most of the tour's locations are in (ties: alphabetical).
    select distinct on (tl.tour_id) tl.tour_id, r.name_ru as region_name
    from public.tour_locations tl
    join public.locations l on l.id = tl.location_id
    join public.regions r on r.id = l.region_id
    where tl.tour_id in (select id from visible)
    group by tl.tour_id, r.id, r.name_ru
    order by tl.tour_id, count(*) desc, r.name_ru
  ),
  tour_cats as (
    select tc.tour_id, array_agg(tc.category_id order by tc.category_id) as category_ids
    from public.tour_categories tc
    where tc.tour_id in (select id from visible)
    group by tc.tour_id
  )
  select
    v.id,
    v.slug,
    v.title,
    mr.region_name,
    v.duration_hours,
    v.max_participants,
    v.format,
    v.price_kgs,
    v.average_rating,
    v.total_reviews,
    v.is_promoted,
    v.organizer_display_name,
    v.organizer_slug,
    v.organizer_logo_url,
    v.organizer_average_rating,
    coalesce(m.photos, '{}'),
    v.short_description,
    v.published_at,
    v.organizer_id,
    coalesce(pl.region_ids, '{}'),
    coalesce(pl.location_names, '{}'),
    coalesce(c.category_ids, '{}')
  from visible v
  left join media m on m.tour_id = v.id
  left join places pl on pl.tour_id = v.id
  left join main_region mr on mr.tour_id = v.id
  left join tour_cats c on c.tour_id = v.id
$$;

revoke all on function public.get_tour_cards(uuid[]) from public;
grant execute on function public.get_tour_cards(uuid[]) to anon, authenticated;

-- ============ home feed ============
-- Everything the home page needs in one call: carousel sections,
-- destinations and featured reviews (see docs/carousels.md for the shape).
--
-- security definer: the featured reviews show the author's first name and
-- avatar, and profiles are not readable by guests. So the public visibility
-- rules are written out here, identical to the "tours public read" policy:
-- published, not deleted, organizer's account active. Reviews: published, of
-- a visible tour, author not blocked; public fields only.
--
-- Sections are ranked on plain tour columns first; full cards are built by
-- get_tour_cards() for the chosen tours only (at most 72), which keeps the
-- call fast as the catalog grows.
create or replace function public.get_home_feed()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with visible as materialized (
    select
      t.id, t.slug, t.title, t.average_rating, t.total_reviews, t.published_at, t.duration_hours,
      (t.is_promoted and coalesce(t.promoted_until > now(), false)) as is_promoted
    from public.tours t
    join public.organizer_profiles o on o.id = t.organizer_id
    join public.profiles p on p.id = o.user_id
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
        'photos', to_jsonb(c.photos)
      ) as card
    from public.get_tour_cards(array(select distinct id from picked)) c
  ),
  sections as (
    select
      d.ord, d.key, d.title, d.see_all_query, d.min_items,
      coalesce((
        select jsonb_agg(c.card order by p.n)
        from picked p join cards c on c.id = p.id
        where p.key = d.key
      ), '[]'::jsonb) as items
    from (values
      (1, 'recommended', 'Рекомендуем', 'promoted=1&sort=rating', 1),
      (2, 'top_rated', 'Лучшие туры', 'min_reviews=3&sort=rating', 3),
      (3, 'one_day', 'Однодневные поездки', 'max_hours=24&sort=rating', 3),
      (4, 'near_bishkek', 'Рядом с Бишкеком',
        'region=' || array_to_string((select ids from near_bishkek), ',') || '&sort=rating', 3),
      (5, 'horse', 'Конные туры',
        'category=' || coalesce((select id::text from horse), '') || '&sort=rating', 3),
      (6, 'new', 'Новые на Tourricon', 'sort=new', 3)
    ) as d(ord, key, title, see_all_query, min_items)
  ),
  destinations as (
    select
      l.id as location_id,
      l.slug as location_slug,
      l.name_ru as name,
      r.name_ru as region_name,
      count(*) as tours_count
    from visible v
    join public.tour_locations tl on tl.tour_id = v.id
    join public.locations l on l.id = tl.location_id
    join public.regions r on r.id = l.region_id
    group by l.id, l.slug, l.name_ru, r.name_ru
    order by count(*) desc, l.name_ru
    limit 8
  ),
  destination_covers as (
    -- The cover of the best-rated tour there that has a photo (first photo,
    -- in the same order as the card's photos).
    select
      d.*,
      (select m.url
         from public.tour_locations tl
         join visible v on v.id = tl.tour_id
         join lateral (
           select m.url from public.tour_media m
           where m.tour_id = v.id
           order by m.is_cover desc, m.sort_order, m.created_at, m.id
           limit 1
         ) m on true
        where tl.location_id = d.location_id
        order by v.average_rating desc, v.total_reviews desc, v.published_at desc nulls last, v.id
        limit 1) as cover_url
    from destinations d
  ),
  featured_reviews as (
    select *
    from (
      select
        rv.id,
        rv.rating,
        btrim(rv.text) as text,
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
          'created_at', f.created_at,
          'tourist_name', f.tourist_name,
          'tourist_avatar_url', f.tourist_avatar_url,
          'tour_title', f.tour_title,
          'tour_slug', f.tour_slug)
        order by f.created_at desc, f.id)
      from featured_reviews f
    ), '[]'::jsonb)
  )
$$;

revoke all on function public.get_home_feed() from public;
grant execute on function public.get_home_feed() to anon, authenticated;

-- ============ similar tours ============
-- Public tours sharing a region or a category with the given one, the most
-- shared first, then by rating. Never the tour itself; nothing for a tour
-- that is not public.
--
-- security definer, like get_home_feed: it reads public data only and writes
-- out the same visibility rules (for the given tour and for the results).
-- Under RLS the link-table policies would re-check every row, which made the
-- call about 3.5 times slower for guests (measured on 2,000 tours).
-- Candidates are scored on the link tables first; full cards are built for
-- the returned tours only.
create or replace function public.get_similar_tours(p_tour_id uuid, p_limit integer default 8)
returns setof public.tour_card
language sql
stable
security definer
set search_path = public
as $$
  with source as (
    -- Only a public tour has similar tours.
    select t.id
    from public.tours t
    where t.id = p_tour_id
      and t.status = 'published'
      and t.deleted_at is null
      and public.is_active_organizer(t.organizer_id)
  ),
  source_regions as (
    select distinct l.region_id
    from public.tour_locations tl
    join public.locations l on l.id = tl.location_id
    where tl.tour_id in (select id from source)
  ),
  source_categories as (
    select tc.category_id
    from public.tour_categories tc
    where tc.tour_id in (select id from source)
  ),
  shared as (
    -- One row per shared region or category of each other tour.
    select x.tour_id, count(*) as shared
    from (
      select distinct tl.tour_id, l.region_id as ref
      from public.tour_locations tl
      join public.locations l on l.id = tl.location_id
      where l.region_id in (select region_id from source_regions)
      union all
      select tc.tour_id, tc.category_id
      from public.tour_categories tc
      where tc.category_id in (select category_id from source_categories)
    ) x
    where x.tour_id <> p_tour_id
    group by x.tour_id
  ),
  top as (
    select s.tour_id, s.shared, t.average_rating, t.total_reviews, t.published_at
    from shared s
    join public.tours t on t.id = s.tour_id
    where t.status = 'published'
      and t.deleted_at is null
      and public.is_active_organizer(t.organizer_id)
    order by s.shared desc, t.average_rating desc, t.total_reviews desc, t.published_at desc nulls last, t.id
    limit least(greatest(coalesce(p_limit, 8), 1), 24)
  )
  select c.*
  from top
  join public.get_tour_cards(array(select tour_id from top)) c on c.id = top.tour_id
  order by top.shared desc, top.average_rating desc, top.total_reviews desc, top.published_at desc nulls last, c.id
$$;

revoke all on function public.get_similar_tours(uuid, integer) from public;
grant execute on function public.get_similar_tours(uuid, integer) to anon, authenticated;

-- ============ indexes ============
-- Already there: tour_media (tour_id, sort_order), tour_categories (category_id),
-- tour_locations (location_id). Added: the rest of what the feed, the catalog
-- and similar tours filter and sort by; the rating and duration ones cover
-- public tours only.
create index if not exists tours_status_deleted_published_idx
  on public.tours (status, deleted_at, published_at desc);
create index if not exists tours_public_rating_idx
  on public.tours (average_rating desc, total_reviews desc)
  where status = 'published' and deleted_at is null;
create index if not exists tours_public_duration_idx
  on public.tours (duration_hours)
  where status = 'published' and deleted_at is null;
create index if not exists reviews_status_created_idx
  on public.reviews (status, created_at desc);
