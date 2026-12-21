-- The ticket of a confirmed booking: Apple Wallet and the tour-day Live
-- Activity of the iOS app (docs/ios-wallet.md; docs/ios-native-plan.md, step 6).
--
-- 1) tour_meeting: the hour people gather and the coordinates of the meeting
--    point. The database kept only the date of a trip and the meeting point
--    as text (tours.start_point); a pass that shows up near the place and the
--    hour, and a countdown, need both as data. A tour without a row keeps
--    working: its ticket carries the date and the text only.
-- 2) set_tour_meeting / get_tour_meeting: the tour's organizer (or an
--    administrator) writes and reads them.
-- 3) my_tour_tickets: exactly the fields a ticket shows, for the signed-in
--    traveller's own accepted bookings. The Edge Function wallet-pass calls it
--    with the traveller's session, so «whose booking is it» is decided here.
--
-- The table is not readable directly: everything goes through the functions.

-- ---------- 1) the hour and the place ----------
create table if not exists public.tour_meeting (
  tour_id uuid primary key references public.tours(id) on delete cascade,
  -- The clock at the meeting point, not UTC.
  meeting_time time,
  -- The IANA zone of that clock; a tour abroad has its own.
  time_zone text not null default 'Asia/Bishkek',
  lat double precision,
  lng double precision,
  updated_at timestamptz not null default now(),
  constraint tour_meeting_coords_check check (
    (lat is null and lng is null)
    or (lat between -90 and 90 and lng between -180 and 180)
  ),
  constraint tour_meeting_not_empty_check check (meeting_time is not null or lat is not null)
);
alter table public.tour_meeting enable row level security;
revoke all on table public.tour_meeting from anon, authenticated;

-- ---------- 2) the organizer writes and reads ----------
-- The caller may manage the tour's meeting: its organizer, or an administrator.
create or replace function public._tour_meeting_assert(p_tour_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _owner uuid;
begin
  select t.organizer_id into _owner from public.tours t where t.id = p_tour_id and t.deleted_at is null;
  if _owner is null then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002', hint = 'tour_not_found';
  end if;
  if _owner is distinct from public.my_organizer_id() and not public.is_admin() then
    raise exception 'forbidden: Это не ваш тур' using errcode = '42501', hint = 'forbidden';
  end if;
end
$$;
revoke all on function public._tour_meeting_assert(uuid) from public, anon, authenticated;

create or replace function public._tour_meeting_json(p_tour_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select jsonb_build_object(
        'time', to_char(m.meeting_time, 'HH24:MI'), 'time_zone', m.time_zone,
        'lat', m.lat, 'lng', m.lng)
     from public.tour_meeting m where m.tour_id = p_tour_id),
    jsonb_build_object('time', null, 'time_zone', 'Asia/Bishkek', 'lat', null, 'lng', null))
$$;
revoke all on function public._tour_meeting_json(uuid) from public, anon, authenticated;

-- {time: "07:30" | null, time_zone, lat, lng}
create or replace function public.get_tour_meeting(p_tour_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public._tour_meeting_assert(p_tour_id);
  return public._tour_meeting_json(p_tour_id);
end
$$;
revoke all on function public.get_tour_meeting(uuid) from public, anon;
grant execute on function public.get_tour_meeting(uuid) to authenticated;

-- p_time: «HH:MM» on the clock of the meeting point, or null. p_lat and p_lng:
-- both or neither. p_time_zone: an IANA name, «Asia/Bishkek» when left out.
-- With no time and no coordinates the row is removed.
create or replace function public.set_tour_meeting(
  p_tour_id uuid,
  p_time text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_time_zone text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _raw text := nullif(btrim(coalesce(p_time, '')), '');
  _time time;
  _zone text := coalesce(nullif(btrim(coalesce(p_time_zone, '')), ''), 'Asia/Bishkek');
begin
  perform public._tour_meeting_assert(p_tour_id);
  if _raw is not null then
    if _raw !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
      raise exception 'meeting_invalid_time: Время сбора — в виде ЧЧ:ММ' using errcode = '22023', hint = 'invalid_time';
    end if;
    _time := _raw::time;
  end if;
  if (p_lat is null) <> (p_lng is null) then
    raise exception 'meeting_invalid_place: Нужны обе координаты — широта и долгота' using errcode = '22023', hint = 'invalid_place';
  end if;
  if p_lat is not null and (p_lat not between -90 and 90 or p_lng not between -180 and 180) then
    raise exception 'meeting_invalid_place: Широта — от -90 до 90, долгота — от -180 до 180' using errcode = '22023', hint = 'invalid_place';
  end if;
  if not exists (select 1 from pg_timezone_names z where z.name = _zone) then
    raise exception 'meeting_invalid_zone: Неизвестный часовой пояс «%»', _zone using errcode = '22023', hint = 'invalid_zone';
  end if;

  if _time is null and p_lat is null then
    delete from public.tour_meeting where tour_id = p_tour_id;
  else
    insert into public.tour_meeting (tour_id, meeting_time, time_zone, lat, lng, updated_at)
    values (p_tour_id, _time, _zone, p_lat, p_lng, now())
    on conflict (tour_id) do update
      set meeting_time = excluded.meeting_time, time_zone = excluded.time_zone,
          lat = excluded.lat, lng = excluded.lng, updated_at = now();
  end if;
  return public._tour_meeting_json(p_tour_id);
end
$$;
revoke all on function public.set_tour_meeting(uuid, text, double precision, double precision, text) from public, anon;
grant execute on function public.set_tour_meeting(uuid, text, double precision, double precision, text) to authenticated;

-- ---------- 3) the traveller's tickets ----------
-- The caller's accepted bookings as tickets, the nearest first:
--   [{booking_id, reference, date, people, traveller,
--     tour: {slug, title}, duration_hours,
--     meeting: {place, time, time_zone, day_starts_at, starts_at, lat, lng},
--     ends_at, organizer: {name, phone, whatsapp, telegram}, version}]
-- Without p_booking_id: the trips from yesterday (Bishkek) on, 20 at most —
-- yesterday, because a trip of several days is still going. With it: that
-- booking alone, whatever its date; an empty list when it is not the caller's
-- or not accepted, so the answer does not tell whether such a booking exists.
--
-- day_starts_at is midnight of the trip's date at the meeting point.
-- starts_at is set only when the organizer gave the hour; ends_at only when
-- the tour also has a duration. «version» changes when anything a ticket
-- shows may have changed: the app compares it with the ticket it holds.
create or replace function public.my_tour_tickets(p_lang text default 'ru', p_booking_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _lang text := public.i18n_lang(p_lang);
  _from date := (now() at time zone 'Asia/Bishkek')::date - 1;
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
        'booking_id', x.id,
        'reference', upper(left(replace(x.id::text, '-', ''), 8)),
        'date', x.desired_date,
        'people', x.participants_count,
        'traveller', x.contact_name,
        'tour', jsonb_build_object('slug', x.slug, 'title', x.title),
        'duration_hours', x.duration_hours,
        'meeting', jsonb_build_object(
          'place', x.start_point,
          'time', to_char(x.meeting_time, 'HH24:MI'),
          'time_zone', x.time_zone,
          'day_starts_at', x.day_starts_at,
          'starts_at', x.starts_at,
          'lat', x.lat, 'lng', x.lng),
        'ends_at', x.starts_at + make_interval(secs => x.duration_hours * 3600),
        'organizer', jsonb_build_object(
          'name', x.display_name, 'phone', x.phone, 'whatsapp', x.whatsapp, 'telegram', x.telegram),
        'version', to_char(x.changed_at at time zone 'UTC', 'YYYYMMDD"T"HH24MISS"Z"'))
      order by x.desired_date, x.id), '[]'::jsonb)
    from (
      select b.id, b.desired_date, b.participants_count, b.contact_name,
        t.slug, coalesce(tt.title, t.title) as title, t.duration_hours,
        nullif(btrim(t.start_point), '') as start_point,
        m.meeting_time, coalesce(m.time_zone, 'Asia/Bishkek') as time_zone, m.lat, m.lng,
        b.desired_date::timestamp at time zone coalesce(m.time_zone, 'Asia/Bishkek') as day_starts_at,
        case when m.meeting_time is not null
          then (b.desired_date + m.meeting_time) at time zone m.time_zone end as starts_at,
        o.display_name, nullif(btrim(o.phone), '') as phone,
        nullif(btrim(o.whatsapp), '') as whatsapp, nullif(btrim(o.telegram), '') as telegram,
        greatest(b.updated_at, t.updated_at, o.updated_at, m.updated_at, tt.updated_at) as changed_at
      from public.bookings b
      join public.tours t on t.id = b.tour_id
      join public.organizer_profiles o on o.id = t.organizer_id
      left join public.tour_meeting m on m.tour_id = t.id
      left join public.tour_translations tt
        on tt.tour_id = t.id and tt.lang = _lang and _lang <> t.original_language
      where b.tourist_id = _uid and b.status = 'accepted'
        and (case when p_booking_id is null then b.desired_date >= _from else b.id = p_booking_id end)
      order by b.desired_date, b.id
      limit 20
    ) x
  );
end
$$;
revoke all on function public.my_tour_tickets(text, uuid) from public, anon;
grant execute on function public.my_tour_tickets(text, uuid) to authenticated;

insert into public.cc_migration_marks(name) values ('20261218150000_cc_wallet_tickets') on conflict do nothing;
