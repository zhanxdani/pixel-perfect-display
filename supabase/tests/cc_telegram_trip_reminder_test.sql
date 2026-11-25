-- Tests for «Завтра поездка» in Telegram —
-- supabase/migrations/20261118120000_cc_telegram_trip_reminder.sql
-- (docs/kochkor-helper.md, «В Telegram»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_telegram_trip_reminder_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …». The
-- migration runs here (twice), so the database may have it or not.

begin;

\ir ../migrations/20261118120000_cc_telegram_trip_reminder.sql
\ir ../migrations/20261118120000_cc_telegram_trip_reminder.sql

-- A database that already has 20261126100000_cc_tour_departures.sql: its
-- five-argument telegram_notifications_claim() would stand next to the one
-- this migration brings back. These checks are about this migration's version.
drop function if exists public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean);

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if not coalesce(_ok, false) then
    raise exception 'FAIL %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

-- People, an organizer, a tour; Telegram for the travellers.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'org-trip@test.kg'),
  ('00000000-0000-4000-8000-0000000000b1', 'trav1-trip@test.kg'),
  ('00000000-0000-4000-8000-0000000000b2', 'trav2-trip@test.kg'),
  ('00000000-0000-4000-8000-0000000000b3', 'trav3-trip@test.kg');
insert into public.organizer_profiles (id, user_id, display_name, type, phone, telegram)
values ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000a1',
  'Тоо Трек', 'company', '+996 555 000 111', '@too_trek');
insert into public.tours (id, organizer_id, slug, title, price_kgs, duration_hours, format, status,
  published_at, what_to_bring)
values ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000c1',
  'trip-reminder-test', 'Поход к озеру', 3000, 10, 'group', 'published', now(),
  array['Фонарик', 'Термос']);
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message, notify_bookings, bot_blocked_at) values
  ('00000000-0000-4000-8000-0000000000b1', 990001, 990001, true, true, null),
  ('00000000-0000-4000-8000-0000000000b2', 990002, 990002, true, false, null),
  ('00000000-0000-4000-8000-0000000000b3', 990003, 990003, true, true, now());

-- Bookings: accepted tomorrow (b1 — yes; b2 — bot off for bookings; b3 — bot blocked),
-- accepted the day after, new tomorrow.
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, language) values
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000b1',
    'Бермет', '+996 1', (now() at time zone 'Asia/Bishkek')::date + 1, 'accepted', 'ky'),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000b2',
    'Айбек', '+996 2', (now() at time zone 'Asia/Bishkek')::date + 1, 'accepted', 'ru'),
  ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000b3',
    'Нуриза', '+996 3', (now() at time zone 'Asia/Bishkek')::date + 1, 'accepted', 'ru');
update public.bookings set desired_date = (now() at time zone 'Asia/Bishkek')::date + 2
where id = '00000000-0000-4000-8000-0000000000e3';
-- The queue from the inserts (booking_accepted on insert is not sent): none for trip_reminder yet.
select pg_temp.check(
  (select count(*) from public.telegram_notifications where kind = 'trip_reminder') = 0,
  'nothing is queued before the job runs');

select pg_temp.check(public.telegram_trip_reminders_enqueue() = 1,
  'one reminder: the accepted booking for tomorrow whose traveller has the bot on');
select pg_temp.check(public.telegram_trip_reminders_enqueue() = 0, 'a second run queues nothing (dedupe_key)');

select pg_temp.check(
  (select n.chat_id = 990001 and n.lang = 'ky' and n.user_id = '00000000-0000-4000-8000-0000000000b1'
      and n.data ->> 'tour_slug' = 'trip-reminder-test'
      and n.data ->> 'telegram' = '@too_trek'
      and n.data -> 'what_to_bring' = '["Фонарик", "Термос"]'::jsonb
    from public.telegram_notifications n where n.dedupe_key = 'trip_reminder:00000000-0000-4000-8000-0000000000e1'),
  'the reminder: the chat, the booking''s language, the contacts and the organizer''s list');

-- A demo tour sends nothing.
update public.tours set is_demo = true where id = '00000000-0000-4000-8000-0000000000d1';
update public.telegram_accounts set notify_bookings = true where user_id = '00000000-0000-4000-8000-0000000000b2';
select pg_temp.check(public.telegram_trip_reminders_enqueue() = 0, 'a demo tour: no reminders');
update public.tours set is_demo = false where id = '00000000-0000-4000-8000-0000000000d1';
select pg_temp.check(public.telegram_trip_reminders_enqueue() = 1, 'the bot switched on again: its reminder comes');

-- The queue hands it out only to a caller that renders it.
select pg_temp.check(
  (select count(*) from jsonb_array_elements(public.telegram_notifications_claim(100, true, true)) j
    where j ->> 'kind' = 'trip_reminder') = 0,
  'claim without p_trip_reminders: no trip_reminder');
select pg_temp.check(
  (select count(*) from jsonb_array_elements(public.telegram_notifications_claim(100, true, true, true)) j
    where j ->> 'kind' = 'trip_reminder') = 2,
  'claim with p_trip_reminders: both reminders');

-- Rights: the service only.
select pg_temp.check(
  not has_function_privilege('anon', 'public.telegram_trip_reminders_enqueue()', 'execute')
    and not has_function_privilege('authenticated', 'public.telegram_trip_reminders_enqueue()', 'execute')
    and has_function_privilege('service_role', 'public.telegram_trip_reminders_enqueue()', 'execute'),
  'telegram_trip_reminders_enqueue: service_role only');
select pg_temp.check(
  not has_function_privilege('authenticated', 'public.telegram_notifications_claim(integer, boolean, boolean, boolean)', 'execute')
    and has_function_privilege('service_role', 'public.telegram_notifications_claim(integer, boolean, boolean, boolean)', 'execute'),
  'telegram_notifications_claim: service_role only');

-- The daily run: the same rights; without function_url it only queues.
select pg_temp.check(
  not has_function_privilege('authenticated', 'public.telegram_trip_reminders_kick()', 'execute')
    and has_function_privilege('service_role', 'public.telegram_trip_reminders_kick()', 'execute'),
  'telegram_trip_reminders_kick: service_role only');
update public.telegram_settings set function_url = null where id;
select public.telegram_trip_reminders_kick();
select pg_temp.check(true, 'telegram_trip_reminders_kick runs without function_url');

rollback;
