-- ============ Notifications of the native Android app: Firebase (docs/push.md, «Приложение Android») ============
-- Step 4 of docs/android-native-plan.md. The Android app gets the events the
-- iOS app gets (20261218130000_cc_push_devices.sql), through Firebase Cloud
-- Messaging. The kinds, their switches and the functions the app calls are the
-- same ones.
--
-- 1) push_devices takes platform = 'android'. The token of such a row is the
--    Firebase installation ID (Google sends to it instead of the old
--    registration tokens); its letters' case matters. «environment» says
--    nothing about it and stays 'production'.
-- 2) push_notifications.targets takes 'android'; a row goes there when the
--    account has an Android device, by the same rules as for 'ios'.
-- 3) push_notifications_claim gives the Android devices apart, in «android»:
--    a push-notify that does not know them yet passes them by instead of
--    sending their IDs to Apple.
-- 4) push_device_report knows Google's answers about a dead ID;
--    push_fcm_report keeps what the sender knows about its key
--    (push_settings.fcm_*); admin_push_devices_health() counts the iPhones and,
--    in «android», the Android phones.
--
-- «Завтра поездка» (trip_reminder) does not go to this app either: it reminds
-- by itself.
--
-- Replaces functions of 20261218130000_cc_push_devices.sql
-- (my_app_push_status, register_push_device, unregister_push_device,
-- _push_enqueue, push_notifications_claim, push_device_report,
-- admin_push_devices_health); for the browsers and the iPhones they do what
-- they did. Running the file again changes nothing.

-- ---------- 1) devices ----------
alter table public.push_devices drop constraint if exists push_devices_platform_check;
alter table public.push_devices add constraint push_devices_platform_check
  check (platform in ('ios', 'android'));
-- ios: the APNs token in lowercase hex; android: the installation ID, 22
-- characters of base64url today (an iPhone's token, 64 and more, is not one).
alter table public.push_devices drop constraint if exists push_devices_token_check;
alter table public.push_devices add constraint push_devices_token_check check (
  case platform when 'android' then token ~ '^[A-Za-z0-9_-]{20,60}$' else token ~ '^[0-9a-f]{64,200}$' end);

-- What push-notify last said about its Firebase key (push_fcm_report).
alter table public.push_settings add column if not exists fcm_configured boolean;
alter table public.push_settings add column if not exists fcm_checked_at timestamptz;
alter table public.push_settings add column if not exists fcm_last_ok_at timestamptz;
alter table public.push_settings add column if not exists fcm_last_error text;
alter table public.push_settings add column if not exists fcm_last_error_at timestamptz;

-- The account's own device with this token, if any: the case of an iPhone's
-- token does not matter, of an installation ID it does.
create or replace function public._my_push_device(_uid uuid, _token text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select d.id from public.push_devices d
  where d.user_id = _uid
    and d.token = case d.platform when 'android' then btrim(coalesce(_token, ''))
      else lower(btrim(coalesce(_token, ''))) end
  limit 1
$$;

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
    'this_device', public._my_push_device(_uid, p_token) is not null,
    -- Whether Firebase took what was last sent; until then the Android app
    -- asks for its news by itself.
    'android_ready', coalesce((
      select s.fcm_configured and (s.fcm_last_error_at is null or s.fcm_last_ok_at >= s.fcm_last_error_at)
      from public.push_settings s limit 1), false)
  );
end
$$;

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
  _platform text := coalesce(p_platform, 'ios');
  _token text := btrim(coalesce(p_token, ''));
  _env text := lower(btrim(coalesce(p_environment, 'production')));
  _known boolean;
begin
  if _platform = 'android' then
    _env := 'production';
    _known := _token ~ '^[A-Za-z0-9_-]{20,60}$';
  else
    _token := lower(_token);
    _known := _platform = 'ios' and _token ~ '^[0-9a-f]{64,200}$' and _env in ('sandbox', 'production');
  end if;
  if not _known then
    raise exception 'push_invalid_device: Приложение передало неверный адрес устройства для уведомлений'
      using errcode = '22023', hint = 'push_invalid_device';
  end if;

  -- clock_timestamp(): the order of the devices holds within one transaction too.
  insert into public.push_devices (user_id, token, platform, environment, app_version, lang,
    created_at, last_seen_at)
  values (_uid, _token, _platform, _env, nullif(left(btrim(coalesce(p_app_version, '')), 32), ''),
    public.i18n_lang(p_lang), clock_timestamp(), clock_timestamp())
  on conflict (token) do update set
    user_id = excluded.user_id,
    platform = excluded.platform,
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
  delete from public.push_devices d where d.id = public._my_push_device(_uid, p_token);
  return public.my_app_push_status(null);
end
$$;

-- ---------- 2) the outbox: where a row goes ----------
alter table public.push_notifications drop constraint if exists push_notifications_targets_check;
alter table public.push_notifications add constraint push_notifications_targets_check
  check (cardinality(targets) > 0 and targets <@ array['web', 'ios', 'android']);

-- As before; an app is one of ios and android, each with its own phones:
--   web — the flag web_push lets the account in and it has a browser;
--   ios, android — it has such a phone, and the kind is one the apps get: not
--         «Завтра поездка» (they remind by themselves), experience and battle
--         events only with the app's own switch on.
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
               then _p.app_push_battle else _p.app_push_xp end) then
    _targets := _targets || array(
      select a.platform from unnest(array['ios', 'android']) with ordinality a(platform, n)
      where exists (select 1 from public.push_devices d where d.user_id = _uid and d.platform = a.platform)
      order by a.n);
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

-- ---------- 3) the claim ----------
-- As before, and the Android phones of a row queued for «android» apart:
-- {…, devices: [{id, token, environment, lang}], android: [{id, token, lang}]}.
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
        where d.user_id = c.user_id and d.platform = 'ios' and 'ios' = any (c.targets)), '[]'::jsonb),
      'android', coalesce((
        select jsonb_agg(jsonb_build_object('id', d.id, 'token', d.token, 'lang', d.lang)
          order by d.created_at, d.id)
        from public.push_devices d
        where d.user_id = c.user_id and d.platform = 'android' and 'android' = any (c.targets)), '[]'::jsonb))
    order by c.created_at, c.id), '[]'::jsonb)
  into _batch
  from claimed c;
  return _batch;
end
$$;

-- ---------- 4) the answers ----------
-- As before for Apple. Google's answers (p_reason — its errorCode):
-- UNREGISTERED (404: the app is deleted, or the ID replaced) and
-- SENDER_ID_MISMATCH (403: the phone registered in another Firebase project) —
-- the device is removed; the app registers again on its next start.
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
     or (p_status = 400 and p_reason in ('BadDeviceToken', 'DeviceTokenNotForTopic'))
     or p_reason in ('UNREGISTERED', 'SENDER_ID_MISMATCH') then
    delete from public.push_devices where id = p_id;
    return 'gone';
  end if;
  update public.push_devices set failures = failures + 1 where id = p_id;
  return 'failed';
end
$$;

-- push_apns_report for Firebase: whether the key is set (FCM_SERVICE_ACCOUNT),
-- whether Google took a notification, and what it said about the key.
create or replace function public.push_fcm_report(
  p_configured boolean, p_ok boolean default false, p_error text default null)
returns void
language sql
security definer
set search_path = public
as $$
  update public.push_settings set
    fcm_configured = coalesce(p_configured, false),
    fcm_checked_at = now(),
    fcm_last_ok_at = case when p_ok then now() else fcm_last_ok_at end,
    fcm_last_error = case when p_error is not null then left(p_error, 300) else fcm_last_error end,
    fcm_last_error_at = case when p_error is not null then now() else fcm_last_error_at end
  where id
$$;

-- The phones of one app and the rows queued for it, for admin_push_devices_health().
create or replace function public._push_devices_counts(_platform text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'devices', (select count(*) from public.push_devices d where d.platform = _platform),
    'accounts', (select count(distinct d.user_id) from public.push_devices d where d.platform = _platform),
    'pending', (select count(*) from public.push_notifications n
                where _platform = any (n.targets) and n.status in ('pending', 'sending')),
    'sent_24h', (select count(*) from public.push_notifications n
                 where _platform = any (n.targets) and n.status = 'sent'
                   and n.sent_at > now() - interval '24 hours'),
    'failed_24h', (select count(*) from public.push_notifications n
                   where _platform = any (n.targets) and n.status = 'failed'
                     and n.created_at > now() - interval '24 hours'))
$$;

-- /admin/health: the card of the iPhones as before, and in «android» the card
-- «Уведомления Android» (docs/health.md).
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
      'devices_sandbox', (select count(*) from public.push_devices d where d.environment = 'sandbox'))
    || public._push_devices_counts('ios')
    || jsonb_build_object('android', jsonb_build_object(
      'configured', _s.fcm_configured,
      'checked_at', _s.fcm_checked_at,
      'last_ok_at', _s.fcm_last_ok_at,
      'last_error', _s.fcm_last_error,
      'last_error_at', _s.fcm_last_error_at)
    || public._push_devices_counts('android'));
end
$$;

-- ---------- rights ----------
-- The replaced functions keep theirs.
revoke all on function public._my_push_device(uuid, text) from public, anon, authenticated;
revoke all on function public._push_devices_counts(text) from public, anon, authenticated;
revoke all on function public.push_fcm_report(boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.push_fcm_report(boolean, boolean, text) to service_role;

insert into public.cc_migration_marks(name) values ('20261222100000_cc_push_android') on conflict do nothing;
