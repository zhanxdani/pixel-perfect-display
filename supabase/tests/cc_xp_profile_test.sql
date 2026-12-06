-- Tests for the leagues of people in lists — supabase/migrations/20261207140000_cc_xp_profile.sql
-- (docs/xp.md, «Где видна лига»): get_xp_leagues, get_review_leagues,
-- organizer_booking_leagues.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_xp_profile_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …»; the
-- first failing check aborts.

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

create function pg_temp.error_of(_sql text) returns text language plpgsql as $$
begin
  execute _sql;
  return null;
exception when others then
  return split_part(sqlerrm, ':', 1);
end $$;

-- …01 gold (1420 XP), …02 silver (no username), …03 bronze (no XP row),
-- …04 blocked account, …05 blocks the viewer …06, …07 the organizer,
-- …08 a second organizer, …09 a moderator.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7e000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.b(_n integer) returns uuid language sql immutable as $$
  select ('7e100000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'xpp-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 9) n;
update public.profiles set username = 'xpp_user_' || right(id::text, 1)
  where id in (select pg_temp.u(n) from generate_series(1, 9) n) and id <> pg_temp.u(2);
update public.profiles set status = 'blocked' where id = pg_temp.u(4);
update public.profiles set is_moderator = true where id = pg_temp.u(9);
insert into public.user_blocks (blocker_id, blocked_id) values (pg_temp.u(5), pg_temp.u(6));

select public.xp_award(pg_temp.u(1), 1420, 'manual', null, 'manual', null, 'promo', 'test', true);
select public.xp_award(pg_temp.u(2), 300, 'manual', null, 'manual', null, 'promo', 'test', true);
select public.xp_award(pg_temp.u(4), 5000, 'manual', null, 'manual', null, 'promo', 'test', true);
select public.xp_award(pg_temp.u(5), 2500, 'manual', null, 'manual', null, 'promo', 'test', true);

insert into public.organizer_profiles (id, user_id, display_name, type) values
  ('7e200000-0000-4000-8000-000000000007', pg_temp.u(7), 'Тур Семь', 'company'),
  ('7e200000-0000-4000-8000-000000000008', pg_temp.u(8), 'Тур Восемь', 'company');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status) values
  ('7e300000-0000-4000-8000-000000000007', '7e200000-0000-4000-8000-000000000007', 'xpp-tour-7', 'Тур семь', 9000, 'published'),
  ('7e300000-0000-4000-8000-000000000008', '7e200000-0000-4000-8000-000000000008', 'xpp-tour-8', 'Тур восемь', 9000, 'published');
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at) values
  (pg_temp.b(1), '7e300000-0000-4000-8000-000000000007', pg_temp.u(1), 'Один', '+996555000001', current_date - 20, 'completed', now()),
  (pg_temp.b(2), '7e300000-0000-4000-8000-000000000007', pg_temp.u(2), 'Два', '+996555000002', current_date - 20, 'completed', now()),
  (pg_temp.b(3), '7e300000-0000-4000-8000-000000000007', null, 'Гость', '+996555000003', current_date + 5, 'new', now()),
  (pg_temp.b(4), '7e300000-0000-4000-8000-000000000007', pg_temp.u(4), 'Четыре', '+996555000004', current_date - 20, 'completed', now()),
  (pg_temp.b(5), '7e300000-0000-4000-8000-000000000008', pg_temp.u(1), 'Один', '+996555000001', current_date + 5, 'new', now()),
  (pg_temp.b(6), '7e300000-0000-4000-8000-000000000007', pg_temp.u(5), 'Пять', '+996555000005', current_date - 20, 'completed', now());
insert into public.reviews (id, booking_id, tour_id, organizer_id, tourist_id, rating, text, status) values
  (pg_temp.b(11), pg_temp.b(1), '7e300000-0000-4000-8000-000000000007', '7e200000-0000-4000-8000-000000000007', pg_temp.u(1), 5,
    'Отличный тур, всем советую поехать с этим гидом!', 'published'),
  (pg_temp.b(12), pg_temp.b(2), '7e300000-0000-4000-8000-000000000007', '7e200000-0000-4000-8000-000000000007', pg_temp.u(2), 5,
    'Отличный тур, всем советую поехать с этим гидом!', 'published'),
  (pg_temp.b(14), pg_temp.b(4), '7e300000-0000-4000-8000-000000000007', '7e200000-0000-4000-8000-000000000007', pg_temp.u(4), 5,
    'Отличный тур, всем советую поехать с этим гидом!', 'published'),
  (pg_temp.b(16), pg_temp.b(6), '7e300000-0000-4000-8000-000000000007', '7e200000-0000-4000-8000-000000000007', pg_temp.u(5), 4,
    'Отличный тур, всем советую поехать с этим гидом!', 'hidden');

-- ====================================================================
-- 0) The migration
-- ====================================================================
select pg_temp.check(exists (select 1 from public.cc_migration_marks where name = '20261207140000_cc_xp_profile'),
  '0) the migration left its mark');
select pg_temp.check(not has_function_privilege('anon', 'public._xp_league_of(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public._xp_league_of(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public._xp_league_visible(uuid, uuid)', 'execute'),
  '0) the inner helpers are not for the site');
select pg_temp.check(not has_function_privilege('anon', 'public.organizer_booking_leagues(uuid[])', 'execute')
  and has_function_privilege('authenticated', 'public.organizer_booking_leagues(uuid[])', 'execute'),
  '0) organizer_booking_leagues: signed in only');

-- ====================================================================
-- 1) get_xp_leagues
-- ====================================================================
select pg_temp.anon();
select pg_temp.check(public.get_xp_leagues(array[pg_temp.u(1), pg_temp.u(3)])
    = jsonb_build_object(pg_temp.u(1)::text, 'gold', pg_temp.u(3)::text, 'bronze'),
  '1) a guest: gold for 1420 XP, bronze without a row');
select pg_temp.check(not (public.get_xp_leagues(array[pg_temp.u(2), pg_temp.u(4)]) ?| array[pg_temp.u(2)::text, pg_temp.u(4)::text]),
  '1) a guest: no league without a username, none of a blocked account');
select pg_temp.check(public.get_xp_leagues(null) = '{}'::jsonb and public.get_xp_leagues('{}') = '{}'::jsonb,
  '1) no ids — an empty object');
select pg_temp.check((select count(*) from jsonb_object_keys(public.get_xp_leagues(
    (select array_agg(pg_temp.u(1)) from generate_series(1, 300))))) = 1,
  '1) the same id many times — once');
select pg_temp.check(not (public.get_xp_leagues(
    (select array_agg(gen_random_uuid()) from generate_series(1, 200)) || pg_temp.u(1))
    ? pg_temp.u(1)::text),
  '1) ids past the 200th are not read');
-- The answer has league codes only: no totals, no ledger.
select pg_temp.check(not exists (select 1 from jsonb_each(public.get_xp_leagues(array[pg_temp.u(1)])) e
    where jsonb_typeof(e.value) <> 'string'),
  '1) only league codes, no totals');

select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.get_xp_leagues(array[pg_temp.u(2)]) ->> pg_temp.u(2)::text = 'silver',
  '1) one''s own league without a username');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(not (public.get_xp_leagues(array[pg_temp.u(5)]) ? pg_temp.u(5)::text),
  '1) the one who blocked the viewer: no league');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(not (public.get_xp_leagues(array[pg_temp.u(6)]) ? pg_temp.u(6)::text),
  '1) the one the viewer blocked: no league');
select pg_temp.check(public.get_xp_leagues(array[pg_temp.u(1)]) ->> pg_temp.u(1)::text = 'gold',
  '1) a signed-in stranger sees the visible one');

-- ====================================================================
-- 2) get_review_leagues
-- ====================================================================
select pg_temp.anon();
select pg_temp.check(public.get_review_leagues(array[pg_temp.b(11), pg_temp.b(12), pg_temp.b(14), pg_temp.b(16)])
    = jsonb_build_object(pg_temp.b(11)::text, 'gold'),
  '2) a guest: the gold author; not the one without a username, the blocked or a hidden review');
select pg_temp.check(public.get_review_leagues(array[pg_temp.u(1)]) = '{}'::jsonb,
  '2) a user id is not a review');
-- The same answer for everyone: blocking the author does not hide the league,
-- or a block would tell who wrote a review.
select pg_temp.owner();
insert into public.user_blocks (blocker_id, blocked_id) values (pg_temp.u(6), pg_temp.u(1));
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(public.get_review_leagues(array[pg_temp.b(11)]) = jsonb_build_object(pg_temp.b(11)::text, 'gold'),
  '2) the viewer''s own block does not change the answer');
select pg_temp.owner();
delete from public.user_blocks where blocker_id = pg_temp.u(6) and blocked_id = pg_temp.u(1);
select pg_temp.owner();
update public.tours set status = 'draft' where id = '7e300000-0000-4000-8000-000000000007';
select pg_temp.anon();
select pg_temp.check(public.get_review_leagues(array[pg_temp.b(11)]) = '{}'::jsonb,
  '2) a tour no longer published: nothing');
select pg_temp.owner();
update public.tours set status = 'published' where id = '7e300000-0000-4000-8000-000000000007';

-- ====================================================================
-- 3) organizer_booking_leagues
-- ====================================================================
select pg_temp.anon();
select pg_temp.check(pg_temp.error_of(format('select public.organizer_booking_leagues(array[%L]::uuid[])', pg_temp.b(1))) is not null,
  '3) a guest cannot ask');
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check(public.organizer_booking_leagues(array[pg_temp.b(1), pg_temp.b(2), pg_temp.b(3), pg_temp.b(4), pg_temp.b(5)])
    = jsonb_build_object(pg_temp.b(1)::text, 'gold', pg_temp.b(2)::text, 'silver'),
  '3) the organizer: own bookings, a traveller without a username too; no guest, no blocked, no other organizer''s');
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check(public.organizer_booking_leagues(array[pg_temp.b(1), pg_temp.b(5)])
    = jsonb_build_object(pg_temp.b(5)::text, 'gold'),
  '3) another organizer: only the booking of his tour');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.organizer_booking_leagues(array[pg_temp.b(1)]) = '{}'::jsonb,
  '3) a traveller: nothing');
select pg_temp.act_as(pg_temp.u(9));
select pg_temp.check(public.organizer_booking_leagues(array[pg_temp.b(1), pg_temp.b(5)]) ->> pg_temp.b(5)::text = 'gold',
  '3) a moderator: any booking');

rollback;
