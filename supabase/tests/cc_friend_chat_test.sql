-- Tests for messages between friends — supabase/migrations/20261127230000_cc_friend_chat.sql
-- (docs/friend-chat.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_friend_chat_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

\ir ../migrations/20261127230000_cc_friend_chat.sql
\ir ../migrations/20261127230000_cc_friend_chat.sql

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

-- …01 Дана, …02 Нурлан (friends), …03 Асель (not a friend), …04 Бакыт (Дана's friend, later blocked).
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7d000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.send(_body text, _to text) returns text language sql immutable as $$
  select format('select public.send_friend_message(%L, %L)', _to, _body) $$;
create function pg_temp.notes(_to integer) returns bigint language sql as $$
  select count(*) from public.telegram_chat_notifications where user_id = pg_temp.u(_to) and kind = 'friend_message' $$;

delete from public.telegram_chat_notifications;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'fchat-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 4) n;
update public.profiles p set username = v.nick, first_name = v.first
from (values (pg_temp.u(1), 'dana_fc', 'Дана'), (pg_temp.u(2), 'nurlan_fc', 'Нурлан'),
             (pg_temp.u(3), 'asel_fc', 'Асель'), (pg_temp.u(4), 'bakyt_fc', 'Бакыт')) v (id, nick, first)
where p.id = v.id;
update public.profiles set preferred_language = 'ky' where id = pg_temp.u(2);
insert into public.friendships (user_low, user_high, requested_by, status, accepted_at)
values
  (least(pg_temp.u(1), pg_temp.u(2)), greatest(pg_temp.u(1), pg_temp.u(2)), pg_temp.u(1), 'accepted', now()),
  (least(pg_temp.u(1), pg_temp.u(4)), greatest(pg_temp.u(1), pg_temp.u(4)), pg_temp.u(1), 'accepted', now());
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
  (pg_temp.u(1), 850001, 850001, true),
  (pg_temp.u(2), 850002, 850002, true);

-- ====================================================================
-- 1) Friends write; others do not
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select c -> 'other' ->> 'username' = 'nurlan_fc' and (c ->> 'can_write')::boolean
      and jsonb_array_length(c -> 'messages') = 0
   from public.friend_chat('Nurlan_FC') c),
  '1) a friend: an empty chat one can write in (the nickname in any case)');
select pg_temp.check(pg_temp.fails('select public.friend_chat(''asel_fc'')', 'chat_not_found'),
  '1) not a friend and no chat: nothing to open');
select pg_temp.check(pg_temp.fails(pg_temp.send('Привет', 'asel_fc'), 'chat_not_friends'),
  '1) …and nothing to write to a non-friend');
select pg_temp.check(pg_temp.fails('select public.friend_chat(''dana_fc'')', 'chat_not_found'),
  '1) not to oneself');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.fails('select public.friend_chat(''nurlan_fc'')', '42501'), '1) a guest cannot ask');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.fails('select count(*) from public.friend_messages', '42501'), '1) the tables are closed');

-- ====================================================================
-- 2) Дана writes to Нурлан: unread, one Telegram message per burst
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select (m ->> 'mine')::boolean and m ->> 'body' = 'Едем на Сон-Куль в июле?'
   from public.send_friend_message('nurlan_fc', '  Едем на Сон-Куль в июле?  ') m),
  '2) sent, trimmed');
select public.send_friend_message('nurlan_fc', 'Я нашла классный конный тур');
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 1 and bool_and(lang = 'ky' and chat_id = 850002 and data ->> 'sender_name' = 'Дана'
      and data ->> 'from_username' = 'dana_fc' and data ->> 'text' = 'Едем на Сон-Куль в июле?')
   from public.telegram_chat_notifications where user_id = pg_temp.u(2)),
  '2) one Telegram message to Нурлан, in his language, from Дана');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  public.my_friend_unread() = jsonb_build_object('total', 2, 'by_user', jsonb_build_object('dana_fc', 2)),
  '2) Нурлан: two unread, from Дана');
select pg_temp.check(
  (select x -> 'other' ->> 'username' = 'dana_fc' and (x ->> 'unread')::int = 2
      and x -> 'last' ->> 'body' = 'Я нашла классный конный тур' and not (x -> 'last' ->> 'mine')::boolean
   from jsonb_array_elements(public.my_friend_chats()) x),
  '2) his list: Дана, the last message, two unread');

-- ====================================================================
-- 3) Нурлан reads and answers
-- ====================================================================
select public.friend_chat_read('dana_fc');
select pg_temp.check((public.my_friend_unread() ->> 'total')::int = 0, '3) read: nothing unread');
select public.send_friend_message('dana_fc', 'Да! Давай собирать поездку');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select c ->> 'other_read_at' is not null and jsonb_array_length(c -> 'messages') = 3
      and not (c -> 'messages' -> 2 ->> 'mine')::boolean
   from public.friend_chat('nurlan_fc') c),
  '3) Дана sees the answer and that Нурлан read hers');
select pg_temp.owner();
select pg_temp.check(pg_temp.notes(1) = 1, '3) Telegram to Дана about the answer');
-- Read since the last message: the next one is a new Telegram message.
select pg_temp.act_as(pg_temp.u(1));
select public.send_friend_message('nurlan_fc', 'Супер, вечером обсудим');
select pg_temp.owner();
select pg_temp.check(pg_temp.notes(2) = 2, '3) Нурлан read the last: the next one goes to Telegram again');

-- ====================================================================
-- 4) The rules
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.fails(pg_temp.send('   ', 'nurlan_fc'), 'chat_invalid_text'), '4) not empty');
select pg_temp.check(pg_temp.fails(pg_temp.send(repeat('я', 2001), 'nurlan_fc'), 'chat_invalid_text'),
  '4) not longer than 2000');
select pg_temp.owner();
insert into public.friend_messages (user_low, user_high, sender_id, body)
select least(pg_temp.u(1), pg_temp.u(2)), greatest(pg_temp.u(1), pg_temp.u(2)), pg_temp.u(1), 'спам ' || n
from generate_series(1, 30) n;
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.fails(pg_temp.send('Ещё', 'nurlan_fc'), 'chat_rate_limited'),
  '4) not more than 30 in 10 minutes');
select pg_temp.owner();
delete from public.friend_messages where body like 'спам %';

-- No longer friends: read only.
delete from public.friendships where user_low = least(pg_temp.u(1), pg_temp.u(2))
  and user_high = greatest(pg_temp.u(1), pg_temp.u(2));
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select not (c ->> 'can_write')::boolean and jsonb_array_length(c -> 'messages') = 4
   from public.friend_chat('dana_fc') c)
    and pg_temp.fails(pg_temp.send('Привет', 'dana_fc'), 'chat_not_friends'),
  '4) no longer friends: the chat stays, read only');
select pg_temp.check(
  (select not (x ->> 'can_write')::boolean from jsonb_array_elements(public.my_friend_chats()) x),
  '4) …in the list too');

-- Blocked: neither sees the chat.
select pg_temp.act_as(pg_temp.u(1));
select public.send_friend_message('bakyt_fc', 'Привет, Бакыт');
select pg_temp.owner();
insert into public.user_blocks (blocker_id, blocked_id) values (pg_temp.u(4), pg_temp.u(1));
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.fails('select public.friend_chat(''bakyt_fc'')', 'chat_not_found')
    and not exists (select 1 from jsonb_array_elements(public.my_friend_chats()) x where x -> 'other' ->> 'username' = 'bakyt_fc'),
  '4) blocked: Дана neither opens nor lists it');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.fails('select public.friend_chat(''dana_fc'')', 'chat_not_found')
    and (public.my_friend_unread() ->> 'total')::int = 0,
  '4) …nor does Бакыт, and nothing counts as unread');

-- ====================================================================
-- 5) The bot's queue: only a bot that knows the message takes it
-- ====================================================================
select pg_temp.owner();
select pg_temp.check(
  (select jsonb_array_length(public.telegram_chat_claim(20)) = 0),
  '5) an older bot (no p_kinds) does not take friend messages');
select pg_temp.check(
  (select jsonb_array_length(public.telegram_chat_claim(20, array['chat_message', 'friend_message'])) = 3),
  '5) a bot that knows them does');
select pg_temp.check(
  not has_function_privilege('authenticated', 'public.telegram_chat_claim(integer, text[])', 'execute')
    and has_function_privilege('service_role', 'public.telegram_chat_claim(integer, text[])', 'execute')
    and not has_function_privilege('anon', 'public.send_friend_message(text, text)', 'execute'),
  '5) the queue is the server''s');

-- ====================================================================
-- 6) A deleted account takes the whole chat with it
-- ====================================================================
delete from auth.users where id = pg_temp.u(1);
select pg_temp.check(
  not exists (select 1 from public.friend_messages
              where user_low = least(pg_temp.u(1), pg_temp.u(2)) and user_high = greatest(pg_temp.u(1), pg_temp.u(2)))
    and not exists (select 1 from public.friend_chats where user_low = pg_temp.u(1) or user_high = pg_temp.u(1)),
  '6) the chat is gone with Дана''s account, Нурлан''s messages too');
select pg_temp.check(pg_temp.notes(2) = 0 and pg_temp.notes(1) = 0,
  '6) …and the Telegram messages with her text, those sent to Нурлан too');

rollback;
