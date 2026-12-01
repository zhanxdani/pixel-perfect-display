-- ============ Comparing versions of a tour on moderation ============
-- docs/moderators.md («Что изменилось»), docs/improvement-plan.md (M2).
--
-- A moderator checking a tour again sees what the organizer changed since the
-- last check instead of reading the whole tour:
--
--   tour_review_snapshots — the tour as moderation last accepted it: one row
--     per check, the 5 latest per tour. No rights for anon and authenticated:
--     the site reads it through staff_tour_diff().
--   _tour_review_snapshot(id) — what is compared: _tour_snapshot() of the
--     moderator edits (20261105180000_cc_moderator_edits.sql) with names
--     instead of ids for the kind, the places, the countries, the cities and
--     the activities, plus the price and the English and Kyrgyz translations.
--   A snapshot is taken (_tour_review_snapshot_take, the same one as the
--     latest is not repeated):
--     - when the tour becomes published (admin_publish_tour; also «Показать»
--       of a tour the admin hid) or is marked reviewed (edited_after_review
--       true → false on a published or hidden tour) — trigger
--       tours_review_snapshot, so the protected admin_publish_tour and
--       admin_mark_tour_reviewed stay as they are;
--     - when a moderator edits a published tour that waits for no check
--       (admin_save_tour writes tour_moderation_edits after the tour) —
--       trigger tour_moderation_edits_review_snapshot: the moderator's own
--       edit is not «what the organizer changed».
--   staff_tour_diff(p_tour_id) — moderators and admins: {base_at, base,
--     current}; base and base_at are null for a tour without a snapshot.
--     The site compares.
--   Published tours that wait for no check get their first snapshot here:
--     their current state is the accepted one.

create table if not exists public.tour_review_snapshots (
  id uuid primary key default gen_random_uuid(),
  tour_id uuid not null references public.tours (id) on delete cascade,
  snapshot jsonb not null,
  -- The moment itself: two snapshots in one transaction keep their order.
  created_at timestamptz not null default clock_timestamp(),
  -- Who accepted this version; null for a migration. No foreign key to
  -- profiles: the table stays out of the account deletion rules.
  created_by uuid
);

create index if not exists tour_review_snapshots_tour_idx
  on public.tour_review_snapshots (tour_id, created_at desc);

alter table public.tour_review_snapshots enable row level security;
revoke all on table public.tour_review_snapshots from anon, authenticated;

-- What moderation compares: names, not ids, so the site shows them as they are.
create or replace function public._tour_review_snapshot(_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  select public._tour_snapshot(t.id) || jsonb_build_object(
    'kind', coalesce((select jsonb_agg(c.name_ru order by c.name_ru)
      from public.tour_categories tc join public.categories c on c.id = tc.category_id
      where tc.tour_id = t.id), '[]'::jsonb),
    'places', coalesce((select jsonb_agg(l.name_ru order by l.name_ru)
      from public.tour_locations tl join public.locations l on l.id = tl.location_id
      where tl.tour_id = t.id), '[]'::jsonb),
    'world', (public._tour_snapshot(t.id) -> 'world') || jsonb_build_object(
      'stops', coalesce((select jsonb_agg(jsonb_build_object(
          'country', coalesce(wc.name_ru, s.country_code),
          'city', coalesce(ci.name_ru, s.custom_city),
          'nights', s.nights) order by s.position)
        from public.tour_stops s
        left join public.world_countries wc on wc.code = s.country_code
        left join public.world_cities ci on ci.id = s.city_id
        where s.tour_id = t.id), '[]'::jsonb),
      'activities', coalesce((select jsonb_agg(a.name_ru order by a.name_ru)
        from public.tour_activities ta join public.travel_activities a on a.id = ta.activity_id
        where ta.tour_id = t.id), '[]'::jsonb)),
    'price_kgs', t.price_kgs,
    'translations', coalesce((select jsonb_object_agg(tt.lang, jsonb_build_object(
        'title', tt.title,
        'short_description', tt.short_description,
        'description', tt.description,
        'requirements', tt.requirements,
        'included', to_jsonb(tt.included),
        'not_included', to_jsonb(tt.not_included),
        'what_to_bring', to_jsonb(tt.what_to_bring),
        'program', coalesce((select jsonb_agg(jsonb_build_object(
            'title', dt.title, 'description', dt.description) order by d.day_number)
          from public.tour_days d
          join public.tour_day_translations dt on dt.tour_day_id = d.id and dt.lang = tt.lang
          where d.tour_id = t.id), '[]'::jsonb)))
      from public.tour_translations tt where tt.tour_id = t.id), '{}'::jsonb))
  from public.tours t
  where t.id = _id
$function$;
revoke all on function public._tour_review_snapshot(uuid) from public, anon, authenticated;

-- Keeps the tour as it is now; the 5 latest stay.
create or replace function public._tour_review_snapshot_take(_tour_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _snap jsonb := public._tour_review_snapshot(_tour_id);
begin
  if _snap is null then
    return;
  end if;
  if _snap = (select s.snapshot from public.tour_review_snapshots s
      where s.tour_id = _tour_id order by s.created_at desc, s.id desc limit 1) then
    return;
  end if;

  insert into public.tour_review_snapshots (tour_id, snapshot, created_by)
  values (_tour_id, _snap, auth.uid());

  delete from public.tour_review_snapshots s
  where s.tour_id = _tour_id
    and s.id not in (
      select k.id from public.tour_review_snapshots k
      where k.tour_id = _tour_id
      order by k.created_at desc, k.id desc
      limit 5);
end
$function$;
revoke all on function public._tour_review_snapshot_take(uuid) from public, anon, authenticated;

create or replace function public._tours_review_snapshot()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if new.deleted_at is null and (
    (new.status = 'published' and old.status is distinct from 'published')
    or (old.edited_after_review and not new.edited_after_review
      and new.status in ('published', 'hidden'))) then
    perform public._tour_review_snapshot_take(new.id);
  end if;
  return null;
end
$function$;
revoke all on function public._tours_review_snapshot() from public, anon, authenticated;

drop trigger if exists tours_review_snapshot on public.tours;
create trigger tours_review_snapshot
  after update of status, edited_after_review on public.tours
  for each row execute function public._tours_review_snapshot();

-- A moderator's edit of a published tour that waits for no check is accepted.
create or replace function public._tour_moderation_edits_review_snapshot()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if exists (
    select 1 from public.tours t
    where t.id = new.tour_id and t.deleted_at is null
      and t.status in ('published', 'hidden') and not t.edited_after_review) then
    perform public._tour_review_snapshot_take(new.tour_id);
  end if;
  return null;
end
$function$;
revoke all on function public._tour_moderation_edits_review_snapshot() from public, anon, authenticated;

drop trigger if exists tour_moderation_edits_review_snapshot on public.tour_moderation_edits;
create trigger tour_moderation_edits_review_snapshot
  after insert on public.tour_moderation_edits
  for each row execute function public._tour_moderation_edits_review_snapshot();

create or replace function public.staff_tour_diff(p_tour_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _base public.tour_review_snapshots%rowtype;
begin
  perform public.assert_moderator();
  if not exists (select 1 from public.tours t where t.id = p_tour_id) then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002', hint = 'not_found';
  end if;

  select * into _base from public.tour_review_snapshots s
  where s.tour_id = p_tour_id
  order by s.created_at desc, s.id desc
  limit 1;

  return jsonb_build_object(
    'base_at', _base.created_at,
    'base', _base.snapshot,
    'current', public._tour_review_snapshot(p_tour_id));
end
$function$;
revoke all on function public.staff_tour_diff(uuid) from public, anon;
grant execute on function public.staff_tour_diff(uuid) to authenticated;

-- The first snapshot of the tours that wait for no check.
insert into public.tour_review_snapshots (tour_id, snapshot)
select t.id, public._tour_review_snapshot(t.id)
from public.tours t
where t.status in ('published', 'hidden') and not t.edited_after_review and t.deleted_at is null
  and not exists (select 1 from public.tour_review_snapshots s where s.tour_id = t.id);

insert into public.cc_migration_marks(name) values ('20261201140000_cc_tour_review_snapshots') on conflict do nothing;
