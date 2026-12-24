-- Tests for «Батл областей» — supabase/migrations/20261207160000_cc_battle.sql
-- (docs/battle.md; ТЗ «Опыт, лиги, достижения и Батл областей», раздел 8,
-- задача 8 плана).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_battle_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …»; the
-- first failing check aborts. Inside one transaction now() does not move, so
-- the tests move the seasons and the times of joining around it instead.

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

-- The error's code (the text before «:»), or null when there is none.
create function pg_temp.error_of(_sql text) returns text language plpgsql as $$
begin
  execute _sql;
  return null;
exception when others then
  return split_part(sqlerrm, ':', 1);
end $$;

-- …01 a traveller, …02 a moderator, …03 an admin, …04 without a nick,
-- …05 banned from the battle, …06 hidden from the ranking, …07 a city not
-- shown, …08 a second traveller, …09 a city shown, …10 a stranger who never
-- joins, …11 and …12 a tie; …101–…160 sixty participants of one region.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7b000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
-- Read as the owner of the test (the tables are closed to the roles).
create function pg_temp.pts(_n integer, _region text, _season uuid default null) returns integer
language sql security definer as $$
  select coalesce((select points from public.battle_season_points
    where user_id = pg_temp.u(_n) and battle_region = _region
      and season_id = coalesce(_season, (select id from public.battle_seasons where names ->> 'ru' = 'Тест'))), 0) $$;
create function pg_temp.has(_n integer, _code text) returns boolean language sql security definer as $$
  select exists (select 1 from public.xp_user_achievements where user_id = pg_temp.u(_n) and code = _code) $$;
create function pg_temp.region(_b jsonb, _code text) returns jsonb language sql immutable as $$
  select r from jsonb_array_elements(_b -> 'regions') r where r ->> 'code' = _code $$;
create function pg_temp.audit(_action text) returns bigint language sql security definer as $$
  select count(*) from public.admin_audit_log where action = _action $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'battle-' || n || '@test.kg', jsonb_build_object('name', 'Участник ' || n), now()
from (select generate_series(1, 12) union all select generate_series(101, 160)) s(n);
update public.profiles set username = 'bt_user_' || right(id::text, 3)
where id in (select pg_temp.u(n) from (select generate_series(1, 12) union all select generate_series(101, 160)) s(n));
update public.profiles set username = null where id = pg_temp.u(4);
update public.profiles set is_moderator = true where id = pg_temp.u(2);
update public.profiles set is_admin = true where id = pg_temp.u(3);
insert into public.xp_restrictions (user_id, battle_banned_until, battle_reason)
values (pg_temp.u(5), now() + interval '3 days', 'Накрутка');

-- The battle is open to everyone; the season of the test runs now.
update public.site_flags set audience = 'all' where key = 'battle';
delete from public.battle_seasons;
insert into public.battle_seasons (names, starts_at, ends_at, status)
values ('{"ru": "Тест", "en": "Test", "ky": "Тест"}', now() - interval '10 days', now() + interval '10 days', 'active');
create temp table season as select id from public.battle_seasons where names ->> 'ru' = 'Тест';
grant select on season to anon, authenticated;

-- ====================================================================
-- 0) The migration
-- ====================================================================
select pg_temp.check(exists (select 1 from public.cc_migration_marks where name = '20261207160000_cc_battle'),
  '0) the migration left its mark');
select pg_temp.check(to_regclass('public.battle_participants') is not null
  and to_regclass('public.battle_seasons') is not null
  and to_regclass('public.battle_season_points') is not null
  and to_regclass('public.battle_season_results') is not null,
  '0) the tables of the battle exist');
select pg_temp.check((select amount from public.xp_rules where code = 'battle_top_per_region') = 50,
  '0) 50 best participants make the points of a region');

-- ====================================================================
-- 1) Joining
-- ====================================================================
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.error_of($$select public.battle_join('naryn', null, false, true)$$) = 'battle_nick_required',
  '1) without a nick one cannot join');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(pg_temp.error_of($$select public.battle_join('naryn', null, false, true)$$) = 'battle_banned',
  '1) a banned person cannot join');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of($$select public.battle_join('mars', null, false, true)$$) = 'battle_region_invalid',
  '1) an unknown region is refused');
select pg_temp.check(pg_temp.error_of($$select public.battle_join('naryn', repeat('ы', 61), false, true)$$) = 'battle_city_too_long',
  '1) a city longer than 60 characters is refused');
select public.battle_join('naryn', '  Кочкор  ', false, true);
select pg_temp.owner();
select pg_temp.check(exists (select 1 from public.battle_participants
    where user_id = pg_temp.u(1) and battle_region = 'naryn' and city = 'Кочкор' and not show_city and show_in_ranking),
  '1) joined Naryn; the city is kept and not shown by default');
select pg_temp.check(pg_temp.has(1, 'battle_join') and pg_temp.has(1, 'pioneer'),
  '1) joining unlocks «battle_join» and, among the first 100, «pioneer»');
select pg_temp.check(pg_temp.pts(1, 'naryn') = 70,
  '1) the bonuses of joining (20 + 50) are the first season points');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of($$select public.battle_join('naryn', null, false, true)$$) = 'battle_already_joined',
  '1) joining twice is refused');
select pg_temp.anon();
select pg_temp.check(pg_temp.error_of($$select public.battle_join('naryn', null, false, true)$$) is not null,
  '1) a guest cannot join');

-- ====================================================================
-- 2) Season points
-- ====================================================================
select pg_temp.owner();
select public.xp_award(pg_temp.u(8), 100, 'booking', 'b8', 'tour_completed');
select pg_temp.act_as(pg_temp.u(8));
select public.battle_join('talas', null, false, true);
select pg_temp.check(pg_temp.pts(8, 'talas') = 70,
  '2) experience earned before joining does not go into the season');
select pg_temp.owner();
select public.xp_award(pg_temp.u(8), 40, 'review', 'r8', 'review');
select pg_temp.check(pg_temp.pts(8, 'talas') = 110, '2) experience after joining does');
select pg_temp.act_as(pg_temp.u(2));
create temp table took as select public.staff_xp_adjust(pg_temp.u(8), -500, 'fake_claim', 'Накрутка') as id;
grant select on took to authenticated;
select pg_temp.check(pg_temp.pts(8, 'talas') = 0,
  '2) a moderator''s take lowers the season points, not below 0');
select pg_temp.act_as(pg_temp.u(3));
select public.staff_xp_reverse((select id from took), 'error_fix', 'Ошибка');
select pg_temp.check(pg_temp.pts(8, 'talas') = 110,
  '2) reversing the take gives back exactly what it took from the season');
select pg_temp.owner();
select public.xp_reverse_source('booking', 'b8');
select pg_temp.check(pg_temp.pts(8, 'talas') = 110,
  '2) reversing a row that never went into the season changes nothing');
select public.xp_award(pg_temp.u(8), 300, 'backfill', 'bf8', 'tour_completed', null, null, null, true);
select pg_temp.check(pg_temp.pts(8, 'talas') = 110,
  '2) experience given retroactively does not go into the season (spec 13)');
select set_config('tourricon.xp_backfill', 'on', true);
select public.xp_award(pg_temp.u(8), 25, 'review', 'r8bf', 'review', null, null, null, true);
select set_config('tourricon.xp_backfill', '', true);
select pg_temp.check(pg_temp.pts(8, 'talas') = 110,
  '2) …nor does anything written while the backfill runs (its achievement bonuses)');
-- Achievements of a season''s results never count into a season.
select public.xp_unlock_achievement(pg_temp.u(8), 'season_top10');
select pg_temp.check(pg_temp.pts(8, 'talas') = 110,
  '2) the bonus of «season_top10» does not go into season points');
select public.xp_reverse_source('achievement', 'season_top10', null, true);
delete from public.xp_user_achievements where user_id = pg_temp.u(8) and code = 'season_top10';
select pg_temp.check(pg_temp.pts(8, 'talas') = 110, '2) …nor does its reversal');

-- ====================================================================
-- 3) Time boundaries (Review Focus 5): [starts_at, ends_at), Bishkek midnight
-- ====================================================================
update public.battle_seasons set ends_at = now() where id = (select id from season);
select public.xp_award(pg_temp.u(8), 5, 'review', 'r8b', 'review');
select pg_temp.check(pg_temp.pts(8, 'talas') = 110,
  '3) a ledger row exactly at ends_at is outside the season');
update public.battle_seasons set starts_at = now(), ends_at = now() + interval '10 days' where id = (select id from season);
select public.xp_award(pg_temp.u(8), 7, 'review', 'r8c', 'review');
select pg_temp.check(pg_temp.pts(8, 'talas') = 117,
  '3) a ledger row exactly at starts_at is inside');
update public.battle_seasons set starts_at = now() - interval '10 days' where id = (select id from season);
insert into public.battle_seasons (names, starts_at, ends_at, status) values
  ('{"ru": "Зима 2031", "en": "Winter 2031", "ky": "Кыш 2031"}',
    '2030-12-20 00:00:00 Asia/Bishkek', '2031-03-01 00:00:00 Asia/Bishkek', 'upcoming'),
  ('{"ru": "Весна 2031", "en": "Spring 2031", "ky": "Жаз 2031"}',
    '2031-03-01 00:00:00 Asia/Bishkek', '2031-06-01 00:00:00 Asia/Bishkek', 'upcoming');
select pg_temp.check(
  public._battle_season_at('2031-02-28 23:59:59.999+06') = (select id from public.battle_seasons where names ->> 'ru' = 'Зима 2031')
  and public._battle_season_at('2031-03-01 00:00:00+06') = (select id from public.battle_seasons where names ->> 'ru' = 'Весна 2031')
  and public._battle_season_at('2031-02-28 18:00:00+00') = (select id from public.battle_seasons where names ->> 'ru' = 'Весна 2031')
  and public._battle_season_at('2031-06-01 00:00:00+06') is null,
  '3) a season that starts at midnight in Bishkek starts at 18:00 UTC; ends_at is the next season''s');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.error_of($$select public.admin_battle_save_season(null,
    '{"ru": "Внахлёст", "en": "Overlap", "ky": "Overlap"}', '2031-02-01 00:00 Asia/Bishkek', '2031-04-01 00:00 Asia/Bishkek')$$)
    = 'battle_season_overlap',
  '3) seasons do not overlap');
select pg_temp.check(pg_temp.error_of($$select public.admin_battle_save_season(null,
    '{"ru": "Наоборот", "en": "Back", "ky": "Back"}', '2031-08-01 00:00 Asia/Bishkek', '2031-07-01 00:00 Asia/Bishkek')$$)
    = 'battle_season_dates',
  '3) a season ends after it starts');
select pg_temp.check(public.admin_battle_save_season(null,
    '{"ru": "Лето 2031", "en": "Summer 2031", "ky": "Жай 2031"}', '2031-06-01 00:00 Asia/Bishkek', '2031-09-01 00:00 Asia/Bishkek') is not null
  and pg_temp.audit('battle.season_save') = 1,
  '3) an admin creates a season right after another; the action is logged');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of($$select public.admin_battle_save_season(null,
    '{"ru": "Осень", "en": "Autumn", "ky": "Күз"}', '2031-09-01 00:00 Asia/Bishkek', '2031-12-01 00:00 Asia/Bishkek')$$) is not null,
  '3) a moderator cannot create seasons');

-- ====================================================================
-- 4) Changing the region: once a season, the points stay
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select public.battle_change_region('chui');
select pg_temp.owner();
select public.xp_award(pg_temp.u(1), 30, 'review', 'r1', 'review');
select pg_temp.check(pg_temp.pts(1, 'chui') = 30 and pg_temp.pts(1, 'naryn') = 70,
  '4) after a change the new points go to the new region, the old stay with the old');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of($$select public.battle_change_region('talas')$$) = 'battle_region_change_limit',
  '4) a second change in the same season is refused');
select public.battle_leave();
select pg_temp.check(pg_temp.error_of($$select public.battle_join('talas', null, false, true)$$) = 'battle_region_change_limit',
  '4) …also by leaving and joining for another region');
select public.battle_join('chui', null, false, true);
select pg_temp.check(pg_temp.pts(1, 'chui') = 30 and pg_temp.pts(1, 'naryn') = 70,
  '4) rejoining for the same region keeps the points; achievements are not given twice');

-- ====================================================================
-- 5) The points of a region: the 50 best; a tie goes to the earlier
-- ====================================================================
select pg_temp.owner();
insert into public.battle_participants (user_id, battle_region, joined_at)
select pg_temp.u(100 + n), 'batken', now() - interval '1 day' from generate_series(1, 60) n;
select public.xp_award(pg_temp.u(100 + n), n, 'review', 'rb' || n, 'review') from generate_series(1, 60) n;
-- The tie: one participant each in Osh region and Jalal-Abad, the same points;
-- Jalal-Abad got them first.
insert into public.battle_participants (user_id, battle_region, joined_at) values
  (pg_temp.u(11), 'osh', now() - interval '1 day'), (pg_temp.u(12), 'jalal_abad', now() - interval '1 day');
select public.xp_award(pg_temp.u(11), 300, 'review', 'r11', 'review');
select public.xp_award(pg_temp.u(12), 300, 'review', 'r12', 'review');
update public.battle_season_points set updated_at = now() - interval '2 hours' where user_id = pg_temp.u(12);
update public.battle_season_points set updated_at = now() - interval '1 hour' where user_id = pg_temp.u(11);
-- Privacy: hidden, a city not shown, a city shown.
insert into public.battle_participants (user_id, battle_region, city, show_city, show_in_ranking, joined_at) values
  (pg_temp.u(6), 'issyk_kul', 'Чолпон-Ата', true, false, now() - interval '1 day'),
  (pg_temp.u(7), 'issyk_kul', 'Каракол', false, true, now() - interval '1 day'),
  (pg_temp.u(9), 'issyk_kul', 'Тюп', true, true, now() - interval '1 day');
select public.xp_award(pg_temp.u(6), 500, 'review', 'r6', 'review');
select public.xp_award(pg_temp.u(7), 400, 'review', 'r7', 'review');
select public.xp_award(pg_temp.u(9), 200, 'review', 'r9', 'review');

select pg_temp.anon();
create temp table guest as select public.get_battle() as b;
grant select on guest to anon, authenticated;
select pg_temp.check((select (b ->> 'open')::boolean and b -> 'season' ->> 'id' = (select id::text from season) from guest),
  '5) a guest gets the open battle and the current season');
select pg_temp.check((select jsonb_array_length(b -> 'regions') from guest) = 9,
  '5) nine regions');
select pg_temp.check((select (pg_temp.region(b, 'batken') ->> 'points')::int = 1775
    and (pg_temp.region(b, 'batken') ->> 'participants')::int = 60
    and (pg_temp.region(b, 'batken') ->> 'place')::int = 1 from guest),
  '5) a region of 60 counts its 50 best: 11 + … + 60 = 1775');
select pg_temp.check((select (pg_temp.region(b, 'batken') ->> 'avg')::int = 30 from guest),
  '5) …and «on average per participant» is the points over the participants');
select pg_temp.check((select (pg_temp.region(b, 'jalal_abad') ->> 'place')::int
    < (pg_temp.region(b, 'osh') ->> 'place')::int from guest),
  '5) a tie: the region that got its points first is higher');
select pg_temp.check((select (pg_temp.region(b, 'osh') ->> 'few')::boolean
    and not (pg_temp.region(b, 'batken') ->> 'few')::boolean from guest),
  '5) a region with fewer than 3 participants is marked «be the first»');

-- ====================================================================
-- 6) Privacy (Review Focus 3)
-- ====================================================================
select pg_temp.check((select b -> 'me' = 'null'::jsonb from guest), '6) a guest has no «me»');
select pg_temp.check((select position('bt_user_006' in b::text) = 0 from guest),
  '6) a guest never sees the nick of a hidden participant');
select pg_temp.check((select exists (select 1 from jsonb_array_elements(b -> 'top') t
    where (t ->> 'hidden')::boolean and (t ->> 'points')::int = 500 and t ->> 'nick' is null and t ->> 'league' is null) from guest),
  '6) …he is «a hidden participant» with his points');
select pg_temp.check((select position('Каракол' in b::text) = 0 and position('Чолпон-Ата' in b::text) = 0 from guest),
  '6) a city without consent, and the city of a hidden participant, are not shown');
select pg_temp.check((select exists (select 1 from jsonb_array_elements(b -> 'top') t
    where t ->> 'nick' = 'bt_user_009' and t ->> 'city' = 'Тюп') from guest),
  '6) a city with consent is shown');
select pg_temp.check((select position('7b000000' in b::text) = 0 from guest),
  '6) no user ids in the answer');
select pg_temp.check((select count(*) = 1 and min((t ->> 'points')::int) = 100 and min(t ->> 'region') = 'chui'
    from guest, jsonb_array_elements(b -> 'top') t where t ->> 'nick' = 'bt_user_001'),
  '6) «Все»: who changed the region is one row, his season''s points in all regions, under the region he plays for');
select pg_temp.check(position('bt_user_001' in public.get_battle(null, 'naryn')::text) = 0
  and (pg_temp.region(public.get_battle(), 'naryn') ->> 'points')::int = 70,
  '6) the old region''s list no longer shows him; his points stay with it');
select pg_temp.check((select position('Кочкор' in public.get_battle(null, 'chui')::text) = 0),
  '6) a city not shown stays hidden in the region''s list too');
select pg_temp.act_as(pg_temp.u(10));
select pg_temp.check(position('bt_user_006' in public.get_battle()::text) = 0
  and position('Каракол' in public.get_battle()::text) = 0,
  '6) a signed-in stranger does not see them either');
select pg_temp.check(public.get_battle() -> 'me' ->> 'joined' = 'false'
  and (public.get_battle() -> 'me' ->> 'has_nick')::boolean,
  '6) a signed-in non-participant gets «not joined» and whether he has a nick');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(public.get_battle() -> 'me' ->> 'region' = 'issyk_kul'
  and (public.get_battle() -> 'me' ->> 'region_place')::int = 1
  and (public.get_battle() -> 'me' ->> 'points')::int = 500,
  '6) a hidden participant sees his own place');
select pg_temp.check(pg_temp.error_of('select * from public.battle_participants') is not null
  and pg_temp.error_of('select * from public.battle_season_points') is not null,
  '6) the tables are closed: only get_battle reads them');
select pg_temp.act_as(pg_temp.u(7));
select public.battle_update_visibility(null, false);
select pg_temp.anon();
select pg_temp.check(position('bt_user_007' in public.get_battle()::text) = 0,
  '6) hiding oneself takes the nick out of the ranking');
select pg_temp.act_as(pg_temp.u(7));
select public.battle_update_visibility(true, true);
select pg_temp.anon();
select pg_temp.check(position('Каракол' in public.get_battle()::text) > 0,
  '6) showing the city by choice shows it');
select pg_temp.act_as(pg_temp.u(7));
select public.battle_leave();
select pg_temp.anon();
select pg_temp.check(position('bt_user_007' in public.get_battle()::text) = 0
  and (pg_temp.region(public.get_battle(), 'issyk_kul') ->> 'participants')::int = 2,
  '6) who left is out of the ranking and the participants');

-- ====================================================================
-- 7) A ban stops the points
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select public.staff_xp_restrict(pg_temp.u(9), 'battle', 7, 'Накрутка');
select pg_temp.owner();
select public.xp_award(pg_temp.u(9), 50, 'review', 'r9b', 'review');
select pg_temp.check(pg_temp.pts(9, 'issyk_kul') = 200, '7) a banned participant earns no season points');
select pg_temp.act_as(pg_temp.u(2));
select public.staff_xp_adjust(pg_temp.u(9), -150, 'fake_claim', 'Накрутка');
select pg_temp.check(pg_temp.pts(9, 'issyk_kul') = 50, '7) …but a moderator''s take still lowers them');
select pg_temp.act_as(pg_temp.u(9));
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.get_battle(null, 'issyk_kul') -> 'top') t
    where (t ->> 'me')::boolean)
  and public.get_battle() -> 'me' ->> 'region_place' is null,
  '7) a banned participant is out of «Лучшие»');
select pg_temp.act_as(pg_temp.u(9));
select pg_temp.check(pg_temp.error_of($$select public.battle_change_region('naryn')$$) = 'battle_banned',
  '7) …and cannot change the region');

-- ====================================================================
-- 8) The flag
-- ====================================================================
select pg_temp.owner();
update public.site_flags set audience = 'off' where key = 'battle';
select pg_temp.act_as(pg_temp.u(10));
select pg_temp.check(pg_temp.error_of($$select public.battle_join('naryn', null, false, true)$$) = 'battle_closed',
  '8) with the flag off nobody joins');
select pg_temp.anon();
select pg_temp.check(public.get_battle() = '{"open": false}'::jsonb, '8) …and get_battle tells only that it is closed');
select pg_temp.owner();
update public.site_flags set audience = 'staff' where key = 'battle';
select pg_temp.anon();
select pg_temp.check(public.get_battle() = '{"open": false}'::jsonb, '8) at the staff stage a guest sees nothing');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((public.get_battle() ->> 'open')::boolean, '8) …a moderator does');
select pg_temp.owner();
update public.site_flags set audience = 'percent', percent = 10 where key = 'battle';
select pg_temp.anon();
select pg_temp.check((public.get_battle() ->> 'open')::boolean, '8) a share of visitors: the database lets everyone in');

-- ====================================================================
-- 9) Closing the season (pg_cron battle-close-seasons)
-- ====================================================================
select pg_temp.owner();
-- Inside the transaction now() stands still: the joins of the test happened
-- «now», and the season is moved to have ended an hour ago — they belong in it.
update public.battle_participants set joined_at = now() - interval '2 hours' where joined_at > now() - interval '1 hour';
update public.battle_seasons set starts_at = now() - interval '20 days', ends_at = now() - interval '1 hour'
where id = (select id from season);
select pg_temp.check(public.battle_close_seasons() = 1, '9) the job closes the season whose time is up');
select pg_temp.check((select status from public.battle_seasons where id = (select id from season)) = 'finished'
  and (select count(*) from public.battle_season_results where season_id = (select id from season)) = 9,
  '9) the season is finished with a result for every region');
select pg_temp.check((select battle_region from public.battle_season_results
    where season_id = (select id from season) and place = 1) = 'batken',
  '9) the winner is the region with the most points');
select pg_temp.check(pg_temp.has(160, 'season_champion') and pg_temp.has(160, 'season_top10')
  and pg_temp.has(151, 'season_top10') and not pg_temp.has(150, 'season_top10')
  and not pg_temp.has(159, 'season_champion'),
  '9) the best of a region is its champion; the ten best are its top 10');
select pg_temp.check(pg_temp.has(6, 'season_champion') and pg_temp.has(12, 'season_champion'),
  '9) a hidden participant gets his achievements too');
select pg_temp.check((select count(*) from public.xp_user_achievements where code = 'region_winner') = 60,
  '9) everyone with points in the winning region gets «region_winner»');
select pg_temp.check(not pg_temp.has(7, 'season_top10'), '9) who left gets no place');
select pg_temp.check(not pg_temp.has(9, 'season_top10') and not pg_temp.has(9, 'season_champion'),
  '9) a participant banned from the battle gets no achievements of the results');
select pg_temp.check((select payload ->> 'region' = 'chui' and (payload ->> 'points')::int = 30
    from public.xp_events where kind = 'season_result' and user_id = pg_temp.u(1)
      and payload ->> 'season_id' = (select id::text from season))
  and (select participants from public.battle_season_results
    where season_id = (select id from season) and battle_region = 'naryn') = 0,
  '9) who changed the region is ranked in the region he plays for, not in the old one');
select pg_temp.check((select count(*) from public.battle_season_members where season_id = (select id from season)) = 66,
  '9) the members at the close are kept for the recount');
select pg_temp.check((select count(*) from public.xp_events where kind = 'season_result'
    and payload ->> 'season_id' = (select id::text from season)) = 66
  and exists (select 1 from public.xp_events where kind = 'season_result' and user_id = pg_temp.u(160)
    and (payload ->> 'region_place')::int = 1 and (payload ->> 'place')::int = 1),
  '9) the participants are told the result');
create temp table before_close as
  select (select count(*) from public.xp_user_achievements) as a, (select count(*) from public.xp_events) as e,
         (select count(*) from public.xp_ledger) as l;
select pg_temp.check(public.battle_close_seasons() = 0
  and (select count(*) from public.xp_user_achievements) = (select a from before_close)
  and (select count(*) from public.xp_events) = (select e from before_close)
  and (select count(*) from public.xp_ledger) = (select l from before_close),
  '9) running the job again changes nothing');
select pg_temp.check(pg_temp.pts(160, 'batken') = 60, '9) the bonuses of the results did not go into the season');
select pg_temp.anon();
select pg_temp.check(public.get_battle((select id from season)) -> 'season' ->> 'status' = 'finished'
  and public.get_battle((select id from season)) ->> 'winner' = 'batken'
  and jsonb_array_length(public.get_battle((select id from season), 'batken') -> 'top') = 10
  and not (pg_temp.region(public.get_battle((select id from season)), 'osh') ->> 'few')::boolean,
  '9) a past season: the winner and the top 10 of a region; no «be the first» in it');

-- ====================================================================
-- 10) Recounting within 7 days
-- ====================================================================
select pg_temp.owner();
-- Moderation finds the champion of Batken cheated: his 60 are reversed.
select public.xp_reverse_source('review', 'rb60');
select pg_temp.check(pg_temp.pts(160, 'batken') = 0,
  '10) a reversal within 7 days after the end changes the season''s points');
-- The next season has begun; №158 earned 20 in it.
insert into public.battle_seasons (names, starts_at, ends_at, status)
values ('{"ru": "Следующий", "en": "Next", "ky": "Кийинки"}', now() - interval '1 hour', now() + interval '10 days', 'active');
select public.xp_award(pg_temp.u(158), 20, 'review', 'rb158n', 'review');
select pg_temp.check(pg_temp.pts(158, 'batken', (select id from public.battle_seasons where names ->> 'ru' = 'Следующий')) = 20,
  '10) the new season counts on');
select pg_temp.act_as(pg_temp.u(2));
create temp table took158 as select public.staff_xp_adjust(pg_temp.u(158), -70, 'fake_claim', 'Накрутка') as id;
grant select on took158 to authenticated;
select pg_temp.owner();
select pg_temp.check(pg_temp.pts(158, 'batken') = 0
  and pg_temp.pts(158, 'batken', (select id from public.battle_seasons where names ->> 'ru' = 'Следующий')) = 8,
  '10) a take within 7 days after the end takes from the finished season first, the rest from the new one');
-- №151 leaves after the close; №10 joins after it.
select pg_temp.act_as(pg_temp.u(151));
select public.battle_leave();
select pg_temp.act_as(pg_temp.u(10));
select public.battle_join('naryn', null, false, true);
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of($$select public.admin_battle_recalc_season((select id from season))$$) is not null,
  '10) a moderator cannot recount');
select pg_temp.act_as(pg_temp.u(3));
select public.admin_battle_recalc_season((select id from season));
select pg_temp.check(not pg_temp.has(160, 'season_champion') and not pg_temp.has(160, 'season_top10')
  and pg_temp.has(159, 'season_champion') and pg_temp.has(150, 'season_top10')
  and not pg_temp.has(158, 'season_top10'),
  '10) the recount moves the achievements to who earned them');
select pg_temp.check(pg_temp.has(151, 'season_top10') and pg_temp.has(151, 'region_winner'),
  '10) who left after the close keeps what the season gave him');
select pg_temp.owner();
select pg_temp.check((select participants from public.battle_season_results
    where season_id = (select id from season) and battle_region = 'batken') = 60
  and (select participants from public.battle_season_results
    where season_id = (select id from season) and battle_region = 'naryn') = 0,
  '10) the recount counts the participants at the close, not today''s');
select pg_temp.owner();
select pg_temp.check((select points from public.battle_season_results
    where season_id = (select id from season) and battle_region = 'batken') = 1676
  and pg_temp.audit('battle.season_recalc') = 1,
  '10) …and the results (9 + … + 57 + 59 = 1676); the action is logged');
select pg_temp.owner();
update public.battle_seasons set starts_at = now() - interval '40 days', ends_at = now() - interval '8 days'
where id = (select id from season);
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.error_of($$select public.admin_battle_recalc_season((select id from season))$$) = 'battle_recalc_expired',
  '10) on the 8th day the result can no longer be recounted');
select pg_temp.owner();
select public.xp_reverse_source('review', 'rb59');
select pg_temp.check(pg_temp.pts(159, 'batken') = 59, '10) …nor changed by reversals');

-- ====================================================================
-- 11) Rights
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of('select public.battle_close_seasons()') is not null
  and pg_temp.error_of('select public._battle_season_at(now())') is not null,
  '11) the job and the helpers are not callable by a traveller');
select pg_temp.check(pg_temp.error_of('select public.admin_battle_seasons()') is not null,
  '11) the admin list of seasons is the admin''s');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(jsonb_array_length(public.admin_battle_seasons()) = 5,
  '11) an admin lists every season');

-- ====================================================================
-- 12) Account deletion: the battle rows go with the account
-- ====================================================================
select pg_temp.owner();
delete from auth.users where id = pg_temp.u(1);
select pg_temp.check(not exists (select 1 from public.battle_participants where user_id = pg_temp.u(1))
  and not exists (select 1 from public.battle_season_points where user_id = pg_temp.u(1)),
  '12) a deleted account takes its participation and season points');

-- ====================================================================
-- 13) my_battle_region: the home page's one line, without get_battle (health audit HA-0072)
-- ====================================================================
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check(public.my_battle_region() ->> 'region' = public.get_battle() -> 'me' ->> 'region'
    and (public.my_battle_region() ->> 'points')::int = (public.get_battle() -> 'me' ->> 'points')::int,
  '13) a participant: the region and the season points, as get_battle says');
select public.battle_leave();
select pg_temp.check(public.my_battle_region() is null and not (public.get_battle() -> 'me' ->> 'joined')::boolean,
  '13) who has left the battle: nothing');
select pg_temp.owner();
update public.battle_participants set left_at = null where user_id = pg_temp.u(8);
update public.site_flags set audience = 'off', percent = null where key = 'battle';
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check(public.my_battle_region() is null, '13) the flag is off: nothing');
select pg_temp.anon();
select pg_temp.check(pg_temp.error_of('select public.my_battle_region()') is not null, '13) a guest does not ask');
select pg_temp.owner();

rollback;
