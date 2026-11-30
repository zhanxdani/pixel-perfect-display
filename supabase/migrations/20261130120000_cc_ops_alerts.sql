-- ============ Alerts to the administrators in Telegram (docs/improvement-plan.md, R3) ============
-- An administrator learns of a failure from Telegram, not from a user
-- (docs/errors.md, «Оповещения админам»). Every 5 minutes pg_cron runs
-- ops_check(): it looks at the queues, the workers, the eSIM pause and the
-- error log (app_errors), and when a rule starts firing it queues one
-- «ops_alert» message per administrator in telegram_chat_notifications; when
-- the rule stops firing — «✅ Восстановлено».
--
-- 1) telegram_chat_notifications: the kind «ops_alert» (rendered in
--    supabase/functions/telegram-notify/chat.ts, in Russian).
-- 2) telegram_accounts.notify_ops: an administrator's switch in
--    «Telegram» on the profile page (TelegramSection);
--    set_telegram_ops_notifications(); my_telegram_status() gives it to
--    administrators only; /stop in the bot turns it off with the others.
-- 3) failed_at on the seven queues: when a row became «failed». The *_mark
--    functions set the status without a time; a trigger notes it, so «failed
--    in the last hour» is exact.
-- 4) ops_alert_state: one row per rule — whether it fires, whether this
--    episode was announced, when the rule last wrote. A rule writes at most
--    once an hour; «Восстановлено» comes only for an announced episode.
-- 5) ops_check() (service role) and the pg_cron job «ops-check», */5.
--    The rules:
--      queue_stuck:<queue>   — a «pending» row older than 15 minutes;
--      queue_failed:<queue>  — rows that became «failed» in the last hour;
--      worker_silent:<name>  — work has waited 5+ minutes and the worker's
--                              last_run_at is older than 10 minutes;
--      esim_paused           — esim_settings.paused_at is set (once a pause);
--      errors_spike          — more than 30 app_errors rows in 10 minutes;
--      errors_new            — a fingerprint not seen in the previous 7 days
--                              (up to 3 named in a message).
--    The chat queue's own «ops_alert» rows count for no rule: an alert about
--    the alerts could not be delivered either.
-- Running the file again changes nothing.

-- ---------- 1) the kind ----------
alter table public.telegram_chat_notifications drop constraint if exists telegram_chat_notifications_kind_check;
alter table public.telegram_chat_notifications add constraint telegram_chat_notifications_kind_check
  check (kind in ('chat_message', 'friend_message', 'chat_report_new', 'chat_warned', 'chat_restricted',
                  'chat_signal', 'legal_update', 'team_message', 'team_inbox', 'ops_alert'));

-- ---------- 2) the switch ----------
alter table public.telegram_accounts add column if not exists notify_ops boolean not null default true;

-- my_telegram_status (20261106120000_cc_social.sql): plus notify_ops, for an
-- active administrator only (null for everyone else: the site shows the
-- switch when it is a boolean).
create or replace function public.my_telegram_status()
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  select jsonb_build_object(
    'linked', a.user_id is not null,
    'telegram_username', a.telegram_username,
    'bot_can_message', coalesce(a.bot_can_message, false),
    'bot_blocked', a.bot_blocked_at is not null,
    'notify_bookings', coalesce(a.notify_bookings, true),
    'notify_social', coalesce(a.notify_social, true),
    'notify_ops', case when p.is_admin and p.status = 'active' then coalesce(a.notify_ops, true) end,
    'notify_email', p.notify_email,
    'telegram_only_login', public.is_synthetic_email((select u.email::text from auth.users u where u.id = auth.uid()))
      and not exists (select 1 from public.whatsapp_accounts w where w.user_id = auth.uid()),
    'bot_username', (select s.bot_username from public.telegram_settings s where s.id)
  )
  from public.profiles p
  left join public.telegram_accounts a on a.user_id = p.id
  where p.id = auth.uid()
$function$;

-- «Сбои сайта в Telegram» — an administrator's own switch.
create or replace function public.set_telegram_ops_notifications(enabled boolean)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_admin();
begin
  update public.telegram_accounts set notify_ops = coalesce(enabled, true) where user_id = _uid;
  if not found then
    raise exception 'telegram_not_connected: Сначала подключите Telegram' using errcode = 'P0002', hint = 'telegram_not_connected';
  end if;
end
$function$;

-- /stop in the bot (telegram-webhook): every kind of message stops, the alerts too.
create or replace function public.telegram_set_notify(_telegram_id bigint, _enabled boolean)
returns void
language sql
security definer
set search_path = public
as $$
  update public.telegram_accounts
  set notify_bookings = _enabled, notify_social = _enabled, notify_ops = _enabled
  where telegram_id = _telegram_id
$$;

-- ---------- 3) when a row failed ----------
create or replace function public._queue_failed_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'failed' and old.status is distinct from 'failed' then
    new.failed_at := now();
  end if;
  return new;
end
$$;

do $$
declare
  _q text;
begin
  foreach _q in array array['booking_emails', 'telegram_notifications', 'telegram_social_notifications',
    'telegram_shop_notifications', 'telegram_chat_notifications', 'esim_emails', 'contest_emails'] loop
    execute format('alter table public.%I add column if not exists failed_at timestamptz', _q);
    execute format('create index if not exists %I on public.%I (failed_at) where status = ''failed''',
      _q || '_failed_idx', _q);
    execute format('drop trigger if exists %I on public.%I', _q || '_failed_at', _q);
    execute format('create trigger %I before update of status on public.%I
      for each row execute function public._queue_failed_at()', _q || '_failed_at', _q);
  end loop;
end
$$;

-- ---------- 4) the rules' state ----------
create table if not exists public.ops_alert_state (
  rule text primary key,
  -- The rule fires now; announced: this episode has been written about.
  active boolean not null default false,
  announced boolean not null default false,
  since timestamptz,
  last_sent_at timestamptz,
  -- What the rule saw last while it fired (the queue, the numbers): the
  -- «Восстановлено» message names it.
  last_value jsonb,
  updated_at timestamptz not null default now()
);
alter table public.ops_alert_state enable row level security;
revoke all on public.ops_alert_state from public, anon, authenticated;
grant all on public.ops_alert_state to service_role;

-- One rule's step: 'alert' (announce), 'still' (it fires for an hour more:
-- remind, when _repeat), 'recovered', or null (nothing to write).
create or replace function public._ops_rule(_rule text, _firing boolean, _value jsonb, _repeat boolean default true)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.ops_alert_state;
begin
  select * into _s from public.ops_alert_state where rule = _rule for update;
  if not found then
    if not _firing then
      return null;
    end if;
    insert into public.ops_alert_state (rule) values (_rule) returning * into _s;
  end if;

  if not _firing then
    if not _s.active then
      return null;
    end if;
    update public.ops_alert_state set active = false, announced = false, updated_at = now() where rule = _rule;
    return case when _s.announced then 'recovered' end;
  end if;

  if not _s.active then
    _s.active := true;
    _s.announced := false;
    _s.since := now();
  end if;
  -- At most once an hour, whatever the episode.
  if (not _s.announced or _repeat)
     and (_s.last_sent_at is null or _s.last_sent_at <= now() - interval '1 hour') then
    update public.ops_alert_state
    set active = true, announced = true, since = _s.since, last_sent_at = now(), last_value = _value, updated_at = now()
    where rule = _rule;
    return case when _s.announced then 'still' else 'alert' end;
  end if;
  update public.ops_alert_state
  set active = true, announced = _s.announced, since = _s.since, last_value = _value, updated_at = now()
  where rule = _rule;
  return null;
end
$$;

-- The rule's step as the message's item: [] when there is nothing to write;
-- a «Восстановлено» names what the rule saw last while it fired.
create or replace function public._ops_item(_rule text, _firing boolean, _value jsonb, _repeat boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _r text := public._ops_rule(_rule, coalesce(_firing, false), _value, _repeat);
begin
  if _r is null then
    return '[]'::jsonb;
  end if;
  return jsonb_build_array(jsonb_build_object('rule', _rule, 'status', _r) ||
    case when _r = 'recovered'
      then coalesce((select s.last_value from public.ops_alert_state s where s.rule = _rule), _value)
      else _value end);
end
$$;

-- One message per active administrator with a Telegram the bot can write to
-- and notify_ops on. Moderators get none. Returns how many were queued.
create or replace function public._ops_alert_send(_items jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _a record;
  _n integer := 0;
begin
  if jsonb_array_length(coalesce(_items, '[]'::jsonb)) = 0 then
    return 0;
  end if;
  for _a in
    select a.user_id, a.chat_id
    from public.telegram_accounts a
    join public.profiles p on p.id = a.user_id
    where p.is_admin and p.status = 'active'
      and a.chat_id is not null and a.bot_can_message and a.bot_blocked_at is null and a.notify_ops
  loop
    insert into public.telegram_chat_notifications (dedupe_key, kind, user_id, chat_id, lang, data)
    values ('ops_alert:' || gen_random_uuid() || ':' || _a.user_id, 'ops_alert', _a.user_id, _a.chat_id, 'ru',
      jsonb_build_object('items', _items))
    on conflict (dedupe_key) do nothing;
    _n := _n + 1;
  end loop;
  return _n;
end
$$;

-- ---------- 5) the check ----------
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
    execute format(
      'select count(*) filter (where status = ''pending''),
              min(created_at) filter (where status = ''pending''),
              count(*) filter (where status = ''failed'' and failed_at > now() - interval ''1 hour''),
              (select left(x.last_error, 200) from public.%1$I x
               where x.status = ''failed'' and x.failed_at > now() - interval ''1 hour''%2$s
               order by x.failed_at desc limit 1)
       from public.%1$I
       where (status = ''pending'' or (status = ''failed'' and failed_at > now() - interval ''1 hour''))%2$s',
      _q, _extra)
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

  -- The error log: a spike.
  select count(*) into _count from public.app_errors e where e.created_at > now() - interval '10 minutes';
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
      where e.created_at > _since
      group by e.fingerprint
    ), news as (
      select f.* from fresh f
      where not exists (select 1 from public.app_errors o
        where o.fingerprint = f.fingerprint
          and o.created_at > now() - interval '7 days' and o.created_at <= _since)
    )
    select count(*),
      coalesce(jsonb_agg(jsonb_build_object('fingerprint', x.fingerprint, 'count', x.n,
          'message', (select left(split_part(e.message, E'\n', 1), 200) from public.app_errors e
                      where e.fingerprint = x.fingerprint order by e.created_at desc limit 1),
          'path', (select e.path from public.app_errors e
                   where e.fingerprint = x.fingerprint order by e.created_at desc limit 1),
          'source', (select e.source from public.app_errors e
                     where e.fingerprint = x.fingerprint order by e.created_at desc limit 1))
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
revoke all on function public._queue_failed_at() from public, anon, authenticated;
revoke all on function public._ops_rule(text, boolean, jsonb, boolean) from public, anon, authenticated;
revoke all on function public._ops_item(text, boolean, jsonb, boolean) from public, anon, authenticated;
revoke all on function public._ops_alert_send(jsonb) from public, anon, authenticated;
revoke all on function public.ops_check() from public, anon, authenticated;
grant execute on function public.ops_check() to service_role;
revoke all on function public.set_telegram_ops_notifications(boolean) from public, anon;
grant execute on function public.set_telegram_ops_notifications(boolean) to authenticated;
revoke all on function public.telegram_set_notify(bigint, boolean) from public, anon, authenticated;
grant execute on function public.telegram_set_notify(bigint, boolean) to service_role;
revoke all on function public.my_telegram_status() from public, anon;
grant execute on function public.my_telegram_status() to authenticated;

-- ---------- the schedule ----------
-- Every 5 minutes where pg_cron is installed (not on the e2e and SQL-test databases).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'ops-check') then
      perform cron.unschedule('ops-check');
    end if;
    execute $cron$ select cron.schedule('ops-check', '*/5 * * * *', 'select public.ops_check()') $cron$;
  else
    raise notice 'pg_cron is not installed: ops_check() runs only when called (docs/errors.md)';
  end if;
end
$$;

insert into public.cc_migration_marks(name) values ('20261130120000_cc_ops_alerts') on conflict do nothing;
