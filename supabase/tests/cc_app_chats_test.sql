-- Tests for what the «Чаты» tab of the iOS app needs —
-- supabase/migrations/20261218140000_cc_app_chats.sql (docs/booking-chat.md,
-- «Приложение iOS»; docs/ios-native-plan.md, step 3).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_app_chats_test.sql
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

-- …01 the traveller, …02 the organizer, …03 the traveller's friend, …04 someone else.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7e000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
-- Bookings: …11 new, …12 accepted in 10 days, …13 cancelled with messages,
-- …14 cancelled without, …15 a guest's, …16 accepted, the trip was yesterday (still
-- open), …17 of user 4.
create function pg_temp.b(_n integer) returns uuid language sql immutable as $$
  select ('7e100000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.c(_n integer) returns uuid language sql immutable as $$
  select ('7e400000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.ids(_list jsonb) returns text language sql as $$
  select coalesce(string_agg(right(x ->> 'booking_id', 2), ',' order by n), '')
  from jsonb_array_elements(_list) with ordinality as t (x, n) $$;
-- How many messages are stored, whoever asks: the tables are closed to the API.
create function pg_temp.msgs(_kind text, _key uuid) returns bigint language sql security definer as $$
  select case _kind
    when 'booking' then (select count(*) from public.booking_messages where booking_id = _key)
    when 'friend' then (select count(*) from public.friend_messages where sender_id = _key)
    else (select count(*) from public.team_messages where user_id = _key) end $$;
create function pg_temp.chat_of(_list jsonb, _booking uuid) returns jsonb language sql as $$
  select x from jsonb_array_elements(_list) x where x ->> 'booking_id' = _booking::text $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'app-chat-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 4) n;
update public.profiles p set username = v.nick
from (values (pg_temp.u(1), 'dana_ac'), (pg_temp.u(3), 'asel_ac')) v (id, nick) where p.id = v.id;
insert into public.friendships (user_low, user_high, requested_by, status, accepted_at)
values (least(pg_temp.u(1), pg_temp.u(3)), greatest(pg_temp.u(1), pg_temp.u(3)), pg_temp.u(1), 'accepted', now());
insert into public.organizer_profiles (id, user_id, display_name, type)
values ('7e200000-0000-4000-8000-000000000002', pg_temp.u(2), 'Ала-Арча Тур', 'company');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status, start_point)
values ('7e300000-0000-4000-8000-000000000001', '7e200000-0000-4000-8000-000000000002',
  'app-chat-tour', 'Озеро Ала-Куль', 9000, 'published', '  Бишкек, Ала-Тоо  ');
insert into public.tour_translations (tour_id, lang, title)
values ('7e300000-0000-4000-8000-000000000001', 'en', 'Ala-Kul Lake')
on conflict do nothing;
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at, created_at)
values
  (pg_temp.b(11), '7e300000-0000-4000-8000-000000000001', pg_temp.u(1), 'Айжан', '+996555000001', current_date + 30, 'new', now(), now() - interval '5 days'),
  (pg_temp.b(12), '7e300000-0000-4000-8000-000000000001', pg_temp.u(1), 'Айжан', '+996555000001', current_date + 10, 'accepted', now(), now() - interval '4 days'),
  (pg_temp.b(13), '7e300000-0000-4000-8000-000000000001', pg_temp.u(1), 'Айжан', '+996555000001', current_date + 20, 'cancelled', now(), now() - interval '3 days'),
  (pg_temp.b(14), '7e300000-0000-4000-8000-000000000001', pg_temp.u(1), 'Айжан', '+996555000001', current_date + 21, 'cancelled', now(), now() - interval '2 days'),
  (pg_temp.b(15), '7e300000-0000-4000-8000-000000000001', null, 'Гость', '+996555000009', current_date + 5, 'new', now(), now() - interval '1 day'),
  (pg_temp.b(16), '7e300000-0000-4000-8000-000000000001', pg_temp.u(1), 'Айжан', '+996555000001', current_date - 1, 'accepted', now(), now() - interval '6 days'),
  (pg_temp.b(17), '7e300000-0000-4000-8000-000000000001', pg_temp.u(4), 'Бакыт', '+996555000004', current_date + 3, 'accepted', now(), now() - interval '7 days');
-- A chat that was written in before its booking was cancelled.
insert into public.booking_messages (booking_id, sender_id, sender_role, body, created_at)
values (pg_temp.b(13), pg_temp.u(2), 'organizer', 'Группа не набралась', now() - interval '2 hours');

-- ====================================================================
-- 0) The migration and the rights
-- ====================================================================
select pg_temp.check(exists (select 1 from public.cc_migration_marks where name = '20261218140000_cc_app_chats'),
  '0) the migration''s mark');
select pg_temp.check(
  not has_table_privilege('anon', 'public.chat_sends', 'select')
  and not has_table_privilege('authenticated', 'public.chat_sends', 'select')
  and not has_table_privilege('authenticated', 'public.chat_sends', 'insert')
  and (select relrowsecurity from pg_class where oid = 'public.chat_sends'::regclass),
  '0) chat_sends: closed to the API');
select pg_temp.check(
  not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'),
  '0) ' || f || ': signed-in only')
from unnest(array['public.my_booking_chats(text)', 'public.my_trip_reminders(text)',
  'public.send_booking_message_once(uuid, text, uuid)', 'public.send_friend_message_once(text, text, uuid)',
  'public.send_team_message_once(text, uuid)']) f;
select pg_temp.check(
  not has_function_privilege('authenticated', f, 'execute'), '0) ' || f || ': not for the API')
from unnest(array['public._chat_send_claim(uuid, uuid, text, text)', 'public._chat_send_done(uuid, uuid, jsonb)']) f;

-- ====================================================================
-- 1) The list of booking chats
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.ids(public.my_booking_chats()) = '13,12,11,16',
  '1) the traveller: the chat with messages first, then the bookings to write about, the newest first; '
  || 'a closed booking without messages and another person''s booking are not listed');
select pg_temp.check(
  (select c ->> 'role' = 'tourist' and not (c ->> 'open')::boolean and not (c ->> 'blocked')::boolean
      and c ->> 'status' = 'cancelled' and c -> 'tour' ->> 'slug' = 'app-chat-tour'
      and c -> 'tour' ->> 'title' = 'Озеро Ала-Куль' and c -> 'other' ->> 'name' = 'Ала-Арча Тур'
      and c -> 'last' ->> 'body' = 'Группа не набралась' and not (c -> 'last' ->> 'mine')::boolean
      and (c ->> 'unread')::int = 1 and c ->> 'last_at' is not null
   from pg_temp.chat_of(public.my_booking_chats(), pg_temp.b(13)) c),
  '1) a closed chat: read only, the organizer''s name, the last message, one unread');
select pg_temp.check(
  (select (c ->> 'open')::boolean and c -> 'last' = 'null'::jsonb and c ->> 'last_at' is null
      and (c ->> 'unread')::int = 0 and c ->> 'date' = (current_date + 10)::text
   from pg_temp.chat_of(public.my_booking_chats(), pg_temp.b(12)) c),
  '1) an open booking without messages: nothing unread, its date');
select pg_temp.check(
  (select c -> 'tour' ->> 'title' = 'Ala-Kul Lake'
   from pg_temp.chat_of(public.my_booking_chats('en'), pg_temp.b(12)) c),
  '1) the traveller reads the tour''s title in their language');
select pg_temp.check(
  (public.my_chat_unread() ->> 'tourist')::int
    = (select sum((c ->> 'unread')::int) from jsonb_array_elements(public.my_booking_chats()) c),
  '1) the unread counts add up to my_chat_unread');

select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.ids(public.my_booking_chats()) = '13',
  '1) the organizer: only the chats that have messages; a guest''s booking has none');
select pg_temp.check(
  (select c ->> 'role' = 'organizer' and c -> 'other' ->> 'name' = 'Человек 1'
      and (c -> 'last' ->> 'mine')::boolean and (c ->> 'unread')::int = 0
      and c -> 'tour' ->> 'title' = 'Озеро Ала-Куль'
   from pg_temp.chat_of(public.my_booking_chats('en'), pg_temp.b(13)) c),
  '1) the organizer: the traveller''s name, their own last message, the title as they wrote it');

select pg_temp.act_as(pg_temp.u(1));
select public.booking_chat_read(pg_temp.b(13));
select pg_temp.check(
  (select (c ->> 'unread')::int = 0 from pg_temp.chat_of(public.my_booking_chats(), pg_temp.b(13)) c),
  '1) a chat that was read has nothing unread');

select pg_temp.owner();
insert into public.user_blocks (blocker_id, blocked_id) values (pg_temp.u(2), pg_temp.u(1));
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.ids(public.my_booking_chats()) = '13',
  '1) blocked: the chats with messages stay, a booking with nothing written is not offered');
select pg_temp.check(
  (select (c ->> 'blocked')::boolean and not (c ->> 'open')::boolean
   from pg_temp.chat_of(public.my_booking_chats(), pg_temp.b(13)) c),
  '1) blocked: read only');
select pg_temp.owner();
delete from public.user_blocks where blocker_id = pg_temp.u(2);

select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(public.my_booking_chats() = '[]'::jsonb, '1) no bookings: an empty list');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.fails('select public.my_booking_chats()', '42501'), '1) a guest is refused');

-- ====================================================================
-- 2) A message is sent once
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
create temp table first_answer as
  select public.send_booking_message_once(pg_temp.b(11), '  Во сколько сбор?  ', pg_temp.c(1)) as a;
select pg_temp.check(
  (select a ->> 'body' = 'Во сколько сбор?' and (a ->> 'mine')::boolean and a ->> 'id' is not null
      and a ->> 'repeat' is null from first_answer),
  '2) the first call sends: the answer of send_booking_message');
select pg_temp.check(
  (select r ->> 'id' = a ->> 'id' and r ->> 'body' = 'Во сколько сбор?' and (r ->> 'repeat')::boolean
      and (r ->> 'created_at')::timestamptz = (a ->> 'created_at')::timestamptz
   from first_answer, public.send_booking_message_once(pg_temp.b(11), 'Во сколько сбор?', pg_temp.c(1)) r),
  '2) the same id again: the same message, marked as a repeat');
select pg_temp.check(
  pg_temp.msgs('booking', pg_temp.b(11)) = 1, '2) one message is stored');
select pg_temp.check(
  (select public.send_booking_message_once(pg_temp.b(11), 'Во сколько сбор?', pg_temp.c(2)) ->> 'repeat' is null)
  and pg_temp.msgs('booking', pg_temp.b(11)) = 2,
  '2) the same text with another id is another message');
select pg_temp.check(
  (select public.send_booking_message_once(pg_temp.b(11), 'Без id', null) ->> 'repeat' is null)
  and pg_temp.msgs('booking', pg_temp.b(11)) = 3,
  '2) without an id: a plain send');

-- A refusal is an error: nothing is kept, and the id can be used again.
select pg_temp.check(
  pg_temp.fails(format('select public.send_booking_message_once(%L, %L, %L)', pg_temp.b(14), 'Привет', pg_temp.c(3)),
    'chat_closed'),
  '2) a closed chat refuses, as send_booking_message does');
select pg_temp.owner();
select pg_temp.check(not exists (select 1 from public.chat_sends where client_id = pg_temp.c(3)),
  '2) a refused call leaves no trace of its id');
select pg_temp.check(
  (select count(*) = 2 and bool_and(message_id is not null and blocked is null and kind = 'booking')
   from public.chat_sends where user_id = pg_temp.u(1)),
  '2) the ids are kept with the message''s id, never its text');

-- The filter's refusal is an answer, and a repeat gets the same one: the
-- attempt is counted once.
insert into public.chat_filter_terms (term, mode, category) values ('запретноеслово', 'block', 'other');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  public.send_booking_message_once(pg_temp.b(11), 'тут запретноеслово', pg_temp.c(4)) = '{"blocked": "other"}'::jsonb
  and public.send_booking_message_once(pg_temp.b(11), 'тут запретноеслово', pg_temp.c(4)) = '{"blocked": "other"}'::jsonb,
  '2) a message the filter refused: the same refusal on a repeat');
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 1 from public.chat_filter_hits where user_id = pg_temp.u(1)),
  '2) the refused attempt is counted once');

-- Friends and the team.
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select a ->> 'id' = r ->> 'id' and (r ->> 'repeat')::boolean and a ->> 'body' = 'Привет!'
   from public.send_friend_message_once('asel_ac', 'Привет!', pg_temp.c(5)) a,
        public.send_friend_message_once('asel_ac', 'Привет!', pg_temp.c(5)) r)
  and pg_temp.msgs('friend', pg_temp.u(1)) = 1,
  '2) a friend: one message for one id');
select pg_temp.check(
  pg_temp.fails(format('select public.send_friend_message_once(%L, %L, %L)', 'nobody_ac', 'Привет', pg_temp.c(6)),
    'chat_not_found')
  or pg_temp.fails(format('select public.send_friend_message_once(%L, %L, %L)', 'nobody_ac', 'Привет', pg_temp.c(6)),
    'chat_not_friends'),
  '2) a friend: the refusals of send_friend_message');
select pg_temp.check(
  (select a ->> 'id' = r ->> 'id' and (r ->> 'repeat')::boolean and r ->> 'team' = 'false'
   from public.send_team_message_once('Вопрос команде', pg_temp.c(7)) a,
        public.send_team_message_once('Вопрос команде', pg_temp.c(7)) r)
  and pg_temp.msgs('team', pg_temp.u(1)) = 1,
  '2) the team: one message for one id');

-- Another account's id is its own.
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(
  (select public.send_booking_message_once(pg_temp.b(17), 'Моё сообщение', pg_temp.c(1)) ->> 'repeat' is null)
  and pg_temp.msgs('booking', pg_temp.b(17)) = 1,
  '2) the same id from another account is not a repeat');

-- A chat deleted since: the repeat still answers, with what was sent.
select pg_temp.owner();
delete from public.booking_messages where booking_id = pg_temp.b(17);
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(
  (select r ->> 'body' = 'Моё сообщение' and (r ->> 'repeat')::boolean
   from public.send_booking_message_once(pg_temp.b(17), 'Моё сообщение', pg_temp.c(1)) r)
  and pg_temp.msgs('booking', pg_temp.b(17)) = 0,
  '2) a repeat after the message is gone stores nothing');

-- Old ids are forgotten.
select pg_temp.owner();
update public.chat_sends set created_at = now() - interval '31 days' where user_id = pg_temp.u(1);
select pg_temp.act_as(pg_temp.u(1));
select public.send_team_message_once('Ещё вопрос', pg_temp.c(8));
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 1 from public.chat_sends where user_id = pg_temp.u(1)),
  '2) ids older than 30 days are deleted on the next send');

-- ====================================================================
-- 3) The trips ahead
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select jsonb_array_length(r) = 1 and r -> 0 ->> 'booking_id' = pg_temp.b(12)::text
      and r -> 0 ->> 'date' = (current_date + 10)::text and r -> 0 -> 'tour' ->> 'title' = 'Озеро Ала-Куль'
      and r -> 0 ->> 'start_point' = 'Бишкек, Ала-Тоо' and r -> 0 ->> 'organizer' = 'Ала-Арча Тур'
   from public.my_trip_reminders() r),
  '3) only accepted bookings from today on: date, tour, meeting point, organizer');
select pg_temp.check(
  (select r -> 0 -> 'tour' ->> 'title' = 'Ala-Kul Lake' from public.my_trip_reminders('en') r),
  '3) the title in the traveller''s language');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.my_trip_reminders() = '[]'::jsonb, '3) the organizer''s tours are not their trips');

-- ====================================================================
-- 4) A deleted account
-- ====================================================================
select pg_temp.owner();
delete from auth.users where id = pg_temp.u(1);
select pg_temp.check(not exists (select 1 from public.chat_sends where user_id = pg_temp.u(1)),
  '4) a deleted account takes its ids with it');

rollback;
