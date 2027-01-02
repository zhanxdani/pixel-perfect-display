-- Tests for the «System health» dashboard of /admin/health:
-- supabase/migrations/20261130140000_cc_admin_health.sql (docs/health.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_admin_health_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

create function pg_temp.act_as(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', 'authenticated')::text end, true);
end $$;

create function pg_temp.act_as_anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.act_as_system() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if _ok is distinct from true then
    raise exception 'FAIL: %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.check_error(_sql text, _expected text, _name text) returns void
language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    if position(lower(_expected) in lower(sqlerrm)) = 0 then
      raise exception 'FAIL: % — unexpected error: %', _name, sqlerrm;
    end if;
    raise notice 'PASS % (%)', _name, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % — no error, expected «%»', _name, _expected;
end $$;

create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('a1e00000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;

-- The answer an admin gets, kept for the checks below.
create temp table health (h jsonb) on commit drop;
grant all on health to authenticated;

create function pg_temp.queue(_key text) returns jsonb language sql as $$
  select q from health, jsonb_array_elements(h -> 'queues') q where q ->> 'key' = _key
$$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  (pg_temp.u(1), 'health-admin@test.kg', '{"name": "Админ"}', now()),
  (pg_temp.u(2), 'health-moderator@test.kg', '{"name": "Модератор"}', now()),
  (pg_temp.u(3), 'health-tourist@test.kg', '{"name": "Турист"}', now());
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id = pg_temp.u(2);

-- The eSIM outbox: one queue with known numbers (no foreign keys to build).
delete from public.esim_emails;
insert into public.esim_emails (dedupe_key, kind, to_email, status, attempts, last_error, locked_at, created_at, failed_at) values
  -- the oldest pending: 20 minutes
  ('h:p1', 'admin_paused', 'a@test.kg', 'pending', 0, null, null, now() - interval '20 minutes', null),
  -- a retry with an error, 3 minutes old
  ('h:p2', 'admin_paused', 'a@test.kg', 'pending', 2, 'resend 500', null, now() - interval '3 minutes', null),
  -- sending, stuck for 20 minutes
  ('h:s1', 'admin_paused', 'a@test.kg', 'sending', 1, null, now() - interval '20 minutes', now() - interval '25 minutes', null),
  -- sending, just claimed
  ('h:s2', 'admin_paused', 'a@test.kg', 'sending', 1, null, now(), now() - interval '1 minute', null),
  -- created 2 hours ago, failed 10 minutes ago (failed_at, R3): in the last hour
  ('h:f1', 'admin_paused', 'a@test.kg', 'failed', 5, 'resend 422: bad address', null, now() - interval '2 hours', now() - interval '10 minutes'),
  -- failed 5 hours ago
  ('h:f2', 'admin_paused', 'a@test.kg', 'failed', 5, 'old error', null, now() - interval '6 hours', now() - interval '5 hours'),
  -- failed 3 days ago: not in the 24 hours
  ('h:f3', 'admin_paused', 'a@test.kg', 'failed', 5, 'older error', null, now() - interval '3 days', now() - interval '3 days'),
  -- failed before R3's trigger, no failed_at: counted by created_at, 3 hours ago
  ('h:f4', 'admin_paused', 'a@test.kg', 'failed', 5, 'legacy error', null, now() - interval '3 hours', null),
  -- sent: never counted
  ('h:ok', 'admin_paused', 'a@test.kg', 'sent', 1, null, null, now() - interval '2 minutes', null);

-- Telegram: a person who blocked the bot 5 minutes ago and a chat that is gone
-- are not failures (20261201161000_cc_ops_noise.sql, HA-0046); a real failure
-- 2 hours ago is.
delete from public.telegram_notifications;
insert into public.telegram_notifications (dedupe_key, kind, chat_id, status, attempts, last_error, created_at, failed_at) values
  ('h:t-blocked', 'test', 1, 'failed', 1, '403 Forbidden: bot was blocked by the user', now() - interval '6 minutes', now() - interval '5 minutes'),
  ('h:t-gone', 'test', 1, 'failed', 1, '400 Bad Request: chat not found', now() - interval '3 hours', null),
  ('h:t-real', 'test', 1, 'failed', 5, '400 Bad Request: message is too long', now() - interval '3 hours', now() - interval '2 hours');

-- Notices to phones and browsers (HA-0123), counted as ops_check counts them.
delete from public.push_notifications;
update public.push_settings set apns_configured = true, last_run_at = now() - interval '1 minute' where id;
insert into public.push_notifications (user_id, kind, dedupe_key, status, attempts, last_error, locked_at, created_at, failed_at) values
  -- waits for 20 minutes
  (pg_temp.u(3), 'test', 'h:n-wait', 'pending', 0, null, null, now() - interval '20 minutes', null),
  -- tried three times, the next try is in 8 minutes: does not wait yet
  (pg_temp.u(3), 'test', 'h:n-retry', 'pending', 3, 'apns 503', now() - interval '1 minute', now() - interval '1 hour', null),
  -- for a browser, and the site has no keys for browsers; the newest error
  (pg_temp.u(3), 'test', 'h:n-keys', 'pending', 1, 'no VAPID keys', null, now() - interval '30 minutes', null),
  -- the same after the fifth try: push_notifications_mark gives it up
  (pg_temp.u(3), 'test', 'h:n-keys-lost', 'failed', 5, 'no VAPID keys', null, now() - interval '50 minutes', now() - interval '20 minutes'),
  -- the phone is gone: nobody to tell, not a failure
  (pg_temp.u(3), 'test', 'h:n-gone', 'failed', 1, 'no devices left', null, now() - interval '20 minutes', now() - interval '5 minutes'),
  -- a real failure 2 hours ago
  (pg_temp.u(3), 'test', 'h:n-failed', 'failed', 5, 'apns 403 InvalidProviderToken', null, now() - interval '3 hours', now() - interval '2 hours');

update public.esim_settings set paused_at = now() - interval '1 hour', paused_reason = 'TransitPay 401',
  last_run_at = now() - interval '30 minutes'
where id;
update public.booking_email_settings set last_run_at = now() - interval '2 minutes' where id;

-- The error log: A — three times today, new; B — today and 3 days ago, not new;
-- C — 30 hours ago only, outside the day.
delete from public.app_errors;
-- A is a signed-in user's; G — a guest's, a minute ago (HA-0041).
insert into public.app_errors (source, fingerprint, message, path, created_at, user_id) values
  ('client', 'fp-a', 'TypeError: a', '/tours', now() - interval '1 minute', pg_temp.u(3)),
  ('client', 'fp-a', 'TypeError: a', '/tours', now() - interval '2 hours', pg_temp.u(3)),
  ('client', 'fp-a', 'TypeError: a (latest)', '/tours/x', now() - interval '30 seconds', pg_temp.u(3)),
  ('ssr', 'fp-b', 'Error: b', '/', now() - interval '5 hours', null),
  ('ssr', 'fp-b', 'Error: b', '/', now() - interval '3 days', null),
  ('client', 'fp-c', 'Error: c', '/', now() - interval '30 hours', null),
  ('client', 'fp-g', 'Позвоните нам', '/', now() - interval '1 minute', null);

-- ---------- 1) who may ask ----------
select pg_temp.act_as_anon();
select pg_temp.check_error('select public.admin_health()', 'permission denied', '1) a guest cannot call it');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error('select public.admin_health()', 'admin_only', '1) a signed-in user gets admin_only');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error('select public.admin_health()', 'admin_only', '1) a moderator gets admin_only');

select pg_temp.act_as(pg_temp.u(1));
insert into health select public.admin_health();
select pg_temp.act_as_system();

select pg_temp.check(
  (select h ?& array['generated_at', 'migrations', 'queues', 'workers', 'cron', 'errors', 'alerts'] from health),
  '1) an admin gets every block');

-- ---------- 2) the queues ----------
select pg_temp.check(
  (select array_agg(q ->> 'key' order by ord) from health, jsonb_array_elements(h -> 'queues') with ordinality a(q, ord))
    = array['booking_emails', 'telegram_notifications', 'telegram_social_notifications',
      'telegram_shop_notifications', 'telegram_chat_notifications', 'esim_emails', 'contest_emails',
      'push_notifications'],
  '2) eight queues in a fixed order, those ops_check looks after');
select pg_temp.check(
  (select array_agg(distinct q ->> 'worker') from health, jsonb_array_elements(h -> 'queues') q)
    = array['booking', 'contest', 'esim', 'push', 'telegram'],
  '2) each queue names its worker');
select pg_temp.check((pg_temp.queue('esim_emails') ->> 'pending')::int = 2, '2) pending');
select pg_temp.check((pg_temp.queue('esim_emails') ->> 'sending')::int = 2, '2) sending');
select pg_temp.check((pg_temp.queue('esim_emails') ->> 'stuck')::int = 1, '2) sending for 15 minutes is stuck');
select pg_temp.check((pg_temp.queue('esim_emails') ->> 'failed_24h')::int = 3,
  '2) failed in 24 hours by failed_at, a row without it by created_at, not older');
select pg_temp.check((pg_temp.queue('esim_emails') ->> 'failed_1h')::int = 1,
  '2) failed in the last hour: by failed_at, not created_at');
select pg_temp.check((pg_temp.queue('telegram_notifications') ->> 'failed_1h')::int = 0
  and (pg_temp.queue('telegram_notifications') ->> 'failed_24h')::int = 1
  and pg_temp.queue('telegram_notifications') ->> 'last_error' = '400 Bad Request: message is too long',
  '2) Telegram: a blocked bot and a chat that is gone are not failures, a real one is');
select pg_temp.check((pg_temp.queue('esim_emails') ->> 'oldest_pending_sec')::int between 1195 and 1260,
  '2) the age of the oldest pending row');
select pg_temp.check(pg_temp.queue('esim_emails') ->> 'last_error' = 'resend 500',
  '2) the latest error (a pending retry is newer than the failed row)');
select pg_temp.check(
  (pg_temp.queue('booking_emails') ->> 'pending')::int = 0
    and pg_temp.queue('booking_emails') -> 'oldest_pending_sec' = 'null'::jsonb
    and pg_temp.queue('booking_emails') -> 'last_error' = 'null'::jsonb,
  '2) an empty queue: zeros and nulls');

select pg_temp.check((pg_temp.queue('push_notifications') ->> 'pending')::int = 2
  and (pg_temp.queue('push_notifications') ->> 'no_key')::int = 2,
  '2) notices: those that cannot go without a key, waiting or given up, are counted apart');
select pg_temp.check((pg_temp.queue('push_notifications') ->> 'oldest_pending_sec')::int between 1195 and 1260,
  '2) notices: a retry waits from the moment it is due');
select pg_temp.check((pg_temp.queue('push_notifications') ->> 'failed_1h')::int = 0
  and (pg_temp.queue('push_notifications') ->> 'failed_24h')::int = 1,
  '2) notices: a phone that is gone is not a failure, a refused key is');
select pg_temp.check(pg_temp.queue('push_notifications') ->> 'last_error' in ('apns 503', 'apns 403 InvalidProviderToken'),
  '2) notices: the latest error is not the missing keys');
delete from public.push_notifications where dedupe_key not in ('h:n-wait', 'h:n-retry');
update public.push_notifications set status = 'sent' where dedupe_key = 'h:n-wait';
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select (q ->> 'pending')::int = 1 and q -> 'oldest_pending_sec' = 'null'::jsonb
   from jsonb_array_elements(public.admin_health() -> 'queues') q where q ->> 'key' = 'push_notifications'),
  '2) notices: one whose next try is not due yet does not wait');
select pg_temp.act_as_system();
update public.push_notifications set status = 'pending' where dedupe_key = 'h:n-wait';
-- Before the first key is set the worker takes nothing: no alarm, no red card.
update public.push_settings set apns_configured = false, fcm_configured = false where id;
delete from public.push_notifications where dedupe_key <> 'h:n-wait';
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select (q ->> 'pending')::int = 0 and (q ->> 'no_key')::int = 1 and q -> 'oldest_pending_sec' = 'null'::jsonb
   from jsonb_array_elements(public.admin_health() -> 'queues') q where q ->> 'key' = 'push_notifications'),
  '2) notices: before the first key they wait for it');
select pg_temp.act_as_system();

-- A long error is cut to 300 characters.
update public.esim_emails set last_error = repeat('x', 500), failed_at = now() where dedupe_key = 'h:f1';
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  char_length(
    (select q ->> 'last_error' from jsonb_array_elements(public.admin_health() -> 'queues') q
     where q ->> 'key' = 'esim_emails')) = 300,
  '2) last_error is cut to 300 characters');
select pg_temp.act_as_system();

-- ---------- 3) the workers ----------
select pg_temp.check(
  (select h -> 'workers' ?& array['booking', 'telegram', 'esim', 'contest', 'push'] from health),
  '3) five workers');
select pg_temp.check(
  (select (h #>> '{workers,push,last_run_at}')::timestamptz between now() - interval '2 minutes' and now() from health),
  '3) push-notify: last_run_at');
select pg_temp.check(
  (select (h #>> '{workers,booking,last_run_at}')::timestamptz > now() - interval '3 minutes' from health),
  '3) last_run_at');
select pg_temp.check(
  (select h #>> '{workers,esim,paused_reason}' = 'TransitPay 401'
      and (h #>> '{workers,esim,paused_at}') is not null from health),
  '3) the eSIM pause');
select pg_temp.check(
  (select (h #>> '{workers,esim,waiting_orders}')::int = 0 from health),
  '3) no eSIM orders wait');

-- ---------- 4) the migrations ----------
select pg_temp.check(
  (select h #>> '{migrations,name}' = (select max(name) from public.cc_migration_marks)
      and h #>> '{migrations,name}' >= '20261130140000_cc_admin_health'
      and (h #>> '{migrations,count}')::int = (select count(*) from public.cc_migration_marks)
    from health),
  '4) the latest mark and the count');

-- ---------- 5) pg_cron ----------
select pg_temp.check(
  (select case
    when exists (select 1 from pg_extension where extname = 'pg_cron') then jsonb_typeof(h -> 'cron') = 'object'
    else h -> 'cron' = 'null'::jsonb end from health),
  '5) cron: null without pg_cron');

-- ---------- 6) the error log ----------
select pg_temp.check((select (h #>> '{errors,total_24h}')::int = 5 from health), '6) five errors in 24 hours');
select pg_temp.check((select (h #>> '{errors,last_10m}')::int = 2 and (h #>> '{errors,guests_24h}')::int = 1 from health),
  '6) two in 10 minutes without the guest''s row, which is counted apart');
select pg_temp.check(
  (select (e ->> 'guest')::boolean from health, jsonb_array_elements(h #> '{errors,top}') e where e ->> 'fingerprint' = 'fp-g')
  and (select not bool_or((e ->> 'guest')::boolean) from health, jsonb_array_elements(h #> '{errors,top}') e
       where e ->> 'fingerprint' <> 'fp-g'),
  '6) an error only guests reported is marked guest');
select pg_temp.check(
  (select array_agg(e ->> 'fingerprint' order by ord)
     from health, jsonb_array_elements(h #> '{errors,top}') with ordinality a(e, ord)) = array['fp-a', 'fp-g', 'fp-b'],
  '6) the top by count, the older C left out');
select pg_temp.check(
  (select e ->> 'message' = 'TypeError: a (latest)' and e ->> 'path' = '/tours/x' and (e ->> 'count')::int = 3
     and (e ->> 'is_new')::boolean
   from health, jsonb_array_elements(h #> '{errors,top}') e where e ->> 'fingerprint' = 'fp-a'),
  '6) the latest message and path; A is new');
select pg_temp.check(
  (select not (e ->> 'is_new')::boolean and e ->> 'source' = 'ssr'
   from health, jsonb_array_elements(h #> '{errors,top}') e where e ->> 'fingerprint' = 'fp-b'),
  '6) B was seen 3 days ago: not new');
select pg_temp.check(
  (select jsonb_array_length(h #> '{errors,hourly}') = 24
      and (select sum((x ->> 'count')::int) from jsonb_array_elements(h #> '{errors,hourly}') x) = 5
    from health),
  '6) 24 hours, the counts add up');

-- ---------- 7) the alerts (R3) ----------
-- ops_alert_state (20261130120000_cc_ops_alerts.sql): every row, by rule.
delete from public.ops_alert_state;
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.admin_health() -> 'alerts' = '[]'::jsonb, '7) no rule has fired: an empty list');
select pg_temp.act_as_system();

insert into public.ops_alert_state (rule, active, announced, since, last_sent_at, last_value) values
  ('queue_stuck:booking_emails', true, true, now() - interval '20 minutes', now() - interval '20 minutes',
    '{"kind": "queue_stuck", "queue": "booking_emails", "pending": 2, "minutes": 20}'),
  ('errors_spike', false, false, null, now() - interval '2 hours', '{"kind": "errors_spike", "count": 31}');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select array_agg(a ->> 'rule' order by ord)
     from jsonb_array_elements(public.admin_health() -> 'alerts') with ordinality x(a, ord))
    = array['errors_spike', 'queue_stuck:booking_emails'],
  '7) ops_alert_state: every row, by rule');
select pg_temp.check(
  (select (a ->> 'active')::boolean and a ? 'since' and a #>> '{last_value,queue}' = 'booking_emails'
   from jsonb_array_elements(public.admin_health() -> 'alerts') a
   where a ->> 'rule' = 'queue_stuck:booking_emails'),
  '7) a row as it is: active, since, last_value');
select pg_temp.act_as_system();

-- A database without R3 (the page is deployed before migrations): null.
drop table public.ops_alert_state cascade;
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.admin_health() -> 'alerts' = 'null'::jsonb, '7) no ops_alert_state: null');
select pg_temp.act_as_system();

rollback;
