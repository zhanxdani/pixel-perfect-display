-- ============ Аналитика тура для организатора ============
-- docs/funnel.md («Аналитика тура для организатора»), docs/improvement-plan.md (O2).
--
-- tour_daily_stats stays readable by moderators only (its policy is not
-- touched): an organizer gets their own numbers through these two functions,
-- security definer, and never sees a row of someone else's tour.
--
-- my_tour_stats(p_days) — the signed-in organizer's own tours (not deleted,
--   published at least once) over the last p_days days (7, 30 or 90, Bishkek
--   days, today included): views, clicks, WhatsApp, new 👍, requests, accepted,
--   «заявок на 100 просмотров», the median time to answer; and for each tour
--   the median conversion of the published tours of the same kind (the first
--   kind by categories.sort_order, as admin_funnel) — one number, given only
--   when at least 5 such tours have at least 20 views in the period, so no
--   single tour of another organizer can be read out of it. Plus the
--   organizer's own time to answer over the period
--   (_organizer_response_stats() of 20261129220000_cc_booking_nudges.sql).
-- my_tour_stats_daily(p_tour_id, p_days) — one own tour, a row for every day
--   of the period (empty days with zeros): the chart.
--
-- Numbers are counted as in admin_funnel (20261129200000_cc_admin_funnel.sql):
--   requests  — created on the days of the period (Bishkek), demo ones not;
--   accepted  — of them accepted by the organizer at least once;
--   answer    — the first move of a request from «new» to «accepted» or
--               «rejected» in booking_status_history.
-- Only reads. Applying it again changes nothing.

-- ---------- the period ----------
-- The first day of the last p_days days in Bishkek; an error for any other
-- length than 7, 30 or 90.
create or replace function public._tour_stats_from(p_days integer)
returns date
language plpgsql
stable
set search_path = public
as $$
begin
  if p_days is null or p_days not in (7, 30, 90) then
    raise exception 'stats_invalid_period: Период — 7, 30 или 90 дней'
      using errcode = '22023', hint = 'invalid_period';
  end if;
  return (now() at time zone 'Asia/Bishkek')::date - (p_days - 1);
end
$$;
revoke all on function public._tour_stats_from(integer) from public, anon, authenticated;

-- ---------- my_tour_stats ----------
create or replace function public.my_tour_stats(p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _org uuid := public.my_organizer_id();
  _from date := public._tour_stats_from(p_days);
  _to date := (now() at time zone 'Asia/Bishkek')::date;
  _since timestamptz := (_from::timestamp at time zone 'Asia/Bishkek');
  _tours jsonb;
begin
  if _org is null then
    raise exception 'organizer_required: Нужен профиль организатора' using errcode = '42501';
  end if;

  with
  -- The first kind of every tour (old tours may have several).
  kind as (
    select distinct on (tc.tour_id) tc.tour_id, c.id as category_id, c.name_ru
    from public.tour_categories tc
    join public.categories c on c.id = tc.category_id
    order by tc.tour_id, c.sort_order, c.name_ru, c.id
  ),
  stats as (
    select s.tour_id,
      sum(s.views)::int as views, sum(s.clicks)::int as clicks, sum(s.whatsapp)::int as whatsapp
    from public.tour_daily_stats s
    where s.day between _from and _to
    group by s.tour_id
  ),
  requests as (
    select b.tour_id,
      (b.status in ('accepted', 'completed') or exists (
        select 1 from public.booking_status_history h
        where h.booking_id = b.id and h.to_status = 'accepted')) as was_accepted,
      -- Minutes to the first answer; null — not answered.
      (select greatest(extract(epoch from min(h.created_at) - b.created_at) / 60, 0)
        from public.booking_status_history h
        where h.booking_id = b.id and h.from_status = 'new'
          and h.to_status in ('accepted', 'rejected')
        having min(h.created_at) is not null) as minutes
    from public.bookings b
    where not coalesce(b.is_demo, false)
      and (b.created_at at time zone 'Asia/Bishkek')::date between _from and _to
  ),
  bk as (
    select r.tour_id,
      count(*)::int as bookings,
      count(*) filter (where r.was_accepted)::int as accepted,
      count(r.minutes)::int as answered,
      round((percentile_cont(0.5) within group (order by r.minutes))::numeric)::int as response_minutes
    from requests r
    group by r.tour_id
  ),
  -- The tours of the same kind: published, not demo, with enough views for
  -- their conversion to mean something.
  peer as (
    select k.category_id,
      count(*)::int as tours,
      percentile_cont(0.5) within group (
        order by coalesce(b.bookings, 0) * 100.0 / st.views) as conversion
    from public.tours t
    join kind k on k.tour_id = t.id
    join stats st on st.tour_id = t.id and st.views >= 20
    left join bk b on b.tour_id = t.id
    where t.status = 'published' and t.deleted_at is null and not t.is_demo
      and public.is_active_organizer(t.organizer_id)
    group by k.category_id
  ),
  mine as (
    select t.id, t.slug, t.title, t.status, t.published_at, t.created_at,
      exists (select 1 from public.tour_media m where m.tour_id = t.id and m.is_cover) as has_cover,
      k.category_id, k.name_ru as category_name,
      coalesce(st.views, 0) as views,
      coalesce(st.clicks, 0) as clicks,
      coalesce(st.whatsapp, 0) as whatsapp,
      (select count(*)::int from public.tour_likes l
        where l.tour_id = t.id and (l.created_at at time zone 'Asia/Bishkek')::date between _from and _to) as likes,
      (select count(*)::int from public.tour_likes l where l.tour_id = t.id) as likes_total,
      coalesce(b.bookings, 0) as bookings,
      coalesce(b.accepted, 0) as accepted,
      coalesce(b.answered, 0) as answered,
      b.response_minutes,
      p.tours as peer_tours,
      p.conversion as peer_conversion
    from public.tours t
    left join kind k on k.tour_id = t.id
    left join stats st on st.tour_id = t.id
    left join bk b on b.tour_id = t.id
    left join peer p on p.category_id = k.category_id
    where t.organizer_id = _org
      and t.deleted_at is null
      and (t.published_at is not null or t.status = 'published')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'tour_id', m.id,
      'slug', m.slug,
      'title', m.title,
      'status', m.status,
      'has_cover', m.has_cover,
      'category_id', m.category_id,
      'category_name', m.category_name,
      'views', m.views,
      'clicks', m.clicks,
      'whatsapp', m.whatsapp,
      'likes', m.likes,
      'likes_total', m.likes_total,
      'bookings', m.bookings,
      'accepted', m.accepted,
      'answered', m.answered,
      'conversion', case when m.views > 0 then round(m.bookings * 100.0 / m.views, 1) end,
      'response_minutes', m.response_minutes,
      'peer_tours', coalesce(m.peer_tours, 0),
      'peer_conversion', case when m.peer_tours >= 5 then round(m.peer_conversion::numeric, 1) end)
    order by (m.status = 'published') desc, m.views desc, m.bookings desc, m.published_at desc nulls last, m.id),
    '[]'::jsonb)
  into _tours
  from mine m;

  return jsonb_build_object(
    'days', p_days,
    'from', _from,
    'to', _to,
    'tours', _tours,
    'response', public._organizer_response_stats(_uid, _since));
end
$$;
revoke all on function public.my_tour_stats(integer) from public, anon;
grant execute on function public.my_tour_stats(integer) to authenticated;

-- ---------- my_tour_stats_daily ----------
create or replace function public.my_tour_stats_daily(p_tour_id uuid, p_days integer)
returns table (
  day date,
  views integer,
  clicks integer,
  whatsapp integer,
  likes integer,
  bookings integer,
  accepted integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  _org uuid;
  _from date;
  _to date := (now() at time zone 'Asia/Bishkek')::date;
begin
  perform public.assert_active_user();
  _org := public.my_organizer_id();
  _from := public._tour_stats_from(p_days);
  if _org is null then
    raise exception 'organizer_required: Нужен профиль организатора' using errcode = '42501';
  end if;
  -- Someone else's tour is answered exactly like a tour that does not exist.
  if p_tour_id is null or not exists (
    select 1 from public.tours t
    where t.id = p_tour_id and t.organizer_id = _org and t.deleted_at is null
  ) then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002', hint = 'not_found';
  end if;

  return query
  with days as (
    select d::date as day from generate_series(_from::timestamp, _to::timestamp, interval '1 day') d
  ),
  bk as (
    select (b.created_at at time zone 'Asia/Bishkek')::date as day,
      count(*)::int as bookings,
      count(*) filter (where b.status in ('accepted', 'completed') or exists (
        select 1 from public.booking_status_history h
        where h.booking_id = b.id and h.to_status = 'accepted'))::int as accepted
    from public.bookings b
    where b.tour_id = p_tour_id and not coalesce(b.is_demo, false)
      and (b.created_at at time zone 'Asia/Bishkek')::date between _from and _to
    group by 1
  ),
  lk as (
    select (l.created_at at time zone 'Asia/Bishkek')::date as day, count(*)::int as likes
    from public.tour_likes l
    where l.tour_id = p_tour_id
      and (l.created_at at time zone 'Asia/Bishkek')::date between _from and _to
    group by 1
  )
  select d.day,
    coalesce(s.views, 0),
    coalesce(s.clicks, 0),
    coalesce(s.whatsapp, 0),
    coalesce(lk.likes, 0),
    coalesce(bk.bookings, 0),
    coalesce(bk.accepted, 0)
  from days d
  left join public.tour_daily_stats s on s.tour_id = p_tour_id and s.day = d.day
  left join bk on bk.day = d.day
  left join lk on lk.day = d.day
  order by d.day;
end
$$;
revoke all on function public.my_tour_stats_daily(uuid, integer) from public, anon;
grant execute on function public.my_tour_stats_daily(uuid, integer) to authenticated;

insert into public.cc_migration_marks(name) values ('20261201170000_cc_organizer_analytics') on conflict do nothing;
