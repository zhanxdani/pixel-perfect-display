-- Tests for the chat and moderation fixes of the 2026-11-28 health audit —
-- supabase/migrations/20261128140000_cc_chat_moderation_fixes.sql
-- (docs/chat-safety.md): HA-0025, HA-0032, HA-0034, HA-0035.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_chat_moderation_fixes_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if not coalesce(_ok, false) then
    raise exception 'FAIL %', _name;
  end if;
  raise notice 'PASS %', _name;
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

create function pg_temp.fails(_sql text, _code text) returns boolean language plpgsql as $$
begin
  execute _sql;
  return false;
exception when others then
  return sqlerrm like _code || ':%' or sqlstate = _code;
end $$;

-- …01 Дана (traveller), …02 Нурлан (the one decided about), …03 Бакыт (organizer),
-- …04 Асель and …05 Чынгыз (Нурлан's friends), …06 Мира (moderator), …07 Айбек (administrator).
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7e000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.friends(_a integer, _b integer) returns void language sql as $$
  insert into public.friendships (user_low, user_high, requested_by, status, accepted_at)
  values (least(pg_temp.u(_a), pg_temp.u(_b)), greatest(pg_temp.u(_a), pg_temp.u(_b)), pg_temp.u(_a), 'accepted', now()) $$;
create function pg_temp.r(_n integer) returns public.chat_restrictions language sql as $$
  select * from public.chat_restrictions where user_id = pg_temp.u(_n) $$;
create function pg_temp.hits(_n integer) returns bigint language sql as $$
  select count(*) from public.chat_filter_hits where user_id = pg_temp.u(_n) and kind = 'banned' $$;
create function pg_temp.open_signals(_n integer) returns bigint language sql as $$
  select count(*) from public.chat_signals where user_id = pg_temp.u(_n) and status = 'new' $$;
create function pg_temp.about_30_days(_t timestamptz) returns boolean language sql as $$
  select _t between now() + interval '30 days' - interval '1 minute' and now() + interval '30 days' $$;
-- The three friends report Нурлан, each as themselves.
create function pg_temp.three_reports() returns void language plpgsql as $$
declare
  _n integer;
begin
  foreach _n in array array[1, 4, 5] loop
    perform pg_temp.act_as(pg_temp.u(_n));
    perform public.report_chat('friend', 'nurlan_mf', 'spam');
  end loop;
  perform pg_temp.owner();
end $$;
-- The moderator decides the open report on a person / their open signal.
create function pg_temp.decide_report(_target integer, _action text, _note text default null) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(pg_temp.u(6));
  perform public.staff_resolve_chat_report((select (x ->> 'id')::uuid
    from jsonb_array_elements(public.staff_chat_reports()) x
    where x -> 'target' ->> 'id' = pg_temp.u(_target)::text limit 1), _action, _note);
  perform pg_temp.owner();
end $$;
create function pg_temp.decide_signal(_target integer, _action text) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(pg_temp.u(6));
  perform public.staff_resolve_chat_signal((select (x ->> 'id')::uuid
    from jsonb_array_elements(public.staff_chat_signals()) x
    where x -> 'user' ->> 'id' = pg_temp.u(_target)::text limit 1), _action);
  perform pg_temp.owner();
end $$;
-- Three attempts to send a forbidden word: the filter's pause.
create function pg_temp.three_banned() returns void language plpgsql as $$
begin
  perform pg_temp.act_as(pg_temp.u(2));
  perform public.send_friend_message('asel_mf', 'Есть кокаин ' || n) from generate_series(1, 3) n;
  perform pg_temp.owner();
end $$;

delete from public.telegram_chat_notifications;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'cfix-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 7) n;
update public.profiles p set username = v.nick, first_name = v.first, name = v.first
from (values (pg_temp.u(1), 'dana_mf', 'Дана'), (pg_temp.u(2), 'nurlan_mf', 'Нурлан'),
             (pg_temp.u(3), 'bakyt_mf', 'Бакыт'), (pg_temp.u(4), 'asel_mf', 'Асель'),
             (pg_temp.u(5), 'chyngyz_mf', 'Чынгыз'), (pg_temp.u(6), 'mira_mf', 'Мира'),
             (pg_temp.u(7), 'aibek_mf', 'Айбек')) v (id, nick, first)
where p.id = v.id;
update public.profiles set is_moderator = true where id = pg_temp.u(6);
update public.profiles set is_admin = true where id = pg_temp.u(7);
-- Reporting is open (the date of the new policy has come).
create or replace function public.chat_reports_from() returns timestamptz language sql stable
  set search_path = public as $$ select now() - interval '1 day' $$;

-- ====================================================================
-- 0) Rows written before this migration; applying it twice changes nothing
-- ====================================================================
insert into public.chat_restrictions (user_id, muted_until, auto) values
  (pg_temp.u(4), now() + interval '10 days', false),  -- a moderator's ban
  (pg_temp.u(5), 'infinity', true),                   -- the filter's pause: an open signal
  (pg_temp.u(1), 'infinity', true);                   -- a pause with nothing open
insert into public.chat_signals (user_id, kind) values (pg_temp.u(5), 'banned');

\ir ../migrations/20261128140000_cc_chat_moderation_fixes.sql
\ir ../migrations/20261128140000_cc_chat_moderation_fixes.sql

select pg_temp.check(
  (select x.manual_until = x.muted_until and not x.auto and not x.auto_reports and not x.auto_filter from pg_temp.r(4) x),
  '0) a ban from before: kept as the moderator''s ban');
select pg_temp.check(
  (select x.muted_until = 'infinity' and x.auto and x.auto_filter and not x.auto_reports from pg_temp.r(5) x),
  '0) a pause with an open «banned» signal: the filter''s pause');
select pg_temp.check((select x.muted_until is null and not x.auto from pg_temp.r(1) x),
  '0) a pause with nothing open to decide: lifted');
delete from public.chat_restrictions;
delete from public.chat_signals where user_id = pg_temp.u(5);

select pg_temp.friends(1, 2);
select pg_temp.friends(2, 4);
select pg_temp.friends(2, 5);
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
  (pg_temp.u(1), 770001, 770001, true),
  (pg_temp.u(2), 770002, 770002, true);
insert into public.organizer_profiles (id, user_id, display_name, type)
values ('7e200000-0000-4000-8000-000000000003', pg_temp.u(3), 'Бакыт Тур', 'individual');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status)
values ('7e300000-0000-4000-8000-000000000001', '7e200000-0000-4000-8000-000000000003',
  'fixes-tour', 'Сон-Куль', 9000, 'published');
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at)
values ('7e100000-0000-4000-8000-000000000001', '7e300000-0000-4000-8000-000000000001', pg_temp.u(1),
  'Дана', '+996555000001', current_date + 10, 'accepted', now());

select pg_temp.act_as(pg_temp.u(2));
select public.send_friend_message('dana_mf', 'Привет, Дана');
select public.send_friend_message('asel_mf', 'Привет, Асель');
select public.send_friend_message('chyngyz_mf', 'Привет, Чынгыз');
select pg_temp.act_as(pg_temp.u(3));
select public.send_booking_message('7e100000-0000-4000-8000-000000000001', 'Здравствуйте! Выезд в 8:00');
select pg_temp.owner();

-- ====================================================================
-- 1) HA-0025: a decision on a report does not lift the filter's pause
-- ====================================================================
select pg_temp.three_banned();
select pg_temp.check(
  (select x.muted_until = 'infinity' and x.auto and x.auto_filter and not x.auto_reports from pg_temp.r(2) x)
    and pg_temp.hits(2) = 3 and pg_temp.open_signals(2) = 1,
  '1) three forbidden attempts: the filter''s pause and a signal');
select pg_temp.act_as(pg_temp.u(1));
select public.report_chat('friend', 'nurlan_mf', 'spam');
select pg_temp.decide_report(2, 'dismiss');
select pg_temp.check(
  (select x.muted_until = 'infinity' and x.auto and x.auto_filter from pg_temp.r(2) x)
    and pg_temp.hits(2) = 3 and pg_temp.open_signals(2) = 1,
  '1) an unrelated report dismissed: the pause, the signal and the count of attempts stay');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails('select public.send_friend_message(''asel_mf'', ''Привет'')', 'chat_restricted'),
  '1) …and Нурлан still cannot write');
select pg_temp.act_as(pg_temp.u(4));
select public.report_chat('friend', 'nurlan_mf', 'spam');
select pg_temp.decide_report(2, 'warn');
select pg_temp.check((select x.muted_until = 'infinity' and x.warned_at is not null from pg_temp.r(2) x),
  '1) a warning on a report does not lift it either');
select pg_temp.decide_signal(2, 'dismiss');
select pg_temp.check(
  (select x.muted_until is null and not x.auto and not x.auto_filter from pg_temp.r(2) x)
    and pg_temp.hits(2) = 0 and pg_temp.open_signals(2) = 0,
  '1) the decision on the signal lifts it and starts the count again');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.send_friend_message('asel_mf', 'Понял') ->> 'id' is not null, '1) …Нурлан writes again');

-- ====================================================================
-- 2) HA-0025: three reports do not erase a moderator's ban
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select public.report_chat('friend', 'nurlan_mf', 'harassment');
select pg_temp.decide_report(2, 'mute_30', 'Запрет на месяц');
select pg_temp.check(
  (select pg_temp.about_30_days(x.muted_until) and x.manual_until = x.muted_until and not x.auto from pg_temp.r(2) x),
  '2) the moderator forbids writing for 30 days');
select pg_temp.three_reports();
select pg_temp.check(
  (select x.muted_until = 'infinity' and x.auto and x.auto_reports and not x.auto_filter
      and pg_temp.about_30_days(x.manual_until) and x.reason = 'Запрет на месяц' from pg_temp.r(2) x),
  '2) three reports: paused until a decision, the ban and its note are kept underneath');
select pg_temp.decide_report(2, 'dismiss');
select pg_temp.check(
  (select pg_temp.about_30_days(x.muted_until) and not x.auto and not x.auto_reports from pg_temp.r(2) x),
  '2) the reports dismissed: the 30 days are back, not lifted');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select not (s ->> 'muted_auto')::boolean and pg_temp.about_30_days((s ->> 'muted_until')::timestamptz)
   from public.my_chat_safety() s)
    and pg_temp.fails('select public.send_friend_message(''asel_mf'', ''Привет'')', 'chat_restricted'),
  '2) …Нурлан sees the date and cannot write');

-- ====================================================================
-- 3) HA-0025: a shorter ban does not shorten a longer one
-- ====================================================================
select pg_temp.act_as(pg_temp.u(5));
select public.report_chat('friend', 'nurlan_mf', 'spam');
select pg_temp.decide_report(2, 'mute_7');
select pg_temp.check((select pg_temp.about_30_days(x.muted_until) and not x.auto from pg_temp.r(2) x),
  '3) 7 days on top of 30: still 30');
select pg_temp.check(
  (select pg_temp.about_30_days((n.data ->> 'until')::timestamptz) from public.telegram_chat_notifications n
   where n.kind = 'chat_restricted' and n.user_id = pg_temp.u(2) order by n.created_at desc limit 1),
  '3) …and Telegram names the date that holds');

-- ====================================================================
-- 4) HA-0025: both pauses — each is lifted by its own decision
-- ====================================================================
update public.chat_restrictions set manual_until = null where user_id = pg_temp.u(2);
select public._chat_restriction_sync(pg_temp.u(2));
select pg_temp.three_banned();
select pg_temp.three_reports();
select pg_temp.check((select x.auto_reports and x.auto_filter and x.muted_until = 'infinity' from pg_temp.r(2) x),
  '4) the filter''s pause and the reports'' pause together');
select pg_temp.decide_signal(2, 'warn');
select pg_temp.check((select x.auto_reports and not x.auto_filter and x.muted_until = 'infinity' and x.auto from pg_temp.r(2) x),
  '4) the signal decided: the reports still hold the pause');
select pg_temp.decide_report(2, 'dismiss');
select pg_temp.check((select not x.auto_reports and not x.auto_filter and x.muted_until is null and not x.auto from pg_temp.r(2) x),
  '4) the reports decided: lifted');

-- ====================================================================
-- 5) HA-0034: a block makes the booking's chat read only
-- ====================================================================
insert into public.user_blocks (blocker_id, blocked_id) values (pg_temp.u(1), pg_temp.u(3));
delete from public.telegram_chat_notifications where kind = 'chat_message';
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  pg_temp.fails($$select public.send_booking_message('7e100000-0000-4000-8000-000000000001', 'Ответьте!')$$, 'chat_user_blocked'),
  '5) the traveller blocked the organizer: the organizer cannot write');
select pg_temp.check(
  (select (c ->> 'blocked')::boolean and not (c ->> 'open')::boolean and jsonb_array_length(c -> 'messages') = 1
   from public.booking_chat('7e100000-0000-4000-8000-000000000001') c),
  '5) …and reads the chat as read only');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  pg_temp.fails($$select public.send_booking_message('7e100000-0000-4000-8000-000000000001', 'Алло')$$, 'chat_user_blocked')
    and (select (c ->> 'blocked')::boolean and not (c ->> 'open')::boolean
         from public.booking_chat('7e100000-0000-4000-8000-000000000001') c),
  '5) the same for the traveller');
select pg_temp.check(public.report_chat('booking', '7e100000-0000-4000-8000-000000000001', 'harassment') ->> 'id' is not null,
  '5) the chat can still be reported');
select pg_temp.owner();
select pg_temp.check(
  not exists (select 1 from public.telegram_chat_notifications where kind = 'chat_message')
    and (select count(*) = 1 from public.booking_messages where booking_id = '7e100000-0000-4000-8000-000000000001'),
  '5) nothing was saved and nothing goes to Telegram');
delete from public.user_blocks where blocker_id = pg_temp.u(1);
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  public.send_booking_message('7e100000-0000-4000-8000-000000000001', 'Спасибо, что разблокировали') ->> 'id' is not null
    and (select not (c ->> 'blocked')::boolean and (c ->> 'open')::boolean
         from public.booking_chat('7e100000-0000-4000-8000-000000000001') c),
  '5) unblocked: the chat is open again');
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 1 from public.telegram_chat_notifications where kind = 'chat_message' and user_id = pg_temp.u(1)),
  '5) …and the traveller is told in Telegram');

-- ====================================================================
-- 6) HA-0035: blocking the account with a long note
-- ====================================================================
select pg_temp.decide_report(3, 'block', repeat('Мошенничество. ', 40));
select pg_temp.check(
  (select status = 'blocked' from public.profiles where id = pg_temp.u(3))
    and (select char_length(note) = 599 and resolution = 'blocked' from public.chat_reports where target_id = pg_temp.u(3)),
  '6) a note of 600 characters: the account is blocked, the whole note stays in the report');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(
  pg_temp.fails(format('select public._chat_decide(%L, %L, null, %L, %L, %L, %L)',
    pg_temp.u(2), 'warn', pg_temp.u(6), 'k', 'spam', 'reports'), '42501'),
  '6) the decision itself is closed to the site');

-- ====================================================================
-- 7) HA-0032: a blocked account reads no lists of chats
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (public.my_chat_unread() ->> 'tourist')::int = 2
    and (public.my_friend_unread() ->> 'total')::int = 1
    and (select x -> 'last' ->> 'body' = 'Привет, Дана' and (x ->> 'unread')::int = 1
         from jsonb_array_elements(public.my_friend_chats()) x),
  '7) an active account: the counters and the list as before');
select pg_temp.owner();
update public.profiles set status = 'blocked' where id = pg_temp.u(1);
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  pg_temp.fails('select public.my_friend_chats()', '42501')
    and pg_temp.fails('select public.my_friend_unread()', '42501')
    and pg_temp.fails('select public.my_chat_unread()', '42501'),
  '7) blocked: neither the list nor the counters');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(
  pg_temp.fails('select public.my_friend_chats()', '42501')
    and pg_temp.fails('select public.my_friend_unread()', '42501')
    and pg_temp.fails('select public.my_chat_unread()', '42501'),
  '7) a guest: neither');

-- ====================================================================
-- 8) Rights
-- ====================================================================
select pg_temp.owner();
select pg_temp.check(
  not has_function_privilege('authenticated', 'public._chat_restriction_sync(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public._booking_chat_blocked(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public._chat_decide(uuid, text, text, uuid, text, text, text)', 'execute')
    and to_regprocedure('public._chat_decide(uuid, text, text, uuid, text, text)') is null
    and has_function_privilege('authenticated', 'public.my_friend_chats()', 'execute')
    and has_function_privilege('authenticated', 'public.my_friend_unread()', 'execute')
    and has_function_privilege('authenticated', 'public.my_chat_unread()', 'execute')
    and not has_function_privilege('anon', 'public.my_chat_unread()', 'execute')
    and has_function_privilege('authenticated', 'public.send_booking_message(uuid, text)', 'execute')
    and has_function_privilege('authenticated', 'public.booking_chat(uuid)', 'execute'),
  '8) the functions');

rollback;
