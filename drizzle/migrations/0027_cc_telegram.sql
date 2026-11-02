-- ============ Telegram: sign-in, the bot, notifications; the site nickname ============
-- docs/telegram.md. One migration:
--   1. profiles: username, first_name, last_name, bio, profile_completed_at,
--      notify_email; save_my_profile(), profile_is_complete(), username_available();
--   2. telegram_accounts (who is who in Telegram, the bot's chat), the sign-in
--      state (telegram_auth_requests), link tokens for /start, the settings;
--   3. telegram_notifications — a twin of booking_emails, with claim/mark and
--      the ping from the site; the booking trigger queues both channels;
--   4. acting from the bot: _change_booking_status() holds the rules,
--      change_booking_status() and telegram_change_booking_status() call it;
--   5. organizers need a working bot chat to send a tour for review.
-- No pg_cron, no pg_net, no foreign keys to auth.users (Lovable refuses them).

-- ---------- 1) profiles ----------
alter table public.profiles
  add column username text,
  add column first_name text,
  add column last_name text,
  add column bio text,
  add column profile_completed_at timestamptz,
  add column notify_email boolean not null default true;
alter table public.profiles
  add constraint profiles_username_check check (username ~ '^[a-z0-9_]{5,32}$'),
  add constraint profiles_first_name_check check (char_length(first_name) between 1 and 60),
  add constraint profiles_last_name_check check (char_length(last_name) between 1 and 60),
  add constraint profiles_bio_check check (char_length(bio) <= 500);
create unique index profiles_username_lower_idx on public.profiles (lower(username));

-- Existing people keep their name; it is split only when it is clearly «Имя Фамилия».
update public.profiles
set first_name = split_part(btrim(name), ' ', 1), last_name = split_part(btrim(name), ' ', 2)
where first_name is null and last_name is null and btrim(coalesce(name, '')) ~ '^\S+ \S+$';

-- The nickname as the site keeps it: lower case, without «@».
create or replace function public.username_normalize(_username text)
returns text
language sql
immutable
as $$
  select lower(regexp_replace(btrim(coalesce(_username, '')), '^@', ''))
$$;
revoke all on function public.username_normalize(text) from public;
grant execute on function public.username_normalize(text) to anon, authenticated, service_role;

-- A live check in the form: valid and free (one's own nickname counts as free).
create or replace function public.username_available(_username text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.username_normalize(_username) ~ '^[a-z0-9_]{5,32}$'
    and not exists (
      select 1 from public.profiles p
      where lower(p.username) = public.username_normalize(_username)
        and p.id is distinct from auth.uid()
    )
$$;
revoke all on function public.username_available(text) from public, anon;
grant execute on function public.username_available(text) to authenticated;

-- First name, last name, nickname and a photo: a complete profile. Only one's
-- own (or any, for an admin); anyone else's reads as incomplete.
create or replace function public.profile_is_complete(_uid uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.first_name is not null and p.last_name is not null
      and p.username is not null and p.avatar_url is not null
    from public.profiles p
    where p.id = _uid and (_uid = auth.uid() or public.is_admin())
  ), false)
$$;
revoke all on function public.profile_is_complete(uuid) from public, anon;
grant execute on function public.profile_is_complete(uuid) to authenticated, service_role;

create or replace function public.save_my_profile(
  first_name text,
  last_name text,
  username text,
  bio text default null,
  phone text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _first text := btrim(coalesce(save_my_profile.first_name, ''));
  _last text := btrim(coalesce(save_my_profile.last_name, ''));
  _username text := public.username_normalize(save_my_profile.username);
  _bio text := nullif(btrim(coalesce(save_my_profile.bio, '')), '');
  _phone text := nullif(btrim(coalesce(save_my_profile.phone, '')), '');
  _complete boolean;
begin
  if char_length(_first) < 1 or char_length(_first) > 60 then
    raise exception 'profile_invalid_first_name: Укажите имя — до 60 символов' using errcode = '22023', hint = 'invalid_first_name';
  end if;
  if char_length(_last) < 1 or char_length(_last) > 60 then
    raise exception 'profile_invalid_last_name: Укажите фамилию — до 60 символов' using errcode = '22023', hint = 'invalid_last_name';
  end if;
  if _username !~ '^[a-z0-9_]{5,32}$' then
    raise exception 'username_invalid: Никнейм — от 5 до 32 латинских букв, цифр и подчёркиваний' using errcode = '22023', hint = 'username_invalid';
  end if;
  if exists (select 1 from public.profiles p where lower(p.username) = _username and p.id <> _uid) then
    raise exception 'username_taken: Этот никнейм уже занят' using errcode = '23505', hint = 'username_taken';
  end if;
  if char_length(coalesce(_bio, '')) > 500 then
    raise exception 'profile_invalid_bio: «О себе» — не больше 500 символов' using errcode = '22023', hint = 'invalid_bio';
  end if;
  if _phone is not null and char_length(regexp_replace(_phone, '\D', '', 'g')) not between 7 and 15 then
    raise exception 'profile_invalid_phone: Проверьте номер телефона' using errcode = '22023', hint = 'invalid_phone';
  end if;

  update public.profiles p set
    first_name = _first,
    last_name = _last,
    username = _username,
    bio = _bio,
    phone = _phone,
    name = left(_first || ' ' || _last, 120),
    profile_completed_at = case
      when p.avatar_url is not null then coalesce(p.profile_completed_at, now())
      else null
    end
  where p.id = _uid;

  select public.profile_is_complete(_uid) into _complete;
  return jsonb_build_object('completed', _complete);
exception
  when unique_violation then
    raise exception 'username_taken: Этот никнейм уже занят' using errcode = '23505', hint = 'username_taken';
end
$$;
revoke all on function public.save_my_profile(text, text, text, text, text) from public, anon;
grant execute on function public.save_my_profile(text, text, text, text, text) to authenticated;

-- ---------- 2) Telegram identity, sign-in state, link tokens, settings ----------
create table public.telegram_settings (
  id boolean primary key default true constraint telegram_settings_one_row check (id),
  -- The bot the site links to (t.me/<bot>): filled by the webhook's setup from getMe.
  bot_username text,
  site_url text not null default 'https://tourricon.app',
  cron_secret uuid not null default gen_random_uuid(),
  last_run_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.telegram_settings (id) values (true);
alter table public.telegram_settings enable row level security;
revoke all on public.telegram_settings from anon, authenticated;
grant all on public.telegram_settings to service_role;

-- The bot's name for the site's links; null until the webhook is set up.
create or replace function public.telegram_bot_username()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select s.bot_username from public.telegram_settings s where s.id
$$;
revoke all on function public.telegram_bot_username() from public;
grant execute on function public.telegram_bot_username() to anon, authenticated, service_role;

create or replace function public.telegram_set_bot(_bot_username text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.telegram_settings set bot_username = nullif(btrim(_bot_username), ''), updated_at = now() where id
$$;
revoke all on function public.telegram_set_bot(text) from public, anon, authenticated;
grant execute on function public.telegram_set_bot(text) to service_role;

create table public.telegram_accounts (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  telegram_id bigint not null unique,
  telegram_username text,
  first_name text,
  last_name text,
  photo_url text,
  phone text,
  -- A private chat's id equals the user's id, but it is kept as Telegram gives it.
  chat_id bigint,
  bot_can_message boolean not null default false,
  bot_blocked_at timestamptz,
  notify_bookings boolean not null default true,
  linked_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index telegram_accounts_chat_idx on public.telegram_accounts (chat_id);
alter table public.telegram_accounts enable row level security;
revoke all on public.telegram_accounts from anon, authenticated;
grant select (user_id, telegram_id, telegram_username, first_name, last_name, photo_url, chat_id,
  bot_can_message, bot_blocked_at, notify_bookings, linked_at, updated_at)
  on public.telegram_accounts to authenticated;
grant all on public.telegram_accounts to service_role;
create policy "telegram accounts own read" on public.telegram_accounts for select to authenticated
  using (user_id = auth.uid());
create trigger telegram_accounts_set_updated_at before update on public.telegram_accounts
  for each row execute function public.set_updated_at();

-- The sign-in in flight (state, PKCE, nonce): the Edge Function's own, 15 minutes.
create table public.telegram_auth_requests (
  state text primary key,
  code_verifier text not null,
  nonce text not null,
  mode text not null default 'login' constraint telegram_auth_requests_mode_check check (mode in ('login', 'link')),
  link_user_id uuid references public.profiles (id) on delete cascade,
  intent jsonb not null default '{}',
  created_at timestamptz not null default now(),
  used_at timestamptz
);
alter table public.telegram_auth_requests enable row level security;
revoke all on public.telegram_auth_requests from anon, authenticated;
grant all on public.telegram_auth_requests to service_role;

-- «Подключить Telegram»: the site gives the token, the person opens t.me/<bot>?start=<token>.
create table public.telegram_link_tokens (
  token text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  used_at timestamptz
);
create index telegram_link_tokens_user_idx on public.telegram_link_tokens (user_id);
alter table public.telegram_link_tokens enable row level security;
revoke all on public.telegram_link_tokens from anon, authenticated;
grant all on public.telegram_link_tokens to service_role;

-- 256 random bits as 64 hex characters: fits /start <payload> (64 characters at most).
create or replace function public.create_telegram_link_token()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  delete from public.telegram_link_tokens where created_at < now() - interval '1 day';
  insert into public.telegram_link_tokens (token, user_id) values (_token, _uid);
  return _token;
end
$$;
revoke all on function public.create_telegram_link_token() from public, anon;
grant execute on function public.create_telegram_link_token() to authenticated;

-- The bot got /start <token>: link this chat to the token's user.
-- {status: linked | invalid | other_account, user_id, lang}
create or replace function public.telegram_link_chat(
  _token text, _telegram_id bigint, _chat_id bigint,
  _username text default null, _first_name text default null, _last_name text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _t public.telegram_link_tokens%rowtype;
  _lang text;
begin
  select * into _t from public.telegram_link_tokens
  where token = _token and used_at is null and created_at > now() - interval '30 minutes'
  for update;
  if not found then
    return jsonb_build_object('status', 'invalid');
  end if;
  if exists (select 1 from public.telegram_accounts a where a.telegram_id = _telegram_id and a.user_id <> _t.user_id) then
    return jsonb_build_object('status', 'other_account');
  end if;
  update public.telegram_link_tokens set used_at = now() where token = _token;
  insert into public.telegram_accounts (user_id, telegram_id, telegram_username, first_name, last_name,
    chat_id, bot_can_message, bot_blocked_at)
  values (_t.user_id, _telegram_id, nullif(_username, ''), nullif(_first_name, ''), nullif(_last_name, ''),
    _chat_id, true, null)
  on conflict (user_id) do update set
    telegram_id = excluded.telegram_id,
    telegram_username = coalesce(excluded.telegram_username, public.telegram_accounts.telegram_username),
    first_name = coalesce(excluded.first_name, public.telegram_accounts.first_name),
    last_name = coalesce(excluded.last_name, public.telegram_accounts.last_name),
    chat_id = excluded.chat_id,
    bot_can_message = true,
    bot_blocked_at = null;
  select coalesce(p.preferred_language, 'ru') into _lang from public.profiles p where p.id = _t.user_id;
  return jsonb_build_object('status', 'linked', 'user_id', _t.user_id, 'lang', _lang);
end
$$;
revoke all on function public.telegram_link_chat(text, bigint, bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.telegram_link_chat(text, bigint, bigint, text, text, text) to service_role;

-- The bot heard from a chat: who is it? null when unknown.
-- {user_id, lang, name, notify_bookings, bot_can_message}
create or replace function public.telegram_chat_user(_telegram_id bigint)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('user_id', a.user_id, 'lang', coalesce(p.preferred_language, 'ru'),
    'name', coalesce(p.first_name, p.name, a.first_name), 'notify_bookings', a.notify_bookings,
    'bot_can_message', a.bot_can_message, 'active', p.status = 'active')
  from public.telegram_accounts a
  join public.profiles p on p.id = a.user_id
  where a.telegram_id = _telegram_id
$$;
revoke all on function public.telegram_chat_user(bigint) from public, anon, authenticated;
grant execute on function public.telegram_chat_user(bigint) to service_role;

-- The chat opened (/start, a message): the bot may write; blocked: it may not.
create or replace function public.telegram_chat_state(_telegram_id bigint, _chat_id bigint, _blocked boolean)
returns void
language sql
security definer
set search_path = public
as $$
  update public.telegram_accounts set
    chat_id = coalesce(_chat_id, chat_id),
    bot_can_message = not _blocked,
    bot_blocked_at = case when _blocked then coalesce(bot_blocked_at, now()) else null end
  where telegram_id = _telegram_id
$$;
revoke all on function public.telegram_chat_state(bigint, bigint, boolean) from public, anon, authenticated;
grant execute on function public.telegram_chat_state(bigint, bigint, boolean) to service_role;

create or replace function public.telegram_set_notify(_telegram_id bigint, _enabled boolean)
returns void
language sql
security definer
set search_path = public
as $$
  update public.telegram_accounts set notify_bookings = _enabled where telegram_id = _telegram_id
$$;
revoke all on function public.telegram_set_notify(bigint, boolean) from public, anon, authenticated;
grant execute on function public.telegram_set_notify(bigint, boolean) to service_role;

-- Signing in with Telegram (the Edge Function telegram-auth, service role).
-- Records or refreshes the Telegram identity of a user; on the first time
-- prefills the profile from the claims without touching what the person
-- edited. {first_login, username_prefilled}
create or replace function public.telegram_sign_in(_user_id uuid, _telegram_id bigint, _claims jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _first boolean := not exists (select 1 from public.telegram_accounts a where a.user_id = _user_id);
  _username text := public.username_normalize(_claims ->> 'preferred_username');
  _prefilled boolean := false;
  _phone text := nullif(btrim(coalesce(_claims ->> 'phone_number', '')), '');
begin
  if exists (select 1 from public.telegram_accounts a where a.telegram_id = _telegram_id and a.user_id <> _user_id) then
    raise exception 'telegram_other_account: Этот Telegram уже привязан к другому аккаунту'
      using errcode = '23505', hint = 'telegram_other_account';
  end if;
  insert into public.telegram_accounts (user_id, telegram_id, telegram_username, first_name, last_name, photo_url, phone)
  values (_user_id, _telegram_id, nullif(_claims ->> 'preferred_username', ''),
    nullif(_claims ->> 'given_name', ''), nullif(_claims ->> 'family_name', ''),
    nullif(_claims ->> 'picture', ''), _phone)
  on conflict (user_id) do update set
    telegram_id = excluded.telegram_id,
    telegram_username = coalesce(excluded.telegram_username, public.telegram_accounts.telegram_username),
    first_name = coalesce(excluded.first_name, public.telegram_accounts.first_name),
    last_name = coalesce(excluded.last_name, public.telegram_accounts.last_name),
    photo_url = coalesce(excluded.photo_url, public.telegram_accounts.photo_url),
    phone = coalesce(excluded.phone, public.telegram_accounts.phone);

  if _first then
    if _username ~ '^[a-z0-9_]{5,32}$'
      and not exists (select 1 from public.profiles p where lower(p.username) = _username) then
      update public.profiles p set username = _username where p.id = _user_id and p.username is null;
      _prefilled := found;
    end if;
    update public.profiles p set
      first_name = coalesce(p.first_name, left(nullif(btrim(coalesce(_claims ->> 'given_name', '')), ''), 60)),
      last_name = coalesce(p.last_name, left(nullif(btrim(coalesce(_claims ->> 'family_name', '')), ''), 60)),
      phone = coalesce(p.phone, case when _phone is not null then '+' || regexp_replace(_phone, '\D', '', 'g') end),
      name = coalesce(p.name, left(nullif(btrim(coalesce(_claims ->> 'name', '')), ''), 120))
    where p.id = _user_id;
  end if;
  return jsonb_build_object('first_login', _first, 'username_prefilled', _prefilled);
end
$$;
revoke all on function public.telegram_sign_in(uuid, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.telegram_sign_in(uuid, bigint, jsonb) to service_role;

-- A photo imported from Telegram: only while the person has none of their own.
create or replace function public.telegram_set_avatar(_user_id uuid, _avatar_url text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles p set avatar_url = _avatar_url where p.id = _user_id and p.avatar_url is null;
  return found;
end
$$;
revoke all on function public.telegram_set_avatar(uuid, text) from public, anon, authenticated;
grant execute on function public.telegram_set_avatar(uuid, text) to service_role;

-- Accounts made by Telegram have an address nobody mails: tg<id>@users.tourricon.app.
create or replace function public.is_synthetic_email(_email text)
returns boolean
language sql
immutable
as $$
  select coalesce(_email, '') ~* '@users\.tourricon\.app$'
$$;
revoke all on function public.is_synthetic_email(text) from public;
grant execute on function public.is_synthetic_email(text) to anon, authenticated, service_role;

-- For the UI: the Telegram link and both channels.
create or replace function public.my_telegram_status()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'linked', a.user_id is not null,
    'telegram_username', a.telegram_username,
    'bot_can_message', coalesce(a.bot_can_message, false),
    'bot_blocked', a.bot_blocked_at is not null,
    'notify_bookings', coalesce(a.notify_bookings, true),
    'notify_email', p.notify_email,
    'telegram_only_login', public.is_synthetic_email((select u.email::text from auth.users u where u.id = auth.uid())),
    'bot_username', (select s.bot_username from public.telegram_settings s where s.id)
  )
  from public.profiles p
  left join public.telegram_accounts a on a.user_id = p.id
  where p.id = auth.uid()
$$;
revoke all on function public.my_telegram_status() from public, anon;
grant execute on function public.my_telegram_status() to authenticated;

create or replace function public.set_telegram_notifications(enabled boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  update public.telegram_accounts set notify_bookings = coalesce(enabled, true) where user_id = _uid;
  if not found then
    raise exception 'telegram_not_connected: Сначала подключите Telegram' using errcode = 'P0002', hint = 'telegram_not_connected';
  end if;
end
$$;
revoke all on function public.set_telegram_notifications(boolean) from public, anon;
grant execute on function public.set_telegram_notifications(boolean) to authenticated;

create or replace function public.set_email_notifications(enabled boolean)
returns void
language sql
security definer
set search_path = public
as $$
  update public.profiles set notify_email = coalesce(enabled, true) where id = public.assert_active_user()
$$;
revoke all on function public.set_email_notifications(boolean) from public, anon;
grant execute on function public.set_email_notifications(boolean) to authenticated;

create or replace function public.unlink_telegram()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  if public.is_synthetic_email((select u.email::text from auth.users u where u.id = _uid)) then
    raise exception 'telegram_only_login: Telegram — единственный способ входа в этот аккаунт; сначала добавьте email и пароль'
      using errcode = '42501', hint = 'telegram_only_login';
  end if;
  delete from public.telegram_accounts where user_id = _uid;
end
$$;
revoke all on function public.unlink_telegram() from public, anon;
grant execute on function public.unlink_telegram() to authenticated;

-- ---------- 3) notifications ----------
create table public.telegram_notifications (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null unique,
  kind text not null constraint telegram_notifications_kind_check check (kind in (
    'booking_new', 'booking_accepted', 'booking_rejected',
    'booking_cancelled_by_tourist', 'booking_cancelled_by_organizer', 'booking_completed', 'test')),
  booking_id uuid references public.bookings (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete cascade,
  chat_id bigint not null,
  lang text not null default 'ru' constraint telegram_notifications_lang_check check (lang in ('ru', 'en', 'ky')),
  data jsonb not null default '{}',
  status text not null default 'pending'
    constraint telegram_notifications_status_check check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  last_error text,
  telegram_message_id bigint,
  locked_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index telegram_notifications_pending_idx on public.telegram_notifications (created_at)
  where status in ('pending', 'sending');
create index telegram_notifications_booking_idx on public.telegram_notifications (booking_id);
alter table public.telegram_notifications enable row level security;
revoke all on public.telegram_notifications from anon, authenticated;
grant all on public.telegram_notifications to service_role;

create or replace function public.telegram_notifications_claim(p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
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
$$;

-- p_final: no more attempts (the person blocked the bot).
create or replace function public.telegram_notifications_mark(
  p_id uuid, p_ok boolean, p_error text default null, p_message_id bigint default null, p_final boolean default false)
returns void
language sql
security definer
set search_path = public
as $$
  update public.telegram_notifications set
    status = case when p_ok then 'sent' when p_final or attempts >= 5 then 'failed' else 'pending' end,
    sent_at = case when p_ok then now() end,
    last_error = case when p_ok then null else left(coalesce(p_error, 'error'), 500) end,
    telegram_message_id = coalesce(p_message_id, telegram_message_id),
    locked_at = null
  where id = p_id and status = 'sending'
$$;

create or replace function public.telegram_mark_run()
returns void
language sql
security definer
set search_path = public
as $$
  update public.telegram_settings set last_run_at = now() where id
$$;

create or replace function public.telegram_notifications_ping()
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
  update public.telegram_settings
  set last_run_at = now()
  where id and (last_run_at is null or last_run_at < now() - interval '10 seconds')
  returning true into _ok;
  return coalesce(_ok, false);
end
$$;

-- «Отправить тестовое сообщение» from the cabinet.
create or replace function public.queue_telegram_test_message()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _a public.telegram_accounts%rowtype;
begin
  select * into _a from public.telegram_accounts a where a.user_id = _uid;
  if not found or _a.chat_id is null or not _a.bot_can_message or _a.bot_blocked_at is not null then
    raise exception 'telegram_not_connected: Сначала подключите Telegram' using errcode = 'P0002', hint = 'telegram_not_connected';
  end if;
  insert into public.telegram_notifications (dedupe_key, kind, user_id, chat_id, lang, data)
  values ('test:' || _uid || ':' || date_trunc('minute', now())::text, 'test', _uid, _a.chat_id,
    coalesce((select p.preferred_language from public.profiles p where p.id = _uid), 'ru'), '{}')
  on conflict (dedupe_key) do nothing;
end
$$;

revoke all on function public.telegram_notifications_claim(integer) from public, anon, authenticated;
revoke all on function public.telegram_notifications_mark(uuid, boolean, text, bigint, boolean) from public, anon, authenticated;
revoke all on function public.telegram_mark_run() from public, anon, authenticated;
revoke all on function public.telegram_notifications_ping() from public, anon;
revoke all on function public.queue_telegram_test_message() from public, anon;
grant execute on function public.telegram_notifications_claim(integer) to service_role;
grant execute on function public.telegram_notifications_mark(uuid, boolean, text, bigint, boolean) to service_role;
grant execute on function public.telegram_mark_run() to service_role;
grant execute on function public.telegram_notifications_ping() to authenticated;
grant execute on function public.queue_telegram_test_message() to authenticated;

-- The email of a person: none for the synthetic Telegram address.
create or replace function public.booking_email_of(_user_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select u.email::text from auth.users u
  where u.id = _user_id and not public.is_synthetic_email(u.email::text)
$$;

-- One event, both channels. The email goes when there is an address and the
-- person (if known) wants emails; the Telegram message when the bot may write.
create or replace function public.booking_notify(
  _kind text, _booking_id uuid, _user_id uuid, _email text, _lang text, _data jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _a public.telegram_accounts%rowtype;
begin
  if _email is not null
    and (_user_id is null or coalesce((select p.notify_email from public.profiles p where p.id = _user_id), true)) then
    insert into public.booking_emails (dedupe_key, kind, booking_id, to_email, lang, data)
    values (_kind || ':' || _booking_id, _kind, _booking_id, _email, _lang, _data)
    on conflict (dedupe_key) do nothing;
  end if;
  if _user_id is not null then
    select * into _a from public.telegram_accounts a where a.user_id = _user_id;
    if found and _a.chat_id is not null and _a.bot_can_message and _a.notify_bookings and _a.bot_blocked_at is null then
      insert into public.telegram_notifications (dedupe_key, kind, booking_id, user_id, chat_id, lang, data)
      values (_kind || ':' || _booking_id, _kind, _booking_id, _user_id, _a.chat_id, _lang, _data)
      on conflict (dedupe_key) do nothing;
    end if;
  end if;
end
$$;
revoke all on function public.booking_notify(text, uuid, uuid, text, text, jsonb) from public, anon, authenticated;

-- The booking trigger (20261101160000_cc_booking_emails.sql): the same
-- recipients and data, now through booking_notify().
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
    if new.status = 'new' then
      perform public.booking_notify('booking_new', new.id, _o.user_id, _organizer_email, _organizer_lang,
        _base || jsonb_build_object('comment', new.comment, 'tourist_phone', new.contact_phone,
          'tourist_email', new.contact_email, 'tourist_lang', _tourist_lang));
    end if;
    return new;
  end if;

  if new.status = 'accepted' then
    perform public.booking_notify('booking_accepted', new.id, new.tourist_id, _tourist_email, _tourist_lang,
      _base || jsonb_build_object('phone', _o.phone, 'whatsapp', _o.whatsapp, 'telegram', _o.telegram));
  elsif new.status = 'rejected' then
    perform public.booking_notify('booking_rejected', new.id, new.tourist_id, _tourist_email, _tourist_lang,
      _base || jsonb_build_object('reason', new.cancel_reason));
  elsif new.status = 'cancelled' then
    -- The side that did not act is told; after an admin, both.
    if _actor in ('tourist', 'admin', 'system') then
      perform public.booking_notify('booking_cancelled_by_tourist', new.id, _o.user_id, _organizer_email,
        _organizer_lang, _base || jsonb_build_object('reason', new.cancel_reason));
    end if;
    if _actor in ('organizer', 'admin', 'system') then
      perform public.booking_notify('booking_cancelled_by_organizer', new.id, new.tourist_id, _tourist_email,
        _tourist_lang, _base || jsonb_build_object('reason', new.cancel_reason));
    end if;
  elsif new.status = 'completed' then
    perform public.booking_notify('booking_completed', new.id, new.tourist_id, _tourist_email, _tourist_lang, _base);
  end if;
  return new;
end
$$;

-- ---------- 4) acting from the bot ----------
-- The rules of change_booking_status (0004_cc_i18n_error_codes.sql), for a given actor.
create or replace function public._change_booking_status(_actor uuid, booking_id uuid, new_status text, reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _b public.bookings%rowtype;
  _is_tourist boolean;
  _is_organizer boolean;
  _reason text := nullif(btrim(coalesce(_change_booking_status.reason, '')), '');
  _today date := (now() at time zone 'Asia/Bishkek')::date;
  _allowed boolean := false;
begin
  select * into _b from public.bookings b where b.id = _change_booking_status.booking_id for update;
  if not found then
    raise exception 'booking_not_found: Заявка не найдена' using errcode = 'P0002';
  end if;

  _is_tourist := _b.tourist_id is not distinct from _actor;
  _is_organizer := public.tour_owner_id(_b.tour_id) is not distinct from _actor;
  if not (_is_tourist or _is_organizer) then
    -- Same error as a missing row: don't reveal other people's bookings.
    raise exception 'booking_not_found: Заявка не найдена' using errcode = 'P0002';
  end if;
  if _is_tourist and _is_organizer then
    raise exception 'own_tour_booking_status: Нельзя быть одновременно туристом и организатором одной заявки'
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
    raise exception 'booking_transition_not_allowed: Нельзя перевести заявку из статуса % в %', _b.status, new_status
      using errcode = '42501', hint = 'transition_not_allowed';
  end if;

  if new_status = 'completed' and _today < _b.desired_date then
    raise exception 'booking_too_early: Заявку можно завершить не раньше %', _b.desired_date
      using errcode = '22023', hint = 'too_early';
  end if;

  if new_status in ('rejected', 'cancelled') then
    if _reason is null then
      raise exception 'booking_reason_required: Укажите причину' using errcode = '22023', hint = 'reason_required';
    end if;
    if char_length(_reason) > 500 then
      raise exception 'booking_reason_too_long: Причина слишком длинная' using errcode = '22023', hint = 'reason_too_long';
    end if;
  end if;

  update public.bookings b set
    status = new_status,
    status_changed_at = now(),
    cancel_reason = case when new_status in ('rejected', 'cancelled') then _reason else b.cancel_reason end
  where b.id = _b.id;
end
$$;
revoke all on function public._change_booking_status(uuid, uuid, text, text) from public, anon, authenticated;

create or replace function public.change_booking_status(booking_id uuid, new_status text, reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public._change_booking_status(public.assert_active_user(), booking_id, new_status, reason);
end
$$;

-- From the bot: the person is found by their Telegram id and acts as on the
-- site. auth.uid() is set to them for the transaction, so the status history
-- and the notifications see the same actor as a change made on the site.
-- {status} — the booking's status afterwards.
create or replace function public.telegram_change_booking_status(
  _telegram_id bigint, booking_id uuid, new_status text, reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid;
  _status text;
begin
  select a.user_id into _uid from public.telegram_accounts a where a.telegram_id = _telegram_id;
  if _uid is null then
    raise exception 'telegram_not_connected: Этот Telegram не привязан к аккаунту' using errcode = 'P0002', hint = 'telegram_not_connected';
  end if;
  if not public.is_active_user(_uid) then
    raise exception 'account_blocked: Аккаунт заблокирован' using errcode = '42501', hint = 'blocked';
  end if;
  perform set_config('request.jwt.claim.sub', _uid::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  perform public._change_booking_status(_uid, booking_id, new_status, reason);
  select b.status into _status from public.bookings b where b.id = telegram_change_booking_status.booking_id;
  return jsonb_build_object('status', _status);
end
$$;
revoke all on function public.telegram_change_booking_status(bigint, uuid, text, text) from public, anon, authenticated;
grant execute on function public.telegram_change_booking_status(bigint, uuid, text, text) to service_role;

-- What the bot shows about a booking (the organizer's view): service role only.
create or replace function public.telegram_booking_brief(_telegram_id bigint, _booking_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('status', b.status, 'tour_title', t.title, 'tourist_name', b.contact_name,
    'desired_date', b.desired_date, 'participants', b.participants_count,
    'lang', coalesce(p.preferred_language, 'ru'))
  from public.bookings b
  join public.tours t on t.id = b.tour_id
  join public.organizer_profiles o on o.id = t.organizer_id
  join public.telegram_accounts a on a.user_id = o.user_id and a.telegram_id = _telegram_id
  left join public.profiles p on p.id = o.user_id
  where b.id = _booking_id
$$;
revoke all on function public.telegram_booking_brief(bigint, uuid) from public, anon, authenticated;
grant execute on function public.telegram_booking_brief(bigint, uuid) to service_role;

-- «Отклонить» in the chat asks for a reason: the question waits for the answer.
create table public.telegram_pending_actions (
  telegram_id bigint primary key,
  chat_id bigint not null,
  booking_id uuid not null references public.bookings (id) on delete cascade,
  action text not null constraint telegram_pending_actions_action_check check (action in ('reject', 'cancel')),
  prompt_message_id bigint,
  created_at timestamptz not null default now()
);
alter table public.telegram_pending_actions enable row level security;
revoke all on public.telegram_pending_actions from anon, authenticated;
grant all on public.telegram_pending_actions to service_role;

-- ---------- 5) organizers need the bot ----------
create or replace function public.telegram_required_for_organizers()
returns boolean
language sql
immutable
as $$ select true $$;
revoke all on function public.telegram_required_for_organizers() from public;
grant execute on function public.telegram_required_for_organizers() to anon, authenticated, service_role;

-- The bot can write to the current person (or to _uid).
create or replace function public.telegram_connected(_uid uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.telegram_accounts a
    where a.user_id = _uid and a.chat_id is not null and a.bot_can_message and a.bot_blocked_at is null
      and (_uid = auth.uid() or public.is_admin() or current_user = 'service_role')
  )
$$;
revoke all on function public.telegram_connected(uuid) from public, anon;
grant execute on function public.telegram_connected(uuid) to authenticated, service_role;

create or replace function public.submit_tour_for_review(_tour_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _tour public.tours%rowtype;
begin
  select * into _tour from public.tours
  where id = _tour_id and organizer_id = public.my_organizer_id() and deleted_at is null
  for update;
  if not found then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002';
  end if;
  if _tour.status not in ('draft', 'rejected') then
    raise exception 'tour_submit_not_allowed: Тур нельзя отправить на модерацию из статуса %', _tour.status
      using errcode = '42501', hint = 'transition_not_allowed';
  end if;
  if _tour.short_description is null or _tour.description is null
    or _tour.duration_hours is null or _tour.max_participants is null then
    raise exception 'tour_incomplete: Заполните обязательные поля тура' using errcode = '22023', hint = 'incomplete';
  end if;
  if not exists (select 1 from public.tour_media m where m.tour_id = _tour.id) then
    raise exception 'tour_no_photos: Добавьте хотя бы одно фото' using errcode = '22023', hint = 'no_photos';
  end if;
  if not exists (select 1 from public.tour_locations l where l.tour_id = _tour.id) then
    raise exception 'tour_no_locations: Укажите хотя бы одно место' using errcode = '22023', hint = 'no_locations';
  end if;
  -- Requests arrive in Telegram: without the bot the organizer would miss them.
  if public.telegram_required_for_organizers() and not public.telegram_connected(auth.uid()) then
    raise exception 'telegram_not_connected: Подключите Telegram, чтобы получать заявки' using errcode = '42501', hint = 'telegram_not_connected';
  end if;

  update public.tours set status = 'pending_review', rejection_reason = null where id = _tour.id;
end
$$;
