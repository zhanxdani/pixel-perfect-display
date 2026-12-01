-- ============ The moderation queue: «взять в работу» ============
-- docs/moderators.md («Кто проверяет тур»), docs/improvement-plan.md (M1).
--
-- So that two moderators do not check the same tour, opening a tour from the
-- queue claims it for 30 minutes:
--
--   tours.review_claimed_by / review_claimed_at — who claimed the tour and
--     when. A claim is live for 30 minutes and only while its holder is still
--     an active moderator or admin; an expired claim stays in the row and
--     means nothing. No foreign key to profiles: a deleted account's claim is
--     simply not live, and the table stays out of the account deletion rules
--     (docs/account-deletion.md).
--   staff_claim_tour_review(p_tour_id)   — claims a tour waiting for review;
--     the caller's own claim is extended; a live claim of someone else is
--     «review_claimed: Тур проверяет <имя>» (the name also in DETAIL).
--   staff_release_tour_review(p_tour_id) — drops the caller's own claim.
--   trigger tours_zz_review_claim — a decision drops the claim: the status
--     changes (publish, reject, the organizer withdraws the tour), the tour is
--     marked reviewed (edited_after_review true → false) or deleted. A change
--     of the claim alone leaves updated_at as it was.
--   admin_list_tours — the same list plus review_claimed_by,
--     review_claimed_by_name and review_claimed_at of a live claim (null
--     otherwise). The result type changes: drop function + create.
--
-- admin_publish_tour, admin_reject_tour and admin_mark_tour_reviewed are not
-- redefined: the trigger releases the claim for them. Publishing a tour that
-- someone else is checking stays allowed (the site asks to confirm).

alter table public.tours
  add column if not exists review_claimed_by uuid,
  add column if not exists review_claimed_at timestamptz;

-- A claim counts for 30 minutes, and only while its holder may moderate.
create or replace function public._tour_review_claim_live(_by uuid, _at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select _by is not null
    and _at is not null
    and _at > now() - interval '30 minutes'
    and exists (
      select 1 from public.profiles p
      where p.id = _by and (p.is_moderator or p.is_admin) and p.status = 'active'
    )
$$;
revoke all on function public._tour_review_claim_live(uuid, timestamptz) from public, anon, authenticated;

-- The name the queue shows for a moderator.
create or replace function public._tour_review_claimer_name(_by uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select nullif(btrim(p.name), '') from public.profiles p where p.id = _by),
    'другой модератор'
  )
$$;
revoke all on function public._tour_review_claimer_name(uuid) from public, anon, authenticated;

create or replace function public.staff_claim_tour_review(p_tour_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _me uuid := public.assert_moderator();
  _tour public.tours%rowtype;
  _name text;
begin
  select * into _tour from public.tours t
  where t.id = p_tour_id and t.deleted_at is null
  for update;
  if not found then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _tour.status <> 'pending_review' then
    raise exception 'tour_not_pending: Тур не ждёт модерации'
      using errcode = '42501', hint = 'transition_not_allowed';
  end if;
  if _tour.review_claimed_by is distinct from _me
    and public._tour_review_claim_live(_tour.review_claimed_by, _tour.review_claimed_at) then
    _name := public._tour_review_claimer_name(_tour.review_claimed_by);
    raise exception 'review_claimed: Тур проверяет %', _name
      using errcode = '23505', hint = 'review_claimed', detail = _name;
  end if;

  update public.tours t set review_claimed_by = _me, review_claimed_at = now()
  where t.id = _tour.id;

  return jsonb_build_object(
    'claimed_by', _me,
    'claimed_at', now(),
    'expires_at', now() + interval '30 minutes'
  );
end
$$;
revoke all on function public.staff_claim_tour_review(uuid) from public, anon;
grant execute on function public.staff_claim_tour_review(uuid) to authenticated;

-- true when the caller's claim was dropped; someone else's claim is left alone.
create or replace function public.staff_release_tour_review(p_tour_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _me uuid := public.assert_moderator();
begin
  update public.tours t set review_claimed_by = null, review_claimed_at = null
  where t.id = p_tour_id and t.review_claimed_by = _me;
  return found;
end
$$;
revoke all on function public.staff_release_tour_review(uuid) from public, anon;
grant execute on function public.staff_release_tour_review(uuid) to authenticated;

-- Fires after tours_set_updated_at (triggers of one event fire in name order):
-- a claim-only change puts updated_at back.
create or replace function public._tours_review_claim()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.review_claimed_by is not distinct from old.review_claimed_by
    and new.review_claimed_at is not distinct from old.review_claimed_at then
    if new.status is distinct from old.status
      or new.deleted_at is distinct from old.deleted_at
      or (old.edited_after_review and not new.edited_after_review) then
      new.review_claimed_by := null;
      new.review_claimed_at := null;
    end if;
  elsif (to_jsonb(new) - 'review_claimed_by' - 'review_claimed_at' - 'updated_at')
      = (to_jsonb(old) - 'review_claimed_by' - 'review_claimed_at' - 'updated_at') then
    new.updated_at := old.updated_at;
  end if;
  return new;
end
$$;
revoke all on function public._tours_review_claim() from public, anon, authenticated;

drop trigger if exists tours_zz_review_claim on public.tours;
create trigger tours_zz_review_claim
  before update on public.tours
  for each row execute function public._tours_review_claim();

-- admin_list_tours — from supabase/migrations/20261102160000_cc_moderators.sql,
-- plus the live claim.
drop function if exists public.admin_list_tours(text, uuid, uuid, text, boolean, integer, integer);
create function public.admin_list_tours(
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
  review_claimed_by uuid,
  review_claimed_by_name text,
  review_claimed_at timestamptz,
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
  perform public.assert_moderator();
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
    c.claim_by, case when c.claim_by is not null then public._tour_review_claimer_name(c.claim_by) end,
    c.claim_at,
    count(*) over ()
  from public.tours t
  join public.organizer_profiles o on o.id = t.organizer_id
  cross join lateral (
    select
      case when live then t.review_claimed_by end as claim_by,
      case when live then t.review_claimed_at end as claim_at
    from (select public._tour_review_claim_live(t.review_claimed_by, t.review_claimed_at) as live) x
  ) c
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

insert into public.cc_migration_marks(name) values ('20261201130000_cc_tour_review_claims') on conflict do nothing;
