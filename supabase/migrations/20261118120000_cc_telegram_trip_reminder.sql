-- The ram in Telegram (docs/kochkor-helper.md, «В Telegram»; docs/telegram.md):
-- the evening before a trip the traveller gets «Завтра поездка…» with the
-- organizer's contacts, what to bring and a button to the full list.
--
-- 1) A new kind of message, trip_reminder.
-- 2) telegram_notifications_claim() hands it out only with p_trip_reminders:
--    an older telegram-notify (without its template) never sees it.
-- 3) telegram_trip_reminders_enqueue(): accepted bookings for tomorrow (Bishkek
--    time), one message per booking (dedupe_key), the same conditions for the
--    chat as booking_notify(). pg_cron calls it once a day (the job is made in
--    the live database, like the other jobs: docs/deploy.md).

alter table public.telegram_notifications drop constraint if exists telegram_notifications_kind_check;
alter table public.telegram_notifications add constraint telegram_notifications_kind_check
  check (kind = any (array['booking_new', 'booking_accepted', 'booking_rejected',
    'booking_cancelled_by_tourist', 'booking_cancelled_by_organizer', 'booking_completed',
    'test', 'tour_edited', 'whatsapp_login', 'trip_reminder']));

-- The live definition (20261106090000_cc_whatsapp_message_login.sql) with p_trip_reminders.
drop function if exists public.telegram_notifications_claim(integer, boolean, boolean);

create or replace function public.telegram_notifications_claim(
  p_limit integer default 20,
  -- The caller renders tour_edited (supabase/functions/telegram-notify).
  p_tour_edits boolean default false,
  -- …and whatsapp_login (docs/whatsapp.md).
  p_whatsapp_login boolean default false,
  -- …and trip_reminder (docs/kochkor-helper.md).
  p_trip_reminders boolean default false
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

revoke all on function public.telegram_notifications_claim(integer, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.telegram_notifications_claim(integer, boolean, boolean, boolean) to service_role;

-- «Завтра поездка»: accepted bookings for tomorrow in Bishkek, whose traveller
-- has the bot and booking updates on. Demo bookings, tours and organizers
-- send nothing (as booking_emails_queue()). Returns how many were queued.
create or replace function public.telegram_trip_reminders_enqueue()
returns integer
language plpgsql
security definer
set search_path = public
as $function$
declare
  _tomorrow date := (now() at time zone 'Asia/Bishkek')::date + 1;
  _n integer;
begin
  insert into public.telegram_notifications (dedupe_key, kind, booking_id, user_id, chat_id, lang, data)
  select 'trip_reminder:' || b.id, 'trip_reminder', b.id, b.tourist_id, a.chat_id,
    coalesce(b.language, 'ru'),
    jsonb_build_object(
      'tour_title', t.title,
      'tour_slug', t.slug,
      'organizer_name', o.display_name,
      'desired_date', b.desired_date,
      'participants', b.participants_count,
      'phone', o.phone,
      'whatsapp', o.whatsapp,
      'telegram', o.telegram,
      'what_to_bring', to_jsonb(coalesce(t.what_to_bring[1:8], '{}'::text[]))
    )
  from public.bookings b
  join public.tours t on t.id = b.tour_id
  join public.organizer_profiles o on o.id = t.organizer_id
  join public.telegram_accounts a on a.user_id = b.tourist_id
  where b.status = 'accepted'
    and b.desired_date = _tomorrow
    and not coalesce(b.is_demo, false)
    and not coalesce(t.is_demo, false)
    and not coalesce(o.is_demo, false)
    and a.chat_id is not null
    and a.bot_can_message
    and a.notify_bookings
    and a.bot_blocked_at is null
  on conflict (dedupe_key) do nothing;
  get diagnostics _n = row_count;
  return _n;
end
$function$;

revoke all on function public.telegram_trip_reminders_enqueue() from public, anon, authenticated;
grant execute on function public.telegram_trip_reminders_enqueue() to service_role;

-- 4) The daily run (as contest_emails_kick, 0008_cc_contests_admin_emails.sql):
--    queue tomorrow's reminders and start telegram-notify right away with the
--    cron secret. The function's address is per project: set
--    telegram_settings.function_url in the live database (docs/deploy.md);
--    without it (or pg_net) the reminders wait for the next run from the site.
alter table public.telegram_settings add column if not exists function_url text;

create or replace function public.telegram_trip_reminders_kick()
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _s public.telegram_settings%rowtype;
begin
  perform public.telegram_trip_reminders_enqueue();
  if not exists (
    select 1 from public.telegram_notifications where status = 'pending' and kind = 'trip_reminder'
  ) then
    return;
  end if;
  select * into _s from public.telegram_settings where id;
  if _s.function_url is null or not exists (select 1 from pg_extension where extname = 'pg_net') then
    return;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 10000)'
    using _s.function_url, '{}'::jsonb,
      jsonb_build_object('content-type', 'application/json', 'x-cron-secret', _s.cron_secret::text);
end
$function$;

revoke all on function public.telegram_trip_reminders_kick() from public, anon, authenticated;
grant execute on function public.telegram_trip_reminders_kick() to service_role;

-- 19:00 in Bishkek (13:00 UTC), where pg_cron and pg_net are there (not in the e2e stand).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
    and exists (select 1 from pg_extension where extname = 'pg_net') then
    execute $cron$
      select cron.schedule('telegram-trip-reminders', '0 13 * * *', 'select public.telegram_trip_reminders_kick()')
    $cron$;
  end if;
end
$$;
