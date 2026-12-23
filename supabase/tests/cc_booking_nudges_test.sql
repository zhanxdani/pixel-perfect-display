-- Tests for the reminders about unanswered requests —
-- supabase/migrations/20261129220000_cc_booking_nudges.sql
-- (docs/booking-emails.md, «Напоминания»; docs/telegram.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_booking_nudges_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

-- The migration is not applied again: 20261201100000_cc_tour_rejection.sql
-- replaced its claims and kind lists (scripts/sql-tests-guard.mjs).

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if not coalesce(_ok, false) then
    raise exception 'FAIL %', _name;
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
      raise exception 'FAIL % — unexpected error: %', _name, sqlerrm;
    end if;
    raise notice 'PASS % (%)', _name, sqlerrm;
    return;
  end;
  raise exception 'FAIL % — no error', _name;
end $$;

create function pg_temp.act_as(_uid uuid, _role text default 'authenticated') returns void language plpgsql as $$
begin
  perform set_config('role', _role, true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', _role)::text end, true);
end $$;

create function pg_temp.owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.id(_n integer) returns uuid language sql immutable as $$
  select ('a3000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;

-- Reminders of one kind for a request, in either queue.
create function pg_temp.tg(_booking integer) returns bigint language sql as $$
  select count(*) from public.telegram_notifications
  where kind = 'booking_reminder' and booking_id = pg_temp.id(_booking) $$;
create function pg_temp.mail(_booking integer) returns bigint language sql as $$
  select count(*) from public.booking_emails
  where kind = 'booking_reminder' and booking_id = pg_temp.id(_booking) $$;

-- …1 an organizer with Telegram and email (English), …2 an organizer with
-- neither (emails off, no bot), …3 an admin, …4 a traveller.
insert into auth.users (id, email) values
  (pg_temp.id(1), 'org-nudge@test.kg'),
  (pg_temp.id(2), 'org2-nudge@test.kg'),
  (pg_temp.id(3), 'admin-nudge@test.kg'),
  (pg_temp.id(4), 'trav-nudge@test.kg');
update public.profiles set preferred_language = 'en' where id = pg_temp.id(1);
update public.profiles set notify_email = false where id = pg_temp.id(2);
update public.profiles set is_admin = true where id = pg_temp.id(3);
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message, notify_bookings)
values (pg_temp.id(1), 991001, 991001, true, true);
insert into public.organizer_profiles (id, user_id, display_name, type) values
  (pg_temp.id(11), pg_temp.id(1), 'Тоо Жол', 'company'),
  (pg_temp.id(12), pg_temp.id(2), 'Кок Жайлоо', 'company');
insert into public.tours (id, organizer_id, slug, title, price_kgs, duration_hours, format, status, published_at)
values
  (pg_temp.id(21), pg_temp.id(11), 'nudge-test-1', 'Поход к водопаду', 3000, 8, 'group', 'published', now()),
  (pg_temp.id(22), pg_temp.id(12), 'nudge-test-2', 'Ночь в юрте', 5000, 24, 'group', 'published', now());

-- Requests (guest requests: no traveller account, so one tour takes many):
--   31 new 13 h        → the first reminder
--   32 new 37 h        → the second only
--   33 new 50 h        → the second and the admin's list
--   34 accepted 40 h   → nothing
--   35 new 20 h, trip yesterday → nothing
--   36 new 2 h         → nothing yet
--   37 new 13 h, organizer without channels → the rule fires, nothing is queued
--   38 new 13 h, demo  → nothing
create function pg_temp.req(_n integer, _tour integer, _status text, _hours integer, _day integer,
  _demo boolean default false) returns void language sql as $$
  insert into public.bookings (id, tour_id, contact_name, contact_phone, desired_date, status, language,
    is_demo, created_at)
  values (pg_temp.id(_n), pg_temp.id(_tour), 'Турист ' || _n, '+996 700 000 0' || _n,
    (now() at time zone 'Asia/Bishkek')::date + _day, _status, 'ru', _demo,
    now() - make_interval(hours => _hours)) $$;
select pg_temp.req(31, 21, 'new', 13, 5);
select pg_temp.req(32, 21, 'new', 37, 5);
select pg_temp.req(33, 21, 'new', 50, 5);
select pg_temp.req(34, 21, 'accepted', 40, 5);
select pg_temp.req(35, 21, 'new', 20, -1);
select pg_temp.req(36, 21, 'new', 2, 5);
select pg_temp.req(37, 22, 'new', 13, 5);
select pg_temp.req(38, 21, 'new', 13, 5, true);

select pg_temp.check(
  (select count(*) from public.telegram_notifications where kind = 'booking_reminder') = 0
    and (select count(*) from public.booking_emails where kind = 'booking_reminder') = 0
    and (select count(*) from public.booking_nudge_log) = 0,
  '0) nothing before the run');

-- ---------- 1) the first run ----------
select pg_temp.check(public.booking_nudges() = '{"reminder12": 2, "reminder36": 2, "unanswered48": 1}'::jsonb,
  '1) the run: two first reminders, two second, one request for the admin''s list');
select pg_temp.check(
  (select array_agg(right(booking_id::text, 2) || ':' || rule order by booking_id, rule) from public.booking_nudge_log)
    = array['31:reminder12', '32:reminder36', '33:reminder36', '33:unanswered48', '37:reminder12'],
  '1) each rule wrote exactly one line per request');
select pg_temp.check(pg_temp.tg(31) = 1 and pg_temp.tg(32) = 1 and pg_temp.tg(33) = 1,
  '1) one Telegram reminder per request');
select pg_temp.check(pg_temp.mail(31) = 1 and pg_temp.mail(32) = 1 and pg_temp.mail(33) = 1,
  '1) one email per request');
select pg_temp.check(
  pg_temp.tg(34) + pg_temp.mail(34) + pg_temp.tg(35) + pg_temp.mail(35) + pg_temp.tg(36) + pg_temp.mail(36)
    + pg_temp.tg(38) + pg_temp.mail(38) = 0
    and not exists (select 1 from public.booking_nudge_log where booking_id in (pg_temp.id(34), pg_temp.id(35),
      pg_temp.id(36), pg_temp.id(38))),
  '1) accepted, past-date, fresh and demo requests are left alone');
select pg_temp.check(pg_temp.tg(37) + pg_temp.mail(37) = 0,
  '1) an organizer without Telegram and with emails off gets nothing');

select pg_temp.check(
  (select n.dedupe_key = 'reminder12:' || pg_temp.id(31) and n.chat_id = 991001 and n.lang = 'en'
      and n.user_id = pg_temp.id(1)
      and n.data ->> 'tour_title' = 'Поход к водопаду'
      and n.data ->> 'tourist_name' = 'Турист 31'
      and n.data ->> 'tourist_phone' = '+996 700 000 031'
      and (n.data ->> 'step')::int = 1
      and (n.data ->> 'hours')::int = 13
    from public.telegram_notifications n where n.kind = 'booking_reminder' and n.booking_id = pg_temp.id(31)),
  '1) the Telegram reminder: the organizer''s chat and language, the request, step 1, 13 hours');
select pg_temp.check(
  (select n.dedupe_key = 'reminder36:' || pg_temp.id(33) and (n.data ->> 'step')::int = 2
      and (n.data ->> 'hours')::int = 50
    from public.telegram_notifications n where n.kind = 'booking_reminder' and n.booking_id = pg_temp.id(33)),
  '1) a request seen at 50 hours: step 2 and the hours it really waits');
select pg_temp.check(
  (select m.to_email = 'org-nudge@test.kg' and m.lang = 'en' and m.dedupe_key = 'reminder36:' || pg_temp.id(32)
    from public.booking_emails m where m.kind = 'booking_reminder' and m.booking_id = pg_temp.id(32)),
  '1) the email: the organizer''s address and language, dedupe_key reminder36:<id>');

-- ---------- 2) the next hour: nothing twice ----------
select pg_temp.check(public.booking_nudges() = '{"reminder12": 0, "reminder36": 0, "unanswered48": 0}'::jsonb,
  '2) a second run takes nothing');
select pg_temp.check(
  (select count(*) from public.booking_nudge_log) = 5
    and (select count(*) from public.telegram_notifications where kind = 'booking_reminder') = 3
    and (select count(*) from public.booking_emails where kind = 'booking_reminder') = 3,
  '2) …and queues nothing');

-- ---------- 3) time passes ----------
-- 31 is now 37 hours old: the second reminder. 36 is now 13 hours old, and the
-- organizer turned emails off: Telegram only.
update public.bookings set created_at = now() - interval '37 hours' where id = pg_temp.id(31);
update public.bookings set created_at = now() - interval '13 hours' where id = pg_temp.id(36);
update public.profiles set notify_email = false where id = pg_temp.id(1);
select pg_temp.check(public.booking_nudges() = '{"reminder12": 1, "reminder36": 1, "unanswered48": 0}'::jsonb,
  '3) 31 gets its second reminder, 36 its first');
select pg_temp.check(pg_temp.tg(31) = 2 and pg_temp.tg(36) = 1,
  '3) the second Telegram reminder for 31, the first for 36');
select pg_temp.check(pg_temp.mail(31) = 1 and pg_temp.mail(36) = 0,
  '3) notify_email off: no more emails');

-- Answered, or the bot off for bookings: nothing more.
update public.bookings set status = 'accepted' where id = pg_temp.id(36);
update public.bookings set created_at = now() - interval '49 hours' where id = pg_temp.id(36);
select pg_temp.check(public.booking_nudges() = '{"reminder12": 0, "reminder36": 0, "unanswered48": 0}'::jsonb,
  '3) an answered request is not reminded');
update public.bookings set created_at = now() - interval '49 hours' where id = pg_temp.id(31);
select pg_temp.check(public.booking_nudges() = '{"reminder12": 0, "reminder36": 0, "unanswered48": 1}'::jsonb,
  '3) 31 at 49 hours: into the admin''s list, no third reminder');
select pg_temp.check(pg_temp.tg(31) = 2, '3) …still two reminders');

-- ---------- 4) the claims ----------
select pg_temp.check(
  (select count(*) from jsonb_array_elements(public.telegram_notifications_claim(100, true, true, true, true, true)) j
    where j ->> 'kind' = 'booking_reminder') = 0,
  '4) Telegram claim without p_booking_reminders: no booking_reminder');
select pg_temp.check(
  (select count(*) from jsonb_array_elements(public.telegram_notifications_claim(100, true, true, true, true, true, true)) j
    where j ->> 'kind' = 'booking_reminder') = 5,
  '4) with p_booking_reminders: all five');
select pg_temp.check(
  (select count(*) from jsonb_array_elements(public.booking_emails_claim(100)) j
    where j ->> 'kind' = 'booking_reminder') = 0,
  '4) email claim without p_reminders: no booking_reminder');
select pg_temp.check(
  (select count(*) from jsonb_array_elements(public.booking_emails_claim(100, true)) j
    where j ->> 'kind' = 'booking_reminder') = 3,
  '4) with p_reminders: all three');

-- ---------- 5) the admin's filter ----------
select pg_temp.act_as(pg_temp.id(3));
select pg_temp.check(
  (select array_agg(right(b.id::text, 2) order by b.ordinality)
   from public.admin_list_bookings(_search => 'Турист', _unanswered_hours => 24) with ordinality b)
    = array['33', '31', '32'],
  '5) «Без ответа > 24 ч»: the new requests older than a day, the oldest first');
select pg_temp.check(
  (select array_agg(right(b.id::text, 2) order by b.id)
   from public.admin_list_bookings(_search => 'Турист', _unanswered_hours => 48) b)
    = array['31', '33'],
  '5) «> 48 ч»: the admin''s list «Без ответа»');
select pg_temp.check(
  (select count(*) from public.admin_list_bookings(_search => 'Турист')) = 8,
  '5) without the filter: every request');
select pg_temp.act_as(pg_temp.id(1));
select pg_temp.check_error($$select * from public.admin_list_bookings(_unanswered_hours => 24)$$, 'admin_only',
  '5) an organizer cannot read the list');
select pg_temp.owner();

-- ---------- 6) the time to answer ----------
-- 41: created 10 hours ago, accepted now (600 min); 42: 2 hours ago, rejected
-- now (120 min); 36, accepted in 3) and now 49 hours old (2940 min — now() is
-- the transaction's time); 34, accepted when it was inserted, has no move from «new».
select pg_temp.req(41, 21, 'new', 10, 5);
select pg_temp.req(42, 21, 'new', 2, 5);
update public.bookings set status = 'accepted' where id = pg_temp.id(41);
update public.bookings set status = 'rejected', cancel_reason = 'Нет мест' where id = pg_temp.id(42);
select pg_temp.act_as(pg_temp.id(1));
select pg_temp.check(
  (select s ->> 'answered' = '3' and s ->> 'avg_minutes' = '1220' and s ->> 'median_minutes' = '600'
   from (select public.organizer_response_stats() s) x),
  '6) answered: 36, 41 and 42 — average 1220 min, median 600');
select pg_temp.check(
  (select s ->> 'requests' = '8' and s ->> 'waiting_over_day' = '3' from (select public.organizer_response_stats() s) x),
  '6) eight requests (no demo, not the other organizer''s); waiting more than a day: 31, 32, 33 (35 is 20 hours old)');
select pg_temp.act_as(pg_temp.id(2));
select pg_temp.check(
  (select s ->> 'answered' = '0' and s -> 'avg_minutes' = 'null'::jsonb and s ->> 'requests' = '1'
   from (select public.organizer_response_stats() s) x),
  '6) another organizer sees only their own requests');
select pg_temp.owner();

-- ---------- 7) rights ----------
select pg_temp.check(
  not has_function_privilege('anon', 'public.booking_nudges()', 'execute')
    and not has_function_privilege('authenticated', 'public.booking_nudges()', 'execute')
    and has_function_privilege('service_role', 'public.booking_nudges()', 'execute'),
  '7) booking_nudges: service_role only');
select pg_temp.check(
  not has_function_privilege('anon', 'public._booking_remind(uuid, text)', 'execute')
    and not has_function_privilege('authenticated', 'public._booking_remind(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'public._organizer_response_stats(uuid, timestamptz)', 'execute')
    and not has_function_privilege('authenticated', 'public._organizer_response_stats(uuid, timestamptz)', 'execute'),
  '7) the helpers: nobody');
select pg_temp.check(
  not has_function_privilege('anon', 'public.organizer_response_stats()', 'execute')
    and has_function_privilege('authenticated', 'public.organizer_response_stats()', 'execute'),
  '7) organizer_response_stats: signed-in users');
select pg_temp.check(
  not has_function_privilege('authenticated', 'public.booking_emails_claim(integer, boolean, boolean, boolean, boolean)', 'execute')
    and has_function_privilege('service_role', 'public.booking_emails_claim(integer, boolean, boolean, boolean, boolean)', 'execute')
    and not has_function_privilege('authenticated', 'public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean)', 'execute'),
  '7) the claims: service_role only');
select pg_temp.check(
  not has_table_privilege('anon', 'public.booking_nudge_log', 'select')
    and not has_table_privilege('authenticated', 'public.booking_nudge_log', 'select')
    and not has_table_privilege('authenticated', 'public.booking_nudge_log', 'insert'),
  '7) booking_nudge_log: closed to the clients');

-- ---------- 8) a blocked organizer gets no reminders (health audit HA-0047) ----------
-- 20261201163000_cc_booking_nudges_active.sql. …5 an organizer with Telegram
-- and email, blocked after the requests were made: 51 is 13 hours old, 52 — 50.
insert into auth.users (id, email) values (pg_temp.id(5), 'org-blocked-nudge@test.kg');
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message, notify_bookings)
values (pg_temp.id(5), 991005, 991005, true, true);
insert into public.organizer_profiles (id, user_id, display_name, type)
values (pg_temp.id(13), pg_temp.id(5), 'Закрытый перевал', 'company');
insert into public.tours (id, organizer_id, slug, title, price_kgs, duration_hours, format, status, published_at)
values (pg_temp.id(23), pg_temp.id(13), 'nudge-test-3', 'Перевал', 4000, 10, 'group', 'published', now());
select pg_temp.req(51, 23, 'new', 13, 5);
select pg_temp.req(52, 23, 'new', 50, 5);
update public.profiles set status = 'blocked' where id = pg_temp.id(5);
select pg_temp.check(
  (select count(*) from public.bookings where id in (pg_temp.id(51), pg_temp.id(52)) and status = 'new') = 2,
  '8) the requests made before the block are still «new»');
create temp table blocked_run as select public.booking_nudges() as r;
select pg_temp.check((select (r ->> 'reminder12')::int = 0 and (r ->> 'reminder36')::int = 0
    and (r ->> 'unanswered48')::int = 1 from blocked_run),
  '8) the run: no reminder for a blocked organizer''s requests, the 50-hour one is noted as unanswered');
select pg_temp.check(pg_temp.tg(51) + pg_temp.mail(51) + pg_temp.tg(52) + pg_temp.mail(52) = 0,
  '8) nothing is queued: the traveller''s phone and email do not go to a blocked account');
select pg_temp.check(
  (select array_agg(right(booking_id::text, 2) || ':' || rule order by booking_id, rule)
   from public.booking_nudge_log where booking_id in (pg_temp.id(51), pg_temp.id(52))) = array['52:unanswered48'],
  '8) no reminder is noted as sent');
select public._booking_remind(pg_temp.id(51), 'reminder12');
select pg_temp.check(pg_temp.tg(51) + pg_temp.mail(51) = 0, '8) _booking_remind itself writes nothing to a blocked account');
-- Unblocked: the reminders that are due now go out.
update public.profiles set status = 'active' where id = pg_temp.id(5);
select pg_temp.check(
  (select (r ->> 'reminder12')::int = 1 and (r ->> 'reminder36')::int = 1 and (r ->> 'unanswered48')::int = 0
   from (select public.booking_nudges() as r) x),
  '8) unblocked: the first reminder for the 13-hour request, the second for the 50-hour one');
select pg_temp.check(pg_temp.tg(51) = 1 and pg_temp.mail(51) = 1 and pg_temp.tg(52) = 1 and pg_temp.mail(52) = 1,
  '8) …by Telegram and by email');

rollback;
