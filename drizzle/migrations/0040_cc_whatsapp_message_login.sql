-- Sign in with WhatsApp by messaging us (docs/whatsapp.md, «Вход сообщением»).
--
-- The person sends «Вход на Tourricon: TR-XXXX-XXXX» to our number; Meta
-- delivers it to the webhook of whatsapp-auth; nothing is sent back (every
-- business-sent message is paid since 1 Oct 2026, inbound ones are free).
--
-- 1) whatsapp_accounts: a WhatsApp identity may be a phone number, a
--    business-scoped user id (BSUID, «US.1349…» — a person with a WhatsApp
--    username who has not talked to us lately arrives without a number), or
--    both. phone becomes nullable, bsuid is new and unique, one of the two is
--    required. whatsapp_user_by_bsuid(), whatsapp_sign_in_identity() (the
--    sign-in with both; whatsapp_sign_in() of the paid flow stays as it is),
--    my_whatsapp_status() says bsuid_only.
-- 2) whatsapp_login_requests: one row per «Открыть WhatsApp»: the HMAC of the
--    code, the HMAC of the browser's poll secret, who is linking, what the
--    person was doing. Service role only. The state machine is here:
--    whatsapp_request_issue() (limits), whatsapp_request_confirm() (the
--    webhook: the sender, the account, the refusals), whatsapp_request_poll()
--    (the browser: one token per request). The account of a newcomer is made
--    by the edge function when the browser polls, so the webhook makes exactly
--    one call to the database and a retry from Meta changes nothing.
-- 3) telegram_notifications: the kind whatsapp_login — «Новый вход через
--    WhatsApp» to the account's Telegram chat, free (enqueued by
--    whatsapp_request_confirm, rendered by telegram-notify).
--    telegram_notifications_claim(): the live definition
--    (20261105180000_cc_moderator_edits.sql) with p_whatsapp_login, so an
--    older telegram-notify never renders a kind it does not know.
--
-- Re-running changes nothing.

-- ---------- 1) the identity ----------

alter table public.whatsapp_accounts add column if not exists bsuid text;
alter table public.whatsapp_accounts alter column phone drop not null;
alter table public.whatsapp_accounts drop constraint if exists whatsapp_accounts_bsuid_key;
alter table public.whatsapp_accounts add constraint whatsapp_accounts_bsuid_key unique (bsuid);
alter table public.whatsapp_accounts drop constraint if exists whatsapp_accounts_bsuid_check;
alter table public.whatsapp_accounts add constraint whatsapp_accounts_bsuid_check
  check (bsuid is null or bsuid ~ '^[A-Za-z0-9._-]{3,64}$');
alter table public.whatsapp_accounts drop constraint if exists whatsapp_accounts_identity_check;
alter table public.whatsapp_accounts add constraint whatsapp_accounts_identity_check
  check (phone is not null or bsuid is not null);

create or replace function public.whatsapp_user_by_bsuid(p_bsuid text)
returns uuid
language sql
stable
security definer
set search_path = public
as $function$
  select a.user_id from public.whatsapp_accounts a where a.bsuid = p_bsuid
$function$;

-- The identity belongs to the account now: a known part is written, a missing
-- one is kept (a sign-in by the number backfills the BSUID and the other way
-- round). The profile's phone is filled when empty and a number is known.
create or replace function public.whatsapp_sign_in_identity(p_user_id uuid, p_phone text, p_bsuid text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _first boolean;
begin
  if p_phone is not null and p_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'whatsapp_invalid_phone: Проверьте номер' using errcode = '22023', hint = 'invalid_phone';
  end if;
  if p_bsuid is not null and p_bsuid !~ '^[A-Za-z0-9._-]{3,64}$' then
    raise exception 'whatsapp_invalid_identity: Не удалось определить отправителя'
      using errcode = '22023', hint = 'invalid_identity';
  end if;
  if p_phone is null and p_bsuid is null then
    raise exception 'whatsapp_invalid_identity: Не удалось определить отправителя'
      using errcode = '22023', hint = 'invalid_identity';
  end if;
  if exists (
    select 1 from public.whatsapp_accounts a
    where a.user_id <> p_user_id
      and ((p_phone is not null and a.phone = p_phone) or (p_bsuid is not null and a.bsuid = p_bsuid))
  ) then
    raise exception 'whatsapp_other_account: Этот номер уже привязан к другому аккаунту'
      using errcode = '42501', hint = 'other_account';
  end if;
  _first := not exists (select 1 from public.whatsapp_accounts a where a.user_id = p_user_id);
  insert into public.whatsapp_accounts (user_id, phone, bsuid, last_login_at)
  values (p_user_id, p_phone, p_bsuid, now())
  on conflict (user_id) do update set
    verified_at = case
      when excluded.phone is not null and public.whatsapp_accounts.phone is distinct from excluded.phone
      then now() else public.whatsapp_accounts.verified_at end,
    phone = coalesce(excluded.phone, public.whatsapp_accounts.phone),
    bsuid = coalesce(excluded.bsuid, public.whatsapp_accounts.bsuid),
    last_login_at = now();
  if p_phone is not null then
    update public.profiles p set phone = p_phone
    where p.id = p_user_id and nullif(btrim(coalesce(p.phone, '')), '') is null;
  end if;
  return jsonb_build_object('first_login', _first);
end
$function$;

revoke all on function public.whatsapp_user_by_bsuid(text) from public, anon, authenticated;
revoke all on function public.whatsapp_sign_in_identity(uuid, text, text) from public, anon, authenticated;
grant execute on function public.whatsapp_user_by_bsuid(text) to service_role;
grant execute on function public.whatsapp_sign_in_identity(uuid, text, text) to service_role;

-- The live definition (20261105230000_cc_whatsapp_login.sql) with bsuid_only.
create or replace function public.my_whatsapp_status()
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  select jsonb_build_object(
    'linked', a.user_id is not null,
    'phone', a.phone,
    -- WhatsApp hides the number behind a username: the account is known by its BSUID only.
    'bsuid_only', a.user_id is not null and a.phone is null,
    'verified_at', a.verified_at,
    -- WhatsApp is the only way in: an account it made, with no Telegram.
    'whatsapp_only_login',
      a.user_id is not null
      and public.is_synthetic_email((select u.email::text from auth.users u where u.id = auth.uid()))
      and not exists (select 1 from public.telegram_accounts t where t.user_id = auth.uid()))
  from public.profiles p
  left join public.whatsapp_accounts a on a.user_id = p.id
  where p.id = auth.uid()
$function$;

revoke all on function public.my_whatsapp_status() from public, anon;
grant execute on function public.my_whatsapp_status() to authenticated;

-- ---------- 2) the requests ----------

create table if not exists public.whatsapp_login_requests (
  id uuid primary key,
  -- HMAC of the normalised code: the webhook finds the request by it.
  code_hash text not null unique,
  -- HMAC of a secret only the browser that started the request knows.
  poll_hash text not null,
  mode text not null check (mode in ('login', 'link')),
  link_user_id uuid references public.profiles (id) on delete cascade,
  intent jsonb not null default '{}'::jsonb,
  ip_hash text,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'consumed', 'refused')),
  refuse_reason text,
  -- The sender, as WhatsApp names them: +<digits>, and/or the BSUID.
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'),
  bsuid text check (bsuid is null or bsuid ~ '^[A-Za-z0-9._-]{3,64}$'),
  user_id uuid references public.profiles (id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  confirmed_at timestamptz,
  consumed_at timestamptz
);

create index if not exists whatsapp_login_requests_ip_idx on public.whatsapp_login_requests (ip_hash, created_at desc);
create index if not exists whatsapp_login_requests_link_idx on public.whatsapp_login_requests (link_user_id, created_at desc);
create index if not exists whatsapp_login_requests_created_idx on public.whatsapp_login_requests (created_at);

alter table public.whatsapp_login_requests enable row level security;
revoke all on public.whatsapp_login_requests from anon, authenticated;
grant all on public.whatsapp_login_requests to service_role;

-- A new request, if the limits allow it. They cost nothing in WhatsApp (the
-- person writes to us), so they only keep abuse down: one place 20 an hour,
-- one linking account 10 an hour, the site 5000 a day.
create or replace function public.whatsapp_request_issue(
  p_id uuid,
  p_code_hash text,
  p_poll_hash text,
  p_mode text,
  p_link_user_id uuid,
  p_intent jsonb,
  p_ip_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
begin
  if p_id is null or coalesce(p_code_hash, '') = '' or coalesce(p_poll_hash, '') = '' then
    return jsonb_build_object('status', 'unauthorized');
  end if;
  if p_mode not in ('login', 'link') or (p_mode = 'link' and p_link_user_id is null) then
    return jsonb_build_object('status', 'unauthorized');
  end if;

  delete from public.whatsapp_login_requests where created_at < now() - interval '2 days';

  if (p_ip_hash is not null and (select count(*) from public.whatsapp_login_requests r
        where r.ip_hash = p_ip_hash and r.created_at > now() - interval '1 hour') >= 20)
    or (p_mode = 'link' and (select count(*) from public.whatsapp_login_requests r
        where r.link_user_id = p_link_user_id and r.created_at > now() - interval '1 hour') >= 10) then
    return jsonb_build_object('status', 'limit');
  end if;
  if (select count(*) from public.whatsapp_login_requests r
        where r.created_at > now() - interval '1 day') >= 5000 then
    return jsonb_build_object('status', 'daily_limit');
  end if;

  insert into public.whatsapp_login_requests (id, code_hash, poll_hash, mode, link_user_id, intent, ip_hash, expires_at)
  values (p_id, p_code_hash, p_poll_hash, p_mode,
    case when p_mode = 'link' then p_link_user_id end,
    coalesce(p_intent, '{}'::jsonb), p_ip_hash, now() + interval '10 minutes');
  return jsonb_build_object('status', 'ok', 'id', p_id, 'expires_in', 600);
end
$function$;

-- The webhook: a message with this code came from this sender. Pending and
-- in time → the sender is written and the request decided:
--   login: the account by the number, then by the BSUID. None — confirmed with
--     user_id null, the edge function makes the account when the browser
--     polls. Blocked → refused «blocked»; an admin or a moderator → refused
--     «privileged_account» (nobody can ask them «was it you?» for free).
--     An account with a Telegram chat gets «Новый вход через WhatsApp».
--   link: the identity of another account → refused «other_account»;
--     otherwise it is bound to link_user_id at once and the request is consumed.
-- Unknown, expired or already decided codes → not_found: a retry is a no-op.
create or replace function public.whatsapp_request_confirm(p_code_hash text, p_phone text, p_bsuid text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _r public.whatsapp_login_requests%rowtype;
  _uid uuid;
  _p public.profiles%rowtype;
  _tg public.telegram_accounts%rowtype;
  _lang text;
  _first boolean;
begin
  if coalesce(p_code_hash, '') = '' or (p_phone is null and p_bsuid is null) then
    return jsonb_build_object('status', 'not_found');
  end if;
  if p_phone is not null and p_phone !~ '^\+[1-9][0-9]{7,14}$' then
    return jsonb_build_object('status', 'not_found');
  end if;
  if p_bsuid is not null and p_bsuid !~ '^[A-Za-z0-9._-]{3,64}$' then
    return jsonb_build_object('status', 'not_found');
  end if;

  select * into _r from public.whatsapp_login_requests r where r.code_hash = p_code_hash for update;
  if not found or _r.status <> 'pending' or _r.expires_at < now() then
    return jsonb_build_object('status', 'not_found');
  end if;

  update public.whatsapp_login_requests set phone = p_phone, bsuid = p_bsuid where id = _r.id;

  select a.user_id into _uid from public.whatsapp_accounts a where p_phone is not null and a.phone = p_phone;
  if _uid is null then
    select a.user_id into _uid from public.whatsapp_accounts a where p_bsuid is not null and a.bsuid = p_bsuid;
  end if;

  if _r.mode = 'link' then
    if _uid is not null and _uid <> _r.link_user_id then
      update public.whatsapp_login_requests
      set status = 'refused', refuse_reason = 'other_account', confirmed_at = now()
      where id = _r.id;
      return jsonb_build_object('status', 'refused', 'reason', 'other_account',
        'request_id', _r.id, 'mode', _r.mode);
    end if;
    _first := (public.whatsapp_sign_in_identity(_r.link_user_id, p_phone, p_bsuid) ->> 'first_login')::boolean;
    update public.whatsapp_login_requests
    set status = 'consumed', user_id = _r.link_user_id, confirmed_at = now(), consumed_at = now()
    where id = _r.id;
    return jsonb_build_object('status', 'linked', 'request_id', _r.id, 'mode', _r.mode,
      'user_id', _r.link_user_id, 'first_login', _first);
  end if;

  if _uid is not null then
    select * into _p from public.profiles p where p.id = _uid;
    if _p.status = 'blocked' then
      update public.whatsapp_login_requests
      set status = 'refused', refuse_reason = 'blocked', user_id = _uid, confirmed_at = now()
      where id = _r.id;
      return jsonb_build_object('status', 'refused', 'reason', 'blocked',
        'request_id', _r.id, 'mode', _r.mode);
    end if;
    if _p.is_admin or coalesce(_p.is_moderator, false) then
      update public.whatsapp_login_requests
      set status = 'refused', refuse_reason = 'privileged_account', user_id = _uid, confirmed_at = now()
      where id = _r.id;
      return jsonb_build_object('status', 'refused', 'reason', 'privileged_account',
        'request_id', _r.id, 'mode', _r.mode);
    end if;
  end if;

  update public.whatsapp_login_requests
  set status = 'confirmed', user_id = _uid, confirmed_at = now()
  where id = _r.id;

  -- The account's Telegram chat learns about the sign-in (docs/telegram.md); it is free.
  if _uid is not null then
    select * into _tg from public.telegram_accounts a where a.user_id = _uid;
    if found and _tg.chat_id is not null and _tg.bot_can_message
      and _tg.notify_bookings and _tg.bot_blocked_at is null then
      _lang := case when _p.preferred_language in ('en', 'ky') then _p.preferred_language else 'ru' end;
      insert into public.telegram_notifications (dedupe_key, kind, user_id, chat_id, lang, data)
      values ('whatsapp_login:' || _r.id, 'whatsapp_login', _uid, _tg.chat_id, _lang, '{}'::jsonb)
      on conflict (dedupe_key) do nothing;
    end if;
  end if;

  return jsonb_build_object('status', 'confirmed', 'request_id', _r.id, 'mode', _r.mode,
    'user_id', _uid, 'first_login', _uid is null);
end
$function$;

-- The browser: what became of its request. A confirmed sign-in is handed out
-- once (the row turns consumed under the lock), so two polls get one token.
create or replace function public.whatsapp_request_poll(p_id uuid, p_poll_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _r public.whatsapp_login_requests%rowtype;
begin
  if p_id is null or coalesce(p_poll_hash, '') = '' then
    return jsonb_build_object('status', 'not_found');
  end if;
  select * into _r from public.whatsapp_login_requests r where r.id = p_id for update;
  if not found or _r.poll_hash is distinct from p_poll_hash then
    return jsonb_build_object('status', 'not_found');
  end if;
  if _r.status = 'pending' then
    if _r.expires_at < now() then
      return jsonb_build_object('status', 'expired');
    end if;
    return jsonb_build_object('status', 'pending');
  end if;
  if _r.status = 'refused' then
    return jsonb_build_object('status', 'refused', 'reason', _r.refuse_reason);
  end if;
  if _r.status = 'consumed' then
    if _r.mode = 'link' then
      return jsonb_build_object('status', 'linked');
    end if;
    return jsonb_build_object('status', 'not_found');
  end if;
  -- confirmed, a sign-in: once.
  update public.whatsapp_login_requests set status = 'consumed', consumed_at = now() where id = _r.id;
  return jsonb_build_object(
    'status', 'confirmed',
    'mode', _r.mode,
    'user_id', _r.user_id,
    'phone', _r.phone,
    'bsuid', _r.bsuid,
    'intent', _r.intent);
end
$function$;

revoke all on function public.whatsapp_request_issue(uuid, text, text, text, uuid, jsonb, text) from public, anon, authenticated;
revoke all on function public.whatsapp_request_confirm(text, text, text) from public, anon, authenticated;
revoke all on function public.whatsapp_request_poll(uuid, text) from public, anon, authenticated;
grant execute on function public.whatsapp_request_issue(uuid, text, text, text, uuid, jsonb, text) to service_role;
grant execute on function public.whatsapp_request_confirm(text, text, text) to service_role;
grant execute on function public.whatsapp_request_poll(uuid, text) to service_role;

-- ---------- 3) Telegram ----------

alter table public.telegram_notifications drop constraint if exists telegram_notifications_kind_check;
alter table public.telegram_notifications add constraint telegram_notifications_kind_check
  check (kind = any (array['booking_new', 'booking_accepted', 'booking_rejected',
    'booking_cancelled_by_tourist', 'booking_cancelled_by_organizer', 'booking_completed',
    'test', 'tour_edited', 'whatsapp_login']));

-- The live definition (20261105180000_cc_moderator_edits.sql) with p_whatsapp_login.
drop function if exists public.telegram_notifications_claim(integer, boolean);

create or replace function public.telegram_notifications_claim(
  p_limit integer default 20,
  -- The caller renders tour_edited (supabase/functions/telegram-notify).
  p_tour_edits boolean default false,
  -- …and whatsapp_login (docs/whatsapp.md).
  p_whatsapp_login boolean default false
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

revoke all on function public.telegram_notifications_claim(integer, boolean, boolean) from public, anon, authenticated;
grant execute on function public.telegram_notifications_claim(integer, boolean, boolean) to service_role;
