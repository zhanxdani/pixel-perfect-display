-- Tests for friends, the traveller profile, «Хочу поехать», group trips, the
-- feed and notifications — supabase/migrations/20261106120000_cc_social.sql
-- (docs/social.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_social_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …». On a
-- database built from every migration (scripts/sql-tests.sh builds one): the
-- migration is not applied again here, report_profile was replaced later
-- (20261127235000_cc_chat_safety.sql).

begin;

create function pg_temp.act_as(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', 'authenticated')::text end, true);
end $$;

create function pg_temp.act_as_anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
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

-- Every key at every level of a JSON value.
create function pg_temp.keys(_j jsonb) returns setof text language sql as $$
  select distinct k
  from jsonb_path_query(coalesce(_j, 'null'::jsonb), 'lax $.**') v,
    jsonb_object_keys(case when jsonb_typeof(v) = 'object' then v else '{}'::jsonb end) k
$$;
-- Every string value at every level.
create function pg_temp.strings(_j jsonb) returns setof text language sql as $$
  select v #>> '{}' from jsonb_path_query(coalesce(_j, 'null'::jsonb), 'lax $.**') v
  where jsonb_typeof(v) = 'string'
$$;
-- Nothing private in a function's answer: no contact keys, no phone, no email.
create function pg_temp.clean(_j jsonb) returns boolean language sql as $$
  select not exists (select 1 from pg_temp.keys(_j) k
      where k in ('phone', 'email', 'contact_phone', 'contact_email', 'contact_name', 'telegram', 'whatsapp',
        'telegram_id', 'chat_id', 'whatsapp_phone', 'telegram_username'))
    and not exists (select 1 from pg_temp.strings(_j) s
      where s like '%+996%' or s like '%@social.kg' or s like '%@e2e.kg')
$$;

-- 1 Айгерим, 2 Нурлан, 3 Дана, 4 Айбек (чужой), 5 заблокированный аккаунт,
-- 6 организатор, 7 без ника, 8 Тимур, 9 Каныкей.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('c5000000-0000-0000-0000-00000000000' || _n)::uuid
$$;
-- Туры: A (2–8 человек), B, C (черновик), D (не больше одного человека), E.
create function pg_temp.t(_name text) returns uuid language sql immutable as $$
  select ('c5100000-0000-0000-0000-00000000000' ||
    case _name when 'A' then '1' when 'B' then '2' when 'C' then '3' when 'D' then '4' else '5' end)::uuid
$$;
create function pg_temp.today() returns date language sql stable as $$
  select (now() at time zone 'Asia/Bishkek')::date
$$;
create function pg_temp.profile(_viewer uuid, _username text) returns jsonb language plpgsql as $$
begin
  if _viewer is null then
    perform pg_temp.act_as_anon();
  else
    perform pg_temp.act_as(_viewer);
  end if;
  return public.get_traveller_profile(_username);
end $$;
create function pg_temp.notes(_uid uuid, _kind text) returns integer language sql as $$
  select count(*)::int from public.social_notifications n where n.recipient_id = _uid and n.kind = _kind
$$;

-- ---------- fixtures ----------
select pg_temp.act_as_system();
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'social-' || n || '@social.kg', jsonb_build_object('name', x.name), now()
from (values (1, 'Айгерим Садыкова'), (2, 'Нурлан Токтогулов'), (3, 'Дана Асанова'), (4, 'Айбек Маматов'),
  (5, 'Блок Блокович'), (6, 'Гид Гидов'), (7, 'Без Ника'), (8, 'Тимур Алиев'), (9, 'Каныкей Осмонова')) x(n, name);
update public.profiles p set
  username = x.username, first_name = split_part(p.name, ' ', 1), last_name = split_part(p.name, ' ', 2),
  phone = '+996555000' || lpad(x.n::text, 3, '0'), bio = 'О себе ' || x.n, city = 'Бишкек'
from (values (1, 'aigerim_kg'), (2, 'nurlan_t'), (3, 'dana_trip'), (4, 'aibek_kg'), (5, 'blocked_kg'),
  (6, 'guide_kg'), (8, 'timur_ala'), (9, 'kanykei')) x(n, username)
where p.id = pg_temp.u(x.n);
update public.profiles set status = 'blocked' where id = pg_temp.u(5);
insert into public.organizer_profiles (id, user_id, display_name) values
  ('c5200000-0000-0000-0000-000000000006', pg_temp.u(6), 'Номад Тур');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status, published_at, min_participants, max_participants)
select pg_temp.t(x.name), 'c5200000-0000-0000-0000-000000000006', 'cc-social-' || lower(x.name), 'Тур ' || x.name,
  7500, x.status, now() - interval '3 days', x.min, x.max
from (values ('A', 'published', 2, 8), ('B', 'published', null, null), ('C', 'draft', null, null),
  ('D', 'published', 1, 1), ('E', 'published', null, 10)) x(name, status, min, max);
insert into public.regions (id, name_ru, name_en, slug) values
  ('c5300000-0000-0000-0000-000000000001', 'Нарынская обл.', 'Naryn Region', 'cc-social-naryn'),
  ('c5300000-0000-0000-0000-000000000002', 'Иссык-Кульская обл.', 'Issyk-Kul Region', 'cc-social-ik');
insert into public.locations (id, region_id, name_ru, name_en, slug) values
  ('c5400000-0000-0000-0000-000000000001', 'c5300000-0000-0000-0000-000000000001', 'Сон-Куль', 'Son-Kul', 'cc-social-sonkul'),
  ('c5400000-0000-0000-0000-000000000002', 'c5300000-0000-0000-0000-000000000002', 'Каракол', 'Karakol', 'cc-social-karakol');
insert into public.tour_locations (tour_id, location_id) values
  (pg_temp.t('A'), 'c5400000-0000-0000-0000-000000000001'),
  (pg_temp.t('B'), 'c5400000-0000-0000-0000-000000000002'),
  (pg_temp.t('E'), 'c5400000-0000-0000-0000-000000000001');

-- ---------- 1) friends ----------
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check_error(format('select public.send_friend_request(%L)', pg_temp.u(2)),
  'username_required', '1) without a username: pick one first');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error(format('select public.send_friend_request(%L)', pg_temp.u(7)),
  'not_found', '1) a person without a username is not found');
select pg_temp.check_error(format('select public.send_friend_request(%L)', pg_temp.u(5)),
  'not_found', '1) a blocked account is not found');
select pg_temp.check_error(format('select public.send_friend_request(%L)', pg_temp.u(1)),
  'not_found', '1) not oneself');
select pg_temp.check(public.send_friend_request(pg_temp.u(2)) = '{"status": "pending"}', '1) A asks N: pending');
select pg_temp.check(public.send_friend_request(pg_temp.u(2)) = '{"status": "pending"}', '1) again: the same request');
select pg_temp.check((select count(*) from public.friendships) = 1, '1) one row per pair, A reads it');
select pg_temp.check_error(
  format($q$insert into public.friendships (user_low, user_high, requested_by) values (%L, %L, %L)$q$,
    least(pg_temp.u(1), pg_temp.u(3)), greatest(pg_temp.u(1), pg_temp.u(3)), pg_temp.u(1)),
  'permission denied', '1) nobody writes friendships directly');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (public.my_friend_requests() -> 'incoming' -> 0 ->> 'username') = 'aigerim_kg'
  and (public.my_friend_requests() -> 'incoming' -> 0 ->> 'first_name') = 'Айгерим',
  '1) N sees the request');
select pg_temp.check(pg_temp.clean(public.my_friend_requests()), '1) no contacts in the requests');
select pg_temp.check(
  (public.social_badge_counts() ->> 'requests')::int = 1 and (public.social_badge_counts() ->> 'unread')::int = 1,
  '1) N: one incoming request, one unread notification');
select pg_temp.check(public.respond_friend_request(pg_temp.u(1), true) = '{"status": "accepted"}', '1) N accepts');
select pg_temp.check((public.my_friends() -> 0 ->> 'username') = 'aigerim_kg', '1) N: A is a friend');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error(format('select public.send_friend_request(%L)', pg_temp.u(2)),
  'already_friends', '1) already friends');
select pg_temp.check((select count(*) from public.social_notifications where kind = 'friend_accepted') = 1,
  '1) A is told N accepted');
-- A request back accepts it.
select pg_temp.act_as(pg_temp.u(3));
select public.send_friend_request(pg_temp.u(1));
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.send_friend_request(pg_temp.u(3)) = '{"status": "accepted"}',
  '1) A asks D, who already asked A: friends at once');
-- Decline: silent.
select pg_temp.act_as(pg_temp.u(4));
select public.send_friend_request(pg_temp.u(1));
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.respond_friend_request(pg_temp.u(4), false) = '{"status": "declined"}', '1) A declines B');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(public.my_friend_requests() -> 'outgoing' = '[]'::jsonb
  and (select count(*) from public.social_notifications) = 0, '1) declined: the request is gone, B is not told');
select pg_temp.check_error(format('select public.respond_friend_request(%L, true)', pg_temp.u(1)),
  'not_found', '1) no request to answer');
-- Cancel.
select public.send_friend_request(pg_temp.u(8));
select public.cancel_friend_request(pg_temp.u(8));
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check(public.my_friend_requests() -> 'incoming' = '[]'::jsonb, '1) B takes the request back: T sees nothing');
-- Unfriend: silent; and friends again.
select pg_temp.act_as(pg_temp.u(3));
select public.remove_friend(pg_temp.u(1));
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.my_friends()) f where f ->> 'username' = 'dana_trip'),
  '1) D unfriends A');
select pg_temp.act_as(pg_temp.u(3));
select public.send_friend_request(pg_temp.u(1));
select pg_temp.act_as(pg_temp.u(1));
select public.respond_friend_request(pg_temp.u(3), true);
-- A request lives 60 days.
select pg_temp.act_as_system();
insert into public.friendships (user_low, user_high, requested_by, status, created_at)
values (least(pg_temp.u(1), pg_temp.u(9)), greatest(pg_temp.u(1), pg_temp.u(9)), pg_temp.u(9), 'pending', now() - interval '61 days');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.my_friend_requests() -> 'incoming' = '[]'::jsonb, '1) a request older than 60 days is gone');
select pg_temp.check_error(format('select public.respond_friend_request(%L, true)', pg_temp.u(9)),
  'not_found', '1) and cannot be accepted');
select pg_temp.act_as(pg_temp.u(9));
select pg_temp.check(public.send_friend_request(pg_temp.u(1)) = '{"status": "pending"}', '1) it can be sent anew');
select public.cancel_friend_request(pg_temp.u(1));
-- Limits: 30 a day, 50 open.
select pg_temp.act_as_system();
insert into public.social_rate_log (user_id, action) select pg_temp.u(4), 'friend_request' from generate_series(1, 30);
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error(format('select public.send_friend_request(%L)', pg_temp.u(8)), 'friend_limit', '1) 30 requests a day');
select pg_temp.act_as_system();
delete from public.social_rate_log where user_id = pg_temp.u(4);
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select ('c5900000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'many-' || n || '@social.kg',
  '{"name": "Много Людей"}'::jsonb, now()
from generate_series(1, 50) n;
update public.profiles set username = 'many_' || right(id::text, 6) where id::text like 'c5900000-%';
insert into public.friendships (user_low, user_high, requested_by)
select least(p.id, pg_temp.u(4)), greatest(p.id, pg_temp.u(4)), pg_temp.u(4) from public.profiles p where p.id::text like 'c5900000-%';
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error(format('select public.send_friend_request(%L)', pg_temp.u(8)), 'friend_limit', '1) 50 open requests');
select pg_temp.act_as_system();
delete from public.friendships where requested_by = pg_temp.u(4);
-- N befriends K and B.
select pg_temp.act_as(pg_temp.u(2));
select public.send_friend_request(pg_temp.u(9)), public.send_friend_request(pg_temp.u(4));
select pg_temp.act_as(pg_temp.u(9));
select public.respond_friend_request(pg_temp.u(2), true);
select pg_temp.act_as(pg_temp.u(4));
select public.respond_friend_request(pg_temp.u(2), true);
-- «Who can add me».
select pg_temp.act_as(pg_temp.u(9));
select public.save_profile_privacy(p_who_can_add => 'nobody');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error(format('select public.send_friend_request(%L)', pg_temp.u(9)), 'friend_not_allowed', '1) «nobody»: no requests');
select pg_temp.act_as(pg_temp.u(9));
select public.save_profile_privacy(p_who_can_add => 'friends_of_friends');
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check_error(format('select public.send_friend_request(%L)', pg_temp.u(9)), 'friend_not_allowed',
  '1) «friends of friends»: no common friend — no');
select pg_temp.check(public.search_travellers('kanykei') = '[]'::jsonb, '1) … and not in T''s search');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(public.search_travellers('kanykei') -> 0 ->> 'relation' = 'none', '1) B shares N with K: finds K');
select pg_temp.check(public.send_friend_request(pg_temp.u(9)) = '{"status": "pending"}', '1) «friends of friends»: a common friend — yes');
select public.cancel_friend_request(pg_temp.u(9));
-- Search.
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check(public.search_travellers('n') = '[]'::jsonb, '1) search: at least 2 characters');
select pg_temp.check(public.search_travellers('@nur') -> 0 ->> 'username' = 'nurlan_t', '1) search by @username');
select pg_temp.check(public.search_travellers('Айгер') -> 0 ->> 'username' = 'aigerim_kg', '1) search by name');
select pg_temp.check(public.search_travellers('Без') = '[]'::jsonb, '1) nobody without a username');
select pg_temp.check(public.search_travellers('Блок') = '[]'::jsonb, '1) nobody blocked');
select pg_temp.check(jsonb_array_length(public.search_travellers('many_')) = 20, '1) at most 20');
select pg_temp.check(pg_temp.clean(public.search_travellers('a')) and pg_temp.clean(public.search_travellers('nurlan')),
  '1) no contacts in the search');
-- Block: the request goes, both are hidden from each other.
select pg_temp.act_as(pg_temp.u(4));
select public.send_friend_request(pg_temp.u(1));
select pg_temp.act_as(pg_temp.u(1));
select public.block_user(pg_temp.u(4));
select pg_temp.check(public.my_friend_requests() -> 'incoming' = '[]'::jsonb, '1) block: the request is gone');
select pg_temp.check((public.my_blocked_users() -> 0 ->> 'first_name') = 'Айбек'
  and (public.my_blocked_users() -> 0 ->> 'id')::uuid = pg_temp.u(4), '1) A sees whom A blocked');
-- A block by id must not open more than a review shows: the first name and the face.
select pg_temp.check((select array_agg(k order by k) from jsonb_object_keys(public.my_blocked_users() -> 0) k)
  = array['avatar_url', 'blocked_at', 'first_name', 'id', 'name'],
  '1) the block list: first name and face only');
select pg_temp.check(public.my_blocked_users() -> 0 ->> 'name' = 'Айбек', '1) the block list: no last name');
select pg_temp.check_error(format('select public.send_friend_request(%L)', pg_temp.u(4)), 'friend_blocked',
  '1) A cannot ask the one A blocked');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error(format('select public.send_friend_request(%L)', pg_temp.u(1)), 'friend_not_allowed',
  '1) the blocked one hears what «nobody» says');
select pg_temp.check((select count(*) from public.user_blocks) = 0, '1) the blocked one does not see the block');
select pg_temp.check(public.search_travellers('aigerim') = '[]'::jsonb, '1) nor finds A');

-- ---------- 2) the traveller profile ----------
-- A: two tours done (A two months ago, B a month ago, a review of B), one ahead
-- (E in 10 days). T was on A with A (two days apart), K — far from it.
select pg_temp.act_as_system();
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, contact_email,
  desired_date, participants_count, status, status_changed_at) values
  ('c5600000-0000-0000-0000-000000000001', pg_temp.t('A'), pg_temp.u(1), 'Айгерим', '+996555000001', 'social-1@social.kg',
    pg_temp.today() - 60, 2, 'completed', now() - interval '59 days'),
  ('c5600000-0000-0000-0000-000000000002', pg_temp.t('B'), pg_temp.u(1), 'Айгерим', '+996555000001', 'social-1@social.kg',
    pg_temp.today() - 30, 1, 'completed', now() - interval '29 days'),
  ('c5600000-0000-0000-0000-000000000003', pg_temp.t('E'), pg_temp.u(1), 'Айгерим', '+996555000001', 'social-1@social.kg',
    pg_temp.today() + 10, 1, 'accepted', now()),
  ('c5600000-0000-0000-0000-000000000004', pg_temp.t('A'), pg_temp.u(8), 'Тимур', '+996555000008', null,
    pg_temp.today() - 58, 1, 'completed', now() - interval '57 days'),
  ('c5600000-0000-0000-0000-000000000005', pg_temp.t('A'), pg_temp.u(9), 'Каныкей', '+996555000009', null,
    pg_temp.today() - 50, 1, 'completed', now() - interval '49 days');
insert into public.reviews (booking_id, tour_id, organizer_id, tourist_id, rating, text, status) values
  ('c5600000-0000-0000-0000-000000000002', pg_temp.t('B'), 'c5200000-0000-0000-0000-000000000006', pg_temp.u(1), 5,
    'Отличный тур, всем советую поехать с этим гидом!', 'published');

-- Not found: unknown, inactive, blocked either way — the same answer.
select pg_temp.act_as_anon();
select pg_temp.check_error($$select public.get_traveller_profile('nobody_here')$$, 'not_found: Профиль не найден', '2) unknown');
select pg_temp.check_error($$select public.get_traveller_profile('blocked_kg')$$, 'not_found: Профиль не найден', '2) an inactive account');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error($$select public.get_traveller_profile('aigerim_kg')$$, 'not_found: Профиль не найден',
  '2) blocked by the owner: the same as unknown');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error($$select public.get_traveller_profile('aibek_kg')$$, 'not_found: Профиль не найден',
  '2) the one the viewer blocked: the same');
select public.unblock_user(pg_temp.u(4));
select pg_temp.check((pg_temp.profile(pg_temp.u(4), 'aigerim_kg') -> 'user' ->> 'username') = 'aigerim_kg',
  '2) unblocked: seen again');
select pg_temp.act_as_anon();
select pg_temp.check_error($$select public.get_traveller_section('aigerim_kg', 'completed')$$, 'permission denied',
  '2) a guest cannot page sections');

-- Defaults: sections to friends, reviews to everyone.
create temp table views as
select 'anon' as who, pg_temp.profile(null, 'aigerim_kg') as j
union all select 'stranger', pg_temp.profile(pg_temp.u(8), 'aigerim_kg')
union all select 'friend', pg_temp.profile(pg_temp.u(2), 'aigerim_kg')
union all select 'owner', pg_temp.profile(pg_temp.u(1), 'aigerim_kg');
select pg_temp.act_as_system();
select pg_temp.check((select bool_and(pg_temp.clean(j)) from views), '2) no contacts in any view (keys and values)');
select pg_temp.check((select j from views where who = 'anon') #>> '{user,name}' = 'Айгерим Садыкова'
  and (select j from views where who = 'anon') -> 'user' -> 'bio' = 'null'::jsonb
  and (select j from views where who = 'anon') ->> 'relation' = 'anon',
  '2) a guest: the name, no «about me»');
select pg_temp.check((select j -> 'counters' from views where who = 'anon') = '{"reviews": 1}'::jsonb
  and (select array_agg(k order by k) from views, jsonb_object_keys(j -> 'sections') k where who = 'anon') = array['reviews'],
  '2) a guest: only the reviews and their counter');
select pg_temp.check((select j ->> 'relation' from views where who = 'stranger') = 'none'
  and (select (j ->> 'can_add')::boolean from views where who = 'stranger')
  and (select j -> 'counters' from views where who = 'stranger') = '{"reviews": 1}'::jsonb,
  '2) a stranger: the same, plus «add»');
select pg_temp.check((select j #>> '{user,bio}' from views where who = 'friend') = 'О себе 1'
  and (select j #>> '{user,city}' from views where who = 'friend') = 'Бишкек'
  and (select j ->> 'relation' from views where who = 'friend') = 'friend'
  and (select j ->> 'friends_since' from views where who = 'friend') is not null,
  '2) a friend: «about me», the city, friends since');
select pg_temp.check((select j -> 'counters' from views where who = 'friend')
    = '{"completed": 2, "regions": 2, "reviews": 1, "friends": 2}'::jsonb,
  '2) a friend: tours, regions, reviews, friends');
select pg_temp.check(not ((select j from views where who = 'friend') -> 'sections' ? 'wishlist'),
  '2) 👍 were private: no «want to go» before the owner saw the new profile');
select pg_temp.check((select jsonb_array_length(j #> '{sections,completed,items}') from views where who = 'friend') = 2
  and (select j #>> '{sections,completed,items,0,month}' from views where who = 'friend') = to_char(pg_temp.today() - 30, 'YYYY-MM')
  and (select (j #>> '{sections,completed,items,0,reviewed}')::boolean from views where who = 'friend'),
  '2) done: newest first, month only, «review left»');
select pg_temp.check((select j #>> '{sections,upcoming,items,0,date}' from views where who = 'friend') = (pg_temp.today() + 10)::text,
  '2) ahead: the day — to a friend');
select pg_temp.check((select (j ->> 'self')::boolean and (j -> 'privacy' ->> 'reviews') = 'everyone'
    and (j ->> 'onboarded')::boolean = false from views where who = 'owner'),
  '2) the owner: everything and the settings');
drop table views;

-- Onboarding: «want to go» shows by the setting from now on.
select pg_temp.act_as(pg_temp.u(1));
select public.set_tour_like(pg_temp.t('E')), public.set_tour_like(pg_temp.t('B'));
select pg_temp.check(jsonb_array_length(public.get_traveller_profile('aigerim_kg') #> '{sections,wishlist,items}') = 2,
  '2) the owner sees their 👍');
select pg_temp.check(not (pg_temp.profile(pg_temp.u(2), 'aigerim_kg') -> 'sections' ? 'wishlist'), '2) a friend still does not');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.complete_social_onboarding() ->> 'wishlist' = 'friends', '2) «Готово»: the defaults saved');
select pg_temp.check(jsonb_array_length(pg_temp.profile(pg_temp.u(2), 'aigerim_kg') #> '{sections,wishlist,items}') = 2,
  '2) now a friend sees «want to go»');
select pg_temp.check(not (pg_temp.profile(null, 'aigerim_kg') -> 'sections' ? 'wishlist'), '2) a guest does not');

-- Every section × every setting × every viewer.
do $$
declare
  _s text;
  _v text;
  _viewer integer;
  _j jsonb;
  _expect boolean;
  _counter text;
begin
  foreach _s in array array['completed', 'wishlist', 'upcoming', 'reviews', 'friends_list'] loop
    foreach _v in array array['everyone', 'friends', 'only_me'] loop
      perform pg_temp.act_as(pg_temp.u(1));
      perform public.save_profile_privacy(
        case when _s = 'completed' then _v end, case when _s = 'wishlist' then _v end,
        case when _s = 'upcoming' then _v end, case when _s = 'reviews' then _v end,
        case when _s = 'friends_list' then _v end);
      foreach _viewer in array array[0, 8, 2, 1] loop
        _j := pg_temp.profile(case when _viewer = 0 then null else pg_temp.u(_viewer) end, 'aigerim_kg');
        _expect := case _v when 'everyone' then true when 'friends' then _viewer in (1, 2) else _viewer = 1 end;
        _counter := case _s when 'completed' then 'completed' when 'reviews' then 'reviews'
          when 'friends_list' then 'friends' end;
        perform pg_temp.check(
          (_s = 'friends_list' or (_j -> 'sections' ? _s) = _expect)
          and (_counter is null or (_j -> 'counters' ? _counter) = _expect),
          format('2) %s = %s, viewer %s: %s', _s, _v,
            case _viewer when 0 then 'a guest' when 8 then 'a stranger' when 2 then 'a friend' else 'the owner' end,
            case when _expect then 'shown' else 'hidden, no counter' end));
      end loop;
    end loop;
    perform pg_temp.act_as(pg_temp.u(1));
    perform public.save_profile_privacy('friends', 'friends', 'friends', 'everyone', 'friends');
  end loop;
end $$;

-- A tour's own setting: only stricter than its section.
select pg_temp.act_as(pg_temp.u(1));
select public.save_profile_privacy(p_completed => 'everyone', p_upcoming => 'everyone');
select pg_temp.check(public.set_item_visibility('completed', 'c5600000-0000-0000-0000-000000000001', 'friends')
  = '{"visibility": "friends", "override": "friends"}'::jsonb, '2) tour A done: «friends»');
select pg_temp.check(jsonb_array_length(pg_temp.profile(null, 'aigerim_kg') #> '{sections,completed,items}') = 1
  and (pg_temp.profile(null, 'aigerim_kg') #>> '{counters,completed}')::int = 1
  and (pg_temp.profile(null, 'aigerim_kg') #>> '{counters,regions}')::int = 1, '2) a guest: one tour, one region');
select pg_temp.check(jsonb_array_length(pg_temp.profile(pg_temp.u(2), 'aigerim_kg') #> '{sections,completed,items}') = 2,
  '2) a friend: both');
select pg_temp.act_as(pg_temp.u(1));
select public.set_item_visibility('completed', 'c5600000-0000-0000-0000-000000000001', 'only_me');
select pg_temp.check(jsonb_array_length(pg_temp.profile(pg_temp.u(2), 'aigerim_kg') #> '{sections,completed,items}') = 1,
  '2) «only me»: a friend sees one');
select pg_temp.act_as(pg_temp.u(1));
select public.set_item_visibility('completed', 'c5600000-0000-0000-0000-000000000001', 'hidden');
select pg_temp.check((select (i ->> 'hidden')::boolean from jsonb_array_elements(public.get_traveller_profile('aigerim_kg')
    #> '{sections,completed,items}') i where i ->> 'ref_id' = 'c5600000-0000-0000-0000-000000000001')
  and (public.get_traveller_profile('aigerim_kg') #>> '{counters,completed}')::int = 1,
  '2) hidden: the owner sees it greyed, it does not count');
select public.save_profile_privacy(p_completed => 'friends');
select public.set_item_visibility('completed', 'c5600000-0000-0000-0000-000000000002', 'everyone');
select pg_temp.check(not (pg_temp.profile(null, 'aigerim_kg') -> 'sections' ? 'completed'),
  '2) a tour cannot be more open than its section');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.set_item_visibility('completed', 'c5600000-0000-0000-0000-000000000001', null) ->> 'visibility' = 'friends',
  '2) back to the section''s setting');
select pg_temp.check_error($$select public.set_item_visibility('completed', 'c5600000-0000-0000-0000-000000000004', 'hidden')$$,
  'not_found', '2) not someone else''s tour');
select pg_temp.check_error($$select public.set_item_visibility('completed', 'c5600000-0000-0000-0000-000000000002', 'public')$$,
  'privacy_invalid', '2) only known values');
select pg_temp.check_error($$select public.save_profile_privacy(p_reviews => 'hidden')$$,
  'privacy_invalid', '2) a section cannot be «hidden»');
-- Ahead: a stranger sees the month, not the day.
select pg_temp.check((pg_temp.profile(pg_temp.u(8), 'aigerim_kg') #> '{sections,upcoming,items,0,date}') = 'null'::jsonb
  and (pg_temp.profile(pg_temp.u(8), 'aigerim_kg') #>> '{sections,upcoming,items,0,month}') = to_char(pg_temp.today() + 10, 'YYYY-MM'),
  '2) ahead: a stranger sees the month only');
select pg_temp.act_as(pg_temp.u(1));
select public.save_profile_privacy(p_upcoming => 'friends');
-- «As others see it».
select pg_temp.check((public.get_traveller_profile('aigerim_kg', 'ru', true) ->> 'self')::boolean = false
  and (public.get_traveller_profile('aigerim_kg', 'ru', true) ->> 'preview')::boolean
  and public.get_traveller_profile('aigerim_kg', 'ru', true) -> 'sections' = pg_temp.profile(null, 'aigerim_kg') -> 'sections',
  '2) the owner''s preview is what a guest sees');
-- Paging and the friends list.
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(jsonb_array_length(public.get_traveller_section('aigerim_kg', 'completed') -> 'items') = 2
  and public.get_traveller_section('aigerim_kg', 'completed') -> 'next' = 'null'::jsonb, '2) a section page');
select pg_temp.check((select array_agg(i ->> 'username' order by i ->> 'username')
    from jsonb_array_elements(public.get_traveller_section('aigerim_kg', 'friends') -> 'items') i) = array['dana_trip', 'nurlan_t'],
  '2) the friends list');
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check((public.get_traveller_section('aigerim_kg', 'friends') ->> 'visible')::boolean = false,
  '2) … not to a stranger');

-- «You were on a tour together».
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((select array_agg(s ->> 'username') from jsonb_array_elements(public.friend_suggestions()) s) = array['timur_ala']
  and public.friend_suggestions() #>> '{0,tour,title}' = 'Тур A'
  and public.friend_suggestions() #>> '{0,month}' = to_char(pg_temp.today() - 58, 'YYYY-MM'),
  '2) suggestions: T was on A two days from A; K — not');
select pg_temp.check(pg_temp.clean(public.friend_suggestions()) and pg_temp.clean(public.my_friends()),
  '2) no contacts in suggestions and friends');

-- ---------- 3) 👍: set_tour_like as before, matches, «I'll go with you» ----------
select pg_temp.act_as_anon();
select pg_temp.check_error(format('select public.set_tour_like(%L)', pg_temp.t('A')), 'permission denied', '3) 👍: a guest cannot');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check_error(format('select public.set_tour_like(%L)', pg_temp.t('A')), 'like_auth_required', '3) 👍: a blocked account cannot');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check_error(format('select public.set_tour_like(%L)', pg_temp.t('A')), 'like_own_tour', '3) 👍: not one''s own tour');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error(format('select public.set_tour_like(%L)', pg_temp.t('C')), 'tour_not_found', '3) 👍: not a draft');

select pg_temp.act_as(pg_temp.u(2));
select public.complete_social_onboarding();
select pg_temp.check(public.set_tour_like(pg_temp.t('A')) = '{"liked": true, "likes": 1}'::jsonb, '3) N 👍 A: the same answer as before');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.set_tour_like(pg_temp.t('A')) = '{"liked": true, "likes": 2}'::jsonb, '3) A 👍 A too');
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.notes(pg_temp.u(1), 'wish_match') = 1 and pg_temp.notes(pg_temp.u(2), 'wish_match') = 1,
  '3) a match: both are told once');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.my_wish_matches(pg_temp.t('A')) -> 0 ->> 'username' = 'nurlan_t', '3) the sheet after 👍: «you and N both want it»');
select pg_temp.check(public.set_tour_like(pg_temp.t('A'), false) = '{"liked": false, "likes": 1}'::jsonb
  and public.set_tour_like(pg_temp.t('A')) = '{"liked": true, "likes": 2}'::jsonb, '3) 👍 off and on');
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.notes(pg_temp.u(1), 'wish_match') = 1 and pg_temp.notes(pg_temp.u(2), 'wish_match') = 1,
  '3) the same pair and tour: never again');
-- K (N's friend) has not seen the new profile: her 👍 are private — no match.
select pg_temp.act_as(pg_temp.u(9));
select public.set_tour_like(pg_temp.t('A'));
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.notes(pg_temp.u(2), 'wish_match') = 1 and pg_temp.notes(pg_temp.u(9), 'wish_match') = 0,
  '3) no match while a 👍 is private');
-- At most three a day: A has one; B with N and D — three; E with D — A is not told, D is.
select pg_temp.act_as(pg_temp.u(3));
select public.complete_social_onboarding();
select pg_temp.act_as(pg_temp.u(2));
select public.set_tour_like(pg_temp.t('B'));
select pg_temp.act_as(pg_temp.u(3));
select public.set_tour_like(pg_temp.t('B')), public.set_tour_like(pg_temp.t('E'));
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.notes(pg_temp.u(1), 'wish_match') = 3 and pg_temp.notes(pg_temp.u(3), 'wish_match') = 2
  and exists (select 1 from public.wish_match_log where tour_id = pg_temp.t('E')),
  '3) the fourth match of the day is skipped for A, D still gets hers');

-- «I'll go with you».
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.toggle_go_with(pg_temp.u(1), pg_temp.t('E')) = '{"on": true}'::jsonb, '3) N: «I''ll go with you» on A''s E');
select pg_temp.check((select (i ->> 'go_with')::boolean from jsonb_array_elements(
    public.get_traveller_profile('aigerim_kg') #> '{sections,wishlist,items}') i where i #>> '{tour,slug}' = 'cc-social-e'),
  '3) N sees it pressed');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((select i -> 'going_with' -> 0 ->> 'username' from jsonb_array_elements(
    public.get_traveller_profile('aigerim_kg') #> '{sections,wishlist,items}') i where i #>> '{tour,slug}' = 'cc-social-e') = 'nurlan_t',
  '3) A sees who goes with her');
select pg_temp.check((select count(*) from public.social_notifications where kind = 'go_with_you') = 1, '3) A is told');
select pg_temp.check((select i -> 'friends' -> 0 ->> 'username' from jsonb_array_elements(
    public.get_traveller_profile('aigerim_kg') #> '{sections,wishlist,items}') i where i #>> '{tour,slug}' = 'cc-social-b') = 'dana_trip'
  or (select i -> 'friends' -> 0 ->> 'username' from jsonb_array_elements(
    public.get_traveller_profile('aigerim_kg') #> '{sections,wishlist,items}') i where i #>> '{tour,slug}' = 'cc-social-b') = 'nurlan_t',
  '3) friends who want it too');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.toggle_go_with(pg_temp.u(1), pg_temp.t('E')) = '{"on": false}'::jsonb, '3) pressed again: taken back');
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.notes(pg_temp.u(1), 'go_with_you') = 1, '3) … silently');
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check_error(format('select public.toggle_go_with(%L, %L)', pg_temp.u(1), pg_temp.t('E')), 'not_found', '3) only a friend');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error(format('select public.toggle_go_with(%L, %L)', pg_temp.u(1), pg_temp.t('D')), 'not_found', '3) only a tour A wants');

-- Cards: friends who want the tour (their 👍 visible to me).
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((select (x ->> 'total')::int from jsonb_array_elements(public.friends_wanting(array[pg_temp.t('A'), pg_temp.t('B')])) x
    where x ->> 'tour_id' = pg_temp.t('B')::text) = 2
  and (select (x ->> 'total')::int from jsonb_array_elements(public.friends_wanting(array[pg_temp.t('A'), pg_temp.t('B')])) x
    where x ->> 'tour_id' = pg_temp.t('A')::text) = 1,
  '3) cards: B — N and D, A — N (not K: her 👍 are private)');
select pg_temp.check(pg_temp.clean(public.friends_wanting(array[pg_temp.t('A'), pg_temp.t('B')])), '3) no contacts on cards');
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check(public.friends_wanting(array[pg_temp.t('A'), pg_temp.t('B')]) = '[]'::jsonb, '3) no friends — nothing');

-- ---------- 4) group trips ----------
create function pg_temp.trip() returns uuid language sql stable as $$ select current_setting('cc.trip')::uuid $$;
create function pg_temp.code() returns text language sql stable as $$ select current_setting('cc.code') $$;
create function pg_temp.main() returns uuid language sql stable as $$ select current_setting('cc.main')::uuid $$;

select pg_temp.act_as(pg_temp.u(1));
select set_config('cc.trip', j ->> 'id', true), set_config('cc.code', j ->> 'code', true)
from (select public.create_group_trip(pg_temp.t('A'), pg_temp.today() + 20, null, 'Едем на Сон-Куль!') as j) x;
select pg_temp.check((select seats from public.group_trips where id = pg_temp.trip()) = 8
  and (select status from public.group_trips where id = pg_temp.trip()) = 'gathering'
  and pg_temp.code() ~ '^[a-f0-9]{20}$', '4) a trip: the tour''s maximum of seats, gathering, an unguessable code');
select pg_temp.check_error(format('select public.create_group_trip(%L, %L)', pg_temp.t('D'), pg_temp.today() + 20),
  'trip_invalid_seats', '4) not for a tour of one');
select pg_temp.check_error(format('select public.create_group_trip(%L, %L, 9)', pg_temp.t('A'), pg_temp.today() + 20),
  'trip_invalid_seats', '4) not more seats than the tour has');
select pg_temp.check_error(format('select public.create_group_trip(%L, %L)', pg_temp.t('C'), pg_temp.today() + 20),
  'tour_unavailable', '4) not a draft');
select pg_temp.check_error(format('select public.create_group_trip(%L, %L)', pg_temp.t('A'), pg_temp.today()),
  'booking_invalid_date', '4) the date: as for a request');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check_error(format('select public.create_group_trip(%L, %L)', pg_temp.t('A'), pg_temp.today() + 20),
  'own_tour_booking', '4) not on one''s own tour');

-- Invite friends only.
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error(format('select public.invite_to_trip(%L, array[%L]::uuid[])', pg_temp.trip(), pg_temp.u(8)),
  'trip_not_friend', '4) only friends can be invited');
select pg_temp.check(public.invite_to_trip(pg_temp.trip(), array[pg_temp.u(2)]) = 1, '4) N invited');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((public.social_badge_counts() ->> 'invites')::int = 1, '4) N: an invitation in the badge');
select pg_temp.check(public.get_group_trip(pg_temp.code()) ->> 'access' = 'full'
  and jsonb_array_length(public.get_group_trip(pg_temp.code()) -> 'members') = 2, '4) the invited one sees the trip');
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check(public.get_group_trip(pg_temp.code()) ->> 'access' = 'limited'
  and not (public.get_group_trip(pg_temp.code()) ? 'members') and not (public.get_group_trip(pg_temp.code()) ? 'desired_date')
  and public.get_group_trip(pg_temp.code()) #>> '{host,first_name}' = 'Айгерим'
  and not (public.get_group_trip(pg_temp.code()) -> 'host' ? 'username'),
  '4) a stranger: the tour and the host''s first name only');
select pg_temp.act_as_anon();
select pg_temp.check(public.get_group_trip(pg_temp.code()) ->> 'access' = 'limited', '4) a guest: the same');
select pg_temp.check_error($$select public.get_group_trip('0000000000000000000a')$$, 'not_found', '4) an unknown code');
select pg_temp.check(public.get_group_trip('') is null and public.get_group_trip(null) is null,
  '4) an empty code (the site asks whether the social layer is there): null, no error');
select pg_temp.check_error(format('select public.trip_link_join(%L)', pg_temp.code()), 'permission denied', '4) a guest cannot join');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.respond_trip(pg_temp.trip(), true) = '{"status": "joined"}'::jsonb, '4) N: «I''m in»');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error(format('select public.respond_trip(%L, true)', pg_temp.trip()), 'trip_not_member', '4) not invited');
-- The link: a friend of the host joins, a stranger asks.
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(public.trip_link_join(pg_temp.code()) ->> 'status' = 'joined', '4) the link: the host''s friend is in at once');
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check(public.trip_link_join(pg_temp.code()) ->> 'status' = 'requested', '4) the link: a stranger asks');
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.notes(pg_temp.u(1), 'trip_member_joined') = 2 and pg_temp.notes(pg_temp.u(1), 'trip_join_request') = 1,
  '4) the host is told: two joined, one asks');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error(format('select public.approve_trip_member(%L, %L, true)', pg_temp.trip(), pg_temp.u(8)),
  'trip_host_only', '4) only the host approves');
select pg_temp.check_error(format('select public.update_group_trip(%L, null, 6)', pg_temp.trip()), 'trip_host_only', '4) … edits');
select pg_temp.check_error(format($q$select public.send_trip_booking(%L, 'Н', '+996555000002')$q$, pg_temp.trip()),
  'trip_host_only', '4) … sends the request');
select pg_temp.check_error(format('select public.cancel_group_trip(%L)', pg_temp.trip()), 'trip_host_only', '4) … cancels');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.approve_trip_member(pg_temp.trip(), pg_temp.u(8), true) = '{"status": "joined"}'::jsonb, '4) T approved');
select pg_temp.check_error(format('select public.update_group_trip(%L, null, 3)', pg_temp.trip()), 'trip_full',
  '4) not fewer seats than taken');
select public.update_group_trip(pg_temp.trip(), null, 4);
select pg_temp.act_as(pg_temp.u(9));
select pg_temp.check(public.trip_link_join(pg_temp.code()) ->> 'status' = 'requested', '4) K asks');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error(format('select public.approve_trip_member(%L, %L, true)', pg_temp.trip(), pg_temp.u(9)), 'trip_full',
  '4) no seats left: trip_full');
select public.update_group_trip(pg_temp.trip(), null, 8);
select pg_temp.act_as(pg_temp.u(9));
select pg_temp.check(public.leave_trip(pg_temp.trip()) ->> 'status' = 'left', '4) K takes the request back');
select set_config('cc.small', public.create_group_trip(pg_temp.t('B'), pg_temp.today() + 15) ->> 'id', true);
select pg_temp.check_error(format($q$select public.send_trip_booking(%L, 'Каныкей', '+996555000009')$q$, current_setting('cc.small')),
  'trip_too_small', '4) one person is not a group');

-- One request for everyone.
select pg_temp.act_as(pg_temp.u(1));
select set_config('cc.main', x ->> 'booking_id', true), pg_temp.check(x ->> 'status' = 'requested', '4) the host sends the request')
from (select public.send_trip_booking(pg_temp.trip(), 'Айгерим', '+996555000001', 'social-1@social.kg', 'Нужны лошади') as x) y;
select pg_temp.check((select participants_count from public.bookings where id = pg_temp.main()) = 4
  and (select comment from public.bookings where id = pg_temp.main()) = E'Едем на Сон-Куль!\n\nНужны лошади'
  and (select tourist_id from public.bookings where id = pg_temp.main()) = pg_temp.u(1)
  and (select booking_id from public.group_trips where id = pg_temp.trip()) = pg_temp.main(),
  '4) one request: 4 people, the trip''s note first, the host''s contacts, linked to the trip');
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.notes(pg_temp.u(2), 'trip_booking_sent') = 1, '4) members are told');
select pg_temp.check((select data #>> '{group,people}' from public.booking_emails where booking_id = pg_temp.main() and kind = 'booking_new') = '4'
  and (select data -> 'group' -> 'names' from public.booking_emails where booking_id = pg_temp.main() and kind = 'booking_new')
    = '["Айгерим", "Нурлан", "Дана", "Тимур"]'::jsonb,
  '4) the organizer''s email: «группа друзей», 4 people and their first names');
-- The organizer: the group badge and first names, no members table.
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check((public.organizer_group_bookings() -> 0 -> 'names') = '["Айгерим", "Нурлан", "Дана", "Тимур"]'::jsonb
  and (public.organizer_group_bookings() -> 0 ->> 'people')::int = 4
  and (public.organizer_group_bookings() -> 0 ->> 'without_account')::int = 0,
  '4) the organizer: «Группа друзей · 4», first names');
select pg_temp.check(pg_temp.clean(public.organizer_group_bookings()), '4) … no contacts of the members');
select pg_temp.check((select count(*) from public.group_trip_members) = 0 and (select count(*) from public.group_trips) = 0,
  '4) the organizer cannot read the trips or their members');
-- Leaving before the organizer answers; the count follows while the request is new.
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check(public.leave_trip(pg_temp.trip()) = '{"status": "left", "asked": false}'::jsonb, '4) T leaves');
select pg_temp.act_as(pg_temp.u(1));
select public.send_trip_booking(pg_temp.trip(), 'Айгерим', '+996555000001');
select pg_temp.check((select participants_count from public.bookings where id = pg_temp.main()) = 3
  and (select count(*) from public.bookings where group_trip_id = pg_temp.trip()) = 1,
  '4) sent again while new: the same request, 3 people');
-- The organizer accepts: the trip follows.
select pg_temp.act_as(pg_temp.u(6));
select public.change_booking_status(pg_temp.main(), 'accepted');
select pg_temp.act_as_system();
select pg_temp.check((select status from public.group_trips where id = pg_temp.trip()) = 'accepted'
  and (select count(*) from public.social_notifications where recipient_id = pg_temp.u(2) and kind = 'trip_status'
    and data ->> 'status' = 'accepted') = 1, '4) accepted: the trip too, members are told');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.leave_trip(pg_temp.trip()) = '{"status": "joined", "asked": true}'::jsonb,
  '4) after «accepted» leaving only asks the host');
-- Joined after «accepted»: an addition for the extra seats.
select pg_temp.act_as(pg_temp.u(3));
select public.set_trip_seats(pg_temp.trip(), 2);
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((public.get_group_trip(pg_temp.code()) #>> '{booking,can_update}')::boolean, '4) the host sees «update the request»');
select public.send_trip_booking(pg_temp.trip(), 'Айгерим', '+996555000001');
select pg_temp.check((select participants_count from public.bookings where group_trip_id = pg_temp.trip() and comment = 'Дополнение к группе') = 1,
  '4) an addition for one more seat');
select pg_temp.check_error(format($q$select public.send_trip_booking(%L, 'Айгерим', '+996555000001')$q$, pg_temp.trip()),
  'trip_nothing_to_send', '4) nothing more to send');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check((select (x ->> 'supplement')::boolean from jsonb_array_elements(public.organizer_group_bookings()) x
    where x ->> 'booking_id' <> pg_temp.main()::text), '4) the organizer sees the addition as part of the group');
-- Done: the members get the tour in «done» and may review it.
select pg_temp.act_as_system();
update public.bookings set desired_date = pg_temp.today() where group_trip_id = pg_temp.trip();
update public.group_trips set desired_date = pg_temp.today() where id = pg_temp.trip();
select pg_temp.act_as(pg_temp.u(6));
select public.change_booking_status(pg_temp.main(), 'completed');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select status from public.group_trips where id = pg_temp.trip()) = 'completed', '4) completed: the trip too');
select pg_temp.check(exists (select 1 from jsonb_array_elements(public.get_traveller_profile('nurlan_t') #> '{sections,completed,items}') i
    where i ->> 'src' = 'trip' and i ->> 'ref_id' = pg_temp.trip()::text), '4) N has the tour in «done»');
select pg_temp.check(public.create_review(pg_temp.main(), 5, 'Прекрасная поездка с друзьями на Сон-Куль!') is not null,
  '4) N reviews the trip');
select pg_temp.check_error(format($q$select public.create_review(%L, 4, 'Ещё один отзыв на ту же поездку, но нельзя')$q$, pg_temp.main()),
  'review_duplicate', '4) one review per person');
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check_error(format($q$select public.create_review(%L, 4, 'Я вышел из поездки, но хочу написать отзыв')$q$, pg_temp.main()),
  'review_booking_not_found', '4) not the one who left');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.create_review(pg_temp.main(), 5, 'Собрала друзей и съездили отлично, спасибо!') is not null,
  '4) the host reviews it too');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.get_traveller_profile('aigerim_kg') #> '{sections,completed,items}') i
    where i ->> 'ref_id' = (select id::text from public.bookings where comment = 'Дополнение к группе')),
  '4) the addition is not a tour of its own');

-- «I want to join you» on a friend's tour ahead (a request without a trip).
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check_error(format($q$select public.want_to_join(%L, 'booking', 'c5600000-0000-0000-0000-000000000003')$q$, pg_temp.u(1)),
  'not_found', '4) «I want to join you»: not for a stranger who cannot see it');
select pg_temp.act_as(pg_temp.u(2));
select set_config('cc.join', public.want_to_join(pg_temp.u(1), 'booking', 'c5600000-0000-0000-0000-000000000003') ->> 'trip_id', true);
select pg_temp.check((select status from public.group_trip_members where trip_id = current_setting('cc.join')::uuid
    and user_id = pg_temp.u(2)) = 'requested'
  and (select count(*) from public.group_trip_members where trip_id = current_setting('cc.join')::uuid) = 1
  and not exists (select 1 from public.group_trips where id = current_setting('cc.join')::uuid),
  '4) N asked: N reads only their own row, not the trip yet');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((select status from public.group_trips where id = current_setting('cc.join')::uuid) = 'accepted'
  and (select booking_id from public.group_trips where id = current_setting('cc.join')::uuid) = 'c5600000-0000-0000-0000-000000000003',
  '4) A''s request became a trip, with A''s status');
select pg_temp.check(public.approve_trip_member(current_setting('cc.join')::uuid, pg_temp.u(2), true) ->> 'status' = 'joined',
  '4) A takes N: N is in');

-- Cancel: the trip''s request is cancelled with it.
select pg_temp.act_as(pg_temp.u(3));
select set_config('cc.cancel', public.create_group_trip(pg_temp.t('B'), pg_temp.today() + 12, 2) ->> 'id', true);
select public.set_trip_seats(current_setting('cc.cancel')::uuid, 2);
select public.send_trip_booking(current_setting('cc.cancel')::uuid, 'Дана', '+996555000003');
select pg_temp.check_error(format('select public.cancel_group_trip(%L)', current_setting('cc.cancel')), 'booking_reason_required',
  '4) cancel with a request: a reason');
select public.cancel_group_trip(current_setting('cc.cancel')::uuid, 'Не получилось');
select pg_temp.check((select status from public.bookings where group_trip_id = current_setting('cc.cancel')::uuid) = 'cancelled'
  and (select status from public.group_trips where id = current_setting('cc.cancel')::uuid) = 'cancelled',
  '4) cancelled: the trip and its request');
select pg_temp.check_error(format($q$select public.send_trip_booking(%L, 'Дана', '+996555000003')$q$, current_setting('cc.cancel')),
  'trip_not_open', '4) a cancelled trip takes nothing');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.clean(public.my_group_trips()) and pg_temp.clean(public.get_group_trip(pg_temp.code())),
  '4) no contacts in trips');

-- ---------- 5) the feed ----------
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(exists (select 1 from jsonb_array_elements(public.friends_feed() -> 'items') e
    where e ->> 'kind' = 'review' and e #>> '{actor,username}' = 'aigerim_kg'), '5) N''s feed: A left a review');
select pg_temp.check(exists (select 1 from jsonb_array_elements(public.friends_feed() -> 'items') e
    where e ->> 'kind' = 'wish' and e #>> '{actor,username}' = 'aigerim_kg' and (e ->> 'count')::int >= 2),
  '5) … A wants several tours (one event a day)');
select pg_temp.check(pg_temp.clean(public.friends_feed()), '5) no contacts in the feed');
select pg_temp.act_as(pg_temp.u(1));
select public.save_profile_privacy(p_reviews => 'only_me', p_wishlist => 'only_me');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.friends_feed() -> 'items') e
    where e ->> 'kind' in ('review', 'wish') and e #>> '{actor,username}' = 'aigerim_kg'),
  '5) the current privacy applies to old events');
select pg_temp.act_as(pg_temp.u(1));
select public.save_profile_privacy(p_reviews => 'everyone', p_wishlist => 'friends');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(exists (select 1 from jsonb_array_elements(public.friends_feed() -> 'items') e
    where e ->> 'kind' = 'completed' and e #>> '{actor,username}' = 'nurlan_t'), '5) A''s feed: N went on the trip');
-- K is N's friend, not A's: «A and N are friends» is not hers to see (A's friends list: friends only).
select pg_temp.act_as(pg_temp.u(9));
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.friends_feed() -> 'items') e
    where e ->> 'kind' = 'friends' and (e #>> '{other,username}' = 'aigerim_kg' or e #>> '{actor,username}' = 'aigerim_kg')),
  '5) «became friends»: only when both friend lists are visible');
-- 90 days.
select pg_temp.act_as_system();
update public.social_events set created_at = now() - interval '91 days' where actor_id = pg_temp.u(1) and kind = 'review';
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.friends_feed() -> 'items') e where e ->> 'kind' = 'review'
    and e #>> '{actor,username}' = 'aigerim_kg'), '5) only the last 90 days');
select pg_temp.check_error('select count(*) from public.social_events', 'permission denied', '5) nobody reads the events table');
-- Blocked account: gone from friends, feeds and trips.
select pg_temp.act_as_system();
update public.profiles set status = 'blocked' where id = pg_temp.u(3);
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.my_friends()) f where f ->> 'username' = 'dana_trip')
  and not exists (select 1 from jsonb_array_elements(public.get_group_trip(pg_temp.code()) -> 'members') m where m ->> 'username' = 'dana_trip')
  and not exists (select 1 from jsonb_array_elements(public.friends_feed() -> 'items') e where e #>> '{actor,username}' = 'dana_trip'),
  '5) a blocked account disappears from friends, trips and the feed');
select pg_temp.act_as_anon();
select pg_temp.check_error($$select public.get_traveller_profile('dana_trip')$$, 'not_found', '5) … and its profile');
select pg_temp.act_as_system();
update public.profiles set status = 'active' where id = pg_temp.u(3);

-- «У друзей» on the home page.
select pg_temp.act_as(pg_temp.u(2));
select set_config('cc.home', public.create_group_trip(pg_temp.t('E'), pg_temp.today() + 25) ->> 'id', true);
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.home_social_strip() #>> '{trip,id}' = current_setting('cc.home')
  and jsonb_array_length(public.home_social_strip() -> 'events') <= 2, '5) home: N''s open trip and at most two events');
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check(public.home_social_strip() = '{"trip": null, "events": []}'::jsonb, '5) home: no friends — nothing');

-- ---------- 6) notifications ----------
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select count(*) from public.social_notifications where recipient_id <> pg_temp.u(2)) = 0
  and (select count(*) from public.social_notifications) > 0, '6) a person reads only their own notifications');
select pg_temp.check_error(format($q$update public.social_notifications set read_at = now() where recipient_id = %L$q$, pg_temp.u(2)),
  'permission denied', '6) nobody writes them directly');
select pg_temp.check(pg_temp.clean(public.my_notifications()), '6) no contacts in notifications');
select pg_temp.check(public.mark_notifications_read() > 0, '6) «read all»');
select pg_temp.check((public.social_badge_counts() ->> 'unread')::int = 0, '6) … nothing unread');
-- Telegram: friend requests and trips, if the bot can write and the switch is on.
select pg_temp.act_as_system();
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values (pg_temp.u(9), 900009, 900009, true);
select pg_temp.act_as(pg_temp.u(9));
select pg_temp.check((public.my_telegram_status() ->> 'notify_social')::boolean, '6) «Друзья и поездки в Telegram»: on by default');
select pg_temp.act_as(pg_temp.u(1));
select public.send_friend_request(pg_temp.u(9));
select pg_temp.act_as_system();
select pg_temp.check((select count(*) from public.telegram_social_notifications where user_id = pg_temp.u(9)
    and kind = 'friend_request' and data ->> 'actor_name' = 'Айгерим') = 1, '6) a friend request goes to Telegram');
select pg_temp.check(not exists (select 1 from public.telegram_notifications where user_id = pg_temp.u(9))
  and jsonb_array_length(public.telegram_notifications_claim(50, true)) = 0,
  '6) … in its own queue: the common one (and an old telegram-notify) never sees it');
select pg_temp.check(not exists (select 1 from pg_proc where proname = 'telegram_notifications_claim' and prosrc like '%friend_request%')
  and pg_get_constraintdef((select oid from pg_constraint where conname = 'telegram_notifications_kind_check')) not like '%friend_request%',
  '6) the common queue, its kinds and its claim are not touched');
select set_config('cc.tg', coalesce((select j ->> 'id' from jsonb_array_elements(public.telegram_social_claim(50)) j
    where j ->> 'kind' = 'friend_request' and (j ->> 'social')::boolean), ''), false);
select pg_temp.check(current_setting('cc.tg') <> '', '6) telegram_social_claim hands it out, marked social');
select pg_temp.check(jsonb_array_length(public.telegram_social_claim(50)) = 0, '6) … once');
select public.telegram_social_mark(current_setting('cc.tg')::uuid, false, '429 Too Many Requests');
select pg_temp.check((select status from public.telegram_social_notifications where id = current_setting('cc.tg')::uuid) = 'pending'
  and jsonb_array_length(public.telegram_social_claim(50)) = 1, '6) a failure goes back to the queue and is claimed again');
select public.telegram_social_mark(current_setting('cc.tg')::uuid, true, null, 4242);
select pg_temp.check((select status || ':' || telegram_message_id from public.telegram_social_notifications
    where id = current_setting('cc.tg')::uuid) = 'sent:4242', '6) sent: telegram_social_mark');
select pg_temp.act_as(pg_temp.u(9));
select public.set_telegram_social_notifications(false);
select public.respond_friend_request(pg_temp.u(1), false);
select pg_temp.act_as(pg_temp.u(2));
select public.invite_to_trip(current_setting('cc.home')::uuid, array[pg_temp.u(9)]);
select pg_temp.act_as_system();
select pg_temp.check(not exists (select 1 from public.telegram_social_notifications where user_id = pg_temp.u(9) and kind = 'trip_invite')
  and pg_temp.notes(pg_temp.u(9), 'trip_invite') = 1, '6) switched off: in the app only');

-- ---------- 7) a blocked account calls none of the writes ----------
select pg_temp.act_as(pg_temp.u(5));
do $$
declare
  _sql text;
begin
  foreach _sql in array array[
    'select public.send_friend_request(null)', 'select public.respond_friend_request(null, true)',
    'select public.cancel_friend_request(null)', 'select public.remove_friend(null)', 'select public.block_user(null)',
    'select public.unblock_user(null)', 'select public.save_profile_privacy()', 'select public.complete_social_onboarding()',
    'select public.set_item_visibility(null, null, null)', 'select public.report_profile(null, null)',
    'select public.toggle_go_with(null, null)', 'select public.create_group_trip(null)',
    'select public.update_group_trip(null)', 'select public.invite_to_trip(null, null)', 'select public.trip_link_join(null)',
    'select public.want_to_join(null, null, null)', 'select public.respond_trip(null, true)',
    'select public.set_trip_seats(null, 1)', 'select public.approve_trip_member(null, null, true)',
    'select public.remove_trip_member(null, null)', 'select public.leave_trip(null)',
    'select public.send_trip_booking(null, null, null)', 'select public.cancel_group_trip(null)',
    'select public.mark_notifications_read()', 'select public.set_telegram_social_notifications(true)',
    'select public.save_my_profile(''Блок'', ''Блокович'', ''blocked_kg'')']
  loop
    perform pg_temp.check_error(_sql, 'account_blocked', '7) blocked: ' || _sql);
  end loop;
end $$;

-- ---------- 8) a guest: only the profile and the trip page ----------
select pg_temp.act_as_system();
select pg_temp.check((
    select array_agg(p.proname::text order by p.proname)
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('send_friend_request', 'respond_friend_request', 'cancel_friend_request', 'remove_friend',
        'block_user', 'unblock_user', 'my_friends', 'my_friend_requests', 'friend_suggestions', 'search_travellers',
        'my_blocked_users', 'save_profile_privacy', 'complete_social_onboarding', 'set_item_visibility',
        'get_traveller_profile', 'get_traveller_section', 'report_profile', 'staff_profile_reports',
        'staff_resolve_profile_report', 'toggle_go_with', 'my_wish_matches', 'friends_wanting', 'home_social_strip',
        'create_group_trip', 'update_group_trip', 'invite_to_trip', 'trip_link_join', 'want_to_join', 'respond_trip',
        'set_trip_seats', 'approve_trip_member', 'remove_trip_member', 'leave_trip', 'send_trip_booking',
        'cancel_group_trip', 'get_group_trip', 'my_group_trips', 'organizer_group_bookings', 'friends_feed',
        'my_notifications', 'mark_notifications_read', 'social_badge_counts', 'set_telegram_social_notifications',
        'can_see', '_create_booking', '_social_notify', '_person', '_social_tour', '_my_trip_status',
        'telegram_social_claim', 'telegram_social_mark')
      and has_function_privilege('anon', p.oid, 'execute')) = array['get_group_trip', 'get_traveller_profile'],
  '8) a guest may call only get_traveller_profile and get_group_trip');
select pg_temp.check(not has_function_privilege('authenticated', 'public.can_see(uuid, uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public._social_notify(uuid, text, uuid, uuid, uuid, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.telegram_social_claim(integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.telegram_social_mark(uuid, boolean, text, bigint, boolean)', 'execute')
  and not has_table_privilege('authenticated', 'public.telegram_social_notifications', 'select'),
  '8) the helpers are not callable from the site');
select pg_temp.check(not has_table_privilege('anon', 'public.friendships', 'select')
  and not has_table_privilege('authenticated', 'public.social_events', 'select')
  and not has_table_privilege('authenticated', 'public.wish_intents', 'select')
  and not has_table_privilege('authenticated', 'public.group_trips', 'insert'),
  '8) the tables: reads only where stated, writes only by functions');
select pg_temp.check(not has_table_privilege('anon', 'public.profiles', 'select'), '8) profiles: still no grant to a guest');

-- ---------- 9) reports ----------
select pg_temp.act_as(pg_temp.u(8));
select public.report_profile('aigerim_kg', 'spam');
select pg_temp.check_error($$select public.report_profile('aigerim_kg', 'spam')$$, 'profile_report_duplicate', '9) one open report per person');
select pg_temp.check_error($$select public.report_profile('aigerim_kg', 'other')$$, 'report_comment_required', '9) «other»: a comment');
select pg_temp.check_error($$select public.staff_profile_reports()$$, 'moderator_only', '9) a traveller does not read reports');
select pg_temp.act_as_system();
update public.profiles set is_admin = true where id = pg_temp.u(7);
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check(public.staff_profile_reports() -> 0 #>> '{target,username}' = 'aigerim_kg', '9) staff see the report in /admin/users');
select public.staff_resolve_profile_report((public.staff_profile_reports() -> 0 ->> 'id')::uuid);
select pg_temp.check(public.staff_profile_reports() = '[]'::jsonb, '9) resolved');

-- ---------- 10) what the review found: no leaks around trips, blocks and friends ----------
-- Свои люди, чтобы не зависеть от разделов выше: 1 Хост, 2 Фарид (друг Хоста),
-- 3 Сергей (друг Фарида, Хосту чужой), 4 без ника, 5 Бека (друг Фарида).
create function pg_temp.v(_n integer) returns uuid language sql immutable as $$
  select ('c5f00000-0000-0000-0000-0000000000a' || _n)::uuid
$$;
create function pg_temp.pv_trip() returns uuid language sql stable as $$
  select (current_setting('cc.pv')::jsonb ->> 'id')::uuid
$$;
create function pg_temp.pv_code() returns text language sql stable as $$
  select current_setting('cc.pv')::jsonb ->> 'code'
$$;
select pg_temp.act_as_system();
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.v(x.n), 'pv-' || x.n || '@social.kg', jsonb_build_object('name', x.name), now()
from (values (1, 'Хост Хостов'), (2, 'Фарид Другов'), (3, 'Сергей Чужов'), (4, 'Скрытый Человек'),
  (5, 'Бека Блокин')) x(n, name);
update public.profiles p set username = x.username, first_name = split_part(p.name, ' ', 1),
  last_name = split_part(p.name, ' ', 2), social_onboarded_at = now()
from (values (1, 'pv_host'), (2, 'pv_friend'), (3, 'pv_stranger'), (4, null), (5, 'pv_blocker')) x(n, username)
where p.id = pg_temp.v(x.n);
insert into public.friendships (user_low, user_high, requested_by, status, accepted_at)
select least(pg_temp.v(x.a), pg_temp.v(x.b)), greatest(pg_temp.v(x.a), pg_temp.v(x.b)), pg_temp.v(x.a), 'accepted', now()
from (values (1, 2), (2, 3), (2, 5)) x(a, b);
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, participants_count, status)
values
  ('c5f10000-0000-0000-0000-000000000001', pg_temp.t('B'), pg_temp.v(1), 'Хост', '+996555000101', pg_temp.today() + 15, 1, 'new'),
  ('c5f10000-0000-0000-0000-000000000002', pg_temp.t('A'), pg_temp.v(1), 'Хост', '+996555000101', pg_temp.today() + 16, 1, 'new');

select pg_temp.act_as(pg_temp.v(1));
select set_config('cc.pv', public.create_group_trip(pg_temp.t('E'), pg_temp.today() + 20)::text, false);
select public.save_profile_privacy(p_upcoming := 'everyone');
select public.set_item_visibility('upcoming', 'c5f10000-0000-0000-0000-000000000001', 'friends');

-- my_group_trips: who only asked to join a stranger's trip sees what get_group_trip shows them.
select pg_temp.act_as(pg_temp.v(3));
select pg_temp.check(public.trip_link_join(pg_temp.pv_code()) ->> 'status' = 'requested', '10) a stranger asks to join by the link');
select pg_temp.check((
    select jsonb_array_length(x -> 'members') = 0 and x -> 'seats' = 'null'::jsonb and x -> 'taken' = 'null'::jsonb
      and x -> 'desired_date' = 'null'::jsonb and not (x -> 'host' ? 'username') and x #>> '{host,first_name}' = 'Хост'
    from jsonb_array_elements(public.my_group_trips()) x where (x ->> 'id')::uuid = pg_temp.pv_trip()),
  '10) my_group_trips for who only asked: the limited view, as in get_group_trip');
-- «Хочу с вами» — only to a friend, even on an item open to everyone.
select pg_temp.check_error($$select public.want_to_join(pg_temp.v(1), 'booking', 'c5f10000-0000-0000-0000-000000000002')$$,
  'not_found', '10) «Хочу с вами» from a stranger: refused');

-- The member rows: everyone reads only their own.
select pg_temp.act_as(pg_temp.v(2));
select pg_temp.check(public.trip_link_join(pg_temp.pv_code()) ->> 'status' = 'joined', '10) the host''s friend joins directly');
select pg_temp.check((select count(*) from public.group_trip_members where trip_id = pg_temp.pv_trip()) = 1,
  '10) a member reads only their own row of group_trip_members');

-- A trip made from a booking keeps that item's own visibility.
select set_config('cc.pv2', public.want_to_join(pg_temp.v(1), 'booking', 'c5f10000-0000-0000-0000-000000000001')::text, false);
select pg_temp.act_as_system();
select pg_temp.check((select visibility from public.profile_item_visibility where user_id = pg_temp.v(1) and kind = 'upcoming'
    and ref_id = (current_setting('cc.pv2')::jsonb ->> 'trip_id')::uuid) = 'friends',
  '10) «Хочу с вами» turns the booking into a trip: the item stays «Друзья»');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(pg_temp.profile(null, 'pv_host') #> '{sections,upcoming,items}') i
    where i #>> '{tour,id}' = pg_temp.t('B')::text)
  and exists (select 1 from jsonb_array_elements(pg_temp.profile(null, 'pv_host') #> '{sections,upcoming,items}') i
    where i #>> '{tour,id}' = pg_temp.t('A')::text),
  '10) … so a guest still does not see it in «Скоро еду» (the open booking they do)');

-- «Хочу поехать»: the host's open trip only if that «Скоро еду» item is visible.
select pg_temp.act_as(pg_temp.v(1));
select public.set_tour_like(pg_temp.t('E'), true);
select pg_temp.check((select i #>> '{owner_trip,code}' from jsonb_array_elements(pg_temp.profile(pg_temp.v(2), 'pv_host') #> '{sections,wishlist,items}') i
    where i #>> '{tour,id}' = pg_temp.t('E')::text) = pg_temp.pv_code(), '10) a friend sees the host''s open trip on a 👍 tour');
select pg_temp.act_as(pg_temp.v(1));
select public.set_item_visibility('upcoming', pg_temp.pv_trip(), 'only_me');
select pg_temp.check((select i -> 'owner_trip' from jsonb_array_elements(pg_temp.profile(pg_temp.v(2), 'pv_host') #> '{sections,wishlist,items}') i
    where i #>> '{tour,id}' = pg_temp.t('E')::text) = 'null'::jsonb,
  '10) … not once that trip is «Только я» in «Скоро еду»');

-- «Скоро еду» of a member: nothing about a host who blocked the viewer; a guest gets the first name only.
select pg_temp.act_as(pg_temp.v(1));
select public.block_user(pg_temp.v(5));
select pg_temp.check(not exists (select 1 from pg_temp.strings(pg_temp.profile(pg_temp.v(5), 'pv_friend') -> 'sections') s
    where s in ('pv_host', 'Хост Хостов', 'Хост', pg_temp.pv_code())),
  '10) the blocked one sees a friend''s trip without the host who blocked them');
select pg_temp.act_as(pg_temp.v(2));
select public.save_profile_privacy(p_upcoming := 'everyone');
select pg_temp.check((select not (i #> '{trip,host}' ? 'username') and i #>> '{trip,host,first_name}' = 'Хост'
      and i #> '{trip,code}' = 'null'::jsonb
    from jsonb_array_elements(pg_temp.profile(null, 'pv_friend') #> '{sections,upcoming,items}') i
    where i ->> 'src' = 'trip' and (i ->> 'ref_id')::uuid = pg_temp.pv_trip()),
  '10) a guest sees the trip''s host by first name only, no code');

-- The block list is not a lookup of people by id.
select pg_temp.act_as(pg_temp.v(1));
select public.block_user(pg_temp.v(4));
select pg_temp.check((select x ->> 'name' = 'Скрытый' and not (x ? 'username')
    from jsonb_array_elements(public.my_blocked_users()) x where (x ->> 'id')::uuid = pg_temp.v(4)),
  '10) blocking someone without a public profile shows the first name only');

-- Mutual friends follow the other's «Список друзей».
select public.save_profile_privacy(p_friends_list := 'only_me');
select pg_temp.check(pg_temp.profile(pg_temp.v(3), 'pv_host') -> 'mutual' = 'null'::jsonb,
  '10) no mutual friends count when the friends list is hidden');
select pg_temp.act_as(pg_temp.v(1));
select public.save_profile_privacy(p_friends_list := 'everyone');
select pg_temp.check((pg_temp.profile(pg_temp.v(3), 'pv_host') ->> 'mutual')::int = 1,
  '10) … and one when it is open');

-- ---------- 11) what the review found: seats, additions, reviews ----------
-- 1 Ая (собирает), 2 Бек и 3 Вика — её друзья, 4 Гуля с заявкой на пятерых.
create function pg_temp.w(_n integer) returns uuid language sql immutable as $$
  select ('c5f20000-0000-0000-0000-0000000000b' || _n)::uuid
$$;
create function pg_temp.w_trip() returns uuid language sql stable as $$
  select (current_setting('cc.w')::jsonb ->> 'id')::uuid
$$;
create function pg_temp.w_code() returns text language sql stable as $$
  select current_setting('cc.w')::jsonb ->> 'code'
$$;
select pg_temp.act_as_system();
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.w(x.n), 'w-' || x.n || '@social.kg', jsonb_build_object('name', x.name), now()
from (values (1, 'Ая Первая'), (2, 'Бек Второй'), (3, 'Вика Третья'), (4, 'Гуля Четвёртая')) x(n, name);
update public.profiles p set username = 'w_user_' || x.n, first_name = split_part(p.name, ' ', 1),
  last_name = split_part(p.name, ' ', 2), social_onboarded_at = now()
from (values (1), (2), (3), (4)) x(n) where p.id = pg_temp.w(x.n);
insert into public.friendships (user_low, user_high, requested_by, status, accepted_at)
select least(pg_temp.w(1), pg_temp.w(x.b)), greatest(pg_temp.w(1), pg_temp.w(x.b)), pg_temp.w(1), 'accepted', now()
from (values (2), (3)) x(b);
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, participants_count, status)
values
  ('c5f30000-0000-0000-0000-000000000001', pg_temp.t('E'), pg_temp.w(1), 'Ая', '+996555000201', pg_temp.today() + 12, 6, 'new'),
  ('c5f30000-0000-0000-0000-000000000002', pg_temp.t('E'), pg_temp.w(4), 'Гуля', '+996555000204', pg_temp.today() + 13, 5, 'new');

-- A trip from a booking for six: the host comes with all six, not four.
select pg_temp.act_as(pg_temp.w(4));
select pg_temp.check_error($$select public.create_group_trip(pg_temp.t('E'), null, 4, null, 'c5f30000-0000-0000-0000-000000000002')$$,
  'trip_invalid_seats', '11) a trip from a booking for five cannot have four seats');
select pg_temp.act_as(pg_temp.w(1));
select set_config('cc.w', public.create_group_trip(pg_temp.t('E'), null, null, null, 'c5f30000-0000-0000-0000-000000000001')::text, false);
select pg_temp.check((public.get_group_trip(pg_temp.w_code()) ->> 'taken')::int = 6
  and (public.get_group_trip(pg_temp.w_code()) #>> '{booking,people}')::int = 6,
  '11) a trip from a booking for six: six taken, as in the booking');
select pg_temp.act_as(pg_temp.w(2));
select public.trip_link_join(pg_temp.w_code());
select pg_temp.act_as(pg_temp.w(1));
select public.send_trip_booking(pg_temp.w_trip(), 'Ая', '+996555000201');
select pg_temp.check((select participants_count from public.bookings where id = 'c5f30000-0000-0000-0000-000000000001') = 7,
  '11) «Обновить заявку» with a friend in: seven, not two');

-- Accepted; Вика joins and goes in an addition; the organizer rejects the addition.
select pg_temp.act_as(pg_temp.u(6));
select public.change_booking_status('c5f30000-0000-0000-0000-000000000001', 'accepted');
select pg_temp.act_as(pg_temp.w(3));
select public.trip_link_join(pg_temp.w_code());
select pg_temp.act_as(pg_temp.w(1));
select public.send_trip_booking(pg_temp.w_trip(), 'Ая', '+996555000201');
select pg_temp.act_as_system();
select set_config('cc.w_add', (select id::text from public.bookings where group_trip_id = pg_temp.w_trip()
  and id <> 'c5f30000-0000-0000-0000-000000000001'), false);
select pg_temp.check(public._booking_group('c5f30000-0000-0000-0000-000000000001') = jsonb_build_object(
    'people', 7, 'names', '["Ая", "Бек"]'::jsonb, 'without_account', 5, 'supplement', false)
  and public._booking_group(current_setting('cc.w_add')::uuid) = jsonb_build_object(
    'people', 1, 'names', '["Вика"]'::jsonb, 'without_account', 0, 'supplement', true),
  '11) the organizer: each request names the people it carries');
select pg_temp.act_as(pg_temp.u(6));
select public.change_booking_status(current_setting('cc.w_add')::uuid, 'rejected', 'Мест больше нет');
select pg_temp.act_as_system();
select pg_temp.check((select covered_by from public.group_trip_members where trip_id = pg_temp.w_trip() and user_id = pg_temp.w(3)) is null,
  '11) a rejected addition carries nobody');

-- The tour took place: «Пройденные» and a review for who went, not for Вика; no review on an addition.
update public.bookings set desired_date = pg_temp.today() where group_trip_id = pg_temp.w_trip();
update public.group_trips set desired_date = pg_temp.today() where id = pg_temp.w_trip();
select pg_temp.act_as(pg_temp.u(6));
select public.change_booking_status('c5f30000-0000-0000-0000-000000000001', 'completed');
select pg_temp.act_as(pg_temp.w(2));
select pg_temp.check(exists (select 1 from jsonb_array_elements(pg_temp.profile(pg_temp.w(2), 'w_user_2') #> '{sections,completed,items}') i
    where i ->> 'src' = 'trip'), '11) Бек went: the trip is in his «Пройденные»');
select pg_temp.act_as(pg_temp.w(2));
select pg_temp.check(public.create_review('c5f30000-0000-0000-0000-000000000001', 5, 'Отличная поездка, всем советую, было здорово!') is not null,
  '11) … and he reviews it');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(pg_temp.profile(pg_temp.w(3), 'w_user_3') #> '{sections,completed,items}') i
    where i ->> 'src' = 'trip'), '11) Вика was refused: no «Пройденные»');
select pg_temp.act_as(pg_temp.w(3));
select pg_temp.check_error($$select public.create_review('c5f30000-0000-0000-0000-000000000001', 5, 'Отличная поездка, всем советую, было здорово!')$$,
  'review_booking_not_found', '11) … and no review');
select pg_temp.act_as(pg_temp.w(1));
select pg_temp.check_error(format($q$select public.create_review(%L, 5, 'Отзыв ещё раз к той же поездке, но к дополнению.')$q$,
    current_setting('cc.w_add')), 'review_booking_not_found', '11) the host: no review on «Дополнение к группе»');

-- The main request closes: its open addition is cancelled too (the organizer, and the host's «Отменить поездку»).
select pg_temp.act_as(pg_temp.w(1));
select set_config('cc.w2', public.create_group_trip(pg_temp.t('A'), pg_temp.today() + 30)::text, false);
select pg_temp.act_as(pg_temp.w(2));
select public.trip_link_join(current_setting('cc.w2')::jsonb ->> 'code');
select pg_temp.act_as(pg_temp.w(1));
select set_config('cc.w2_main', public.send_trip_booking((current_setting('cc.w2')::jsonb ->> 'id')::uuid, 'Ая', '+996555000201') ->> 'booking_id', false);
select pg_temp.act_as(pg_temp.u(6));
select public.change_booking_status(current_setting('cc.w2_main')::uuid, 'accepted');
select pg_temp.act_as(pg_temp.w(3));
select public.trip_link_join(current_setting('cc.w2')::jsonb ->> 'code');
select pg_temp.act_as(pg_temp.w(1));
select set_config('cc.w2_add', public.send_trip_booking((current_setting('cc.w2')::jsonb ->> 'id')::uuid, 'Ая', '+996555000201') ->> 'booking_id', false);
select pg_temp.act_as(pg_temp.u(6));
select public.change_booking_status(current_setting('cc.w2_main')::uuid, 'cancelled', 'Тур отменён из-за погоды');
select pg_temp.act_as_system();
select pg_temp.check((select status from public.bookings where id = current_setting('cc.w2_add')::uuid) = 'cancelled'
  and (select status from public.group_trips where id = (current_setting('cc.w2')::jsonb ->> 'id')::uuid) = 'cancelled',
  '11) the organizer cancels the main request: the open addition is cancelled too');

select pg_temp.act_as(pg_temp.w(1));
select set_config('cc.w3', public.create_group_trip(pg_temp.t('B'), pg_temp.today() + 31)::text, false);
select pg_temp.act_as(pg_temp.w(2));
select public.trip_link_join(current_setting('cc.w3')::jsonb ->> 'code');
select pg_temp.act_as(pg_temp.w(1));
select set_config('cc.w3_main', public.send_trip_booking((current_setting('cc.w3')::jsonb ->> 'id')::uuid, 'Ая', '+996555000201') ->> 'booking_id', false);
select pg_temp.act_as(pg_temp.u(6));
select public.change_booking_status(current_setting('cc.w3_main')::uuid, 'accepted');
select pg_temp.act_as(pg_temp.w(3));
select public.trip_link_join(current_setting('cc.w3')::jsonb ->> 'code');
select pg_temp.act_as(pg_temp.w(1));
select public.send_trip_booking((current_setting('cc.w3')::jsonb ->> 'id')::uuid, 'Ая', '+996555000201');
select public.cancel_group_trip((current_setting('cc.w3')::jsonb ->> 'id')::uuid, 'Не едем');
select pg_temp.act_as_system();
select pg_temp.check((select count(*) from public.bookings where group_trip_id = (current_setting('cc.w3')::jsonb ->> 'id')::uuid
    and status <> 'cancelled') = 0, '11) «Отменить поездку» with an open addition: everything cancelled, no error');

-- «Вы были вместе в туре»: only who really went, and not if they hid that tour.
select pg_temp.act_as_system();
update public.bookings set status = 'completed', desired_date = pg_temp.today(), status_changed_at = now()
where id = 'c5f30000-0000-0000-0000-000000000002';
select pg_temp.act_as(pg_temp.w(4));
select pg_temp.check(exists (select 1 from jsonb_array_elements(public.friend_suggestions()) x where x ->> 'username' = 'w_user_2')
  and not exists (select 1 from jsonb_array_elements(public.friend_suggestions()) x where x ->> 'username' = 'w_user_3'),
  '11) suggestions: Бек went on the tour, Вика (refused in the addition) did not');
select pg_temp.act_as(pg_temp.w(2));
select public.set_item_visibility('completed', pg_temp.w_trip(), 'hidden');
select pg_temp.act_as(pg_temp.w(4));
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.friend_suggestions()) x where x ->> 'username' = 'w_user_2'),
  '11) … and not once he hid that tour');

-- Notifications with the same time: paging loses none of them.
select pg_temp.act_as_system();
insert into public.social_notifications (recipient_id, kind, actor_id, created_at)
select pg_temp.w(4), 'friend_accepted', null, '2026-01-01 10:00:00+00' from generate_series(1, 35);
select pg_temp.act_as(pg_temp.w(4));
select set_config('cc.n1', public.my_notifications()::text, false);
select pg_temp.check(jsonb_array_length(current_setting('cc.n1')::jsonb -> 'items') = 30
  and (select count(distinct x ->> 'id') from (
      select jsonb_array_elements(current_setting('cc.n1')::jsonb -> 'items') x
      union all
      select jsonb_array_elements(public.my_notifications(current_setting('cc.n1')::jsonb ->> 'next') -> 'items')) y
    where y.x ->> 'kind' = 'friend_accepted') = 35,
  '11) notifications with one timestamp: the next page brings the rest');

-- ---------- 12) the second review: places in the request, closing additions, the feed ----------
-- 1 Ася (собирает), 2 Бахыт, 3 Венера, 4 Гулжан — её друзья; 5 Данияр — друг Бахыта.
create function pg_temp.x(_n integer) returns uuid language sql immutable as $$
  select ('c5f40000-0000-0000-0000-0000000000c' || _n)::uuid
$$;
create function pg_temp.xs(_key text) returns uuid language sql stable as $$
  select (current_setting('cc.' || _key)::jsonb ->> 'id')::uuid
$$;
create function pg_temp.xc(_key text) returns text language sql stable as $$
  select current_setting('cc.' || _key)::jsonb ->> 'code'
$$;
create function pg_temp.status_notes(_uid uuid, _trip uuid, _status text) returns integer language sql as $$
  select count(*)::int from public.social_notifications n
  where n.recipient_id = _uid and n.trip_id = _trip and n.kind = 'trip_status' and n.data ->> 'status' = _status
$$;
create function pg_temp.cover(_trip uuid, _uid uuid) returns uuid language sql stable as $$
  select m.covered_by from public.group_trip_members m where m.trip_id = _trip and m.user_id = _uid
$$;
select pg_temp.act_as_system();
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.x(x.n), 'x-' || x.n || '@social.kg', jsonb_build_object('name', x.name), now()
from (values (1, 'Ася Первая'), (2, 'Бахыт Второй'), (3, 'Венера Третья'), (4, 'Гулжан Четвёртая'),
  (5, 'Данияр Пятый')) x(n, name);
update public.profiles p set username = 'x_user_' || x.n, first_name = split_part(p.name, ' ', 1),
  last_name = split_part(p.name, ' ', 2), social_onboarded_at = now()
from (values (1), (2), (3), (4), (5)) x(n) where p.id = pg_temp.x(x.n);
insert into public.friendships (user_low, user_high, requested_by, status, accepted_at)
select least(pg_temp.x(1), pg_temp.x(x.b)), greatest(pg_temp.x(1), pg_temp.x(x.b)), pg_temp.x(1), 'accepted', now()
from (values (2), (3), (4)) x(b);

-- Венера leaves before the host updates the request and comes back: her place in it is still there.
select pg_temp.act_as(pg_temp.x(1));
select set_config('cc.xa', public.create_group_trip(pg_temp.t('A'), pg_temp.today() + 20)::text, false);
select pg_temp.act_as(pg_temp.x(2));
select public.trip_link_join(pg_temp.xc('xa'));
select pg_temp.act_as(pg_temp.x(3));
select public.trip_link_join(pg_temp.xc('xa'));
select pg_temp.act_as(pg_temp.x(1));
select set_config('cc.xa_main', public.send_trip_booking(pg_temp.xs('xa'), 'Ася', '+996555000301') ->> 'booking_id', false);
select pg_temp.act_as(pg_temp.x(3));
select public.leave_trip(pg_temp.xs('xa'));
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.cover(pg_temp.xs('xa'), pg_temp.x(3)) is null, '12) who left is carried by no request');
select pg_temp.act_as(pg_temp.x(3));
select public.trip_link_join(pg_temp.xc('xa'));
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.cover(pg_temp.xs('xa'), pg_temp.x(3)) = current_setting('cc.xa_main')::uuid,
  '12) back before «Обновить заявку»: she takes her place in the request again');
select pg_temp.act_as(pg_temp.u(6));
select public.change_booking_status(current_setting('cc.xa_main')::uuid, 'accepted');
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.status_notes(pg_temp.x(3), pg_temp.xs('xa'), 'accepted') = 1
  and pg_temp.status_notes(pg_temp.x(2), pg_temp.xs('xa'), 'accepted') = 1,
  '12) … and hears «Организатор подтвердил поездку» with the others');

-- Венера leaves, the request shrinks to two and is accepted: back, she waits for an addition.
select pg_temp.act_as(pg_temp.x(1));
select set_config('cc.xb', public.create_group_trip(pg_temp.t('E'), pg_temp.today() + 21)::text, false);
select pg_temp.act_as(pg_temp.x(2));
select public.trip_link_join(pg_temp.xc('xb'));
select pg_temp.act_as(pg_temp.x(3));
select public.trip_link_join(pg_temp.xc('xb'));
select pg_temp.act_as(pg_temp.x(1));
select set_config('cc.xb_main', public.send_trip_booking(pg_temp.xs('xb'), 'Ася', '+996555000301') ->> 'booking_id', false);
select pg_temp.act_as(pg_temp.x(3));
select public.leave_trip(pg_temp.xs('xb'));
select pg_temp.act_as(pg_temp.x(1));
select public.send_trip_booking(pg_temp.xs('xb'), 'Ася', '+996555000301');
select pg_temp.act_as(pg_temp.u(6));
select public.change_booking_status(current_setting('cc.xb_main')::uuid, 'accepted');
select pg_temp.act_as(pg_temp.x(3));
select public.trip_link_join(pg_temp.xc('xb'));
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.cover(pg_temp.xs('xb'), pg_temp.x(3)) is null
  and (select participants_count from public.bookings where id = current_setting('cc.xb_main')::uuid) = 2,
  '12) back after the request for two was accepted: no place in it');
select pg_temp.act_as(pg_temp.x(1));
select pg_temp.check((public.get_group_trip(pg_temp.xc('xb')) #>> '{booking,can_update}')::boolean,
  '12) … the host is offered «Обновить заявку»');
select set_config('cc.xb_add', public.send_trip_booking(pg_temp.xs('xb'), 'Ася', '+996555000301') ->> 'booking_id', false);
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.cover(pg_temp.xs('xb'), pg_temp.x(3)) = current_setting('cc.xb_add')::uuid,
  '12) … and the addition carries her');
-- The organizer rejects the addition: she hears her place is not confirmed; the trip goes on.
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values (pg_temp.x(3), 900103, 900103, true);
select pg_temp.act_as(pg_temp.u(6));
select public.change_booking_status(current_setting('cc.xb_add')::uuid, 'rejected', 'Мест больше нет');
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.status_notes(pg_temp.x(3), pg_temp.xs('xb'), 'dropped') = 1
  and pg_temp.status_notes(pg_temp.x(3), pg_temp.xs('xb'), 'rejected') = 0
  and pg_temp.status_notes(pg_temp.x(2), pg_temp.xs('xb'), 'dropped') = 0
  and (select status from public.group_trips where id = pg_temp.xs('xb')) = 'accepted',
  '12) a rejected addition: «место не подтверждено» to whom it carried, nothing to the rest');
select pg_temp.check((select count(*) from public.telegram_social_notifications q
    where q.user_id = pg_temp.x(3) and q.kind = 'trip_status' and q.data ->> 'status' = 'dropped') = 1,
  '12) … in Telegram too («Друзья и поездки» is on)');
-- A new addition, accepted: «Подтверждена» to whom it carries.
select pg_temp.act_as(pg_temp.x(1));
select set_config('cc.xb_add2', public.send_trip_booking(pg_temp.xs('xb'), 'Ася', '+996555000301') ->> 'booking_id', false);
select pg_temp.act_as(pg_temp.u(6));
select public.change_booking_status(current_setting('cc.xb_add2')::uuid, 'accepted');
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.status_notes(pg_temp.x(3), pg_temp.xs('xb'), 'accepted') = 1
  and pg_temp.status_notes(pg_temp.x(2), pg_temp.xs('xb'), 'accepted') = 1,
  '12) an accepted addition: «Подтверждена» to whom it carries, once to the rest');

-- The tour took place while an addition was still open: it closes, whom it carried hear so.
select pg_temp.act_as(pg_temp.x(4));
select public.trip_link_join(pg_temp.xc('xa'));
select pg_temp.act_as(pg_temp.x(1));
select set_config('cc.xa_add', public.send_trip_booking(pg_temp.xs('xa'), 'Ася', '+996555000301') ->> 'booking_id', false);
select pg_temp.act_as_system();
update public.bookings set desired_date = pg_temp.today()
where id = current_setting('cc.xa_main')::uuid or group_trip_id = pg_temp.xs('xa');
update public.group_trips set desired_date = pg_temp.today() where id = pg_temp.xs('xa');
select pg_temp.act_as(pg_temp.u(6));
select public.change_booking_status(current_setting('cc.xa_main')::uuid, 'completed');
select pg_temp.act_as_system();
select pg_temp.check((select status = 'cancelled' and cancel_reason = 'Тур уже проведён' from public.bookings
    where id = current_setting('cc.xa_add')::uuid),
  '12) the tour took place: the open addition is cancelled, «Тур уже проведён»');
select pg_temp.check(pg_temp.status_notes(pg_temp.x(4), pg_temp.xs('xa'), 'dropped') = 1
  and pg_temp.status_notes(pg_temp.x(4), pg_temp.xs('xa'), 'completed') = 0
  and pg_temp.status_notes(pg_temp.x(3), pg_temp.xs('xa'), 'completed') = 1,
  '12) … Гулжан hears her place was not confirmed, not «оставьте отзыв»; Венера (back in time) does');
select pg_temp.act_as(pg_temp.x(1));
select pg_temp.check(public.create_booking(pg_temp.t('A'), 'Ася', '+996555000301', null, pg_temp.today() + 40, 2, null) is not null,
  '12) … and nothing hangs: the host can book this tour again');

-- The organizer rejects the main request: everyone hears «не смог принять», nobody «место не подтверждено».
select pg_temp.act_as(pg_temp.x(1));
select set_config('cc.xc', public.create_group_trip(pg_temp.t('B'), pg_temp.today() + 22)::text, false);
select pg_temp.act_as(pg_temp.x(2));
select public.trip_link_join(pg_temp.xc('xc'));
select pg_temp.act_as(pg_temp.x(1));
select set_config('cc.xc_main', public.send_trip_booking(pg_temp.xs('xc'), 'Ася', '+996555000301') ->> 'booking_id', false);
select pg_temp.act_as(pg_temp.u(6));
select public.change_booking_status(current_setting('cc.xc_main')::uuid, 'rejected', 'Нет гида на эти даты');
select pg_temp.act_as_system();
select pg_temp.check((select status from public.group_trips where id = pg_temp.xs('xc')) = 'rejected'
  and pg_temp.status_notes(pg_temp.x(2), pg_temp.xs('xc'), 'rejected') = 1
  and pg_temp.status_notes(pg_temp.x(2), pg_temp.xs('xc'), 'dropped') = 0,
  '12) the main request rejected: the trip is rejected and its people hear so');
select pg_temp.check(pg_temp.status_notes(pg_temp.w(3), pg_temp.xs('w2'), 'cancelled') = 1
  and pg_temp.status_notes(pg_temp.w(3), pg_temp.xs('w2'), 'dropped') = 0,
  '12) the main request cancelled with an open addition: whom it carried hear «Отменена» once');

-- «Теперь друзья» in the feed: gone once either side blocks the other.
select pg_temp.act_as(pg_temp.x(5));
select public.save_profile_privacy(p_friends_list := 'everyone');
select public.send_friend_request(pg_temp.x(2));
select pg_temp.act_as(pg_temp.x(2));
select public.respond_friend_request(pg_temp.x(5), true);
select pg_temp.act_as(pg_temp.x(1));
select pg_temp.check(exists (select 1 from jsonb_array_elements(public.friends_feed() -> 'items') e where e ->> 'kind' = 'friends'),
  '12) the feed: «Бахыт и Данияр теперь друзья»');
select public.block_user(pg_temp.x(5));
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.friends_feed() -> 'items') e where e ->> 'kind' = 'friends'),
  '12) … gone once Ася blocks Данияр');
select public.unblock_user(pg_temp.x(5));
select pg_temp.act_as(pg_temp.x(5));
select public.block_user(pg_temp.x(1));
select pg_temp.act_as(pg_temp.x(1));
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.friends_feed() -> 'items') e where e ->> 'kind' = 'friends'),
  '12) … and once Данияр blocks Ася');
select pg_temp.act_as(pg_temp.x(5));
select public.unblock_user(pg_temp.x(1));

-- «Друзьям видно больше»: told to a stranger when friends would see more, never to a friend.
select pg_temp.check((pg_temp.profile(pg_temp.x(4), 'x_user_5') ->> 'friends_see_more')::boolean,
  '12) a stranger: friends would see more');
select pg_temp.check((pg_temp.profile(null, 'x_user_5') ->> 'friends_see_more')::boolean, '12) … a guest too');
select pg_temp.check(not (pg_temp.profile(pg_temp.x(2), 'x_user_5') ->> 'friends_see_more')::boolean,
  '12) a friend: nothing more to see');
select pg_temp.check(not (pg_temp.profile(pg_temp.x(5), 'x_user_5') ->> 'friends_see_more')::boolean, '12) myself: no');
select pg_temp.act_as(pg_temp.x(5));
select public.save_profile_privacy(p_completed := 'everyone', p_wishlist := 'only_me', p_upcoming := 'only_me');
select pg_temp.check(not (pg_temp.profile(pg_temp.x(4), 'x_user_5') ->> 'friends_see_more')::boolean,
  '12) nothing is for friends only: no promise');

rollback;
