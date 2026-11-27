-- Tests for the chat of a booking — supabase/migrations/20261127200000_cc_booking_chat.sql
-- (docs/booking-chat.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_booking_chat_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …». The
-- migration does not run here again: 20261127230000_cc_friend_chat.sql
-- replaced telegram_chat_claim (it takes p_kinds now).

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

-- …01 the traveller, …02 the organizer, …03 someone else.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7c000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
-- Bookings: …11 open, …12 cancelled, …13 a guest's (no account), …14 completed long ago.
create function pg_temp.b(_n integer) returns uuid language sql immutable as $$
  select ('7c100000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.notes(_to integer) returns bigint language sql as $$
  select count(*) from public.telegram_chat_notifications where user_id = pg_temp.u(_to) $$;
create function pg_temp.unread(_field text) returns jsonb language sql as $$
  select public.my_chat_unread() -> _field $$;

delete from public.telegram_chat_notifications;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'chat-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 3) n;
update public.profiles set first_name = 'Айжан', preferred_language = 'en' where id = pg_temp.u(1);
insert into public.organizer_profiles (id, user_id, display_name, type)
values ('7c200000-0000-4000-8000-000000000002', pg_temp.u(2), 'Ала-Арча Тур', 'company');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status)
values ('7c300000-0000-4000-8000-000000000001', '7c200000-0000-4000-8000-000000000002',
  'chat-tour', 'Озеро Ала-Куль', 9000, 'published');
insert into public.tour_translations (tour_id, lang, title)
values ('7c300000-0000-4000-8000-000000000001', 'en', 'Ala-Kul Lake')
on conflict do nothing;
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at)
values
  (pg_temp.b(11), '7c300000-0000-4000-8000-000000000001', pg_temp.u(1), 'Айжан', '+996555000001', current_date + 10, 'new', now()),
  (pg_temp.b(12), '7c300000-0000-4000-8000-000000000001', pg_temp.u(1), 'Айжан', '+996555000001', current_date + 20, 'cancelled', now()),
  (pg_temp.b(13), '7c300000-0000-4000-8000-000000000001', null, 'Гость', '+996555000009', current_date + 5, 'new', now()),
  (pg_temp.b(14), '7c300000-0000-4000-8000-000000000001', pg_temp.u(1), 'Айжан', '+996555000001', current_date - 40, 'completed', now());
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
  (pg_temp.u(1), 860001, 860001, true),
  (pg_temp.u(2), 860002, 860002, true);

-- ====================================================================
-- 1) Who is in the chat
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select c ->> 'role' = 'tourist' and (c ->> 'open')::boolean and c -> 'other' ->> 'name' = 'Ала-Арча Тур'
      and jsonb_array_length(c -> 'messages') = 0
   from public.booking_chat(pg_temp.b(11)) c),
  '1) the traveller: an empty open chat with the organizer');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select c ->> 'role' = 'organizer' and c -> 'other' ->> 'name' = 'Человек 1'
   from public.booking_chat(pg_temp.b(11)) c),
  '1) the organizer: the same chat, with the traveller');
select pg_temp.check(pg_temp.fails(format('select public.booking_chat(%L)', pg_temp.b(13)), 'chat_not_found'),
  '1) a guest''s booking (no account) has no chat');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.fails(format('select public.booking_chat(%L)', pg_temp.b(11)), 'chat_not_found'),
  '1) someone else does not read it');
select pg_temp.check(pg_temp.fails(format('select public.send_booking_message(%L, %L)', pg_temp.b(11), 'Привет'), 'chat_not_found'),
  '1) …nor writes');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.fails(format('select public.booking_chat(%L)', pg_temp.b(11)), '42501'),
  '1) a guest cannot ask');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.fails('select count(*) from public.booking_messages', '42501'),
  '1) the table is closed');

-- ====================================================================
-- 2) The traveller writes; the organizer has it unread and a Telegram message
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select (m ->> 'mine')::boolean and m ->> 'body' = 'Здравствуйте! Можно с ребёнком 10 лет?'
   from public.send_booking_message(pg_temp.b(11), '  Здравствуйте! Можно с ребёнком 10 лет?  ') m),
  '2) sent, trimmed');
select pg_temp.check(pg_temp.unread('tourist') = '0'::jsonb, '2) one''s own message is not unread');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  pg_temp.unread('organizer') = '1'::jsonb and pg_temp.unread('by_booking') = jsonb_build_object(pg_temp.b(11)::text, 1),
  '2) the organizer: one unread, on this booking');
select pg_temp.check(
  (select not (c -> 'messages' -> 0 ->> 'mine')::boolean from public.booking_chat(pg_temp.b(11)) c),
  '2) the organizer reads it as the other''s');
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 1 and bool_and(lang = 'ru' and chat_id = 860002 and data ->> 'to' = 'organizer'
      and data ->> 'sender_name' = 'Айжан' and data ->> 'tour_title' = 'Озеро Ала-Куль'
      and data ->> 'text' = 'Здравствуйте! Можно с ребёнком 10 лет?')
   from public.telegram_chat_notifications where user_id = pg_temp.u(2)),
  '2) a Telegram message to the organizer: who, the tour, the text');

-- A burst: one message in Telegram while the first is not read.
select pg_temp.act_as(pg_temp.u(1));
select public.send_booking_message(pg_temp.b(11), 'И ещё: есть ли трансфер?');
select public.send_booking_message(pg_temp.b(11), 'Спасибо!');
select pg_temp.owner();
select pg_temp.check(pg_temp.notes(2) = 1, '2) a burst is one Telegram message');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.unread('organizer') = '3'::jsonb, '2) …but three unread');

-- ====================================================================
-- 3) The organizer reads and answers
-- ====================================================================
select public.booking_chat_read(pg_temp.b(11));
select pg_temp.check(pg_temp.unread('organizer') = '0'::jsonb, '3) read: nothing unread');
select public.send_booking_message(pg_temp.b(11), 'Да, с ребёнком можно. Трансфер из Бишкека есть.');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.unread('tourist') = '1'::jsonb, '3) the traveller has the answer unread');
select pg_temp.check(
  (select c ->> 'other_read_at' is not null and jsonb_array_length(c -> 'messages') = 4
   from public.booking_chat(pg_temp.b(11)) c),
  '3) the traveller sees four messages and that the organizer read theirs');
select pg_temp.owner();
select pg_temp.check(
  (select lang = 'en' and data ->> 'to' = 'tourist' and data ->> 'tour_title' = 'Ala-Kul Lake'
      and data ->> 'sender_name' = 'Ала-Арча Тур'
   from public.telegram_chat_notifications where user_id = pg_temp.u(1)),
  '3) Telegram to the traveller in their language, with the tour''s English title');
-- Read since the last message: a new one goes to Telegram again.
select pg_temp.act_as(pg_temp.u(1));
select public.send_booking_message(pg_temp.b(11), 'Отлично, ждём!');
select pg_temp.owner();
select pg_temp.check(pg_temp.notes(2) = 2, '3) the organizer read the last: the next one is a new Telegram message');

-- ====================================================================
-- 4) The rules
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.fails(format('select public.send_booking_message(%L, %L)', pg_temp.b(11), '   '), 'chat_invalid_text'),
  '4) not an empty message');
select pg_temp.check(pg_temp.fails(format('select public.send_booking_message(%L, %L)', pg_temp.b(11), repeat('я', 2001)), 'chat_invalid_text'),
  '4) not longer than 2000');
select pg_temp.check(
  (select not (c ->> 'open')::boolean from public.booking_chat(pg_temp.b(12)) c)
    and pg_temp.fails(format('select public.send_booking_message(%L, %L)', pg_temp.b(12), 'Привет'), 'chat_closed'),
  '4) a cancelled booking: read only');
select pg_temp.check(pg_temp.fails(format('select public.send_booking_message(%L, %L)', pg_temp.b(14), 'Привет'), 'chat_closed'),
  '4) completed more than 30 days ago: read only');
select pg_temp.owner();
insert into public.booking_messages (booking_id, sender_id, sender_role, body)
select pg_temp.b(11), pg_temp.u(1), 'tourist', 'спам ' || n from generate_series(1, 30) n;
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.fails(format('select public.send_booking_message(%L, %L)', pg_temp.b(11), 'Ещё'), 'chat_rate_limited'),
  '4) not more than 30 in 10 minutes');
select pg_temp.owner();
update public.profiles set status = 'blocked' where id = pg_temp.u(1);
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.fails(format('select public.booking_chat(%L)', pg_temp.b(11)), '42501'),
  '4) a blocked account cannot use the chat');
select pg_temp.owner();
update public.profiles set status = 'active' where id = pg_temp.u(1);

-- ====================================================================
-- 5) The bot's queue
-- ====================================================================
select pg_temp.check(
  (select jsonb_array_length(j) = 3 and bool_and((x ->> 'chat')::boolean)
   from public.telegram_chat_claim(20) j, jsonb_array_elements(j) x group by j),
  '5) the bot takes the chat''s messages');
select public.telegram_chat_mark(id, true, null, 77) from public.telegram_chat_notifications;
select pg_temp.check(
  (select bool_and(status = 'sent') from public.telegram_chat_notifications),
  '5) …and marks them sent');
select pg_temp.check(
  not has_function_privilege('authenticated', 'public.telegram_chat_claim(integer, text[])', 'execute')
    and has_function_privilege('service_role', 'public.telegram_chat_claim(integer, text[])', 'execute')
    and not has_function_privilege('anon', 'public.send_booking_message(uuid, text)', 'execute'),
  '5) the queue is the server''s');

-- ====================================================================
-- 6) A booking without its traveller has no chat
-- ====================================================================
-- Account deletion leaves the booking without the person (docs/account-deletion.md).
update public.bookings set tourist_id = null where id = pg_temp.b(11);
select pg_temp.check(
  not exists (select 1 from public.booking_messages where booking_id = pg_temp.b(11))
    and not exists (select 1 from public.booking_chat_reads where booking_id = pg_temp.b(11))
    and not exists (select 1 from public.telegram_chat_notifications where booking_id = pg_temp.b(11)),
  '6) the booking lost its traveller: the whole chat is gone, the organizer''s messages too');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails(format('select public.booking_chat(%L)', pg_temp.b(11)), 'chat_not_found'),
  '6) …and the organizer has no chat there');
select pg_temp.owner();
insert into public.booking_messages (booking_id, sender_id, sender_role, body)
values (pg_temp.b(12), pg_temp.u(1), 'tourist', 'Последнее');
delete from auth.users where id = pg_temp.u(1);
select pg_temp.check(
  not exists (select 1 from public.booking_messages where sender_id = pg_temp.u(1)),
  '6) a deleted account takes its messages with it');

rollback;
