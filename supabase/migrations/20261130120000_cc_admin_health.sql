-- ============ The «System health» dashboard: /admin/health ============
-- docs/health.md, docs/improvement-plan.md (A1).
--
-- admin_health() — administrators only (assert_admin). One jsonb with what
-- roadmap.md used to check with SQL queries:
--
--   generated_at — the database's now(): ages are counted from it, not from
--                  the browser's clock;
--   migrations   — the latest mark of cc_migration_marks (R5) and how many;
--   queues       — the seven outboxes of emails and messages: pending,
--                  sending (and how many of them are stuck for 15 minutes),
--                  failed in 24 hours and in the last hour (by created_at:
--                  the rows keep no time of failure), the age of the oldest
--                  pending row, the latest last_error and its time;
--   workers      — last_run_at of the four workers (booking-emails,
--                  telegram-notify, esim-orders, contest-emails); for eSIM
--                  also the pause (paused_at, paused_reason) and the orders
--                  waiting for the worker;
--   cron         — the pg_cron jobs and their latest run from
--                  cron.job_run_details (its last 1000 runs); null when
--                  pg_cron is missing (e2e, SQL tests) or its tables cannot
--                  be read;
--   errors       — app_errors (R2) of the last 24 hours: the total, the last
--                  10 minutes, the top 10 fingerprints (count, latest message,
--                  path, time, whether it is new — absent for the 7 days
--                  before) and the count per hour;
--   alerts       — the rows of ops_alert_state (R3); null until it exists.
--
-- Indexes on failed rows: the outboxes keep what they sent, and the page asks
-- every 30 seconds — failed rows are read through a partial index, like the
-- pending and sending ones.
--
-- Reads only. Running it again changes nothing.

create index if not exists booking_emails_failed_idx
  on public.booking_emails (created_at) where status = 'failed';
create index if not exists telegram_notifications_failed_idx
  on public.telegram_notifications (created_at) where status = 'failed';
create index if not exists telegram_social_notifications_failed_idx
  on public.telegram_social_notifications (created_at) where status = 'failed';
create index if not exists telegram_shop_notifications_failed_idx
  on public.telegram_shop_notifications (created_at) where status = 'failed';
create index if not exists telegram_chat_notifications_failed_idx
  on public.telegram_chat_notifications (created_at) where status = 'failed';
create index if not exists esim_emails_failed_idx
  on public.esim_emails (created_at) where status = 'failed';
create index if not exists contest_emails_failed_idx
  on public.contest_emails (created_at) where status = 'failed';

create or replace function public.admin_health()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _q record;
  _row jsonb;
  _queues jsonb := '[]'::jsonb;
  _workers jsonb;
  _migrations jsonb;
  _cron jsonb;
  _errors jsonb;
  _alerts jsonb;
begin
  perform public.assert_admin();

  -- ---------- the queues ----------
  -- Only the rows the partial indexes hold: pending, sending, failed.
  for _q in
    select * from (values
      (1, 'booking_emails', 'booking'),
      (2, 'telegram_notifications', 'telegram'),
      (3, 'telegram_social_notifications', 'telegram'),
      (4, 'telegram_shop_notifications', 'telegram'),
      (5, 'telegram_chat_notifications', 'telegram'),
      (6, 'esim_emails', 'esim'),
      (7, 'contest_emails', 'contest')
    ) v(ord, tbl, worker)
    order by ord
  loop
    execute format($sql$
      with live as (
        select status, created_at, locked_at, last_error from public.%1$I
        where status in ('pending', 'sending')
        union all
        select status, created_at, locked_at, last_error from public.%1$I
        where status = 'failed' and created_at > now() - interval '24 hours'
      ), last_failed as (
        select last_error, created_at from public.%1$I
        where status = 'failed' and last_error is not null
        order by created_at desc limit 1
      ), last_err as (
        select last_error, created_at from (
          select last_error, created_at from live where last_error is not null
          union all
          select last_error, created_at from last_failed
        ) e
        order by created_at desc limit 1
      )
      select jsonb_build_object(
        'key', %2$L,
        'worker', %3$L,
        'pending', count(*) filter (where l.status = 'pending'),
        'sending', count(*) filter (where l.status = 'sending'),
        'stuck', count(*) filter (where l.status = 'sending'
          and l.locked_at < now() - interval '15 minutes'),
        'failed_24h', count(*) filter (where l.status = 'failed'),
        'failed_1h', count(*) filter (where l.status = 'failed'
          and l.created_at > now() - interval '1 hour'),
        'oldest_pending_at', min(l.created_at) filter (where l.status = 'pending'),
        'oldest_pending_sec', floor(extract(epoch from
          now() - min(l.created_at) filter (where l.status = 'pending')))::bigint,
        'last_error', (select left(last_error, 300) from last_err),
        'last_error_at', (select created_at from last_err)
      )
      from live l
    $sql$, _q.tbl, _q.tbl, _q.worker)
    into _row;
    _queues := _queues || jsonb_build_array(_row);
  end loop;

  -- ---------- the workers ----------
  select jsonb_build_object(
    'booking', jsonb_build_object('last_run_at',
      (select s.last_run_at from public.booking_email_settings s where s.id)),
    'telegram', jsonb_build_object('last_run_at',
      (select s.last_run_at from public.telegram_settings s where s.id)),
    'esim', (
      select jsonb_build_object(
        'last_run_at', s.last_run_at,
        'paused_at', s.paused_at,
        'paused_reason', s.paused_reason,
        'waiting_orders', (
          select count(*) from public.esim_orders o
          where o.status in ('paid', 'sent') and o.next_attempt_at <= now()))
      from public.esim_settings s where s.id),
    'contest', jsonb_build_object('last_run_at',
      (select s.last_run_at from public.contest_email_settings s where s.id))
  ) into _workers;

  -- ---------- the migrations (R5) ----------
  select jsonb_build_object('name', m.name, 'applied_at', m.applied_at,
    'count', (select count(*) from public.cc_migration_marks))
  into _migrations
  from public.cc_migration_marks m
  order by m.name desc
  limit 1;

  -- ---------- pg_cron ----------
  -- cron.job_run_details only grows (Supabase keeps it until purged): the last
  -- 1000 runs by runid — its primary key — rather than a scan of the table.
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      execute $sql$
        with recent as (
          select d.runid, d.jobid, d.status, d.return_message, d.start_time, d.end_time
          from cron.job_run_details d
          order by d.runid desc
          limit 1000
        )
        select jsonb_build_object(
          'since', (select min(start_time) from recent),
          'jobs', coalesce(jsonb_agg(jsonb_build_object(
            'name', j.jobname,
            'schedule', j.schedule,
            'active', j.active,
            'last_start', r.start_time,
            'last_end', r.end_time,
            'last_status', r.status,
            'last_message', left(r.return_message, 200),
            'runs', (select count(*) from recent x where x.jobid = j.jobid),
            'failed', (select count(*) from recent x where x.jobid = j.jobid and x.status = 'failed')
          ) order by j.jobname), '[]'::jsonb))
        from cron.job j
        left join lateral (
          select * from recent x where x.jobid = j.jobid order by x.runid desc limit 1
        ) r on true
      $sql$ into _cron;
    exception when others then
      _cron := null;
    end;
  end if;

  -- ---------- the error log (R2) ----------
  with day as (
    select fingerprint, created_at, message, path, source
    from public.app_errors
    where created_at > now() - interval '24 hours'
  ), top as (
    select
      d.fingerprint,
      count(*) as n,
      max(d.created_at) as last_at,
      (array_agg(d.message order by d.created_at desc))[1] as message,
      (array_agg(d.path order by d.created_at desc))[1] as path,
      (array_agg(d.source order by d.created_at desc))[1] as source
    from day d
    group by d.fingerprint
    order by n desc, last_at desc
    limit 10
  ), hours as (
    select h, (select count(*) from day d
      where d.created_at >= h and d.created_at < h + interval '1 hour') as n
    from generate_series(date_trunc('hour', now()) - interval '23 hours',
      date_trunc('hour', now()), interval '1 hour') h
  )
  select jsonb_build_object(
    'total_24h', (select count(*) from day),
    'last_10m', (select count(*) from day where created_at > now() - interval '10 minutes'),
    'top', coalesce((
      select jsonb_agg(jsonb_build_object(
        'fingerprint', t.fingerprint,
        'count', t.n,
        'last_at', t.last_at,
        'message', left(t.message, 300),
        'path', t.path,
        'source', t.source,
        'is_new', not exists (
          select 1 from public.app_errors p
          where p.fingerprint = t.fingerprint
            and p.created_at <= now() - interval '24 hours'
            and p.created_at > now() - interval '8 days')
      ) order by t.n desc, t.last_at desc)
      from top t), '[]'::jsonb),
    'hourly', (select jsonb_agg(jsonb_build_object('hour', h, 'count', n) order by h) from hours)
  ) into _errors;

  -- ---------- the alerts (R3) ----------
  -- R3 brings ops_alert_state; until then — null. Its columns are not assumed:
  -- each row goes as it is.
  if to_regclass('public.ops_alert_state') is not null then
    begin
      execute $sql$
        select coalesce(jsonb_agg(to_jsonb(s) order by to_jsonb(s) ->> 'rule'), '[]'::jsonb)
        from public.ops_alert_state s
      $sql$ into _alerts;
    exception when others then
      _alerts := null;
    end;
  end if;

  return jsonb_build_object(
    'generated_at', now(),
    'migrations', _migrations,
    'queues', _queues,
    'workers', _workers,
    'cron', _cron,
    'errors', _errors,
    'alerts', _alerts
  );
end
$$;

revoke all on function public.admin_health() from public, anon;
grant execute on function public.admin_health() to authenticated;

insert into public.cc_migration_marks(name) values ('20261130120000_cc_admin_health') on conflict do nothing;
