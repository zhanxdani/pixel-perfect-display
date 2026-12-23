-- ============ A file whose removal fails is tried until it is gone ============
-- docs/trash.md, «Файлы»; docs/account-deletion.md, «Файл фото».
--
-- storage_purge holds the files telegram-notify removes through the Storage
-- API: those of wiped tours, things and shops, and those of deleted accounts
-- (sellers' documents, photos of hike claims and of nomad homes).
-- trash_files_claim() counted an attempt on every run and gave up after five;
-- with a run every minute that was five minutes. Storage failing for longer
-- left the file there for good, and nothing said so.
--
-- 1) storage_purge.next_attempt_at: an attempt puts the next one 5 minutes
--    away, then 10, 15, … up to an hour, without an end. So a file goes within
--    an hour of Storage working again. The files given up on before this
--    migration are due at once.
-- 2) trash_files_claim() takes the files that are due, the longest waiting
--    first: files that keep failing do not hold up new ones.
-- 3) telegram_notify_kick() starts a run when a file is due.
-- 4) ops_check(): the rule «files_stuck» — a file has waited over 2 hours. The
--    administrators get it in Telegram, and /admin/health shows it with the
--    other rules (docs/errors.md, «Оповещения админам»).
--
-- The three functions are their latest definitions — of
-- 20261127160000_cc_trash.sql, 20261129180000_cc_worker_schedule.sql and
-- 20261201161000_cc_ops_noise.sql — with these changes. telegram-notify needs
-- no change to remove the files. Running this again changes nothing.

-- ---------- 1) when to try again ----------
alter table public.storage_purge add column if not exists next_attempt_at timestamptz not null default now();

-- ---------- 2) the files for a run ----------
create or replace function public.trash_files_claim(p_limit integer default 100)
returns jsonb
language sql
security definer
set search_path = public
as $$
  with picked as (
    update public.storage_purge f
    set attempts = f.attempts + 1,
      next_attempt_at = now() + make_interval(mins => 5 * least(f.attempts + 1, 12))
    where f.id in (
      select x.id from public.storage_purge x where x.next_attempt_at <= now()
      order by x.next_attempt_at, x.id limit greatest(coalesce(p_limit, 100), 1) for update skip locked)
    returning f.id, f.bucket, f.path
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'bucket', bucket, 'path', path) order by id), '[]'::jsonb)
  from picked
$$;

-- ---------- 3) the schedule ----------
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
    or exists (select 1 from public.storage_purge f where f.next_attempt_at <= now())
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

-- ---------- 4) the alert ----------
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
  _buckets jsonb;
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

  -- Files to remove (storage_purge): one has waited 2 hours, so seven attempts
  -- failed or telegram-notify does not run. The buckets are named, not the
  -- files: a deleted account's id is in the path.
  select count(*), min(f.created_at), coalesce(jsonb_agg(distinct f.bucket), '[]'::jsonb)
    into _pending, _oldest, _buckets
  from public.storage_purge f
  where f.created_at < now() - interval '2 hours';
  _value := jsonb_build_object('kind', 'files_stuck', 'pending', _pending,
    'minutes', floor(extract(epoch from now() - _oldest) / 60)::integer, 'buckets', _buckets);
  _items := _items || public._ops_item('files_stuck', _pending > 0, _value);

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

-- ---------- rights ----------
revoke all on function public.trash_files_claim(integer) from public, anon, authenticated;
grant execute on function public.trash_files_claim(integer) to service_role;
revoke all on function public.telegram_notify_kick() from public, anon, authenticated;
grant execute on function public.telegram_notify_kick() to service_role;
revoke all on function public.ops_check() from public, anon, authenticated;
grant execute on function public.ops_check() to service_role;

insert into public.cc_migration_marks(name) values ('20261222130000_cc_trash_retry') on conflict do nothing;
