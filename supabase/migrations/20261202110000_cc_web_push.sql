-- ============ Push notifications in the browser (docs/push.md; docs/improvement-plan.md, G2) ============
-- For those who have not connected Telegram: a booking accepted or declined,
-- a trip cancelled by the organizer, a new message in a booking's chat, «Завтра
-- поездка», «Освободилось место». Behind the rollout flag web_push (docs/flags.md).
--
-- 1) profiles.push_bookings, push_chat, push_trips: the categories, on by default.
-- 2) push_settings: the address of push-notify, its cron secret, the time of the
--    last run, and the hosts of the push services a subscription may point to
--    (a subscription is an address the function will POST to: only the
--    browsers' push services, not any https address).
-- 3) push_subscriptions: one row per browser (endpoint), owned by the account
--    signed in when it subscribed. save_push_subscription, delete_push_subscription,
--    my_push_status, set_push_prefs, send_test_push for the site.
-- 4) push_notifications: the outbox, one row per event and person; push-notify
--    sends it to each of that person's browsers (push_notifications_claim,
--    push_notifications_mark, push_subscription_report: 404 / 410 or five
--    failures in a row remove the subscription).
-- 5) What queues: new triggers on bookings (accepted, rejected, cancelled by
--    someone other than the traveller), booking_messages (the other side of the
--    chat; one notification per unread batch, as Telegram) and
--    social_notifications (seat_free); push_trip_reminders_enqueue() once a day.
--    The protected functions that queue the Telegram messages stay as they are.
-- 6) push_notify_kick() and pg_cron, as in R1 (20261129180000_cc_worker_schedule.sql):
--    every minute while the outbox has work, and the reminders at 19:00 Bishkek.
--
-- Only adds. Running the file again changes nothing.

-- ---------- 1) the categories ----------
alter table public.profiles add column if not exists push_bookings boolean not null default true;
alter table public.profiles add column if not exists push_chat boolean not null default true;
alter table public.profiles add column if not exists push_trips boolean not null default true;

-- ---------- 2) settings ----------
create table if not exists public.push_settings (
  id boolean primary key default true constraint push_settings_singleton check (id),
  function_url text,
  cron_secret uuid not null default gen_random_uuid(),
  -- A subscription's endpoint must be on one of these hosts or under them
  -- (fcm.googleapis.com is under googleapis.com).
  allowed_hosts text[] not null default array['googleapis.com', 'push.services.mozilla.com',
    'push.apple.com', 'notify.windows.com'],
  last_run_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.push_settings enable row level security;
revoke all on public.push_settings from public, anon, authenticated;
grant all on public.push_settings to service_role;
insert into public.push_settings (id, function_url)
values (true, 'https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/push-notify')
on conflict (id) do nothing;

-- ---------- 3) subscriptions ----------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null constraint push_subscriptions_endpoint_key unique,
  p256dh text not null,
  auth text not null,
  lang text not null default 'ru' constraint push_subscriptions_lang_check check (lang in ('ru', 'en', 'ky')),
  user_agent text constraint push_subscriptions_user_agent_check check (char_length(user_agent) <= 300),
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  failures integer not null default 0
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id, created_at);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public, anon, authenticated;
grant all on public.push_subscriptions to service_role;

-- The flag web_push as the database sees it (docs/flags.md, «Ограничения»):
-- off — nobody; staff — administrators and moderators; percent and all —
-- everyone (the share of visitors is the page's business). For a given account:
-- the one subscribing, or the one a notification is for.
create or replace function public._push_allowed(_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case coalesce((select f.audience from public.site_flags f where f.key = 'web_push'), 'off')
    when 'off' then false
    when 'staff' then exists (select 1 from public.profiles p
      where p.id = _uid and (p.is_moderator or p.is_admin) and p.status = 'active')
    else true
  end
$$;

-- An endpoint the function may send to: https, on an allowed host, of a sane length.
create or replace function public._push_endpoint_ok(_endpoint text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _host text;
begin
  if _endpoint is null or char_length(_endpoint) > 2048 or _endpoint !~ '^https://[^/?#@\s]+/' then
    return false;
  end if;
  _host := lower(substring(_endpoint from '^https://([^/?#:@\s]+)'));
  return exists (
    select 1 from public.push_settings s, unnest(s.allowed_hosts) h
    where s.id and (_host = lower(h) or _host like '%.' || lower(h))
  );
end
$$;

-- {available, bookings, chat, trips, devices, this_device}: what the account's
-- settings show. p_endpoint — this browser's subscription, if it has one.
create or replace function public.my_push_status(p_endpoint text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _p public.profiles%rowtype;
begin
  if _uid is null then
    raise exception 'auth_required: Нужно войти в аккаунт' using errcode = '42501', hint = 'not_authenticated';
  end if;
  select * into _p from public.profiles p where p.id = _uid;
  return jsonb_build_object(
    'available', public._push_allowed(_uid),
    'bookings', coalesce(_p.push_bookings, true),
    'chat', coalesce(_p.push_chat, true),
    'trips', coalesce(_p.push_trips, true),
    'devices', (select count(*) from public.push_subscriptions s where s.user_id = _uid),
    'this_device', p_endpoint is not null and exists (
      select 1 from public.push_subscriptions s where s.user_id = _uid and s.endpoint = p_endpoint)
  );
end
$$;

-- This browser's subscription (PushSubscription.toJSON()). The same browser
-- signed in to another account moves to it: a device notifies the one who uses
-- it now. At most 10 browsers per account: the oldest goes.
create or replace function public.save_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_lang text default 'ru', p_user_agent text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _endpoint text := btrim(coalesce(p_endpoint, ''));
  _p256dh text := btrim(coalesce(p_p256dh, ''));
  _auth text := btrim(coalesce(p_auth, ''));
begin
  if not public._push_allowed(_uid) then
    raise exception 'push_unavailable: Уведомления в браузере пока недоступны'
      using errcode = '42501', hint = 'push_unavailable';
  end if;
  -- p256dh: a P-256 point, 65 bytes (87 characters of base64url); auth: 16 bytes (22).
  if not public._push_endpoint_ok(_endpoint)
     or _p256dh !~ '^[A-Za-z0-9_-]{86,88}=*$'
     or _auth !~ '^[A-Za-z0-9_-]{21,24}=*$' then
    raise exception 'push_invalid_subscription: Браузер вернул неверную подписку на уведомления'
      using errcode = '22023', hint = 'push_invalid_subscription';
  end if;

  -- clock_timestamp(): the order of the browsers holds within one transaction too.
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, lang, user_agent, created_at)
  values (_uid, _endpoint, _p256dh, _auth, public.i18n_lang(p_lang),
    nullif(left(btrim(coalesce(p_user_agent, '')), 300), ''), clock_timestamp())
  on conflict (endpoint) do update set
    user_id = excluded.user_id,
    p256dh = excluded.p256dh,
    auth = excluded.auth,
    lang = excluded.lang,
    user_agent = excluded.user_agent,
    failures = 0,
    created_at = case when push_subscriptions.user_id = excluded.user_id
      then push_subscriptions.created_at else excluded.created_at end;

  delete from public.push_subscriptions s
  where s.user_id = _uid and s.id in (
    select x.id from public.push_subscriptions x where x.user_id = _uid
    order by x.created_at desc, x.id desc offset 10);

  return public.my_push_status(_endpoint);
end
$$;

-- «Выключить на этом устройстве», and signing out: this browser stops notifying
-- this account. Someone else's endpoint is left alone.
create or replace function public.delete_push_subscription(p_endpoint text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
begin
  if _uid is null then
    raise exception 'auth_required: Нужно войти в аккаунт' using errcode = '42501', hint = 'not_authenticated';
  end if;
  delete from public.push_subscriptions s where s.user_id = _uid and s.endpoint = p_endpoint;
  return public.my_push_status(null);
end
$$;

-- The categories; null leaves one as it is.
create or replace function public.set_push_prefs(
  p_bookings boolean default null, p_chat boolean default null, p_trips boolean default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  update public.profiles p set
    push_bookings = coalesce(p_bookings, p.push_bookings),
    push_chat = coalesce(p_chat, p.push_chat),
    push_trips = coalesce(p_trips, p.push_trips)
  where p.id = _uid;
  return public.my_push_status(null);
end
$$;

-- ---------- 4) the outbox ----------
create table if not exists public.push_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null constraint push_notifications_kind_check check (kind in (
    'booking_accepted', 'booking_rejected', 'booking_cancelled', 'chat_message',
    'trip_reminder', 'seat_free', 'test')),
  -- What the text needs: the tour's title in each language, a name, a date, and
  -- the page (path without the language prefix; localized — add it).
  data jsonb not null default '{}',
  dedupe_key text not null constraint push_notifications_dedupe_key_key unique,
  status text not null default 'pending'
    constraint push_notifications_status_check check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  last_error text,
  locked_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists push_notifications_pending_idx on public.push_notifications (created_at)
  where status in ('pending', 'sending');
create index if not exists push_notifications_user_idx on public.push_notifications (user_id, kind, created_at);
alter table public.push_notifications enable row level security;
revoke all on public.push_notifications from public, anon, authenticated;
grant all on public.push_notifications to service_role;

-- One notification for an account, when the flag lets it, the account is
-- active, the category is on and it has a browser to send to.
create or replace function public._push_enqueue(
  _uid uuid, _category text, _kind text, _dedupe text, _data jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _p public.profiles%rowtype;
  _n integer;
begin
  if _uid is null or not public._push_allowed(_uid) or not public.is_active_user(_uid) then
    return false;
  end if;
  select * into _p from public.profiles p where p.id = _uid;
  if not found
     or (_category = 'bookings' and not _p.push_bookings)
     or (_category = 'chat' and not _p.push_chat)
     or (_category = 'trips' and not _p.push_trips)
     or not exists (select 1 from public.push_subscriptions s where s.user_id = _uid) then
    return false;
  end if;
  insert into public.push_notifications (user_id, kind, dedupe_key, data)
  values (_uid, _kind, _dedupe, coalesce(_data, '{}'::jsonb))
  on conflict (dedupe_key) do nothing;
  get diagnostics _n = row_count;
  return _n > 0;
end
$$;

-- The tour's title in the three languages (the text is in each browser's own).
create or replace function public._push_tour_titles(_tour_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'ru', t.title,
    'en', coalesce((select tt.title from public.tour_translations tt where tt.tour_id = t.id and tt.lang = 'en'), t.title),
    'ky', coalesce((select tt.title from public.tour_translations tt where tt.tour_id = t.id and tt.lang = 'ky'), t.title))
  from public.tours t where t.id = _tour_id
$$;

-- «Проверить»: a notification to every browser of the account.
create or replace function public.send_test_push()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  if not exists (select 1 from public.push_subscriptions s where s.user_id = _uid) then
    raise exception 'push_no_devices: Уведомления не включены ни на одном устройстве'
      using errcode = 'P0002', hint = 'push_no_devices';
  end if;
  return public._push_enqueue(_uid, null, 'test',
    'test:' || _uid || ':' || date_trunc('minute', now())::text,
    jsonb_build_object('path', '/account/settings', 'localized', true));
end
$$;

-- The next notifications with their browsers: [{id, kind, data, subscriptions:
-- [{id, endpoint, p256dh, auth, lang}]}]. A row stuck in «sending» for 15
-- minutes goes back to the queue. A failed attempt waits attempts² minutes
-- (1, 4, 9, 16) before the next: not again within the same run.
create or replace function public.push_notifications_claim(p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _batch jsonb;
begin
  update public.push_notifications set status = 'pending', locked_at = null
  where status = 'sending' and locked_at < now() - interval '15 minutes';

  with batch as (
    select m.id from public.push_notifications m
    where m.status = 'pending'
      and (m.locked_at is null or m.locked_at < now() - make_interval(mins => m.attempts * m.attempts))
    order by m.created_at, m.id
    limit greatest(least(coalesce(p_limit, 20), 100), 1)
    for update skip locked
  ), claimed as (
    update public.push_notifications m
    set status = 'sending', attempts = m.attempts + 1, locked_at = now()
    from batch
    where m.id = batch.id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'data', c.data,
      'subscriptions', coalesce((
        select jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh,
            'auth', s.auth, 'lang', s.lang) order by s.created_at, s.id)
        from public.push_subscriptions s where s.user_id = c.user_id), '[]'::jsonb))
    order by c.created_at, c.id), '[]'::jsonb)
  into _batch
  from claimed c;
  return _batch;
end
$$;

-- p_final: no more attempts (no browser is left).
create or replace function public.push_notifications_mark(
  p_id uuid, p_ok boolean, p_error text default null, p_final boolean default false)
returns void
language sql
security definer
set search_path = public
as $$
  update public.push_notifications set
    status = case when p_ok then 'sent' when p_final or attempts >= 5 then 'failed' else 'pending' end,
    sent_at = case when p_ok then now() end,
    last_error = case when p_ok then null else left(coalesce(p_error, 'error'), 500) end,
    -- A failure keeps the time of the attempt: the claim waits before the next.
    locked_at = case when p_ok then null else now() end
  where id = p_id and status = 'sending'
$$;

-- The push service's answer for one browser (p_status 0: no answer at all).
-- 2xx — delivered; 404 / 410 — the subscription is gone (RFC 8030 §7.3);
-- anything else counts as a failure, and the fifth in a row removes it.
-- 'ok' | 'gone' | 'failed'.
create or replace function public.push_subscription_report(p_id uuid, p_status integer)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  _failures integer;
begin
  if p_status between 200 and 299 then
    update public.push_subscriptions set last_ok_at = now(), failures = 0 where id = p_id;
    return 'ok';
  end if;
  if p_status in (404, 410) then
    delete from public.push_subscriptions where id = p_id;
    return 'gone';
  end if;
  update public.push_subscriptions set failures = failures + 1 where id = p_id
  returning failures into _failures;
  if _failures >= 5 then
    delete from public.push_subscriptions where id = p_id;
    return 'gone';
  end if;
  return 'failed';
end
$$;

create or replace function public.push_mark_run()
returns void
language sql
security definer
set search_path = public
as $$
  update public.push_settings set last_run_at = now() where id
$$;

-- A signed-in visitor's page asks for a run after an event: at most one start
-- in 10 seconds for everybody, none while the flag is off.
create or replace function public.push_notifications_ping()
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
  if coalesce((select f.audience from public.site_flags f where f.key = 'web_push'), 'off') = 'off' then
    return false;
  end if;
  update public.push_settings
  set last_run_at = now()
  where id and (last_run_at is null or last_run_at < now() - interval '10 seconds')
  returning true into _ok;
  return coalesce(_ok, false);
end
$$;

-- ---------- 5) what queues ----------
-- A booking accepted, declined, or cancelled by someone other than the traveller
-- (the organizer, the team; a cancellation from the bot has no account and is
-- not told). Demo bookings, tours and organizers send nothing, as in
-- booking_emails_queue().
create or replace function public._bookings_push()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _t public.tours%rowtype;
  _organizer text;
  _kind text;
begin
  if new.is_demo then
    return null;
  end if;
  _kind := case new.status
    when 'accepted' then 'booking_accepted'
    when 'rejected' then 'booking_rejected'
    when 'cancelled' then case when auth.uid() is not null and auth.uid() <> new.tourist_id
      then 'booking_cancelled' end
  end;
  if _kind is null then
    return null;
  end if;
  select * into _t from public.tours t where t.id = new.tour_id;
  if not found or _t.is_demo then
    return null;
  end if;
  select o.display_name into _organizer from public.organizer_profiles o
  where o.id = _t.organizer_id and not o.is_demo;
  if not found then
    return null;
  end if;
  perform public._push_enqueue(new.tourist_id, 'bookings', _kind, 'push:' || _kind || ':' || new.id,
    jsonb_build_object('tour', public._push_tour_titles(_t.id), 'organizer', _organizer,
      'date', new.desired_date, 'path', '/account/bookings', 'localized', true));
  return null;
end
$$;

drop trigger if exists bookings_push on public.bookings;
create trigger bookings_push after update of status on public.bookings
  for each row
  when (old.status is distinct from new.status and new.tourist_id is not null
    and new.status in ('accepted', 'rejected', 'cancelled'))
  execute function public._bookings_push();

-- A message in a booking's chat: to the other side. While they have not read
-- the last one, new messages within 15 minutes add nothing — one notification
-- per batch (as _booking_chat_notify does for Telegram). The text of the
-- message is not in the notification: it shows on a locked screen.
create or replace function public._booking_messages_push()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _to uuid := public._booking_chat_other(new.booking_id, new.sender_role);
  _read timestamptz;
  _tour uuid;
  _sender text;
begin
  if _to is null then
    return null;
  end if;
  select r.read_at into _read from public.booking_chat_reads r
  where r.booking_id = new.booking_id and r.user_id = _to;
  if exists (select 1 from public.push_notifications n
             where n.user_id = _to and n.kind = 'chat_message'
               and n.data ->> 'booking_id' = new.booking_id::text
               and n.created_at > now() - interval '15 minutes'
               and n.created_at > coalesce(_read, '-infinity'::timestamptz)) then
    return null;
  end if;
  select b.tour_id into _tour from public.bookings b where b.id = new.booking_id;
  _sender := case when new.sender_role = 'organizer' then (
      select o.display_name from public.tours t join public.organizer_profiles o on o.id = t.organizer_id
      where t.id = _tour)
    else (select coalesce(nullif(btrim(p.first_name), ''), nullif(btrim(p.name), ''), b.contact_name)
          from public.bookings b left join public.profiles p on p.id = b.tourist_id where b.id = new.booking_id) end;
  perform public._push_enqueue(_to, 'chat', 'chat_message', 'push:chat:' || new.id,
    jsonb_build_object('booking_id', new.booking_id, 'tour', public._push_tour_titles(_tour),
      'sender', _sender,
      -- The organizer's cabinet is in Russian only.
      'path', case when new.sender_role = 'tourist' then '/organizer/bookings?chat=' || new.booking_id
        else '/account/bookings?chat=' || new.booking_id end,
      'localized', new.sender_role <> 'tourist'));
  return null;
end
$$;

drop trigger if exists booking_messages_push on public.booking_messages;
create trigger booking_messages_push after insert on public.booking_messages
  for each row execute function public._booking_messages_push();

-- «Освободилось место»: the bell's notification of _departure_seat_free() (it
-- already keeps to once in 6 hours per person and departure).
create or replace function public._social_notifications_push()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _slug text;
begin
  select t.slug into _slug from public.tours t where t.id = new.tour_id;
  if _slug is null then
    return null;
  end if;
  perform public._push_enqueue(new.recipient_id, 'trips', 'seat_free', 'push:seat_free:' || new.id,
    jsonb_build_object('tour', public._push_tour_titles(new.tour_id), 'date', new.data ->> 'starts_on',
      'path', '/tours/' || _slug || coalesce('?departure=' || (new.data ->> 'departure_id'), ''),
      'localized', true));
  return null;
end
$$;

drop trigger if exists social_notifications_push on public.social_notifications;
create trigger social_notifications_push after insert on public.social_notifications
  for each row when (new.kind = 'seat_free')
  execute function public._social_notifications_push();

-- «Завтра поездка»: accepted bookings for tomorrow in Bishkek, as
-- telegram_trip_reminders_enqueue(). Also clears the outbox of rows older than
-- 30 days. Returns how many were queued.
create or replace function public.push_trip_reminders_enqueue()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _tomorrow date := (now() at time zone 'Asia/Bishkek')::date + 1;
  _b record;
  _n integer := 0;
begin
  delete from public.push_notifications
  where created_at < now() - interval '30 days' and status in ('sent', 'failed');

  for _b in
    select b.id, b.tourist_id, b.desired_date, t.id as tour_id, o.display_name
    from public.bookings b
    join public.tours t on t.id = b.tour_id
    join public.organizer_profiles o on o.id = t.organizer_id
    where b.status = 'accepted'
      and b.desired_date = _tomorrow
      and b.tourist_id is not null
      and not coalesce(b.is_demo, false)
      and not coalesce(t.is_demo, false)
      and not coalesce(o.is_demo, false)
      and exists (select 1 from public.push_subscriptions s where s.user_id = b.tourist_id)
  loop
    if public._push_enqueue(_b.tourist_id, 'trips', 'trip_reminder', 'push:trip_reminder:' || _b.id,
        jsonb_build_object('tour', public._push_tour_titles(_b.tour_id), 'organizer', _b.display_name,
          'date', _b.desired_date, 'path', '/account/bookings', 'localized', true)) then
      _n := _n + 1;
    end if;
  end loop;
  return _n;
end
$$;

-- ---------- 6) the kick and the schedule ----------
-- As booking_emails_kick(): 'idle' — nothing to do, 'not_configured' — work
-- waits but there is no function_url or no pg_net, 'sent' — the request is queued.
create or replace function public.push_notify_kick()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.push_settings%rowtype;
begin
  if not exists (
    select 1 from public.push_notifications m
    where (m.status = 'pending'
        and (m.locked_at is null or m.locked_at < now() - make_interval(mins => m.attempts * m.attempts)))
       or (m.status = 'sending' and m.locked_at < now() - interval '15 minutes')
  ) then
    return 'idle';
  end if;
  select * into _s from public.push_settings where id;
  if coalesce(btrim(_s.function_url), '') = ''
     or not exists (select 1 from pg_extension where extname = 'pg_net') then
    return 'not_configured';
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 60000)'
    using _s.function_url, '{}'::jsonb,
      jsonb_build_object('content-type', 'application/json', 'x-cron-secret', _s.cron_secret::text);
  return 'sent';
end
$$;

-- ---------- rights ----------
revoke all on function public._push_allowed(uuid) from public, anon, authenticated;
revoke all on function public._push_endpoint_ok(text) from public, anon, authenticated;
revoke all on function public._push_enqueue(uuid, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public._push_tour_titles(uuid) from public, anon, authenticated;
revoke all on function public._bookings_push() from public, anon, authenticated;
revoke all on function public._booking_messages_push() from public, anon, authenticated;
revoke all on function public._social_notifications_push() from public, anon, authenticated;

revoke all on function public.my_push_status(text) from public, anon;
revoke all on function public.save_push_subscription(text, text, text, text, text) from public, anon;
revoke all on function public.delete_push_subscription(text) from public, anon;
revoke all on function public.set_push_prefs(boolean, boolean, boolean) from public, anon;
revoke all on function public.send_test_push() from public, anon;
revoke all on function public.push_notifications_ping() from public, anon;
grant execute on function public.my_push_status(text) to authenticated;
grant execute on function public.save_push_subscription(text, text, text, text, text) to authenticated;
grant execute on function public.delete_push_subscription(text) to authenticated;
grant execute on function public.set_push_prefs(boolean, boolean, boolean) to authenticated;
grant execute on function public.send_test_push() to authenticated;
grant execute on function public.push_notifications_ping() to authenticated;

revoke all on function public.push_notifications_claim(integer) from public, anon, authenticated;
revoke all on function public.push_notifications_mark(uuid, boolean, text, boolean) from public, anon, authenticated;
revoke all on function public.push_subscription_report(uuid, integer) from public, anon, authenticated;
revoke all on function public.push_mark_run() from public, anon, authenticated;
revoke all on function public.push_trip_reminders_enqueue() from public, anon, authenticated;
revoke all on function public.push_notify_kick() from public, anon, authenticated;
grant execute on function public.push_notifications_claim(integer) to service_role;
grant execute on function public.push_notifications_mark(uuid, boolean, text, boolean) to service_role;
grant execute on function public.push_subscription_report(uuid, integer) to service_role;
grant execute on function public.push_mark_run() to service_role;
grant execute on function public.push_trip_reminders_enqueue() to service_role;
grant execute on function public.push_notify_kick() to service_role;

-- Every minute while the outbox has work; the reminders at 19:00 in Bishkek
-- (13:00 UTC), as telegram-trip-reminders. Where pg_cron and pg_net are
-- installed (not on the e2e and SQL-test databases).
do $$
declare
  _job text;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
    and exists (select 1 from pg_extension where extname = 'pg_net') then
    foreach _job in array array['push-notify-kick', 'push-trip-reminders'] loop
      execute 'select cron.unschedule(jobid) from cron.job where jobname = $1' using _job;
    end loop;
    execute $cron$ select cron.schedule('push-notify-kick', '* * * * *', 'select public.push_notify_kick()') $cron$;
    execute $cron$ select cron.schedule('push-trip-reminders', '0 13 * * *',
      'select public.push_trip_reminders_enqueue(); select public.push_notify_kick()') $cron$;
  else
    raise notice 'pg_cron or pg_net is not installed: push-notify runs only when the site starts it (docs/push.md)';
  end if;
end
$$;

insert into public.cc_migration_marks(name) values ('20261202110000_cc_web_push') on conflict do nothing;
