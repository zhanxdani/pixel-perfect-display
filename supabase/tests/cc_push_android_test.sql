-- Tests for the notifications of the Android app —
-- supabase/migrations/20261222100000_cc_push_android.sql (docs/push.md,
-- «Приложение Android»). What both apps share is in cc_push_devices_test.sql.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_push_android_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if not coalesce(_ok, false) then
    raise exception 'FAIL %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.act_as(_uid uuid, _role text default 'authenticated') returns void language plpgsql as $$
begin
  perform set_config('role', _role, true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', _role)::text end, true);
end $$;

create function pg_temp.owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- The error's code (the text before «:»), or null when there is none.
create function pg_temp.error_of(_sql text) returns text language plpgsql as $$
begin
  execute _sql;
  return null;
exception when others then
  return split_part(sqlerrm, ':', 1);
end $$;

-- …01 with an Android phone, …02 with both apps, …03 an administrator.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7e000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
-- A Firebase installation ID: 22 characters of base64url.
create function pg_temp.fid(_n integer) returns text language sql immutable as $$
  select 'dQw4w9_gXcQ-Ab' || lpad(_n::text, 8, '0') $$;
create function pg_temp.apns(_n integer) returns text language sql immutable as $$
  select lpad(to_hex(_n), 64, 'b') $$;
create function pg_temp.device(_token text) returns uuid language sql as $$
  select id from public.push_devices where token = _token $$;
create function pg_temp.targets(_dedupe text) returns text language sql as $$
  select array_to_string(targets, '+') from public.push_notifications where dedupe_key = _dedupe $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'android-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 3) n;
update public.profiles set is_admin = true where id = pg_temp.u(3);

-- ====================================================================
-- 1) Rights
-- ====================================================================
select pg_temp.check(
  not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute'),
  '1) ' || f || ': nobody from the API')
from unnest(array['public._my_push_device(uuid, text)', 'public._push_devices_counts(text)',
  'public._push_enqueue(uuid, text, text, text, jsonb)', 'public.push_fcm_report(boolean, boolean, text)',
  'public.push_device_report(uuid, integer, text)', 'public.push_notifications_claim(integer, boolean)']) f;
select pg_temp.check(has_function_privilege('service_role', 'public.push_fcm_report(boolean, boolean, text)', 'execute'),
  '1) push_fcm_report: the service role');
select pg_temp.check(
  has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute'),
  '1) ' || f || ': signed-in only, as before')
from unnest(array['public.my_app_push_status(text)', 'public.unregister_push_device(text)',
  'public.register_push_device(text, text, text, text, text)', 'public.admin_push_devices_health()']) f;

-- ====================================================================
-- 2) Registration
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  pg_temp.error_of(format('select public.register_push_device(%L, p_platform => %L)', t, 'android')) = 'push_invalid_device',
  '2) refused as an installation ID: ' || left(t, 24))
from unnest(array['', 'short', 'has a space in it 1234', pg_temp.fid(1) || '/../x', repeat('a', 65)]) t;
select pg_temp.check(
  pg_temp.error_of(format('select public.register_push_device(%L)', pg_temp.fid(1))) = 'push_invalid_device'
  and pg_temp.error_of(format('select public.register_push_device(%L, p_platform => %L)', pg_temp.fid(1), 'windows'))
    = 'push_invalid_device',
  '2) an installation ID is not an iPhone''s token; there is no third platform');

create temp table reg as
select public.register_push_device('  ' || pg_temp.fid(1) || ' ', 'sandbox', '1.0.0 (1)', 'ky', 'android') as r;
select pg_temp.check((select (r ->> 'devices')::int = 1 and (r ->> 'this_device')::boolean from reg),
  '2) registered: one device, this one');
select pg_temp.owner();
select pg_temp.check(
  (select user_id = pg_temp.u(1) and platform = 'android' and environment = 'production'
     and app_version = '1.0.0 (1)' and lang = 'ky'
   from public.push_devices where token = pg_temp.fid(1)),
  '2) the row: android, the case of the ID kept, no environment of its own');

select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select (public.my_app_push_status(pg_temp.fid(1)) ->> 'this_device')::boolean)
  and not (select (public.my_app_push_status(lower(pg_temp.fid(1))) ->> 'this_device')::boolean)
  and not (select (public.my_app_push_status(null) ->> 'this_device')::boolean),
  '2) the status knows the ID as it is written, and no other');
select public.unregister_push_device(lower(pg_temp.fid(1)));
select pg_temp.check((select (public.my_app_push_status() ->> 'devices')::int = 1),
  '2) another writing of the ID unregisters nothing');

-- Both apps on one account; an iPhone's token in any case, as before.
select pg_temp.act_as(pg_temp.u(2));
select public.register_push_device(upper(pg_temp.apns(2)), 'sandbox');
select public.register_push_device(pg_temp.fid(2), p_platform => 'android');
select pg_temp.check(
  (select (r ->> 'devices')::int = 2 and (r ->> 'this_device')::boolean
   from (select public.my_app_push_status(upper(pg_temp.apns(2))) as r) s),
  '2) an iPhone and an Android phone of one account');

-- The phone signs in to another account: it moves.
select pg_temp.act_as(pg_temp.u(2));
select public.register_push_device(pg_temp.fid(1), p_platform => 'android');
select pg_temp.owner();
select pg_temp.check(
  (select user_id = pg_temp.u(2) from public.push_devices where token = pg_temp.fid(1))
  and not exists (select 1 from public.push_devices where user_id = pg_temp.u(1)),
  '2) the same phone under another account moves to it');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select (public.unregister_push_device(pg_temp.fid(1)) ->> 'devices')::int = 2),
  '2) … and its account unregisters it');
select pg_temp.act_as(pg_temp.u(1));
select public.register_push_device(pg_temp.fid(1), p_lang => 'en', p_platform => 'android');
select pg_temp.owner();

-- ====================================================================
-- 3) What is queued, and for whom
-- ====================================================================
select public._push_enqueue(pg_temp.u(1), 'chat', 'chat_message', 'android:chat:1', '{}');
select public._push_enqueue(pg_temp.u(2), 'chat', 'chat_message', 'android:chat:2', '{}');
select pg_temp.check(pg_temp.targets('android:chat:1') = 'android' and pg_temp.targets('android:chat:2') = 'ios+android',
  '3) to the app the account has: Android, or both');
select pg_temp.check(
  not public._push_enqueue(pg_temp.u(1), 'trips', 'trip_reminder', 'android:reminder', '{}')
  and not public._push_enqueue(pg_temp.u(1), 'xp', 'xp', 'android:xp:1', '{"event": "league_up"}'),
  '3) not the reminder of tomorrow''s trip, and experience only when asked for');
update public.profiles set app_push_xp = true where id = pg_temp.u(1);
select pg_temp.check(public._push_enqueue(pg_temp.u(1), 'xp', 'xp', 'android:xp:2', '{"event": "league_up"}'),
  '3) … then it goes');
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
values (pg_temp.u(1), 'https://fcm.googleapis.com/fcm/send/android-test', 'B' || repeat('A', 86), repeat('Q', 22));
update public.site_flags set audience = 'all', percent = null where key = 'web_push';
select public._push_enqueue(pg_temp.u(1), 'bookings', 'booking_accepted', 'android:both', '{}');
select pg_temp.check(pg_temp.targets('android:both') = 'web+android', '3) the browser and the phone in one row');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.send_test_push(), '3) «Проверить» is queued');
select pg_temp.owner();

-- ====================================================================
-- 4) The claim and Google's answers
-- ====================================================================
select pg_temp.act_as(null, 'service_role');
create temp table claimed as select public.push_notifications_claim(50) as jobs;
select pg_temp.owner();
create function pg_temp.job(_dedupe text) returns jsonb language sql as $$
  select j from claimed, jsonb_array_elements(jobs) j
  where j ->> 'id' = (select id::text from public.push_notifications where dedupe_key = _dedupe) $$;
select pg_temp.check(
  pg_temp.job('android:chat:1') -> 'devices' = '[]'
  and pg_temp.job('android:chat:1') -> 'subscriptions' = '[]'
  and pg_temp.job('android:chat:1') -> 'android' = jsonb_build_array(
    jsonb_build_object('id', pg_temp.device(pg_temp.fid(1)), 'token', pg_temp.fid(1), 'lang', 'en')),
  '4) an Android phone comes in «android», never among Apple''s devices');
select pg_temp.check(
  jsonb_array_length(pg_temp.job('android:chat:2') -> 'devices') = 1
  and pg_temp.job('android:chat:2') -> 'devices' -> 0 ->> 'token' = pg_temp.apns(2)
  and jsonb_array_length(pg_temp.job('android:chat:2') -> 'android') = 1
  and pg_temp.job('android:chat:2') -> 'android' -> 0 ->> 'token' = pg_temp.fid(2),
  '4) both apps: each phone in its own list');

select pg_temp.act_as(null, 'service_role');
select pg_temp.check(
  public.push_device_report(pg_temp.device(pg_temp.fid(1)), 503, 'UNAVAILABLE') = 'failed'
  and public.push_device_report(pg_temp.device(pg_temp.fid(1)), 404, 'NOT_FOUND') = 'failed'
  and public.push_device_report(pg_temp.device(pg_temp.fid(1)), 200) = 'ok',
  '4) Google is down, or an answer that is not about the phone: it stays');
select pg_temp.check(
  public.push_device_report(pg_temp.device(pg_temp.fid(1)), 404, 'UNREGISTERED') = 'gone'
  and public.push_device_report(pg_temp.device(pg_temp.fid(2)), 403, 'SENDER_ID_MISMATCH') = 'gone',
  '4) the app is deleted, or registered in another project: gone');
select pg_temp.owner();
select pg_temp.check(not exists (select 1 from public.push_devices where platform = 'android'), '4) … and removed');

-- ====================================================================
-- 5) Health
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select public.register_push_device(pg_temp.fid(1), p_platform => 'android');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select h -> 'android' -> 'configured' = 'null' and (h -> 'android' ->> 'devices')::int = 1
     and (h -> 'android' ->> 'accounts')::int = 1 and (h -> 'android' ->> 'pending')::int = 5
     and (h ->> 'devices')::int = 1 and (h ->> 'devices_sandbox')::int = 1 and (h ->> 'accounts')::int = 1
     and (h ->> 'pending')::int = 1
   from (select public.admin_push_devices_health() as h) s),
  '5) the iPhones and the Android phones are counted apart');
select pg_temp.act_as(null, 'service_role');
select public.push_fcm_report(false);
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select not (h -> 'android' ->> 'configured')::boolean and h -> 'configured' = 'null'
   from (select public.admin_push_devices_health() as h) s),
  '5) no Firebase key: not configured; nothing is said about Apple''s');
select pg_temp.check(not (public.my_app_push_status() ->> 'android_ready')::boolean,
  '5) no Firebase key: the Android app asks for its news by itself');
select pg_temp.act_as(null, 'service_role');
select public.push_fcm_report(true, false, 'fcm 403 PERMISSION_DENIED ' || repeat('x', 400));
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(not (public.my_app_push_status() ->> 'android_ready')::boolean,
  '5) Firebase refuses the key: still by itself');
select pg_temp.act_as(null, 'service_role');
select public.push_fcm_report(true, true);
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check((public.my_app_push_status() ->> 'android_ready')::boolean,
  '5) Firebase took a message: the app may rely on it');
select pg_temp.check(
  (select (a ->> 'configured')::boolean and a ->> 'last_ok_at' is not null
     and a ->> 'last_error' like 'fcm 403 PERMISSION_DENIED%' and char_length(a ->> 'last_error') = 300
   from (select public.admin_push_devices_health() -> 'android' as a) s),
  '5) configured: the last refusal (cut to 300) is kept beside the last success');

rollback;
