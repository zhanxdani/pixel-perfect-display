-- Tests for push notifications in the browser —
-- supabase/migrations/20261202110000_cc_web_push.sql (docs/push.md;
-- docs/improvement-plan.md, G2).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_web_push_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one):
-- no pg_cron and no pg_net there, so the kick with work answers
-- 'not_configured'. One transaction, rolled back at the end. Each check
-- prints «PASS …».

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

-- …01 the traveller, …02 the organizer, …03 a moderator, …04 someone else.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7e000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.b(_n integer) returns uuid language sql immutable as $$
  select ('7e100000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
-- A subscription as a browser gives it: an FCM address, a 65-byte key, a 16-byte secret.
create function pg_temp.endpoint(_n integer) returns text language sql immutable as $$
  select 'https://fcm.googleapis.com/fcm/send/e2e-' || _n $$;
create function pg_temp.p256dh() returns text language sql immutable as $$
  select 'B' || repeat('A', 86) $$;
create function pg_temp.auth() returns text language sql immutable as $$
  select repeat('Q', 22) $$;
create function pg_temp.subscribe(_n integer, _lang text default 'ru') returns jsonb language sql as $$
  select public.save_push_subscription(pg_temp.endpoint(_n), pg_temp.p256dh(), pg_temp.auth(), _lang, 'Test/1.0') $$;
create function pg_temp.queued(_to integer, _kind text) returns bigint language sql as $$
  select count(*) from public.push_notifications where user_id = pg_temp.u(_to) and kind = _kind $$;
create function pg_temp.flag(_audience text) returns void language sql as $$
  update public.site_flags set audience = _audience,
    percent = case when _audience = 'percent' then 10 end where key = 'web_push' $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'push-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 4) n;
update public.profiles set first_name = 'Айжан', preferred_language = 'en' where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id = pg_temp.u(3);
insert into public.organizer_profiles (id, user_id, display_name, type)
values ('7e200000-0000-4000-8000-000000000002', pg_temp.u(2), 'Ала-Арча Тур', 'company');
-- One open booking per traveller and tour: a tour per booking.
insert into public.tours (id, organizer_id, slug, title, price_kgs, status)
select ('7e300000-0000-4000-8000-00000000000' || n)::uuid, '7e200000-0000-4000-8000-000000000002',
  case when n = 1 then 'push-tour' else 'push-tour-' || n end, 'Озеро Ала-Куль', 9000, 'published'
from generate_series(1, 5) n;
insert into public.tour_translations (tour_id, lang, title)
select ('7e300000-0000-4000-8000-00000000000' || n)::uuid, 'en', 'Ala-Kul Lake' from generate_series(1, 5) n
on conflict do nothing;
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at)
values
  (pg_temp.b(1), '7e300000-0000-4000-8000-000000000001', pg_temp.u(1), 'Айжан', '+996555000001', current_date + 10, 'new', now()),
  (pg_temp.b(2), '7e300000-0000-4000-8000-000000000002', pg_temp.u(1), 'Айжан', '+996555000001', current_date + 20, 'new', now()),
  (pg_temp.b(3), '7e300000-0000-4000-8000-000000000003', pg_temp.u(1), 'Айжан', '+996555000001',
    (now() at time zone 'Asia/Bishkek')::date + 1, 'new', now()),
  (pg_temp.b(4), '7e300000-0000-4000-8000-000000000004', pg_temp.u(1), 'Айжан', '+996555000001', current_date + 30, 'new', now());

-- ====================================================================
-- 0) The migration
-- ====================================================================
select pg_temp.check(
  (select push_bookings and push_chat and push_trips from public.profiles where id = pg_temp.u(4)),
  '0) the three categories are on by default');
select pg_temp.check(
  (select function_url = 'https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/push-notify'
     and cron_secret is not null and 'googleapis.com' = any (allowed_hosts)
   from public.push_settings where id),
  '0) push_settings: the function''s address, a cron secret, the push services');
select pg_temp.check((select audience = 'off' from public.site_flags where key = 'web_push'),
  '0) the flag web_push is off');
select pg_temp.check(exists (select 1 from public.cc_migration_marks where name = '20261202110000_cc_web_push'),
  '0) the migration''s mark');

-- ====================================================================
-- 1) Rights
-- ====================================================================
select pg_temp.check(
  not has_table_privilege('anon', 'public.' || t, 'select')
  and not has_table_privilege('authenticated', 'public.' || t, 'select')
  and not has_table_privilege('authenticated', 'public.' || t, 'insert')
  and not has_table_privilege('authenticated', 'public.' || t, 'update')
  and not has_table_privilege('authenticated', 'public.' || t, 'delete'),
  '1) ' || t || ': closed to the API')
from unnest(array['push_subscriptions', 'push_notifications', 'push_settings']) t;
select pg_temp.check(
  not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'),
  '1) ' || f || ': signed-in only')
from unnest(array['public.my_push_status(text)', 'public.save_push_subscription(text, text, text, text, text)',
  'public.delete_push_subscription(text)', 'public.set_push_prefs(boolean, boolean, boolean)',
  'public.send_test_push()', 'public.push_notifications_ping()']) f;
select pg_temp.check(
  not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute')
  and has_function_privilege('service_role', f, 'execute'),
  '1) ' || f || ': the service role only')
from unnest(array['public.push_notifications_claim(integer, boolean)',
  'public.push_notifications_mark(uuid, boolean, text, boolean)', 'public.push_subscription_report(uuid, integer)',
  'public.push_mark_run()', 'public.push_trip_reminders_enqueue()', 'public.push_notify_kick()']) f;
select pg_temp.check(
  not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute'),
  '1) ' || f || ': nobody from the API')
from unnest(array['public._push_allowed(uuid)', 'public._push_endpoint_ok(text)',
  'public._push_enqueue(uuid, text, text, text, jsonb)', 'public._push_tour_titles(uuid)']) f;

-- ====================================================================
-- 2) The flag
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(not (public.my_push_status() ->> 'available')::boolean, '2) off: not available');
select pg_temp.check(pg_temp.error_of('select pg_temp.subscribe(1)') = 'push_unavailable',
  '2) off: a subscription is refused');
select pg_temp.check(not public.push_notifications_ping(), '2) off: the site does not start the worker');
select pg_temp.owner();
select pg_temp.flag('staff');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of('select pg_temp.subscribe(1)') = 'push_unavailable',
  '2) staff: a traveller is refused');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check((pg_temp.subscribe(30) ->> 'this_device')::boolean, '2) staff: a moderator subscribes');
select pg_temp.owner();
select pg_temp.flag('percent');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((public.my_push_status() ->> 'available')::boolean,
  '2) percent: available (the share is the page''s business)');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.error_of('select public.my_push_status()') is not null, '2) a guest cannot ask');
select pg_temp.owner();
select pg_temp.flag('all');

-- ====================================================================
-- 3) Subscriptions
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select (s ->> 'this_device')::boolean and (s ->> 'devices')::int = 1 and (s ->> 'bookings')::boolean
   from pg_temp.subscribe(1, 'en') s),
  '3) saved: this device, one device');
select pg_temp.check((public.my_push_status(pg_temp.endpoint(1)) ->> 'this_device')::boolean,
  '3) my_push_status knows this browser');
select pg_temp.check(not (public.my_push_status(pg_temp.endpoint(99)) ->> 'this_device')::boolean,
  '3) …and not another');
select pg_temp.subscribe(1, 'en');
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 1 and bool_and(lang = 'en' and user_agent = 'Test/1.0' and failures = 0)
   from public.push_subscriptions where endpoint = pg_temp.endpoint(1)),
  '3) saving again keeps one row');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  pg_temp.error_of(format('select public.save_push_subscription(%L, %L, %L)',
    'https://evil.example.com/push/1', pg_temp.p256dh(), pg_temp.auth())) = 'push_invalid_subscription',
  '3) an address outside the push services is refused');
select pg_temp.check(
  pg_temp.error_of(format('select public.save_push_subscription(%L, %L, %L)',
    'http://fcm.googleapis.com/fcm/send/x', pg_temp.p256dh(), pg_temp.auth())) = 'push_invalid_subscription',
  '3) …and plain http');
select pg_temp.check(
  pg_temp.error_of(format('select public.save_push_subscription(%L, %L, %L)',
    'https://fcm.googleapis.com.evil.kg/x', pg_temp.p256dh(), pg_temp.auth())) = 'push_invalid_subscription',
  '3) …and a look-alike host');
select pg_temp.check(
  pg_temp.error_of(format('select public.save_push_subscription(%L, %L, %L)',
    pg_temp.endpoint(2), 'short', pg_temp.auth())) = 'push_invalid_subscription',
  '3) a broken key is refused');
select pg_temp.check(
  pg_temp.error_of(format('select public.save_push_subscription(%L, %L, %L)',
    'https://web.push.apple.com/QGx', pg_temp.p256dh(), pg_temp.auth())) is null
  and pg_temp.error_of(format('select public.save_push_subscription(%L, %L, %L)',
    'https://wns2-par02p.notify.windows.com/w/?token=x', pg_temp.p256dh(), pg_temp.auth())) is null
  and pg_temp.error_of(format('select public.save_push_subscription(%L, %L, %L)',
    'https://updates.push.services.mozilla.com/wpush/v2/x', pg_temp.p256dh(), pg_temp.auth())) is null,
  '3) Apple, Windows and Mozilla are accepted');
select public.delete_push_subscription('https://web.push.apple.com/QGx');
select public.delete_push_subscription('https://wns2-par02p.notify.windows.com/w/?token=x');
select public.delete_push_subscription('https://updates.push.services.mozilla.com/wpush/v2/x');

-- The same browser signed in to another account moves to it.
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.subscribe(40);
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.subscribe(40);
select pg_temp.owner();
select pg_temp.check((select user_id = pg_temp.u(1) from public.push_subscriptions where endpoint = pg_temp.endpoint(40)),
  '3) a browser moves to the account signed in now');
-- Deleting someone else's: nothing happens.
select pg_temp.act_as(pg_temp.u(4));
select public.delete_push_subscription(pg_temp.endpoint(40));
select pg_temp.owner();
select pg_temp.check(exists (select 1 from public.push_subscriptions where endpoint = pg_temp.endpoint(40)),
  '3) another account cannot delete it');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((public.delete_push_subscription(pg_temp.endpoint(40)) ->> 'devices')::int = 1,
  '3) the owner deletes it');
-- At most 10 browsers: the oldest goes.
select pg_temp.owner();
update public.push_subscriptions set created_at = now() - interval '1 day' where endpoint = pg_temp.endpoint(1);
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.subscribe(400 + n) from generate_series(1, 11) n;
select pg_temp.owner();
select pg_temp.check((select count(*) = 10 from public.push_subscriptions where user_id = pg_temp.u(4)),
  '3) ten browsers at most');
select pg_temp.check(not exists (select 1 from public.push_subscriptions where endpoint = pg_temp.endpoint(401)),
  '3) …the oldest went');
delete from public.push_subscriptions where user_id = pg_temp.u(4);

-- ====================================================================
-- 4) What queues
-- ====================================================================
-- Accepted by the organizer.
select pg_temp.act_as(pg_temp.u(2));
select public.change_booking_status(pg_temp.b(1), 'accepted');
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 1 and bool_and(status = 'pending' and data -> 'tour' ->> 'en' = 'Ala-Kul Lake'
      and data -> 'tour' ->> 'ru' = 'Озеро Ала-Куль' and data ->> 'organizer' = 'Ала-Арча Тур'
      and data ->> 'path' = '/account/bookings' and (data ->> 'localized')::boolean)
   from public.push_notifications where user_id = pg_temp.u(1) and kind = 'booking_accepted'),
  '4) accepted: the tour in each language, the organizer, the page');
-- Declined.
select pg_temp.act_as(pg_temp.u(2));
select public.change_booking_status(pg_temp.b(2), 'rejected', 'Нет мест');
select pg_temp.owner();
select pg_temp.check(pg_temp.queued(1, 'booking_rejected') = 1, '4) declined');
-- Cancelled by the traveller: nothing for the traveller.
select pg_temp.act_as(pg_temp.u(1));
select public.change_booking_status(pg_temp.b(4), 'cancelled', 'Передумала');
select pg_temp.owner();
select pg_temp.check(pg_temp.queued(1, 'booking_cancelled') = 0, '4) one''s own cancellation is not told');
-- Cancelled by the organizer.
select pg_temp.act_as(pg_temp.u(2));
select public.change_booking_status(pg_temp.b(1), 'cancelled', 'Плохая погода');
select pg_temp.owner();
select pg_temp.check(pg_temp.queued(1, 'booking_cancelled') = 1, '4) cancelled by the organizer');

-- The chat: one per unread batch, the other side only, no message text.
select pg_temp.act_as(pg_temp.u(2));
select public.send_booking_message(pg_temp.b(3), 'Здравствуйте! Встречаемся в 8:00');
select public.send_booking_message(pg_temp.b(3), 'У входа в парк');
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 1 and bool_and(data ->> 'sender' = 'Ала-Арча Тур'
      and data ->> 'path' = '/account/bookings?chat=' || pg_temp.b(3)
      and (data ->> 'localized')::boolean and data::text not like '%8:00%')
   from public.push_notifications where user_id = pg_temp.u(1) and kind = 'chat_message'),
  '4) a chat batch: one notification to the traveller, without the text');
select pg_temp.check(pg_temp.queued(2, 'chat_message') = 0, '4) the sender gets nothing (no browser either)');
select pg_temp.act_as(pg_temp.u(1));
select public.booking_chat_read(pg_temp.b(3));
select pg_temp.act_as(pg_temp.u(2));
select public.send_booking_message(pg_temp.b(3), 'Возьмите куртку');
select pg_temp.owner();
select pg_temp.check(pg_temp.queued(1, 'chat_message') = 2, '4) read, then a new message: a new notification');
-- The organizer with a browser gets the traveller's message, to the Russian cabinet.
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.subscribe(2);
select pg_temp.act_as(pg_temp.u(1));
select public.send_booking_message(pg_temp.b(3), 'Хорошо, спасибо');
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 1 and bool_and(data ->> 'sender' = 'Айжан'
      and data ->> 'path' = '/organizer/bookings?chat=' || pg_temp.b(3) and not (data ->> 'localized')::boolean)
   from public.push_notifications where user_id = pg_temp.u(2) and kind = 'chat_message'),
  '4) to the organizer: the cabinet''s chat, not localized');

-- A seat is free: the bell's notification.
insert into public.social_notifications (recipient_id, kind, tour_id, data)
values (pg_temp.u(1), 'seat_free', '7e300000-0000-4000-8000-000000000001',
  jsonb_build_object('departure_id', '7e400000-0000-4000-8000-000000000001', 'starts_on', '2027-01-15', 'seats_left', 2));
select pg_temp.check(
  (select count(*) = 1 and bool_and(data ->> 'path' = '/tours/push-tour?departure=7e400000-0000-4000-8000-000000000001'
      and data ->> 'date' = '2027-01-15')
   from public.push_notifications where user_id = pg_temp.u(1) and kind = 'seat_free'),
  '4) a seat is free: the tour page with the departure');
insert into public.social_notifications (recipient_id, kind, tour_id, data)
values (pg_temp.u(1), 'friend_request', null, '{}');
select pg_temp.check(
  (select count(*) = 0 from public.push_notifications where user_id = pg_temp.u(1)
   and kind not in ('booking_accepted', 'booking_rejected', 'booking_cancelled', 'chat_message', 'seat_free')),
  '4) other bell notifications do not push');

-- Tomorrow's trip.
update public.bookings set status = 'accepted' where id = pg_temp.b(3);
select pg_temp.act_as(null, 'service_role');
select pg_temp.check(public.push_trip_reminders_enqueue() = 1, '4) tomorrow''s trip: one reminder');
select pg_temp.check(public.push_trip_reminders_enqueue() = 0, '4) …only once');
select pg_temp.owner();

-- A category off: nothing of it.
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select not (s ->> 'chat')::boolean and (s ->> 'bookings')::boolean from public.set_push_prefs(null, false, null) s),
  '4) the chat off, the bookings stay on');
select pg_temp.act_as(pg_temp.u(2));
select public.send_booking_message(pg_temp.b(3), 'Ещё одно');
select pg_temp.owner();
select pg_temp.check(pg_temp.queued(1, 'chat_message') = 2, '4) chat off: no new notification');
select pg_temp.act_as(pg_temp.u(1));
select public.set_push_prefs(p_chat => true);
-- No browser: nothing.
select pg_temp.owner();
delete from public.bookings where id = pg_temp.b(4);
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at)
values (pg_temp.b(5), '7e300000-0000-4000-8000-000000000005', pg_temp.u(4), 'Кто-то', '+996555000004', current_date + 9, 'new', now());
select pg_temp.act_as(pg_temp.u(2));
select public.change_booking_status(pg_temp.b(5), 'accepted');
select pg_temp.owner();
select pg_temp.check(pg_temp.queued(4, 'booking_accepted') = 0, '4) no browser: nothing queued');
-- The flag off: nothing.
select pg_temp.flag('off');
select pg_temp.act_as(pg_temp.u(2));
select public.send_booking_message(pg_temp.b(3), 'Флаг выключен');
select pg_temp.owner();
select pg_temp.check(pg_temp.queued(1, 'chat_message') = 2, '4) the flag off: nothing queued');
select pg_temp.flag('all');

-- The test notification.
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.send_test_push(), '4) the test notification is queued');
select pg_temp.check(not public.send_test_push(), '4) …once a minute');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.error_of('select public.send_test_push()') = 'push_no_devices',
  '4) without a browser: push_no_devices');

-- ====================================================================
-- 5) The worker: claim, mark, the push services' answers
-- ====================================================================
select pg_temp.owner();
delete from public.push_notifications where user_id <> pg_temp.u(1);
select pg_temp.act_as(null, 'service_role');
select pg_temp.check(public.push_notify_kick() = 'not_configured', '5) work waits, no pg_net: not_configured');
create temp table claimed as select public.push_notifications_claim(100) as j;
select pg_temp.owner();
select pg_temp.check(
  (select jsonb_array_length(j) = (select count(*) from public.push_notifications where user_id = pg_temp.u(1))
     and (j -> 0 -> 'subscriptions' -> 0 ->> 'endpoint') = pg_temp.endpoint(1)
     and (j -> 0 -> 'subscriptions' -> 0 ->> 'lang') = 'en'
     and (j -> 0 -> 'subscriptions' -> 0 ->> 'p256dh') = pg_temp.p256dh()
   from claimed),
  '5) claimed with the browsers: address, keys, language');
select pg_temp.check(not exists (select 1 from public.push_notifications where status = 'pending'),
  '5) all are «sending»');
select pg_temp.act_as(null, 'service_role');
select pg_temp.check(public.push_notify_kick() = 'idle', '5) nothing waits: idle');
select public.push_notifications_mark((j -> 0 ->> 'id')::uuid, true) from claimed;
select public.push_notifications_mark((j -> 1 ->> 'id')::uuid, false, '500 oops') from claimed;
select public.push_notifications_mark((j -> 2 ->> 'id')::uuid, false, 'no browser', true) from claimed;
select pg_temp.owner();
select pg_temp.check(
  (select status = 'sent' and sent_at is not null from public.push_notifications, claimed where id = (j -> 0 ->> 'id')::uuid)
  and (select status = 'pending' and last_error = '500 oops' and locked_at is not null
       from public.push_notifications, claimed where id = (j -> 1 ->> 'id')::uuid)
  and (select status = 'failed' from public.push_notifications, claimed where id = (j -> 2 ->> 'id')::uuid),
  '5) sent; failed — back to the queue; final — failed');
select pg_temp.act_as(null, 'service_role');
select pg_temp.check(jsonb_array_length(public.push_notifications_claim(100)) = 0
    and public.push_notify_kick() = 'idle',
  '5) a failed one waits a minute: not claimed again at once');
select pg_temp.owner();
update public.push_notifications set locked_at = now() - interval '2 minutes'
where id = (select (j -> 1 ->> 'id')::uuid from claimed);
select pg_temp.act_as(null, 'service_role');
select pg_temp.check(
  (select jsonb_array_length(c) = 1 and c -> 0 ->> 'id' = (select j -> 1 ->> 'id' from claimed)
   from public.push_notifications_claim(100) c),
  '5) …and is claimed after it');
select pg_temp.owner();

create temp table sub as select id from public.push_subscriptions where endpoint = pg_temp.endpoint(1);
grant select on sub to service_role;
update public.push_subscriptions set failures = 3 where id = (select id from sub);
select pg_temp.act_as(null, 'service_role');
select pg_temp.check(public.push_subscription_report((select id from sub), 201) = 'ok', '5) 201: ok');
select pg_temp.owner();
select pg_temp.check((select failures = 0 and last_ok_at is not null from public.push_subscriptions where id = (select id from sub)),
  '5) …failures reset, last_ok_at set');
select pg_temp.act_as(null, 'service_role');
select pg_temp.check(
  (select array_agg(public.push_subscription_report((select id from sub), 503) order by n)
   from generate_series(1, 5) n) = array['failed', 'failed', 'failed', 'failed', 'gone'],
  '5) five failures in a row remove the subscription');
select pg_temp.owner();
select pg_temp.check(not exists (select 1 from public.push_subscriptions where id = (select id from sub)), '5) …it is gone');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.subscribe(1, 'en');
select pg_temp.owner();
select pg_temp.act_as(null, 'service_role');
select pg_temp.check(
  public.push_subscription_report((select id from public.push_subscriptions where endpoint = pg_temp.endpoint(1)), 410) = 'gone',
  '5) 410 removes it');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.subscribe(1, 'en');
select pg_temp.act_as(null, 'service_role');
select pg_temp.check(
  public.push_subscription_report((select id from public.push_subscriptions where endpoint = pg_temp.endpoint(1)), 404) = 'gone',
  '5) 404 removes it');

-- The site's start: once in 10 seconds.
select pg_temp.owner();
update public.push_settings set last_run_at = null where id;
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.push_notifications_ping(), '5) the site starts the worker');
select pg_temp.check(not public.push_notifications_ping(), '5) …not twice in 10 seconds');

-- The account deleted: its browsers and outbox go with it.
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.subscribe(4);
select public.send_test_push();
select pg_temp.owner();
delete from auth.users where id = pg_temp.u(4);
select pg_temp.check(
  not exists (select 1 from public.push_subscriptions where user_id = pg_temp.u(4))
  and not exists (select 1 from public.push_notifications where user_id = pg_temp.u(4)),
  '5) a deleted account leaves no subscriptions');

rollback;
