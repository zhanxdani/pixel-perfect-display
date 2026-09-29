-- ============ admin panel, part 1 ============
-- Admins read tours and organizer profiles directly (to preview a tour
-- exactly as on the site); every change goes through the admin_* functions
-- below. Each of them checks that the caller is an active admin, and each
-- change is written to admin_audit_log.
-- Needs 20260925190000_reviews.sql (review_reports) to be applied first.

-- ============ helpers ============
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin' and p.status = 'active'
  )
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Raises unless the caller is an active admin; returns the caller's id.
create or replace function public.assert_admin()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501', hint = 'forbidden';
  end if;
  return auth.uid();
end
$$;

revoke all on function public.assert_admin() from public, anon, authenticated;

-- ============ audit log ============
-- Written only by the admin_* functions (no insert grant for clients).
create table public.admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity text not null,
  entity_id uuid,
  old_value jsonb,
  new_value jsonb,
  created_at timestamptz not null default now()
);
create index admin_audit_log_created_idx on public.admin_audit_log(created_at desc);
create index admin_audit_log_entity_idx on public.admin_audit_log(entity, entity_id, created_at desc);

grant select on public.admin_audit_log to authenticated;
grant all on public.admin_audit_log to service_role;
alter table public.admin_audit_log enable row level security;

create policy "admin audit log admin read" on public.admin_audit_log for select to authenticated
  using ((select public.is_admin()));

create or replace function public.log_admin_action(
  _action text,
  _entity text,
  _entity_id uuid,
  _old jsonb,
  _new jsonb
)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.admin_audit_log (admin_id, action, entity, entity_id, old_value, new_value)
  values (auth.uid(), _action, _entity, _entity_id, _old, _new)
$$;

revoke all on function public.log_admin_action(text, text, uuid, jsonb, jsonb)
  from public, anon, authenticated;

-- ============ tours: moderation columns ============
-- submitted_at: when the tour last entered the moderation queue (queue order).
-- admin_hidden_reason: set when an admin hides a published tour; while it is
-- set, the organizer cannot show the tour again — only a new moderation can.
alter table public.tours
  add column submitted_at timestamptz,
  add column admin_hidden_reason text
    constraint tours_admin_hidden_reason_len check (char_length(admin_hidden_reason) <= 500);

create or replace function public.tours_set_submitted_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'pending_review'
    and (tg_op = 'INSERT' or old.status is distinct from 'pending_review') then
    new.submitted_at := now();
  end if;
  return new;
end
$$;

revoke all on function public.tours_set_submitted_at() from public, anon, authenticated;

create trigger tours_set_submitted_at
  before insert or update of status on public.tours
  for each row execute function public.tours_set_submitted_at();

update public.tours set submitted_at = updated_at
where status = 'pending_review' and submitted_at is null;

-- The organizer may show a hidden tour again only if an admin did not hide it.
create or replace function public.set_tour_hidden(_tour_id uuid, _hidden boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _org uuid := public.my_organizer_id();
  _tour public.tours%rowtype;
begin
  select * into _tour from public.tours
  where id = _tour_id and organizer_id = _org and deleted_at is null
  for update;
  if not found then
    raise exception 'tour not found' using errcode = 'P0002';
  end if;

  if _hidden then
    if _tour.status <> 'published' then
      raise exception 'only published tours can be hidden' using errcode = '22023';
    end if;
    update public.tours set status = 'hidden' where id = _tour_id;
  else
    if _tour.status <> 'hidden' or _tour.published_at is null or _tour.edited_after_review
      or _tour.admin_hidden_reason is not null then
      raise exception 'tour cannot be shown without moderation' using errcode = '22023';
    end if;
    update public.tours set status = 'published' where id = _tour_id;
  end if;
end
$$;

-- Tours are public only while their owner is an active user with the
-- organizer role (an admin can now change roles).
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
    where o.id = _organizer_id and p.status = 'active' and p.role = 'organizer'
  )
$$;

-- ============ admin read access ============
-- Admins see every tour in any status (children follow through the tours
-- policies) and every organizer profile, including blocked organizers.
create policy "tours admin read" on public.tours for select to authenticated
  using ((select public.is_admin()));

create policy "organizers admin read" on public.organizer_profiles for select to authenticated
  using ((select public.is_admin()));

-- ============ overview ============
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
    (select count(*) from public.profiles p where p.role = 'tourist'),
    (select count(*) from public.profiles p where p.role = 'organizer'),
    (select count(*) from public.profiles p where p.role = 'admin'),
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

revoke all on function public.admin_overview_stats() from public, anon;
grant execute on function public.admin_overview_stats() to authenticated;

-- ============ users ============
-- Search by name or email, filter by role and status; newest first.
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
    _pattern := '%' || replace(replace(replace(_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return query
  select p.id, u.email::text, p.name, p.role, p.status, p.created_at, u.last_sign_in_at,
    u.email_confirmed_at is not null, o.id, o.display_name,
    count(*) over ()
  from public.profiles p
  left join auth.users u on u.id = p.id
  left join public.organizer_profiles o on o.user_id = p.id
  where (_pattern is null or p.name ilike _pattern or u.email ilike _pattern)
    and (_role is null or p.role = _role)
    and (_status is null or p.status = _status)
  order by p.created_at desc, p.id
  limit least(greatest(coalesce(_limit, 50), 1), 100)
  offset greatest(coalesce(_offset, 0), 0);
end
$$;

revoke all on function public.admin_list_users(text, text, text, integer, integer) from public, anon;
grant execute on function public.admin_list_users(text, text, text, integer, integer) to authenticated;

-- Block or unblock a user. Blocked users lose their cabinet, their tours
-- leave the catalog, and (where the database allows it) sign-in is refused.
create or replace function public.admin_set_user_status(
  _user_id uuid,
  _status text,
  _reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _admin uuid := public.assert_admin();
  _reason_clean text := nullif(btrim(coalesce(_reason, '')), '');
  _old text;
begin
  if _status is null or _status not in ('active', 'blocked') then
    raise exception 'invalid status' using errcode = '22023', hint = 'invalid_status';
  end if;
  if _user_id = _admin then
    raise exception 'admins cannot change their own status' using errcode = '42501', hint = 'self';
  end if;
  if char_length(coalesce(_reason_clean, '')) > 500 then
    raise exception 'reason is too long' using errcode = '22023', hint = 'reason_too_long';
  end if;

  select p.status into _old from public.profiles p where p.id = _user_id for update;
  if not found then
    raise exception 'user not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _old = _status then
    return;
  end if;

  update public.profiles p set status = _status where p.id = _user_id;

  -- Also refuse sign-in and token refresh at the auth level. Best effort: the
  -- profile status above is what the rest of the schema checks.
  begin
    update auth.users u
    set banned_until = case when _status = 'blocked' then now() + interval '100 years' end
    where u.id = _user_id;
  exception when insufficient_privilege or undefined_column then
    null;
  end;

  perform public.log_admin_action(
    case when _status = 'blocked' then 'user.block' else 'user.unblock' end,
    'user',
    _user_id,
    jsonb_build_object('status', _old),
    jsonb_strip_nulls(jsonb_build_object('status', _status, 'reason', _reason_clean))
  );
end
$$;

revoke all on function public.admin_set_user_status(uuid, text, text) from public, anon;
grant execute on function public.admin_set_user_status(uuid, text, text) to authenticated;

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

  update public.profiles p set role = _role where p.id = _user_id;

  perform public.log_admin_action('user.role', 'user', _user_id,
    jsonb_build_object('role', _old), jsonb_build_object('role', _role));
end
$$;

revoke all on function public.admin_set_user_role(uuid, text) from public, anon;
grant execute on function public.admin_set_user_role(uuid, text) to authenticated;

-- ============ tours ============
-- _status: a tour status, 'deleted' for deleted tours, or null for all
-- non-deleted tours. The moderation queue (pending_review) is oldest first.
create or replace function public.admin_list_tours(
  _status text default null,
  _region_id uuid default null,
  _organizer_id uuid default null,
  _search text default null,
  _edited_only boolean default false,
  _limit integer default 50,
  _offset integer default 0
)
returns table (
  id uuid,
  slug text,
  title text,
  status text,
  price_kgs integer,
  cover_url text,
  organizer_id uuid,
  organizer_name text,
  organizer_active boolean,
  regions text[],
  edited_after_review boolean,
  rejection_reason text,
  admin_hidden_reason text,
  submitted_at timestamptz,
  published_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz,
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
    _pattern := '%' || replace(replace(replace(_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return query
  select t.id, t.slug, t.title, t.status, t.price_kgs,
    (select m.url from public.tour_media m where m.tour_id = t.id
      order by m.is_cover desc, m.sort_order limit 1),
    o.id, o.display_name, public.is_active_organizer(o.id),
    array(
      select distinct r.name_ru
      from public.tour_locations tl
      join public.locations l on l.id = tl.location_id
      join public.regions r on r.id = l.region_id
      where tl.tour_id = t.id
      order by r.name_ru
    ),
    t.edited_after_review, t.rejection_reason, t.admin_hidden_reason,
    t.submitted_at, t.published_at, t.created_at, t.updated_at, t.deleted_at,
    count(*) over ()
  from public.tours t
  join public.organizer_profiles o on o.id = t.organizer_id
  where (case
      when _status = 'deleted' then t.deleted_at is not null
      else t.deleted_at is null and (_status is null or t.status = _status)
    end)
    and (not coalesce(_edited_only, false) or t.edited_after_review)
    and (_organizer_id is null or t.organizer_id = _organizer_id)
    and (_region_id is null or exists (
      select 1 from public.tour_locations tl
      join public.locations l on l.id = tl.location_id
      where tl.tour_id = t.id and l.region_id = _region_id
    ))
    and (_pattern is null or t.title ilike _pattern or o.display_name ilike _pattern)
  order by
    case when _status = 'pending_review' then t.submitted_at end asc nulls last,
    t.created_at desc,
    t.id
  limit least(greatest(coalesce(_limit, 50), 1), 100)
  offset greatest(coalesce(_offset, 0), 0);
end
$$;

revoke all on function public.admin_list_tours(text, uuid, uuid, text, boolean, integer, integer)
  from public, anon;
grant execute on function public.admin_list_tours(text, uuid, uuid, text, boolean, integer, integer)
  to authenticated;

-- pending_review -> published. Re-checks the completeness rules of
-- submit_tour_for_review(): an edited published tour returns to moderation
-- through save_tour() without them.
create or replace function public.admin_publish_tour(_tour_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _tour public.tours%rowtype;
begin
  perform public.assert_admin();

  select * into _tour from public.tours t
  where t.id = _tour_id and t.deleted_at is null
  for update;
  if not found then
    raise exception 'tour not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _tour.status <> 'pending_review' then
    raise exception 'tour is not waiting for moderation'
      using errcode = '42501', hint = 'transition_not_allowed';
  end if;
  if _tour.short_description is null or _tour.description is null
    or _tour.duration_hours is null or _tour.max_participants is null then
    raise exception 'tour is incomplete' using errcode = '22023', hint = 'incomplete';
  end if;
  if not exists (select 1 from public.tour_media m where m.tour_id = _tour.id) then
    raise exception 'tour needs a photo' using errcode = '22023', hint = 'no_photos';
  end if;
  if not exists (select 1 from public.tour_locations l where l.tour_id = _tour.id) then
    raise exception 'tour needs a location' using errcode = '22023', hint = 'no_locations';
  end if;

  update public.tours t set
    status = 'published',
    published_at = coalesce(t.published_at, now()),
    rejection_reason = null,
    admin_hidden_reason = null,
    edited_after_review = false
  where t.id = _tour.id;

  perform public.log_admin_action('tour.publish', 'tour', _tour.id,
    jsonb_build_object('status', _tour.status, 'edited_after_review', _tour.edited_after_review),
    jsonb_build_object('status', 'published'));
end
$$;

revoke all on function public.admin_publish_tour(uuid) from public, anon;
grant execute on function public.admin_publish_tour(uuid) to authenticated;

-- pending_review -> rejected with a reason the organizer sees.
create or replace function public.admin_reject_tour(_tour_id uuid, _reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _tour public.tours%rowtype;
  _reason_clean text := nullif(btrim(coalesce(_reason, '')), '');
begin
  perform public.assert_admin();
  if _reason_clean is null then
    raise exception 'reason is required' using errcode = '22023', hint = 'reason_required';
  end if;
  if char_length(_reason_clean) > 500 then
    raise exception 'reason is too long' using errcode = '22023', hint = 'reason_too_long';
  end if;

  select * into _tour from public.tours t
  where t.id = _tour_id and t.deleted_at is null
  for update;
  if not found then
    raise exception 'tour not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _tour.status <> 'pending_review' then
    raise exception 'tour is not waiting for moderation'
      using errcode = '42501', hint = 'transition_not_allowed';
  end if;

  update public.tours t set
    status = 'rejected',
    rejection_reason = _reason_clean,
    admin_hidden_reason = null
  where t.id = _tour.id;

  perform public.log_admin_action('tour.reject', 'tour', _tour.id,
    jsonb_build_object('status', _tour.status),
    jsonb_build_object('status', 'rejected', 'reason', _reason_clean));
end
$$;

revoke all on function public.admin_reject_tour(uuid, text) from public, anon;
grant execute on function public.admin_reject_tour(uuid, text) to authenticated;

-- Hide a published tour (reason required, the organizer sees it), or show
-- again a tour an admin hid, if it has not been edited since.
create or replace function public.admin_set_tour_hidden(
  _tour_id uuid,
  _hidden boolean,
  _reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _tour public.tours%rowtype;
  _reason_clean text := nullif(btrim(coalesce(_reason, '')), '');
begin
  perform public.assert_admin();

  select * into _tour from public.tours t
  where t.id = _tour_id and t.deleted_at is null
  for update;
  if not found then
    raise exception 'tour not found' using errcode = 'P0002', hint = 'not_found';
  end if;

  if coalesce(_hidden, false) then
    if _reason_clean is null then
      raise exception 'reason is required' using errcode = '22023', hint = 'reason_required';
    end if;
    if char_length(_reason_clean) > 500 then
      raise exception 'reason is too long' using errcode = '22023', hint = 'reason_too_long';
    end if;
    if _tour.status <> 'published' then
      raise exception 'only published tours can be hidden'
        using errcode = '42501', hint = 'transition_not_allowed';
    end if;

    update public.tours t set status = 'hidden', admin_hidden_reason = _reason_clean
    where t.id = _tour.id;

    perform public.log_admin_action('tour.hide', 'tour', _tour.id,
      jsonb_build_object('status', _tour.status),
      jsonb_build_object('status', 'hidden', 'reason', _reason_clean));
  else
    if _tour.status <> 'hidden' or _tour.admin_hidden_reason is null
      or _tour.published_at is null or _tour.edited_after_review then
      raise exception 'tour cannot be shown without moderation'
        using errcode = '42501', hint = 'transition_not_allowed';
    end if;

    update public.tours t set status = 'published', admin_hidden_reason = null
    where t.id = _tour.id;

    perform public.log_admin_action('tour.show', 'tour', _tour.id,
      jsonb_build_object('status', _tour.status, 'reason', _tour.admin_hidden_reason),
      jsonb_build_object('status', 'published'));
  end if;
end
$$;

revoke all on function public.admin_set_tour_hidden(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_tour_hidden(uuid, boolean, text) to authenticated;

-- Soft delete, like the organizer's soft_delete_tour(): bookings and reviews stay.
create or replace function public.admin_delete_tour(_tour_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _tour public.tours%rowtype;
begin
  perform public.assert_admin();

  select * into _tour from public.tours t
  where t.id = _tour_id and t.deleted_at is null
  for update;
  if not found then
    raise exception 'tour not found' using errcode = 'P0002', hint = 'not_found';
  end if;

  update public.tours t set deleted_at = now() where t.id = _tour.id;

  perform public.log_admin_action('tour.delete', 'tour', _tour.id,
    jsonb_build_object('status', _tour.status),
    jsonb_build_object('status', _tour.status, 'deleted', true));
end
$$;

revoke all on function public.admin_delete_tour(uuid) from public, anon;
grant execute on function public.admin_delete_tour(uuid) to authenticated;
