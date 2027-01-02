-- Tests for deleting an account next to the shop and the departures —
-- supabase/migrations/20261126180000_cc_account_deletion.sql, as later
-- migrations left it (docs/account-deletion.md; health audit HA-0002, HA-0004).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_account_deletion_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

create function pg_temp.act_as(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', 'authenticated')::text end, true);
end $$;

create function pg_temp.act_as_system() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if _ok is distinct from true then
    raise exception 'FAIL: %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.check_error(_sql text, _code text, _name text) returns void
language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    if position(_code in sqlerrm) <> 1 then
      raise exception 'FAIL: % — unexpected error: %', _name, sqlerrm;
    end if;
    raise notice 'PASS % (%)', _name, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % — no error, expected «%»', _name, _code;
end $$;

create function pg_temp.day(_n integer) returns date language sql as $$
  select (now() at time zone 'Asia/Bishkek')::date + _n
$$;

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;

-- People: an organizer, the account of a shop, three travellers.
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('00000000-0000-4000-8000-00000000fa01', 'org-del@test.kg', '{"name": "Организатор"}', now()),
  ('00000000-0000-4000-8000-00000000fa02', 'shop-del@test.kg', '{"name": "Магазин"}', now()),
  ('00000000-0000-4000-8000-00000000fb01', 'trav1-del@test.kg', '{"name": "Айжан"}', now()),
  ('00000000-0000-4000-8000-00000000fb02', 'trav2-del@test.kg', '{"name": "Бакыт"}', now()),
  ('00000000-0000-4000-8000-00000000fb03', 'trav3-del@test.kg', '{"name": "Нуриза"}', now());
insert into public.organizer_profiles (id, user_id, display_name, type, phone)
values ('00000000-0000-4000-8000-00000000fc01', '00000000-0000-4000-8000-00000000fa01',
  'Удаление Трек', 'company', '+996 555 000 444');
insert into public.tours (id, organizer_id, slug, title, price_kgs, duration_hours, format, status,
  published_at, max_participants)
values ('00000000-0000-4000-8000-00000000fd01', '00000000-0000-4000-8000-00000000fc01',
  'deletion-test', 'Поход к Кёль-Суу', 5000, 48, 'group', 'published', now(), 10);
insert into public.shop_sellers (id, slug, name, kind, city, user_id, is_active, sort_order, phone)
values ('00000000-0000-4000-8000-00000000fe01', 'deletion-shop', 'Прокат «Перевал»', 'both', 'Бишкек',
  '00000000-0000-4000-8000-00000000fa02', true, 1, '+996700111222');
insert into public.shop_items (id, seller_id, category_id, slug, title_ru, rent_price_day, rent_deposit,
  sale_price, is_active, status)
values ('00000000-0000-4000-8000-00000000ff01', '00000000-0000-4000-8000-00000000fe01',
  (select id from public.shop_categories order by sort_order limit 1), 'bag', 'Спальник', 300, 5000, 9000,
  true, 'published');

-- A departure of two seats.
select pg_temp.act_as('00000000-0000-4000-8000-00000000fa01');
select public.organizer_add_departures('00000000-0000-4000-8000-00000000fd01', array[pg_temp.day(10)], 2);
select pg_temp.act_as_system();
insert into ids select 'd', d.id from public.tour_departures d
where d.tour_id = '00000000-0000-4000-8000-00000000fd01';

-- ---------- 1) a traveller: open requests block, closed ones stay without the person ----------

-- Traveller 1: a request on the departure (both seats), still new.
select pg_temp.act_as('00000000-0000-4000-8000-00000000fb01');
insert into ids select 'b1', public.book_departure((select id from ids where name = 'd'),
  'Айжан Токтогулова', '+996 555 111 222', 'aijan@test.kg', 2, 'Едем вдвоём с мужем');
select pg_temp.check_error($$select public.delete_own_account()$$,
  'tourist_open_bookings', '1) a new request for a tour blocks the deletion');

-- The organizer accepts: still open.
select pg_temp.act_as('00000000-0000-4000-8000-00000000fa01');
select public.change_booking_status((select id from ids where name = 'b1'), 'accepted');
select pg_temp.act_as('00000000-0000-4000-8000-00000000fb01');
select pg_temp.check_error($$select public.delete_own_account()$$,
  'tourist_open_bookings', '1) an accepted request blocks it too');
select pg_temp.act_as_system();
select pg_temp.check(public._departure_taken((select id from ids where name = 'd')) = 2,
  '1) …and the seats stay with a traveller who is still here');

-- The trip took place; the traveller leaves a review, then the account.
select pg_temp.act_as_system();
update public.bookings set status = 'completed' where id = (select id from ids where name = 'b1');
insert into public.reviews (id, booking_id, tour_id, organizer_id, tourist_id, rating, text, status)
values ('00000000-0000-4000-8000-00000000f901', (select id from ids where name = 'b1'),
  '00000000-0000-4000-8000-00000000fd01', '00000000-0000-4000-8000-00000000fc01',
  '00000000-0000-4000-8000-00000000fb01', 5,
  'Отличный поход, гид внимательный, всё по плану.', 'published');
select pg_temp.check(
  exists (select 1 from public.booking_emails e where e.booking_id = (select id from ids where name = 'b1')),
  '1) emails about the request are in the queue (with the traveller''s address and name)');

-- They wrote to each other in the request's chat (docs/booking-chat.md).
select pg_temp.act_as('00000000-0000-4000-8000-00000000fb01');
select public.send_booking_message((select id from ids where name = 'b1'), 'Спасибо за поход!');
select pg_temp.act_as('00000000-0000-4000-8000-00000000fa01');
select public.send_booking_message((select id from ids where name = 'b1'), 'Рады были видеть, Айжан!');

select pg_temp.act_as('00000000-0000-4000-8000-00000000fb01');
select public.delete_own_account();
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from public.booking_messages m where m.booking_id = (select id from ids where name = 'b1'))
    and not exists (select 1 from public.booking_chat_reads r where r.booking_id = (select id from ids where name = 'b1')),
  '1) the request''s chat is gone, the organizer''s messages too');
select pg_temp.check(
  not exists (select 1 from auth.users where id = '00000000-0000-4000-8000-00000000fb01')
    and not exists (select 1 from public.profiles where id = '00000000-0000-4000-8000-00000000fb01'),
  '1) with everything closed the account is deleted');
select pg_temp.check(
  (select b.tourist_id is null and b.contact_name = 'Аккаунт удалён' and b.contact_phone = ''
     and b.contact_email is null and b.comment is null
     and b.status = 'completed' and b.participants_count = 2 and b.desired_date = pg_temp.day(10)
   from public.bookings b where b.id = (select id from ids where name = 'b1')),
  '1) the closed request stays without name, phone, email and comment; the trip''s facts stay');
select pg_temp.check(
  not exists (select 1 from public.booking_emails e
    where e.booking_id = (select id from ids where name = 'b1')),
  '1) the emails queued for it are gone');
select pg_temp.check(
  (select r.tourist_id is null and r.rating = 5 from public.reviews r
   where r.id = '00000000-0000-4000-8000-00000000f901'),
  '1) the review of the tour stays without its author');

-- ---------- 2) requests to shops ----------

-- Traveller 2: a new request to the shop.
select pg_temp.act_as('00000000-0000-4000-8000-00000000fb02');
insert into ids select 'r1', public.submit_shop_request('00000000-0000-4000-8000-00000000ff01', 'rent',
  current_date + 3, current_date + 5, 1, null, 'Бакыт Асанов', '+996 555 333 444', 'Заберу вечером', null, 'ru');
select pg_temp.check_error($$select public.delete_own_account()$$,
  'shop_open_requests', '2) a new request to a shop blocks the traveller''s deletion');

-- The shop's account cannot leave either while the request is open.
select pg_temp.act_as('00000000-0000-4000-8000-00000000fa02');
select pg_temp.check_error($$select public.delete_own_account()$$,
  'seller_open_requests', '2) …and the shop''s own: a new request in its shop');
select public.seller_set_shop_request_status((select id from ids where name = 'r1'), 'accepted', null);
select pg_temp.check_error($$select public.delete_own_account()$$,
  'seller_open_requests', '2) an accepted one too');
select pg_temp.act_as('00000000-0000-4000-8000-00000000fb02');
select pg_temp.check_error($$select public.delete_own_account()$$,
  'shop_open_requests', '2) the traveller waits for an accepted request as well');

-- Handed out; the traveller reviews the shop and leaves.
select pg_temp.act_as('00000000-0000-4000-8000-00000000fa02');
select public.seller_set_shop_request_status((select id from ids where name = 'r1'), 'done', null);
select pg_temp.act_as('00000000-0000-4000-8000-00000000fb02');
select public.submit_shop_review((select id from ids where name = 'r1'), 5,
  'Отличный спальник, очень тёплый, спасибо!', 'ru');
-- Friends with traveller 3, they write to each other (docs/friend-chat.md).
select pg_temp.act_as_system();
update public.profiles set username = 'bakyt_del' where id = '00000000-0000-4000-8000-00000000fb02';
update public.profiles set username = 'nuriza_del' where id = '00000000-0000-4000-8000-00000000fb03';
insert into public.friendships (user_low, user_high, requested_by, status, accepted_at)
values ('00000000-0000-4000-8000-00000000fb02', '00000000-0000-4000-8000-00000000fb03',
  '00000000-0000-4000-8000-00000000fb02', 'accepted', now());
select pg_temp.act_as('00000000-0000-4000-8000-00000000fb03');
select public.send_friend_message('bakyt_del', 'Как тебе спальник?');
select pg_temp.act_as('00000000-0000-4000-8000-00000000fb02');
select public.send_friend_message('nuriza_del', 'Тёплый, советую!');
-- He wrote to the Tourricon team (docs/team-chat.md).
select public.send_team_message('Помогите с заявкой на спальник');
-- Нуриза reported the chat, the moderator stopped Бакыт writing (docs/chat-safety.md).
select pg_temp.act_as_system();
insert into public.chat_reports (kind, reporter_id, target_id, reporter_name, target_name, reason, messages)
values ('friend', '00000000-0000-4000-8000-00000000fb03', '00000000-0000-4000-8000-00000000fb02',
  'Нуриза (@nuriza_del)', 'Бакыт (@bakyt_del)', 'spam',
  '[{"from": "target", "body": "Тёплый, советую!", "created_at": "2026-11-27T10:00:00Z", "flags": []}]');
insert into public.chat_restrictions (user_id, muted_until) values ('00000000-0000-4000-8000-00000000fb02', now() + interval '7 days');
-- The filter noticed him (docs/chat-safety.md, шаг 3).
insert into public.chat_filter_hits (user_id, kind, category) values ('00000000-0000-4000-8000-00000000fb02', 'banned', 'drugs');
insert into public.chat_signals (user_id, kind, categories) values ('00000000-0000-4000-8000-00000000fb02', 'banned', '{drugs}');
-- An error the site logged for him (docs/errors.md).
insert into public.app_errors (source, fingerprint, message, user_id)
values ('client', 'fb02-error', 'TypeError: x', '00000000-0000-4000-8000-00000000fb02');
select pg_temp.act_as('00000000-0000-4000-8000-00000000fb02');
select public.delete_own_account();
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from public.friend_messages m
    where m.user_low = '00000000-0000-4000-8000-00000000fb02' or m.user_high = '00000000-0000-4000-8000-00000000fb02')
    and not exists (select 1 from public.friend_chats c
      where c.user_low = '00000000-0000-4000-8000-00000000fb02' or c.user_high = '00000000-0000-4000-8000-00000000fb02'),
  '2) the messages with a friend are gone, the friend''s too');
select pg_temp.check(
  not exists (select 1 from public.team_chats where user_id = '00000000-0000-4000-8000-00000000fb02')
    and not exists (select 1 from public.team_messages where user_id = '00000000-0000-4000-8000-00000000fb02'),
  '2) the chat with the team is gone');
select pg_temp.check(
  (select r.target_id is null and r.target_name = 'Бакыт (@bakyt_del)' and jsonb_array_length(r.messages) = 1
   from public.chat_reports r where r.reporter_id = '00000000-0000-4000-8000-00000000fb03')
    and not exists (select 1 from public.chat_restrictions where user_id = '00000000-0000-4000-8000-00000000fb02'),
  '2) a report about the chat stays 3 years without the account, the ban on writing goes');
select pg_temp.check(
  not exists (select 1 from public.chat_filter_hits where user_id = '00000000-0000-4000-8000-00000000fb02')
    and not exists (select 1 from public.chat_signals where user_id = '00000000-0000-4000-8000-00000000fb02'),
  '2) the filter''s marks and signals about him go with the account');
select pg_temp.check(
  not exists (select 1 from public.app_errors where fingerprint = 'fb02-error'),
  '2) the errors the site logged for him go with the account');
select pg_temp.check(
  (select r.user_id is null and r.name = 'Аккаунт удалён' and r.phone = '' and r.comment is null
     and r.status = 'done' and r.item_title = 'Спальник' and r.total > 0
   from public.shop_requests r where r.id = (select id from ids where name = 'r1')),
  '2) the closed request stays in the shop''s history without the person');
select pg_temp.check(
  (select count(*) = 1 and bool_and(v.user_id is null and v.rating = 5) from public.shop_reviews v
   where v.request_id = (select id from ids where name = 'r1')),
  '2) the review of the shop stays without its author');
select pg_temp.check(
  (select s.rating_count = 1 and s.rating_avg = 5 from public.shop_sellers s
   where s.id = '00000000-0000-4000-8000-00000000fe01'),
  '2) the shop keeps its rating');

-- The shop still reads its history.
select pg_temp.act_as('00000000-0000-4000-8000-00000000fa02');
select pg_temp.check(
  (select jsonb_array_length(public.seller_shop_requests(null)) = 1),
  '2) the shop''s list still has the request');

-- ---------- 3) the account of a shop ----------

select pg_temp.act_as('00000000-0000-4000-8000-00000000fa02');
select public.delete_own_account();
select pg_temp.act_as_system();
select pg_temp.check(
  (select s.user_id is null and not s.is_active from public.shop_sellers s
   where s.id = '00000000-0000-4000-8000-00000000fe01'),
  '3) with no open requests the shop''s account goes, and the shop is off the storefront');
select pg_temp.check(
  (select count(*) = 1 from public.shop_requests r
   where r.seller_id = '00000000-0000-4000-8000-00000000fe01'),
  '3) the shop''s requests stay for the staff');

-- ---------- 4) the older rules stay ----------

-- Traveller 3 books; the organizer cannot leave with an open request.
select pg_temp.act_as('00000000-0000-4000-8000-00000000fb03');
insert into ids select 'b3', public.create_booking('00000000-0000-4000-8000-00000000fd01',
  'Нуриза', '+996 700 555 666', null, pg_temp.day(20), 1, null);
select pg_temp.act_as('00000000-0000-4000-8000-00000000fa01');
select pg_temp.check_error($$select public.delete_own_account()$$,
  'organizer_open_bookings', '4) an organizer with an open request stays');
select public.change_booking_status((select id from ids where name = 'b3'), 'rejected', 'Группа не набралась');
select public.delete_own_account();
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from public.tours t where t.id = '00000000-0000-4000-8000-00000000fd01')
    and not exists (select 1 from public.bookings b
      where b.id in (select id from ids where name in ('b1', 'b3'))),
  '4) the organizer''s tours and the requests on them go with the account');
select pg_temp.check(
  not has_function_privilege('anon', 'public.delete_own_account()', 'execute')
    and has_function_privilege('authenticated', 'public.delete_own_account()', 'execute'),
  '4) guests cannot call it');

-- ---------- 5) every table that points at an account has a decision ----------

-- docs/account-deletion.md, «Новая таблица со ссылкой на аккаунт»: a table that
-- references profiles or auth.users goes with the account, stays without the
-- person, or blocks the deletion — and that is written in the document and on
-- /delete-account. A new such table fails here until it is added to this list
-- (health audit HA-0038).
do $$
declare
  _known text[] := array[
    'admin_audit_log', 'app_errors', 'booking_chat_reads', 'booking_messages', 'booking_status_history', 'bookings',
    'chat_filter_hits', 'chat_filter_terms', 'chat_reports', 'chat_restrictions', 'chat_signals',
    'contest_comments', 'contest_emails', 'contest_entries', 'contest_news_tokens', 'contest_reports',
    'contest_votes', 'contests', 'departure_waitlist', 'esim_orders', 'friend_chat_reads', 'friend_chats',
    'friend_messages', 'friendships', 'group_trip_members', 'group_trips', 'home_hero_settings',
    'organizer_profiles', 'partner_requests', 'profile_item_visibility', 'profile_privacy',
    'push_notifications', 'push_subscriptions', 'push_devices',
    -- 20261218140000_cc_app_chats.sql (docs/booking-chat.md, «Приложение iOS»): with the account.
    'chat_sends',
    'profile_reports', 'profiles', 'review_reports', 'reviews', 'shop_items', 'shop_requests',
    'shop_review_reports', 'shop_reviews', 'shop_seller_applications', 'shop_sellers', 'site_flags',
    'site_hero_media', 'social_events', 'social_notifications', 'social_rate_log', 'team_chats',
    'team_messages', 'telegram_accounts',
    'telegram_auth_requests', 'telegram_chat_notifications', 'telegram_link_tokens',
    'telegram_notifications', 'telegram_shop_notifications', 'telegram_social_notifications', 'tour_likes',
    'tour_moderation_edits', 'trash', 'user_blocks', 'whatsapp_accounts', 'whatsapp_auth_codes',
    'whatsapp_login_requests', 'wish_intents', 'wish_match_log',
    -- 20261206100000_cc_xp_core.sql (docs/xp.md): with the account.
    'traveller_xp', 'xp_claims', 'xp_events', 'xp_ledger', 'xp_restrictions', 'xp_user_achievements',
    -- 20261207130000_cc_xp_auto.sql (docs/xp.md): with the account; marks stay without the person.
    'xp_auto_achievements', 'xp_booking_completions',
    -- 20261207160000_cc_battle.sql (docs/battle.md): with the account.
    'battle_participants', 'battle_point_rows', 'battle_season_awards', 'battle_season_members',
    'battle_season_points',
    -- 20261218120000_cc_apple_sign_in.sql (docs/apple-sign-in.md): with the account; the
    -- token then waits in apple_token_revocations, without the person, to be revoked at Apple.
    'apple_tokens',
    -- 20261223040000_cc_hotels.sql (docs/hotels-plan.md): applications and reports with the
    -- account; hosts, closed requests and reviews without the person; open requests block it.
    'hotel_applications', 'hotel_hosts', 'hotel_requests', 'hotel_review_reports', 'hotel_reviews', 'hotels',
    -- 20270103100000_cc_game.sql (docs/game.md): with the account.
    'game_runs'];
  _new text;
  _gone text;
begin
  select string_agg(x.t, ', ' order by x.t) into _new from (
    select distinct c.conrelid::regclass::text as t from pg_constraint c
    where c.contype = 'f' and c.connamespace = 'public'::regnamespace
      and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)) x
  where x.t <> all (_known);
  select string_agg(k, ', ' order by k) into _gone from unnest(_known) k
  where not exists (
    select 1 from pg_constraint c
    where c.contype = 'f' and c.connamespace = 'public'::regnamespace
      and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)
      and c.conrelid::regclass::text = k);
  perform pg_temp.check(_new is null,
    '5) every table that references an account is listed' || coalesce(' — decide and add: ' || _new, ''));
  perform pg_temp.check(_gone is null,
    '5) …and the list names no table that no longer does' || coalesce(' — remove: ' || _gone, ''));
end
$$;

-- ---------- 6) nothing about the person stays in a queue of messages ----------

-- /delete-account: «имени, телефона, почты и комментария в них больше нет». Rows
-- to the person go with the account; rows about them wait for, or were sent to,
-- others (health audit HA-0077). A queue is a table with a dedupe_key.
create function pg_temp.queues() returns text[] language sql stable as $$
  select array_agg(c.table_name::text order by c.table_name) from information_schema.columns c
  join information_schema.tables t using (table_schema, table_name)
  where c.table_schema = 'public' and c.column_name = 'dedupe_key' and t.table_type = 'BASE TABLE'
$$;
select pg_temp.check(pg_temp.queues() = array['booking_emails', 'contest_emails', 'esim_emails', 'push_notifications',
  'telegram_chat_notifications', 'telegram_notifications', 'telegram_shop_notifications', 'telegram_social_notifications'],
  '6) every queue of messages is known — a new one: write about Жылдызкан into it below and clear it in _profiles_forget_queues');

-- «table kind» of every row that says something of the person.
create function pg_temp.traces(variadic _words text[]) returns text[] language plpgsql as $$
declare
  _queue text;
  _found text[] := '{}';
  _more text[];
begin
  foreach _queue in array pg_temp.queues() loop
    execute format('select array_agg(distinct %L || '' '' || q.kind) from public.%I q where exists (
      select 1 from unnest($1) w where position(w in to_jsonb(q)::text) > 0)', _queue, _queue) into _more using _words;
    _found := _found || coalesce(_more, '{}');
  end loop;
  return array(select x from unnest(_found) x order by x);
end $$;
create function pg_temp.q(_n integer) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000d1' || lpad(_n::text, 3, '0'))::uuid $$;

-- …1 the person, …2 an organizer, …3 a shop, …4 a host, …5 the team, …6 a friend
-- who booked for both. Everybody but the person has the bot and a phone.
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.q(n), case when n = 1 then 'jyldyz-queue@test.kg' else 'queue-' || n || '@test.kg' end,
  jsonb_build_object('name', (array['Жылдызкан', 'Гид', 'Прокат', 'Хозяин', 'Команда', 'Подруга'])[n]), now()
from generate_series(1, 6) n;
update public.profiles set username = 'jyldyz_queue' where id = pg_temp.q(1);
update public.profiles set username = 'queue_friend' where id = pg_temp.q(6);
update public.profiles set is_admin = true where id = pg_temp.q(5);
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message, notify_bookings)
select pg_temp.q(n), 770000 + n, 770000 + n, true, true from generate_series(1, 6) n;
insert into public.push_devices (user_id, token, lang) select pg_temp.q(n), repeat(n::text, 64), 'ru' from generate_series(1, 6) n;
insert into public.organizer_profiles (id, user_id, display_name, type) values (pg_temp.q(20), pg_temp.q(2), 'Тоо Жол', 'company');
insert into public.tours (id, organizer_id, slug, title, price_kgs, duration_hours, format, status, published_at, max_participants)
values (pg_temp.q(21), pg_temp.q(20), 'queue-test', 'Поход к водопаду', 3000, 8, 'group', 'published', now(), 10);
insert into public.shop_sellers (id, slug, name, kind, city, user_id, is_active, sort_order, phone)
values (pg_temp.q(30), 'queue-shop', 'Прокат «Очередь»', 'both', 'Бишкек', pg_temp.q(3), true, 1, '+996700111222');
insert into public.shop_items (id, seller_id, category_id, slug, title_ru, rent_price_day, rent_deposit, sale_price, is_active, status)
values (pg_temp.q(31), pg_temp.q(30), (select id from public.shop_categories order by sort_order limit 1), 'queue-bag',
  'Спальник', 300, 5000, 9000, true, 'published');
insert into public.regions (id, name_ru, name_en, slug, names) values (pg_temp.q(40), 'Нарын (тест)', 'Naryn (test)', 'queue-naryn', '{}');
insert into public.hotel_hosts (id, user_id, name, whatsapp) values (pg_temp.q(41), pg_temp.q(4), 'Хозяин', '996555000004');
insert into public.hotels (id, host_id, slug, kind, title, region_id, place, address, photos, status, is_active)
values (pg_temp.q(42), pg_temp.q(41), 'queue-dom', 'guest_house', 'Дом', pg_temp.q(40), 'Кочкор', 'Улица Мира, 4',
  array['https://test.supabase.co/a.jpg'], 'published', true);
insert into public.hotel_units (id, hotel_id, kind, title, quantity, max_guests, price)
values (pg_temp.q(43), pg_temp.q(42), 'room', 'Номер', 10, 2, 3000);
update public.site_flags set audience = 'all' where key = 'hotels';
insert into public.esim_packages (id, code, name, destination_code, data_allowance_type, cost_usd, currency, is_available)
values (pg_temp.q(50), 'QUEUE-1GB', '1 GB', 'KG', 'fixed', 1, 'USD', true);

-- The person asks the organizer, the shop and the host, and takes it all back.
select pg_temp.act_as(pg_temp.q(1));
insert into ids select 'q_tour', public.create_booking(pg_temp.q(21), 'Жылдызкан', '+996 700 909 808', 'jyldyz-queue@test.kg',
  pg_temp.day(20), 1, 'Аллергия на орехи');
select public.send_booking_message((select id from ids where name = 'q_tour'), 'Можно с собакой? Аллергия на орехи');
insert into ids select 'q_shop', public.submit_shop_request(pg_temp.q(31), 'rent', current_date + 3, current_date + 5, 1, null,
  'Жылдызкан', '+996 700 909 808', 'Аллергия на орехи', null, 'ru');
insert into ids select 'q_hotel', public.submit_hotel_request(pg_temp.q(43), pg_temp.day(10), pg_temp.day(12), 1, 2, 6000,
  'Жылдызкан', '0700 909 808', 'Аллергия на орехи', 'ru');
select public.cancel_hotel_request((select id from ids where name = 'q_hotel'));
select public.send_friend_request(pg_temp.q(6));
select public.send_team_message('Аллергия на орехи: что делать?');
select pg_temp.act_as_system();
update public.bookings set status = 'cancelled' where id = (select id from ids where name = 'q_tour');
update public.shop_requests set status = 'cancelled' where id = (select id from ids where name = 'q_shop');
-- An application for a shop, and the letters about a paid eSIM: to the person and to the team.
insert into public.shop_seller_applications (id, user_id, name, kind, city, address, hours, about, whatsapp, document_path)
values (pg_temp.q(32), pg_temp.q(1), 'Лавка', 'both', 'Ош', 'Базар', '10–18', 'Палатки и спальники', '996700909808', pg_temp.q(1) || '/a.pdf');
insert into public.esim_orders (id, client_request_id, user_id, package_id, package, price_usd, cost_usd, status)
values (pg_temp.q(51), 'queue-order', pg_temp.q(1), pg_temp.q(50), '{"name": "1 GB"}', 2, 1, 'issued');
select public.esim_notify_buyer('order_ready', o), public.esim_alert('admin_new_order', o.id::text, o.id, public.esim_order_brief(o))
from public.esim_orders o where o.id = pg_temp.q(51);
-- The friend books for the two of them: the organizer reads both names.
insert into public.group_trips (id, code, tour_id, host_id, desired_date, seats)
values (pg_temp.q(60), 'cccccccccccccccccc60', pg_temp.q(21), pg_temp.q(6), pg_temp.day(30), 2);
insert into public.group_trip_members (trip_id, user_id, status) values
  (pg_temp.q(60), pg_temp.q(6), 'joined'), (pg_temp.q(60), pg_temp.q(1), 'joined');
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, participants_count, status, group_trip_id)
values (pg_temp.q(61), pg_temp.q(21), pg_temp.q(6), 'Подруга', '+996 555 000 006', pg_temp.day(30), 2, 'new', pg_temp.q(60));

create function pg_temp.person() returns text[] language sql stable as $$
  select pg_temp.traces('Жылдызкан', '909 808', '909808', 'jyldyz', 'Аллергия') $$;
select pg_temp.check(pg_temp.person() @> array['booking_emails booking_new', 'booking_emails hotel_request_new',
    'esim_emails admin_new_order', 'esim_emails order_ready', 'push_notifications booking_new', 'push_notifications chat_message',
    'telegram_chat_notifications chat_message', 'telegram_chat_notifications team_inbox',
    'telegram_notifications booking_new', 'telegram_shop_notifications hotel_request_cancelled',
    'telegram_shop_notifications hotel_request_new', 'telegram_shop_notifications shop_application_new',
    'telegram_shop_notifications shop_request_new', 'telegram_social_notifications friend_request'],
  '6) before: the queues speak of the person — ' || array_to_string(pg_temp.person(), ', '));
create temp table before_leaving as
  select n.id, n.dedupe_key, n.data from public.telegram_notifications n where n.user_id = pg_temp.q(2);

select pg_temp.act_as(pg_temp.q(1));
select public.delete_own_account();
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.person() = '{}',
  '6) the account is gone and no queue has the name, the phone, the email or the words' ||
  coalesce(' — left in: ' || nullif(array_to_string(pg_temp.person(), ', '), ''), ''));
select pg_temp.check(
  (select count(*) = (select count(*) from before_leaving) and bool_and(n.data ->> 'tour_title' = 'Поход к водопаду')
   from public.telegram_notifications n where n.user_id = pg_temp.q(2)),
  '6) the organizer''s messages stay in the queue: what is not sent yet is sent without the person');
select pg_temp.check(
  (select n.data ->> 'tourist_name' = 'Аккаунт удалён' and not n.data ? 'tourist_phone' and not n.data ? 'comment'
   from public.telegram_notifications n where n.kind = 'booking_new' and n.booking_id = (select id from ids where name = 'q_tour')),
  '6) …as the request itself: «Аккаунт удалён», no phone and no comment');
select pg_temp.check(
  (select n.data ->> 'tourist_name' = 'Подруга' and n.data ->> 'tourist_phone' = '+996 555 000 006'
   from public.telegram_notifications n where n.kind = 'booking_new' and n.booking_id = pg_temp.q(61)),
  '6) the friend''s own request keeps the friend''s name and phone');
select pg_temp.check(
  (select n.data ->> 'name' = 'Аккаунт удалён' and n.data ->> 'item_title' = 'Спальник'
   from public.telegram_shop_notifications n where n.kind = 'shop_request_new' and n.user_id = pg_temp.q(3)),
  '6) the shop''s message stays without the person');
select pg_temp.check(
  (select count(*) > 0 and bool_and(e.data ? 'number' and not e.data ? 'email') from public.esim_emails e where e.kind = 'admin_new_order' and e.order_id = pg_temp.q(51)),
  '6) the team''s letter about the eSIM order stays, without the buyer''s address');

-- ---------- 7) the team deletes an account by hand: «delete from auth.users» ----------

-- docs/account-deletion.md, «Когда аккаунт удаляет команда» (health audit HA-0117):
-- the person goes from everything that stays, as in delete_own_account(). Nobody
-- checked for open requests first, so they are closed and the other side is told.

-- Every table with a row that says something of a person.
create function pg_temp.everywhere(variadic _words text[]) returns text[] language plpgsql as $$
declare
  _table text;
  _found text[] := '{}';
  _has boolean;
begin
  for _table in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1 loop
    execute format('select exists (select 1 from public.%I q, unnest($1) w where position(w in to_jsonb(q)::text) > 0)', _table)
      into _has using _words;
    if _has then _found := _found || _table; end if;
  end loop;
  return _found;
end $$;
create function pg_temp.sezim() returns text[] language sql stable as $$
  select pg_temp.everywhere('Сезим', '606 505', '606505', 'sezim', 'Без мяса') $$;

-- …7 asks for everything; …6, her friend, goes with her, …8 is invited.
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  (pg_temp.q(7), 'sezim-team@test.kg', '{"name": "Сезим"}', now()),
  (pg_temp.q(8), 'queue-8@test.kg', '{"name": "Турист"}', now());
update public.profiles set username = 'sezim_team' where id = pg_temp.q(7);
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message, notify_bookings)
values (pg_temp.q(7), 770007, 770007, true, true), (pg_temp.q(8), 770008, 770008, true, true);
-- The organizer reads Kyrgyz: the reason is in the language of who is told.
update public.profiles set preferred_language = 'ky' where id = pg_temp.q(2);
create function pg_temp.ask_for_a_tour(_n integer, _in_days integer, _status text, _trip uuid default null) returns void language sql as $$
  insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, contact_email, comment, desired_date,
    participants_count, status, group_trip_id)
  values (pg_temp.q(_n), pg_temp.q(21), pg_temp.q(7), 'Сезим', '+996 700 606 505', 'sezim-team@test.kg', 'Без мяса',
    pg_temp.day(_in_days), 2, 'new', _trip);
  update public.bookings set status = _status where id = pg_temp.q(_n) and _status <> 'new' $$;
select pg_temp.ask_for_a_tour(72, 15, 'accepted');
select pg_temp.ask_for_a_tour(73, -1, 'accepted');
select pg_temp.ask_for_a_tour(74, -30, 'completed');
select pg_temp.ask_for_a_tour(75, 0, 'accepted');
insert into public.group_trips (id, code, tour_id, host_id, desired_date, seats)
values (pg_temp.q(70), 'cccccccccccccccccc70', pg_temp.q(21), pg_temp.q(7), pg_temp.day(40), 3);
insert into public.group_trip_members (trip_id, user_id, status) values (pg_temp.q(70), pg_temp.q(7), 'joined');
insert into public.friendships (user_low, user_high, requested_by, status) values
  (pg_temp.q(6), pg_temp.q(7), pg_temp.q(7), 'accepted'), (pg_temp.q(7), pg_temp.q(8), pg_temp.q(7), 'accepted');
-- Invited as on the site: her name goes to the bot of both friends. One says yes.
select pg_temp.act_as(pg_temp.q(7));
select public.invite_to_trip(pg_temp.q(70), array[pg_temp.q(6), pg_temp.q(8)]);
select pg_temp.act_as(pg_temp.q(6));
select public.respond_trip(pg_temp.q(70), true);
select pg_temp.act_as_system();
select pg_temp.ask_for_a_tour(71, 40, 'new', pg_temp.q(70));
update public.group_trips set booking_id = pg_temp.q(71), status = 'requested' where id = pg_temp.q(70);
update public.group_trip_members set covered_by = pg_temp.q(71) where trip_id = pg_temp.q(70) and status = 'joined';
update public.bookings set status = 'accepted' where id = pg_temp.q(71);
create function pg_temp.ask_the_shop(_n integer, _who integer, _from date, _to date, _status text) returns void language sql as $$
  insert into public.shop_requests (id, item_id, seller_id, user_id, item_title, mode, date_from, date_to, name, phone, comment, price, total, status)
  values (pg_temp.q(_n), pg_temp.q(31), pg_temp.q(30), pg_temp.q(_who), 'Спальник', case when _from is null then 'buy' else 'rent' end,
    _from, _to, case when _who = 7 then 'Сезим' else 'Подруга' end, case when _who = 7 then '0700 606 505' else '0555 000 006' end,
    'Без мяса', 300, 600, 'new');
  update public.shop_requests set status = _status where id = pg_temp.q(_n) and _status <> 'new' $$;
select pg_temp.ask_the_shop(76, 7, pg_temp.day(3), pg_temp.day(5), 'new');
select pg_temp.ask_the_shop(77, 7, null, null, 'accepted');
select pg_temp.ask_the_shop(78, 7, pg_temp.day(-1), pg_temp.day(2), 'accepted');
select pg_temp.ask_the_shop(79, 7, pg_temp.day(-9), pg_temp.day(-7), 'done');
select pg_temp.ask_the_shop(85, 7, pg_temp.day(0), pg_temp.day(2), 'accepted');
select public.shop_request_notify(pg_temp.q(76), 'shop_request_new');
insert into public.hotel_requests (id, hotel_id, unit_id, user_id, hotel_title, unit_title, price_basis, meals, check_in, check_out, nights,
  quantity, guests, name, phone, comment, night_prices, total, status)
select pg_temp.q(x.n), pg_temp.q(42), pg_temp.q(43), pg_temp.q(7), 'Дом', 'Номер', 'unit', 'none', pg_temp.day(x.from_day), pg_temp.day(x.from_day + 2), 2,
  1, 2, 'Сезим', '0700 606 505', 'Без мяса', '{3000,3000}', 6000, x.status
from (values (86, 9, 'new'), (87, 12, 'accepted'), (88, 0, 'accepted'), (89, -20, 'accepted')) x(n, from_day, status);
select pg_temp.check(pg_temp.sezim() @> array['booking_emails', 'bookings', 'hotel_requests', 'profiles', 'shop_requests', 'telegram_notifications',
  'telegram_shop_notifications', 'telegram_social_notifications'], '7) before: written in ' || array_to_string(pg_temp.sezim(), ', '));

delete from auth.users where id = pg_temp.q(7);
select pg_temp.check(pg_temp.sezim() = '{}',
  '7) the team deleted the account: no table has the name, the phone, the email or the words' ||
  coalesce(' — left in: ' || nullif(array_to_string(pg_temp.sezim(), ', '), ''), ''));
select pg_temp.check(
  (select count(*) = 5 and bool_and(b.tourist_id is null and b.contact_name = 'Аккаунт удалён' and b.contact_phone = ''
     and b.contact_email is null and b.comment is null) from public.bookings b
   where b.id in (pg_temp.q(71), pg_temp.q(72), pg_temp.q(73), pg_temp.q(74), pg_temp.q(75))),
  '7) the requests for tours stay without the person');
select pg_temp.check(
  (select array_agg(b.status order by b.id) = array['cancelled', 'cancelled', 'accepted', 'completed', 'accepted'] from public.bookings b
   where b.id in (pg_temp.q(71), pg_temp.q(72), pg_temp.q(73), pg_temp.q(74), pg_temp.q(75))),
  '7) …nobody waits for the trips ahead: they are cancelled; the one of yesterday and the one of today are the organizer''s to close');
select pg_temp.check(
  (select count(*) = 2 and bool_and(n.data ->> 'tourist_name' = 'Аккаунт удалён' and n.data ->> 'reason' = 'Саякатчынын аккаунту өчүрүлдү.')
   from public.telegram_notifications n where n.user_id = pg_temp.q(2) and n.kind = 'booking_cancelled_by_tourist'
     and n.booking_id in (pg_temp.q(71), pg_temp.q(72)))
  and (select array_agg(distinct e.kind || ' ' || e.to_email) = array['booking_cancelled_by_tourist queue-2@test.kg'] and count(*) = 2
   from public.booking_emails e where e.booking_id in (pg_temp.q(71), pg_temp.q(72), pg_temp.q(73), pg_temp.q(74), pg_temp.q(75))),
  '7) …the organizer is told of both, in Telegram and by email; no letter goes to the person');
select pg_temp.check(
  (select array_agg(n.user_id order by n.user_id) = array[pg_temp.q(6), pg_temp.q(8)]
     and bool_and(n.data ->> 'status' = 'cancelled' and n.data ->> 'tour_title' = 'Поход к водопаду' and n.data ->> 'trip_code' is null)
   from public.telegram_social_notifications n where n.user_id in (pg_temp.q(6), pg_temp.q(8)))
  and (select array_agg(s.recipient_id order by s.recipient_id) = array[pg_temp.q(6), pg_temp.q(8)]
   from public.social_notifications s where s.kind = 'trip_status' and s.actor_id is null and s.tour_id = pg_temp.q(21)
     and s.data ->> 'status' = 'cancelled' and s.recipient_id in (pg_temp.q(6), pg_temp.q(8))),
  '7) …the friends she gathered are told the trip is off, in the bot and on the site; nothing else about her is sent to them');
select pg_temp.check(
  (select array_agg(r.status || coalesce(' by ' || r.cancelled_by, '') order by r.id) = array[
     'cancelled by guest', 'cancelled by guest', 'accepted', 'accepted']
     and bool_and(r.user_id is null and r.name = 'Аккаунт удалён' and r.phone = '' and r.comment is null)
   from public.hotel_requests r where r.id in (pg_temp.q(86), pg_temp.q(87), pg_temp.q(88), pg_temp.q(89))),
  '7) her stays ahead are cancelled and the rooms are free; who has moved in stays');
select pg_temp.check(
  (select array_agg(n.data ->> 'request_id' || ' ' || (n.data ->> 'was') || ' ' || (n.data ->> 'name') order by n.data ->> 'request_id') = array[
     pg_temp.q(86) || ' new Гость (аккаунт удалён)', pg_temp.q(87) || ' accepted Гость (аккаунт удалён)']
   from public.telegram_shop_notifications n where n.kind = 'hotel_request_cancelled' and n.user_id = pg_temp.q(4)
     and n.data ->> 'request_id' in (pg_temp.q(86)::text, pg_temp.q(87)::text, pg_temp.q(88)::text, pg_temp.q(89)::text)),
  '7) …and the owner is told of both');
select pg_temp.check(
  (select array_agg(r.status order by r.id) = array['cancelled', 'cancelled', 'accepted', 'done', 'accepted']
     and bool_and(r.user_id is null and r.name = 'Аккаунт удалён' and r.phone = '' and r.comment is null)
   from public.shop_requests r where r.id in (pg_temp.q(76), pg_temp.q(77), pg_temp.q(78), pg_temp.q(79), pg_temp.q(85))),
  '7) the shop''s too: what is not handed out is cancelled, a rent that has begun, today included, is the shop''s to close');

-- The shop itself: the friend has asked it for a thing, and has a rent on her hands.
select pg_temp.ask_the_shop(80, 6, pg_temp.day(3), pg_temp.day(5), 'new');
select pg_temp.ask_the_shop(81, 6, null, null, 'accepted');
select pg_temp.ask_the_shop(82, 6, pg_temp.day(0), pg_temp.day(2), 'accepted');
update public.shop_requests set lang = 'en' where id = pg_temp.q(81);
update public.shop_sellers set whatsapp = '996700111222', address = 'Улица Лавочная, 7', hours = '10–18', telegram_chat_id = 770003
where id = pg_temp.q(30);
-- The customer has the shop's contacts in an earlier message.
select public.shop_request_notify(pg_temp.q(81), 'shop_request_status');
delete from auth.users where id = pg_temp.q(3);
select pg_temp.check(
  (select s.user_id is null and not s.is_active and s.name = 'Прокат «Очередь»' from public.shop_sellers s where s.id = pg_temp.q(30)),
  '7) a shop whose account the team deleted is off the storefront');
select pg_temp.check(
  pg_temp.everywhere('700111222', 'Лавочная', '770003') = '{}',
  '7) …and its phone, WhatsApp, address and chat are nowhere' ||
  coalesce(' — left in: ' || nullif(array_to_string(pg_temp.everywhere('700111222', 'Лавочная', '770003'), ', '), ''), ''));
select pg_temp.check(
  (select array_agg(r.status || coalesce(': ' || r.seller_note, '') order by r.id) = array[
     'rejected: Магазин больше не работает на Tourricon.', 'rejected: The shop is no longer on Tourricon.', 'accepted']
     and bool_and(r.user_id = pg_temp.q(6) and r.name = 'Подруга')
   from public.shop_requests r where r.id in (pg_temp.q(80), pg_temp.q(81), pg_temp.q(82))),
  '7) …its customers do not wait for an answer; a rent that has begun stays for the team');
select pg_temp.check(
  (select count(*) = 2 and bool_and(n.user_id = pg_temp.q(6) and n.data ->> 'note' <> ''
     and coalesce(n.data ->> 'whatsapp', n.data ->> 'address', n.data ->> 'hours') is null)
   from public.telegram_shop_notifications n where n.kind = 'shop_request_status' and n.data ->> 'status' = 'rejected' and n.request_id in (pg_temp.q(80), pg_temp.q(81), pg_temp.q(82))),
  '7) …and are told, without a button to write to a shop that is gone');

-- The friend gathered a trip herself (section 6). It goes with her account, and the
-- request sent for it stays with the organizer: both change in one deletion.
update public.bookings set status = 'cancelled', cancel_reason = 'Не едем' where id = pg_temp.q(61);
update public.shop_requests set status = 'done' where id = pg_temp.q(82);
-- And she is gathering one more, without a request yet.
insert into public.group_trips (id, code, tour_id, host_id, desired_date, seats)
values (pg_temp.q(63), 'cccccccccccccccccc63', pg_temp.q(21), pg_temp.q(6), pg_temp.day(50), 3);
insert into public.group_trip_members (trip_id, user_id, status) values
  (pg_temp.q(63), pg_temp.q(6), 'joined'), (pg_temp.q(63), pg_temp.q(8), 'requested');
delete from public.social_notifications;
select pg_temp.act_as(pg_temp.q(6));
select public.delete_own_account();
select pg_temp.act_as_system();
select pg_temp.check(
  (select array_agg(s.recipient_id || ' ' || s.kind || ' ' || (s.data ->> 'status')) = array[pg_temp.q(8) || ' trip_status cancelled']
   from public.social_notifications s where s.recipient_id = pg_temp.q(8)),
  '7) deleted by oneself it is the same: who was asking to join hears the trip is off');
select pg_temp.check(
  (select b.tourist_id is null and b.group_trip_id is null and b.contact_name = 'Аккаунт удалён' from public.bookings b where b.id = pg_temp.q(61))
    and not exists (select 1 from public.group_trips g where g.id = pg_temp.q(60)),
  '7) who gathered a trip with friends and asked for it can delete the account');

-- The organizer: one request is new, and one to a shop is for the organizer's own
-- tour. Requests go with the tours, and the messages about them too, so here the
-- team closes them first.
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, participants_count, status)
values (pg_temp.q(83), pg_temp.q(21), pg_temp.q(8), 'Турист', '+996 555 000 008', pg_temp.day(30), 2, 'new');
select pg_temp.ask_the_shop(84, 2, pg_temp.day(-9), pg_temp.day(-7), 'done');
update public.shop_requests set tour_id = pg_temp.q(21) where id = pg_temp.q(84);
select pg_temp.check_error($$delete from auth.users where id = pg_temp.q(2)$$, 'organizer_open_bookings',
  '7) an organizer with an open request is not deleted: the traveller would not hear of it');
-- As in docs/account-deletion.md.
update public.tours t set status = 'hidden' from public.organizer_profiles o
where o.id = t.organizer_id and o.user_id = pg_temp.q(2) and t.status <> 'draft';
update public.bookings b
set status = case when b.status = 'accepted' and b.desired_date <= current_date then 'completed' else 'rejected' end,
    status_changed_at = now(),
    cancel_reason = case when b.status = 'accepted' and b.desired_date <= current_date then null
      when b.language = 'en' then 'The tour operator is no longer on Tourricon.'
      when b.language = 'ky' then 'Уюштуруучу мындан ары Tourricon''до иштебейт.'
      else 'Организатор больше не работает на Tourricon.' end
from public.tours t join public.organizer_profiles o on o.id = t.organizer_id
where t.id = b.tour_id and o.user_id = pg_temp.q(2) and b.status in ('new', 'accepted');
select pg_temp.check(
  (select array_agg(n.kind) = array['booking_rejected'] from public.telegram_notifications n
   where n.user_id = pg_temp.q(8) and n.booking_id = pg_temp.q(83))
  and not exists (select 1 from public.telegram_notifications n where n.user_id = pg_temp.q(2) and n.booking_id = pg_temp.q(83) and n.kind <> 'booking_new'),
  '7) …closed by the team: the traveller is told once, and the organizer hears nothing untrue');
delete from auth.users where id = pg_temp.q(2);
select pg_temp.check(
  not exists (select 1 from public.organizer_profiles o where o.id = pg_temp.q(20))
    and not exists (select 1 from public.tours t where t.id = pg_temp.q(21))
    and not exists (select 1 from public.bookings b where b.tour_id = pg_temp.q(21))
    and (select r.name = 'Аккаунт удалён' and r.user_id is null and r.tour_id is null from public.shop_requests r where r.id = pg_temp.q(84)),
  '7) …with everything closed the account goes, its tours and the requests on them too');

rollback;
