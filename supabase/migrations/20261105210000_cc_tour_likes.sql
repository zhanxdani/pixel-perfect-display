-- 👍 on tours and «Популярное» (docs/top-picks.md, «👍 и Популярное»).
--
-- 1) tour_likes: a signed-in person marks a tour with 👍 (once; a second tap
--    takes it back). set_tour_like(p_tour_id, p_on), tour_like_state(p_tour_id).
--    Not one's own tour (like_own_tour), only a tour on the site, only an
--    active account. Only the total is public; who marked what — no one but
--    the person.
-- 2) _tour_popularity(): the score of every tour on the site over the last
--    14 days (Bishkek), a day weighing 0.9 of the day after it:
--      views + clicks (track_tour) + 5 × new 👍 + 10 × requests (no demo),
--    plus 1 for every 👍 of all time. «Популярное» — score ≥ 20 and at least
--    two 👍, the best 12 by score. «Топ-выбор» stays manual (/admin/featured).
-- 3) get_featured(): plus likes ({tour_id: count}) and popular (ids by rank)
--    for the cards and the catalog's «Популярные» order.
--    get_home_feed(): the section popular («Популярное»), see all
--    sort=popular; the rest as before (the live definition, this part added).
--    staff_featured(): the popularity list with 👍, the score and the mark.
--
-- Re-running changes nothing.

-- ---------- 1) 👍 ----------

create table if not exists public.tour_likes (
  tour_id uuid not null references public.tours (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (tour_id, user_id)
);

create index if not exists tour_likes_user_idx on public.tour_likes (user_id, created_at desc);
create index if not exists tour_likes_created_idx on public.tour_likes (created_at);

alter table public.tour_likes enable row level security;
-- A person reads their own marks; everything else goes through the functions.
drop policy if exists "tour_likes own read" on public.tour_likes;
create policy "tour_likes own read" on public.tour_likes
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.tour_likes from anon, authenticated;
grant select on public.tour_likes to authenticated;

create or replace function public.set_tour_like(p_tour_id uuid, p_on boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := auth.uid();
  _on boolean := coalesce(p_on, true);
begin
  if _uid is null
    or not exists (select 1 from public.profiles p where p.id = _uid and p.status = 'active') then
    raise exception 'like_auth_required: Войдите, чтобы отметить тур' using errcode = '42501', hint = 'auth_required';
  end if;
  if p_tour_id is null or not public.tour_is_visible(p_tour_id) then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if exists (
    select 1 from public.tours t
    join public.organizer_profiles o on o.id = t.organizer_id
    where t.id = p_tour_id and o.user_id = _uid
  ) then
    raise exception 'like_own_tour: Свой тур отметить нельзя' using errcode = '42501', hint = 'own_tour';
  end if;

  if _on then
    insert into public.tour_likes (tour_id, user_id) values (p_tour_id, _uid)
    on conflict (tour_id, user_id) do nothing;
  else
    delete from public.tour_likes l where l.tour_id = p_tour_id and l.user_id = _uid;
  end if;

  return jsonb_build_object(
    'liked', _on,
    'likes', (select count(*) from public.tour_likes l where l.tour_id = p_tour_id));
end
$function$;

revoke all on function public.set_tour_like(uuid, boolean) from public, anon;
grant execute on function public.set_tour_like(uuid, boolean) to authenticated;

-- The tour page's button: the total, the person's own mark, their own tour.
create or replace function public.tour_like_state(p_tour_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  select jsonb_build_object(
    'likes', case when public.tour_is_visible(p_tour_id)
      then (select count(*) from public.tour_likes l where l.tour_id = p_tour_id) else 0 end,
    'liked', auth.uid() is not null and exists (
      select 1 from public.tour_likes l where l.tour_id = p_tour_id and l.user_id = auth.uid()),
    'own', auth.uid() is not null and exists (
      select 1 from public.tours t
      join public.organizer_profiles o on o.id = t.organizer_id
      where t.id = p_tour_id and o.user_id = auth.uid()))
$function$;

revoke all on function public.tour_like_state(uuid) from public;
grant execute on function public.tour_like_state(uuid) to anon, authenticated;

-- ---------- 2) the score ----------

create or replace function public._tour_popularity()
returns table (
  tour_id uuid,
  score numeric,
  likes integer,
  likes_recent integer,
  views integer,
  clicks integer,
  requests integer,
  is_popular boolean,
  popular_rank integer
)
language sql
stable
set search_path = public
as $function$
  with today as (
    select (now() at time zone 'Asia/Bishkek')::date as d
  ),
  visible as (
    select t.id, t.average_rating, t.total_reviews, t.published_at
    from public.tours t
    join public.organizer_profiles o on o.id = t.organizer_id
    join public.profiles p on p.id = o.user_id
    where t.status = 'published' and t.deleted_at is null and p.status = 'active'
  ),
  stats as (
    select s.tour_id, sum(s.views)::int as views, sum(s.clicks)::int as clicks,
      sum((s.views + s.clicks) * power(0.9::numeric, today.d - s.day)) as points
    from public.tour_daily_stats s
    cross join today
    where s.day between today.d - 13 and today.d
    group by s.tour_id
  ),
  liked as (
    select x.tour_id, count(*)::int as likes,
      (count(*) filter (where x.age between 0 and 13))::int as likes_recent,
      coalesce(sum(5 * power(0.9::numeric, x.age)) filter (where x.age between 0 and 13), 0) as points
    from (
      select l.tour_id, today.d - (l.created_at at time zone 'Asia/Bishkek')::date as age
      from public.tour_likes l
      cross join today
    ) x
    group by x.tour_id
  ),
  asked as (
    select x.tour_id, count(*)::int as requests, sum(10 * power(0.9::numeric, x.age)) as points
    from (
      select b.tour_id, today.d - (b.created_at at time zone 'Asia/Bishkek')::date as age
      from public.bookings b
      cross join today
      -- A day more than the window (the time zones), the window itself below.
      where b.created_at >= now() - interval '15 days'
        and not coalesce(b.is_demo, false)
    ) x
    where x.age between 0 and 13
    group by x.tour_id
  ),
  scored as (
    select v.id as tour_id,
      round(coalesce(s.points, 0) + coalesce(l.points, 0) + coalesce(a.points, 0) + coalesce(l.likes, 0), 1) as score,
      coalesce(l.likes, 0) as likes,
      coalesce(l.likes_recent, 0) as likes_recent,
      coalesce(s.views, 0) as views,
      coalesce(s.clicks, 0) as clicks,
      coalesce(a.requests, 0) as requests,
      v.average_rating, v.total_reviews, v.published_at
    from visible v
    left join stats s on s.tour_id = v.id
    left join liked l on l.tour_id = v.id
    left join asked a on a.tour_id = v.id
  ),
  -- «Популярное»: score ≥ 20 and at least two 👍; the best 12.
  ranked as (
    select sc.tour_id,
      row_number() over (
        order by sc.score desc, sc.likes desc, sc.average_rating desc, sc.total_reviews desc,
          sc.published_at desc nulls last, sc.tour_id) as n
    from scored sc
    where sc.score >= 20 and sc.likes >= 2
  )
  select sc.tour_id, sc.score, sc.likes, sc.likes_recent, sc.views, sc.clicks, sc.requests,
    coalesce(r.n <= 12, false),
    case when r.n <= 12 then r.n::int end
  from scored sc
  left join ranked r on r.tour_id = sc.tour_id
$function$;

revoke all on function public._tour_popularity() from public, anon, authenticated;

-- ---------- 3) the reads ----------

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
    -- «Популярное» (docs/top-picks.md, «Популярное»): its own order by the score.
    select 'popular', p.tour_id, p.popular_rank::bigint
    from public._tour_popularity() p
    join visible v on v.id = p.tour_id
    where p.is_popular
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
      (6, 'new', 'Новые на Tourricon', 'New on Tourricon', 'sort=new', 3),
      (7, 'popular', 'Популярное', 'Popular', 'sort=popular', 3)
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

-- The marks of the site: golden categories, «Топ-выбор» (manual), and now the
-- 👍 counts and «Популярное» (by the score).
create or replace function public.get_featured()
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  with top as (
    select t.id
    from public.tours t
    join public.organizer_profiles o on o.id = t.organizer_id
    join public.profiles p on p.id = o.user_id
    where t.is_top_pick
      and (t.top_pick_until is null or t.top_pick_until > now())
      and t.status = 'published' and t.deleted_at is null and p.status = 'active'
  ),
  pop as materialized (
    select * from public._tour_popularity()
  )
  select jsonb_build_object(
    'gold_categories', coalesce((
      select jsonb_agg(c.id order by c.sort_order, c.id)
      from public.categories c
      where c.is_active and c.is_gold and (c.gold_until is null or c.gold_until > now())
    ), '[]'::jsonb),
    'top_categories', coalesce((
      select jsonb_agg(x.category_id order by x.category_id)
      from (
        select distinct tc.category_id
        from public.tour_categories tc
        join public.categories c on c.id = tc.category_id and c.is_active
        where tc.tour_id in (select id from top)
      ) x
    ), '[]'::jsonb),
    'top_tours', coalesce((select jsonb_agg(id order by id) from top), '[]'::jsonb),
    'likes', coalesce((
      select jsonb_object_agg(p.tour_id, p.likes) from pop p where p.likes > 0
    ), '{}'::jsonb),
    'popular', coalesce((
      select jsonb_agg(p.tour_id order by p.popular_rank) from pop p where p.is_popular
    ), '[]'::jsonb)
  )
$function$;

revoke all on function public.get_featured() from public;
grant execute on function public.get_featured() to anon, authenticated;

create or replace function public.staff_featured()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
begin
  perform public.assert_moderator();
  return jsonb_build_object(
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name_ru, 'icon', c.icon, 'slug', c.slug,
        'is_gold', c.is_gold, 'gold_until', c.gold_until,
        'gold_now', c.is_gold and (c.gold_until is null or c.gold_until > now())
      ) order by c.sort_order, c.name_ru)
      from public.categories c where c.is_active
    ), '[]'::jsonb),
    'top_tours', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'title', t.title, 'slug', t.slug, 'status', t.status,
        'organizer', o.display_name, 'top_pick_until', t.top_pick_until,
        'visible', public.tour_is_visible(t.id),
        'active', t.top_pick_until is null or t.top_pick_until > now()
      ) order by t.title)
      from public.tours t join public.organizer_profiles o on o.id = t.organizer_id
      where t.is_top_pick and t.deleted_at is null
    ), '[]'::jsonb),
    -- The 20 visible tours with the highest score over 14 days (_tour_popularity).
    'popular', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.tour_id, 'title', x.title, 'slug', x.slug, 'is_top_pick', x.is_top_pick,
        'views', x.views, 'clicks', x.clicks, 'requests', x.requests,
        'likes', x.likes, 'score', x.score, 'is_popular', x.is_popular
      ) order by x.score desc, x.title)
      from (
        select p.*, t.title, t.slug, t.is_top_pick
        from public._tour_popularity() p
        join public.tours t on t.id = p.tour_id
        where p.views + p.clicks + p.requests + p.likes > 0
        order by p.score desc, t.title
        limit 20
      ) x
    ), '[]'::jsonb),
    'stats_since', (select min(day) from public.tour_daily_stats)
  );
end
$function$;
