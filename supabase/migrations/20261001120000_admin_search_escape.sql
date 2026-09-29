-- ============ admin search: escape LIKE wildcards without backslash literals ============
-- The applied copy of 20260930120000_admin_panel_2.sql doubled the backslashes
-- in admin_list_bookings() and admin_list_reviews(), so a search containing
-- "_" or "%" (e.g. an email like ivan_petrov@...) found nothing. chr(92) is a
-- backslash; writing it this way survives copying.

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
    _pattern := '%' || replace(replace(replace(_q, chr(92), chr(92) || chr(92)), '%', chr(92) || '%'),
      '_', chr(92) || '_') || '%';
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
    _pattern := '%' || replace(replace(replace(_q, chr(92), chr(92) || chr(92)), '%', chr(92) || '%'),
      '_', chr(92) || '_') || '%';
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
