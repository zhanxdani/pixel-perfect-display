-- ============ booking emails: the outbox and its triggers ============
--
-- Until now nobody was told about a booking unless they had the cabinet open:
-- create_booking() and change_booking_status() only wrote the row, while the
-- form promised an answer within 48 hours. This adds an outbox filled by a
-- trigger on bookings (the functions stay as they are) and sent by the Edge
-- Function booking-emails through Resend, like the eSIM emails
-- (docs/booking-emails.md):
--   * booking_new                    → the organizer: who, when, how many, the comment;
--   * booking_accepted               → the tourist: the organizer's contacts;
--   * booking_rejected               → the tourist: the reason;
--   * booking_cancelled_by_tourist   → the organizer;
--   * booking_cancelled_by_organizer → the tourist (an admin's cancellation: both);
--   * booking_completed              → the tourist: write a review.
-- No pg_cron, no pg_net (Lovable refuses them): the page that created or
-- changed the booking starts the function (booking_emails_ping(), at most
-- once every 10 s), and an outside scheduler may call it with x-cron-secret.
-- Demo bookings send nothing. No link to auth.users (Lovable refuses them):
-- addresses are copied into the outbox when the email is queued.

-- ---------- settings ----------
create table public.booking_email_settings (
  id boolean primary key default true constraint booking_email_settings_one_row check (id),
  site_url text not null default 'https://tourricon.app',
  function_url text,
  cron_secret uuid not null default gen_random_uuid(),
  last_run_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.booking_email_settings (id, function_url)
values (true, 'https://kjerylrrcryvcqzlcpac.supabase.co/functions/v1/booking-emails');
alter table public.booking_email_settings enable row level security;
revoke all on public.booking_email_settings from anon, authenticated;
grant all on public.booking_email_settings to service_role;

-- ---------- the outbox ----------
create table public.booking_emails (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null unique,
  kind text not null constraint booking_emails_kind_check check (kind in (
    'booking_new', 'booking_accepted', 'booking_rejected',
    'booking_cancelled_by_tourist', 'booking_cancelled_by_organizer', 'booking_completed')),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  to_email text not null,
  lang text not null default 'ru' constraint booking_emails_lang_check check (lang in ('ru', 'en', 'ky')),
  -- What the letter says: the tour, the dates, the names, the contacts the recipient may see.
  data jsonb not null default '{}',
  status text not null default 'pending'
    constraint booking_emails_status_check check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  last_error text,
  provider_id text,
  locked_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index booking_emails_pending_idx on public.booking_emails (created_at) where status in ('pending', 'sending');
create index booking_emails_booking_idx on public.booking_emails (booking_id);
alter table public.booking_emails enable row level security;
revoke all on public.booking_emails from anon, authenticated;
grant all on public.booking_emails to service_role;

-- ---------- queueing ----------
-- The email address of a person: the account's (auth.users) — the tourist's
-- contact email from the form wins for the tourist.
create or replace function public.booking_email_of(_user_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select u.email::text from auth.users u where u.id = _user_id
$$;
revoke all on function public.booking_email_of(uuid) from public, anon, authenticated;

create or replace function public.booking_emails_queue()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _t public.tours%rowtype;
  _o public.organizer_profiles%rowtype;
  _organizer_email text;
  _organizer_lang text;
  _tourist_email text;
  _tourist_lang text := coalesce(new.language, 'ru');
  _base jsonb;
  _actor text;
begin
  if new.is_demo then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;

  select * into _t from public.tours t where t.id = new.tour_id;
  if not found then
    return new;
  end if;
  select * into _o from public.organizer_profiles o where o.id = _t.organizer_id;
  if not found then
    return new;
  end if;
  if _t.is_demo or _o.is_demo then
    return new;
  end if;

  _organizer_email := public.booking_email_of(_o.user_id);
  _organizer_lang := coalesce((select p.preferred_language from public.profiles p where p.id = _o.user_id), 'ru');
  _tourist_email := coalesce(nullif(btrim(coalesce(new.contact_email, '')), ''),
    case when new.tourist_id is not null then public.booking_email_of(new.tourist_id) end);

  _base := jsonb_build_object(
    'tour_title', _t.title,
    'tour_slug', _t.slug,
    'organizer_name', _o.display_name,
    'tourist_name', new.contact_name,
    'desired_date', new.desired_date,
    'participants', new.participants_count
  );

  _actor := case
    when _uid is null then 'system'
    when _uid = new.tourist_id then 'tourist'
    when _uid = _o.user_id then 'organizer'
    else 'admin'
  end;

  if tg_op = 'INSERT' then
    if new.status = 'new' and _organizer_email is not null then
      insert into public.booking_emails (dedupe_key, kind, booking_id, to_email, lang, data)
      values ('booking_new:' || new.id, 'booking_new', new.id, _organizer_email, _organizer_lang,
        _base || jsonb_build_object('comment', new.comment, 'tourist_phone', new.contact_phone,
          'tourist_email', new.contact_email, 'tourist_lang', _tourist_lang))
      on conflict (dedupe_key) do nothing;
    end if;
    return new;
  end if;

  if new.status = 'accepted' and _tourist_email is not null then
    insert into public.booking_emails (dedupe_key, kind, booking_id, to_email, lang, data)
    values ('booking_accepted:' || new.id, 'booking_accepted', new.id, _tourist_email, _tourist_lang,
      _base || jsonb_build_object('phone', _o.phone, 'whatsapp', _o.whatsapp, 'telegram', _o.telegram))
    on conflict (dedupe_key) do nothing;
  elsif new.status = 'rejected' and _tourist_email is not null then
    insert into public.booking_emails (dedupe_key, kind, booking_id, to_email, lang, data)
    values ('booking_rejected:' || new.id, 'booking_rejected', new.id, _tourist_email, _tourist_lang,
      _base || jsonb_build_object('reason', new.cancel_reason))
    on conflict (dedupe_key) do nothing;
  elsif new.status = 'cancelled' then
    -- The side that did not act is told; after an admin, both.
    if _actor in ('tourist', 'admin', 'system') and _organizer_email is not null then
      insert into public.booking_emails (dedupe_key, kind, booking_id, to_email, lang, data)
      values ('booking_cancelled_by_tourist:' || new.id, 'booking_cancelled_by_tourist', new.id,
        _organizer_email, _organizer_lang, _base || jsonb_build_object('reason', new.cancel_reason))
      on conflict (dedupe_key) do nothing;
    end if;
    if _actor in ('organizer', 'admin', 'system') and _tourist_email is not null then
      insert into public.booking_emails (dedupe_key, kind, booking_id, to_email, lang, data)
      values ('booking_cancelled_by_organizer:' || new.id, 'booking_cancelled_by_organizer', new.id,
        _tourist_email, _tourist_lang, _base || jsonb_build_object('reason', new.cancel_reason))
      on conflict (dedupe_key) do nothing;
    end if;
  elsif new.status = 'completed' and _tourist_email is not null then
    insert into public.booking_emails (dedupe_key, kind, booking_id, to_email, lang, data)
    values ('booking_completed:' || new.id, 'booking_completed', new.id, _tourist_email, _tourist_lang, _base)
    on conflict (dedupe_key) do nothing;
  end if;
  return new;
end
$$;
revoke all on function public.booking_emails_queue() from public, anon, authenticated;

create trigger bookings_queue_emails
  after insert or update of status on public.bookings
  for each row execute function public.booking_emails_queue();

-- ---------- the worker's side (service role only) ----------
create or replace function public.booking_emails_claim(p_limit integer default 20)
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
      'to', c.to_email, 'lang', c.lang, 'booking_id', c.booking_id, 'data', c.data, 'site_url', _site)
    order by c.created_at, c.id), '[]'::jsonb)
  into _batch
  from claimed c;
  return _batch;
end
$$;

create or replace function public.booking_emails_mark(
  p_id uuid, p_ok boolean, p_error text default null, p_provider_id text default null)
returns void
language sql
security definer
set search_path = public
as $$
  update public.booking_emails set
    status = case when p_ok then 'sent' when attempts >= 5 then 'failed' else 'pending' end,
    sent_at = case when p_ok then now() end,
    last_error = case when p_ok then null else left(coalesce(p_error, 'error'), 500) end,
    provider_id = coalesce(p_provider_id, provider_id),
    locked_at = null
  where id = p_id and status = 'sending'
$$;

-- A run started by the cron secret or the service role.
create or replace function public.booking_emails_mark_run()
returns void
language sql
security definer
set search_path = public
as $$
  update public.booking_email_settings set last_run_at = now() where id
$$;

-- A signed-in visitor's page asks to send now (right after a booking or a
-- status change). true — go: at most once every 10 seconds, whoever asks.
create or replace function public.booking_emails_ping()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _ok boolean;
begin
  if auth.uid() is null then
    raise exception 'auth_required: Нужно войти в аккаунт' using errcode = '42501', hint = 'not_authenticated';
  end if;
  update public.booking_email_settings
  set last_run_at = now()
  where id and (last_run_at is null or last_run_at < now() - interval '10 seconds')
  returning true into _ok;
  return coalesce(_ok, false);
end
$$;

revoke all on function public.booking_emails_claim(integer) from public, anon, authenticated;
revoke all on function public.booking_emails_mark(uuid, boolean, text, text) from public, anon, authenticated;
revoke all on function public.booking_emails_mark_run() from public, anon, authenticated;
revoke all on function public.booking_emails_ping() from public, anon;
grant execute on function public.booking_emails_claim(integer) to service_role;
grant execute on function public.booking_emails_mark(uuid, boolean, text, text) to service_role;
grant execute on function public.booking_emails_mark_run() to service_role;
grant execute on function public.booking_emails_ping() to authenticated;
