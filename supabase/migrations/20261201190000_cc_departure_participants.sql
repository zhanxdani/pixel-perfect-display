-- ============ The participants of a departure ============
-- docs/departures.md («Участники выезда»), docs/improvement-plan.md (O1).
--
-- Before a departure the guide needs a list: who goes, their phones, how many
-- people, and on the day — who came.
--
--   booking_attendance — one mark per booking: present / no_show, when and by
--     whom. Closed for the client (revoke all): written by
--     organizer_mark_attendance, read by the two functions below. marked_by
--     has no foreign key, as tours.review_claimed_by: a deleted account's mark
--     stays a plain id and the table stays out of the account deletion rules
--     (docs/account-deletion.md). The booking's row going away takes its mark.
--   organizer_departure_participants(p_departure_id) — the tour's owner only:
--     the tour (with its start point), the departure, the confirmed bookings
--     (accepted and completed: a guide may already have marked the trip as
--     done) with their marks, and the new ones apart.
--   organizer_date_participants(p_tour_id, p_date) — the same for a date
--     without a departure: «Другая дата» of a group tour or a date of an
--     individual tour, by bookings.desired_date (the bookings of a departure
--     on that day too: their desired_date is the departure's).
--   organizer_mark_attendance(p_booking_id, p_status) — the tour's owner
--     only, a confirmed booking only, on the day of the trip or later
--     (Asia/Bishkek). p_status null takes the mark back.
--
-- Errors (`code: text`): tour_not_found, departure_not_found,
-- booking_not_found, attendance_not_accepted, attendance_too_early,
-- attendance_invalid_status.

create table if not exists public.booking_attendance (
  booking_id uuid primary key references public.bookings (id) on delete cascade,
  status text not null check (status in ('present', 'no_show')),
  marked_at timestamptz not null default now(),
  marked_by uuid not null
);

alter table public.booking_attendance enable row level security;
revoke all on table public.booking_attendance from anon, authenticated;

-- The bookings of one list: confirmed ones with their marks, new ones apart,
-- and the people who go. _departure_id given — the departure's bookings;
-- otherwise every booking of the tour for that date.
create or replace function public._participants_lists(_tour_id uuid, _date date, _departure_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  with bk as (
    select b.*, a.status as mark, a.marked_at
    from public.bookings b
    left join public.booking_attendance a on a.booking_id = b.id
    where b.tour_id = _tour_id
      and b.status in ('new', 'accepted', 'completed')
      and case when _departure_id is not null then b.departure_id = _departure_id
               else b.desired_date = _date end
  ),
  people as (
    select r.status, jsonb_build_object(
        'id', r.id,
        'status', r.status,
        'contact_name', r.contact_name,
        'contact_phone', r.contact_phone,
        'contact_email', r.contact_email,
        'participants_count', r.participants_count,
        'comment', r.comment,
        'language', r.language,
        'created_at', r.created_at,
        'group', case when r.group_trip_id is not null then public._booking_group(r.id) end,
        'attendance', r.mark,
        'marked_at', r.marked_at) as row,
      r.created_at, r.id
    from bk r
  )
  select jsonb_build_object(
    'accepted', coalesce((select jsonb_agg(p.row order by p.created_at, p.id)
      from people p where p.status in ('accepted', 'completed')), '[]'::jsonb),
    'new', coalesce((select jsonb_agg(p.row order by p.created_at, p.id)
      from people p where p.status = 'new'), '[]'::jsonb),
    'going', coalesce((select sum(r.participants_count) from bk r
      where r.status in ('accepted', 'completed')), 0),
    'waiting', coalesce((select sum(r.participants_count) from bk r where r.status = 'new'), 0),
    'present', coalesce((select sum(r.participants_count) from bk r
      where r.status in ('accepted', 'completed') and r.mark = 'present'), 0),
    'no_show', coalesce((select sum(r.participants_count) from bk r
      where r.status in ('accepted', 'completed') and r.mark = 'no_show'), 0))
$function$;
revoke all on function public._participants_lists(uuid, date, uuid) from public, anon, authenticated;

-- The tour as the list's header shows it.
create or replace function public._participants_tour(_t public.tours)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  select jsonb_build_object('id', _t.id, 'title', _t.title, 'slug', _t.slug, 'status', _t.status,
    'format', _t.format, 'start_point', _t.start_point, 'max_participants', _t.max_participants)
$function$;
revoke all on function public._participants_tour(public.tours) from public, anon, authenticated;

create or replace function public.organizer_departure_participants(p_departure_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _d public.tour_departures%rowtype;
  _t public.tours%rowtype;
  _today date := (now() at time zone 'Asia/Bishkek')::date;
begin
  select * into _d from public.tour_departures d where d.id = p_departure_id;
  if found then
    select * into _t from public.tours t where t.id = _d.tour_id and t.deleted_at is null;
  end if;
  if _t.id is null or public.tour_owner_id(_t.id) is distinct from _uid then
    raise exception 'departure_not_found: Выезд не найден'
      using errcode = 'P0002', hint = 'departure_not_found';
  end if;

  return jsonb_build_object(
    'tour', public._participants_tour(_t),
    'departure', jsonb_build_object('id', _d.id, 'starts_on', _d.starts_on, 'seats', _d.seats,
      'taken', public._departure_taken(_d.id), 'status', _d.status),
    'date', _d.starts_on,
    'can_mark', _d.starts_on <= _today,
    'generated_at', now())
    || public._participants_lists(_t.id, _d.starts_on, _d.id);
end
$function$;
revoke all on function public.organizer_departure_participants(uuid) from public, anon;
grant execute on function public.organizer_departure_participants(uuid) to authenticated;

create or replace function public.organizer_date_participants(p_tour_id uuid, p_date date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _t public.tours := public._own_tour(p_tour_id);
  _today date := (now() at time zone 'Asia/Bishkek')::date;
begin
  if p_date is null then
    raise exception 'departure_not_found: Дата не указана'
      using errcode = '22023', hint = 'departure_not_found';
  end if;

  return jsonb_build_object(
    'tour', public._participants_tour(_t),
    'departure', null,
    'date', p_date,
    'can_mark', p_date <= _today,
    'generated_at', now())
    || public._participants_lists(_t.id, p_date, null);
end
$function$;
revoke all on function public.organizer_date_participants(uuid, date) from public, anon;
grant execute on function public.organizer_date_participants(uuid, date) to authenticated;

create or replace function public.organizer_mark_attendance(p_booking_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _b public.bookings%rowtype;
  _day date;
  _at timestamptz;
begin
  select * into _b from public.bookings b where b.id = p_booking_id;
  if not found or public.tour_owner_id(_b.tour_id) is distinct from _uid
    or not exists (select 1 from public.tours t where t.id = _b.tour_id and t.deleted_at is null) then
    raise exception 'booking_not_found: Заявка не найдена'
      using errcode = 'P0002', hint = 'booking_not_found';
  end if;
  if p_status is not null and p_status not in ('present', 'no_show') then
    raise exception 'attendance_invalid_status: Неизвестная отметка'
      using errcode = '22023', hint = 'attendance_invalid_status';
  end if;
  if _b.status not in ('accepted', 'completed') then
    raise exception 'attendance_not_accepted: Отметить можно только подтверждённую заявку'
      using errcode = '22023', hint = 'attendance_not_accepted';
  end if;
  _day := coalesce((select d.starts_on from public.tour_departures d where d.id = _b.departure_id),
    _b.desired_date);
  if _day > (now() at time zone 'Asia/Bishkek')::date then
    raise exception 'attendance_too_early: Отметить можно в день выезда и позже'
      using errcode = '22023', hint = 'attendance_too_early';
  end if;

  if p_status is null then
    delete from public.booking_attendance a where a.booking_id = _b.id;
    return jsonb_build_object('booking_id', _b.id, 'status', null, 'marked_at', null);
  end if;

  insert into public.booking_attendance (booking_id, status, marked_at, marked_by)
  values (_b.id, p_status, now(), _uid)
  on conflict (booking_id) do update
    set status = excluded.status, marked_at = excluded.marked_at, marked_by = excluded.marked_by
  returning marked_at into _at;
  return jsonb_build_object('booking_id', _b.id, 'status', p_status, 'marked_at', _at);
end
$function$;
revoke all on function public.organizer_mark_attendance(uuid, text) from public, anon;
grant execute on function public.organizer_mark_attendance(uuid, text) to authenticated;

insert into public.cc_migration_marks(name) values ('20261201190000_cc_departure_participants') on conflict do nothing;
