-- ============ Background workers on a schedule (docs/improvement-plan.md, R1) ============
-- booking-emails, telegram-notify and esim-orders were started only by the
-- site (kickNotifications, kickTelegramNotifications, kickChatNotifications,
-- kickEsimWorker in src/lib/): with nobody on the site, an email, a Telegram
-- message or a paid eSIM order waited. Now pg_cron asks every minute, as it
-- does for contest-emails (contest_emails_kick, 0008_cc_contests_admin_emails.sql):
-- when a queue has work, a *_kick() function calls the edge function through
-- pg_net with the settings' cron_secret in x-cron-secret. The functions already
-- take that header as a trusted run and set *_settings.last_run_at
-- (*_mark_run). The site's calls stay: they deliver at once, the schedule is
-- the safety net.
--
-- 1) function_url: the rows were seeded with the first (Lovable) project's
--    address, kjerylrrcryvcqzlcpac; the project is uetrlqujkjnmpfklrlwm
--    (supabase/config.toml). Only rows with the old address change, so an
--    address set by hand stays. telegram_settings.function_url was never
--    seeded (20261118120000_cc_telegram_trip_reminder.sql): an empty one gets
--    the address of telegram-notify.
-- 2) booking_emails_kick(), telegram_notify_kick(), esim_worker_kick():
--    service role only; 'idle' — nothing to do, 'not_configured' — work waits
--    but there is no function_url or no pg_net, 'sent' — the request is queued.
-- 3) pg_cron, every minute, where pg_cron and pg_net are installed (not on
--    the e2e and SQL-test databases).
-- 4) contest_email_settings.last_run_at, set by contest-emails on each run
--    (contest_emails_mark_run), like the other workers.
-- Running the file again changes nothing.

-- ---------- 1) the functions' addresses ----------
-- A function so that the SQL test can check which rows change.
create or replace function public._worker_urls_fix()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _n integer;
  _total integer := 0;
begin
  update public.contest_email_settings
  set function_url = replace(function_url, 'kjerylrrcryvcqzlcpac', 'uetrlqujkjnmpfklrlwm')
  where function_url like '%kjerylrrcryvcqzlcpac%';
  get diagnostics _n = row_count;
  _total := _total + _n;

  update public.booking_email_settings
  set function_url = replace(function_url, 'kjerylrrcryvcqzlcpac', 'uetrlqujkjnmpfklrlwm'), updated_at = now()
  where function_url like '%kjerylrrcryvcqzlcpac%';
  get diagnostics _n = row_count;
  _total := _total + _n;

  update public.esim_settings
  set function_url = replace(function_url, 'kjerylrrcryvcqzlcpac', 'uetrlqujkjnmpfklrlwm'), updated_at = now()
  where function_url like '%kjerylrrcryvcqzlcpac%';
  get diagnostics _n = row_count;
  _total := _total + _n;

  update public.telegram_settings
  set function_url = replace(function_url, 'kjerylrrcryvcqzlcpac', 'uetrlqujkjnmpfklrlwm'), updated_at = now()
  where function_url like '%kjerylrrcryvcqzlcpac%';
  get diagnostics _n = row_count;
  _total := _total + _n;

  update public.telegram_settings
  set function_url = 'https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/telegram-notify', updated_at = now()
  where coalesce(btrim(function_url), '') = '';
  get diagnostics _n = row_count;
  return _total + _n;
end
$$;
revoke all on function public._worker_urls_fix() from public, anon, authenticated;
grant execute on function public._worker_urls_fix() to service_role;

select public._worker_urls_fix();

-- ---------- 2) the kicks ----------
-- pg_net's request runs in the background; the timeout only bounds how long it
-- waits for the answer. A trusted run answers when it is done (up to ~50 s of
-- *_TIME_BUDGET_MS), so the timeout is longer than a run.

-- booking-emails: an email waits, or one has been «sending» for 15 minutes
-- (booking_emails_claim puts it back).
create or replace function public.booking_emails_kick()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.booking_email_settings%rowtype;
begin
  if not exists (
    select 1 from public.booking_emails m
    where m.status = 'pending'
       or (m.status = 'sending' and m.locked_at < now() - interval '15 minutes')
  ) then
    return 'idle';
  end if;
  select * into _s from public.booking_email_settings where id;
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

-- telegram-notify: the four queues it sends (bookings, friends and trips,
-- the shop, the chats) and the trash's files it removes (storage_purge, the
-- files trash_files_claim still takes: fewer than 5 attempts).
create or replace function public.telegram_notify_kick()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.telegram_settings%rowtype;
begin
  if not (
    exists (select 1 from public.telegram_notifications m
      where m.status = 'pending' or (m.status = 'sending' and m.locked_at < now() - interval '15 minutes'))
    or exists (select 1 from public.telegram_social_notifications m
      where m.status = 'pending' or (m.status = 'sending' and m.locked_at < now() - interval '15 minutes'))
    or exists (select 1 from public.telegram_shop_notifications m
      where m.status = 'pending' or (m.status = 'sending' and m.locked_at < now() - interval '15 minutes'))
    or exists (select 1 from public.telegram_chat_notifications m
      where m.status = 'pending' or (m.status = 'sending' and m.locked_at < now() - interval '15 minutes'))
    or exists (select 1 from public.storage_purge f where f.attempts < 5)
  ) then
    return 'idle';
  end if;
  select * into _s from public.telegram_settings where id;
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

-- esim-orders: the orders esim_claim_orders would take (paid ones to send,
-- sent ones to read; none while the worker is paused), and the outbox — its
-- emails go even while paused (esim_pause queues the admins' alert). The
-- catalogue and the balance do not start a run: they follow the next one.
create or replace function public.esim_worker_kick()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.esim_settings%rowtype;
begin
  select * into _s from public.esim_settings where id;
  if not (
    (_s.paused_reason is null and exists (
      select 1 from public.esim_orders o
      where o.status in ('paid', 'sent') and o.next_attempt_at <= now()
        and (o.locked_until is null or o.locked_until < now())))
    or exists (select 1 from public.esim_emails m
      where m.status = 'pending' or (m.status = 'sending' and m.locked_at < now() - interval '15 minutes'))
  ) then
    return 'idle';
  end if;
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

revoke all on function public.booking_emails_kick() from public, anon, authenticated;
revoke all on function public.telegram_notify_kick() from public, anon, authenticated;
revoke all on function public.esim_worker_kick() from public, anon, authenticated;
grant execute on function public.booking_emails_kick() to service_role;
grant execute on function public.telegram_notify_kick() to service_role;
grant execute on function public.esim_worker_kick() to service_role;

-- ---------- 3) the schedule ----------
do $$
declare
  _job text;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
    and exists (select 1 from pg_extension where extname = 'pg_net') then
    foreach _job in array array['booking-emails-kick', 'telegram-notify-kick', 'esim-worker-kick'] loop
      execute 'select cron.unschedule(jobid) from cron.job where jobname = $1' using _job;
    end loop;
    execute $cron$ select cron.schedule('booking-emails-kick', '* * * * *', 'select public.booking_emails_kick()') $cron$;
    execute $cron$ select cron.schedule('telegram-notify-kick', '* * * * *', 'select public.telegram_notify_kick()') $cron$;
    execute $cron$ select cron.schedule('esim-worker-kick', '* * * * *', 'select public.esim_worker_kick()') $cron$;
  else
    raise notice 'pg_cron or pg_net is not installed: the workers run only when the site starts them (docs/deploy.md)';
  end if;
end
$$;

-- ---------- 4) contest-emails: the time of the last run ----------
alter table public.contest_email_settings add column if not exists last_run_at timestamptz;

create or replace function public.contest_emails_mark_run()
returns void
language sql
security definer
set search_path = public
as $$
  update public.contest_email_settings set last_run_at = now() where id
$$;
revoke all on function public.contest_emails_mark_run() from public, anon, authenticated;
grant execute on function public.contest_emails_mark_run() to service_role;
