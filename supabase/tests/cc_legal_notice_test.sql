-- Tests for the Telegram message about the new edition of the policy —
-- supabase/migrations/20261128120000_cc_legal_notice.sql (docs/chat-safety.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_legal_notice_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

\ir ../migrations/20261128120000_cc_legal_notice.sql
\ir ../migrations/20261128120000_cc_legal_notice.sql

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

-- …01 the administrator; …02 Russian, …03 English, …04 Kyrgyz (all reachable);
-- …05 the bot cannot write; …06 blocked the bot; …07 switched everything off;
-- …08 blocked by the team; …09 only friends' notifications on.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7b000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.mine() returns bigint language sql as $$
  select count(*) from public.telegram_chat_notifications n
  where n.kind = 'legal_update' and n.user_id in (select pg_temp.u(x) from generate_series(1, 9) x) $$;

-- Only this test's people can be reached.
update public.telegram_accounts set bot_can_message = false;
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'legal-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 9) n;
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set preferred_language = 'en' where id = pg_temp.u(3);
update public.profiles set preferred_language = 'ky' where id = pg_temp.u(4);
update public.profiles set status = 'blocked' where id = pg_temp.u(8);
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
  (pg_temp.u(2), 891002, 891002, true),
  (pg_temp.u(3), 891003, 891003, true),
  (pg_temp.u(4), 891004, 891004, true),
  (pg_temp.u(5), 891005, 891005, false),
  (pg_temp.u(6), 891006, 891006, true),
  (pg_temp.u(7), 891007, 891007, true),
  (pg_temp.u(8), 891008, 891008, true),
  (pg_temp.u(9), 891009, 891009, true);
update public.telegram_accounts set bot_blocked_at = now() where user_id = pg_temp.u(6);
update public.telegram_accounts set notify_bookings = false, notify_social = false where user_id = pg_temp.u(7);
update public.telegram_accounts set notify_bookings = false, notify_social = true where user_id = pg_temp.u(9);

-- ====================================================================
-- 1) Only the administrator
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails('select public.admin_send_legal_notice(''2026-12-05'')', '42501')
    and pg_temp.fails('select public.admin_legal_notice_stats(''2026-12-05'')', '42501'),
  '1) a traveller can neither send nor count');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.fails('select public.admin_send_legal_notice(''2026-12-05'')', '42501'), '1) nor a guest');

-- ====================================================================
-- 2) Who gets it
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select (s ->> 'recipients')::int = 4 and (s ->> 'queued')::int = 0 from public.admin_legal_notice_stats('2026-12-05') s),
  '2) four can be reached: the bot writes to them and something is switched on');
select pg_temp.check(public.admin_send_legal_notice('2026-12-05') = 4, '2) four queued');
select pg_temp.owner();
select pg_temp.check(
  (select array_agg(n.user_id order by n.user_id) = array[pg_temp.u(2), pg_temp.u(3), pg_temp.u(4), pg_temp.u(9)]
     and bool_and(n.data ->> 'edition' = '2026-12-05' and n.status = 'pending')
   from public.telegram_chat_notifications n where n.kind = 'legal_update'),
  '2) not to whom the bot cannot write, who blocked it, switched everything off or is blocked by the team');
select pg_temp.check(
  (select string_agg(n.lang, ',' order by n.user_id) = 'ru,en,ky,ru' from public.telegram_chat_notifications n
   where n.kind = 'legal_update'),
  '2) each in their own language');

-- ====================================================================
-- 3) Once per edition; counting
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.admin_send_legal_notice('2026-12-05') = 0, '3) pressed again: nobody twice');
select pg_temp.owner();
update public.telegram_chat_notifications set status = 'sent', sent_at = now()
where kind = 'legal_update' and user_id in (pg_temp.u(2), pg_temp.u(3));
update public.telegram_chat_notifications set status = 'failed' where kind = 'legal_update' and user_id = pg_temp.u(4);
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select (s ->> 'queued')::int = 4 and (s ->> 'sent')::int = 2 and (s ->> 'failed')::int = 1 and (s ->> 'pending')::int = 1
   from public.admin_legal_notice_stats('2026-12-05') s),
  '3) the count: queued, sent, failed, waiting');
select pg_temp.check(pg_temp.fails('select public.admin_send_legal_notice(''5 декабря'')', 'legal_notice_invalid_edition'),
  '3) the edition is a date');
select pg_temp.check(public.admin_send_legal_notice('2027-01-01') = 4, '3) a later edition is a new message');
select pg_temp.owner();
select pg_temp.check(pg_temp.mine() = 8, '3) …so each person has two now');

-- ====================================================================
-- 4) Rights
-- ====================================================================
select pg_temp.owner();
select pg_temp.check(
  not has_function_privilege('authenticated', 'public._legal_notice_recipients()', 'execute')
    and has_function_privilege('authenticated', 'public.admin_send_legal_notice(text)', 'execute')
    and not has_function_privilege('anon', 'public.admin_send_legal_notice(text)', 'execute'),
  '4) the functions');

rollback;
