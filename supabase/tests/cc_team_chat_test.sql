-- Tests for the chat with the Tourricon team —
-- supabase/migrations/20261128160000_cc_team_chat.sql (docs/team-chat.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_team_chat_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

-- The migration is not applied again here: 20261130120000_cc_ops_alerts.sql
-- widened the chat queue's kinds after it (scripts/sql-tests-guard.mjs).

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

-- …01 a moderator, …02 an administrator (both with the bot), …03 a moderator
-- without the bot; …04 a traveller who is also an organizer, …05 a traveller
-- speaking English (with the bot), …06 nobody special.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7d000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.inbox(_staff integer, _person integer) returns bigint language sql as $$
  select count(*) from public.telegram_chat_notifications n
  where n.kind = 'team_inbox' and n.user_id = pg_temp.u(_staff) and n.data ->> 'user_id' = pg_temp.u(_person)::text $$;
create function pg_temp.to_person(_n integer) returns bigint language sql as $$
  select count(*) from public.telegram_chat_notifications n
  where n.kind = 'team_message' and n.user_id = pg_temp.u(_n) $$;

-- Only this test's staff get Telegram.
update public.profiles set is_admin = false, is_moderator = false where is_admin or is_moderator;
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'team-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 6) n;
update public.profiles set is_moderator = true, first_name = 'Айгуль' where id = pg_temp.u(1);
update public.profiles set is_admin = true, first_name = 'Бакыт' where id = pg_temp.u(2);
update public.profiles set is_moderator = true where id = pg_temp.u(3);
update public.profiles set username = 'altyn_too', first_name = 'Нурлан' where id = pg_temp.u(4);
update public.profiles set username = 'emma_trip', preferred_language = 'en' where id = pg_temp.u(5);
insert into public.organizer_profiles (id, user_id, display_name, type)
values ('7d100000-0000-4000-8000-000000000004', pg_temp.u(4), 'Алтын Тоо', 'company');
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
  (pg_temp.u(1), 892001, 892001, true),
  (pg_temp.u(2), 892002, 892002, true),
  (pg_temp.u(5), 892005, 892005, true);
-- A pause from «Переписка» does not close the chat with the team.
insert into public.chat_restrictions (user_id, muted_until, reason) values (pg_temp.u(4), 'infinity', 'Тест');

-- ====================================================================
-- 1) Rights
-- ====================================================================
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.fails('select public.send_team_message(''Привет'')', '42501')
    and pg_temp.fails('select public.my_team_chat()', '42501'),
  '1) a guest can neither write nor read');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(pg_temp.fails('select public.staff_team_chats()', '42501')
    and pg_temp.fails('select public.staff_team_chat(''' || pg_temp.u(4) || ''')', '42501')
    and pg_temp.fails('select public.staff_send_team_message(''' || pg_temp.u(4) || ''', ''Привет'')', '42501')
    and pg_temp.fails('select public.staff_team_find_people(''altyn'')', '42501')
    and pg_temp.fails('select public.staff_team_unread()', '42501'),
  '1) a traveller cannot do what the team does');
select pg_temp.check(pg_temp.fails('select count(*) from public.team_messages', '42501')
    and pg_temp.fails('select count(*) from public.team_chats', '42501'),
  '1) the tables are closed');
select pg_temp.check(
  (select (c ->> 'messages') = '[]' and c ->> 'team_read_at' is null from public.my_team_chat() c)
    and (select (u ->> 'unread')::int = 0 and u -> 'last' = 'null'::jsonb from public.my_team_unread() u),
  '1) nobody wrote yet: an empty chat, nothing unread');

-- ====================================================================
-- 2) A person writes to the team: no friendship, even under a pause
-- ====================================================================
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check((select (m ->> 'mine')::boolean and not (m ->> 'team')::boolean
                      from public.send_team_message('  Здравствуйте, не приходят заявки  ') m),
  '2) an organizer under a pause writes to the team');
select public.send_team_message('И ещё: тур не виден в каталоге');
select pg_temp.check(pg_temp.fails('select public.send_team_message(''   '')', 'chat_invalid_text')
    and pg_temp.fails('select public.send_team_message(repeat(''а'', 2001))', 'chat_invalid_text'),
  '2) from 1 to 2000 characters');
select pg_temp.owner();
select pg_temp.check(pg_temp.inbox(1, 4) = 1 and pg_temp.inbox(2, 4) = 1,
  '2) each staff member with the bot learns of it once for two messages');
select pg_temp.check(
  (select n.lang = 'ru' and n.data ->> 'sender_name' = 'Нурлан' and n.data ->> 'organizer' = 'Алтын Тоо'
     and n.data ->> 'username' = 'altyn_too' and n.data ->> 'text' = 'Здравствуйте, не приходят заявки'
   from public.telegram_chat_notifications n where n.kind = 'team_inbox' and n.user_id = pg_temp.u(1)),
  '2) in Russian, with the name, the company and the text');
select pg_temp.check(not exists (select 1 from public.telegram_chat_notifications n
                                 where n.kind = 'team_inbox' and n.user_id = pg_temp.u(3)),
  '2) a moderator without the bot gets nothing');

-- ====================================================================
-- 3) The team sees it, finds people, reads
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select jsonb_array_length(l) = 1 and (l -> 0 ->> 'unread')::int = 2
     and l -> 0 -> 'person' ->> 'username' = 'altyn_too'
     and l -> 0 -> 'person' -> 'organizer' ->> 'name' = 'Алтын Тоо'
     and l -> 0 -> 'last' ->> 'body' = 'И ещё: тур не виден в каталоге'
     and not (l -> 0 -> 'last' ->> 'team')::boolean
   from public.staff_team_chats() l),
  '3) the list: the person with the company, two unread, the last message');
select pg_temp.check(
  jsonb_array_length(public.staff_team_chats('@ALTYN')) = 1
    and jsonb_array_length(public.staff_team_chats('team-4@test')) = 1
    and jsonb_array_length(public.staff_team_chats('нурлан')) = 0
    and jsonb_array_length(public.staff_team_chats('эмма')) = 0,
  '3) the list is searched by @nickname and email');
select pg_temp.check(public.staff_team_unread() = 1, '3) one chat waits for an answer');
select pg_temp.check(
  (select bool_or(x ->> 'username' = 'emma_trip' and not (x ->> 'has_chat')::boolean)
     and not bool_or((x ->> 'id')::uuid = pg_temp.u(1))
   from jsonb_array_elements(public.staff_team_find_people('team-')) x)
    and public.staff_team_find_people('e') = '[]'::jsonb
    and (select x -> 0 ->> 'email' = 'team-5@test.kg' from public.staff_team_find_people('@emma') x),
  '3) find people by part of a nickname or email, not oneself, from two characters');
select pg_temp.check(
  (select c -> 'person' ->> 'email' = 'team-4@test.kg' and jsonb_array_length(c -> 'messages') = 2
     and not (c -> 'messages' -> 0 ->> 'mine')::boolean
   from public.staff_team_chat(pg_temp.u(4)) c),
  '3) the chat: the person with the email, their messages on the other side');
select public.staff_team_chat_read(pg_temp.u(4));
select pg_temp.check(public.staff_team_unread() = 0 and (public.staff_team_chats() -> 0 ->> 'unread')::int = 0,
  '3) read by one of the team — read for the team');

-- ====================================================================
-- 4) The team answers; the person reads
-- ====================================================================
select pg_temp.check(
  (select (m ->> 'mine')::boolean and (m ->> 'team')::boolean and m ->> 'author' = 'Айгуль'
   from public.staff_send_team_message(pg_temp.u(4), 'Проверили: заявки снова приходят') m),
  '4) a moderator answers as the team');
select pg_temp.act_as(pg_temp.u(2));
select public.staff_send_team_message(pg_temp.u(4), 'Если что — пишите сюда');
select pg_temp.check(
  (select string_agg(coalesce(m ->> 'author', '-'), ',' order by ord) = '-,-,Айгуль,Бакыт'
   from jsonb_array_elements(public.staff_team_chat(pg_temp.u(4)) -> 'messages') with ordinality x(m, ord)),
  '4) the team sees who of them wrote');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(
  (select jsonb_array_length(c -> 'messages') = 4 and not (c -> 'messages' -> 2 ->> 'mine')::boolean
     and (c -> 'messages' -> 2 ->> 'team')::boolean and not (c -> 'messages' -> 2 ? 'author')
   from public.my_team_chat() c),
  '4) the person sees «the team», not who of them');
select pg_temp.check((select (u ->> 'unread')::int = 2 and not (u -> 'last' ->> 'mine')::boolean
                      from public.my_team_unread() u),
  '4) two unread from the team');
select public.team_chat_read();
select pg_temp.check((select (u ->> 'unread')::int = 0 from public.my_team_unread() u), '4) read');
select pg_temp.check((select c ->> 'team_read_at' is not null from public.my_team_chat() c),
  '4) the person sees the team read their messages');

-- ====================================================================
-- 5) The team writes first; Telegram to the person
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.fails('select public.staff_send_team_message(''' || pg_temp.u(1) || ''', ''Себе'')', 'team_chat_self'),
  '5) not to oneself');
select pg_temp.check(pg_temp.fails('select public.staff_send_team_message(gen_random_uuid(), ''Кому?'')', 'chat_not_found'),
  '5) not to nobody');
select public.staff_send_team_message(pg_temp.u(5), 'Hello! Your review is published.');
select public.staff_send_team_message(pg_temp.u(5), 'Thank you for travelling with us.');
select pg_temp.owner();
select pg_temp.check(pg_temp.to_person(5) = 1
    and (select n.lang = 'en' and n.data ->> 'text' = 'Hello! Your review is published.'
         from public.telegram_chat_notifications n where n.kind = 'team_message' and n.user_id = pg_temp.u(5)),
  '5) one message in Telegram for two, in the person''s language');
select pg_temp.check(pg_temp.to_person(4) = 0, '5) no bot — no Telegram');
select pg_temp.act_as(pg_temp.u(5));
select public.team_chat_read();
select pg_temp.act_as(pg_temp.u(1));
select public.staff_send_team_message(pg_temp.u(5), 'One more thing.');
select pg_temp.owner();
select pg_temp.check(pg_temp.to_person(5) = 2, '5) read — the next one comes again');

-- The person answers after the team read the chat: the team learns again.
select pg_temp.act_as(pg_temp.u(4));
select public.send_team_message('Спасибо!');
select pg_temp.owner();
select pg_temp.check(pg_temp.inbox(1, 4) = 2 and pg_temp.inbox(2, 4) = 2, '5) read by the team — the next one comes again');

-- ====================================================================
-- 6) Limits
-- ====================================================================
select pg_temp.act_as(pg_temp.u(6));
select public.send_team_message('Сообщение ' || n) from generate_series(1, 30) n;
select pg_temp.check(pg_temp.fails('select public.send_team_message(''Ещё одно'')', 'chat_rate_limited'),
  '6) not more than 30 messages in 10 minutes');

-- ====================================================================
-- 7) A deleted account takes the chat and the team's Telegram with its text
-- ====================================================================
select pg_temp.owner();
delete from auth.users where id = pg_temp.u(4);
select pg_temp.check(not exists (select 1 from public.team_chats where user_id = pg_temp.u(4))
    and not exists (select 1 from public.team_messages where user_id = pg_temp.u(4))
    and pg_temp.inbox(1, 4) = 0 and pg_temp.inbox(2, 4) = 0,
  '7) the chat, its messages and the team''s Telegram with its text are gone');
-- A staff member leaving keeps the team's answers.
delete from auth.users where id = pg_temp.u(2);
select pg_temp.check(exists (select 1 from public.team_messages m where m.user_id = pg_temp.u(5) and m.from_team),
  '7) the team''s messages stay when a staff member leaves');

-- ====================================================================
-- 7a) A blocked account: no counter, no Telegram (health audit HA-0050)
-- ====================================================================
select pg_temp.owner();
update public.telegram_chat_notifications set created_at = now() - interval '1 hour' where kind = 'team_message';
create temp table told as select pg_temp.to_person(5) as n;
update public.profiles set status = 'blocked' where id = pg_temp.u(5);
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(pg_temp.fails('select public.my_team_unread()', 'account_blocked'),
  '7a) the counter of unread refuses a blocked account, as my_friend_unread does');
select pg_temp.act_as(pg_temp.u(1));
select public.staff_send_team_message(pg_temp.u(5), 'Почему аккаунт закрыт');
select pg_temp.owner();
select pg_temp.check(pg_temp.to_person(5) = (select n from told),
  '7a) the team writes to a blocked account: the bot says nothing');
update public.profiles set status = 'active' where id = pg_temp.u(5);
select pg_temp.act_as(pg_temp.u(1));
select public.staff_send_team_message(pg_temp.u(5), 'Аккаунт снова открыт');
select pg_temp.owner();
select pg_temp.check(pg_temp.to_person(5) = (select n + 1 from told), '7a) unblocked: the bot writes again');
select pg_temp.act_as(null, 'authenticated');
select pg_temp.check(pg_temp.fails('select public.my_team_unread()', '42501'), '7a) nobody signed in: refused');

-- ====================================================================
-- 8) The functions
-- ====================================================================
select pg_temp.check(
  not has_function_privilege('authenticated', 'public._team_person(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public._team_inbox_notify(public.team_messages)', 'execute')
    and has_function_privilege('authenticated', 'public.send_team_message(text)', 'execute')
    and not has_function_privilege('anon', 'public.send_team_message(text)', 'execute')
    and not has_function_privilege('anon', 'public.staff_team_chats(text)', 'execute'),
  '8) who may call what');

rollback;
