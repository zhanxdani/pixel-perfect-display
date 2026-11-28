-- Tests for chat safety, step 3: the automatic filter —
-- supabase/migrations/20261128100000_cc_chat_filter.sql (docs/chat-safety.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_chat_filter_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

\ir ../migrations/20261128100000_cc_chat_filter.sql
\ir ../migrations/20261128100000_cc_chat_filter.sql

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

-- What the filter finds: «block:категория», «signal:категория» or «».
create function pg_temp.f(_body text) returns text language sql as $$
  select coalesce('block:' || (x ->> 'block'), '') || coalesce('signal:' || (x ->> 'signal'), '')
  from public._chat_filter(_body) x $$;
create function pg_temp.is(_body text, _expected text) returns void language plpgsql as $$
begin
  perform pg_temp.check(pg_temp.f(_body) = _expected,
    format('1) «%s» → «%s» (got «%s»)', left(_body, 50), _expected, pg_temp.f(_body)));
end $$;

-- ====================================================================
-- 1) What the filter finds, and what it leaves alone
-- ====================================================================
select pg_temp.is('Есть кокаин?', 'block:drugs');
select pg_temp.is('КОКАИН', 'block:drugs');
select pg_temp.is('есть кoкаин', 'block:drugs');            -- a Latin «o»
select pg_temp.is('к.о.к.а.и.н недорого', 'block:drugs');   -- spelled out
select pg_temp.is('к о к а и н', 'block:drugs');
select pg_temp.is('кооокаин', 'block:drugs');               -- letters repeated
select pg_temp.is('Нужен героин', 'block:drugs');
select pg_temp.is('Героиня фильма снималась на Сон-Куле', '');
select pg_temp.is('Ищу закладчика', 'block:drugs');
select pg_temp.is('меф есть?', 'block:drugs');
select pg_temp.is('Читаю «Мефистофеля» в дороге', '');
select pg_temp.is('I have mdma', 'block:drugs');
select pg_temp.is('m d m a', 'block:drugs');
select pg_temp.is('hashish', 'block:drugs');
select pg_temp.is('#hashtag', '');
select pg_temp.is('Интим услуги недорого', 'block:sex');
select pg_temp.is('Сохраните в закладки, пригодится', 'signal:drugs');
select pg_temp.is('weed', 'signal:drugs');
select pg_temp.is('Wed 5th, see you', '');
select pg_temp.is('Возьмите фен, соль и спички; трава высокая, шишки и грибы', '');
select pg_temp.is('Вещи оставите на склад, менеджер встретит', '');
select pg_temp.is('Класс! Ссылка на программу будет завтра', '');
select pg_temp.is('Я и ты, а он?', '');

-- ====================================================================
-- 2) People
-- ====================================================================
-- …01 Азамат (writes), …02–…06 his friends, …07 Мира (moderator, Telegram),
-- …08 Эрмек (account of today, friends with …02–…05), …09 the organizer.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7a000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.friends(_a integer, _b integer) returns void language sql as $$
  insert into public.friendships (user_low, user_high, requested_by, status, accepted_at)
  values (least(pg_temp.u(_a), pg_temp.u(_b)), greatest(pg_temp.u(_a), pg_temp.u(_b)), pg_temp.u(_a), 'accepted', now()) $$;
create function pg_temp.send(_to text, _body text) returns jsonb language sql as $$
  select public.send_friend_message(_to, _body) $$;
create function pg_temp.hits(_n integer, _kind text) returns bigint language sql as $$
  select count(*) from public.chat_filter_hits where user_id = pg_temp.u(_n) and kind = _kind $$;
create function pg_temp.signal(_n integer, _kind text) returns public.chat_signals language sql as $$
  select * from public.chat_signals where user_id = pg_temp.u(_n) and kind = _kind and status = 'new' $$;

delete from public.telegram_chat_notifications;
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at, created_at)
select pg_temp.u(n), 'filter-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now(),
  case when n = 8 then now() else now() - interval '30 days' end
from generate_series(1, 9) n;
update public.profiles p set username = 'f' || right(p.id::text, 2) || '_flt', first_name = 'Человек ' || right(p.id::text, 1)
where p.id in (select pg_temp.u(n) from generate_series(1, 9) n);
update public.profiles set first_name = 'Азамат', name = 'Азамат' where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id = pg_temp.u(7);
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values (pg_temp.u(7), 890007, 890007, true);
select pg_temp.friends(1, n) from generate_series(2, 6) n;
select pg_temp.friends(8, n) from generate_series(2, 5) n;
insert into public.organizer_profiles (id, user_id, display_name, type)
values ('7a200000-0000-4000-8000-000000000009', pg_temp.u(9), 'Тур Девять', 'individual');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status)
values ('7a300000-0000-4000-8000-000000000001', '7a200000-0000-4000-8000-000000000009', 'filter-tour', 'Сон-Куль', 9000, 'published');
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at)
values ('7a100000-0000-4000-8000-000000000001', '7a300000-0000-4000-8000-000000000001', pg_temp.u(1),
  'Азамат', '+996555000001', current_date + 10, 'accepted', now());

-- ====================================================================
-- 3) Blocked: not sent, a mark without the text, then a pause
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.send('f02_flt', 'Есть кокаин, недорого') = '{"blocked": "drugs"}'::jsonb,
  '3) a forbidden word: the answer says «blocked», no error');
select pg_temp.owner();
select pg_temp.check(not exists (select 1 from public.friend_messages where sender_id = pg_temp.u(1))
    and not exists (select 1 from public.friend_chats where user_low = least(pg_temp.u(1), pg_temp.u(2))
                    and user_high = greatest(pg_temp.u(1), pg_temp.u(2))),
  '3) …the message and the chat are not stored');
select pg_temp.check(pg_temp.hits(1, 'banned') = 1 and (pg_temp.signal(1, 'banned')).categories = '{drugs}'
    and (select count(*) = 1 from public.telegram_chat_notifications where kind = 'chat_signal' and user_id = pg_temp.u(7)),
  '3) a mark, a signal for the team, the moderator told in Telegram');
select pg_temp.check(
  not exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name in ('chat_filter_hits', 'chat_signals') and column_name ~ 'body|text'),
  '3) neither the marks nor the signals keep the text');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.send('f02_flt', 'Привет! Как дела?');
select pg_temp.check(pg_temp.send('f03_flt', 'Нужен героин') = '{"blocked": "drugs"}'::jsonb
    and public.send_booking_message('7a100000-0000-4000-8000-000000000001', 'Интим услуги есть?') = '{"blocked": "sex"}'::jsonb,
  '3) in a booking''s chat too');
select pg_temp.owner();
select pg_temp.check(pg_temp.hits(1, 'banned') = 3
    and (select muted_until = 'infinity' and auto from public.chat_restrictions where user_id = pg_temp.u(1))
    and (pg_temp.signal(1, 'banned')).count = 3,
  '3) the third attempt in a day: paused until a decision');
select pg_temp.check(
  exists (select 1 from public.telegram_chat_notifications
          where kind = 'chat_signal' and user_id = pg_temp.u(7) and (data ->> 'paused')::boolean),
  '3) …and the moderator is told it is paused');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.fails('select public.send_friend_message(''f02_flt'', ''Есть кокаин'')', 'chat_restricted')
    and pg_temp.fails('select public.send_friend_message(''f02_flt'', ''Привет'')', 'chat_restricted'),
  '3) paused: nothing goes out');
select pg_temp.owner();
select pg_temp.check(pg_temp.hits(1, 'banned') = 3, '3) …and attempts while paused are not counted');

-- ====================================================================
-- 4) The team decides on a signal without seeing any text
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails('select public.staff_chat_signals()', '42501'), '4) only the team reads signals');
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check(
  (select x ->> 'kind' = 'banned' and x -> 'categories' = '["drugs", "sex"]'::jsonb and (x ->> 'count')::int = 3
      and (x ->> 'muted_auto')::boolean and x -> 'user' ->> 'name' = 'Азамат (@f01_flt)' and not x ? 'body'
   from jsonb_array_elements(public.staff_chat_signals()) x where x -> 'user' ->> 'id' = pg_temp.u(1)::text),
  '4) the signal: who, what, how many times — no text');
select public.staff_resolve_chat_signal(
  (select (x ->> 'id')::uuid from jsonb_array_elements(public.staff_chat_signals()) x
   where x -> 'user' ->> 'id' = pg_temp.u(1)::text), 'warn', 'Не пишите такое');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select s ->> 'muted_until' is null and s ->> 'warned_at' is not null from public.my_chat_safety() s)
    and (pg_temp.send('f02_flt', 'Понял, извините') ->> 'id') is not null,
  '4) warned: the pause is lifted, Азамат writes again');
select pg_temp.owner();
select pg_temp.check(pg_temp.hits(1, 'banned') = 0, '4) …and the count of attempts starts again');
select pg_temp.act_as(pg_temp.u(1));

-- ====================================================================
-- 5) Ambiguous words: delivered; five in a day — a signal
-- ====================================================================
select pg_temp.send('f02_flt', 'Сохрани в закладки ' || n) from generate_series(1, 4) n;
select pg_temp.owner();
select pg_temp.check(pg_temp.hits(1, 'suspicious') = 4 and (pg_temp.signal(1, 'suspicious')).id is null,
  '5) four: delivered, no signal yet');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((pg_temp.send('f02_flt', 'И ещё в закладки') ->> 'id') is not null,
  '5) the fifth is delivered too');
select pg_temp.owner();
select pg_temp.check((pg_temp.signal(1, 'suspicious')).categories = '{drugs}', '5) …and the team gets a signal');

-- ====================================================================
-- 6) The same text to many: the fifth chat refused
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.send('f0' || n || '_flt', 'Привет! Лучшие туры по Кыргызстану со скидкой 50%, пиши') from generate_series(2, 5) n;
select pg_temp.check(pg_temp.send('f06_flt', 'Привет! Лучшие туры по Кыргызстану со скидкой 50%, пиши') = '{"blocked": "mass"}'::jsonb,
  '6) the same text to the fifth person: refused');
select pg_temp.check((pg_temp.send('f06_flt', 'Привет!') ->> 'id') is not null,
  '6) a short «Привет!» is not a mailing');
select pg_temp.owner();
select pg_temp.check((pg_temp.signal(1, 'mass')).id is not null, '6) …a signal for the team');

-- ====================================================================
-- 7) A new account starts three chats a day at most
-- ====================================================================
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.send('f0' || n || '_flt', 'Привет, это Эрмек') from generate_series(2, 4) n;
select pg_temp.check(pg_temp.fails('select public.send_friend_message(''f05_flt'', ''Привет'')', 'chat_new_account_limit'),
  '7) the fourth new chat of today''s account: refused');
select pg_temp.check((pg_temp.send('f02_flt', 'Как дела?') ->> 'id') is not null,
  '7) …an existing chat goes on');

-- ====================================================================
-- 8) Blocked by three people in a week — a signal
-- ====================================================================
select pg_temp.owner();
insert into public.user_blocks (blocker_id, blocked_id) values (pg_temp.u(2), pg_temp.u(8)), (pg_temp.u(3), pg_temp.u(8));
select pg_temp.check((pg_temp.signal(8, 'blocked_often')).id is null, '8) two blocks: nothing');
insert into public.user_blocks (blocker_id, blocked_id) values (pg_temp.u(4), pg_temp.u(8));
select pg_temp.check((pg_temp.signal(8, 'blocked_often')).id is not null, '8) the third: a signal');

-- ====================================================================
-- 9) The team keeps the list
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails('select public.staff_chat_filter_terms()', '42501')
    and pg_temp.fails('select public.staff_save_chat_filter_term(null, ''слово'', ''block'', ''other'')', '42501'),
  '9) only the team');
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check((select jsonb_array_length(public.staff_chat_filter_terms()) >= 50), '9) the starting list is there');
select pg_temp.check(
  pg_temp.fails('select public.staff_save_chat_filter_term(null, ''ко*каин'', ''block'', ''drugs'')', 'chat_filter_invalid_term')
    and pg_temp.fails('select public.staff_save_chat_filter_term(null, ''КОКАИН*'', ''block'', ''drugs'')', 'chat_filter_duplicate')
    and pg_temp.fails('select public.staff_save_chat_filter_term(null, ''пистолет'', ''ban'', ''weapons'')', 'chat_filter_invalid_term'),
  '9) the rules: a star only at the end, no duplicates, a mode and a category');
select public.staff_save_chat_filter_term(null, '  Обрез* ', 'block', 'weapons', true, 'оружие');
select pg_temp.owner();
select pg_temp.check(
  (select term = 'обрез*' and prefix and stem = 'обрез' from public.chat_filter_terms where note = 'оружие')
    and pg_temp.f('Продам обрезы') = 'block:weapons',
  '9) a new word works at once, in any case and form');
select pg_temp.act_as(pg_temp.u(7));
select public.staff_save_chat_filter_term((select (x ->> 'id')::uuid from jsonb_array_elements(public.staff_chat_filter_terms()) x
  where x ->> 'term' = 'обрез*'), 'обрез*', 'block', 'weapons', false);
select pg_temp.owner();
select pg_temp.check(pg_temp.f('Продам обрезы') = '', '9) switched off: not checked');
select pg_temp.act_as(pg_temp.u(7));
select public.staff_delete_chat_filter_term((select (x ->> 'id')::uuid from jsonb_array_elements(public.staff_chat_filter_terms()) x
  where x ->> 'term' = 'обрез*'));
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.staff_chat_filter_terms()) x where x ->> 'term' = 'обрез*'),
  '9) deleted');

-- ====================================================================
-- 10) Keeping, deleting, rights
-- ====================================================================
select pg_temp.owner();
insert into public.chat_filter_hits (user_id, kind, created_at) values (pg_temp.u(3), 'mass', now() - interval '31 days');
select public._chat_signal(pg_temp.u(3), 'mass', null);
select pg_temp.check(not exists (select 1 from public.chat_filter_hits where created_at < now() - interval '30 days'),
  '10) marks older than 30 days are deleted');
delete from auth.users where id = pg_temp.u(8);
select pg_temp.check(not exists (select 1 from public.chat_signals where user_id = pg_temp.u(8))
    and not exists (select 1 from public.chat_filter_hits where user_id = pg_temp.u(8)),
  '10) a deleted account takes its marks and signals with it');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.fails('select count(*) from public.chat_filter_terms', '42501')
    and pg_temp.fails('select count(*) from public.chat_signals', '42501')
    and pg_temp.fails('select count(*) from public.chat_filter_hits', '42501')
    and pg_temp.fails('select public._chat_filter(''кокаин'')', '42501'),
  '10) the tables and the filter are closed: no one can probe the list');
select pg_temp.owner();
select pg_temp.check(
  has_function_privilege('authenticated', 'public.staff_chat_signals(text)', 'execute')
    and not has_function_privilege('anon', 'public.staff_chat_signals(text)', 'execute')
    and not has_function_privilege('authenticated', 'public._chat_screen(uuid, text, text)', 'execute')
    and not has_function_privilege('authenticated', 'public._chat_decide(uuid, text, text, uuid, text, text)', 'execute'),
  '10) the functions');

rollback;
