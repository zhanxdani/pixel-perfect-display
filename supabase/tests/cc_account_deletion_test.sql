-- Tests for deleting an account next to the shop and the departures —
-- supabase/migrations/20261126180000_cc_account_deletion.sql
-- (docs/account-deletion.md; health audit HA-0002, HA-0004).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_account_deletion_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …». Only
-- this migration runs here again: it is the newest that touches the function.

begin;

\ir ../migrations/20261126180000_cc_account_deletion.sql
\ir ../migrations/20261126180000_cc_account_deletion.sql
-- The function's newest version (docs/nomad-homes.md): it knows the nomad homes too.
\ir ../migrations/20261207223100_cc_nomad_homes_account.sql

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
    -- 20261207223000_cc_nomad_homes.sql (docs/nomad-homes.md): a host's homes go with the
    -- organizer; a guest's requests and reviews stay without the person.
    'nomad_home_applications', 'nomad_home_requests', 'nomad_home_review_reports', 'nomad_home_reviews',
    'nomad_homes',
    -- 20261218120000_cc_apple_sign_in.sql (docs/apple-sign-in.md): with the account; the
    -- token then waits in apple_token_revocations, without the person, to be revoked at Apple.
    'apple_tokens'];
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

rollback;
