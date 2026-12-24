-- Tests for the alerts to the administrators in Telegram —
-- supabase/migrations/20261130120000_cc_ops_alerts.sql,
-- 20261201161000_cc_ops_noise.sql and 20261222130000_cc_trash_retry.sql
-- (docs/errors.md, «Оповещения админам»; docs/improvement-plan.md, R3; health
-- audit HA-0041, HA-0046).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_ops_alerts_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one):
-- no pg_cron there, so the «ops-check» job is not created and ops_check() is
-- called by hand. now() is the transaction's start, so «an hour later» is a
-- rule's last_sent_at moved back. One transaction, rolled back at the end.
-- Each check prints «PASS …».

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

create function pg_temp.error_of(_sql text) returns text language plpgsql as $$
begin
  execute _sql;
  return null;
exception when others then
  return sqlerrm;
end $$;

create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7d000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;

-- ops_check() as the service role (pg_cron runs it as the job's owner).
create function pg_temp.run() returns jsonb language plpgsql as $$
declare
  _r jsonb;
begin
  perform pg_temp.act_as(null, 'service_role');
  select public.ops_check() into _r;
  perform pg_temp.owner();
  return _r;
end $$;

-- The status of a rule's item in a result, or null.
create function pg_temp.status(_res jsonb, _rule text) returns text language sql as $$
  select i ->> 'status' from jsonb_array_elements(_res -> 'items') i where i ->> 'rule' = _rule limit 1 $$;
create function pg_temp.item(_res jsonb, _rule text) returns jsonb language sql as $$
  select i from jsonb_array_elements(_res -> 'items') i where i ->> 'rule' = _rule limit 1 $$;
create function pg_temp.alerts(_n integer) returns integer language sql as $$
  select count(*)::integer from public.telegram_chat_notifications
  where kind = 'ops_alert' and user_id = pg_temp.u(_n) $$;
-- «An hour later» for one rule.
create function pg_temp.hour_later(_rule text) returns void language sql as $$
  update public.ops_alert_state set last_sent_at = last_sent_at - interval '61 minutes' where rule = _rule $$;

-- A clean slate: empty queues, no state, every worker ran just now.
delete from public.booking_emails;
delete from public.telegram_notifications;
delete from public.telegram_social_notifications;
delete from public.telegram_shop_notifications;
delete from public.telegram_chat_notifications;
delete from public.esim_emails;
delete from public.contest_emails;
delete from public.push_notifications;
delete from public.booking_nudge_log;
delete from public.app_errors;
delete from public.storage_purge;
delete from public.ops_alert_state;
update public.booking_email_settings set last_run_at = now();
update public.telegram_settings set last_run_at = now();
update public.esim_settings set last_run_at = now(), paused_at = null, paused_reason = null;
update public.contest_email_settings set last_run_at = now();
update public.push_settings set last_run_at = now(), apns_configured = null, fcm_configured = null;

-- 1 — an administrator with Telegram; 2 — an administrator who turned the
-- alerts off; 3 — a moderator; 4 — a blocked administrator; 5 — a traveller;
-- 6 — an administrator whose bot is blocked.
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'ops-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 6) n;
update public.profiles set is_admin = true where id in (pg_temp.u(1), pg_temp.u(2), pg_temp.u(4), pg_temp.u(6));
update public.profiles set is_moderator = true where id = pg_temp.u(3);
update public.profiles set status = 'blocked' where id = pg_temp.u(4);
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message, notify_ops, bot_blocked_at)
values
  (pg_temp.u(1), 890001, 890001, true, true, null),
  (pg_temp.u(2), 890002, 890002, true, false, null),
  (pg_temp.u(3), 890003, 890003, true, true, null),
  (pg_temp.u(4), 890004, 890004, true, true, null),
  (pg_temp.u(5), 890005, 890005, true, true, null),
  (pg_temp.u(6), 890006, 890006, true, true, now());

-- ---------- 0) the migration ----------
select pg_temp.check(not exists (select 1 from pg_extension where extname = 'pg_cron'),
  '0) the test database has no pg_cron (the «ops-check» job is skipped)');
select pg_temp.check(
  (select count(*) from information_schema.columns
   where table_schema = 'public' and column_name = 'failed_at'
     and table_name in ('booking_emails', 'telegram_notifications', 'telegram_social_notifications',
       'telegram_shop_notifications', 'telegram_chat_notifications', 'esim_emails', 'contest_emails',
       'push_notifications')) = 8,
  '0) failed_at on the eight queues');
select pg_temp.check(pg_temp.error_of($$
    insert into public.telegram_chat_notifications (dedupe_key, kind, chat_id) values ('ops-kind-test', 'ops_alert', 1)
  $$) is null, '0) the chat queue takes the kind ops_alert');
delete from public.telegram_chat_notifications where dedupe_key = 'ops-kind-test';

-- ---------- 1) rights ----------
select pg_temp.check(
  not has_function_privilege('anon', 'public.ops_check()', 'execute')
  and not has_function_privilege('authenticated', 'public.ops_check()', 'execute')
  and has_function_privilege('service_role', 'public.ops_check()', 'execute'),
  '1) ops_check: the service role only');
select pg_temp.check(
  not has_function_privilege('authenticated', 'public._ops_rule(text, boolean, jsonb, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public._ops_item(text, boolean, jsonb, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public._ops_alert_send(jsonb)', 'execute'),
  '1) the helpers: nobody through the API');
select pg_temp.check(
  not has_table_privilege('anon', 'public.ops_alert_state', 'select')
  and not has_table_privilege('authenticated', 'public.ops_alert_state', 'select'),
  '1) ops_alert_state is closed to the API');

-- ---------- 2) nothing wrong: nothing sent ----------
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(jsonb_array_length(_r -> 'items') = 0 and (_r ->> 'sent')::int = 0,
    '2) a quiet site: no items, no messages');
end $$;

-- ---------- 3) a stuck queue ----------
insert into public.telegram_social_notifications (dedupe_key, kind, chat_id, status, created_at)
values ('ops-stuck', 'friend_request', 1, 'pending', now() - interval '20 minutes');
-- An old ops_alert in the chat queue counts for no rule.
insert into public.telegram_chat_notifications (dedupe_key, kind, chat_id, status, created_at)
values ('ops-old-alert', 'ops_alert', 1, 'pending', now() - interval '2 hours');
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'queue_stuck:telegram_social_notifications') = 'alert'
    and (pg_temp.item(_r, 'queue_stuck:telegram_social_notifications') ->> 'pending')::int = 1
    and (pg_temp.item(_r, 'queue_stuck:telegram_social_notifications') ->> 'minutes')::int = 20,
    '3) a pending row older than 15 minutes: queue_stuck, with the count and the age');
  perform pg_temp.check(pg_temp.status(_r, 'queue_stuck:telegram_chat_notifications') is null
    and pg_temp.status(_r, 'worker_silent:telegram-notify') is null,
    '3) an ops_alert waiting in the chat queue fires no rule; the worker ran just now');
  perform pg_temp.check((_r ->> 'sent')::int = 1, '3) one message queued');
end $$;
delete from public.telegram_chat_notifications where dedupe_key = 'ops-old-alert';
select pg_temp.check(pg_temp.alerts(1) = 1, '3) the administrator with Telegram gets it');
select pg_temp.check(pg_temp.alerts(2) = 0, '3) …not the one who turned the alerts off');
select pg_temp.check(pg_temp.alerts(3) = 0 and pg_temp.alerts(5) = 0, '3) …not a moderator, not a traveller');
select pg_temp.check(pg_temp.alerts(4) = 0 and pg_temp.alerts(6) = 0,
  '3) …not a blocked administrator, not one who blocked the bot');
select pg_temp.check(
  (select lang = 'ru' and status = 'pending'
     and data -> 'items' -> 0 ->> 'queue' = 'telegram_social_notifications'
   from public.telegram_chat_notifications where kind = 'ops_alert' and user_id = pg_temp.u(1)),
  '3) in Russian, the items in data');

do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(jsonb_array_length(_r -> 'items') = 0 and pg_temp.alerts(1) = 1,
    '3) five minutes later, still stuck: no second message within the hour');
end $$;

select pg_temp.hour_later('queue_stuck:telegram_social_notifications');
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'queue_stuck:telegram_social_notifications') = 'still'
    and pg_temp.alerts(1) = 2, '3) an hour later, still stuck: one reminder');
end $$;

update public.telegram_social_notifications set status = 'sent', sent_at = now() where dedupe_key = 'ops-stuck';
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'queue_stuck:telegram_social_notifications') = 'recovered'
    and pg_temp.item(_r, 'queue_stuck:telegram_social_notifications') ->> 'queue' = 'telegram_social_notifications'
    and pg_temp.alerts(1) = 3, '3) the queue moves: «Восстановлено», naming the queue');
end $$;
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(jsonb_array_length(_r -> 'items') = 0 and pg_temp.alerts(1) = 3,
    '3) and nothing more after it');
end $$;

-- Stuck again within the hour of the last message: it waits for the hour.
update public.telegram_social_notifications set status = 'pending' where dedupe_key = 'ops-stuck';
update public.ops_alert_state set last_sent_at = now() - interval '30 minutes'
where rule = 'queue_stuck:telegram_social_notifications';
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'queue_stuck:telegram_social_notifications') is null,
    '3) stuck again 30 minutes after the last message: not yet');
end $$;
select pg_temp.hour_later('queue_stuck:telegram_social_notifications');
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'queue_stuck:telegram_social_notifications') = 'alert',
    '3) …and announced once the hour has passed');
end $$;
delete from public.telegram_social_notifications where dedupe_key = 'ops-stuck';
select pg_temp.run();

-- ---------- 4) failures ----------
insert into public.telegram_shop_notifications (id, dedupe_key, kind, chat_id, status, attempts, locked_at)
values ('7d100000-0000-4000-8000-000000000001', 'ops-failed', 'shop_request_new', 1, 'sending', 1, now());
select pg_temp.act_as(null, 'service_role');
select public.telegram_shop_mark('7d100000-0000-4000-8000-000000000001', false,
  '500 Internal Server Error ' || repeat('x', 300), null, true);
select pg_temp.owner();
select pg_temp.check(
  (select status = 'failed' and failed_at = now() from public.telegram_shop_notifications where dedupe_key = 'ops-failed'),
  '4) a row that becomes failed gets failed_at');
do $$
declare
  _r jsonb := pg_temp.run();
  _i jsonb;
begin
  _i := pg_temp.item(_r, 'queue_failed:telegram_shop_notifications');
  perform pg_temp.check(_i ->> 'status' = 'alert' and (_i ->> 'failed')::int = 1
    and _i ->> 'last_error' like '500 Internal Server Error%' and char_length(_i ->> 'last_error') = 200,
    '4) failed in the last hour: the count and the last error, 200 characters');
end $$;
update public.telegram_shop_notifications set failed_at = now() - interval '2 hours' where dedupe_key = 'ops-failed';
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'queue_failed:telegram_shop_notifications') = 'recovered',
    '4) no failure for an hour: «Восстановлено»');
end $$;

-- A person who blocked the bot, a chat that is gone, a deactivated account:
-- telegram-notify marks the message failed for good — and that is no failure
-- of the site (HA-0046). The same answers in an email queue are failures.
select pg_temp.check(public._telegram_recipient_gone('403 Forbidden: bot was blocked by the user')
  and public._telegram_recipient_gone('403 Forbidden: bot was kicked from the group chat')
  and public._telegram_recipient_gone('400 Bad Request: chat not found')
  and public._telegram_recipient_gone('403 Forbidden: user is deactivated')
  and not public._telegram_recipient_gone('400 Bad Request: message is too long')
  and not public._telegram_recipient_gone('429 Too Many Requests: retry after 5')
  and not public._telegram_recipient_gone('500 Internal Server Error')
  and not public._telegram_recipient_gone(null),
  '4) _telegram_recipient_gone: 403, chat not found, deactivated — and nothing else');
insert into public.telegram_notifications (id, dedupe_key, kind, user_id, chat_id, status, attempts, locked_at)
values ('7d100000-0000-4000-8000-000000000002', 'ops-blocked', 'booking_new', pg_temp.u(5), 890005, 'sending', 1, now());
insert into public.telegram_social_notifications (id, dedupe_key, kind, chat_id, status, attempts, locked_at)
values ('7d100000-0000-4000-8000-000000000003', 'ops-gone', 'friend_request', 890005, 'sending', 1, now());
select pg_temp.act_as(null, 'service_role');
select public.telegram_notifications_mark('7d100000-0000-4000-8000-000000000002', false,
  '403 Forbidden: bot was blocked by the user', null, true);
select public.telegram_social_mark('7d100000-0000-4000-8000-000000000003', false,
  '400 Bad Request: chat not found', null, true);
select pg_temp.owner();
select pg_temp.check(
  (select status = 'failed' and failed_at = now() from public.telegram_notifications where dedupe_key = 'ops-blocked')
  and (select status = 'failed' from public.telegram_social_notifications where dedupe_key = 'ops-gone'),
  '4) a message to a person who blocked the bot is failed, as before');
do $$
declare
  _before integer := pg_temp.alerts(1);
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'queue_failed:telegram_notifications') is null
    and pg_temp.status(_r, 'queue_failed:telegram_social_notifications') is null
    and pg_temp.alerts(1) = _before,
    '4) …and no queue_failed, no message to the administrators: a blocked bot is not a failure');
end $$;
-- A real failure next to it is still announced, with its own error.
insert into public.telegram_notifications (id, dedupe_key, kind, user_id, chat_id, status, attempts, locked_at)
values ('7d100000-0000-4000-8000-000000000004', 'ops-real', 'booking_new', pg_temp.u(5), 890005, 'sending', 1, now());
select pg_temp.act_as(null, 'service_role');
select public.telegram_notifications_mark('7d100000-0000-4000-8000-000000000004', false,
  '400 Bad Request: message is too long', null, true);
select pg_temp.owner();
update public.telegram_notifications set failed_at = now() - interval '1 minute' where dedupe_key = 'ops-real';
do $$
declare
  _r jsonb := pg_temp.run();
  _i jsonb;
begin
  _i := pg_temp.item(_r, 'queue_failed:telegram_notifications');
  perform pg_temp.check(_i ->> 'status' = 'alert' and (_i ->> 'failed')::int = 1
    and _i ->> 'last_error' = '400 Bad Request: message is too long',
    '4) a real failure in the same queue: announced, counted alone, with its own error');
end $$;
delete from public.telegram_notifications where dedupe_key in ('ops-blocked', 'ops-real');
delete from public.telegram_social_notifications where dedupe_key = 'ops-gone';
select pg_temp.run();
-- An email queue has no bot to block: «403» there is a failure.
insert into public.esim_emails (dedupe_key, kind, to_email, status, failed_at, last_error)
values ('ops-mail-403', 'admin_paused', 'x@test.kg', 'failed', now(), '403 Forbidden');
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'queue_failed:esim_emails') = 'alert',
    '4) «403» in an email queue is a failure');
end $$;
delete from public.esim_emails where dedupe_key = 'ops-mail-403';
select pg_temp.run();

-- ---------- 5) a silent worker ----------
insert into public.telegram_shop_notifications (dedupe_key, kind, chat_id, status, created_at)
values ('ops-waiting', 'shop_request_new', 1, 'pending', now() - interval '7 minutes');
update public.telegram_settings set last_run_at = now() - interval '20 minutes';
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'worker_silent:telegram-notify') = 'alert'
    and (pg_temp.item(_r, 'worker_silent:telegram-notify') ->> 'minutes')::int = 7
    and pg_temp.status(_r, 'queue_stuck:telegram_shop_notifications') is null,
    '5) work waits 7 minutes, the worker last ran 20 minutes ago: worker_silent (not yet stuck)');
end $$;
update public.telegram_settings set last_run_at = now();
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'worker_silent:telegram-notify') = 'recovered',
    '5) the worker runs again: «Восстановлено»');
end $$;
-- Fresh work and an idle worker that has not run for hours: no alert yet.
update public.telegram_shop_notifications set created_at = now() - interval '1 minute' where dedupe_key = 'ops-waiting';
update public.booking_email_settings set last_run_at = now() - interval '5 hours';
update public.telegram_settings set last_run_at = now() - interval '5 hours';
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'worker_silent:telegram-notify') is null
    and pg_temp.status(_r, 'worker_silent:booking-emails') is null,
    '5) work of a minute, a worker idle for hours: nothing yet; no work: nothing');
end $$;
delete from public.telegram_shop_notifications;
update public.booking_email_settings set last_run_at = now();
update public.telegram_settings set last_run_at = now();

-- ---------- 6) eSIM paused ----------
update public.esim_settings set paused_at = now(), paused_reason = 'low_balance';
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'esim_paused') = 'alert'
    and pg_temp.item(_r, 'esim_paused') ->> 'reason' = 'low_balance', '6) eSIM paused: an alert with the reason');
end $$;
select pg_temp.hour_later('esim_paused');
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'esim_paused') is null, '6) an hour later, still paused: once a pause');
end $$;
update public.esim_settings set paused_at = null, paused_reason = null;
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'esim_paused') = 'recovered'
    and pg_temp.item(_r, 'esim_paused') ->> 'reason' = 'low_balance',
    '6) the pause lifted: «Восстановлено», naming the reason');
end $$;

-- ---------- 7) the error log ----------
-- A fingerprint seen 3 days ago is not new; five new ones: three named.
-- The rows of a signed-in user and of the server; a guest's rows — below.
insert into public.app_errors (source, fingerprint, message, created_at, user_id)
values ('client', 'fp-old', 'Old error', now() - interval '3 days', pg_temp.u(5)),
       ('client', 'fp-old', 'Old error', now() - interval '1 minute', pg_temp.u(5)),
       ('client', 'fp-ancient', 'Ancient error', now() - interval '9 days', pg_temp.u(5)),
       ('client', 'fp-ancient', 'Ancient error', now() - interval '1 minute', pg_temp.u(5));
insert into public.app_errors (source, fingerprint, message, path, created_at)
select 'ssr', 'fp-new-' || n, 'TypeError: x is undefined ' || n || E'\n  at y', '/tours', now() - interval '2 minutes'
from generate_series(1, 5) n, generate_series(1, n);
do $$
declare
  _r jsonb := pg_temp.run();
  _i jsonb;
begin
  _i := pg_temp.item(_r, 'errors_new');
  perform pg_temp.check(_i ->> 'status' = 'alert' and (_i ->> 'count')::int = 6
    and jsonb_array_length(_i -> 'errors') = 3
    and _i -> 'errors' -> 0 ->> 'fingerprint' = 'fp-new-5' and (_i -> 'errors' -> 0 ->> 'count')::int = 5
    and _i -> 'errors' -> 0 ->> 'message' = 'TypeError: x is undefined 5'
    and _i -> 'errors' -> 0 ->> 'path' = '/tours'
    and not exists (select 1 from jsonb_array_elements(_i -> 'errors') e where e ->> 'fingerprint' = 'fp-old'),
    '7) new fingerprints: counted (one unseen for 9 days among them), the three most frequent named, the first line');
  perform pg_temp.check(pg_temp.status(_r, 'errors_spike') is null, '7) 17 rows in 10 minutes: no spike');
end $$;
insert into public.app_errors (source, fingerprint, message, created_at, user_id)
select 'client', 'fp-loop', 'Loop', now() - interval '1 minute', pg_temp.u(5) from generate_series(1, 15);
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'errors_spike') = 'alert'
    and (pg_temp.item(_r, 'errors_spike') ->> 'count')::int = 32, '7) 32 rows in 10 minutes: a spike');
  perform pg_temp.check(pg_temp.status(_r, 'errors_new') is null,
    '7) another new fingerprint within the hour of the last message: it waits');
end $$;
-- An hour later: the rows already named lie before the last message.
select pg_temp.hour_later('errors_new');
update public.app_errors set created_at = created_at - interval '62 minutes' where fingerprint <> 'fp-loop';
do $$
declare
  _r jsonb := pg_temp.run();
  _i jsonb;
begin
  _i := pg_temp.item(_r, 'errors_new');
  perform pg_temp.check(_i ->> 'status' = 'alert' and (_i ->> 'count')::int = 1
    and _i -> 'errors' -> 0 ->> 'fingerprint' = 'fp-loop', '7) an hour later: the waiting one, alone');
  perform pg_temp.check(pg_temp.status(_r, 'errors_spike') = 'recovered',
    '7) 15 rows in 10 minutes: the spike is over, «Восстановлено»');
end $$;

-- A guest's rows count for no alert (HA-0041): anybody writes them, with any
-- fingerprint and any text. As many as a flood gets through its limit, each
-- with a fingerprint of its own — and one the server reported 3 days ago.
select pg_temp.hour_later('errors_new');
select pg_temp.hour_later('errors_spike');
delete from public.app_errors;
insert into public.app_errors (source, fingerprint, message, created_at)
values ('ssr', 'fp-server-known', 'Error: known', now() - interval '3 days');
select pg_temp.act_as(null, 'anon');
select set_config('request.headers', json_build_object('cf-connecting-ip', '203.0.113.' || n)::text, true),
  public.report_client_error('fp-guest-' || n || '-' || k, 'Позвоните +996555123456', null, '/', null, 'ru', 'Bot')
from generate_series(1, 8) n, generate_series(1, 10) k;
select public.report_client_error('fp-server-known', 'Error: known', null, '/', null, 'ru', 'Bot');
select set_config('request.headers', '', true);
select pg_temp.owner();
select pg_temp.check((select count(*) from public.app_errors where source = 'client' and user_id is null) = 60,
  '7) a flood of guests: 60 rows got in');
do $$
declare
  _before integer := pg_temp.alerts(1);
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'errors_spike') is null and pg_temp.status(_r, 'errors_new') is null
    and pg_temp.alerts(1) = _before,
    '7) …and no errors_spike, no errors_new, no message to the administrators');
end $$;
-- The server's error during the flood is new and is announced — with its own text.
select pg_temp.act_as(null, 'service_role');
select public.report_server_error('ssr', 'fp-server-real', 'Error: real server crash', null, '/tours', null, null, null);
select public.report_server_error('ssr', 'fp-guest-1-1', 'Error: the server''s own', null, '/tours', null, null, null);
select pg_temp.owner();
do $$
declare
  _r jsonb := pg_temp.run();
  _i jsonb;
begin
  _i := pg_temp.item(_r, 'errors_new');
  perform pg_temp.check(_i ->> 'status' = 'alert' and (_i ->> 'count')::int = 2
    and not exists (select 1 from jsonb_array_elements(_i -> 'errors') e where e ->> 'message' like '%996555%'),
    '7) the server''s new errors during the flood are announced; a fingerprint a guest used first is still new; no guest''s text');
  perform pg_temp.check(pg_temp.status(_r, 'errors_spike') is null, '7) 2 rows of the server: no spike');
end $$;

-- ---------- 8) no administrator to tell ----------
update public.telegram_accounts set notify_ops = false where user_id = pg_temp.u(1);
update public.esim_settings set paused_at = now(), paused_reason = 'manual';
do $$
declare
  _before integer := (select count(*) from public.telegram_chat_notifications where kind = 'ops_alert');
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'esim_paused') = 'alert' and (_r ->> 'sent')::int = 0
    and (select count(*) from public.telegram_chat_notifications where kind = 'ops_alert') = _before,
    '8) nobody with alerts on: nothing queued, the rule still noted');
end $$;
update public.telegram_accounts set notify_ops = true where user_id = pg_temp.u(1);
update public.esim_settings set paused_at = null, paused_reason = null;

-- ---------- 9) the switch ----------
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((public.my_telegram_status() ->> 'notify_ops')::boolean = true,
  '9) my_telegram_status gives an administrator notify_ops');
select public.set_telegram_ops_notifications(false);
select pg_temp.check((public.my_telegram_status() ->> 'notify_ops')::boolean = false,
  '9) an administrator turns the alerts off');
select public.set_telegram_ops_notifications(true);
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(public.my_telegram_status() -> 'notify_ops' = 'null'::jsonb,
  '9) a moderator gets no notify_ops');
select pg_temp.check(pg_temp.error_of('select public.set_telegram_ops_notifications(false)') like 'admin_only%',
  '9) …and cannot set it');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(pg_temp.error_of('select public.set_telegram_ops_notifications(false)') like 'admin_only%',
  '9) a traveller cannot set it');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.error_of('select public.set_telegram_ops_notifications(false)') like '%permission denied%',
  '9) a guest cannot call it');
select pg_temp.owner();

-- /stop in the bot turns the alerts off with the rest.
select public.telegram_set_notify(890001, false);
select pg_temp.check(
  (select not notify_ops and not notify_bookings and not notify_social from public.telegram_accounts where user_id = pg_temp.u(1)),
  '9) /stop: notify_ops off too');

-- ---------- 10) files that wait too long to be removed ----------
update public.telegram_accounts set notify_ops = true where user_id = pg_temp.u(1);
insert into public.storage_purge (bucket, path, attempts, created_at) values
  ('shop-documents', 'ops/passport.pdf', 6, now() - interval '119 minutes'),
  ('tour-media', 'ops/new.jpg', 0, now());
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'files_stuck') is null,
    '10) files queued less than 2 hours ago: no alert, a short failure of Storage passes by itself');
end $$;

update public.storage_purge set created_at = now() - interval '121 minutes' where path = 'ops/passport.pdf';
insert into public.storage_purge (bucket, path, attempts, created_at)
values ('avatars', 'ops/me.webp', 9, now() - interval '3 hours');
do $$
declare
  _before integer := pg_temp.alerts(1);
  _r jsonb := pg_temp.run();
  _i jsonb := pg_temp.item(_r, 'files_stuck');
begin
  perform pg_temp.check(_i ->> 'status' = 'alert' and (_i ->> 'pending')::int = 2 and (_i ->> 'minutes')::int = 180
    and _i -> 'buckets' = '["avatars", "shop-documents"]'::jsonb,
    '10) queued more than 2 hours ago: files_stuck, with how many, for how long and from which buckets');
  perform pg_temp.check(pg_temp.alerts(1) = _before + 1, '10) …one message to the administrator');
  perform pg_temp.check(_i::text not like '%ops/%', '10) …without the files'' names: an account''s id is in them');
end $$;
select pg_temp.check((select active from public.ops_alert_state where rule = 'files_stuck'),
  '10) …and the rule fires on /admin/health (ops_alert_state)');

do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.item(_r, 'files_stuck') is null, '10) five minutes later: no second message within the hour');
end $$;

select public.trash_files_done((select array_agg(id) from public.storage_purge where path <> 'ops/new.jpg'));
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'files_stuck') = 'recovered', '10) the files are removed: «Восстановлено»');
end $$;

-- ====================================================================
-- Notices to phones and browsers (health audit HA-0098)
-- ====================================================================
delete from public.app_errors;
delete from public.ops_alert_state;
insert into public.push_notifications (user_id, kind, dedupe_key, status, targets, created_at)
values (pg_temp.u(5), 'chat_message', 'ops-push-1', 'pending', '{ios}', now() - interval '20 minutes');
update public.push_settings set last_run_at = now() - interval '30 minutes';
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'queue_stuck:push_notifications') = 'alert'
    and (pg_temp.item(_r, 'queue_stuck:push_notifications') ->> 'pending')::int = 1,
    'push) a notice waits 20 minutes: the queue stands');
  perform pg_temp.check(pg_temp.status(_r, 'worker_silent:push-notify') = 'alert',
    'push) …and its worker has not run for 30: it is silent');
end $$;
-- The worker marks it failed: 410 from Apple is a failure of ours, with its time.
update public.push_settings set last_run_at = now();
update public.push_notifications set status = 'sending' where dedupe_key = 'ops-push-1';
select public.push_notifications_mark((select id from public.push_notifications where dedupe_key = 'ops-push-1'),
  false, 'apns 403 InvalidProviderToken', true);
select pg_temp.check((select failed_at = now() from public.push_notifications where dedupe_key = 'ops-push-1'),
  'push) a notice that becomes failed gets failed_at');
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'queue_failed:push_notifications') = 'alert'
    and pg_temp.item(_r, 'queue_failed:push_notifications') ->> 'last_error' = 'apns 403 InvalidProviderToken',
    'push) Apple refused our key: a failure, with its answer');
  perform pg_temp.check(pg_temp.status(_r, 'queue_stuck:push_notifications') = 'recovered'
    and pg_temp.status(_r, 'worker_silent:push-notify') = 'recovered', 'push) the queue moves, the worker runs');
end $$;
-- No key yet, no phone or browser left: nothing is broken.
delete from public.push_notifications;
delete from public.ops_alert_state;
insert into public.push_notifications (user_id, kind, dedupe_key, status, failed_at, last_error, targets)
select pg_temp.u(5), 'chat_message', 'ops-push-' || n, 'failed', now(), e, '{ios}'
from unnest(array['apns not configured', 'fcm not configured', 'no VAPID keys', 'no devices left', 'no browsers left'])
  with ordinality x(e, n);
insert into public.push_notifications (user_id, kind, dedupe_key, status, last_error, targets, attempts, created_at)
values (pg_temp.u(5), 'chat_message', 'ops-push-keys', 'pending', 'no VAPID keys', '{web}', 2, now() - interval '20 minutes');
select pg_temp.check(jsonb_array_length(pg_temp.run() -> 'items') = 0,
  'push) «not configured», no phone left, a browser waiting for the keys: no alert');
delete from public.push_notifications;
-- No key at all: the worker runs, says so and takes nothing (docs/push.md).
insert into public.push_notifications (user_id, kind, dedupe_key, status, targets, created_at)
values (pg_temp.u(5), 'chat_message', 'ops-push-nokey', 'pending', '{ios}', now() - interval '3 days');
update public.push_settings set last_run_at = now(), apns_configured = false, fcm_configured = false;
select pg_temp.check(jsonb_array_length(pg_temp.run() -> 'items') = 0,
  'push) no key was ever set: the notices wait, no alert');
-- The keys were there and are gone: the same row is a failure.
insert into public.push_notifications (user_id, kind, dedupe_key, status, targets, attempts, sent_at)
values (pg_temp.u(5), 'chat_message', 'ops-push-before', 'sent', '{ios}', 1, now() - interval '4 days');
select pg_temp.check(pg_temp.status(pg_temp.run(), 'queue_stuck:push_notifications') = 'alert',
  'push) notices used to go and stand now: the queue stands');
delete from public.push_notifications;
delete from public.ops_alert_state;
-- The fourth try failed 11 minutes ago, the next is in 5: nobody calls the worker till then.
insert into public.push_notifications (user_id, kind, dedupe_key, status, last_error, targets, attempts, locked_at, created_at)
values (pg_temp.u(5), 'chat_message', 'ops-push-retry', 'pending', '503 busy', '{web}', 4,
  now() - interval '11 minutes', now() - interval '30 minutes');
update public.push_settings set last_run_at = now() - interval '11 minutes', apns_configured = true;
select pg_temp.check(public.push_notify_kick() = 'idle' and jsonb_array_length(pg_temp.run() -> 'items') = 0,
  'push) between two tries: no alert');
update public.push_notifications set locked_at = now() - interval '32 minutes' where dedupe_key = 'ops-push-retry';
update public.push_settings set last_run_at = now() - interval '32 minutes';
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'queue_stuck:push_notifications') = 'alert'
    and (pg_temp.item(_r, 'queue_stuck:push_notifications') ->> 'minutes')::int = 16
    and pg_temp.status(_r, 'worker_silent:push-notify') = 'alert',
    'push) the next try is 16 minutes late: an alert, counted from when it was due');
end $$;
-- A browser that is gone, and no key for the phone: nobody to tell.
delete from public.push_notifications;
delete from public.ops_alert_state;
update public.push_settings set last_run_at = now();
insert into public.push_notifications (user_id, kind, dedupe_key, status, failed_at, last_error, targets)
values (pg_temp.u(5), 'chat_message', 'ops-push-gone', 'failed', now(),
  '410 push subscription has unsubscribed or expired.', '{web,ios}');
select pg_temp.check(jsonb_array_length(pg_temp.run() -> 'items') = 0,
  'push) the browser is gone, the phone has no key: no alert');
delete from public.push_notifications;

-- ====================================================================
-- Booking requests nobody answers for 48 hours (health audit HA-0052)
-- ====================================================================
delete from public.ops_alert_state where rule = 'bookings_unanswered';
insert into public.organizer_profiles (id, user_id, display_name, type)
values (pg_temp.u(50), pg_temp.u(3), 'Молчун', 'company');
insert into public.tours (id, organizer_id, slug, title, price_kgs, duration_hours, format, status, published_at)
values (pg_temp.u(51), pg_temp.u(50), 'ops-silent', 'Тур без ответа', 1000, 5, 'group', 'published', now());
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'ops-' || n || '@test.kg', '{"name": "Гость"}', now() from generate_series(61, 64) n;
create function pg_temp.ask(_n integer, _days integer) returns void language sql as $$
  insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, created_at)
  values (pg_temp.u(_n), pg_temp.u(51), pg_temp.u(_n), 'Гость', '+996555000005', current_date + _days, 'new', now() - interval '49 hours') $$;
select pg_temp.ask(61, 9), pg_temp.ask(62, 9), pg_temp.ask(63, 9);
select public.booking_nudges();
-- One of the three is answered, so two are left.
update public.bookings set status = 'accepted' where id = pg_temp.u(63);
do $$
declare
  _r jsonb := pg_temp.run();
begin
  perform pg_temp.check(pg_temp.status(_r, 'bookings_unanswered') = 'alert'
    and (pg_temp.item(_r, 'bookings_unanswered') ->> 'count')::int = 2
    and (pg_temp.item(_r, 'bookings_unanswered') ->> 'fresh')::int = 2
    and (_r ->> 'sent')::int = 1,
    '48 h) two requests without an answer: the administrators are told');
  perform pg_temp.check(position('Гость' in _r::text) = 0 and position('996555' in _r::text) = 0,
    '48 h) …the number only: no names, no phones');
  perform pg_temp.check(pg_temp.status(pg_temp.run(), 'bookings_unanswered') is null, '48 h) not again at the next check');
end $$;
select pg_temp.ask(64, 9);
select public.booking_nudges();
-- booking_nudges() began before the message and ended after it: its row looks older.
update public.booking_nudge_log set created_at = now() - interval '1 second' where booking_id = pg_temp.u(64);
do $$
begin
  perform pg_temp.check(pg_temp.status(pg_temp.run(), 'bookings_unanswered') is null, '48 h) one more the same day: it waits');
  update public.ops_alert_state set last_sent_at = last_sent_at - interval '24 hours 1 minute' where rule = 'bookings_unanswered';
  perform pg_temp.check((pg_temp.item(pg_temp.run(), 'bookings_unanswered') ->> 'count')::int = 3, '48 h) a day later: three');
  update public.ops_alert_state set last_sent_at = last_sent_at - interval '24 hours 1 minute' where rule = 'bookings_unanswered';
  perform pg_temp.check(pg_temp.status(pg_temp.run(), 'bookings_unanswered') is null, '48 h) nothing new since: no message');
end $$;

rollback;
