-- ============ dual-mode accounts: tourist + organizer in one account ============
-- Every account is a tourist. It becomes an organizer by owning a row in
-- organizer_profiles (become_organizer()); the interface switches between the
-- two modes with active_mode. Admin rights are the is_admin flag.
--
-- Permissions never depend on active_mode: it is only an interface setting.
-- Organizer rights come from owning organizer_profiles, admin rights from
-- is_admin, and a blocked account (status = 'blocked') can do nothing.
--
-- profiles.role stays for now because the current interface still reads it.
-- It is kept in sync where that keeps the old interface working, and is no
-- longer used by any permission check.

-- ============ columns ============
alter table public.profiles
  add column is_admin boolean not null default false,
  add column active_mode text not null default 'tourist'
    constraint profiles_active_mode_check check (active_mode in ('tourist', 'organizer'));

-- Both are readable through the existing table-level select grant and never
-- writable by clients (the update grant lists name, avatar_url, phone only):
-- active_mode changes through set_active_mode(), is_admin through admin_set_admin().

-- ============ data transfer ============
update public.profiles set is_admin = true where role = 'admin';

update public.profiles p set active_mode = 'organizer'
where exists (select 1 from public.organizer_profiles o where o.user_id = p.id);

-- ============ helpers ============
-- Admin = the is_admin flag on an active account.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_admin and p.status = 'active'
  )
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Organizer = owns an organizer profile (whatever the active mode).
create or replace function public.is_organizer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.organizer_profiles o where o.user_id = auth.uid())
$$;

revoke all on function public.is_organizer() from public, anon;
grant execute on function public.is_organizer() to authenticated;

-- Id of the caller's organizer profile, or null.
create or replace function public.current_organizer_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select o.id from public.organizer_profiles o where o.user_id = auth.uid()
$$;

revoke all on function public.current_organizer_id() from public, anon;
grant execute on function public.current_organizer_id() to authenticated;

-- my_organizer_id() backs the organizer's own-tour policies and every
-- organizer write (save_tour, submit_tour_for_review, set_tour_hidden,
-- soft_delete_tour, reply_to_review). A blocked account gets null, so all of
-- those refuse it.
create or replace function public.my_organizer_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select o.id
  from public.organizer_profiles o
  join public.profiles p on p.id = o.user_id
  where o.user_id = auth.uid() and p.status = 'active'
$$;

-- Tours are public while their owner's account is active (no role check any more).
create or replace function public.is_active_organizer(_organizer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.organizer_profiles o
    join public.profiles p on p.id = o.user_id
    where o.id = _organizer_id and p.status = 'active'
  )
$$;

-- Raises unless the caller is signed in and not blocked; returns the caller's id.
create or replace function public.assert_active_user()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
begin
  if _uid is null then
    raise exception 'Нужно войти в аккаунт' using errcode = '42501', hint = 'not_authenticated';
  end if;
  if not public.is_active_user(_uid) then
    raise exception 'Аккаунт заблокирован' using errcode = '42501', hint = 'blocked';
  end if;
  return _uid;
end
$$;

revoke all on function public.assert_active_user() from public, anon, authenticated;

-- ============ sign-up ============
-- The first mode comes from raw_user_meta_data->>'initial_mode'. The current
-- interface still sends the legacy key 'role' (tourist | organizer), which is
-- read when initial_mode is absent. Anything else becomes 'tourist'. No
-- organizer profile is created here (onboarding calls become_organizer()),
-- and is_admin is always false.
-- Compatibility while profiles.role exists: role mirrors the first mode, so
-- the current interface still sends new organizers to their onboarding.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  _mode text := coalesce(nullif(_meta ->> 'initial_mode', ''), _meta ->> 'role');
  _name text := nullif(btrim(coalesce(_meta ->> 'name', '')), '');
begin
  if _mode is null or _mode not in ('tourist', 'organizer') then
    _mode := 'tourist';
  end if;

  insert into public.profiles (id, role, active_mode, is_admin, name)
  values (new.id, _mode, _mode, false, left(_name, 120))
  on conflict (id) do nothing;

  return new;
end
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

-- ============ modes ============
create or replace function public.set_active_mode(mode text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  if set_active_mode.mode is null or set_active_mode.mode not in ('tourist', 'organizer') then
    raise exception 'Неизвестный режим. Допустимые значения: tourist, organizer'
      using errcode = '22023', hint = 'invalid_mode';
  end if;
  if set_active_mode.mode = 'organizer' and not public.is_organizer() then
    raise exception 'Режим организатора станет доступен после создания профиля организатора'
      using errcode = '42501', hint = 'not_organizer';
  end if;

  update public.profiles p set active_mode = set_active_mode.mode where p.id = _uid;
end
$$;

revoke all on function public.set_active_mode(text) from public, anon;
grant execute on function public.set_active_mode(text) to authenticated;

-- Creates the caller's organizer profile and switches the interface to the
-- organizer mode. The slug is made from display_name by the
-- organizer_profiles_set_slug trigger (transliterated, -2, -3… on clashes).
create or replace function public.become_organizer(
  display_name text,
  type text default 'individual',
  region_id uuid default null,
  city text default null,
  description text default null,
  logo_url text default null,
  phone text default null,
  whatsapp text default null,
  telegram text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _name text := btrim(coalesce(become_organizer.display_name, ''));
  _type text := coalesce(nullif(btrim(coalesce(become_organizer.type, '')), ''), 'individual');
  _description text := nullif(btrim(coalesce(become_organizer.description, '')), '');
  _id uuid;
begin
  if exists (select 1 from public.organizer_profiles o where o.user_id = _uid) then
    raise exception 'Профиль организатора уже создан' using errcode = '23505', hint = 'already_organizer';
  end if;
  if char_length(_name) < 2 or char_length(_name) > 120 then
    raise exception 'Укажите название или имя организатора — от 2 до 120 символов'
      using errcode = '22023', hint = 'invalid_display_name';
  end if;
  if _type not in ('individual', 'company') then
    raise exception 'Тип организатора: individual (частный гид) или company (компания)'
      using errcode = '22023', hint = 'invalid_type';
  end if;
  if become_organizer.region_id is not null
    and not exists (select 1 from public.regions r where r.id = become_organizer.region_id) then
    raise exception 'Регион не найден' using errcode = '22023', hint = 'invalid_region';
  end if;
  if char_length(coalesce(_description, '')) > 1000 then
    raise exception 'Описание — не больше 1000 символов' using errcode = '22023', hint = 'invalid_description';
  end if;
  if char_length(coalesce(become_organizer.city, '')) > 120
    or char_length(coalesce(become_organizer.phone, '')) > 40
    or char_length(coalesce(become_organizer.whatsapp, '')) > 40
    or char_length(coalesce(become_organizer.telegram, '')) > 64
    or char_length(coalesce(become_organizer.logo_url, '')) > 1000 then
    raise exception 'Слишком длинное значение в контактах' using errcode = '22023', hint = 'invalid_text';
  end if;

  insert into public.organizer_profiles
    (user_id, display_name, type, region_id, city, description, logo_url, phone, whatsapp, telegram)
  values (
    _uid, _name, _type, become_organizer.region_id,
    nullif(btrim(coalesce(become_organizer.city, '')), ''),
    _description,
    nullif(btrim(coalesce(become_organizer.logo_url, '')), ''),
    nullif(btrim(coalesce(become_organizer.phone, '')), ''),
    nullif(btrim(coalesce(become_organizer.whatsapp, '')), ''),
    nullif(btrim(coalesce(become_organizer.telegram, '')), '')
  )
  returning id into _id;

  -- Compatibility while profiles.role exists: the current interface routes
  -- by role, so a tourist who became an organizer is shown the organizer cabinet.
  update public.profiles p set
    active_mode = 'organizer',
    role = case when p.role = 'tourist' then 'organizer' else p.role end
  where p.id = _uid;

  return _id;
exception
  when unique_violation then
    raise exception 'Профиль организатора уже создан' using errcode = '23505', hint = 'already_organizer';
end
$$;

revoke all on function public.become_organizer(text, text, uuid, text, text, text, text, text, text)
  from public, anon;
grant execute on function public.become_organizer(text, text, uuid, text, text, text, text, text, text)
  to authenticated;

-- ============ RLS: ownership and blocking ============
-- Profile edits: only an active account.
drop policy "profiles own update" on public.profiles;
create policy "profiles own update" on public.profiles for update to authenticated
  using (id = auth.uid() and public.is_active_user(auth.uid()))
  with check (id = auth.uid() and public.is_active_user(auth.uid()));

-- Any active account may create its own organizer profile (the current
-- onboarding inserts directly; the new one calls become_organizer()).
-- Previously this required role = 'organizer'.
drop policy "organizers own insert" on public.organizer_profiles;
create policy "organizers own insert" on public.organizer_profiles for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_user(auth.uid()));

drop policy "organizers own update" on public.organizer_profiles;
create policy "organizers own update" on public.organizer_profiles for update to authenticated
  using (user_id = auth.uid() and public.is_active_user(auth.uid()))
  with check (user_id = auth.uid() and public.is_active_user(auth.uid()));

-- Uploads (avatars, organizer logos, tour photos): only an active account.
drop policy "avatars own insert" on storage.objects;
create policy "avatars own insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid()));

drop policy "avatars own update" on storage.objects;
create policy "avatars own update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid()))
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid()));

drop policy "organizer logos own insert" on storage.objects;
create policy "organizer logos own insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'organizer-logos' and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid()));

drop policy "organizer logos own update" on storage.objects;
create policy "organizer logos own update" on storage.objects for update to authenticated
  using (bucket_id = 'organizer-logos' and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid()))
  with check (bucket_id = 'organizer-logos' and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid()));

drop policy "tour media own insert" on storage.objects;
create policy "tour media own insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'tour-media' and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid()));

drop policy "tour media own update" on storage.objects;
create policy "tour media own update" on storage.objects for update to authenticated
  using (bucket_id = 'tour-media' and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid()))
  with check (bucket_id = 'tour-media' and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid()));

-- ============ account deletion ============
create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  if exists (select 1 from public.profiles p where p.id = _uid and p.is_admin) then
    raise exception 'admin accounts cannot be deleted here' using errcode = '42501', hint = 'admin';
  end if;
  delete from auth.users where id = _uid;
end
$$;

-- ============ bookings ============
-- Any active account with a confirmed email may book, except its own tours.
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
  _uid uuid := public.assert_active_user();
  _tour public.tours%rowtype;
  _max integer;
  _name text := btrim(coalesce(create_booking.contact_name, ''));
  _phone text := btrim(coalesce(create_booking.contact_phone, ''));
  _email text := nullif(btrim(coalesce(create_booking.contact_email, '')), '');
  _comment text := nullif(btrim(coalesce(create_booking.comment, '')), '');
  _tomorrow date := (now() at time zone 'Asia/Bishkek')::date + 1;
  _id uuid;
begin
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

  if public.tour_owner_id(_tour.id) = _uid then
    raise exception 'Нельзя оставить заявку на собственный тур' using errcode = '42501', hint = 'own_tour';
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

-- Tourist actions only for the booking's tourist, organizer actions only for
-- the tour's owner; nobody may be both sides of one booking.
--   new      -> accepted | rejected   organizer
--   new      -> cancelled             tourist
--   accepted -> cancelled             tourist or organizer
--   accepted -> completed             tourist or organizer, not before desired_date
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
  _uid uuid := public.assert_active_user();
  _b public.bookings%rowtype;
  _is_tourist boolean;
  _is_organizer boolean;
  _reason text := nullif(btrim(coalesce(change_booking_status.reason, '')), '');
  _today date := (now() at time zone 'Asia/Bishkek')::date;
  _allowed boolean := false;
begin
  select * into _b from public.bookings b where b.id = change_booking_status.booking_id for update;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;

  _is_tourist := _b.tourist_id is not distinct from _uid;
  _is_organizer := public.tour_owner_id(_b.tour_id) is not distinct from _uid;
  if not (_is_tourist or _is_organizer) then
    -- Same error as a missing row: don't reveal other people's bookings.
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if _is_tourist and _is_organizer then
    raise exception 'Нельзя быть одновременно туристом и организатором одной заявки'
      using errcode = '42501', hint = 'own_tour';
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

-- ============ reviews ============
create or replace function public.create_review(booking_id uuid, rating integer, text text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _b public.bookings%rowtype;
  _organizer uuid;
  _text text := btrim(coalesce(create_review.text, ''));
  _id uuid;
begin
  select * into _b from public.bookings b where b.id = create_review.booking_id for update;
  if not found or _b.tourist_id is distinct from _uid then
    raise exception 'booking not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  -- Even if a booking on one's own tour exists somehow, it cannot be reviewed.
  if public.tour_owner_id(_b.tour_id) = _uid then
    raise exception 'Нельзя оставить отзыв на собственный тур' using errcode = '42501', hint = 'own_tour';
  end if;
  if _b.status <> 'completed' then
    raise exception 'booking is not completed' using errcode = '42501', hint = 'not_completed';
  end if;
  if coalesce(_b.status_changed_at, _b.updated_at) < now() - interval '60 days' then
    raise exception 'review window has closed' using errcode = '42501', hint = 'too_late';
  end if;
  if exists (select 1 from public.reviews r where r.booking_id = _b.id) then
    raise exception 'review already exists' using errcode = '23505', hint = 'duplicate';
  end if;
  if create_review.rating is null or create_review.rating not between 1 and 5 then
    raise exception 'rating must be 1..5' using errcode = '22023', hint = 'invalid_rating';
  end if;
  if char_length(_text) < 20 or char_length(_text) > 2000 then
    raise exception 'text must be 20..2000 characters' using errcode = '22023', hint = 'invalid_text';
  end if;

  select t.organizer_id into _organizer from public.tours t where t.id = _b.tour_id;

  insert into public.reviews (booking_id, tour_id, organizer_id, tourist_id, rating, text, status)
  values (_b.id, _b.tour_id, _organizer, _uid, create_review.rating, _text, 'published')
  returning id into _id;
  return _id;
exception
  when unique_violation then
    raise exception 'review already exists' using errcode = '23505', hint = 'duplicate';
end
$$;

create or replace function public.update_review(review_id uuid, rating integer, text text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _r public.reviews%rowtype;
  _text text := btrim(coalesce(update_review.text, ''));
begin
  select * into _r from public.reviews r where r.id = update_review.review_id for update;
  if not found or _r.tourist_id is distinct from _uid then
    raise exception 'review not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _r.created_at < now() - interval '7 days' then
    raise exception 'edit window has closed' using errcode = '42501', hint = 'too_late';
  end if;
  if update_review.rating is null or update_review.rating not between 1 and 5 then
    raise exception 'rating must be 1..5' using errcode = '22023', hint = 'invalid_rating';
  end if;
  if char_length(_text) < 20 or char_length(_text) > 2000 then
    raise exception 'text must be 20..2000 characters' using errcode = '22023', hint = 'invalid_text';
  end if;

  update public.reviews r set rating = update_review.rating, text = _text
  where r.id = _r.id;
end
$$;

create or replace function public.reply_to_review(review_id uuid, reply text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _r public.reviews%rowtype;
  _reply text := btrim(coalesce(reply_to_review.reply, ''));
begin
  select * into _r from public.reviews r where r.id = reply_to_review.review_id for update;
  if not found or _r.organizer_id is distinct from public.current_organizer_id() then
    raise exception 'review not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _r.organizer_reply is not null then
    raise exception 'reply already exists' using errcode = '23505', hint = 'duplicate';
  end if;
  if char_length(_reply) < 1 or char_length(_reply) > 1000 then
    raise exception 'reply must be 1..1000 characters' using errcode = '22023', hint = 'invalid_text';
  end if;

  update public.reviews r set organizer_reply = _reply, organizer_replied_at = now()
  where r.id = _r.id;
end
$$;

create or replace function public.report_review(_review_id uuid, _reason text, _comment text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _comment_clean text := nullif(btrim(coalesce(_comment, '')), '');
begin
  if not exists (select 1 from public.reviews r where r.id = _review_id and r.status = 'published') then
    raise exception 'review not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _reason is null or _reason not in ('insult', 'spam', 'off_topic', 'other') then
    raise exception 'invalid reason' using errcode = '22023', hint = 'invalid_reason';
  end if;
  if _reason = 'other' and _comment_clean is null then
    raise exception 'comment is required' using errcode = '22023', hint = 'comment_required';
  end if;
  if char_length(coalesce(_comment_clean, '')) > 1000 then
    raise exception 'comment is too long' using errcode = '22023', hint = 'invalid_comment';
  end if;

  insert into public.review_reports (review_id, reporter_id, reason, comment)
  values (_review_id, _uid, _reason, _comment_clean);
exception
  when unique_violation then
    raise exception 'already reported' using errcode = '23505', hint = 'duplicate';
end
$$;

-- ============ admin ============
-- assert_admin() and every admin_* function go through is_admin() above.

-- Grant or revoke admin rights. Admins cannot remove their own flag.
create or replace function public.admin_set_admin(user_id uuid, value boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _admin uuid := public.assert_admin();
  _old boolean;
begin
  if admin_set_admin.value is null then
    raise exception 'value is required' using errcode = '22023', hint = 'invalid_value';
  end if;
  if admin_set_admin.user_id = _admin and not admin_set_admin.value then
    raise exception 'Нельзя снять права администратора с самого себя' using errcode = '42501', hint = 'self';
  end if;

  select p.is_admin into _old from public.profiles p where p.id = admin_set_admin.user_id for update;
  if not found then
    raise exception 'user not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _old = admin_set_admin.value then
    return;
  end if;

  -- Compatibility while profiles.role exists: the current interface opens
  -- /admin by role = 'admin'.
  update public.profiles p set
    is_admin = admin_set_admin.value,
    role = case
      when admin_set_admin.value then 'admin'
      when p.role <> 'admin' then p.role
      when exists (select 1 from public.organizer_profiles o where o.user_id = p.id) then 'organizer'
      else 'tourist'
    end
  where p.id = admin_set_admin.user_id;

  perform public.log_admin_action('user.admin', 'user', admin_set_admin.user_id,
    jsonb_build_object('is_admin', _old), jsonb_build_object('is_admin', admin_set_admin.value));
end
$$;

revoke all on function public.admin_set_admin(uuid, boolean) from public, anon;
grant execute on function public.admin_set_admin(uuid, boolean) to authenticated;

-- DEPRECATED: the interface moves to admin_set_admin() (admin rights) and
-- become_organizer() (organizer profile). Kept for the current interface;
-- it now also keeps is_admin in line with role = 'admin'.
create or replace function public.admin_set_user_role(_user_id uuid, _role text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _admin uuid := public.assert_admin();
  _old text;
begin
  if _role is null or _role not in ('tourist', 'organizer', 'admin') then
    raise exception 'invalid role' using errcode = '22023', hint = 'invalid_role';
  end if;
  if _user_id = _admin then
    raise exception 'admins cannot change their own role' using errcode = '42501', hint = 'self';
  end if;

  select p.role into _old from public.profiles p where p.id = _user_id for update;
  if not found then
    raise exception 'user not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _old = _role then
    return;
  end if;

  update public.profiles p set role = _role, is_admin = (_role = 'admin') where p.id = _user_id;

  perform public.log_admin_action('user.role', 'user', _user_id,
    jsonb_build_object('role', _old), jsonb_build_object('role', _role));
end
$$;

-- Counts in the dual-mode model: organizers own an organizer profile,
-- tourists are the accounts without one, admins carry the is_admin flag.
create or replace function public.admin_overview_stats()
returns table (
  tourists bigint,
  organizers bigint,
  admins bigint,
  blocked_users bigint,
  published_tours bigint,
  pending_tours bigint,
  edited_tours bigint,
  bookings_new bigint,
  bookings_accepted bigint,
  bookings_rejected bigint,
  bookings_completed bigint,
  bookings_cancelled bigint,
  reviews_published bigint,
  reviews_hidden bigint,
  reports_new bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return query
  select
    (select count(*) from public.profiles p
      where not exists (select 1 from public.organizer_profiles o where o.user_id = p.id)),
    (select count(*) from public.organizer_profiles o),
    (select count(*) from public.profiles p where p.is_admin),
    (select count(*) from public.profiles p where p.status = 'blocked'),
    (select count(*) from public.tours t where t.status = 'published' and t.deleted_at is null),
    (select count(*) from public.tours t where t.status = 'pending_review' and t.deleted_at is null),
    (select count(*) from public.tours t
      where t.status = 'pending_review' and t.edited_after_review and t.deleted_at is null),
    (select count(*) from public.bookings b where b.status = 'new'),
    (select count(*) from public.bookings b where b.status = 'accepted'),
    (select count(*) from public.bookings b where b.status = 'rejected'),
    (select count(*) from public.bookings b where b.status = 'completed'),
    (select count(*) from public.bookings b where b.status = 'cancelled'),
    (select count(*) from public.reviews r where r.status = 'published'),
    (select count(*) from public.reviews r where r.status = 'hidden'),
    (select count(*) from public.review_reports rr where rr.status = 'new');
end
$$;

-- The returned role (and the _role filter) is derived from the new model:
-- 'admin' if is_admin, otherwise 'organizer' if the account owns an
-- organizer profile, otherwise 'tourist'.
create or replace function public.admin_list_users(
  _search text default null,
  _role text default null,
  _status text default null,
  _limit integer default 50,
  _offset integer default 0
)
returns table (
  id uuid,
  email text,
  name text,
  role text,
  status text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  email_confirmed boolean,
  organizer_id uuid,
  organizer_name text,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  _q text := nullif(btrim(coalesce(_search, '')), '');
  _pattern text;
begin
  perform public.assert_admin();
  if _q is not null then
    _pattern := '%' || replace(replace(replace(_q, chr(92), chr(92) || chr(92)), '%', chr(92) || '%'),
      '_', chr(92) || '_') || '%';
  end if;

  return query
  select x.id, x.email, x.name, x.derived_role, x.status, x.created_at, x.last_sign_in_at,
    x.email_confirmed, x.organizer_id, x.organizer_name,
    count(*) over ()
  from (
    select p.id, u.email::text as email, p.name, p.status, p.created_at, u.last_sign_in_at,
      u.email_confirmed_at is not null as email_confirmed, o.id as organizer_id,
      o.display_name as organizer_name,
      case when p.is_admin then 'admin' when o.id is not null then 'organizer' else 'tourist' end
        as derived_role
    from public.profiles p
    left join auth.users u on u.id = p.id
    left join public.organizer_profiles o on o.user_id = p.id
    where (_pattern is null or p.name ilike _pattern or u.email ilike _pattern)
      and (_status is null or p.status = _status)
  ) x
  where (_role is null or x.derived_role = _role)
  order by x.created_at desc, x.id
  limit least(greatest(coalesce(_limit, 50), 1), 100)
  offset greatest(coalesce(_offset, 0), 0);
end
$$;
