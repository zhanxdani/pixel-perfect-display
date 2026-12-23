-- Tests for the background workers' schedule —
-- supabase/migrations/20261129180000_cc_worker_schedule.sql (docs/deploy.md,
-- «Функции Supabase»; docs/improvement-plan.md, R1).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_worker_schedule_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one):
-- there is no pg_cron and no pg_net there, so a kick with work to do answers
-- 'not_configured' and the schedule is not created. One transaction, rolled
-- back at the end. Each check prints «PASS …».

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

-- A kick as the service role (pg_cron runs it as the job's owner; the
-- function is the service role's only).
create function pg_temp.kick(_fn text) returns text language plpgsql as $$
declare
  _r text;
begin
  perform pg_temp.act_as(null, 'service_role');
  execute format('select public.%I()', _fn) into _r;
  perform pg_temp.owner();
  return _r;
end $$;

create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7c000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;

-- ---------- 0) the migration ----------
select pg_temp.check(not exists (select 1 from pg_extension where extname in ('pg_cron', 'pg_net')),
  '0) the test database has neither pg_cron nor pg_net (the schedule block is skipped)');
select pg_temp.check(
  (select function_url from public.contest_email_settings where id)
    = 'https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/contest-emails'
  and (select function_url from public.booking_email_settings where id)
    = 'https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/booking-emails'
  and (select function_url from public.esim_settings where id)
    = 'https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/esim-orders'
  and (select function_url from public.telegram_settings where id)
    = 'https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/telegram-notify',
  '0) every function_url points to the current project');
select pg_temp.check(exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'contest_email_settings' and column_name = 'last_run_at'),
  '0) contest_email_settings.last_run_at');

-- ---------- 1) rights: the service role only ----------
select pg_temp.check(
  not has_function_privilege('anon', 'public.' || f || '()', 'execute')
  and not has_function_privilege('authenticated', 'public.' || f || '()', 'execute')
  and has_function_privilege('service_role', 'public.' || f || '()', 'execute'),
  '1) ' || f || ': the service role only')
from unnest(array['booking_emails_kick', 'telegram_notify_kick', 'esim_worker_kick',
  'contest_emails_mark_run', '_worker_urls_fix']) f;

select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of('select public.' || f || '()') like 'permission denied%',
  '1) a signed-in visitor cannot run ' || f)
from unnest(array['booking_emails_kick', 'telegram_notify_kick', 'esim_worker_kick']) f;
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.error_of('select public.' || f || '()') like 'permission denied%',
  '1) a guest cannot run ' || f)
from unnest(array['booking_emails_kick', 'telegram_notify_kick', 'esim_worker_kick']) f;
select pg_temp.owner();

-- ---------- 2) empty queues: idle ----------
delete from public.booking_emails where true;
delete from public.telegram_notifications where true;
delete from public.telegram_social_notifications where true;
delete from public.telegram_shop_notifications where true;
delete from public.telegram_chat_notifications where true;
delete from public.storage_purge where true;
delete from public.esim_emails where true;
delete from public.esim_orders where true;

select pg_temp.check(pg_temp.kick(f) = 'idle', '2) ' || f || ' with nothing to do: idle')
from unnest(array['booking_emails_kick', 'telegram_notify_kick', 'esim_worker_kick']) f;

-- ---------- 3) booking-emails ----------
-- A tourist books a tour: the organizer's email is queued.
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  (pg_temp.u(1), 'ws-tourist@test.kg', '{"name": "Aigul"}', now()),
  (pg_temp.u(2), 'ws-org@test.kg', '{"initial_mode": "organizer", "name": "Нурлан"}', now());
insert into public.organizer_profiles (id, user_id, display_name, phone) values
  (pg_temp.u(12), pg_temp.u(2), 'Нурлан', '+996 555 000 222');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status, published_at, max_participants) values
  (pg_temp.u(22), pg_temp.u(12), 'ws-tour', 'Поход', 2500, 'published', now(), 12);
select pg_temp.act_as(pg_temp.u(1));
select public.create_booking(pg_temp.u(22), 'Aigul', '+996 700 111 222', 'ws-contact@test.kg',
  (now() at time zone 'Asia/Bishkek')::date + 10, 2, null);
select pg_temp.owner();

select pg_temp.check(exists (select 1 from public.booking_emails where status = 'pending'),
  '3) the booking queued an email');
select pg_temp.check(pg_temp.kick('booking_emails_kick') = 'not_configured',
  '3) booking_emails_kick with an email waiting and no pg_net: not_configured, no error');
update public.booking_email_settings set function_url = null where id;
select pg_temp.check(pg_temp.kick('booking_emails_kick') = 'not_configured',
  '3) …and without function_url: not_configured');

-- «sending» is work only when it is stuck (15 minutes): booking_emails_claim takes it back.
update public.booking_emails set status = 'sending', locked_at = now() where status = 'pending';
select pg_temp.check(pg_temp.kick('booking_emails_kick') = 'idle', '3) an email being sent now: idle');
update public.booking_emails set locked_at = now() - interval '16 minutes' where status = 'sending';
select pg_temp.check(pg_temp.kick('booking_emails_kick') = 'not_configured',
  '3) an email stuck in sending for 16 minutes: work');
update public.booking_emails set status = 'sent', sent_at = now(), locked_at = null where status = 'sending';
select pg_temp.check(pg_temp.kick('booking_emails_kick') = 'idle', '3) everything sent: idle');
update public.booking_emails set status = 'failed' where status = 'sent';
select pg_temp.check(pg_temp.kick('booking_emails_kick') = 'idle', '3) failed emails are not work');

-- ---------- 4) telegram-notify: each queue and the trash's files ----------
-- The booking above queued nothing for Telegram (no linked accounts).
select pg_temp.check(pg_temp.kick('telegram_notify_kick') = 'idle', '4) telegram_notify_kick: idle');

insert into public.telegram_notifications (dedupe_key, kind, chat_id) values ('ws:test', 'test', 990101);
select pg_temp.check(pg_temp.kick('telegram_notify_kick') = 'not_configured',
  '4) a booking notification waits: not_configured (no pg_net)');
delete from public.telegram_notifications where dedupe_key = 'ws:test';

insert into public.telegram_social_notifications (dedupe_key, kind, chat_id) values ('ws:social', 'friend_request', 990101);
select pg_temp.check(pg_temp.kick('telegram_notify_kick') = 'not_configured',
  '4) a friends'' notification waits: work');
update public.telegram_social_notifications set status = 'sending', locked_at = now() where dedupe_key = 'ws:social';
select pg_temp.check(pg_temp.kick('telegram_notify_kick') = 'idle', '4) …being sent now: idle');
delete from public.telegram_social_notifications where dedupe_key = 'ws:social';

insert into public.telegram_shop_notifications (dedupe_key, kind, chat_id) values ('ws:shop', 'shop_request_new', 990101);
select pg_temp.check(pg_temp.kick('telegram_notify_kick') = 'not_configured',
  '4) a shop notification waits: work');
delete from public.telegram_shop_notifications where dedupe_key = 'ws:shop';

insert into public.telegram_chat_notifications (dedupe_key, kind, chat_id) values ('ws:chat', 'chat_message', 990101);
select pg_temp.check(pg_temp.kick('telegram_notify_kick') = 'not_configured',
  '4) a chat notification waits: work');
update public.telegram_chat_notifications set status = 'sending', locked_at = now() - interval '16 minutes'
where dedupe_key = 'ws:chat';
select pg_temp.check(pg_temp.kick('telegram_notify_kick') = 'not_configured',
  '4) …stuck in sending for 16 minutes: work');
delete from public.telegram_chat_notifications where dedupe_key = 'ws:chat';

insert into public.storage_purge (bucket, path) values ('tour-media', 'ws/one.jpg');
select pg_temp.check(pg_temp.kick('telegram_notify_kick') = 'not_configured',
  '4) a trash file to remove: work');
update public.storage_purge set attempts = 5, next_attempt_at = now() + interval '1 minute' where path = 'ws/one.jpg';
select pg_temp.check(pg_temp.kick('telegram_notify_kick') = 'idle',
  '4) a file whose next attempt is not due yet: idle');
update public.storage_purge set next_attempt_at = now() where path = 'ws/one.jpg';
select pg_temp.check(pg_temp.kick('telegram_notify_kick') = 'not_configured',
  '4) …due, whatever the number of attempts: work');

-- ---------- 5) esim-orders: due orders unless paused, the outbox always ----------
insert into public.esim_packages (id, code, name, destination_code, data_allowance_type, cost_usd, currency, is_available)
values (pg_temp.u(31), 'WS-1GB', 'WS 1 GB', 'KG', 'fixed', 1, 'USD', true);
insert into public.esim_orders (id, client_request_id, package_id, package, price_usd, cost_usd, status, next_attempt_at)
values (pg_temp.u(41), 'ws-order-1', pg_temp.u(31), '{}', 2, 1, 'paid', now() + interval '5 minutes');
select pg_temp.check(pg_temp.kick('esim_worker_kick') = 'idle', '5) a paid order not due yet: idle');

insert into public.esim_orders (id, client_request_id, package_id, package, price_usd, cost_usd, status,
  next_attempt_at, locked_until)
values (pg_temp.u(42), 'ws-order-2', pg_temp.u(31), '{}', 2, 1, 'sent', now() - interval '1 minute',
  now() + interval '1 minute');
select pg_temp.check(pg_temp.kick('esim_worker_kick') = 'idle', '5) a due order a run holds now: idle');

insert into public.esim_orders (id, client_request_id, package_id, package, price_usd, cost_usd, status, next_attempt_at)
values (pg_temp.u(43), 'ws-order-3', pg_temp.u(31), '{}', 2, 1, 'awaiting_payment', now() - interval '1 minute');
select pg_temp.check(pg_temp.kick('esim_worker_kick') = 'idle', '5) an unpaid order is not the worker''s: idle');

insert into public.esim_orders (id, client_request_id, package_id, package, price_usd, cost_usd, status, next_attempt_at)
values (pg_temp.u(44), 'ws-order-4', pg_temp.u(31), '{}', 2, 1, 'paid', now() - interval '1 minute');
select pg_temp.check(pg_temp.kick('esim_worker_kick') = 'not_configured',
  '5) a paid order due: not_configured (no pg_net)');

update public.esim_settings set paused_reason = 'unauthorized', paused_at = now() where id;
select pg_temp.check(pg_temp.kick('esim_worker_kick') = 'idle', '5) …while the worker is paused: idle');
insert into public.esim_emails (dedupe_key, kind, to_email) values ('ws:paused', 'admin_paused', 'ws-admin@test.kg');
select pg_temp.check(pg_temp.kick('esim_worker_kick') = 'not_configured',
  '5) the admins'' alert email goes even while paused');
update public.esim_settings set paused_reason = null, paused_at = null where id;

-- ---------- 6) the addresses: only the old project's change ----------
update public.contest_email_settings
set function_url = 'https://kjerylrrcryvcqzlcpac.supabase.co/functions/v1/contest-emails' where id;
update public.esim_settings
set function_url = 'https://kjerylrrcryvcqzlcpac.supabase.co/functions/v1/esim-orders' where id;
update public.booking_email_settings
set function_url = 'https://worker.example.test/functions/v1/booking-emails' where id;
update public.telegram_settings set function_url = null where id;

select pg_temp.check(public._worker_urls_fix() = 3, '6) three rows changed');
select pg_temp.check((select function_url from public.contest_email_settings where id)
    = 'https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/contest-emails',
  '6) the old address of contest-emails is replaced');
select pg_temp.check((select function_url from public.esim_settings where id)
    = 'https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/esim-orders',
  '6) the old address of esim-orders is replaced');
select pg_temp.check((select function_url from public.booking_email_settings where id)
    = 'https://worker.example.test/functions/v1/booking-emails',
  '6) an address set by hand stays');
select pg_temp.check((select function_url from public.telegram_settings where id)
    = 'https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/telegram-notify',
  '6) an empty telegram_settings.function_url gets telegram-notify');
select pg_temp.check(public._worker_urls_fix() = 0, '6) a second run changes nothing');

-- ---------- 7) contest-emails marks its runs ----------
update public.contest_email_settings set last_run_at = null where id;
select pg_temp.act_as(null, 'service_role');
select public.contest_emails_mark_run();
select pg_temp.owner();
select pg_temp.check((select last_run_at > now() - interval '1 minute' from public.contest_email_settings where id),
  '7) contest_emails_mark_run sets last_run_at');

rollback;
