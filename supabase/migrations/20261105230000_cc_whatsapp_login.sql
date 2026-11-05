-- Sign in with WhatsApp: a code to the phone number (docs/whatsapp.md).
--
-- 1) whatsapp_accounts: a verified phone number of an account (one account
--    per number). The owner reads their own row; functions write.
-- 2) whatsapp_auth_codes: the codes sent; only the edge function
--    whatsapp-auth (service role) touches them. A code is kept as an HMAC,
--    lives 10 minutes, is used once, and five wrong tries close it.
--    whatsapp_code_issue() keeps the limits: a number gets a code once a
--    minute, five an hour, ten a day; one place (IP, hashed) ten an hour; the
--    site 500 a day. Rows older than two days are deleted on the way.
--    whatsapp_code_check(), whatsapp_sign_in() finish the sign-in.
-- 3) my_whatsapp_status(), unlink_whatsapp() for the profile page.
--    unlink_telegram() and my_telegram_status(): an account made with
--    WhatsApp may unlink Telegram (WhatsApp is still a way in) — the live
--    definitions with this one condition added.
--
-- Re-running changes nothing.

-- ---------- 1) the accounts ----------

create table if not exists public.whatsapp_accounts (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  phone text not null unique check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  verified_at timestamptz not null default now(),
  last_login_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.whatsapp_accounts enable row level security;
drop policy if exists "whatsapp_accounts own read" on public.whatsapp_accounts;
create policy "whatsapp_accounts own read" on public.whatsapp_accounts
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.whatsapp_accounts from anon, authenticated;
grant select on public.whatsapp_accounts to authenticated;

-- ---------- 2) the codes ----------

create table if not exists public.whatsapp_auth_codes (
  id uuid primary key,
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  code_hash text not null,
  mode text not null check (mode in ('login', 'link')),
  link_user_id uuid references public.profiles (id) on delete cascade,
  intent jsonb not null default '{}'::jsonb,
  ip_hash text,
  attempts integer not null default 0,
  -- null: not sent yet; false: WhatsApp refused it.
  sent boolean,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  used_at timestamptz
);

create index if not exists whatsapp_auth_codes_phone_idx on public.whatsapp_auth_codes (phone, created_at desc);
create index if not exists whatsapp_auth_codes_ip_idx on public.whatsapp_auth_codes (ip_hash, created_at desc);
create index if not exists whatsapp_auth_codes_created_idx on public.whatsapp_auth_codes (created_at);

alter table public.whatsapp_auth_codes enable row level security;
revoke all on public.whatsapp_auth_codes from anon, authenticated;

-- A new code for a number, if the limits allow it. The function makes the id
-- and the hash (HMAC of the id and the code with its own secret), so the
-- code itself never reaches the database.
create or replace function public.whatsapp_code_issue(
  p_id uuid,
  p_phone text,
  p_code_hash text,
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
declare
  _last timestamptz;
  _retry integer;
begin
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' then
    return jsonb_build_object('status', 'invalid_phone');
  end if;
  if p_mode not in ('login', 'link') or (p_mode = 'link' and p_link_user_id is null) then
    return jsonb_build_object('status', 'unauthorized');
  end if;
  -- One number at a time: two starts at once see each other.
  perform pg_advisory_xact_lock(hashtext('whatsapp:' || p_phone));

  delete from public.whatsapp_auth_codes where created_at < now() - interval '2 days';

  if p_mode = 'link' and exists (
    select 1 from public.whatsapp_accounts a where a.phone = p_phone and a.user_id <> p_link_user_id
  ) then
    return jsonb_build_object('status', 'other_account');
  end if;

  select max(c.created_at) into _last from public.whatsapp_auth_codes c where c.phone = p_phone;
  if _last > clock_timestamp() - interval '60 seconds' then
    _retry := least(60, greatest(1,
      ceil(extract(epoch from (_last + interval '60 seconds' - clock_timestamp())))::int));
    return jsonb_build_object('status', 'too_soon', 'retry_in', _retry);
  end if;
  if (select count(*) from public.whatsapp_auth_codes c
        where c.phone = p_phone and c.created_at > now() - interval '1 hour') >= 5
    or (select count(*) from public.whatsapp_auth_codes c
        where c.phone = p_phone and c.created_at > now() - interval '1 day') >= 10
    or (p_ip_hash is not null and (select count(*) from public.whatsapp_auth_codes c
        where c.ip_hash = p_ip_hash and c.created_at > now() - interval '1 hour') >= 10) then
    return jsonb_build_object('status', 'limit');
  end if;
  -- The site's own cap: a message costs money.
  if (select count(*) from public.whatsapp_auth_codes c
        where c.created_at > now() - interval '1 day') >= 500 then
    return jsonb_build_object('status', 'daily_limit');
  end if;

  insert into public.whatsapp_auth_codes (id, phone, code_hash, mode, link_user_id, intent, ip_hash, expires_at)
  values (p_id, p_phone, p_code_hash, p_mode, p_link_user_id, coalesce(p_intent, '{}'::jsonb), p_ip_hash,
    now() + interval '10 minutes');
  return jsonb_build_object('status', 'ok', 'id', p_id, 'expires_in', 600, 'resend_in', 60);
end
$function$;

create or replace function public.whatsapp_code_sent(p_id uuid, p_ok boolean)
returns void
language sql
security definer
set search_path = public
as $function$
  update public.whatsapp_auth_codes set sent = coalesce(p_ok, false) where id = p_id
$function$;

-- The person's code against the sent one: ok (used now), wrong (a try less),
-- locked (five wrong), expired (old, used, not sent, unknown).
create or replace function public.whatsapp_code_check(p_id uuid, p_code_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _c public.whatsapp_auth_codes%rowtype;
begin
  select * into _c from public.whatsapp_auth_codes c where c.id = p_id for update;
  if not found or _c.used_at is not null or _c.expires_at < now() or _c.sent is distinct from true then
    return jsonb_build_object('status', 'expired');
  end if;
  if _c.attempts >= 5 then
    return jsonb_build_object('status', 'locked');
  end if;
  if _c.code_hash is distinct from p_code_hash then
    update public.whatsapp_auth_codes set attempts = attempts + 1 where id = p_id;
    if _c.attempts + 1 >= 5 then
      return jsonb_build_object('status', 'locked');
    end if;
    return jsonb_build_object('status', 'wrong', 'attempts_left', 5 - (_c.attempts + 1));
  end if;
  update public.whatsapp_auth_codes set used_at = now() where id = p_id;
  return jsonb_build_object(
    'status', 'ok',
    'phone', _c.phone,
    'mode', _c.mode,
    'link_user_id', _c.link_user_id,
    'intent', _c.intent);
end
$function$;

-- The number belongs to the account now; the profile's phone is filled when empty.
create or replace function public.whatsapp_sign_in(p_user_id uuid, p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _first boolean;
begin
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'whatsapp_invalid_phone: Проверьте номер' using errcode = '22023', hint = 'invalid_phone';
  end if;
  if exists (select 1 from public.whatsapp_accounts a where a.phone = p_phone and a.user_id <> p_user_id) then
    raise exception 'whatsapp_other_account: Этот номер уже привязан к другому аккаунту'
      using errcode = '42501', hint = 'other_account';
  end if;
  _first := not exists (select 1 from public.whatsapp_accounts a where a.user_id = p_user_id);
  insert into public.whatsapp_accounts (user_id, phone, last_login_at)
  values (p_user_id, p_phone, now())
  on conflict (user_id) do update set
    verified_at = case when public.whatsapp_accounts.phone is distinct from excluded.phone
      then now() else public.whatsapp_accounts.verified_at end,
    phone = excluded.phone,
    last_login_at = now();
  update public.profiles p set phone = p_phone
  where p.id = p_user_id and nullif(btrim(coalesce(p.phone, '')), '') is null;
  return jsonb_build_object('first_login', _first);
end
$function$;

create or replace function public.whatsapp_user_by_phone(p_phone text)
returns uuid
language sql
stable
security definer
set search_path = public
as $function$
  select a.user_id from public.whatsapp_accounts a where a.phone = p_phone
$function$;

revoke all on function public.whatsapp_code_issue(uuid, text, text, text, uuid, jsonb, text) from public, anon, authenticated;
revoke all on function public.whatsapp_code_sent(uuid, boolean) from public, anon, authenticated;
revoke all on function public.whatsapp_code_check(uuid, text) from public, anon, authenticated;
revoke all on function public.whatsapp_sign_in(uuid, text) from public, anon, authenticated;
revoke all on function public.whatsapp_user_by_phone(text) from public, anon, authenticated;
grant execute on function public.whatsapp_code_issue(uuid, text, text, text, uuid, jsonb, text) to service_role;
grant execute on function public.whatsapp_code_sent(uuid, boolean) to service_role;
grant execute on function public.whatsapp_code_check(uuid, text) to service_role;
grant execute on function public.whatsapp_sign_in(uuid, text) to service_role;
grant execute on function public.whatsapp_user_by_phone(text) to service_role;

-- ---------- 3) the profile page ----------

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

create or replace function public.unlink_whatsapp()
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
begin
  if public.is_synthetic_email((select u.email::text from auth.users u where u.id = _uid))
    and not exists (select 1 from public.telegram_accounts t where t.user_id = _uid) then
    raise exception 'whatsapp_only_login: WhatsApp — единственный способ входа в этот аккаунт; сначала подключите Telegram'
      using errcode = '42501', hint = 'whatsapp_only_login';
  end if;
  delete from public.whatsapp_accounts where user_id = _uid;
end
$function$;

revoke all on function public.unlink_whatsapp() from public, anon;
grant execute on function public.unlink_whatsapp() to authenticated;

-- Telegram may go when WhatsApp is still a way in (the live definitions, this condition added).
CREATE OR REPLACE FUNCTION public.unlink_telegram()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _uid uuid := public.assert_active_user();
begin
  if public.is_synthetic_email((select u.email::text from auth.users u where u.id = _uid))
    and not exists (select 1 from public.whatsapp_accounts w where w.user_id = _uid) then
    raise exception 'telegram_only_login: Telegram — единственный способ входа в этот аккаунт; сначала добавьте email и пароль'
      using errcode = '42501', hint = 'telegram_only_login';
  end if;
  delete from public.telegram_accounts where user_id = _uid;
end
$function$;

CREATE OR REPLACE FUNCTION public.my_telegram_status()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'linked', a.user_id is not null,
    'telegram_username', a.telegram_username,
    'bot_can_message', coalesce(a.bot_can_message, false),
    'bot_blocked', a.bot_blocked_at is not null,
    'notify_bookings', coalesce(a.notify_bookings, true),
    'notify_email', p.notify_email,
    'telegram_only_login', public.is_synthetic_email((select u.email::text from auth.users u where u.id = auth.uid()))
      and not exists (select 1 from public.whatsapp_accounts w where w.user_id = auth.uid()),
    'bot_username', (select s.bot_username from public.telegram_settings s where s.id)
  )
  from public.profiles p
  left join public.telegram_accounts a on a.user_id = p.id
  where p.id = auth.uid()
$function$;
