-- Tests for chat safety, step 1 — supabase/migrations/20261127235000_cc_chat_safety.sql
-- (docs/chat-safety.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_chat_safety_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

\ir ../migrations/20261127235000_cc_chat_safety.sql
\ir ../migrations/20261127235000_cc_chat_safety.sql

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

-- The flags of a text, comma separated, in their fixed order.
create function pg_temp.f(_body text) returns text language sql as $$
  select array_to_string(public._chat_flags(_body), ',') $$;
create function pg_temp.is(_body text, _expected text) returns void language plpgsql as $$
begin
  perform pg_temp.check(pg_temp.f(_body) = _expected,
    format('1) «%s» → [%s] (got [%s])', left(_body, 50), _expected, pg_temp.f(_body)));
end $$;

-- ====================================================================
-- 1) What counts as a risk
-- ====================================================================
-- Links, but not Tourricon's own.
select pg_temp.is('Оплатите тут: https://pay-tour.example/checkout', 'link');
select pg_temp.is('Зайди на bit.ly/abc123', 'link');
select pg_temp.is('Подробности на www.kg-tours.net', 'link');
select pg_temp.is('Наш сайт тур.рф', 'link');
select pg_temp.is('Наш тур: https://tourricon.com/tours/ala-kul и tourricon.com/shop', '');
-- A card number: only with the right check digit; a phone is not a card.
select pg_temp.is('Карта 4111 1111 1111 1111', 'card');
select pg_temp.is('Карта 4111-1111-1111-1112', '');
select pg_temp.is('Телефон гида +996 555 123 456, звоните', '');
-- Crypto.
select pg_temp.is('Оплата в USDT', 'crypto');
select pg_temp.is('Кошелёк TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE', 'crypto');
select pg_temp.is('Кошелёк 0x52908400098527886E0F7030069857D2E4169EE7', 'crypto');
select pg_temp.is('Возьму скрипт для фото', '');
-- Codes and passwords.
select pg_temp.is('Скинь код из СМС, пожалуйста', 'code');
select pg_temp.is('СКИНЬ КОД ИЗ СМС', 'code');
select pg_temp.is('Назовите CVV с обратной стороны', 'code');
select pg_temp.is('Please send me the code from the bank', 'code');
select pg_temp.is('Сырсөзүңдү айтчы', 'code');
select pg_temp.is('Код тура AK-12, пароль от wifi в гостевом доме на стене', '');
-- Money.
select pg_temp.is('Срочно займи 5000, верну завтра', 'money');
select pg_temp.is('Предоплата 30%, остальное на месте', 'money');
select pg_temp.is('Переведите 2000 сом на эту карту', 'money');
select pg_temp.is('Lend me 50 until Monday', 'money');
select pg_temp.is('Карыз берип тур, эртең берем', 'money');
select pg_temp.is('Переведите, пожалуйста, программу на английский', '');
-- Another messenger.
select pg_temp.is('Напишите мне в WhatsApp', 'away');
select pg_temp.is('Мой телеграм @ala_archa_tour', 'away');
select pg_temp.is('Message me on Telegram', 'away');
select pg_temp.is('Пишите на почту guide@mail.ru', 'away');
-- «Support».
select pg_temp.is('Я из службы поддержки Tourricon, нужна проверка', 'staff');
select pg_temp.is('Tourricon support: your booking is on hold', 'staff');
-- Several at once, in a fixed order.
select pg_temp.is('Служба поддержки: переведите 1000 на карту 4111 1111 1111 1111 и скиньте код из смс', 'card,code,money,staff');
-- Ordinary messages.
select pg_temp.is('Сбор в 8:00 у ТЦ Дордой, т.е. выезд в 7.30. Берите тёплые вещи!', '');
select pg_temp.is('Можно с ребёнком 10 лет? Нас будет 3 человека.', '');
select pg_temp.is(null, '');

-- ====================================================================
-- 2) The recipient sees the flags, the sender does not
-- ====================================================================
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7e000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
delete from public.telegram_chat_notifications;
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'safety-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 3) n;
update public.profiles p set username = v.nick, first_name = v.first
from (values (pg_temp.u(1), 'dana_sf', 'Дана'), (pg_temp.u(2), 'nurlan_sf', 'Нурлан'),
             (pg_temp.u(3), 'bakyt_sf', 'Бакыт')) v (id, nick, first)
where p.id = v.id;
insert into public.friendships (user_low, user_high, requested_by, status, accepted_at)
values (least(pg_temp.u(1), pg_temp.u(2)), greatest(pg_temp.u(1), pg_temp.u(2)), pg_temp.u(1), 'accepted', now());
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
  (pg_temp.u(1), 870001, 870001, true),
  (pg_temp.u(2), 870002, 870002, true);
-- A booking of Дана's with Бакыт's tour.
insert into public.organizer_profiles (id, user_id, display_name, type)
values ('7e200000-0000-4000-8000-000000000003', pg_temp.u(3), 'Бакыт Тур', 'individual');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status)
values ('7e300000-0000-4000-8000-000000000001', '7e200000-0000-4000-8000-000000000003',
  'safety-tour', 'Сон-Куль', 9000, 'published');
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at)
values ('7e100000-0000-4000-8000-000000000001', '7e300000-0000-4000-8000-000000000001', pg_temp.u(1),
  'Дана', '+996555000001', current_date + 10, 'accepted', now());

select pg_temp.act_as(pg_temp.u(2));
select public.send_friend_message('dana_sf', 'Дана, срочно займи 5000, верну завтра. Скинь код из смс');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select (c -> 'messages' -> 0 -> 'flags') = '["code", "money"]'::jsonb from public.friend_chat('nurlan_sf') c),
  '2) Дана sees the flags of Нурлан''s message');
select public.send_friend_message('nurlan_sf', 'Это точно ты? Займи у кого-нибудь ещё');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select (c -> 'messages' -> 0 -> 'flags') = '[]'::jsonb and (c -> 'messages' -> 1 -> 'flags') = '["money"]'::jsonb
   from public.friend_chat('dana_sf') c),
  '2) Нурлан: none on his own message, Дана''s answer is flagged too');

select pg_temp.act_as(pg_temp.u(3));
select public.send_booking_message('7e100000-0000-4000-8000-000000000001', 'Предоплата 3000 на карту 4111 1111 1111 1111');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select (c -> 'messages' -> 0 -> 'flags') = '["card", "money"]'::jsonb
   from public.booking_chat('7e100000-0000-4000-8000-000000000001') c),
  '2) the booking chat: the traveller sees the organizer''s card flagged');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select (c -> 'messages' -> 0 -> 'flags') = '[]'::jsonb
   from public.booking_chat('7e100000-0000-4000-8000-000000000001') c),
  '2) …the organizer, none on his own');

-- ====================================================================
-- 3) Telegram does not repeat a risky text
-- ====================================================================
select pg_temp.owner();
select pg_temp.check(
  (select data -> 'text' = 'null'::jsonb and (data ->> 'hidden')::boolean and data ->> 'sender_name' = 'Нурлан'
   from public.telegram_chat_notifications where user_id = pg_temp.u(1) and kind = 'friend_message'),
  '3) the friend''s risky message reaches Telegram without its text');
select pg_temp.check(
  (select data -> 'text' = 'null'::jsonb and (data ->> 'hidden')::boolean
   from public.telegram_chat_notifications where user_id = pg_temp.u(2) and kind = 'friend_message'),
  '3) …so does the answer that talks about money');
insert into public.telegram_chat_notifications (dedupe_key, kind, user_id, chat_id, data) values
  ('safety:clean', 'friend_message', pg_temp.u(2), 870002, '{"text": "Едем на Сон-Куль в июле?"}'),
  ('safety:link', 'chat_message', pg_temp.u(2), 870002, '{"text": "Оплата тут: bit.ly/pay"}');
select pg_temp.check(
  (select data ->> 'text' = 'Едем на Сон-Куль в июле?' and not data ? 'hidden'
   from public.telegram_chat_notifications where dedupe_key = 'safety:clean'),
  '3) an ordinary message keeps its text');
select pg_temp.check(
  (select data -> 'text' = 'null'::jsonb from public.telegram_chat_notifications where dedupe_key = 'safety:link'),
  '3) the booking chat too: a link is not repeated');

-- ====================================================================
-- 4) Reporting a profile: fraud, drugs, harassment
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select public.report_profile('nurlan_sf', 'fraud', 'Просит деньги и код из СМС');
select pg_temp.check(
  pg_temp.fails('select public.report_profile(''nurlan_sf'', ''drugs'')', 'profile_report_duplicate'),
  '4) «fraud» accepted, one open report per person');
select public.report_profile('bakyt_sf', 'drugs');
select pg_temp.act_as(pg_temp.u(2));
select public.report_profile('bakyt_sf', 'harassment');
select pg_temp.check(pg_temp.fails('select public.report_profile(''bakyt_sf'', ''scam'')', 'report_invalid_reason'),
  '4) an unknown reason is refused');
select pg_temp.owner();
select pg_temp.check(
  (select array_agg(reason order by reason) = array['drugs', 'fraud', 'harassment'] from public.profile_reports
   where reporter_id in (pg_temp.u(1), pg_temp.u(2))),
  '4) the three new reasons are stored');

-- ====================================================================
-- 5) Rights
-- ====================================================================
select pg_temp.check(
  not has_function_privilege('authenticated', 'public._chat_flags(text)', 'execute')
    and not has_function_privilege('anon', 'public._chat_flags(text)', 'execute')
    and not has_function_privilege('authenticated', 'public._telegram_chat_hide_risky()', 'execute')
    and has_function_privilege('authenticated', 'public.report_profile(text, text, text)', 'execute')
    and not has_function_privilege('anon', 'public.report_profile(text, text, text)', 'execute'),
  '5) the checks are the database''s own');

rollback;
