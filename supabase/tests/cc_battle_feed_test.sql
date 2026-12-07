-- Tests for the live feed of «Батл областей» and the flag of its button —
-- supabase/migrations/20261207210000_cc_battle_feed.sql (docs/battle.md,
-- «Лента и обгоны»; docs/flags.md, battle_nav).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_battle_feed_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …»; the
-- first failing check aborts. Inside one transaction now() does not move, so
-- the rows of the ledger are moved into the past where the order matters.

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

create function pg_temp.anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- …01 seen by everyone, the city shown; …02 seen, the city not shown;
-- …03 hidden from the ranking; …04 banned from the battle after joining;
-- …05 blocked by …06; …06 a viewer; …07 leaves the battle; …08 a blocked
-- account; …09 a moderator; …10 joins a region without points; …11 an admin;
-- …101–…151 fifty-one participants of one region.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7f000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.nick(_n integer) returns text language sql immutable as $$
  select 'bf_user_' || lpad(_n::text, 3, '0') $$;
-- The events of one person in a feed.
create function pg_temp.events_of(_feed jsonb, _n integer) returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(e), '[]'::jsonb) from jsonb_array_elements(_feed -> 'events') e
  where e ->> 'nick' = pg_temp.nick(_n) $$;
create function pg_temp.region(_feed jsonb, _code text) returns jsonb language sql immutable as $$
  select r from jsonb_array_elements(_feed -> 'regions') r where r ->> 'code' = _code $$;
-- Give experience as the owner, at a moment in the past (minutes ago).
create function pg_temp.award(_n integer, _amount integer, _ref text, _minutes_ago integer default 0)
returns void language plpgsql security definer as $$
declare
  _id bigint;
begin
  _id := public.xp_award(pg_temp.u(_n), _amount, 'review', _ref, 'review');
  update public.xp_ledger set created_at = now() - make_interval(mins => _minutes_ago) where id = _id;
end $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'feed-' || n || '@test.kg', jsonb_build_object('name', 'Участник ' || n), now()
from (select generate_series(1, 11) union all select generate_series(101, 151)) s(n);
update public.profiles set username = pg_temp.nick(right(id::text, 3)::integer)
where id in (select pg_temp.u(n) from (select generate_series(1, 11) union all select generate_series(101, 151)) s(n));
update public.profiles set is_moderator = true where id = pg_temp.u(9);
update public.profiles set is_admin = true where id = pg_temp.u(11);

-- ====================================================================
-- 0) The migration and the flag of the button
-- ====================================================================
select pg_temp.check(exists (select 1 from public.cc_migration_marks where name = '20261207210000_cc_battle_feed'),
  '0) the migration left its mark');
select pg_temp.check((select audience = 'off' and not is_on from public.site_flags where key = 'battle_nav'),
  '0) the flag battle_nav exists and is off');
select pg_temp.check((select count(*) from public.site_flags where key in ('shop_rent', 'investors_link', 'shop',
    'agents_credit', 'weather_widget', 'web_push', 'organizer_analytics', 'participants_list', 'reply_templates',
    'review_diff', 'battle', 'xp_claims', 'league_discounts')) = 13,
  '0) the flags from before are still there');
select pg_temp.check((select get_site_flags() -> 'battle_nav' ->> 'audience') = 'off',
  '0) get_site_flags gives battle_nav as a rollout flag');
select pg_temp.check(to_regclass('public.battle_overtakes') is not null
  and to_regclass('public.battle_region_places') is not null,
  '0) the tables of the overtakes exist');
select pg_temp.check(not has_function_privilege('anon', 'public.battle_track_places()', 'execute')
  and not has_function_privilege('authenticated', 'public.battle_track_places()', 'execute'),
  '0) the site cannot run the recount of places');
select pg_temp.check(not has_table_privilege('anon', 'public.battle_overtakes', 'select')
  and not has_table_privilege('authenticated', 'public.battle_overtakes', 'select')
  and not has_table_privilege('anon', 'public.battle_region_places', 'select')
  and not has_table_privilege('authenticated', 'public.battle_region_places', 'select'),
  '0) …and are closed to the roles of the site');
select pg_temp.check(has_function_privilege('anon', 'public.get_battle_feed()', 'execute')
  and has_function_privilege('authenticated', 'public.get_battle_feed()', 'execute'),
  '0) a guest may read the feed');

-- ====================================================================
-- 1) The flag battle closes the feed
-- ====================================================================
delete from public.battle_seasons;
update public.site_flags set audience = 'off' where key = 'battle';
select pg_temp.anon();
select pg_temp.check(public.get_battle_feed() = '{"open": false}'::jsonb, '1) the flag off: {"open": false}');
select pg_temp.owner();
update public.site_flags set audience = 'staff' where key = 'battle';
select pg_temp.anon();
select pg_temp.check(public.get_battle_feed() = '{"open": false}'::jsonb, '1) the staff stage: closed to a guest');
select pg_temp.act_as(pg_temp.u(9));
select pg_temp.check((public.get_battle_feed() ->> 'open')::boolean, '1) …and open to a moderator');
select pg_temp.owner();
update public.site_flags set audience = 'all' where key = 'battle';

-- No season: an open, empty feed with the nine regions.
select pg_temp.anon();
create temp table f0 as select public.get_battle_feed() as f;
select pg_temp.check((select f -> 'season' = 'null'::jsonb and jsonb_array_length(f -> 'events') = 0
    and jsonb_array_length(f -> 'overtakes') = 0 and jsonb_array_length(f -> 'hot') = 0
    and jsonb_array_length(f -> 'regions') = 9 and (f ->> 'participants')::int = 0 from f0),
  '1) without a season the feed is open and empty');

-- ====================================================================
-- 2) Events: only what «Лучшие» already show
-- ====================================================================
select pg_temp.owner();
insert into public.battle_seasons (names, starts_at, ends_at, status)
values ('{"ru": "Лента", "en": "Feed", "ky": "Лента"}', now() - interval '10 days', now() + interval '10 days', 'active');

select pg_temp.act_as(pg_temp.u(1));
select public.battle_join('issyk_kul', 'Чолпон-Ата', true, true);
select pg_temp.act_as(pg_temp.u(2));
select public.battle_join('chui', 'Токмок', false, true);
select pg_temp.act_as(pg_temp.u(3));
select public.battle_join('chui', 'Кант', true, false);
select pg_temp.act_as(pg_temp.u(4));
select public.battle_join('naryn', null, false, true);
select pg_temp.act_as(pg_temp.u(5));
select public.battle_join('talas', null, false, true);
select pg_temp.act_as(pg_temp.u(7));
select public.battle_join('osh', null, false, true);
select pg_temp.act_as(pg_temp.u(8));
select public.battle_join('batken', null, false, true);
select pg_temp.owner();
-- The bonuses of joining are an hour old; the awards below are newer.
update public.xp_ledger set created_at = now() - interval '60 minutes'
where user_id in (select pg_temp.u(n) from generate_series(1, 8) n);

select pg_temp.award(1, 150, 'f1', 30);
select pg_temp.award(2, 40, 'f2', 20);
select pg_temp.award(3, 500, 'f3', 15);
select pg_temp.award(4, 60, 'f4', 12);
select pg_temp.award(5, 70, 'f5', 10);
select pg_temp.award(7, 80, 'f7', 8);
select pg_temp.award(8, 90, 'f8', 6);
insert into public.xp_restrictions (user_id, battle_banned_until, battle_reason)
values (pg_temp.u(4), now() + interval '3 days', 'Накрутка');
insert into public.user_blocks (blocker_id, blocked_id) values (pg_temp.u(6), pg_temp.u(5));
update public.profiles set status = 'blocked' where id = pg_temp.u(8);
select pg_temp.act_as(pg_temp.u(7));
select public.battle_leave();

select pg_temp.anon();
create temp table f1 as select public.get_battle_feed() as f;
select pg_temp.check((select f -> 'season' ->> 'status' = 'active' and f -> 'season' -> 'names' ->> 'ru' = 'Лента' from f1),
  '2) the season running now');
select pg_temp.check((select (f ->> 'participants')::int = 6 from f1),
  '2) participants: everyone in the battle now, hidden too, without the one who left');
select pg_temp.check((select pg_temp.events_of(f, 1) -> 0 = jsonb_build_object(
      'id', pg_temp.events_of(f, 1) -> 0 -> 'id', 'nick', pg_temp.nick(1), 'league', 'bronze',
      'city', 'Чолпон-Ата', 'region', 'issyk_kul', 'points', 150,
      'at', pg_temp.events_of(f, 1) -> 0 -> 'at') from f1),
  '2) an event: nick, league, the city shown, region, points, time — and nothing else');
select pg_temp.check((select pg_temp.events_of(f, 2) -> 0 ->> 'points' = '40'
    and pg_temp.events_of(f, 2) -> 0 -> 'city' = 'null'::jsonb from f1),
  '2) a city not shown is not in the event');
select pg_temp.check((select jsonb_array_length(pg_temp.events_of(f, 3)) = 0 from f1),
  '2) a participant hidden from the ranking is not in the feed at all');
select pg_temp.check((select jsonb_array_length(pg_temp.events_of(f, 4)) = 0 from f1),
  '2) …nor one banned from the battle');
select pg_temp.check((select jsonb_array_length(pg_temp.events_of(f, 7)) = 0 from f1),
  '2) …nor one who left the battle');
select pg_temp.check((select jsonb_array_length(pg_temp.events_of(f, 8)) = 0 from f1),
  '2) …nor a blocked account');
select pg_temp.check((select jsonb_array_length(pg_temp.events_of(f, 5)) = 2 from f1),
  '2) a guest sees the one whom someone else blocked');
select pg_temp.check((select f::text !~ '7f000000-0000-4000-8000' from f1),
  '2) no id of a person anywhere in the feed');
select pg_temp.check((select f::text !~ 'Кант' and f::text !~ 'Токмок' from f1),
  '2) no hidden city anywhere in the feed');
select pg_temp.check((select (f -> 'events' -> 0 ->> 'at')::timestamptz >= (f -> 'events' -> 1 ->> 'at')::timestamptz
    and f -> 'events' -> 0 ->> 'nick' = pg_temp.nick(5) from f1),
  '2) the newest first');
select pg_temp.check((select jsonb_array_length(pg_temp.events_of(f, 1)) = 2
    and pg_temp.events_of(f, 1) -> 1 ->> 'points' = '70' from f1),
  '2) the rows of one moment (the two bonuses of joining) are one event');

-- A viewer who blocked a person does not see them (can_see).
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(jsonb_array_length(pg_temp.events_of(public.get_battle_feed(), 5)) = 0,
  '2) a viewer does not see the events of one they blocked');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(jsonb_array_length(pg_temp.events_of(public.get_battle_feed(), 5)) = 2,
  '2) …the person sees their own');
-- Hidden means hidden for oneself too: the feed is one for everyone.
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(jsonb_array_length(pg_temp.events_of(public.get_battle_feed(), 3)) = 0,
  '2) a hidden participant is not in their own feed either');

-- Reversed and negative rows are not events.
select pg_temp.owner();
select public.xp_reverse_source('review', 'f2');
select pg_temp.act_as(pg_temp.u(9));
select public.staff_xp_adjust(pg_temp.u(1), -10, 'fake_claim', 'Проверка');
select pg_temp.anon();
create temp table f2 as select public.get_battle_feed() as f;
select pg_temp.check((select not exists (select 1 from jsonb_array_elements(pg_temp.events_of(f, 2)) e
    where (e ->> 'points')::int = 40) from f2),
  '2) a reversed award leaves the feed');
select pg_temp.check((select not exists (select 1 from jsonb_array_elements(f -> 'events') e
    where (e ->> 'points')::int <= 0) from f2),
  '2) a take is not an event');

-- Visibility switched off later hides the past events too.
select pg_temp.act_as(pg_temp.u(1));
select public.battle_update_visibility(null, false);
select pg_temp.anon();
select pg_temp.check(jsonb_array_length(pg_temp.events_of(public.get_battle_feed(), 1)) = 0,
  '2) hiding from the ranking takes one''s past events out of the feed');
select pg_temp.act_as(pg_temp.u(1));
select public.battle_update_visibility(null, true);

-- Only those «Лучшие» of the region show: its first 50.
select pg_temp.owner();
insert into public.battle_participants (user_id, battle_region, joined_at)
select pg_temp.u(n), 'jalal_abad', now() - interval '5 days' from generate_series(101, 151) n;
select pg_temp.award(n, 1000 - n, 'j' || n, 5) from generate_series(101, 150) n;
select pg_temp.award(151, 5, 'j151', 1);
select pg_temp.anon();
select pg_temp.check(jsonb_array_length(pg_temp.events_of(public.get_battle_feed(), 151)) = 0,
  '2) the 51st of a region, whom «Лучшие» do not show, is not in the feed');
select pg_temp.check(jsonb_array_length(public.get_battle_feed() -> 'events') = 12,
  '2) twelve events at most');
select pg_temp.owner();
delete from auth.users where id in (select pg_temp.u(n) from generate_series(101, 151) n);

-- ====================================================================
-- 3) Regions and «hot»
-- ====================================================================
select pg_temp.anon();
create temp table f3 as select public.get_battle_feed() as f;
select pg_temp.check((select pg_temp.region(f, 'chui') = jsonb_build_object('code', 'chui',
    'points', 70 + 70 + 500, 'place', 1, 'participants', 2) from f3),
  '3) a region: points (hidden participants count), place, participants');
select pg_temp.check((select (
    select jsonb_agg(r -> 'place' order by ord) = '[1,2,3,4,5,6,7,8,9]'::jsonb
    from jsonb_array_elements(f -> 'regions') with ordinality x(r, ord)) from f3),
  '3) nine regions in the order of places');
select pg_temp.check((select pg_temp.region(f, 'chui') = (
    select jsonb_build_object('code', r ->> 'code', 'points', (r ->> 'points')::int,
      'place', (r ->> 'place')::int, 'participants', (r ->> 'participants')::int)
    from jsonb_array_elements(public.get_battle() -> 'regions') r where r ->> 'code' = 'chui') from f3),
  '3) the same numbers as get_battle');
select pg_temp.check((select exists (select 1 from jsonb_array_elements(f -> 'hot') h
    where h ->> 'region' = 'chui' and (h ->> 'points')::int = 640 and h ? 'at') from f3),
  '3) hot: a region that gained points in the last 24 hours, with the sum');
select pg_temp.check((select not exists (select 1 from jsonb_array_elements(f -> 'hot') h
    where h ->> 'region' = 'bishkek') from f3),
  '3) a region without points is not hot');
-- Points older than 24 hours are not «now».
select pg_temp.owner();
update public.xp_ledger set created_at = now() - interval '2 days' where user_id = pg_temp.u(5);
select pg_temp.anon();
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.get_battle_feed() -> 'hot') h
    where h ->> 'region' = 'talas'),
  '3) points older than 24 hours do not make a region hot');

-- ====================================================================
-- 2b) The amount and the time tell what an award was for: only from a
--     section of the profile open to everyone
-- ====================================================================
select pg_temp.owner();
-- An achievement while «Достижения» are closed.
insert into public.profile_privacy (user_id, achievements) values (pg_temp.u(2), 'only_me')
on conflict (user_id) do update set achievements = 'only_me';
select public.xp_award(pg_temp.u(2), 1000, 'achievement', 'lenin_peak', 'achievement');
-- A tour while «Пройденные» are open to friends (the default), then to everyone.
select public.xp_award(pg_temp.u(1), 155, 'booking', 'p1', 'tour_completed');
-- An invitation and a manual award are never in the feed.
select public.xp_award(pg_temp.u(1), 33, 'invite', 'p2', 'invite');
select pg_temp.act_as(pg_temp.u(9));
select public.staff_xp_adjust(pg_temp.u(1), 44, 'error_fix', 'Вручную');
select pg_temp.anon();
create temp table p1 as select public.get_battle_feed() as f;
select pg_temp.check((select not exists (select 1 from jsonb_array_elements(pg_temp.events_of(f, 2)) e
    where (e ->> 'points')::int >= 1000) from p1),
  '2b) an achievement of one whose «Достижения» are closed is not an event');
select pg_temp.check((select jsonb_array_length(pg_temp.events_of(f, 2)) = 0 from p1),
  '2b) …nor are the bonuses of joining (achievements too)');
select pg_temp.check((select not exists (select 1 from jsonb_array_elements(pg_temp.events_of(f, 1)) e
    where (e ->> 'points')::int in (155, 33, 44, 188, 199, 232, 77)) from p1),
  '2b) a tour with «Пройденные» for friends, an invitation and a manual award are not events');
select pg_temp.check((select (pg_temp.region(f, 'chui') ->> 'points')::int = 640 + 1000 from p1),
  '2b) …the points of the region count them all the same');
select pg_temp.owner();
insert into public.profile_privacy (user_id, completed) values (pg_temp.u(1), 'everyone')
on conflict (user_id) do update set completed = 'everyone';
select pg_temp.anon();
select pg_temp.check(exists (select 1 from jsonb_array_elements(pg_temp.events_of(public.get_battle_feed(), 1)) e
    where (e ->> 'points')::int = 155),
  '2b) the tour is an event once «Пройденные» are open to everyone');
select pg_temp.owner();
update public.profile_privacy set reviews = 'friends' where user_id = pg_temp.u(1);
select pg_temp.anon();
select pg_temp.check(not exists (select 1 from jsonb_array_elements(pg_temp.events_of(public.get_battle_feed(), 1)) e
    where (e ->> 'points')::int = 600),
  '2b) a review of one whose «Отзывы» are for friends is not an event');
select pg_temp.owner();
update public.profile_privacy set reviews = 'everyone' where user_id = pg_temp.u(1);
-- Back to the numbers of the next section.
select public.xp_reverse_source('achievement', 'lenin_peak', null, true);
select public.xp_reverse_source('booking', 'p1');
select public.xp_reverse_source('invite', 'p2');
select pg_temp.act_as(pg_temp.u(11));
select public.staff_xp_adjust(pg_temp.u(1), -44, 'error_fix', 'Назад');

-- ====================================================================
-- 4) Overtakes: places are counted again by battle_track_places()
--    (every minute by pg_cron), not by the awards
-- ====================================================================
select pg_temp.owner();
delete from public.battle_overtakes;
delete from public.battle_region_places;
select pg_temp.check(public.battle_track_places() = 0, '4) the first count writes no overtake');
select pg_temp.check((select count(*) from public.battle_region_places p
    join public.battle_seasons s on s.id = p.season_id where s.names ->> 'ru' = 'Лента') = 9,
  '4) …and remembers the places');
-- Issyk-Kul (…01: 70 + 150 − 10 = 210) passes Chui (640).
select pg_temp.award(1, 600, 'o1');
select pg_temp.check((select count(*) from public.battle_overtakes) = 0,
  '4) an award itself writes nothing: it does not wait for the places');
select pg_temp.check(public.battle_track_places() = 1, '4) the count sees one overtake');
select pg_temp.check(public.battle_track_places() = 0, '4) …once');
select pg_temp.anon();
create temp table f4 as select public.get_battle_feed() as f;
select pg_temp.check((select jsonb_array_length(f -> 'overtakes') = 1
    and f -> 'overtakes' -> 0 ->> 'region' = 'issyk_kul' and f -> 'overtakes' -> 0 ->> 'passed' = 'chui'
    and (f -> 'overtakes' -> 0 ->> 'place')::int = 1 and f -> 'overtakes' -> 0 ? 'at'
    and f -> 'overtakes' -> 0 ? 'id' from f4),
  '4) Issyk-Kul passed Chui and is the first');
-- More points without a change of places: no new overtake.
select pg_temp.owner();
select pg_temp.award(1, 5, 'o2');
select pg_temp.check(public.battle_track_places() = 0,
  '4) points without a change of places are not an overtake');
-- A region that gets its first points passes only regions with points.
select pg_temp.act_as(pg_temp.u(10));
select public.battle_join('bishkek', null, false, true);
select pg_temp.owner();
select pg_temp.check(public.battle_track_places() = 0,
  '4) passing a region without points is not an overtake');
-- A jump over several regions is one overtake: of the highest one passed.
select pg_temp.award(10, 5000, 'o-jump');
select pg_temp.check(public.battle_track_places() = 1, '4) a jump over several regions is one overtake');
select pg_temp.check((select o.passed_region = 'issyk_kul' and o.place = 1 from public.battle_overtakes o
    where o.battle_region = 'bishkek'),
  '4) …of the highest region passed');
select public.xp_reverse_source('review', 'o-jump');
select public.battle_track_places();
delete from public.battle_overtakes where battle_region = 'bishkek' or passed_region = 'bishkek';
-- A hidden participant moves the region too: the overtake names regions only.
select pg_temp.award(3, 2000, 'o3');
select public.battle_track_places();
select pg_temp.anon();
create temp table f5 as select public.get_battle_feed() as f;
select pg_temp.check((select f -> 'overtakes' -> 0 ->> 'region' = 'chui'
    and f -> 'overtakes' -> 0 ->> 'passed' = 'issyk_kul' from f5),
  '4) an overtake made by a hidden participant names the regions');
select pg_temp.check((select jsonb_array_length(pg_temp.events_of(f, 3)) = 0 from f5),
  '4) …and not the participant');
-- A take that drops a region below another is the other one's overtake.
select pg_temp.act_as(pg_temp.u(11));
select public.staff_xp_adjust(pg_temp.u(3), -2400, 'fake_claim', 'Накрутка');
select pg_temp.owner();
select public.battle_track_places();
select pg_temp.anon();
select pg_temp.check((select public.get_battle_feed() -> 'overtakes' -> 0 ->> 'region') = 'issyk_kul',
  '4) a take that drops a region is the overtake of the one above now');
-- Five at most, the newest first.
select pg_temp.owner();
select pg_temp.award(3, 3000, 'o4');
select public.battle_track_places();
select pg_temp.award(1, 3000, 'o5');
select public.battle_track_places();
select pg_temp.award(3, 3000, 'o6');
select public.battle_track_places();
select pg_temp.award(1, 3000, 'o7');
select public.battle_track_places();
select pg_temp.anon();
create temp table f6 as select public.get_battle_feed() as f;
select pg_temp.check((select jsonb_array_length(f -> 'overtakes') = 5
    and f -> 'overtakes' -> 0 ->> 'region' = 'issyk_kul'
    and (f -> 'overtakes' -> 0 ->> 'id')::bigint > (f -> 'overtakes' -> 1 ->> 'id')::bigint from f6),
  '4) five overtakes at most, the newest first');

-- A finished season is not tracked and not shown.
select pg_temp.owner();
update public.battle_seasons set starts_at = now() - interval '30 days', ends_at = now() - interval '1 day'
where names ->> 'ru' = 'Лента';
select public.xp_reverse_source('review', 'o7');
select pg_temp.check(public.battle_track_places() = 0,
  '4) a reversal after the end of a season is not an overtake');
select pg_temp.anon();
create temp table f7 as select public.get_battle_feed() as f;
select pg_temp.check((select f -> 'season' = 'null'::jsonb and jsonb_array_length(f -> 'events') = 0
    and jsonb_array_length(f -> 'overtakes') = 0 and jsonb_array_length(f -> 'hot') = 0 from f7),
  '4) after the end of the season the feed is empty');

-- ====================================================================
-- 5) A deleted season takes its overtakes and places
-- ====================================================================
select pg_temp.owner();
delete from public.battle_seasons where names ->> 'ru' = 'Лента';
select pg_temp.check(not exists (select 1 from public.battle_overtakes)
  and not exists (select 1 from public.battle_region_places),
  '5) a deleted season takes its overtakes and places');

rollback;
