-- ============ Воронка бизнеса: /admin/funnel ============
-- docs/funnel.md, docs/improvement-plan.md (A2).
--
-- admin_funnel(p_from, p_to, p_group) — только администратор (assert_admin).
-- Числа за дни p_from … p_to включительно (даты Бишкека), сгруппированные
-- по p_group:
--   week      — неделя с понедельника (group_key = дата понедельника),
--               все недели периода, и пустые тоже;
--   category  — вид тура (первый по порядку видов, если их у старого тура
--               несколько), «Без вида»;
--   organizer — организатор тура;
--   region    — регион мест тура; места в разных регионах — «Несколько
--               регионов», мест нет — «Без региона»;
--   total     — одна строка за весь период (числа сверху страницы).
-- Тур попадает ровно в одну группу, поэтому суммы по группам равны итогу.
--
-- Откуда числа:
--   views, clicks, whatsapp — tour_daily_stats (пишет track_tour);
--   bookings  — заявки, созданные в эти дни (bookings.created_at);
--   accepted  — из них подтверждённые организатором хоть раз (в истории
--               есть переход в accepted, или статус accepted/completed);
--   completed, rejected, cancelled — из них со статусом сейчас;
--   answered  — из них получившие первый ответ (new → accepted|rejected);
--   response_hours — медиана часов от заявки до первого ответа
--               (booking_status_history), null — ответов нет.
-- Демо-туры и демо-заявки не считаются.
--
-- Только читает. Повторный запуск ничего не меняет.

create or replace function public.admin_funnel(p_from date, p_to date, p_group text)
returns table (
  group_key text,
  group_label text,
  views integer,
  clicks integer,
  whatsapp integer,
  bookings integer,
  accepted integer,
  completed integer,
  rejected integer,
  cancelled integer,
  answered integer,
  response_hours numeric
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  perform public.assert_admin();
  if p_group is null or p_group not in ('week', 'category', 'organizer', 'region', 'total') then
    raise exception 'funnel_invalid_group: Неизвестная группировка'
      using errcode = '22023', hint = 'invalid_group';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 400 then
    raise exception 'funnel_invalid_period: Проверьте даты периода'
      using errcode = '22023', hint = 'invalid_period';
  end if;

  return query
  with
  -- The group of every tour (not used for weeks: a week is the event's day).
  tour_group as (
    select
      t.id as tour_id,
      case p_group
        when 'category' then coalesce(cat.id::text, 'none')
        when 'organizer' then o.id::text
        when 'region' then coalesce(reg.key, 'none')
        else 'total'
      end as gkey,
      case p_group
        when 'category' then coalesce(cat.name_ru, 'Без вида')
        when 'organizer' then o.display_name
        when 'region' then case
          when reg.key is null then 'Без региона'
          when reg.key = 'multi' then 'Несколько регионов'
          else (select r.name_ru from public.regions r where r.id::text = reg.key)
        end
        else 'Всего'
      end as glabel
    from public.tours t
    join public.organizer_profiles o on o.id = t.organizer_id
    left join lateral (
      select c.id, c.name_ru
      from public.tour_categories tc
      join public.categories c on c.id = tc.category_id
      where p_group = 'category' and tc.tour_id = t.id
      order by c.sort_order, c.name_ru, c.id
      limit 1
    ) cat on true
    left join lateral (
      select case
        when count(distinct l.region_id) = 1 then min(l.region_id::text)
        when count(distinct l.region_id) > 1 then 'multi'
      end as key
      from public.tour_locations tl
      join public.locations l on l.id = tl.location_id
      where p_group = 'region' and tl.tour_id = t.id
    ) reg on true
    where not t.is_demo and p_group <> 'week'
  ),
  stats as (
    select s.tour_id, s.day, s.views, s.clicks, s.whatsapp
    from public.tour_daily_stats s
    join public.tours t on t.id = s.tour_id and not t.is_demo
    where s.day between p_from and p_to
  ),
  bk as (
    select
      b.tour_id,
      (b.created_at at time zone 'Asia/Bishkek')::date as day,
      b.status,
      (b.status in ('accepted', 'completed') or exists (
        select 1 from public.booking_status_history h
        where h.booking_id = b.id and h.to_status = 'accepted'
      )) as was_accepted,
      (select extract(epoch from min(h.created_at) - b.created_at) / 3600.0
        from public.booking_status_history h
        where h.booking_id = b.id and h.from_status = 'new'
          and h.to_status in ('accepted', 'rejected')) as hours
    from public.bookings b
    join public.tours t on t.id = b.tour_id and not t.is_demo
    where not b.is_demo
      and (b.created_at at time zone 'Asia/Bishkek')::date between p_from and p_to
  ),
  -- Every event with its group.
  ev as (
    select
      coalesce(tg.gkey, to_char(date_trunc('week', s.day), 'YYYY-MM-DD')) as gkey,
      coalesce(tg.glabel, to_char(date_trunc('week', s.day), 'YYYY-MM-DD')) as glabel,
      s.views, s.clicks, s.whatsapp,
      0 as bookings, false as is_accepted, null::text as status, null::numeric as hours, false as is_booking
    from stats s left join tour_group tg on tg.tour_id = s.tour_id
    union all
    select
      coalesce(tg.gkey, to_char(date_trunc('week', b.day), 'YYYY-MM-DD')),
      coalesce(tg.glabel, to_char(date_trunc('week', b.day), 'YYYY-MM-DD')),
      0, 0, 0,
      1, b.was_accepted, b.status, b.hours, true
    from bk b left join tour_group tg on tg.tour_id = b.tour_id
  ),
  agg as (
    select
      e.gkey,
      min(e.glabel) as glabel,
      sum(e.views)::int as views,
      sum(e.clicks)::int as clicks,
      sum(e.whatsapp)::int as whatsapp,
      sum(e.bookings)::int as bookings,
      count(*) filter (where e.is_accepted)::int as accepted,
      count(*) filter (where e.status = 'completed')::int as completed,
      count(*) filter (where e.status = 'rejected')::int as rejected,
      count(*) filter (where e.status = 'cancelled')::int as cancelled,
      count(e.hours)::int as answered,
      round((percentile_cont(0.5) within group (order by e.hours))::numeric, 1) as response_hours
    from ev e
    group by e.gkey
  ),
  -- Weeks without numbers are rows too (the chart shows them as zero);
  -- «total» is one row even for an empty period.
  frame as (
    select to_char(w, 'YYYY-MM-DD') as gkey, to_char(w, 'YYYY-MM-DD') as glabel
    from generate_series(date_trunc('week', p_from::timestamp), p_to::timestamp, interval '7 days') w
    where p_group = 'week'
    union all
    select 'total', 'Всего' where p_group = 'total'
  )
  select
    coalesce(a.gkey, f.gkey),
    coalesce(a.glabel, f.glabel),
    coalesce(a.views, 0),
    coalesce(a.clicks, 0),
    coalesce(a.whatsapp, 0),
    coalesce(a.bookings, 0),
    coalesce(a.accepted, 0),
    coalesce(a.completed, 0),
    coalesce(a.rejected, 0),
    coalesce(a.cancelled, 0),
    coalesce(a.answered, 0),
    a.response_hours
  from agg a
  full join frame f on f.gkey = a.gkey
  order by
    case when p_group = 'week' then coalesce(a.gkey, f.gkey) end,
    coalesce(a.bookings, 0) desc,
    coalesce(a.views, 0) desc,
    coalesce(a.glabel, f.glabel);
end
$$;
revoke all on function public.admin_funnel(date, date, text) from public, anon;
grant execute on function public.admin_funnel(date, date, text) to authenticated;
