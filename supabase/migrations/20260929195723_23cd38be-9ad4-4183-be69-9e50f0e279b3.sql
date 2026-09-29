-- ============ admin panel, part 2 ============
-- Bookings, reviews and reports, reference data and the audit log viewer.
-- Every admin_* function starts with assert_admin(); every change is written
-- to admin_audit_log through log_admin_action().

-- ============ bookings ============
-- History entries written by an admin are labelled 'admin'.
alter table public.booking_status_history
  drop constraint if exists booking_status_history_changed_by_role_check;
alter table public.booking_status_history
  add constraint booking_status_history_changed_by_role_check
  check (changed_by_role in ('tourist', 'organizer', 'system', 'admin'));

-- _date_from/_date_to filter the desired trip date; _search matches the
-- contact name, phone or email.
create or replace function public.admin_list_bookings(
  _status text default null,
  _tour_id uuid default null,
  _date_from date default null,
  _date_to date default null,
  _search text default null,
  _limit integer default 50,
  _offset integer default 0
)
returns table (
  id uuid,
  status text,
  desired_date date,
  participants_count integer,
  comment text,
  cancel_reason text,
  contact_name text,
  contact_phone text,
  contact_email text,
  created_at timestamptz,
  status_changed_at timestamptz,
  tour_id uuid,
  tour_title text,
  tour_slug text,
  price_kgs integer,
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
    _pattern := '%' || replace(replace(replace(_q, '\\', '\\\\'), '%', '\\%'), '_', '\\_') || '%';
  end if;

  return query
  select b.id, b.status, b.desired_date, b.participants_count, b.comment, b.cancel_reason,
    b.contact_name, b.contact_phone, b.contact_email, b.created_at, b.status_changed_at,
    t.id, t.title, t.slug, t.price_kgs, o.display_name,
    count(*) over ()
  from public.bookings b
  join public.tours t on t.id = b.tour_id
  join public.organizer_profiles o on o.id = t.organizer_id
  where (_status is null or b.status = _status)
    and (_tour_id is null or b.tour_id = _tour_id)
    and (_date_from is null or b.desired_date >= _date_from)
    and (_date_to is null or b.desired_date <= _date_to)
    and (_pattern is null or b.contact_name ilike _pattern or b.contact_phone ilike _pattern
      or b.contact_email ilike _pattern)
  order by b.created_at desc, b.id
  limit least(greatest(coalesce(_limit, 50), 1), 100)
  offset greatest(coalesce(_offset, 0), 0);
end
$$;

revoke all on function public.admin_list_bookings(text, uuid, date, date, text, integer, integer)
  from public, anon;
grant execute on function public.admin_list_bookings(text, uuid, date, date, text, integer, integer)
  to authenticated;

-- Manual status change by an admin: any status except the current one,
-- with a required comment. The comment goes to the booking history (and
-- becomes the visible reason for rejected / cancelled).
create or replace function public.admin_change_booking_status(
  _booking_id uuid,
  _new_status text,
  _comment text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _b public.bookings%rowtype;
  _comment_clean text := nullif(btrim(coalesce(_comment, '')), '');
begin
  perform public.assert_admin();
  if _new_status is null or _new_status not in ('new', 'accepted', 'rejected', 'completed', 'cancelled') then
    raise exception 'invalid status' using errcode = '22023', hint = 'invalid_status';
  end if;
  if _comment_clean is null then
    raise exception 'comment is required' using errcode = '22023', hint = 'reason_required';
  end if;
  if char_length(_comment_clean) > 500 then
    raise exception 'comment is too long' using errcode = '22023', hint = 'reason_too_long';
  end if;

  select * into _b from public.bookings b where b.id = _booking_id for update;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _b.status = _new_status then
    raise exception 'booking already has this status' using errcode = '22023', hint = 'same_status';
  end if;

  update public.bookings b set
    status = _new_status,
    status_changed_at = now(),
    cancel_reason = case when _new_status in ('rejected', 'cancelled') then _comment_clean else b.cancel_reason end
  where b.id = _b.id;

  -- The history trigger has just added the entry (as 'system'); mark it as the admin's.
  update public.booking_status_history h
  set changed_by_role = 'admin', reason = _comment_clean
  where h.booking_id = _b.id and h.created_at = now() and h.to_status = _new_status;

  perform public.log_admin_action('booking.status', 'booking', _b.id,
    jsonb_build_object('status', _b.status),
    jsonb_build_object('status', _new_status, 'comment', _comment_clean));
end
$$;

revoke all on function public.admin_change_booking_status(uuid, text, text) from public, anon;
grant execute on function public.admin_change_booking_status(uuid, text, text) to authenticated;

-- ============ reviews and reports ============
-- 'dismissed': the admin rejected the report; 'resolved': the review was hidden.
alter table public.review_reports drop constraint if exists review_reports_status_check;
alter table public.review_reports
  add constraint review_reports_status_check check (status in ('new', 'resolved', 'dismissed'));

create or replace function public.admin_list_review_reports(
  _status text default null,
  _limit integer default 50,
  _offset integer default 0
)
returns table (
  id uuid,
  status text,
  reason text,
  comment text,
  created_at timestamptz,
  reporter_name text,
  reporter_email text,
  review_id uuid,
  review_status text,
  review_rating integer,
  review_text text,
  review_created_at timestamptz,
  author_name text,
  tour_id uuid,
  tour_title text,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  perform public.assert_admin();
  return query
  select rr.id, rr.status, rr.reason, rr.comment, rr.created_at,
    rp.name, ru.email::text,
    r.id, r.status, r.rating, r.text, r.created_at,
    ap.name, t.id, t.title,
    count(*) over ()
  from public.review_reports rr
  join public.reviews r on r.id = rr.review_id
  join public.tours t on t.id = r.tour_id
  left join public.profiles rp on rp.id = rr.reporter_id
  left join auth.users ru on ru.id = rr.reporter_id
  left join public.profiles ap on ap.id = r.tourist_id
  where (_status is null or rr.status = _status)
  order by (rr.status = 'new') desc, rr.created_at desc, rr.id
  limit least(greatest(coalesce(_limit, 50), 1), 100)
  offset greatest(coalesce(_offset, 0), 0);
end
$$;

revoke all on function public.admin_list_review_reports(text, integer, integer) from public, anon;
grant execute on function public.admin_list_review_reports(text, integer, integer) to authenticated;

create or replace function public.admin_list_reviews(
  _status text default null,
  _search text default null,
  _limit integer default 50,
  _offset integer default 0
)
returns table (
  id uuid,
  status text,
  rating integer,
  text text,
  organizer_reply text,
  created_at timestamptz,
  author_name text,
  author_email text,
  tour_id uuid,
  tour_title text,
  organizer_name text,
  reports_new bigint,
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
    _pattern := '%' || replace(replace(replace(_q, '\\', '\\\\'), '%', '\\%'), '_', '\\_') || '%';
  end if;

  return query
  select r.id, r.status, r.rating, r.text, r.organizer_reply, r.created_at,
    ap.name, au.email::text, t.id, t.title, o.display_name,
    (select count(*) from public.review_reports rr where rr.review_id = r.id and rr.status = 'new'),
    count(*) over ()
  from public.reviews r
  join public.tours t on t.id = r.tour_id
  join public.organizer_profiles o on o.id = r.organizer_id
  left join public.profiles ap on ap.id = r.tourist_id
  left join auth.users au on au.id = r.tourist_id
  where (_status is null or r.status = _status)
    and (_pattern is null or r.text ilike _pattern or t.title ilike _pattern or ap.name ilike _pattern)
  order by r.created_at desc, r.id
  limit least(greatest(coalesce(_limit, 50), 1), 100)
  offset greatest(coalesce(_offset, 0), 0);
end
$$;

revoke all on function public.admin_list_reviews(text, text, integer, integer) from public, anon;
grant execute on function public.admin_list_reviews(text, text, integer, integer) to authenticated;

-- Hide a review (its new reports become 'resolved') or return it. Ratings
-- follow through the reviews_recalc_ratings trigger.
create or replace function public.admin_set_review_hidden(
  _review_id uuid,
  _hidden boolean,
  _comment text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _r public.reviews%rowtype;
  _comment_clean text := nullif(btrim(coalesce(_comment, '')), '');
  _new text := case when coalesce(_hidden, false) then 'hidden' else 'published' end;
begin
  perform public.assert_admin();
  if char_length(coalesce(_comment_clean, '')) > 500 then
    raise exception 'comment is too long' using errcode = '22023', hint = 'reason_too_long';
  end if;

  select * into _r from public.reviews r where r.id = _review_id for update;
  if not found then
    raise exception 'review not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _r.status = _new then
    raise exception 'review already has this status' using errcode = '42501', hint = 'transition_not_allowed';
  end if;

  update public.reviews r set status = _new where r.id = _r.id;
  if _new = 'hidden' then
    update public.review_reports rr set status = 'resolved'
    where rr.review_id = _r.id and rr.status = 'new';
  end if;

  perform public.log_admin_action(
    case when _new = 'hidden' then 'review.hide' else 'review.show' end,
    'review', _r.id,
    jsonb_build_object('status', _r.status),
    jsonb_strip_nulls(jsonb_build_object('status', _new, 'comment', _comment_clean)));
end
$$;

revoke all on function public.admin_set_review_hidden(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_review_hidden(uuid, boolean, text) to authenticated;

create or replace function public.admin_dismiss_report(_report_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _rr public.review_reports%rowtype;
begin
  perform public.assert_admin();
  select * into _rr from public.review_reports rr where rr.id = _report_id for update;
  if not found then
    raise exception 'report not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _rr.status <> 'new' then
    raise exception 'report is already handled' using errcode = '42501', hint = 'transition_not_allowed';
  end if;

  update public.review_reports rr set status = 'dismissed' where rr.id = _rr.id;

  perform public.log_admin_action('report.dismiss', 'report', _rr.id,
    jsonb_build_object('status', _rr.status, 'review_id', _rr.review_id, 'reason', _rr.reason),
    jsonb_build_object('status', 'dismissed'));
end
$$;

revoke all on function public.admin_dismiss_report(uuid) from public, anon;
grant execute on function public.admin_dismiss_report(uuid) to authenticated;

-- ============ reference data ============
-- Clients keep read-only access (public read policies); writes go through
-- admin_save_*. Slugs are generated once, on creation.
create or replace function public.unique_reference_slug(_table text, _value text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _base text := coalesce(nullif(public.slugify(_value), ''), 'item');
  _candidate text := _base;
  _n integer := 1;
  _taken boolean;
begin
  if _table not in ('categories', 'regions', 'locations') then
    raise exception 'unknown table %', _table;
  end if;
  loop
    execute format('select exists (select 1 from public.%I where slug = $1)', _table)
      into _taken using _candidate;
    exit when not _taken;
    _n := _n + 1;
    _candidate := _base || '-' || _n;
  end loop;
  return _candidate;
end
$$;

revoke all on function public.unique_reference_slug(text, text) from public, anon, authenticated;

-- Trimmed names, 1..100 characters each.
create or replace function public.check_reference_names(_name_ru text, _name_en text)
returns void
language plpgsql
immutable
set search_path = public
as $$
begin
  if char_length(btrim(coalesce(_name_ru, ''))) not between 1 and 100
    or char_length(btrim(coalesce(_name_en, ''))) not between 1 and 100 then
    raise exception 'names must be 1..100 characters' using errcode = '22023', hint = 'invalid_name';
  end if;
end
$$;

revoke all on function public.check_reference_names(text, text) from public, anon, authenticated;

-- _id null creates a category. Returns its id.
create or replace function public.admin_save_category(
  _id uuid,
  _name_ru text,
  _name_en text,
  _icon text,
  _sort_order integer,
  _is_active boolean
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _old public.categories%rowtype;
  _new public.categories%rowtype;
  _icon_clean text := nullif(btrim(coalesce(_icon, '')), '');
begin
  perform public.assert_admin();
  perform public.check_reference_names(_name_ru, _name_en);
  if char_length(coalesce(_icon_clean, '')) > 50 then
    raise exception 'icon is too long' using errcode = '22023', hint = 'invalid_icon';
  end if;
  if _sort_order is null or _sort_order not between -10000 and 10000 then
    raise exception 'invalid sort order' using errcode = '22023', hint = 'invalid_sort_order';
  end if;

  if _id is null then
    insert into public.categories (name_ru, name_en, slug, icon, sort_order, is_active)
    values (btrim(_name_ru), btrim(_name_en), public.unique_reference_slug('categories', _name_en),
      _icon_clean, _sort_order, coalesce(_is_active, true))
    returning * into _new;
    perform public.log_admin_action('category.create', 'category', _new.id, null, to_jsonb(_new));
  else
    select * into _old from public.categories c where c.id = _id for update;
    if not found then
      raise exception 'category not found' using errcode = 'P0002', hint = 'not_found';
    end if;
    update public.categories c set
      name_ru = btrim(_name_ru), name_en = btrim(_name_en), icon = _icon_clean,
      sort_order = _sort_order, is_active = coalesce(_is_active, c.is_active)
    where c.id = _id
    returning * into _new;
    perform public.log_admin_action('category.update', 'category', _id, to_jsonb(_old), to_jsonb(_new));
  end if;
  return _new.id;
end
$$;

revoke all on function public.admin_save_category(uuid, text, text, text, integer, boolean) from public, anon;
grant execute on function public.admin_save_category(uuid, text, text, text, integer, boolean) to authenticated;

create or replace function public.admin_save_region(_id uuid, _name_ru text, _name_en text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _old public.regions%rowtype;
  _new public.regions%rowtype;
begin
  perform public.assert_admin();
  perform public.check_reference_names(_name_ru, _name_en);

  if _id is null then
    insert into public.regions (name_ru, name_en, slug)
    values (btrim(_name_ru), btrim(_name_en), public.unique_reference_slug('regions', _name_en))
    returning * into _new;
    perform public.log_admin_action('region.create', 'region', _new.id, null, to_jsonb(_new));
  else
    select * into _old from public.regions r where r.id = _id for update;
    if not found then
      raise exception 'region not found' using errcode = 'P0002', hint = 'not_found';
    end if;
    update public.regions r set name_ru = btrim(_name_ru), name_en = btrim(_name_en)
    where r.id = _id
    returning * into _new;
    perform public.log_admin_action('region.update', 'region', _id, to_jsonb(_old), to_jsonb(_new));
  end if;
  return _new.id;
end
$$;

revoke all on function public.admin_save_region(uuid, text, text) from public, anon;
grant execute on function public.admin_save_region(uuid, text, text) to authenticated;

-- Synonyms: trimmed, empties and duplicates dropped, at most 30 of up to 100 characters.
create or replace function public.admin_save_location(
  _id uuid,
  _region_id uuid,
  _name_ru text,
  _name_en text,
  _synonyms text[]
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _old public.locations%rowtype;
  _new public.locations%rowtype;
  _syn text[];
begin
  perform public.assert_admin();
  perform public.check_reference_names(_name_ru, _name_en);
  if _region_id is null or not exists (select 1 from public.regions r where r.id = _region_id) then
    raise exception 'region not found' using errcode = '22023', hint = 'invalid_region';
  end if;

  select coalesce(array_agg(s order by first_pos), '{}') into _syn
  from (
    select btrim(x) as s, min(ord) as first_pos
    from unnest(coalesce(_synonyms, '{}')) with ordinality as u(x, ord)
    where btrim(x) <> ''
    group by btrim(x)
  ) d;
  if coalesce(array_length(_syn, 1), 0) > 30
    or exists (select 1 from unnest(_syn) s where char_length(s) > 100) then
    raise exception 'invalid synonyms' using errcode = '22023', hint = 'invalid_synonyms';
  end if;

  if _id is null then
    insert into public.locations (region_id, name_ru, name_en, slug, synonyms)
    values (_region_id, btrim(_name_ru), btrim(_name_en),
      public.unique_reference_slug('locations', _name_en), _syn)
    returning * into _new;
    perform public.log_admin_action('location.create', 'location', _new.id, null, to_jsonb(_new));
  else
    select * into _old from public.locations l where l.id = _id for update;
    if not found then
      raise exception 'location not found' using errcode = 'P0002', hint = 'not_found';
    end if;
    update public.locations l set
      region_id = _region_id, name_ru = btrim(_name_ru), name_en = btrim(_name_en), synonyms = _syn
    where l.id = _id
    returning * into _new;
    perform public.log_admin_action('location.update', 'location', _id, to_jsonb(_old), to_jsonb(_new));
  end if;
  return _new.id;
end
$$;

revoke all on function public.admin_save_location(uuid, uuid, text, text, text[]) from public, anon;
grant execute on function public.admin_save_location(uuid, uuid, text, text, text[]) to authenticated;

-- ============ audit log ============
-- Entries with the admin's name and a readable label of the changed object.
create or replace function public.admin_list_audit_log(
  _admin_id uuid default null,
  _action text default null,
  _date_from date default null,
  _date_to date default null,
  _limit integer default 50,
  _offset integer default 0
)
returns table (
  id uuid,
  admin_id uuid,
  admin_name text,
  admin_email text,
  action text,
  entity text,
  entity_id uuid,
  entity_label text,
  old_value jsonb,
  new_value jsonb,
  created_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  perform public.assert_admin();
  return query
  select l.id, l.admin_id, ap.name, au.email::text, l.action, l.entity, l.entity_id,
    case l.entity
      when 'tour' then (select t.title from public.tours t where t.id = l.entity_id)
      when 'user' then (select coalesce(nullif(p.name, ''), u.email::text)
        from public.profiles p left join auth.users u on u.id = p.id where p.id = l.entity_id)
      when 'booking' then (select b.contact_name || ' · ' || t.title
        from public.bookings b join public.tours t on t.id = b.tour_id where b.id = l.entity_id)
      when 'review' then (select left(coalesce(r.text, ''), 80) from public.reviews r where r.id = l.entity_id)
      when 'report' then (select left(coalesce(r.text, ''), 80)
        from public.review_reports rr join public.reviews r on r.id = rr.review_id where rr.id = l.entity_id)
      when 'category' then (select c.name_ru from public.categories c where c.id = l.entity_id)
      when 'region' then (select r.name_ru from public.regions r where r.id = l.entity_id)
      when 'location' then (select lo.name_ru from public.locations lo where lo.id = l.entity_id)
    end,
    l.old_value, l.new_value, l.created_at,
    count(*) over ()
  from public.admin_audit_log l
  left join public.profiles ap on ap.id = l.admin_id
  left join auth.users au on au.id = l.admin_id
  where (_admin_id is null or l.admin_id = _admin_id)
    and (_action is null or l.action = _action or l.action like _action || '.%')
    and (_date_from is null or l.created_at >= (_date_from::timestamp at time zone 'Asia/Bishkek'))
    and (_date_to is null or l.created_at < ((_date_to + 1)::timestamp at time zone 'Asia/Bishkek'))
  order by l.created_at desc, l.id
  limit least(greatest(coalesce(_limit, 50), 1), 100)
  offset greatest(coalesce(_offset, 0), 0);
end
$$;

revoke all on function public.admin_list_audit_log(uuid, text, date, date, integer, integer) from public, anon;
grant execute on function public.admin_list_audit_log(uuid, text, date, date, integer, integer) to authenticated;

-- Everyone who has written to the log, for the admin filter.
create or replace function public.admin_audit_admins()
returns table (id uuid, name text, email text)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  perform public.assert_admin();
  return query
  select distinct l.admin_id, p.name, u.email::text
  from public.admin_audit_log l
  left join public.profiles p on p.id = l.admin_id
  left join auth.users u on u.id = l.admin_id
  where l.admin_id is not null
  order by 2, 3;
end
$$;

revoke all on function public.admin_audit_admins() from public, anon;
grant execute on function public.admin_audit_admins() to authenticated;
