-- Tests for drizzle/migrations/0027_cc_telegram.sql (docs/telegram.md):
-- the nickname and the profile, the Telegram tables and their rights, both
-- notification channels, acting from the bot, the organizer requirement.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_telegram_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …»; the
-- first failing check aborts.

begin;

-- ---------- helpers ----------
create function pg_temp.act_as(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', 'authenticated')::text end, true);
end $$;
create function pg_temp.act_as_system() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
create function pg_temp.act_as_service() returns void language plpgsql as $$
begin
  perform set_config('role', 'service_role', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if _ok is distinct from true then
    raise exception 'FAIL: %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;
create function pg_temp.check_error(_sql text, _expected text, _name text) returns void
language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    if position(lower(_expected) in lower(sqlerrm)) = 0 then
      raise exception 'FAIL: % — unexpected error: %', _name, sqlerrm;
    end if;
    raise notice 'PASS % (%)', _name, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % — no error, expected «%»', _name, _expected;
end $$;

-- ---------- fixtures ----------
-- …01 a tourist (email, English), …02 an organizer (email), …03 a Telegram-only
-- tourist (synthetic address), …04 an organizer without Telegram, …05 an admin.
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('7e000000-0000-0000-0000-000000000001', 'tg-tourist@test.kg', '{"name": "Айгуль Каримова"}', now()),
  ('7e000000-0000-0000-0000-000000000002', 'tg-org@test.kg', '{"initial_mode": "organizer", "name": "Нурлан"}', now()),
  ('7e000000-0000-0000-0000-000000000003', 'tg777@users.tourricon.app', '{"provider": "telegram", "name": "Бакыт"}', now()),
  ('7e000000-0000-0000-0000-000000000004', 'tg-org2@test.kg', '{"initial_mode": "organizer", "name": "Тихий"}', now()),
  ('7e000000-0000-0000-0000-000000000005', 'tg-admin@test.kg', '{"name": "Админ"}', now());
update public.profiles set is_admin = true where id = '7e000000-0000-0000-0000-000000000005';
update public.profiles set preferred_language = 'en' where id = '7e000000-0000-0000-0000-000000000001';
insert into public.organizer_profiles (id, user_id, display_name, phone, telegram) values
  ('7e300000-0000-0000-0000-000000000002', '7e000000-0000-0000-0000-000000000002', 'Нурлан Абдыкадыров', '+996 555 000 222', '@nurlan'),
  ('7e300000-0000-0000-0000-000000000004', '7e000000-0000-0000-0000-000000000004', 'Без Telegram', null, null);
insert into public.regions (id, name_ru, name_en, slug)
values ('7e100000-0000-0000-0000-000000000001', 'Тестовая область', 'Test', 'tg-test-region');
insert into public.locations (id, region_id, name_ru, name_en, slug)
values ('7e200000-0000-0000-0000-000000000001', '7e100000-0000-0000-0000-000000000001', 'Тест', 'Test', 'tg-test-location');
insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs, duration_hours, max_participants, status, published_at) values
  ('7e400000-0000-0000-0000-000000000002', '7e300000-0000-0000-0000-000000000002', 'tg-tour', 'Поход с Нурланом', 'Коротко', 'Подробно', 2500, 6, 10, 'published', now()),
  ('7e400000-0000-0000-0000-000000000004', '7e300000-0000-0000-0000-000000000004', 'tg-draft', 'Черновик', 'Коротко', 'Подробно', 2500, 6, 10, 'draft', null),
  ('7e400000-0000-0000-0000-000000000005', '7e300000-0000-0000-0000-000000000002', 'tg-draft-2', 'Черновик Нурлана', 'Коротко', 'Подробно', 2500, 6, 10, 'draft', null);
insert into public.tour_media (tour_id, url, sort_order) values
  ('7e400000-0000-0000-0000-000000000004', 'https://example.test/1.jpg', 0),
  ('7e400000-0000-0000-0000-000000000005', 'https://example.test/2.jpg', 0);
insert into public.tour_locations (tour_id, location_id) values
  ('7e400000-0000-0000-0000-000000000004', '7e200000-0000-0000-0000-000000000001'),
  ('7e400000-0000-0000-0000-000000000005', '7e200000-0000-0000-0000-000000000001');

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated, anon, service_role;

-- ---------- 0) the migration ----------
select pg_temp.check(not exists (select 1 from pg_proc p
    where p.pronamespace = 'public'::regnamespace and (p.proname like 'telegram%' or p.proname like '%booking_status')
      -- The one exception: the daily «Завтра поездка» run starts telegram-notify itself,
      -- as contest_emails_kick() does (20261118120000_cc_telegram_trip_reminder.sql).
      and p.proname <> 'telegram_trip_reminders_kick'
      -- …and the every-minute safety net (20261129180000_cc_worker_schedule.sql).
      and p.proname <> 'telegram_notify_kick'
      and (p.prosrc ~ 'net\.http' or p.prosrc ~ 'cron\.')),
  '0) no function makes HTTP calls or touches pg_cron (but the reminder run and the kick)');
select pg_temp.check(not exists (select 1 from pg_constraint c
    where c.contype = 'f' and c.confrelid = 'auth.users'::regclass
      and c.conrelid in ('public.telegram_accounts'::regclass, 'public.telegram_auth_requests'::regclass,
        'public.telegram_link_tokens'::regclass, 'public.telegram_notifications'::regclass,
        'public.telegram_pending_actions'::regclass, 'public.telegram_settings'::regclass)),
  '0) no link to auth.users');
-- The migration's backfill splits «Имя Фамилия» of the people who existed then;
-- a new sign-up keeps its one name until the profile is completed.
select pg_temp.check(
  (select first_name is null and last_name is null and name = 'Айгуль Каримова' and notify_email
   from public.profiles where id = '7e000000-0000-0000-0000-000000000001'),
  '0) a new sign-up: one name, no first/last yet, emails on');

-- ---------- 1) nickname and profile ----------
select pg_temp.act_as('7e000000-0000-0000-0000-000000000001');
select pg_temp.check(public.username_available('@Aigul_KG') and not public.username_available('ab')
  and not public.username_available('Айгуль') and not public.username_available('a'||repeat('b', 32)),
  '1) username rules: 5–32 of [a-z0-9_], case and «@» ignored');
select pg_temp.check(public.profile_is_complete() = false, '1) a fresh profile is not complete');
select pg_temp.check_error($$select public.save_my_profile('Айгуль', 'Каримова', 'ab')$$, 'username_invalid',
  '1) a short nickname is refused');
select pg_temp.check_error($$select public.save_my_profile('', 'Каримова', 'aigul_kg')$$, 'profile_invalid_first_name',
  '1) the first name is required');
select pg_temp.check(
  (public.save_my_profile('Айгуль', 'Каримова', '@Aigul_KG', 'Люблю горы', '+996 700 111 222') ->> 'completed')::boolean = false,
  '1) saved without a photo: not complete yet');
select pg_temp.check(
  (select username = 'aigul_kg' and first_name = 'Айгуль' and name = 'Айгуль Каримова' and bio = 'Люблю горы'
     and phone = '+996 700 111 222' and profile_completed_at is null
   from public.profiles where id = '7e000000-0000-0000-0000-000000000001'),
  '1) the nickname is lower-cased without «@», name = first + last');
select pg_temp.check(public.username_available('aigul_kg'), '1) one''s own nickname counts as available');
select pg_temp.act_as('7e000000-0000-0000-0000-000000000002');
select pg_temp.check(not public.username_available('AIGUL_kg'), '1) …but not for someone else');
select pg_temp.check_error($$select public.save_my_profile('Нурлан', 'Абдыкадыров', 'aigul_kg')$$, 'username_taken',
  '1) a taken nickname is refused');
select pg_temp.check_error($$select public.save_my_profile('Нурлан', 'Абдыкадыров', 'nurlan_kg', repeat('x', 501))$$, 'profile_invalid_bio',
  '1) a long bio is refused');
select pg_temp.act_as_system();
update public.profiles set avatar_url = 'https://x.test/a.jpg' where id = '7e000000-0000-0000-0000-000000000001';
select pg_temp.act_as('7e000000-0000-0000-0000-000000000001');
select pg_temp.check((public.save_my_profile('Айгуль', 'Каримова', 'aigul_kg') ->> 'completed')::boolean,
  '1) with a photo the profile is complete');
select pg_temp.check(public.profile_is_complete(), '1) …and profile_is_complete() agrees');
select pg_temp.check(public.profile_is_complete('7e000000-0000-0000-0000-000000000002') = false,
  '1) someone else''s completeness reads as false');

-- ---------- 2) Telegram tables and rights ----------
select pg_temp.act_as('7e000000-0000-0000-0000-000000000001');
select pg_temp.check_error($$select * from public.telegram_auth_requests$$, 'permission denied', '2) sign-in state is closed');
select pg_temp.check_error($$select * from public.telegram_link_tokens$$, 'permission denied', '2) link tokens are closed');
select pg_temp.check_error($$select * from public.telegram_notifications$$, 'permission denied', '2) the queue is closed');
select pg_temp.check_error($$select * from public.telegram_settings$$, 'permission denied', '2) the settings (cron secret) are closed');
select pg_temp.check_error($$select public.telegram_change_booking_status(1, gen_random_uuid(), 'accepted')$$, 'permission denied',
  '2) a signed-in person cannot act as the bot');
select pg_temp.check_error($$select public.telegram_link_chat('x', 1, 1)$$, 'permission denied',
  '2) a signed-in person cannot link chats');
select pg_temp.check((public.my_telegram_status() ->> 'linked')::boolean = false
  and (public.my_telegram_status() ->> 'notify_email')::boolean = true
  and (public.my_telegram_status() ->> 'telegram_only_login')::boolean = false,
  '2) my_telegram_status before linking');
select pg_temp.check_error($$select public.set_telegram_notifications(false)$$, 'telegram_not_connected',
  '2) notifications cannot be set before linking');
set local role anon;
select pg_temp.check_error($$select public.create_telegram_link_token()$$, 'permission denied', '2) a guest gets no link token');
select pg_temp.check(public.telegram_bot_username() is null, '2) the bot name is empty until the webhook setup');

-- Linking through /start <token>: the organizer connects the bot.
select pg_temp.act_as('7e000000-0000-0000-0000-000000000002');
create temp table tok as select public.create_telegram_link_token() as t;
grant all on tok to service_role, anon;
select pg_temp.check((select length(t) = 64 and t ~ '^[0-9a-f]+$' from tok), '2) the token is 64 hex characters');
select pg_temp.act_as_service();
select pg_temp.check((public.telegram_link_chat('nope', 100200, 100200) ->> 'status') = 'invalid',
  '2) an unknown token is refused');
select pg_temp.check(
  (public.telegram_link_chat((select t from tok), 100200, 100200, 'nurlan', 'Нурлан', null) ->> 'status') = 'linked',
  '2) /start <token> links the chat');
select pg_temp.check((public.telegram_link_chat((select t from tok), 100200, 100200) ->> 'status') = 'invalid',
  '2) a token works once');
select public.telegram_set_bot('TourriconBot');
select pg_temp.act_as('7e000000-0000-0000-0000-000000000002');
select pg_temp.check((public.my_telegram_status() ->> 'linked')::boolean
  and (public.my_telegram_status() ->> 'bot_can_message')::boolean
  and public.my_telegram_status() ->> 'telegram_username' = 'nurlan'
  and public.my_telegram_status() ->> 'bot_username' = 'TourriconBot',
  '2) my_telegram_status after linking');
select pg_temp.check(public.telegram_connected(), '2) telegram_connected() for the organizer');
select pg_temp.act_as('7e000000-0000-0000-0000-000000000001');
select pg_temp.check(
  not exists (select 1 from public.telegram_accounts where user_id = '7e000000-0000-0000-0000-000000000002'),
  '2) another person does not see the organizer''s Telegram row');
select pg_temp.check(not public.telegram_connected('7e000000-0000-0000-0000-000000000002'),
  '2) …nor whether they are connected');

-- Another person cannot take the same Telegram id.
select pg_temp.act_as('7e000000-0000-0000-0000-000000000001');
create temp table tok2 as select public.create_telegram_link_token() as t;
grant all on tok2 to service_role, anon;
select pg_temp.act_as_service();
select pg_temp.check((public.telegram_link_chat((select t from tok2), 100200, 100200) ->> 'status') = 'other_account',
  '2) a Telegram id already linked elsewhere is refused');

-- Signing in with Telegram: the synthetic account, prefilled profile.
select pg_temp.check(
  (public.telegram_sign_in('7e000000-0000-0000-0000-000000000003', 777,
    '{"preferred_username": "Bakyt_77", "given_name": "Бакыт", "family_name": "Осмонов", "picture": "https://t.me/p.jpg", "phone_number": "996555123456"}') ->> 'first_login')::boolean,
  '2) the first Telegram sign-in');
select pg_temp.check(
  (select username = 'bakyt_77' and first_name = 'Бакыт' and last_name = 'Осмонов' and phone = '+996555123456'
   from public.profiles where id = '7e000000-0000-0000-0000-000000000003'),
  '2) …prefills nickname, names and phone');
select pg_temp.check(public.telegram_set_avatar('7e000000-0000-0000-0000-000000000003', 'https://x.test/tg.jpg'),
  '2) the Telegram photo is taken when the person has none');
select pg_temp.check(not public.telegram_set_avatar('7e000000-0000-0000-0000-000000000003', 'https://x.test/other.jpg'),
  '2) …never over the one they have');
select pg_temp.check(
  (public.telegram_sign_in('7e000000-0000-0000-0000-000000000003', 777, '{"preferred_username": "bakyt_new", "given_name": "Б"}') ->> 'first_login')::boolean = false,
  '2) a later sign-in is not the first');
select pg_temp.check(
  (select username = 'bakyt_77' and first_name = 'Бакыт' from public.profiles where id = '7e000000-0000-0000-0000-000000000003')
  and (select telegram_username = 'bakyt_new' from public.telegram_accounts where telegram_id = 777),
  '2) …it refreshes the Telegram row but not the profile');
select pg_temp.check_error($$select public.telegram_sign_in('7e000000-0000-0000-0000-000000000001', 777, '{}')$$, 'telegram_other_account',
  '2) one Telegram id, one account');
select pg_temp.act_as('7e000000-0000-0000-0000-000000000003');
select pg_temp.check((public.my_telegram_status() ->> 'telegram_only_login')::boolean,
  '2) a Telegram-made account knows it has no other way in');
select pg_temp.check_error($$select public.unlink_telegram()$$, 'telegram_only_login',
  '2) …and cannot unlink Telegram');
select pg_temp.act_as('7e000000-0000-0000-0000-000000000002');
select public.set_telegram_notifications(false);
select public.set_telegram_notifications(true);
select public.set_email_notifications(false);
select pg_temp.check((public.my_telegram_status() ->> 'notify_email')::boolean = false, '2) email notifications off');
select public.set_email_notifications(true);

-- ---------- 3) both channels ----------
select pg_temp.act_as('7e000000-0000-0000-0000-000000000001');
insert into ids select 'b1', public.create_booking('7e400000-0000-0000-0000-000000000002', 'Айгуль', '+996 700 111 222',
  '', (now() at time zone 'Asia/Bishkek')::date + 5, 2, 'Вдвоём');
select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) from public.booking_emails where booking_id = (select id from ids where name = 'b1') and kind = 'booking_new') = 1
  and (select count(*) from public.telegram_notifications where booking_id = (select id from ids where name = 'b1') and kind = 'booking_new') = 1,
  '3) a new booking: the organizer gets an email and a Telegram message');
select pg_temp.check(
  (select chat_id = 100200 and lang = 'ru' and data ->> 'tourist_name' = 'Айгуль' and data ->> 'comment' = 'Вдвоём'
   from public.telegram_notifications where booking_id = (select id from ids where name = 'b1') and kind = 'booking_new'),
  '3) …to the organizer''s chat, with the same data as the email');
select pg_temp.check(
  (select count(*) from public.telegram_notifications where user_id = '7e000000-0000-0000-0000-000000000001') = 0,
  '3) the tourist without Telegram gets no Telegram message');

-- The Telegram-only tourist books: no email, a Telegram message once the bot may write.
select pg_temp.act_as_service();
select public.telegram_chat_state(777, 777, false);
select pg_temp.act_as('7e000000-0000-0000-0000-000000000003');
insert into ids select 'b2', public.create_booking('7e400000-0000-0000-0000-000000000002', 'Бакыт', '+996 555 123 456',
  '', (now() at time zone 'Asia/Bishkek')::date + 6, 1, '');
select pg_temp.act_as('7e000000-0000-0000-0000-000000000002');
select public.change_booking_status((select id from ids where name = 'b2'), 'accepted');
select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) from public.booking_emails where booking_id = (select id from ids where name = 'b2') and kind = 'booking_accepted') = 0,
  '3) no email to the synthetic address');
select pg_temp.check(
  (select chat_id = 777 and data ->> 'phone' = '+996 555 000 222'
   from public.telegram_notifications where booking_id = (select id from ids where name = 'b2') and kind = 'booking_accepted'),
  '3) …the Telegram message with the organizer''s contacts instead');

-- notify_email off: no email; the bot blocked: no Telegram.
select pg_temp.act_as('7e000000-0000-0000-0000-000000000002');
select public.set_email_notifications(false);
select pg_temp.act_as_service();
select public.telegram_chat_state(100200, 100200, true);
select pg_temp.act_as('7e000000-0000-0000-0000-000000000003');
insert into ids select 'b3', public.create_booking('7e400000-0000-0000-0000-000000000002', 'Бакыт', '+996 555 123 456',
  '', (now() at time zone 'Asia/Bishkek')::date + 7, 1, '');
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from public.booking_emails where booking_id = (select id from ids where name = 'b3'))
  and not exists (select 1 from public.telegram_notifications where booking_id = (select id from ids where name = 'b3')),
  '3) emails off and the bot blocked: nothing is queued');
select pg_temp.act_as('7e000000-0000-0000-0000-000000000002');
select public.set_email_notifications(true);
select pg_temp.act_as_service();
select public.telegram_chat_state(100200, 100200, false);
select pg_temp.act_as_system();
select pg_temp.check(
  (select bot_blocked_at is null and bot_can_message from public.telegram_accounts where telegram_id = 100200),
  '3) unblocking restores the chat');

-- ---------- 4) acting from the bot ----------
select pg_temp.act_as_service();
select pg_temp.check(
  (public.telegram_change_booking_status(100200, (select id from ids where name = 'b1'), 'accepted') ->> 'status') = 'accepted',
  '4) the organizer accepts from Telegram');
select pg_temp.check(
  (select changed_by = '7e000000-0000-0000-0000-000000000002' and changed_by_role = 'organizer'
   from public.booking_status_history where booking_id = (select id from ids where name = 'b1') and to_status = 'accepted'),
  '4) …the history names the organizer, as on the site');
select pg_temp.check(
  exists (select 1 from public.booking_emails where booking_id = (select id from ids where name = 'b1') and kind = 'booking_accepted'),
  '4) …and the tourist is told');
select pg_temp.check_error(
  $$select public.telegram_change_booking_status(777, (select id from ids where name = 'b1'), 'accepted')$$, 'booking_not_found',
  '4) a tourist''s Telegram cannot touch someone else''s booking');
select pg_temp.check_error(
  $$select public.telegram_change_booking_status(777, (select id from ids where name = 'b3'), 'accepted')$$, 'transition_not_allowed',
  '4) a tourist cannot accept their own booking');
select pg_temp.check_error(
  $$select public.telegram_change_booking_status(100200, (select id from ids where name = 'b1'), 'rejected', 'late')$$, 'transition_not_allowed',
  '4) the site''s rules hold: an accepted booking cannot be rejected');
select pg_temp.check_error(
  $$select public.telegram_change_booking_status(100200, (select id from ids where name = 'b3'), 'rejected')$$, 'reason_required',
  '4) a rejection needs a reason');
select pg_temp.check_error(
  $$select public.telegram_change_booking_status(424242, (select id from ids where name = 'b3'), 'accepted')$$, 'telegram_not_connected',
  '4) an unknown Telegram id cannot act');
select pg_temp.check(
  (public.telegram_booking_brief(100200, (select id from ids where name = 'b3')) ->> 'status') = 'new'
  and public.telegram_booking_brief(777, (select id from ids where name = 'b3')) is null,
  '4) the brief is for the organizer''s own bookings only');
select pg_temp.check(
  (public.telegram_change_booking_status(100200, (select id from ids where name = 'b3'), 'rejected', 'Группа набрана') ->> 'status') = 'rejected',
  '4) the organizer rejects with a reason from Telegram');
-- The site's function still works as before.
select pg_temp.act_as('7e000000-0000-0000-0000-000000000001');
select pg_temp.check_error(
  $$select public.change_booking_status((select id from ids where name = 'b1'), 'accepted')$$, 'transition_not_allowed',
  '4) change_booking_status on the site keeps its rules');

-- The queue and the ping.
select pg_temp.act_as_service();
create temp table batch as select public.telegram_notifications_claim(100) as b;
grant all on batch to authenticated, anon;
select pg_temp.check((select jsonb_array_length(b) from batch) = (select count(*) from public.telegram_notifications)
  and (select bool_and(e ? 'chat_id' and e ->> 'site_url' = 'https://tourricon.app') from batch, jsonb_array_elements(b) e),
  '4) claim takes every pending message');
select pg_temp.check(jsonb_array_length(public.telegram_notifications_claim(100)) = 0, '4) nothing twice');
select public.telegram_notifications_mark((select (e ->> 'id')::uuid from batch, jsonb_array_elements(b) e limit 1), false, '403 blocked', null, true);
select pg_temp.act_as_system();
select pg_temp.check(
  (select status from public.telegram_notifications where id = (select (e ->> 'id')::uuid from batch, jsonb_array_elements(b) e limit 1)) = 'failed',
  '4) a final failure (blocked) is failed at once');
select pg_temp.act_as('7e000000-0000-0000-0000-000000000002');
select pg_temp.check(public.telegram_notifications_ping(), '4) the ping from the site starts a run');
select pg_temp.check(not public.telegram_notifications_ping(), '4) …but not twice in 10 seconds');
select public.queue_telegram_test_message();
select pg_temp.act_as_system();
select pg_temp.check(exists (select 1 from public.telegram_notifications where kind = 'test' and chat_id = 100200),
  '4) a test message is queued');

-- ---------- 5) organizers need the bot ----------
select pg_temp.act_as('7e000000-0000-0000-0000-000000000004');
select pg_temp.check_error($$select public.submit_tour_for_review('7e400000-0000-0000-0000-000000000004')$$, 'telegram_not_connected',
  '5) without Telegram a tour cannot be sent for review');
select pg_temp.check((select status from public.tours where id = '7e400000-0000-0000-0000-000000000004') = 'draft',
  '5) …and stays a draft');
select pg_temp.act_as('7e000000-0000-0000-0000-000000000002');
select public.submit_tour_for_review('7e400000-0000-0000-0000-000000000005');
select pg_temp.act_as_system();
select pg_temp.check((select status from public.tours where id = '7e400000-0000-0000-0000-000000000005') = 'pending_review',
  '5) with Telegram the tour goes to moderation');

rollback;
