-- Tests for the clean-up of supabase/migrations/20261224120000_cc_health_fixes.sql:
-- messages about people who had left before it (docs/account-deletion.md; health audit HA-0077).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_health_fixes_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …». What the
-- migration changed for good is tested in cc_account_deletion_test.sql,
-- cc_blocked_messages_test.sql, cc_contests_test.sql and cc_hotels_answers_test.sql.
begin;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if _ok is distinct from true then
    raise exception 'FAIL: %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('f1000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;

-- …1 an organizer, …2 a shop, …3 a traveller who is still here. Requests: 31, 41 of
-- a person who has left, 32, 42 of the traveller, 33 of a guest without an account.
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'left-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now() from generate_series(1, 3) n;
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message, notify_bookings)
select pg_temp.u(n), 660000 + n, 660000 + n, true, true from generate_series(1, 2) n;
insert into public.push_devices (user_id, token, lang) values (pg_temp.u(1), repeat('7', 64), 'ru');
insert into public.organizer_profiles (id, user_id, display_name, type) values (pg_temp.u(20), pg_temp.u(1), 'Тоо Жол', 'company');
insert into public.tours (id, organizer_id, slug, title, price_kgs, duration_hours, format, status, published_at)
values (pg_temp.u(21), pg_temp.u(20), 'left-test', 'Поход к водопаду', 3000, 8, 'group', 'published', now());
insert into public.shop_sellers (id, slug, name, kind, city, user_id, is_active, sort_order)
values (pg_temp.u(30), 'left-test', 'Прокат «Перевал»', 'both', 'Бишкек', pg_temp.u(2), true, 1);
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, contact_email, comment, desired_date, status)
select pg_temp.u(n), pg_temp.u(21), case when n = 32 then pg_temp.u(3) end, 'Имя ' || n, '+996 700 000 0' || n, 'left@example.com',
  'Слово ' || n, current_date + 5, 'new' from generate_series(31, 33) n;
insert into public.shop_requests (id, seller_id, user_id, item_title, mode, price, quantity, total, name, phone, comment, status)
select pg_temp.u(n), pg_temp.u(30), case when n = 42 then pg_temp.u(3) end, 'Палатка', 'buy', 5000, 1, 5000, 'Имя ' || n,
  '+996 700 000 0' || n, 'Слово ' || n, 'new' from generate_series(41, 42) n;
select public.shop_request_notify(pg_temp.u(n), 'shop_request_new') from generate_series(41, 42) n;
update public.bookings set status = 'cancelled', contact_name = 'Аккаунт удалён', contact_phone = '', contact_email = null, comment = null
where id = pg_temp.u(31);
-- delete_own_account() has always taken the letters about their requests with it.
delete from public.booking_emails where booking_id = pg_temp.u(31);
update public.shop_requests set status = 'cancelled', name = 'Аккаунт удалён', phone = '', comment = null where id = pg_temp.u(41);
insert into public.telegram_shop_notifications (dedupe_key, kind, user_id, chat_id, lang, data) values
  ('left:app', 'shop_application_new', pg_temp.u(2), 660002, 'ru', jsonb_build_object('application_id', pg_temp.u(90), 'account', '@left'));
insert into public.social_notifications (id, recipient_id, kind, actor_id) values (pg_temp.u(71), pg_temp.u(1), 'friend_request', pg_temp.u(3));
insert into public.telegram_social_notifications (dedupe_key, kind, user_id, chat_id, lang, data) values
  ('social:' || pg_temp.u(70), 'friend_request', pg_temp.u(1), 660001, 'ru', '{"actor_name": "Имя 70"}'),
  ('social:' || pg_temp.u(71), 'friend_request', pg_temp.u(1), 660001, 'ru', '{"actor_name": "Имя 71"}'),
  ('xp:' || pg_temp.u(72), 'xp', pg_temp.u(1), 660001, 'ru', '{"event": "Имя 72"}');
insert into public.esim_packages (id, code, name, destination_code, data_allowance_type, cost_usd, currency, is_available)
values (pg_temp.u(50), 'LEFT-1GB', '1 GB', 'KG', 'fixed', 1, 'USD', true);
insert into public.esim_orders (id, client_request_id, user_id, package_id, package, price_usd, cost_usd, status) values
  (pg_temp.u(51), 'left-1', null, pg_temp.u(50), '{}', 2, 1, 'issued'), (pg_temp.u(52), 'left-2', pg_temp.u(3), pg_temp.u(50), '{}', 2, 1, 'issued');
insert into public.esim_emails (dedupe_key, kind, to_email, lang, order_id, data) values
  ('left:51', 'order_ready', 'gone@example.com', 'ru', pg_temp.u(51), '{}'), ('left:52', 'order_ready', 'left-3@test.kg', 'ru', pg_temp.u(52), '{}'),
  ('left:53', 'admin_new_order', 'team@example.com', 'ru', pg_temp.u(51), '{"number": 51, "email": "gone-too@example.com"}'),
  ('left:54', 'admin_new_order', 'team@example.com', 'ru', pg_temp.u(52), '{"number": 52, "email": "here@example.com"}');
-- The traveller's requests for a group: who has left it since is not known, so a
-- message already sent or given up loses the names, one still waiting keeps them.
insert into public.telegram_notifications (dedupe_key, kind, user_id, chat_id, lang, booking_id, status, data) values
  ('left:g1', 'booking_new', pg_temp.u(1), 660001, 'ru', pg_temp.u(32), 'sent', '{"tourist_name": "Имя 32", "group": {"names": ["Имя 80"]}}'),
  ('left:g2', 'booking_new', pg_temp.u(1), 660001, 'ru', pg_temp.u(32), 'pending', '{"tourist_name": "Имя 32", "group": {"names": ["Имя 81"]}}');
insert into public.booking_emails (dedupe_key, kind, to_email, lang, booking_id, status, data) values
  ('left:g3', 'booking_new', 'left-1@test.kg', 'ru', pg_temp.u(32), 'failed', '{"tourist_name": "Имя 32", "group": {"names": ["Имя 82"]}}'),
  ('left:g4', 'booking_new', 'left-1@test.kg', 'ru', pg_temp.u(32), 'pending', '{"tourist_name": "Имя 32", "group": {"names": ["Имя 83"]}}');

create function pg_temp.says(_words text) returns boolean language sql stable as $$
  select exists (select 1 from public.telegram_notifications n where position(_words in n.data::text) > 0)
    or exists (select 1 from public.telegram_shop_notifications n where position(_words in n.data::text) > 0)
    or exists (select 1 from public.telegram_social_notifications n where position(_words in n.data::text) > 0)
    or exists (select 1 from public.push_notifications n where position(_words in n.data::text) > 0)
    or exists (select 1 from public.booking_emails n where position(_words in n.data::text) > 0)
    or exists (select 1 from public.esim_emails n where position(_words in n.to_email || n.data) > 0) $$;
select pg_temp.check(bool_and(pg_temp.says(w)), 'before: messages about those who left are there')
from unnest(array['Имя 31', '+996 700 000 031', 'Слово 31', 'Имя 41', '+996 700 000 041', 'Слово 41', '@left', 'Имя 70', 'gone@example.com', 'gone-too@example.com', 'Имя 80', 'Имя 82']) w;

\ir ../migrations/20261224120000_cc_health_fixes.sql
\ir ../migrations/20261224120000_cc_health_fixes.sql

select pg_temp.check(not pg_temp.says(w), 'after: nothing says «' || w || '»')
from unnest(array['Имя 31', '+996 700 000 031', 'Слово 31', 'Имя 41', '+996 700 000 041', 'Слово 41', '@left', 'Имя 70', 'gone@example.com', 'gone-too@example.com', 'Имя 80', 'Имя 82']) w;
select pg_temp.check(pg_temp.says(w), 'after: still says «' || w || '»: they have not left')
from unnest(array['Имя 32', '+996 700 000 032', 'Имя 33', 'Слово 33', 'Имя 42', 'Слово 42', 'Имя 71', 'Имя 72', 'left-3@test.kg', 'team@example.com', 'here@example.com', 'Имя 81', 'Имя 83']) w;
select pg_temp.check(
  (select n.data ->> 'tourist_name' = 'Аккаунт удалён' and n.data ->> 'tour_title' = 'Поход к водопаду'
   from public.telegram_notifications n where n.booking_id = pg_temp.u(31) and n.kind = 'booking_new'),
  'the message about the request itself stays');

rollback;
