-- ============ Notifications of the native iOS app: APNs (docs/push.md, «Приложение iOS») ============
-- Work «С2» of docs/ios-native-plan.md. WKWebView has no Web Push, so the app
-- registers its APNs device token here and push-notify sends the same outbox
-- (push_notifications) to Apple as well as to the browsers.
--
-- 1) profiles.app_push_xp, app_push_battle, app_push_contests,
--    app_push_new_tours: the app's kinds that are off until the person turns
--    them on. Bookings, chat and trips stay the account's push_bookings,
--    push_chat, push_trips (on by default, shared with the browsers).
-- 2) push_devices: one row per device token. register_push_device,
--    unregister_push_device, my_app_push_status, set_app_push_prefs for the app.
-- 3) push_notifications.targets: where a row goes («web», «ios»), decided when
--    it is queued. The app is not behind the flag web_push: without a
--    registered device nothing is queued for it.
-- 4) A new kind, booking_new: a new booking, to the organizer (both channels).
--    The booking, chat and «seat free» rows now carry what the app's route
--    needs (booking_id, to_role, slug, departure_id).
-- 5) push_notifications_claim gives the devices too; push_device_report keeps
--    Apple's answer (410 or a bad token removes the device);
--    push_apns_report keeps whether the sender has its key
--    (push_settings.apns_*), admin_push_devices_health() shows it on /admin/health.
--
-- «Завтра поездка» (trip_reminder) does not go to the app: it schedules its
-- own reminders on the phone.
--
-- Replaces functions of 20261202110000_cc_web_push.sql (_push_enqueue,
-- send_test_push, push_notifications_claim, _bookings_push,
-- _booking_messages_push, _social_notifications_push); for the browsers they do
-- what they did. Running the file again changes nothing.

-- ---------- 1) the app's own kinds ----------
alter table public.profiles add column if not exists app_push_xp boolean not null default false;
alter table public.profiles add column if not exists app_push_battle boolean not null default false;
alter table public.profiles add column if not exists app_push_contests boolean not null default false;
alter table public.profiles add column if not exists app_push_new_tours boolean not null default false;

-- ---------- 2) devices ----------
create table if not exists public.push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- The APNs device token: lowercase hex (32 bytes today; Apple may lengthen it).
  token text not null constraint push_devices_token_key unique
    constraint push_devices_token_check check (token ~ '^[0-9a-f]{64,200}$'),
  platform text not null default 'ios' constraint push_devices_platform_check check (platform in ('ios')),
  -- Which of Apple's servers knows the token: a build from Xcode — sandbox,
  -- TestFlight and the App Store — production.
  environment text not null default 'production'
    constraint push_devices_environment_check check (environment in ('sandbox', 'production')),
  app_version text constraint push_devices_app_version_check check (char_length(app_version) <= 32),
  lang text not null default 'ru' constraint push_devices_lang_check check (lang in ('ru', 'en', 'ky')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_ok_at timestamptz,
  failures integer not null default 0
);
create index if not exists push_devices_user_idx on public.push_devices (user_id, last_seen_at);
alter table public.push_devices enable row level security;
revoke all on public.push_devices from public, anon, authenticated;
grant all on public.push_devices to service_role;

-- What push-notify last said about its APNs key (push_apns_report).
alter table public.push_settings add column if not exists apns_configured boolean;
alter table public.push_settings add column if not exists apns_checked_at timestamptz;
alter table public.push_settings add column if not exists apns_last_ok_at timestamptz;
alter table public.push_settings add column if not exists apns_last_error text;
alter table public.push_settings add column if not exists apns_last_error_at timestamptz;

-- {prefs, xp_master, sending, devices, this_device}: what the app's settings
-- screen shows. «sending» — the kinds the server has events for today.
-- xp and battle also need the account's «Батл и опыт» (profiles.notify_xp,
-- set_xp_notify): it is checked before an event reaches any channel.
create or replace function public.my_app_push_status(p_token text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _p public.profiles%rowtype;
  _token text := lower(btrim(coalesce(p_token, '')));
begin
  if _uid is null then
    raise exception 'auth_required: Нужно войти в аккаунт' using errcode = '42501', hint = 'not_authenticated';
  end if;
  select * into _p from public.profiles p where p.id = _uid;
  return jsonb_build_object(
    'prefs', jsonb_build_object(
      'bookings', coalesce(_p.push_bookings, true),
      'chat', coalesce(_p.push_chat, true),
      'trips', coalesce(_p.push_trips, true),
      'xp', coalesce(_p.app_push_xp, false),
      'battle', coalesce(_p.app_push_battle, false),
      'contests', coalesce(_p.app_push_contests, false),
      'new_tours', coalesce(_p.app_push_new_tours, false)),
    'xp_master', coalesce(_p.notify_xp, true),
    'sending', jsonb_build_array('bookings', 'chat', 'trips', 'xp', 'battle'),
    'devices', (select count(*) from public.push_devices d where d.user_id = _uid),
    'this_device', _token <> '' and exists (
      select 1 from public.push_devices d where d.user_id = _uid and d.token = _token)
  );
end
$$;

-- The app calls it on every start and when the token changes. The same device
-- signed in to another account moves to it: a device notifies the one who uses
-- it now. At most 10 devices per account: the one not seen for the longest goes.
create or replace function public.register_push_device(
  p_token text, p_environment text default 'production', p_app_version text default null,
  p_lang text default 'ru', p_platform text default 'ios')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _token text := lower(btrim(coalesce(p_token, '')));
  _env text := lower(btrim(coalesce(p_environment, 'production')));
begin
  if _token !~ '^[0-9a-f]{64,200}$' or _env not in ('sandbox', 'production')
     or coalesce(p_platform, 'ios') <> 'ios' then
    raise exception 'push_invalid_device: Приложение передало неверный адрес устройства для уведомлений'
      using errcode = '22023', hint = 'push_invalid_device';
  end if;

  -- clock_timestamp(): the order of the devices holds within one transaction too.
  insert into public.push_devices (user_id, token, platform, environment, app_version, lang,
    created_at, last_seen_at)
  values (_uid, _token, 'ios', _env, nullif(left(btrim(coalesce(p_app_version, '')), 32), ''),
    public.i18n_lang(p_lang), clock_timestamp(), clock_timestamp())
  on conflict (token) do update set
    user_id = excluded.user_id,
    environment = excluded.environment,
    app_version = excluded.app_version,
    lang = excluded.lang,
    failures = 0,
    last_seen_at = excluded.last_seen_at,
    created_at = case when push_devices.user_id = excluded.user_id
      then push_devices.created_at else excluded.created_at end;

  delete from public.push_devices d
  where d.user_id = _uid and d.id in (
    select x.id from public.push_devices x where x.user_id = _uid
    order by x.last_seen_at desc, x.id desc offset 10);

  return public.my_app_push_status(_token);
end
$$;

-- Signing out, or notifications switched off in the app: this device stops
-- notifying this account. Someone else's token is left alone.
create or replace function public.unregister_push_device(p_token text)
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
  delete from public.push_devices d
  where d.user_id = _uid and d.token = lower(btrim(coalesce(p_token, '')));
  return public.my_app_push_status(null);
end
$$;

-- The app's kinds; null leaves one as it is. Bookings, chat and trips are the
-- same switches as set_push_prefs (one account — one answer for every device).
create or replace function public.set_app_push_prefs(
  p_bookings boolean default null, p_chat boolean default null, p_trips boolean default null,
  p_xp boolean default null, p_battle boolean default null, p_contests boolean default null,
  p_new_tours boolean default null)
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
    push_trips = coalesce(p_trips, p.push_trips),
    app_push_xp = coalesce(p_xp, p.app_push_xp),
    app_push_battle = coalesce(p_battle, p.app_push_battle),
    app_push_contests = coalesce(p_contests, p.app_push_contests),
    app_push_new_tours = coalesce(p_new_tours, p.app_push_new_tours)
  where p.id = _uid;
  return public.my_app_push_status(null);
end
$$;

-- ---------- 3) the outbox: where a row goes ----------
alter table public.push_notifications
  add column if not exists targets text[] not null default array['web'];
alter table public.push_notifications drop constraint if exists push_notifications_targets_check;
alter table public.push_notifications add constraint push_notifications_targets_check
  check (cardinality(targets) > 0 and targets <@ array['web', 'ios']);

alter table public.push_notifications drop constraint if exists push_notifications_kind_check;
alter table public.push_notifications add constraint push_notifications_kind_check
  check (kind in ('booking_new', 'booking_accepted', 'booking_rejected', 'booking_cancelled',
    'chat_message', 'trip_reminder', 'seat_free', 'test', 'xp'));

-- One notification for an account, when the account is active and the category
-- is on, to the channels that have somewhere to send it:
--   web — the flag web_push lets the account in and it has a browser;
--   ios — it has a device, and the kind is one the app gets: not «Завтра
--         поездка» (the app reminds by itself), experience and battle events
--         only with the app's own switch on.
create or replace function public._push_enqueue(
  _uid uuid, _category text, _kind text, _dedupe text, _data jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _p public.profiles%rowtype;
  _event text := coalesce(_data ->> 'event', '');
  _targets text[] := '{}';
  _n integer;
begin
  if _uid is null or not public.is_active_user(_uid) then
    return false;
  end if;
  select * into _p from public.profiles p where p.id = _uid;
  if not found
     or (_category = 'bookings' and not _p.push_bookings)
     or (_category = 'chat' and not _p.push_chat)
     or (_category = 'trips' and not _p.push_trips) then
    return false;
  end if;

  if public._push_allowed(_uid)
     and exists (select 1 from public.push_subscriptions s where s.user_id = _uid) then
    _targets := _targets || 'web'::text;
  end if;
  if _kind <> 'trip_reminder'
     and (_category is distinct from 'xp'
          -- The same split as the event's page (_xp_event_data): the battle or the experience.
          or case when _event like 'battle\_%' or _event = 'season_result'
               then _p.app_push_battle else _p.app_push_xp end)
     and exists (select 1 from public.push_devices d where d.user_id = _uid) then
    _targets := _targets || 'ios'::text;
  end if;
  if cardinality(_targets) = 0 then
    return false;
  end if;

  insert into public.push_notifications (user_id, kind, dedupe_key, data, targets)
  values (_uid, _kind, _dedupe, coalesce(_data, '{}'::jsonb), _targets)
  on conflict (dedupe_key) do nothing;
  get diagnostics _n = row_count;
  return _n > 0;
end
$$;

-- «Проверить»: a notification to every browser and device of the account.
create or replace function public.send_test_push()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  if not exists (select 1 from public.push_subscriptions s where s.user_id = _uid)
     and not exists (select 1 from public.push_devices d where d.user_id = _uid) then
    raise exception 'push_no_devices: Уведомления не включены ни на одном устройстве'
      using errcode = 'P0002', hint = 'push_no_devices';
  end if;
  return public._push_enqueue(_uid, null, 'test',
    'test:' || _uid || ':' || date_trunc('minute', now())::text,
    jsonb_build_object('path', '/account/settings', 'localized', true));
end
$$;

-- The next notifications with where to send them: [{id, kind, data, targets,
-- subscriptions: [{id, endpoint, p256dh, auth, lang}],
-- devices: [{id, token, environment, lang}]}] — the browsers only for a row
-- queued for «web», the devices only for one queued for «ios». The rest as
-- before: a row stuck in «sending» for 15 minutes goes back, a failed attempt
-- waits attempts² minutes.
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
      'targets', to_jsonb(c.targets),
      'subscriptions', coalesce((
        select jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh,
            'auth', s.auth, 'lang', s.lang) order by s.created_at, s.id)
        from public.push_subscriptions s
        where s.user_id = c.user_id and 'web' = any (c.targets)), '[]'::jsonb),
      'devices', coalesce((
        select jsonb_agg(jsonb_build_object('id', d.id, 'token', d.token,
            'environment', d.environment, 'lang', d.lang) order by d.created_at, d.id)
        from public.push_devices d
        where d.user_id = c.user_id and 'ios' = any (c.targets)), '[]'::jsonb))
    order by c.created_at, c.id), '[]'::jsonb)
  into _batch
  from claimed c;
  return _batch;
end
$$;

-- Apple's answer for one device (p_status 0: no answer at all; p_reason — the
-- «reason» of its JSON). 200 — delivered. 410 (Unregistered: the app is
-- deleted or the token replaced) and a token Apple does not know for this app
-- (BadDeviceToken, DeviceTokenNotForTopic) — the device is removed; the app
-- registers again on its next start. Anything else is counted and the device
-- stays: a failure of Apple or of our key is not the phone's fault.
-- 'ok' | 'gone' | 'failed'.
create or replace function public.push_device_report(
  p_id uuid, p_status integer, p_reason text default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_status between 200 and 299 then
    update public.push_devices set last_ok_at = now(), failures = 0 where id = p_id;
    return 'ok';
  end if;
  if p_status = 410
     or (p_status = 400 and p_reason in ('BadDeviceToken', 'DeviceTokenNotForTopic')) then
    delete from public.push_devices where id = p_id;
    return 'gone';
  end if;
  update public.push_devices set failures = failures + 1 where id = p_id;
  return 'failed';
end
$$;

-- What push-notify knows about APNs after a run: whether the key is set
-- (APNS_KEY_P8, APNS_KEY_ID, APNS_TEAM_ID), whether Apple took a notification,
-- and what Apple said about the key or the app (403 InvalidProviderToken, …).
create or replace function public.push_apns_report(
  p_configured boolean, p_ok boolean default false, p_error text default null)
returns void
language sql
security definer
set search_path = public
as $$
  update public.push_settings set
    apns_configured = coalesce(p_configured, false),
    apns_checked_at = now(),
    apns_last_ok_at = case when p_ok then now() else apns_last_ok_at end,
    apns_last_error = case when p_error is not null then left(p_error, 300) else apns_last_error end,
    apns_last_error_at = case when p_error is not null then now() else apns_last_error_at end
  where id
$$;

-- /admin/health, the card «Уведомления iPhone» (docs/health.md): the devices,
-- the key's state as the last run saw it, and the rows queued for the app.
create or replace function public.admin_push_devices_health()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _s public.push_settings%rowtype;
begin
  perform public.assert_admin();
  select * into _s from public.push_settings where id;
  return jsonb_build_object(
    'configured', _s.apns_configured,
    'checked_at', _s.apns_checked_at,
    'last_ok_at', _s.apns_last_ok_at,
    'last_error', _s.apns_last_error,
    'last_error_at', _s.apns_last_error_at,
    'devices', (select count(*) from public.push_devices),
    'devices_sandbox', (select count(*) from public.push_devices d where d.environment = 'sandbox'),
    'accounts', (select count(distinct d.user_id) from public.push_devices d),
    'pending', (select count(*) from public.push_notifications n
                where 'ios' = any (n.targets) and n.status in ('pending', 'sending')),
    'sent_24h', (select count(*) from public.push_notifications n
                 where 'ios' = any (n.targets) and n.status = 'sent'
                   and n.sent_at > now() - interval '24 hours'),
    'failed_24h', (select count(*) from public.push_notifications n
                   where 'ios' = any (n.targets) and n.status = 'failed'
                     and n.created_at > now() - interval '24 hours'));
end
$$;

-- ---------- 4) what queues ----------
-- As before (20261202110000_cc_web_push.sql), with the booking's id for the
-- app's route.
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
      'date', new.desired_date, 'booking_id', new.id, 'slug', _t.slug,
      'path', '/account/bookings', 'localized', true));
  return null;
end
$$;

-- A new booking: to the organizer of the tour. Demo bookings, tours and
-- organizers send nothing; a booking of one's own tour neither.
create or replace function public._bookings_push_new()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _t public.tours%rowtype;
  _to uuid;
  _who text;
begin
  if new.is_demo then
    return null;
  end if;
  select * into _t from public.tours t where t.id = new.tour_id;
  if not found or _t.is_demo then
    return null;
  end if;
  select o.user_id into _to from public.organizer_profiles o
  where o.id = _t.organizer_id and not o.is_demo;
  if _to is null or _to = new.tourist_id then
    return null;
  end if;
  _who := coalesce(
    (select coalesce(nullif(btrim(p.first_name), ''), nullif(btrim(p.name), ''))
     from public.profiles p where p.id = new.tourist_id),
    nullif(btrim(new.contact_name), ''));
  perform public._push_enqueue(_to, 'bookings', 'booking_new', 'push:booking_new:' || new.id,
    jsonb_build_object('tour', public._push_tour_titles(_t.id), 'sender', _who,
      'date', new.desired_date, 'booking_id', new.id, 'slug', _t.slug,
      -- The organizer's cabinet is in Russian only.
      'path', '/organizer/bookings', 'localized', false));
  return null;
end
$$;

drop trigger if exists bookings_push_new on public.bookings;
create trigger bookings_push_new after insert on public.bookings
  for each row when (new.status = 'new')
  execute function public._bookings_push_new();

-- As before, with the side the message is for (to_role) for the app's route.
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
      'to_role', case when new.sender_role = 'tourist' then 'organizer' else 'tourist' end,
      -- The organizer's cabinet is in Russian only.
      'path', case when new.sender_role = 'tourist' then '/organizer/bookings?chat=' || new.booking_id
        else '/account/bookings?chat=' || new.booking_id end,
      'localized', new.sender_role <> 'tourist'));
  return null;
end
$$;

-- As before, with the tour's slug and the departure for the app's route.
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
    jsonb_strip_nulls(jsonb_build_object('tour', public._push_tour_titles(new.tour_id),
      'date', new.data ->> 'starts_on', 'slug', _slug, 'departure_id', new.data ->> 'departure_id',
      'path', '/tours/' || _slug || coalesce('?departure=' || (new.data ->> 'departure_id'), ''),
      'localized', true)));
  return null;
end
$$;

-- ---------- rights ----------
revoke all on function public._bookings_push_new() from public, anon, authenticated;

revoke all on function public.my_app_push_status(text) from public, anon;
revoke all on function public.register_push_device(text, text, text, text, text) from public, anon;
revoke all on function public.unregister_push_device(text) from public, anon;
revoke all on function public.set_app_push_prefs(boolean, boolean, boolean, boolean, boolean, boolean, boolean)
  from public, anon;
revoke all on function public.admin_push_devices_health() from public, anon;
grant execute on function public.my_app_push_status(text) to authenticated;
grant execute on function public.register_push_device(text, text, text, text, text) to authenticated;
grant execute on function public.unregister_push_device(text) to authenticated;
grant execute on function public.set_app_push_prefs(boolean, boolean, boolean, boolean, boolean, boolean, boolean)
  to authenticated;
grant execute on function public.admin_push_devices_health() to authenticated;

revoke all on function public.push_device_report(uuid, integer, text) from public, anon, authenticated;
revoke all on function public.push_apns_report(boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.push_device_report(uuid, integer, text) to service_role;
grant execute on function public.push_apns_report(boolean, boolean, text) to service_role;

insert into public.cc_migration_marks(name) values ('20261207223200_cc_push_devices') on conflict do nothing;
