-- Tests for the notifications of the iOS app —
-- supabase/migrations/20261218130000_cc_push_devices.sql (docs/push.md,
-- «Приложение iOS»; docs/ios-native-plan.md, work «С2»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_push_devices_test.sql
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

-- …01 the traveller, …02 the organizer, …03 an administrator, …04 someone else.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7d000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.b(_n integer) returns uuid language sql immutable as $$
  select ('7d100000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
-- A device token as APNs gives it: 32 bytes in hex.
create function pg_temp.token(_n integer) returns text language sql immutable as $$
  select lpad(to_hex(_n), 64, 'a') $$;
create function pg_temp.queued(_to integer, _kind text) returns bigint language sql as $$
  select count(*) from public.push_notifications where user_id = pg_temp.u(_to) and kind = _kind $$;
create function pg_temp.targets(_to integer, _kind text) returns text language sql as $$
  select string_agg(array_to_string(targets, '+'), ',' order by created_at, id)
  from public.push_notifications where user_id = pg_temp.u(_to) and kind = _kind $$;
create function pg_temp.flag(_audience text) returns void language sql as $$
  update public.site_flags set audience = _audience, percent = null where key = 'web_push' $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'device-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 4) n;
update public.profiles set first_name = 'Айжан' where id = pg_temp.u(1);
update public.profiles set is_admin = true where id = pg_temp.u(3);
insert into public.organizer_profiles (id, user_id, display_name, type)
values ('7d200000-0000-4000-8000-000000000002', pg_temp.u(2), 'Ала-Арча Тур', 'company');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status)
select ('7d300000-0000-4000-8000-00000000000' || n)::uuid, '7d200000-0000-4000-8000-000000000002',
  'device-tour-' || n, 'Озеро Ала-Куль', 9000, 'published'
from generate_series(1, 4) n;

-- ====================================================================
-- 0) The migration
-- ====================================================================
select pg_temp.check(
  (select push_bookings and push_chat and push_trips
     and not app_push_xp and not app_push_battle and not app_push_contests and not app_push_new_tours
   from public.profiles where id = pg_temp.u(4)),
  '0) bookings, chat and trips are on by default; xp, battle, contests and new tours are off');
select pg_temp.check((select audience = 'off' from public.site_flags where key = 'web_push'),
  '0) the flag web_push is off: the app does not depend on it');
select pg_temp.check((select apns_configured is null from public.push_settings where id),
  '0) nothing is known about the APNs key before the first run');
select pg_temp.check(exists (select 1 from public.cc_migration_marks where name = '20261218130000_cc_push_devices'),
  '0) the migration''s mark');

-- ====================================================================
-- 1) Rights
-- ====================================================================
select pg_temp.check(
  not has_table_privilege('anon', 'public.push_devices', 'select')
  and not has_table_privilege('authenticated', 'public.push_devices', 'select')
  and not has_table_privilege('authenticated', 'public.push_devices', 'insert')
  and not has_table_privilege('authenticated', 'public.push_devices', 'update')
  and not has_table_privilege('authenticated', 'public.push_devices', 'delete')
  and (select relrowsecurity from pg_class where oid = 'public.push_devices'::regclass),
  '1) push_devices: closed to the API');
select pg_temp.check(
  not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'),
  '1) ' || f || ': signed-in only')
from unnest(array['public.my_app_push_status(text)',
  'public.register_push_device(text, text, text, text, text)', 'public.unregister_push_device(text)',
  'public.set_app_push_prefs(boolean, boolean, boolean, boolean, boolean, boolean, boolean)',
  'public.admin_push_devices_health()']) f;
select pg_temp.check(
  not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute')
  and has_function_privilege('service_role', f, 'execute'),
  '1) ' || f || ': the service role only')
from unnest(array['public.push_device_report(uuid, integer, text)',
  'public.push_apns_report(boolean, boolean, text)', 'public.push_notifications_claim(integer, boolean)']) f;
select pg_temp.check(
  not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute'),
  '1) ' || f || ': nobody from the API')
from unnest(array['public._push_enqueue(uuid, text, text, text, jsonb)', 'public._bookings_push_new()']) f;

-- ====================================================================
-- 2) Registration and ownership
-- ====================================================================
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.error_of(format('select public.register_push_device(%L)', pg_temp.token(1)))
  = 'permission denied for function register_push_device', '2) a guest cannot register a device');

select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of($$select public.register_push_device('abc')$$) = 'push_invalid_device',
  '2) a short token is refused');
select pg_temp.check(
  pg_temp.error_of(format('select public.register_push_device(%L)', repeat('z', 64))) = 'push_invalid_device',
  '2) a token that is not hex is refused');
select pg_temp.check(
  pg_temp.error_of(format('select public.register_push_device(%L, %L)', pg_temp.token(1), 'staging'))
    = 'push_invalid_device', '2) an unknown environment is refused');
select pg_temp.check(
  pg_temp.error_of(format('select public.register_push_device(%L, p_platform => %L)', pg_temp.token(1), 'android'))
    = 'push_invalid_device', '2) this token is not an Android phone''s (cc_push_android_test.sql)');

create temp table reg1 as
select public.register_push_device(upper(pg_temp.token(1)) || '  ', 'sandbox', '1.2.0 (34)', 'en') as r;
select pg_temp.check((select (r ->> 'devices')::int = 1 and (r ->> 'this_device')::boolean from reg1),
  '2) registered: one device, this one');
select pg_temp.owner();
select pg_temp.check(
  (select user_id = pg_temp.u(1) and platform = 'ios' and environment = 'sandbox' and app_version = '1.2.0 (34)'
     and lang = 'en' and last_seen_at is not null and failures = 0
   from public.push_devices where token = pg_temp.token(1)),
  '2) the row: the account, ios, sandbox, the version, the language, last seen; the token in lowercase');

-- The app calls it on every start: the same row, the new facts.
update public.push_devices set failures = 3, last_seen_at = now() - interval '3 days',
  created_at = now() - interval '9 days' where token = pg_temp.token(1);
select pg_temp.act_as(pg_temp.u(1));
select public.register_push_device(pg_temp.token(1), 'production', '1.3.0', 'xx');
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 1 from public.push_devices where user_id = pg_temp.u(1))
  and (select environment = 'production' and app_version = '1.3.0' and lang = 'ru' and failures = 0
         and last_seen_at > now() - interval '1 minute' and created_at < now() - interval '8 days'
       from public.push_devices where token = pg_temp.token(1)),
  '2) registered again: one row, the environment, the version, last seen and the failures renewed');

-- Someone else's token: not seen, not removed.
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(
  (select not (r ->> 'this_device')::boolean and (r ->> 'devices')::int = 0
   from (select public.my_app_push_status(pg_temp.token(1)) as r) s),
  '2) another account does not see the device as its own');
select public.unregister_push_device(pg_temp.token(1));
select pg_temp.owner();
select pg_temp.check(exists (select 1 from public.push_devices where token = pg_temp.token(1) and user_id = pg_temp.u(1)),
  '2) another account cannot unregister it');

-- The phone signs in to another account: the device moves.
select pg_temp.act_as(pg_temp.u(4));
select public.register_push_device(pg_temp.token(1));
select pg_temp.owner();
select pg_temp.check(
  (select user_id = pg_temp.u(4) and created_at > now() - interval '1 minute'
   from public.push_devices where token = pg_temp.token(1))
  and not exists (select 1 from public.push_devices where user_id = pg_temp.u(1)),
  '2) the same token under another account moves to it');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check((select (public.unregister_push_device(pg_temp.token(1)) ->> 'devices')::int = 0),
  '2) its account unregisters it');

-- At most 10 devices per account: the one not seen for the longest goes.
select pg_temp.act_as(pg_temp.u(4));
select public.register_push_device(pg_temp.token(100 + n)) from generate_series(1, 11) n;
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 10 from public.push_devices where user_id = pg_temp.u(4))
  and not exists (select 1 from public.push_devices where token = pg_temp.token(101)),
  '2) the eleventh device pushes out the oldest');
delete from public.push_devices where user_id = pg_temp.u(4);

-- A blocked account cannot register.
update public.profiles set status = 'blocked' where id = pg_temp.u(4);
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(
  pg_temp.error_of(format('select public.register_push_device(%L)', pg_temp.token(4))) is not null,
  '2) a blocked account cannot register a device');
select pg_temp.owner();
update public.profiles set status = 'active' where id = pg_temp.u(4);

-- ====================================================================
-- 3) Preferences
-- ====================================================================
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.error_of('select public.set_app_push_prefs(p_xp => true)')
  = 'permission denied for function set_app_push_prefs', '3) a guest cannot change the preferences');

select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select r -> 'prefs' = '{"bookings": true, "chat": true, "trips": true, "xp": false, "battle": false,
      "contests": false, "new_tours": false}'::jsonb
     and (r ->> 'xp_master')::boolean
     and r -> 'sending' = '["bookings", "chat", "trips", "xp", "battle"]'::jsonb
   from (select public.my_app_push_status() as r) s),
  '3) the defaults, the master switch of experience, and the kinds the server sends');
select pg_temp.check(
  (select r -> 'prefs' = '{"bookings": true, "chat": false, "trips": true, "xp": true, "battle": false,
      "contests": true, "new_tours": false}'::jsonb
   from (select public.set_app_push_prefs(p_chat => false, p_xp => true, p_contests => true) as r) s),
  '3) a kind changes, null leaves the others');
select pg_temp.check(
  (select not (public.my_push_status() ->> 'chat')::boolean),
  '3) bookings, chat and trips are the same switches as the browsers''');
select public.set_push_prefs(p_chat => true);
select pg_temp.check((select (public.my_app_push_status() -> 'prefs' ->> 'chat')::boolean),
  '3) … in both directions');
select pg_temp.owner();
select pg_temp.check(
  (select not app_push_xp and not app_push_contests from public.profiles where id = pg_temp.u(2)),
  '3) another account''s preferences are untouched');
select pg_temp.act_as(pg_temp.u(1));
select public.set_app_push_prefs(p_xp => false, p_contests => false);

-- ====================================================================
-- 4) What is queued, and for whom
-- ====================================================================
-- No device and the flag off: nothing.
select pg_temp.owner();
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at)
values (pg_temp.b(1), '7d300000-0000-4000-8000-000000000001', pg_temp.u(1), 'Айжан', '+996555000001',
  current_date + 10, 'new', now());
select pg_temp.check(pg_temp.queued(2, 'booking_new') = 0, '4) no device, the flag off: a new booking queues nothing');

-- The organizer and the traveller each have a phone.
select pg_temp.act_as(pg_temp.u(2));
select public.register_push_device(pg_temp.token(2), 'production', '1.0.0', 'ru');
select pg_temp.act_as(pg_temp.u(1));
select public.register_push_device(pg_temp.token(1), 'sandbox', '1.0.0', 'en');
select pg_temp.owner();

insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at)
values (pg_temp.b(2), '7d300000-0000-4000-8000-000000000002', pg_temp.u(1), 'Айжан', '+996555000001',
  current_date + 20, 'new', now());
select pg_temp.check(
  (select targets = array['ios'] and data ->> 'booking_id' = pg_temp.b(2)::text and data ->> 'sender' = 'Айжан'
     and data ->> 'path' = '/organizer/bookings' and not (data ->> 'localized')::boolean
     and data -> 'tour' ->> 'ru' = 'Озеро Ала-Куль' and data ->> 'date' = (current_date + 20)::text
   from public.push_notifications where user_id = pg_temp.u(2) and kind = 'booking_new'),
  '4) a new booking: to the organizer''s phone, with the booking, who and when');
select pg_temp.check(pg_temp.queued(1, 'booking_new') = 0, '4) … not to the traveller');

-- A demo booking, and the organizer's own booking of their tour: nothing.
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at, is_demo)
values (pg_temp.b(3), '7d300000-0000-4000-8000-000000000003', pg_temp.u(4), 'Демо', '+996555000004',
  current_date + 5, 'new', now(), true);
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at)
values (pg_temp.b(4), '7d300000-0000-4000-8000-000000000004', pg_temp.u(2), 'Сам', '+996555000002',
  current_date + 5, 'new', now());
select pg_temp.check(pg_temp.queued(2, 'booking_new') = 1, '4) a demo booking and one''s own booking queue nothing');

-- Accepted: to the traveller's phone, with the booking for the route.
update public.bookings set status = 'accepted', status_changed_at = now() where id = pg_temp.b(2);
select pg_temp.check(
  (select targets = array['ios'] and data ->> 'booking_id' = pg_temp.b(2)::text
     and data ->> 'slug' = 'device-tour-2' and data ->> 'path' = '/account/bookings'
   from public.push_notifications where user_id = pg_temp.u(1) and kind = 'booking_accepted'),
  '4) accepted: to the traveller''s phone, with the booking''s id');

-- Chat: the side the message is for.
insert into public.booking_messages (booking_id, sender_id, sender_role, body)
values (pg_temp.b(2), pg_temp.u(2), 'organizer', 'Здравствуйте');
select pg_temp.check(
  (select targets = array['ios'] and data ->> 'to_role' = 'tourist' and data ->> 'booking_id' = pg_temp.b(2)::text
   from public.push_notifications where user_id = pg_temp.u(1) and kind = 'chat_message'),
  '4) a chat message: to the other side''s phone, with its role');

-- The category off: nothing, on any channel.
select pg_temp.act_as(pg_temp.u(1));
select public.set_app_push_prefs(p_bookings => false);
select pg_temp.owner();
update public.bookings set status = 'rejected', status_changed_at = now() where id = pg_temp.b(1);
select pg_temp.check(pg_temp.queued(1, 'booking_rejected') = 0, '4) bookings switched off: nothing is queued');
select pg_temp.act_as(pg_temp.u(1));
select public.set_app_push_prefs(p_bookings => true);
select pg_temp.owner();

-- Experience and the battle: only with the app's own switch.
select pg_temp.check(
  not public._push_enqueue(pg_temp.u(1), 'xp', 'xp', 'test:xp:1', '{"event": "league_up"}')
  and not public._push_enqueue(pg_temp.u(1), 'xp', 'xp', 'test:xp:2', '{"event": "battle_place"}'),
  '4) experience and battle events are off for the app by default');
update public.profiles set app_push_xp = true where id = pg_temp.u(1);
select pg_temp.check(
  public._push_enqueue(pg_temp.u(1), 'xp', 'xp', 'test:xp:3', '{"event": "league_up"}')
  and not public._push_enqueue(pg_temp.u(1), 'xp', 'xp', 'test:xp:4', '{"event": "battle_place"}'),
  '4) «xp» on: experience events go, battle events do not');
update public.profiles set app_push_xp = false, app_push_battle = true where id = pg_temp.u(1);
select pg_temp.check(
  not public._push_enqueue(pg_temp.u(1), 'xp', 'xp', 'test:xp:5', '{"event": "achievement_unlocked"}')
  and public._push_enqueue(pg_temp.u(1), 'xp', 'xp', 'test:xp:6', '{"event": "battle_place"}')
  and public._push_enqueue(pg_temp.u(1), 'xp', 'xp', 'test:xp:7', '{"event": "season_result"}'),
  '4) «battle» on: battle events and the season''s result go, experience events do not');
update public.profiles set app_push_battle = false where id = pg_temp.u(1);

-- «Завтра поездка» is the app's own business.
select pg_temp.check(
  not public._push_enqueue(pg_temp.u(1), 'trips', 'trip_reminder', 'test:reminder:1', '{}'),
  '4) the reminder of tomorrow''s trip is not queued for the app');
select pg_temp.check(
  public._push_enqueue(pg_temp.u(1), 'trips', 'seat_free', 'test:seat:1', '{"slug": "device-tour-1"}'),
  '4) «a seat is free» is');

-- A browser too, with the flag on: one row for both; the flag off again: the phone only.
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
values (pg_temp.u(1), 'https://fcm.googleapis.com/fcm/send/device-test', 'B' || repeat('A', 86), repeat('Q', 22));
select public._push_enqueue(pg_temp.u(1), 'bookings', 'booking_accepted', 'test:both:1', '{}');
select pg_temp.flag('all');
select public._push_enqueue(pg_temp.u(1), 'bookings', 'booking_accepted', 'test:both:2', '{}');
select public._push_enqueue(pg_temp.u(1), 'xp', 'xp', 'test:both:3', '{"event": "league_up"}');
select public._push_enqueue(pg_temp.u(1), 'trips', 'trip_reminder', 'test:both:4', '{}');
select pg_temp.check(
  (select targets = array['ios'] from public.push_notifications where dedupe_key = 'test:both:1')
  and (select targets = array['web', 'ios'] from public.push_notifications where dedupe_key = 'test:both:2')
  and (select targets = array['web'] from public.push_notifications where dedupe_key = 'test:both:3')
  and (select targets = array['web'] from public.push_notifications where dedupe_key = 'test:both:4'),
  '4) the flag off — the phone only; on — both; experience and the reminder — the browser only');
select pg_temp.flag('off');

-- «Проверить» from the app.
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.error_of('select public.send_test_push()') = 'push_no_devices',
  '4) «Проверить» without a browser or a device: push_no_devices');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.send_test_push(), '4) «Проверить» with a device only is queued');
select pg_temp.owner();
select pg_temp.check(pg_temp.targets(2, 'test') = 'ios', '4) … for the phone');

-- ====================================================================
-- 5) The claim and Apple's answers
-- ====================================================================
update public.push_notifications set status = 'failed' where status = 'pending' and dedupe_key not in ('test:both:1', 'test:both:2', 'test:both:3');
select pg_temp.act_as(null, 'service_role');
create temp table claim1 as select public.push_notifications_claim(20) as jobs;
select pg_temp.owner();
select pg_temp.check((select jsonb_array_length(jobs) = 3 from claim1), '5) three rows claimed');
select pg_temp.check(
  (select j -> 'targets' = '["ios"]' and jsonb_array_length(j -> 'subscriptions') = 0
     and j -> 'devices' -> 0 ->> 'token' = pg_temp.token(1)
     and j -> 'devices' -> 0 ->> 'environment' = 'sandbox' and j -> 'devices' -> 0 ->> 'lang' = 'en'
   from claim1, jsonb_array_elements(jobs) j
   where j ->> 'id' = (select id::text from public.push_notifications where dedupe_key = 'test:both:1')),
  '5) a row for the phone: its devices (token, environment, language), no browsers');
select pg_temp.check(
  (select jsonb_array_length(j -> 'subscriptions') = 1 and jsonb_array_length(j -> 'devices') = 1
   from claim1, jsonb_array_elements(jobs) j
   where j ->> 'id' = (select id::text from public.push_notifications where dedupe_key = 'test:both:2')),
  '5) a row for both: the browser and the device');
select pg_temp.check(
  (select jsonb_array_length(j -> 'subscriptions') = 1 and jsonb_array_length(j -> 'devices') = 0
   from claim1, jsonb_array_elements(jobs) j
   where j ->> 'id' = (select id::text from public.push_notifications where dedupe_key = 'test:both:3')),
  '5) a row for the browser: no devices');

select pg_temp.act_as(null, 'service_role');
select pg_temp.check(
  public.push_device_report((select id from public.push_devices where token = pg_temp.token(1)), 503, 'ServiceUnavailable') = 'failed'
  and public.push_device_report((select id from public.push_devices where token = pg_temp.token(1)), 0) = 'failed',
  '5) Apple is down or silent: failed');
select pg_temp.owner();
update public.push_devices set failures = failures + 10 where token = pg_temp.token(1);
select pg_temp.check((select failures = 12 from public.push_devices where token = pg_temp.token(1)),
  '5) … counted, and the device stays however many times');
select pg_temp.act_as(null, 'service_role');
select pg_temp.check(
  public.push_device_report((select id from public.push_devices where token = pg_temp.token(1)), 400, 'PayloadTooLarge') = 'failed',
  '5) a 400 that is not about the token: failed');
select pg_temp.check(
  public.push_device_report((select id from public.push_devices where token = pg_temp.token(1)), 200) = 'ok',
  '5) 200: ok');
select pg_temp.owner();
select pg_temp.check(
  (select failures = 0 and last_ok_at is not null from public.push_devices where token = pg_temp.token(1)),
  '5) … the failures are forgotten');
select pg_temp.act_as(null, 'service_role');
select pg_temp.check(
  public.push_device_report((select id from public.push_devices where token = pg_temp.token(1)), 410, 'Unregistered') = 'gone',
  '5) 410 Unregistered: gone');
select pg_temp.check(
  public.push_device_report((select id from public.push_devices where token = pg_temp.token(2)), 400, 'BadDeviceToken') = 'gone',
  '5) 400 BadDeviceToken: gone');
select pg_temp.owner();
select pg_temp.check(not exists (select 1 from public.push_devices where token in (pg_temp.token(1), pg_temp.token(2))),
  '5) both devices are removed');

-- ====================================================================
-- 6) Health
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of('select public.admin_push_devices_health()') = 'admin_only',
  '6) not for a traveller');
select pg_temp.act_as(pg_temp.u(2));
select public.register_push_device(pg_temp.token(2), 'sandbox');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select h -> 'configured' = 'null' and (h ->> 'devices')::int = 1 and (h ->> 'devices_sandbox')::int = 1
     and (h ->> 'accounts')::int = 1 and (h ->> 'pending')::int = 2 and h -> 'last_error' = 'null'
   from (select public.admin_push_devices_health() as h) s),
  '6) before a run: nothing known about the key; the devices and the rows waiting');

select pg_temp.act_as(null, 'service_role');
select public.push_apns_report(false);
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select not (h ->> 'configured')::boolean and h ->> 'checked_at' is not null and h -> 'last_ok_at' = 'null'
   from (select public.admin_push_devices_health() as h) s),
  '6) the run had no key: not configured');

select pg_temp.act_as(null, 'service_role');
select public.push_apns_report(true, false, 'apns 403 InvalidProviderToken ' || repeat('x', 400));
select public.push_apns_report(true, true);
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select (h ->> 'configured')::boolean and h ->> 'last_ok_at' is not null
     and h ->> 'last_error' like 'apns 403 InvalidProviderToken%' and char_length(h ->> 'last_error') = 300
     and h ->> 'last_error_at' is not null
   from (select public.admin_push_devices_health() as h) s),
  '6) configured: Apple''s last refusal (cut to 300) is kept beside the last success');

-- ====================================================================
-- 7) A deleted account
-- ====================================================================
select pg_temp.act_as(pg_temp.u(4));
select public.register_push_device(pg_temp.token(4));
select pg_temp.owner();
delete from auth.users where id = pg_temp.u(4);
select pg_temp.check(not exists (select 1 from public.push_devices where token = pg_temp.token(4)),
  '7) a deleted account leaves no devices');

rollback;
