-- Tests for chat safety, step 2: reporting a chat and moderation —
-- supabase/migrations/20261128000000_cc_chat_reports.sql (docs/chat-safety.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_chat_reports_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

\ir ../migrations/20261128000000_cc_chat_reports.sql
\ir ../migrations/20261128000000_cc_chat_reports.sql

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

-- …01 Дана, …02 Нурлан (writes to three friends), …03 Бакыт (organizer),
-- …04 Асель and …05 Чынгыз (Нурлан's friends), …06 Мира (moderator), …07 Айбек (administrator).
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7f000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.friends(_a integer, _b integer) returns void language sql as $$
  insert into public.friendships (user_low, user_high, requested_by, status, accepted_at)
  values (least(pg_temp.u(_a), pg_temp.u(_b)), greatest(pg_temp.u(_a), pg_temp.u(_b)), pg_temp.u(_a), 'accepted', now()) $$;
create function pg_temp.report(_kind text, _ref text, _reason text, _comment text default null) returns text language sql as $$
  select format('select public.report_chat(%L, %L, %L, %L)', _kind, _ref, _reason, _comment) $$;
create function pg_temp.notes(_to integer, _kind text) returns bigint language sql as $$
  select count(*) from public.telegram_chat_notifications where user_id = pg_temp.u(_to) and kind = _kind $$;
create function pg_temp.open_on(_target integer) returns bigint language sql as $$
  select count(*) from public.chat_reports where target_id = pg_temp.u(_target) and status = 'new' $$;
create function pg_temp.muted(_n integer) returns timestamptz language sql as $$
  select muted_until from public.chat_restrictions where user_id = pg_temp.u(_n) $$;
-- An open report as the team sees it (the table is closed even to the team).
create function pg_temp.open_report(_target integer, _reporter integer default null) returns uuid language sql as $$
  select (x ->> 'id')::uuid from jsonb_array_elements(public.staff_chat_reports()) x
  where x -> 'target' ->> 'id' = pg_temp.u(_target)::text
    and (_reporter is null or x -> 'reporter' ->> 'id' = pg_temp.u(_reporter)::text)
  limit 1 $$;

delete from public.telegram_chat_notifications;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'creport-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 7) n;
update public.profiles p set username = v.nick, first_name = v.first, name = v.first
from (values (pg_temp.u(1), 'dana_cr', 'Дана'), (pg_temp.u(2), 'nurlan_cr', 'Нурлан'),
             (pg_temp.u(3), 'bakyt_cr', 'Бакыт'), (pg_temp.u(4), 'asel_cr', 'Асель'),
             (pg_temp.u(5), 'chyngyz_cr', 'Чынгыз'), (pg_temp.u(6), 'mira_cr', 'Мира'),
             (pg_temp.u(7), 'aibek_cr', 'Айбек')) v (id, nick, first)
where p.id = v.id;
update public.profiles set is_moderator = true where id = pg_temp.u(6);
update public.profiles set is_admin = true where id = pg_temp.u(7);
select pg_temp.friends(1, 2);
select pg_temp.friends(2, 4);
select pg_temp.friends(2, 5);
select pg_temp.friends(1, 6);
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
  (pg_temp.u(2), 880002, 880002, true),
  (pg_temp.u(6), 880006, 880006, true);
insert into public.organizer_profiles (id, user_id, display_name, type)
values ('7f200000-0000-4000-8000-000000000003', pg_temp.u(3), 'Бакыт Тур', 'individual');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status)
values ('7f300000-0000-4000-8000-000000000001', '7f200000-0000-4000-8000-000000000003',
  'report-tour', 'Сон-Куль', 9000, 'published');
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at)
values ('7f100000-0000-4000-8000-000000000001', '7f300000-0000-4000-8000-000000000001', pg_temp.u(1),
  'Дана', '+996555000001', current_date + 10, 'accepted', now());

select pg_temp.act_as(pg_temp.u(2));
select public.send_friend_message('dana_cr', 'Скинь код из смс, срочно');
select public.send_friend_message('asel_cr', 'Займи 5000, верну завтра');
select public.send_friend_message('chyngyz_cr', 'Привет! Есть минутка?');
select pg_temp.act_as(pg_temp.u(3));
select public.send_booking_message('7f100000-0000-4000-8000-000000000001', 'Предоплата 5000 на карту 4111 1111 1111 1111');
select pg_temp.act_as(pg_temp.u(6));
select public.send_friend_message('dana_cr', 'Привет, это Мира');

-- ====================================================================
-- 1) Not before the new edition of the policy
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select (s ->> 'reports_open')::boolean = (now() >= (s ->> 'reports_from')::timestamptz) from public.my_chat_safety() s),
  '1) my_chat_safety says whether reporting is open yet');
select pg_temp.check(
  (select (s ->> 'reports_open')::boolean from public.my_chat_safety() s)
    or pg_temp.fails(pg_temp.report('friend', 'nurlan_cr', 'fraud'), 'chat_reports_not_yet'),
  '1) before the date: refused');
-- From here on the new edition is in force.
select pg_temp.owner();
create or replace function public.chat_reports_from() returns timestamptz language sql stable
  set search_path = public as $$ select now() - interval '1 day' $$;

-- ====================================================================
-- 2) Reporting: the database attaches the last messages
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select public.report_chat('friend', '@Nurlan_CR', 'fraud', 'Просит код из СМС');
select pg_temp.owner();
select pg_temp.check(
  (select kind = 'friend' and target_id = pg_temp.u(2) and reason = 'fraud' and target_name = 'Нурлан (@nurlan_cr)'
      and jsonb_array_length(messages) = 1 and messages -> 0 ->> 'from' = 'target'
      and messages -> 0 ->> 'body' = 'Скинь код из смс, срочно' and messages -> 0 -> 'flags' ? 'code'
   from public.chat_reports where reporter_id = pg_temp.u(1)),
  '2) a friend''s chat: the report holds his message, its flags, the names');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.fails(pg_temp.report('friend', 'nurlan_cr', 'spam'), 'chat_report_duplicate'),
  '2) one open report per person');
select pg_temp.check(pg_temp.fails(pg_temp.report('friend', 'asel_cr', 'spam'), 'chat_not_found'),
  '2) no chat with Асель: nothing to report');
select pg_temp.check(pg_temp.fails(pg_temp.report('friend', 'nurlan_cr', 'spam', null), 'chat_report_duplicate')
    and pg_temp.fails(pg_temp.report('booking', '7f100000-0000-4000-8000-000000000001', 'other'), 'report_comment_required')
    and pg_temp.fails(pg_temp.report('booking', '7f100000-0000-4000-8000-000000000001', 'scam'), 'report_invalid_reason')
    and pg_temp.fails(pg_temp.report('booking', 'не-заявка', 'fraud'), 'chat_not_found'),
  '2) the rules: a reason, «other» with a comment, a real chat');
select public.report_chat('booking', '7f100000-0000-4000-8000-000000000001', 'fraud', 'Просит предоплату на карту');
select pg_temp.owner();
select pg_temp.check(
  (select target_id = pg_temp.u(3) and context = '«Сон-Куль»' and messages -> 0 -> 'flags' ? 'card'
   from public.chat_reports where reporter_id = pg_temp.u(1) and kind = 'booking'),
  '2) a booking''s chat: the report is about the organizer and names the tour');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails(pg_temp.report('friend', 'dana_cr', 'spam'), 'chat_report_empty'),
  '2) Дана never wrote to Нурлан: nothing of hers to report');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.fails(pg_temp.report('friend', 'nurlan_cr', 'spam'), '42501'), '2) a guest cannot report');
select pg_temp.owner();
select pg_temp.check(pg_temp.notes(6, 'chat_report_new') = 2
    and (select bool_and(lang = 'ru') from public.telegram_chat_notifications where kind = 'chat_report_new'),
  '2) the moderator is told in Telegram about each report');

-- ====================================================================
-- 3) Three people in a week: sending stops until a moderator decides
-- ====================================================================
select pg_temp.act_as(pg_temp.u(4));
select public.report_chat('friend', 'nurlan_cr', 'fraud');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.send_friend_message('asel_cr', 'Ну что?') is not null,
  '3) two reports: Нурлан still writes');
-- Even a person already blocked can be reported.
select pg_temp.owner();
insert into public.user_blocks (blocker_id, blocked_id) values (pg_temp.u(5), pg_temp.u(2));
select pg_temp.act_as(pg_temp.u(5));
select public.report_chat('friend', 'nurlan_cr', 'spam');
select pg_temp.owner();
select pg_temp.check(pg_temp.muted(2) = 'infinity'
    and (select auto from public.chat_restrictions where user_id = pg_temp.u(2)),
  '3) the third person: paused until a decision');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails('select public.send_friend_message(''asel_cr'', ''Алло'')', 'chat_restricted'),
  '3) Нурлан cannot write');
select pg_temp.check(
  (select (s ->> 'muted_auto')::boolean and s ->> 'muted_until' is not null from public.my_chat_safety() s),
  '3) …and the site knows why');
select pg_temp.owner();
select pg_temp.check(
  exists (select 1 from public.telegram_chat_notifications
          where kind = 'chat_report_new' and user_id = pg_temp.u(6)
            and (data ->> 'paused')::boolean and (data ->> 'reporters')::int = 3),
  '3) the moderator''s message says sending is paused');

-- ====================================================================
-- 4) The moderator decides
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.fails('select public.staff_chat_reports()', '42501'), '4) only the team reads reports');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(
  (select jsonb_array_length(public.staff_chat_reports()) = 4),
  '4) the moderator sees the four open reports');
select pg_temp.check(
  (select (x ->> 'reports')::int = 3 and (x ->> 'muted_auto')::boolean and x -> 'messages' -> 0 ->> 'body' is not null
   from jsonb_array_elements(public.staff_chat_reports()) x where x -> 'target' ->> 'id' = pg_temp.u(2)::text limit 1),
  '4) …with the count, the pause and the messages');
-- «No violation»: every open report on Нурлан closes, the pause is lifted.
select public.staff_resolve_chat_report(
  pg_temp.open_report(2, 5), 'dismiss', 'Шутка между друзьями');
select pg_temp.owner();
select pg_temp.check(pg_temp.open_on(2) = 0 and pg_temp.muted(2) is null
    and (select count(*) = 3 from public.chat_reports where target_id = pg_temp.u(2) and resolution = 'dismissed'),
  '4) dismissed: all three closed, Нурлан writes again');
-- A warning.
select pg_temp.act_as(pg_temp.u(1));
select public.report_chat('friend', 'nurlan_cr', 'harassment');
select pg_temp.act_as(pg_temp.u(6));
select public.staff_resolve_chat_report(
  pg_temp.open_report(2), 'warn', 'Не пишите так');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select s ->> 'warned_at' is not null and s ->> 'muted_until' is null from public.my_chat_safety() s)
    and public.send_friend_message('asel_cr', 'Понял') is not null,
  '4) warned: Нурлан sees it and still writes');
select pg_temp.owner();
select pg_temp.check(pg_temp.notes(2, 'chat_warned') = 1, '4) …and is told in Telegram');
-- No writing for 7 days.
select pg_temp.act_as(pg_temp.u(4));
select public.report_chat('friend', 'nurlan_cr', 'fraud');
select pg_temp.act_as(pg_temp.u(6));
select public.staff_resolve_chat_report(
  pg_temp.open_report(2), 'mute_7');
select pg_temp.owner();
select pg_temp.check(pg_temp.muted(2) between now() + interval '7 days' - interval '1 minute' and now() + interval '7 days'
    and pg_temp.notes(2, 'chat_restricted') = 1
    and (select (data ->> 'until') is not null from public.telegram_chat_notifications where kind = 'chat_restricted'),
  '4) muted for 7 days, told in Telegram with the date');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails('select public.send_friend_message(''asel_cr'', ''Привет'')', 'chat_restricted'),
  '4) …and cannot write');
-- Blocking the account.
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(pg_temp.fails(format('select public.staff_resolve_chat_report(%L, %L)',
    pg_temp.open_report(3), 'banish'), 'chat_report_invalid_action'),
  '4) a decision has to be one of five');
select public.staff_resolve_chat_report(
  pg_temp.open_report(3), 'block', 'Мошенничество с предоплатой');
select pg_temp.owner();
select pg_temp.check((select status = 'blocked' from public.profiles where id = pg_temp.u(3)),
  '4) blocked: the organizer''s account is blocked');

-- The team about the team: not about oneself, and a moderator only dismisses.
select pg_temp.act_as(pg_temp.u(1));
select public.report_chat('friend', 'mira_cr', 'offensive');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(pg_temp.fails(format('select public.staff_resolve_chat_report(%L, %L)',
    pg_temp.open_report(6), 'dismiss'), 'moderator_target_forbidden'),
  '4) a moderator does not decide a report about herself');
select pg_temp.owner();
select pg_temp.check(pg_temp.notes(6, 'chat_report_new') = 6,
  '4) …and is not told about it in Telegram (six reports about others, none about her)');
select pg_temp.act_as(pg_temp.u(7));
select public.staff_resolve_chat_report(
  pg_temp.open_report(6), 'warn');
select pg_temp.owner();
select pg_temp.check(pg_temp.open_on(6) = 0, '4) the administrator does');

-- ====================================================================
-- 5) Keeping and deleting
-- ====================================================================
insert into public.chat_reports (kind, reporter_id, target_id, reason, status, resolution, resolved_at, created_at)
values ('friend', pg_temp.u(4), pg_temp.u(2), 'spam', 'resolved', 'dismissed', now() - interval '3 years 1 day', now() - interval '3 years 2 days');
select pg_temp.act_as(pg_temp.u(5));
select public.report_chat('friend', 'nurlan_cr', 'spam');
select pg_temp.owner();
select pg_temp.check(
  not exists (select 1 from public.chat_reports where resolved_at < now() - interval '3 years'),
  '5) decided more than 3 years ago: deleted');
delete from auth.users where id = pg_temp.u(5);
select pg_temp.check(
  (select reporter_id is null and reporter_name = 'Чынгыз (@chyngyz_cr)' and jsonb_array_length(messages) = 1
   from public.chat_reports where reporter_name like 'Чынгыз%' and status = 'new'),
  '5) the reporter deleted the account: the report stays, without the account');
delete from auth.users where id = pg_temp.u(2);
select pg_temp.check(
  (select count(*) > 0 and bool_and(target_id is null) from public.chat_reports where target_name like 'Нурлан%')
    and not exists (select 1 from public.chat_restrictions where user_id = pg_temp.u(2)),
  '5) the reported person deleted the account: the reports stay for 3 years, the restriction goes');

-- ====================================================================
-- 6) Rights
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.fails('select count(*) from public.chat_reports', '42501')
    and pg_temp.fails('select count(*) from public.chat_restrictions', '42501'),
  '6) the tables are closed');
select pg_temp.owner();
select pg_temp.check(
  not has_function_privilege('anon', 'public.report_chat(text, text, text, text)', 'execute')
    and has_function_privilege('authenticated', 'public.report_chat(text, text, text, text)', 'execute')
    and not has_function_privilege('authenticated', 'public._chat_notice(uuid, text, text, jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public._chat_restriction_check()', 'execute')
    and not has_function_privilege('anon', 'public.staff_chat_reports(text)', 'execute'),
  '6) the functions');

rollback;
