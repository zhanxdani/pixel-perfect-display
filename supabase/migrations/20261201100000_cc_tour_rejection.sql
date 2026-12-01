-- Reasons a tour is rejected, and the organizer learns the moderation's answer
-- (docs/improvement-plan.md, M3; docs/moderators.md, «Причины отказа»;
-- docs/telegram.md; docs/booking-emails.md, «Модерация тура»).
--
-- Until now the reason was one line of text (tours.rejection_reason) and the
-- organizer learned nothing until they opened the cabinet.
--
-- 1) tours.rejection_codes: the reasons the moderator ticked, from a fixed
--    list (_tour_rejection_codes()). rejection_reason stays for the
--    moderator's own explanation. The protected admin_reject_tour and
--    admin_publish_tour (20261102160000_cc_moderators.sql) are not changed:
--    a trigger clears the codes when a tour is published or rejected again,
--    and admin_reject_tour_v2 calls admin_reject_tour and then writes them.
-- 2) admin_reject_tour_v2(_tour_id, _codes, _reason): at least one known
--    code, «other» only with an explanation. The journal entry of
--    admin_reject_tour gets the codes and the explanation.
-- 3) Two new kinds, tour_published and tour_rejected, in telegram_notifications
--    (with «Открыть тур» / «Исправить») and in booking_emails. An email about a
--    tour has no booking: booking_emails.booking_id may be null, tour_id links
--    the tour. The claims hand them out only to a telegram-notify /
--    booking-emails that renders them (p_tour_moderation, p_tours).
-- 4) tours_moderation_notify: a constraint trigger on the move of a tour from
--    «pending_review» to «published» or «rejected», deferred to the end of the
--    transaction, so it reads the codes and the explanation written after the
--    status. One message and one email per moderation (dedupe_key: kind, tour,
--    the time it was submitted), under the same conditions as a booking: the
--    email when the account has an address and notify_email, the message when
--    the bot may write and notify_bookings. Demo tours send nothing.

-- ---------- 1) the codes ----------
alter table public.tours add column if not exists rejection_codes text[] not null default '{}';

-- The list, in the order the moderator's dialog and the organizer see it.
create or replace function public._tour_rejection_codes()
returns text[]
language sql
immutable
set search_path = public
as $$
  select array['no_program', 'photos', 'description', 'price', 'included', 'contacts',
    'misleading_title', 'wrong_kind_place', 'translation', 'duplicate', 'rules', 'other']
$$;
revoke all on function public._tour_rejection_codes() from public, anon, authenticated;

-- A tour published or rejected again starts without the old codes, as
-- admin_publish_tour clears rejection_reason; admin_reject_tour_v2 writes the
-- new ones after the status.
create or replace function public._tours_rejection_codes_clear()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status is distinct from old.status and new.status in ('published', 'rejected') then
    new.rejection_codes := '{}';
  end if;
  return new;
end
$$;
revoke all on function public._tours_rejection_codes_clear() from public, anon, authenticated;

drop trigger if exists tours_rejection_codes_clear on public.tours;
create trigger tours_rejection_codes_clear
  before update of status on public.tours
  for each row execute function public._tours_rejection_codes_clear();

-- ---------- 2) the rejection ----------
create or replace function public.admin_reject_tour_v2(_tour_id uuid, _codes text[], _reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_moderator();
  _reason_clean text := nullif(btrim(coalesce(_reason, '')), '');
  _list text[] := public._tour_rejection_codes();
  _clean text[];
begin
  if exists (select 1 from unnest(coalesce(_codes, '{}')) c where c is null or not (c = any (_list))) then
    raise exception 'rejection_code_unknown: Неизвестная причина отказа' using errcode = '22023', hint = 'code_unknown';
  end if;
  -- Known codes, each once, in the list's order.
  select coalesce(array_agg(l.c order by l.n), '{}') into _clean
  from unnest(_list) with ordinality as l(c, n)
  where l.c = any (coalesce(_codes, '{}'));
  if cardinality(_clean) = 0 then
    raise exception 'rejection_codes_required: Выберите хотя бы одну причину' using errcode = '22023', hint = 'codes_required';
  end if;
  if 'other' = any (_clean) and _reason_clean is null then
    raise exception 'admin_reason_required: Укажите причину' using errcode = '22023', hint = 'reason_required';
  end if;

  -- The protected function checks the tour and its status, sets «rejected» and
  -- writes the journal. Without an explanation it gets the codes as its reason
  -- (it requires one); the tour keeps only the explanation.
  perform public.admin_reject_tour(_tour_id, coalesce(_reason_clean, array_to_string(_clean, ', ')));

  update public.tours t set rejection_codes = _clean, rejection_reason = _reason_clean
  where t.id = _tour_id;

  update public.admin_audit_log l
  set new_value = coalesce(l.new_value, '{}'::jsonb)
    || jsonb_build_object('codes', to_jsonb(_clean), 'reason', _reason_clean)
  where l.id = (
    select l2.id from public.admin_audit_log l2
    where l2.action = 'tour.reject' and l2.entity = 'tour' and l2.entity_id = _tour_id
      and l2.admin_id is not distinct from _uid and l2.created_at = now()
    order by l2.created_at desc limit 1);
end
$function$;
revoke all on function public.admin_reject_tour_v2(uuid, text[], text) from public, anon;
grant execute on function public.admin_reject_tour_v2(uuid, text[], text) to authenticated;

-- ---------- 3) the kinds ----------
alter table public.telegram_notifications drop constraint if exists telegram_notifications_kind_check;
alter table public.telegram_notifications add constraint telegram_notifications_kind_check
  check (kind = any (array['booking_new', 'booking_accepted', 'booking_rejected',
    'booking_cancelled_by_tourist', 'booking_cancelled_by_organizer', 'booking_completed',
    'test', 'tour_edited', 'whatsapp_login', 'trip_reminder', 'seat_free', 'tour_purge_soon',
    'booking_reminder', 'tour_published', 'tour_rejected']));

alter table public.booking_emails drop constraint if exists booking_emails_kind_check;
alter table public.booking_emails add constraint booking_emails_kind_check
  check (kind in ('booking_new', 'booking_accepted', 'booking_rejected',
    'booking_cancelled_by_tourist', 'booking_cancelled_by_organizer', 'booking_completed',
    'booking_reminder', 'tour_published', 'tour_rejected'));

-- An email about a tour: no booking, the tour instead (gone with the tour).
alter table public.booking_emails alter column booking_id drop not null;
alter table public.booking_emails
  add column if not exists tour_id uuid references public.tours (id) on delete cascade;
create index if not exists booking_emails_tour_idx on public.booking_emails (tour_id) where tour_id is not null;
alter table public.booking_emails drop constraint if exists booking_emails_subject_check;
alter table public.booking_emails add constraint booking_emails_subject_check
  check (booking_id is not null or (tour_id is not null and kind in ('tour_published', 'tour_rejected')));

-- The live definition (20261129220000_cc_booking_nudges.sql) with p_tour_moderation.
drop function if exists public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean, boolean, boolean);
create or replace function public.telegram_notifications_claim(
  p_limit integer default 20,
  p_tour_edits boolean default false,
  p_whatsapp_login boolean default false,
  p_trip_reminders boolean default false,
  p_seat_free boolean default false,
  p_trash_warnings boolean default false,
  p_booking_reminders boolean default false,
  -- …and tour_published, tour_rejected (docs/telegram.md).
  p_tour_moderation boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _site text;
  _batch jsonb;
begin
  update public.telegram_notifications set status = 'pending', locked_at = null
  where status = 'sending' and locked_at < now() - interval '15 minutes';

  select s.site_url into _site from public.telegram_settings s where s.id;
  with batch as (
    select m.id from public.telegram_notifications m
    where m.status = 'pending'
      and (coalesce(p_tour_edits, false) or m.kind <> 'tour_edited')
      and (coalesce(p_whatsapp_login, false) or m.kind <> 'whatsapp_login')
      and (coalesce(p_trip_reminders, false) or m.kind <> 'trip_reminder')
      and (coalesce(p_seat_free, false) or m.kind <> 'seat_free')
      and (coalesce(p_trash_warnings, false) or m.kind <> 'tour_purge_soon')
      and (coalesce(p_booking_reminders, false) or m.kind <> 'booking_reminder')
      and (coalesce(p_tour_moderation, false) or m.kind not in ('tour_published', 'tour_rejected'))
    order by m.created_at, m.id
    limit greatest(coalesce(p_limit, 20), 1)
    for update skip locked
  ), claimed as (
    update public.telegram_notifications m
    set status = 'sending', attempts = m.attempts + 1, locked_at = now()
    from batch
    where m.id = batch.id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'dedupe_key', c.dedupe_key,
      'chat_id', c.chat_id, 'lang', c.lang, 'booking_id', c.booking_id, 'user_id', c.user_id,
      'data', c.data, 'site_url', _site)
    order by c.created_at, c.id), '[]'::jsonb)
  into _batch
  from claimed c;
  return _batch;
end
$function$;

revoke all on function public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean, boolean, boolean, boolean)
  from public, anon, authenticated;
grant execute on function public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean, boolean, boolean, boolean)
  to service_role;

-- The live definition (20261129220000_cc_booking_nudges.sql) with p_tours.
drop function if exists public.booking_emails_claim(integer, boolean);
create or replace function public.booking_emails_claim(
  p_limit integer default 20,
  p_reminders boolean default false,
  -- The caller renders tour_published and tour_rejected (supabase/functions/booking-emails).
  p_tours boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _site text;
  _batch jsonb;
begin
  -- Stuck in «sending» for 15 minutes: try again.
  update public.booking_emails set status = 'pending', locked_at = null
  where status = 'sending' and locked_at < now() - interval '15 minutes';

  select s.site_url into _site from public.booking_email_settings s where s.id;
  with batch as (
    select m.id from public.booking_emails m
    where m.status = 'pending'
      and (coalesce(p_reminders, false) or m.kind <> 'booking_reminder')
      and (coalesce(p_tours, false) or m.kind not in ('tour_published', 'tour_rejected'))
    order by m.created_at, m.id
    limit greatest(coalesce(p_limit, 20), 1)
    for update skip locked
  ), claimed as (
    update public.booking_emails m
    set status = 'sending', attempts = m.attempts + 1, locked_at = now()
    from batch
    where m.id = batch.id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'dedupe_key', c.dedupe_key,
      'to', c.to_email, 'lang', c.lang, 'booking_id', c.booking_id, 'tour_id', c.tour_id,
      'data', c.data, 'site_url', _site)
    order by c.created_at, c.id), '[]'::jsonb)
  into _batch
  from claimed c;
  return _batch;
end
$$;

revoke all on function public.booking_emails_claim(integer, boolean, boolean) from public, anon, authenticated;
grant execute on function public.booking_emails_claim(integer, boolean, boolean) to service_role;

-- ---------- 4) the notifications ----------
-- The tour as the transaction leaves it: published or rejected, its codes and
-- the explanation. Never fails the moderation: a problem is a warning.
create or replace function public._tour_moderation_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  _t public.tours%rowtype;
  _o public.organizer_profiles%rowtype;
  _a public.telegram_accounts%rowtype;
  _kind text;
  _key text;
  _lang text;
  _email text;
  _data jsonb;
begin
  begin
    select * into _t from public.tours t where t.id = new.id;
    -- Changed again later in the same transaction: that change speaks for itself.
    if not found or _t.deleted_at is not null or _t.status is distinct from new.status then
      return null;
    end if;
    _kind := case _t.status when 'published' then 'tour_published' when 'rejected' then 'tour_rejected' end;
    if _kind is null then
      return null;
    end if;
    select * into _o from public.organizer_profiles o where o.id = _t.organizer_id;
    if _o.user_id is null or coalesce(_t.is_demo, false) or coalesce(_o.is_demo, false) then
      return null;
    end if;

    -- One per moderation: the tour enters the queue again with a new submitted_at.
    _key := _kind || ':' || _t.id || ':'
      || coalesce(to_char(_t.submitted_at at time zone 'UTC', 'YYYYMMDDHH24MISSUS'), '0');
    select case when p.preferred_language in ('en', 'ky') then p.preferred_language else 'ru' end
    into _lang
    from public.profiles p where p.id = _o.user_id;
    _lang := coalesce(_lang, 'ru');
    _data := jsonb_build_object(
      'tour_id', _t.id,
      'tour_title', _t.title,
      'tour_slug', _t.slug,
      'organizer_name', _o.display_name,
      'codes', to_jsonb(coalesce(_t.rejection_codes, '{}')),
      'reason', case when _kind = 'tour_rejected' then _t.rejection_reason end);

    _email := public.booking_email_of(_o.user_id);
    if _email is not null
      and coalesce((select p.notify_email from public.profiles p where p.id = _o.user_id), true) then
      insert into public.booking_emails (dedupe_key, kind, tour_id, to_email, lang, data)
      values (_key, _kind, _t.id, _email, _lang, _data)
      on conflict (dedupe_key) do nothing;
    end if;

    select * into _a from public.telegram_accounts a where a.user_id = _o.user_id;
    if found and _a.chat_id is not null and _a.bot_can_message and _a.notify_bookings
      and _a.bot_blocked_at is null then
      insert into public.telegram_notifications (dedupe_key, kind, user_id, chat_id, lang, data)
      values (_key, _kind, _o.user_id, _a.chat_id, _lang, _data)
      on conflict (dedupe_key) do nothing;
    end if;
  exception when others then
    raise warning 'tour_moderation_notify % failed: %', new.id, sqlerrm;
  end;
  return null;
end
$function$;
revoke all on function public._tour_moderation_notify() from public, anon, authenticated;

drop trigger if exists tours_moderation_notify on public.tours;
create constraint trigger tours_moderation_notify
  after update of status on public.tours
  deferrable initially deferred
  for each row
  when (old.status = 'pending_review' and new.status in ('published', 'rejected'))
  execute function public._tour_moderation_notify();

insert into public.cc_migration_marks(name) values ('20261201100000_cc_tour_rejection') on conflict do nothing;
