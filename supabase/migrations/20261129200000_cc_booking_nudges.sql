-- Organizers answer their requests (docs/improvement-plan.md, A3;
-- docs/booking-emails.md, «Напоминания»; docs/telegram.md).
--
-- A request in «new» is a traveller waiting. Until now nobody reminded the
-- organizer: the «Новая заявка» message was the only one.
--
-- 1) A new kind, booking_reminder, in telegram_notifications (with «Подтвердить»
--    and «Отклонить», as booking_new) and in booking_emails.
-- 2) booking_nudge_log: which rule fired for which request, once each
--    (reminder12, reminder36, unanswered48). A rule fires once whatever the
--    channels: an organizer without Telegram and without emails gets nothing,
--    and is not reminded later either.
-- 3) The claims hand booking_reminder out only to a telegram-notify /
--    booking-emails that renders it (p_booking_reminders, p_reminders): an
--    older function never sees it and would not write «Новая заявка» instead.
-- 4) booking_nudges(): every hour (pg_cron, where it is there), for requests
--    still in «new» whose trip date is not past (Bishkek):
--      12 h → the first reminder, 36 h → the second, 48 h → the admin's list
--      «Без ответа» (/admin/bookings?unanswered=48).
--    Then it wakes telegram-notify and booking-emails, as the trip reminders do.
-- 5) admin_list_bookings(..., _unanswered_hours): the admin's filter «Без
--    ответа > 24 ч» (and > 48 ч), the oldest first.
-- 6) organizer_response_stats(): the organizer's average and median time to
--    answer over 30 days and the requests waiting more than a day — the card
--    on the cabinet's home page. The time to answer is the first move of a
--    request from «new» to «accepted» or «rejected» in booking_status_history.

-- ---------- 1) the kinds ----------
alter table public.telegram_notifications drop constraint if exists telegram_notifications_kind_check;
alter table public.telegram_notifications add constraint telegram_notifications_kind_check
  check (kind = any (array['booking_new', 'booking_accepted', 'booking_rejected',
    'booking_cancelled_by_tourist', 'booking_cancelled_by_organizer', 'booking_completed',
    'test', 'tour_edited', 'whatsapp_login', 'trip_reminder', 'seat_free', 'tour_purge_soon',
    'booking_reminder']));

alter table public.booking_emails drop constraint if exists booking_emails_kind_check;
alter table public.booking_emails add constraint booking_emails_kind_check
  check (kind in ('booking_new', 'booking_accepted', 'booking_rejected',
    'booking_cancelled_by_tourist', 'booking_cancelled_by_organizer', 'booking_completed',
    'booking_reminder'));

-- ---------- 2) the journal ----------
create table if not exists public.booking_nudge_log (
  booking_id uuid not null references public.bookings (id) on delete cascade,
  rule text not null constraint booking_nudge_log_rule_check
    check (rule in ('reminder12', 'reminder36', 'unanswered48')),
  created_at timestamptz not null default now(),
  primary key (booking_id, rule)
);
create index if not exists booking_nudge_log_rule_idx on public.booking_nudge_log (rule, created_at desc);
alter table public.booking_nudge_log enable row level security;
revoke all on public.booking_nudge_log from anon, authenticated;
grant all on public.booking_nudge_log to service_role;

-- The hourly run and the admin's filter read the waiting requests only.
create index if not exists bookings_new_created_idx on public.bookings (created_at) where status = 'new';

-- ---------- 3) the claims ----------
-- The live definition (20261127160000_cc_trash.sql) with p_booking_reminders.
drop function if exists public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean, boolean);
create or replace function public.telegram_notifications_claim(
  p_limit integer default 20,
  p_tour_edits boolean default false,
  p_whatsapp_login boolean default false,
  p_trip_reminders boolean default false,
  p_seat_free boolean default false,
  p_trash_warnings boolean default false,
  -- …and booking_reminder (docs/telegram.md).
  p_booking_reminders boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _site text;
  _batch jsonb;
begin
  update public.telegram_notifications set status = 'pending', locked_at = null
  where status = 'sending' and locked_at < now() - interval '15 minutes';

  select s.site_url into _site from public.telegram_settings s where s.id;
  with batch as (
    select m.id from public.telegram_notifications m
    where m.status = 'pending'
      and (coalesce(p_tour_edits, false) or m.kind <> 'tour_edited')
      and (coalesce(p_whatsapp_login, false) or m.kind <> 'whatsapp_login')
      and (coalesce(p_trip_reminders, false) or m.kind <> 'trip_reminder')
      and (coalesce(p_seat_free, false) or m.kind <> 'seat_free')
      and (coalesce(p_trash_warnings, false) or m.kind <> 'tour_purge_soon')
      and (coalesce(p_booking_reminders, false) or m.kind <> 'booking_reminder')
    order by m.created_at, m.id
    limit greatest(coalesce(p_limit, 20), 1)
    for update skip locked
  ), claimed as (
    update public.telegram_notifications m
    set status = 'sending', attempts = m.attempts + 1, locked_at = now()
    from batch
    where m.id = batch.id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'dedupe_key', c.dedupe_key,
      'chat_id', c.chat_id, 'lang', c.lang, 'booking_id', c.booking_id, 'user_id', c.user_id,
      'data', c.data, 'site_url', _site)
    order by c.created_at, c.id), '[]'::jsonb)
  into _batch
  from claimed c;
  return _batch;
end
$function$;

revoke all on function public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean, boolean, boolean)
  from public, anon, authenticated;
grant execute on function public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean, boolean, boolean)
  to service_role;

-- The definition of drizzle/migrations/0026_cc_booking_emails.sql with p_reminders.
drop function if exists public.booking_emails_claim(integer);
create or replace function public.booking_emails_claim(
  p_limit integer default 20,
  -- The caller renders booking_reminder (supabase/functions/booking-emails).
  p_reminders boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _site text;
  _batch jsonb;
begin
  -- Stuck in «sending» for 15 minutes: try again.
  update public.booking_emails set status = 'pending', locked_at = null
  where status = 'sending' and locked_at < now() - interval '15 minutes';

  select s.site_url into _site from public.booking_email_settings s where s.id;
  with batch as (
    select m.id from public.booking_emails m
    where m.status = 'pending'
      and (coalesce(p_reminders, false) or m.kind <> 'booking_reminder')
    order by m.created_at, m.id
    limit greatest(coalesce(p_limit, 20), 1)
    for update skip locked
  ), claimed as (
    update public.booking_emails m
    set status = 'sending', attempts = m.attempts + 1, locked_at = now()
    from batch
    where m.id = batch.id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'dedupe_key', c.dedupe_key,
      'to', c.to_email, 'lang', c.lang, 'booking_id', c.booking_id, 'data', c.data, 'site_url', _site)
    order by c.created_at, c.id), '[]'::jsonb)
  into _batch
  from claimed c;
  return _batch;
end
$$;

revoke all on function public.booking_emails_claim(integer, boolean) from public, anon, authenticated;
grant execute on function public.booking_emails_claim(integer, boolean) to service_role;

-- ---------- 4) the reminders ----------
-- One reminder to the organizer of a request, by Telegram and by email, under
-- the same conditions as booking_notify() (drizzle/migrations/0027_cc_telegram.sql):
-- the email when the account has an address and notify_email, the message
-- when the bot may write and notify_bookings. dedupe_key '<rule>:<booking id>'.
create or replace function public._booking_remind(_booking_id uuid, _rule text)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _b public.bookings%rowtype;
  _t public.tours%rowtype;
  _o public.organizer_profiles%rowtype;
  _a public.telegram_accounts%rowtype;
  _email text;
  _lang text;
  _data jsonb;
begin
  select * into _b from public.bookings b where b.id = _booking_id;
  if not found then
    return;
  end if;
  select * into _t from public.tours t where t.id = _b.tour_id;
  select * into _o from public.organizer_profiles o where o.id = _t.organizer_id;
  if _o.user_id is null then
    return;
  end if;

  _email := public.booking_email_of(_o.user_id);
  _lang := coalesce((select p.preferred_language from public.profiles p where p.id = _o.user_id), 'ru');
  if _lang not in ('ru', 'en', 'ky') then
    _lang := 'ru';
  end if;
  _data := jsonb_build_object(
    'tour_title', _t.title,
    'tour_slug', _t.slug,
    'organizer_name', _o.display_name,
    'tourist_name', _b.contact_name,
    'desired_date', _b.desired_date,
    'participants', _b.participants_count,
    'comment', _b.comment,
    'tourist_phone', _b.contact_phone,
    'tourist_email', _b.contact_email,
    'tourist_lang', coalesce(_b.language, 'ru'),
    -- 1 or 2: the first reminder or the second; hours: how long the traveller waits.
    'step', case when _rule = 'reminder12' then 1 else 2 end,
    'hours', floor(extract(epoch from now() - _b.created_at) / 3600)::integer
  );
  if _b.group_trip_id is not null then
    _data := _data || jsonb_build_object('group', public._booking_group(_b.id));
  end if;

  if _email is not null
    and coalesce((select p.notify_email from public.profiles p where p.id = _o.user_id), true) then
    insert into public.booking_emails (dedupe_key, kind, booking_id, to_email, lang, data)
    values (_rule || ':' || _b.id, 'booking_reminder', _b.id, _email, _lang, _data)
    on conflict (dedupe_key) do nothing;
  end if;

  select * into _a from public.telegram_accounts a where a.user_id = _o.user_id;
  if found and _a.chat_id is not null and _a.bot_can_message and _a.notify_bookings
    and _a.bot_blocked_at is null then
    insert into public.telegram_notifications (dedupe_key, kind, booking_id, user_id, chat_id, lang, data)
    values (_rule || ':' || _b.id, 'booking_reminder', _b.id, _o.user_id, _a.chat_id, _lang, _data)
    on conflict (dedupe_key) do nothing;
  end if;
end
$function$;

revoke all on function public._booking_remind(uuid, text) from public, anon, authenticated;

-- The hourly run. A request counts when it is still «new», is not a demo (nor
-- its tour or organizer) and its trip date is today or later in Bishkek.
-- Each rule fires once per request (booking_nudge_log); a request already 36 h
-- old when it is first seen gets only the second reminder, not both at once.
-- Returns how many requests each rule took: {reminder12, reminder36, unanswered48}.
create or replace function public.booking_nudges()
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _today date := (now() at time zone 'Asia/Bishkek')::date;
  _r record;
  _n12 integer := 0;
  _n36 integer := 0;
  _n48 integer := 0;
  _ts public.telegram_settings%rowtype;
  _es public.booking_email_settings%rowtype;
  _headers jsonb;
begin
  for _r in
    with due as (
      select b.id,
        case
          when b.created_at <= now() - interval '48 hours' then array['reminder36', 'unanswered48']
          when b.created_at <= now() - interval '36 hours' then array['reminder36']
          else array['reminder12']
        end as rules
      from public.bookings b
      join public.tours t on t.id = b.tour_id
      join public.organizer_profiles o on o.id = t.organizer_id
      where b.status = 'new'
        and b.created_at <= now() - interval '12 hours'
        and b.desired_date >= _today
        and not coalesce(b.is_demo, false)
        and not coalesce(t.is_demo, false)
        and not coalesce(o.is_demo, false)
    )
    insert into public.booking_nudge_log (booking_id, rule)
    select due.id, r.rule from due, unnest(due.rules) as r(rule)
    on conflict (booking_id, rule) do nothing
    returning booking_id, rule
  loop
    if _r.rule = 'unanswered48' then
      _n48 := _n48 + 1;
      continue;
    end if;
    perform public._booking_remind(_r.booking_id, _r.rule);
    if _r.rule = 'reminder12' then
      _n12 := _n12 + 1;
    else
      _n36 := _n36 + 1;
    end if;
  end loop;

  -- Wake the workers (as telegram_trip_reminders_kick): without an address or
  -- pg_net the reminders wait for the next run from the site.
  if _n12 + _n36 > 0 and exists (select 1 from pg_extension where extname = 'pg_net') then
    select * into _ts from public.telegram_settings where id;
    if _ts.function_url is not null then
      _headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', _ts.cron_secret::text);
      execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 10000)'
        using _ts.function_url, '{}'::jsonb, _headers;
    end if;
    select * into _es from public.booking_email_settings where id;
    if _es.function_url is not null then
      _headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', _es.cron_secret::text);
      execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 10000)'
        using _es.function_url, '{}'::jsonb, _headers;
    end if;
  end if;

  return jsonb_build_object('reminder12', _n12, 'reminder36', _n36, 'unanswered48', _n48);
end
$function$;

revoke all on function public.booking_nudges() from public, anon, authenticated;
grant execute on function public.booking_nudges() to service_role;

-- Every hour at :05, where pg_cron is there (not in the e2e stand and the SQL
-- tests). Unscheduled first: applying the migration again is safe.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $cron$ select cron.unschedule(jobid) from cron.job where jobname = 'booking-nudges' $cron$;
    execute $cron$ select cron.schedule('booking-nudges', '5 * * * *', 'select public.booking_nudges()') $cron$;
  end if;
end
$$;

-- ---------- 5) the admin's filter ----------
-- The definition of 20260929200205_ad4286d3-….sql with _unanswered_hours: the
-- requests still «new» created more than that many hours ago, the oldest first.
drop function if exists public.admin_list_bookings(text, uuid, date, date, text, integer, integer);
create or replace function public.admin_list_bookings(
  _status text default null,
  _tour_id uuid default null,
  _date_from date default null,
  _date_to date default null,
  _search text default null,
  _limit integer default 50,
  _offset integer default 0,
  _unanswered_hours integer default null
)
returns table (
  id uuid,
  status text,
  desired_date date,
  participants_count integer,
  comment text,
  cancel_reason text,
  contact_name text,
  contact_phone text,
  contact_email text,
  created_at timestamptz,
  status_changed_at timestamptz,
  tour_id uuid,
  tour_title text,
  tour_slug text,
  price_kgs integer,
  organizer_name text,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  _q text := nullif(btrim(coalesce(_search, '')), '');
  _pattern text;
  _hours integer := case when _unanswered_hours > 0 then _unanswered_hours end;
begin
  perform public.assert_admin();
  if _q is not null then
    _pattern := '%' || replace(replace(replace(_q, chr(92), chr(92) || chr(92)), '%', chr(92) || '%'),
      '_', chr(92) || '_') || '%';
  end if;

  return query
  select b.id, b.status, b.desired_date, b.participants_count, b.comment, b.cancel_reason,
    b.contact_name, b.contact_phone, b.contact_email, b.created_at, b.status_changed_at,
    t.id, t.title, t.slug, t.price_kgs, o.display_name,
    count(*) over ()
  from public.bookings b
  join public.tours t on t.id = b.tour_id
  join public.organizer_profiles o on o.id = t.organizer_id
  where (_status is null or b.status = _status)
    and (_tour_id is null or b.tour_id = _tour_id)
    and (_date_from is null or b.desired_date >= _date_from)
    and (_date_to is null or b.desired_date <= _date_to)
    and (_pattern is null or b.contact_name ilike _pattern or b.contact_phone ilike _pattern
      or b.contact_email ilike _pattern)
    and (_hours is null or (b.status = 'new' and b.created_at <= now() - make_interval(hours => _hours)))
  order by case when _hours is not null then b.created_at end asc, b.created_at desc, b.id
  limit least(greatest(coalesce(_limit, 50), 1), 100)
  offset greatest(coalesce(_offset, 0), 0);
end
$$;

revoke all on function public.admin_list_bookings(text, uuid, date, date, text, integer, integer, integer)
  from public, anon;
grant execute on function public.admin_list_bookings(text, uuid, date, date, text, integer, integer, integer)
  to authenticated;

-- ---------- 6) the time to answer ----------
-- The requests to one organizer's tours created since _since (no demo): how
-- many were answered (the first move from «new» to «accepted» or «rejected»),
-- the average and the median time to answer in minutes, and how many still
-- wait more than 24 hours. For the cabinet now and the admin's user card (M4)
-- later.
create or replace function public._organizer_response_stats(_organizer_user uuid, _since timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with requests as (
    select b.id, b.status, b.created_at,
      (select min(h.created_at) from public.booking_status_history h
       where h.booking_id = b.id and h.from_status = 'new' and h.to_status in ('accepted', 'rejected')) as answered_at
    from public.bookings b
    join public.tours t on t.id = b.tour_id
    join public.organizer_profiles o on o.id = t.organizer_id
    where o.user_id = _organizer_user
      and b.created_at >= _since
      and not coalesce(b.is_demo, false)
  ), answered as (
    select extract(epoch from (r.answered_at - r.created_at)) / 60 as minutes
    from requests r where r.answered_at is not null
  )
  select jsonb_build_object(
    'requests', (select count(*) from requests),
    'answered', (select count(*) from answered),
    'avg_minutes', (select round(avg(greatest(minutes, 0)))::integer from answered),
    'median_minutes', (select round(percentile_cont(0.5) within group (order by greatest(minutes, 0)))::integer
                       from answered),
    'waiting_over_day', (select count(*) from requests r
                         where r.status = 'new' and r.created_at <= now() - interval '24 hours')
  )
$$;

revoke all on function public._organizer_response_stats(uuid, timestamptz) from public, anon, authenticated;

-- The signed-in organizer's own numbers over the last 30 days.
create or replace function public.organizer_response_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  return public._organizer_response_stats(_uid, now() - interval '30 days');
end
$$;

revoke all on function public.organizer_response_stats() from public, anon;
grant execute on function public.organizer_response_stats() to authenticated;
