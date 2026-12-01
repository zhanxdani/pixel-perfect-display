-- The alerts and the dashboard without two kinds of noise (docs/errors.md,
-- «Оповещения админам»; docs/health.md; health audit HA-0041, HA-0046).
--
-- 1) A person who blocked the bot is not a failure. telegram-notify marks the
--    message «failed» for good on Telegram's «403 …», «400 … chat not found»
--    and «400 … deactivated» (supabase/functions/telegram-notify/index.ts) and
--    writes the answer to last_error. ops_check() called it
--    queue_failed:<queue> — «🚨 сбой» to every administrator — and
--    admin_health() painted the queue red for an hour. Both now leave such
--    rows of the four Telegram queues out: _telegram_recipient_gone(last_error)
--    is the worker's own rule. The rows stay «failed» in the tables.
-- 2) The guests' rows of app_errors count for no alert: errors_spike and
--    errors_new read the server's rows and the rows of signed-in users only.
--    A guest's row is written by anybody with the public key, with any text
--    and any fingerprint (20261201160000_cc_app_errors_limits.sql limits how
--    many). admin_health() counts the same way: errors.last_10m is without
--    the guests' rows, errors.guests_24h says how many there were, and a row
--    of errors.top that only guests reported carries guest = true — the
--    dashboard shows it and does not turn yellow for it.
--
-- ops_check() and admin_health() are the definitions of
-- 20261130120000_cc_ops_alerts.sql and 20261130140000_cc_admin_health.sql
-- with these changes. Running this again changes nothing.

-- Telegram's answer says the recipient is gone: the bot was blocked or thrown
-- out of the chat (403), the chat is not there, the account is deactivated.
create or replace function public._telegram_recipient_gone(_error text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(_error ~ '^403 ' or _error ~* '^400 .*(chat not found|deactivated)', false)
$$;

-- ---------- the check ----------
create or replace function public.ops_check()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _items jsonb := '[]'::jsonb;
  _q text;
  _extra text;
  _real text;
  _pending integer;
  _oldest timestamptz;
  _failed integer;
  _last_error text;
  _value jsonb;
  _w record;
  _esim public.esim_settings%rowtype;
  _count integer;
  _new jsonb;
  _since timestamptz;
  _state public.ops_alert_state;
  _sent integer;
begin
  -- One check at a time: a slow run and the next one would both announce.
  perform pg_advisory_xact_lock(hashtext('public.ops_check'));

  -- Queues: stuck and failing.
  foreach _q in array array['booking_emails', 'telegram_notifications', 'telegram_social_notifications',
    'telegram_shop_notifications', 'telegram_chat_notifications', 'esim_emails', 'contest_emails'] loop
    _extra := case when _q = 'telegram_chat_notifications' then ' and kind <> ''ops_alert''' else '' end;
    -- A person who blocked the bot is not a failure (health audit HA-0046).
    _real := case when _q like 'telegram_%' then ' and not public._telegram_recipient_gone(last_error)' else '' end;
    execute format(
      'select count(*) filter (where status = ''pending''),
              min(created_at) filter (where status = ''pending''),
              count(*) filter (where status = ''failed'' and failed_at > now() - interval ''1 hour''%3$s),
              (select left(x.last_error, 200) from public.%1$I x
               where x.status = ''failed'' and x.failed_at > now() - interval ''1 hour''%2$s%3$s
               order by x.failed_at desc limit 1)
       from public.%1$I
       where (status = ''pending'' or (status = ''failed'' and failed_at > now() - interval ''1 hour''))%2$s',
      _q, _extra, _real)
      into _pending, _oldest, _failed, _last_error;

    _value := jsonb_build_object('kind', 'queue_stuck', 'queue', _q, 'pending', _pending,
      'minutes', floor(extract(epoch from now() - _oldest) / 60)::integer);
    _items := _items || public._ops_item('queue_stuck:' || _q, _oldest < now() - interval '15 minutes', _value);

    _value := jsonb_build_object('kind', 'queue_failed', 'queue', _q, 'failed', _failed, 'last_error', _last_error);
    _items := _items || public._ops_item('queue_failed:' || _q, _failed > 0, _value);
  end loop;

  -- Workers: work has waited 5 minutes, the worker has not run for 10.
  select * into _esim from public.esim_settings where id;
  for _w in
    select 'booking-emails' as worker, (select s.last_run_at from public.booking_email_settings s where s.id) as last_run_at,
      (select min(m.created_at) from public.booking_emails m where m.status = 'pending') as waiting
    union all
    select 'telegram-notify', (select s.last_run_at from public.telegram_settings s where s.id),
      least(
        (select min(m.created_at) from public.telegram_notifications m where m.status = 'pending'),
        (select min(m.created_at) from public.telegram_social_notifications m where m.status = 'pending'),
        (select min(m.created_at) from public.telegram_shop_notifications m where m.status = 'pending'),
        (select min(m.created_at) from public.telegram_chat_notifications m
         where m.status = 'pending' and m.kind <> 'ops_alert'))
    union all
    select 'esim-orders', _esim.last_run_at,
      least(
        (select min(m.created_at) from public.esim_emails m where m.status = 'pending'),
        case when _esim.paused_reason is null and _esim.paused_at is null then
          (select min(o.next_attempt_at) from public.esim_orders o
           where o.status in ('paid', 'sent') and o.next_attempt_at <= now()) end)
    union all
    select 'contest-emails', (select s.last_run_at from public.contest_email_settings s where s.id),
      (select min(m.created_at) from public.contest_emails m where m.status = 'pending')
  loop
    _value := jsonb_build_object('kind', 'worker_silent', 'worker', _w.worker, 'last_run_at', _w.last_run_at,
      'minutes', floor(extract(epoch from now() - _w.waiting) / 60)::integer);
    _items := _items || public._ops_item('worker_silent:' || _w.worker,
      _w.waiting < now() - interval '5 minutes'
        and (_w.last_run_at is null or _w.last_run_at < now() - interval '10 minutes'),
      _value);
  end loop;

  -- eSIM paused: once a pause, «Восстановлено» when it is lifted.
  _value := jsonb_build_object('kind', 'esim_paused', 'reason', left(_esim.paused_reason, 200), 'paused_at', _esim.paused_at);
  _items := _items || public._ops_item('esim_paused', _esim.paused_at is not null, _value, false);

  -- The error log counts for the alerts without the guests' rows: anybody can
  -- write those, with any text and fingerprint (health audit HA-0041). The
  -- server's rows and the rows of signed-in users are left.
  -- A spike.
  select count(*) into _count from public.app_errors e
  where e.created_at > now() - interval '10 minutes' and (e.source <> 'client' or e.user_id is not null);
  _value := jsonb_build_object('kind', 'errors_spike', 'count', _count);
  _items := _items || public._ops_item('errors_spike', _count > 30, _value);

  -- The error log: new fingerprints — seen since the last message of this
  -- rule (or the last 10 minutes), not seen in the 7 days before. They wait
  -- for the hour to pass, then go together.
  select * into _state from public.ops_alert_state where rule = 'errors_new' for update;
  if _state.last_sent_at is null or _state.last_sent_at <= now() - interval '1 hour' then
    _since := coalesce(_state.last_sent_at, now() - interval '10 minutes');
    with fresh as (
      select e.fingerprint, count(*) as n, max(e.created_at) as last_at
      from public.app_errors e
      where e.created_at > _since and (e.source <> 'client' or e.user_id is not null)
      group by e.fingerprint
    ), news as (
      select f.* from fresh f
      where not exists (select 1 from public.app_errors o
        where o.fingerprint = f.fingerprint and (o.source <> 'client' or o.user_id is not null)
          and o.created_at > now() - interval '7 days' and o.created_at <= _since)
    )
    select count(*),
      coalesce(jsonb_agg(jsonb_build_object('fingerprint', x.fingerprint, 'count', x.n,
          'message', (select left(split_part(e.message, E'\n', 1), 200) from public.app_errors e
                      where e.fingerprint = x.fingerprint and (e.source <> 'client' or e.user_id is not null)
                      order by e.created_at desc limit 1),
          'path', (select e.path from public.app_errors e
                   where e.fingerprint = x.fingerprint and (e.source <> 'client' or e.user_id is not null)
                      order by e.created_at desc limit 1),
          'source', (select e.source from public.app_errors e
                     where e.fingerprint = x.fingerprint and (e.source <> 'client' or e.user_id is not null)
                      order by e.created_at desc limit 1))
        order by x.n desc, x.last_at desc) filter (where x.rank <= 3), '[]'::jsonb)
      into _count, _new
    from (select n.*, row_number() over (order by n.n desc, n.last_at desc) as rank from news n) x;
    if _count > 0 then
      _value := jsonb_build_object('kind', 'errors_new', 'count', _count, 'errors', _new);
      insert into public.ops_alert_state (rule, last_sent_at, last_value, updated_at)
      values ('errors_new', now(), _value, now())
      on conflict (rule) do update set last_sent_at = now(), last_value = excluded.last_value, updated_at = now();
      _items := _items || jsonb_build_array(jsonb_build_object('rule', 'errors_new', 'status', 'alert') || _value);
    end if;
  end if;

  _sent := public._ops_alert_send(_items);
  -- Deliver now rather than at the next minute's kick (no pg_net: it waits).
  if _sent > 0 then
    perform public.telegram_notify_kick();
  end if;
  return jsonb_build_object('items', _items, 'sent', _sent);
end
$$;

-- ---------- the dashboard ----------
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
        select status, coalesce(failed_at, created_at), locked_at, last_error from public.%1$I
        where status = 'failed' and failed_at > now() - interval '24 hours'%4$s
        union all
        -- Failed before R3's trigger noted the time.
        select status, created_at, locked_at, last_error from public.%1$I
        where status = 'failed' and failed_at is null and created_at > now() - interval '24 hours'%4$s
      ), last_failed as (
        select last_error, coalesce(failed_at, created_at) as created_at from public.%1$I
        where status = 'failed' and last_error is not null%4$s
        order by failed_at desc nulls last limit 1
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
    $sql$, _q.tbl, _q.tbl, _q.worker,
      -- A person who blocked the bot is not a failure (health audit HA-0046).
      case when _q.tbl like 'telegram_%' then ' and not public._telegram_recipient_gone(last_error)' else '' end)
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
    select fingerprint, created_at, message, path, source,
      -- Anybody writes a guest's row, with any text (health audit HA-0041).
      (source = 'client' and user_id is null) as guest
    from public.app_errors
    where created_at > now() - interval '24 hours'
  ), top as (
    select
      d.fingerprint,
      count(*) as n,
      max(d.created_at) as last_at,
      (array_agg(d.message order by d.created_at desc))[1] as message,
      (array_agg(d.path order by d.created_at desc))[1] as path,
      (array_agg(d.source order by d.created_at desc))[1] as source,
      bool_and(d.guest) as guest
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
    -- As errors_spike counts: without the guests' rows.
    'last_10m', (select count(*) from day where created_at > now() - interval '10 minutes' and not guest),
    'guests_24h', (select count(*) from day where guest),
    'top', coalesce((
      select jsonb_agg(jsonb_build_object(
        'fingerprint', t.fingerprint,
        'count', t.n,
        'last_at', t.last_at,
        'message', left(t.message, 300),
        'path', t.path,
        'source', t.source,
        -- Only guests reported it today.
        'guest', t.guest,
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

-- ---------- rights ----------
revoke all on function public._telegram_recipient_gone(text) from public, anon, authenticated;
revoke all on function public.ops_check() from public, anon, authenticated;
grant execute on function public.ops_check() to service_role;
revoke all on function public.admin_health() from public, anon;
grant execute on function public.admin_health() to authenticated;

insert into public.cc_migration_marks(name) values ('20261201161000_cc_ops_noise') on conflict do nothing;
