-- ============ Мелкие находки аудита здоровья: HA-0122 и HA-0123 ============
--
-- docs/account-deletion.md, docs/partners.md, docs/health.md.
--
-- 1) Заявка «Стать партнёром» оставалась без аккаунта, но с именем, почтой,
--    телефоном, текстом и файлами. Решение владельца: она стирается вместе с
--    аккаунтом, кто бы его ни удалял. Файлы папки аккаунта (бакет
--    partner-requests), отправленные и нет, встают в очередь storage_purge. Из
--    журнала команды компания и заметка уходят с любой стёртой заявкой, и
--    удалённой руками тоже; записи о смене статуса остаются. Заявки уже
--    удалённых аккаунтов стираются этой миграцией (на рабочей базе 2027-01-01
--    таких не было: три заявки, у всех есть аккаунт).
-- 2) Пульт /admin/health не показывал очередь уведомлений на телефон и в
--    браузер (push_notifications) и воркер push-notify, хотя оповещения о них
--    есть с 20261224140000_cc_health_rest.sql. Считаются они так же, как в
--    ops_check: повтор ждёт с минуты, когда его пора отправить, пропавший
--    телефон — не отказ. Без ключа — отдельно (no_key): и те, что ждут, и те,
--    от которых push-notify за сутки отказался после пятой попытки.
--
-- Повторный запуск ничего не меняет.

-- ---------- 1) partnership requests go with the account (HA-0122) ----------
-- The journal keeps who changed the status and when, not about whom. After the
-- row is gone: a moderator who was just saving the note had the row locked, and
-- what they wrote to the journal is seen here.
create or replace function public._partner_requests_log_forget()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.admin_audit_log l
  set old_value = l.old_value - array['company', 'staff_note'],
      new_value = l.new_value - array['company', 'staff_note']
  where l.entity = 'partner_request' and l.entity_id = old.id;
  return null;
end
$$;
revoke all on function public._partner_requests_log_forget() from public, anon, authenticated;

drop trigger if exists partner_requests_log_forget on public.partner_requests;
create trigger partner_requests_log_forget
  after delete on public.partner_requests
  for each row execute function public._partner_requests_log_forget();

-- A trigger of its own, as profiles_forget_avatars: it works for the person's
-- own delete_own_account() and for the team's «Delete user» alike.
create or replace function public._profiles_forget_partner_requests()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if to_regclass('storage.objects') is not null then
    insert into public.storage_purge (bucket, path)
    select 'partner-requests', o.name from storage.objects o
    where o.bucket_id = 'partner-requests' and o.name like old.id::text || '/%'
    on conflict (bucket, path) do nothing;
  end if;
  delete from public.partner_requests r where r.user_id = old.id;
  return old;
end
$$;
revoke all on function public._profiles_forget_partner_requests() from public, anon, authenticated;

drop trigger if exists profiles_forget_partner_requests on public.profiles;
create trigger profiles_forget_partner_requests
  before delete on public.profiles
  for each row execute function public._profiles_forget_partner_requests();

-- What the accounts deleted before this left behind.
do $$
begin
  if to_regclass('storage.objects') is not null then
    insert into public.storage_purge (bucket, path)
    select 'partner-requests', o.name from storage.objects o
    where o.bucket_id = 'partner-requests'
      and not exists (select 1 from public.profiles p where p.id::text = split_part(o.name, '/', 1))
    on conflict (bucket, path) do nothing;
  end if;
  delete from public.partner_requests where user_id is null;
  -- And the journal of the requests the team deleted by hand.
  update public.admin_audit_log l
  set old_value = l.old_value - array['company', 'staff_note'],
      new_value = l.new_value - array['company', 'staff_note']
  where l.entity = 'partner_request'
    and (l.old_value ?| array['company', 'staff_note'] or l.new_value ?| array['company', 'staff_note'])
    and not exists (select 1 from public.partner_requests r where r.id = l.entity_id);
end
$$;

-- ---------- 2) the dashboard: notices to phones and browsers (HA-0123) ----------
-- The body of 20261201161000_cc_ops_noise.sql with the eighth queue and its worker.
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
  _no_keys boolean;
begin
  perform public.assert_admin();

  -- Notices to phones and browsers before the first key is set (as in
  -- ops_check, 20261224140000_cc_health_rest.sql): they wait for it.
  select coalesce((select not s.apns_configured and not s.fcm_configured from public.push_settings s where s.id), false)
      and not exists (select 1 from public.push_notifications m where m.attempts > 0)
    into _no_keys;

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
      (7, 'contest_emails', 'contest'),
      (8, 'push_notifications', 'push')
    ) v(ord, tbl, worker)
    order by ord
  loop
    execute format($sql$
      with live as (
        select status, created_at, locked_at, last_error, %5$s as waits_since, %6$s as no_key from public.%1$I
        where status in ('pending', 'sending')
        union all
        select status, coalesce(failed_at, created_at), locked_at, last_error, null, %7$s from public.%1$I
        where status = 'failed' and failed_at > now() - interval '24 hours'%4$s
        union all
        -- Failed before R3's trigger noted the time.
        select status, created_at, locked_at, last_error, null, %7$s from public.%1$I
        where status = 'failed' and failed_at is null and created_at > now() - interval '24 hours'%4$s
      ), last_failed as (
        select last_error, coalesce(failed_at, created_at) as created_at from public.%1$I
        where status = 'failed' and last_error is not null and not %7$s%4$s
        order by failed_at desc nulls last limit 1
      ), last_err as (
        select last_error, created_at from (
          select last_error, created_at from live where last_error is not null and not no_key
          union all
          select last_error, created_at from last_failed
        ) e
        order by created_at desc limit 1
      )
      select jsonb_build_object(
        'key', %2$L,
        'worker', %3$L,
        'pending', count(*) filter (where l.status = 'pending' and not l.no_key),
        -- No key is set to send them with (docs/push.md): they wait, or were given up today.
        'no_key', count(*) filter (where l.status <> 'sending' and l.no_key),
        'sending', count(*) filter (where l.status = 'sending'),
        'stuck', count(*) filter (where l.status = 'sending'
          and l.locked_at < now() - interval '15 minutes'),
        'failed_24h', count(*) filter (where l.status = 'failed' and not l.no_key),
        'failed_1h', count(*) filter (where l.status = 'failed' and not l.no_key
          and l.created_at > now() - interval '1 hour'),
        'oldest_pending_at', min(l.waits_since) filter (where l.status = 'pending' and not l.no_key and l.waits_since <= now()),
        'oldest_pending_sec', floor(extract(epoch from
          now() - min(l.waits_since) filter (where l.status = 'pending' and not l.no_key and l.waits_since <= now())))::bigint,
        'last_error', (select left(last_error, 300) from last_err),
        'last_error_at', (select created_at from last_err)
      )
      from live l
    $sql$, _q.tbl, _q.tbl, _q.worker,
      -- A person who blocked the bot is not a failure (health audit HA-0046).
      case when _q.tbl like 'telegram_%' then ' and not public._telegram_recipient_gone(last_error)'
        when _q.tbl = 'push_notifications'
          then ' and (last_error = ''no VAPID keys'' or not public._push_nobody_to_tell(last_error))' else '' end,
      -- A notice tried before waits from the moment its next try is due.
      case when _q.tbl = 'push_notifications' then 'coalesce(locked_at + make_interval(mins => attempts * attempts), created_at)'
        else 'created_at' end,
      case when _q.tbl <> 'push_notifications' then 'false'
        when _no_keys then 'true'
        else 'last_error is not distinct from ''no VAPID keys''' end,
      case when _q.tbl = 'push_notifications' then '(last_error is not distinct from ''no VAPID keys'')' else 'false' end)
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
      (select s.last_run_at from public.contest_email_settings s where s.id)),
    'push', jsonb_build_object('last_run_at',
      (select s.last_run_at from public.push_settings s where s.id))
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
revoke all on function public.admin_health() from public, anon;
grant execute on function public.admin_health() to authenticated;

insert into public.cc_migration_marks(name) values ('20270102120000_cc_health_small') on conflict do nothing;
