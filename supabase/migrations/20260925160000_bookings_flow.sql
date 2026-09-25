-- ============ bookings: read access ============
-- Writes go only through create_booking() / change_booking_status();
-- authenticated users get SELECT and nothing else on the table.

-- Owner (auth user id) of a tour's organizer, regardless of tour visibility,
-- so organizers keep seeing bookings on hidden or deleted tours.
create or replace function public.tour_owner_id(_tour_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select o.user_id
  from public.tours t
  join public.organizer_profiles o on o.id = t.organizer_id
  where t.id = _tour_id
$$;

revoke all on function public.tour_owner_id(uuid) from public, anon;
grant execute on function public.tour_owner_id(uuid) to authenticated;

grant select on public.bookings to authenticated;

create policy "bookings tourist read" on public.bookings for select to authenticated
  using (tourist_id = auth.uid());

create policy "bookings organizer read" on public.bookings for select to authenticated
  using (public.tour_owner_id(tour_id) = auth.uid());

-- One open ('new') request per tourist and tour.
create unique index bookings_one_new_per_tourist_tour
  on public.bookings (tourist_id, tour_id) where status = 'new';

-- ============ create_booking ============
create or replace function public.create_booking(
  tour_id uuid,
  contact_name text,
  contact_phone text,
  contact_email text,
  desired_date date,
  participants_count integer,
  comment text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _tour public.tours%rowtype;
  _max integer;
  _name text := btrim(coalesce(create_booking.contact_name, ''));
  _phone text := btrim(coalesce(create_booking.contact_phone, ''));
  _email text := nullif(btrim(coalesce(create_booking.contact_email, '')), '');
  _comment text := nullif(btrim(coalesce(create_booking.comment, '')), '');
  _tomorrow date := (now() at time zone 'Asia/Bishkek')::date + 1;
  _id uuid;
begin
  if _uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = _uid and p.role = 'tourist' and p.status = 'active'
  ) then
    raise exception 'only tourists can create bookings' using errcode = '42501';
  end if;

  if not exists (
    select 1 from auth.users u where u.id = _uid and u.email_confirmed_at is not null
  ) then
    raise exception 'email not confirmed' using errcode = '42501', hint = 'email_not_confirmed';
  end if;

  select * into _tour from public.tours t where t.id = create_booking.tour_id;
  if not found
    or _tour.status <> 'published'
    or _tour.deleted_at is not null
    or not public.is_active_organizer(_tour.organizer_id) then
    raise exception 'tour is not available' using errcode = 'P0002', hint = 'tour_unavailable';
  end if;

  if char_length(_name) = 0 or char_length(_name) > 120 then
    raise exception 'invalid contact name' using errcode = '22023', hint = 'invalid_name';
  end if;
  if char_length(regexp_replace(_phone, '\D', '', 'g')) not between 7 and 15 then
    raise exception 'invalid contact phone' using errcode = '22023', hint = 'invalid_phone';
  end if;
  if _email is not null and (char_length(_email) > 254 or _email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then
    raise exception 'invalid contact email' using errcode = '22023', hint = 'invalid_email';
  end if;
  if create_booking.desired_date is null or create_booking.desired_date < _tomorrow then
    raise exception 'desired date must be tomorrow or later' using errcode = '22023', hint = 'invalid_date';
  end if;

  _max := coalesce(_tour.max_participants, 50);
  if create_booking.participants_count is null
    or create_booking.participants_count < 1
    or create_booking.participants_count > _max then
    raise exception 'participants must be between 1 and %', _max
      using errcode = '22023', hint = 'invalid_participants';
  end if;
  if _comment is not null and char_length(_comment) > 1000 then
    raise exception 'comment is too long' using errcode = '22023', hint = 'invalid_comment';
  end if;

  if exists (
    select 1 from public.bookings b
    where b.tourist_id = _uid and b.tour_id = _tour.id and b.status = 'new'
  ) then
    raise exception 'booking already exists' using errcode = '23505', hint = 'duplicate';
  end if;

  insert into public.bookings (
    tour_id, tourist_id, contact_name, contact_phone, contact_email,
    desired_date, participants_count, comment, status, status_changed_at
  ) values (
    _tour.id, _uid, _name, _phone, _email,
    create_booking.desired_date, create_booking.participants_count, _comment, 'new', now()
  )
  returning id into _id;

  return _id;
exception
  when unique_violation then
    raise exception 'booking already exists' using errcode = '23505', hint = 'duplicate';
end
$$;

revoke all on function public.create_booking(uuid, text, text, text, date, integer, text)
  from public, anon;
grant execute on function public.create_booking(uuid, text, text, text, date, integer, text)
  to authenticated;

-- ============ change_booking_status ============
-- The only way to change a booking's status. Allowed transitions:
--   new      -> accepted | rejected   organizer of the tour
--   new      -> cancelled             tourist
--   accepted -> cancelled             tourist or organizer
--   accepted -> completed             organizer or tourist, not before desired_date
-- rejected and cancelled require a reason.
create or replace function public.change_booking_status(
  booking_id uuid,
  new_status text,
  reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _b public.bookings%rowtype;
  _is_tourist boolean;
  _is_organizer boolean;
  _reason text := nullif(btrim(coalesce(change_booking_status.reason, '')), '');
  _today date := (now() at time zone 'Asia/Bishkek')::date;
  _allowed boolean := false;
begin
  if _uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select * into _b from public.bookings b where b.id = change_booking_status.booking_id for update;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;

  _is_tourist := _b.tourist_id = _uid;
  _is_organizer := public.tour_owner_id(_b.tour_id) = _uid;
  if not (_is_tourist or _is_organizer) then
    -- Same error as a missing row: don't reveal other people's bookings.
    raise exception 'booking not found' using errcode = 'P0002';
  end if;

  _allowed := case
    when _b.status = 'new' and new_status in ('accepted', 'rejected') then _is_organizer
    when _b.status = 'new' and new_status = 'cancelled' then _is_tourist
    when _b.status = 'accepted' and new_status = 'cancelled' then _is_tourist or _is_organizer
    when _b.status = 'accepted' and new_status = 'completed' then _is_tourist or _is_organizer
    else false
  end;
  if not _allowed then
    raise exception 'transition % -> % is not allowed', _b.status, new_status
      using errcode = '42501', hint = 'transition_not_allowed';
  end if;

  if new_status = 'completed' and _today < _b.desired_date then
    raise exception 'booking cannot be completed before %', _b.desired_date
      using errcode = '22023', hint = 'too_early';
  end if;

  if new_status in ('rejected', 'cancelled') then
    if _reason is null then
      raise exception 'reason is required' using errcode = '22023', hint = 'reason_required';
    end if;
    if char_length(_reason) > 500 then
      raise exception 'reason is too long' using errcode = '22023', hint = 'reason_too_long';
    end if;
  end if;

  update public.bookings b set
    status = new_status,
    status_changed_at = now(),
    cancel_reason = case when new_status in ('rejected', 'cancelled') then _reason else b.cancel_reason end
  where b.id = _b.id;
end
$$;

revoke all on function public.change_booking_status(uuid, text, text) from public, anon;
grant execute on function public.change_booking_status(uuid, text, text) to authenticated;
