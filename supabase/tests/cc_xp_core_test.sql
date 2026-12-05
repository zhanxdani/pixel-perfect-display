-- Tests for the core of experience (XP) — supabase/migrations/20261206100000_cc_xp_core.sql
-- (docs/xp.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_xp_core_test.sql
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

-- The error's code (the text before «:»), or null when there is none.
create function pg_temp.error_of(_sql text) returns text language plpgsql as $$
begin
  execute _sql;
  return null;
exception when others then
  return split_part(sqlerrm, ':', 1);
end $$;

-- …01 a traveller, …02 a moderator, …03 an admin, …04 a stranger,
-- …05 a second moderator, …06 a friend of …01, …07 a blocked account.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7f000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
-- Read as the owner of the test: traveller_xp shows each person only his own row.
create function pg_temp.total(_n integer) returns integer language sql security definer as $$
  select coalesce((select total from public.traveller_xp where user_id = pg_temp.u(_n)), 0) $$;
create function pg_temp.audit(_action text, _admin uuid default null) returns bigint language sql security definer as $$
  select count(*) from public.admin_audit_log where action = _action and (_admin is null or admin_id = _admin) $$;
create function pg_temp.league(_n integer) returns text language sql security definer as $$
  select coalesce((select league_code from public.traveller_xp where user_id = pg_temp.u(_n)), 'bronze') $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'xp-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 7) n;
update public.profiles set username = 'xp_user_' || right(id::text, 1) where id in (select pg_temp.u(n) from generate_series(1, 7) n);
update public.profiles set is_moderator = true where id in (pg_temp.u(2), pg_temp.u(5));
update public.profiles set is_admin = true where id = pg_temp.u(3);
update public.profiles set status = 'blocked' where id = pg_temp.u(7);
insert into public.friendships (user_low, user_high, status, requested_by, accepted_at)
values (least(pg_temp.u(1), pg_temp.u(6)), greatest(pg_temp.u(1), pg_temp.u(6)), 'accepted', pg_temp.u(1), now());

-- ====================================================================
-- 0) The migration
-- ====================================================================
select pg_temp.check(exists (select 1 from public.cc_migration_marks where name = '20261206100000_cc_xp_core'),
  '0) the migration left its mark');
select pg_temp.check((select count(*) from public.xp_leagues) = 6, '0) six leagues');
select pg_temp.check((select array_agg(code order by threshold) from public.xp_leagues)
    = array['bronze', 'silver', 'gold', 'platinum', 'diamond', 'legend']
  and (select array_agg(threshold order by threshold) from public.xp_leagues) = array[0, 300, 1000, 2500, 5000, 10000]
  and (select array_agg((perks ->> 'esim_percent')::int order by threshold) from public.xp_leagues) = array[0, 3, 5, 7, 10, 12],
  '0) leagues: codes, thresholds and eSIM discounts of the spec');
select pg_temp.check((select count(*) from public.xp_achievements) = 24, '0) 24 achievements');
select pg_temp.check(not exists (select 1 from public.xp_achievements a, unnest(array['ru', 'en', 'ky']) l
    where coalesce(a.names ->> l, '') = '' or coalesce(a.share_texts ->> l, '') = ''
       or coalesce(a.descriptions ->> l, '') = ''),
  '0) every achievement has a name, a share text and a condition in ru, en and ky');
select pg_temp.check((select bonus from public.xp_achievements where code = 'first_tour') = 50
  and (select bonus from public.xp_achievements where code = 'legend') = 0
  and (select rarity from public.xp_achievements where code = 'lenin_peak') = 'legendary',
  '0) achievement bonuses and rarities of the spec');
select pg_temp.check((select count(*) from public.battle_regions) = 9
  and (select array_agg(code order by sort) from public.battle_regions)
    = array['bishkek', 'osh_city', 'chui', 'issyk_kul', 'naryn', 'talas', 'jalal_abad', 'osh', 'batken']
  and (select count(*) from public.battle_regions where is_city) = 2,
  '0) nine battle regions, two of them cities');
select pg_temp.check((select amount from public.xp_rules where code = 'tour_completed') = 100
  and (select amount from public.xp_rules where code = 'moderator_action_max') = 500
  and (select amount from public.xp_rules where code = 'moderator_daily_max') = 2000,
  '0) rules of the spec');
select pg_temp.check((select count(*) from public.site_flags
    where key in ('battle', 'xp_claims', 'league_discounts') and audience = 'off') = 3,
  '0) flags battle, xp_claims, league_discounts exist and are off');
select pg_temp.check(public._section_visibility(pg_temp.u(1), 'achievements') = 'everyone',
  '0) the «Achievements» section is open to everyone by default');

-- The place tags as the migration seeds them: the same rule on test places.
create temp table places (name_ru text, name_en text, tags text[]);
insert into places values
  ('Пик Ленина', 'Lenin Peak', '{lenin_peak}'),
  ('Базовый лагерь пика Ленина', 'Lenin Peak base camp', '{}'),
  ('Ленинское', 'Leninskoye', '{}'),
  ('Озеро Иссык-Куль', 'Issyk-Kul Lake', '{issyk_kul}'),
  ('Ыссык-Куль', 'Ysyk-Köl', '{issyk_kul}'),
  ('Сон-Куль', 'Song-Kol', '{son_kul}');
select pg_temp.check(public._xp_place_tags_for(p.name_ru, p.name_en, null) = p.tags,
  '0) place tags: ' || p.name_ru || ' → ' || p.tags::text)
from places p;

-- ====================================================================
-- 1) xp_award: totals, repeats, leagues
-- ====================================================================
select pg_temp.check(public.xp_award(pg_temp.u(1), 100, 'booking', 'b1', 'tour_completed') is not null
  and pg_temp.total(1) = 100 and pg_temp.league(1) = 'bronze',
  '1) an award: total 100, league bronze');
select pg_temp.check(public.xp_award(pg_temp.u(1), 100, 'booking', 'b1', 'tour_completed') is null
  and pg_temp.total(1) = 100,
  '1) the same rule for the same booking again: null, total unchanged');
select pg_temp.check(public.xp_award(pg_temp.u(1), 50, 'booking', 'b1', 'tour_multiday') is not null
  and pg_temp.total(1) = 150,
  '1) another rule for the same booking counts');
select public.xp_award(pg_temp.u(1), 150, 'review', 'r1', 'review');
select pg_temp.check(pg_temp.total(1) = 300 and pg_temp.league(1) = 'silver',
  '1) at 300 the league is silver');
select pg_temp.check(exists (select 1 from public.xp_events
    where user_id = pg_temp.u(1) and kind = 'league_up' and payload ->> 'to' = 'silver' and not quiet),
  '1) …and a league_up event is written');
select pg_temp.check(public.xp_league_for(0) = 'bronze' and public.xp_league_for(299) = 'bronze'
  and public.xp_league_for(1000) = 'gold' and public.xp_league_for(10000) = 'legend',
  '1) xp_league_for by thresholds');

-- ====================================================================
-- 2) Taking more than there is (Review Focus 2)
-- ====================================================================
select public.xp_award(pg_temp.u(4), 120, 'booking', 'b4', 'tour_completed');
create temp table took as
  select public.xp_award(pg_temp.u(4), -500, 'manual', null, 'manual', pg_temp.u(3), 'rules_violation', 'тест') as id;
grant select on took to authenticated;
select pg_temp.check(pg_temp.total(4) = 0
  and (select amount from public.xp_ledger where id = (select id from took)) = -120,
  '2) 120 − 500: total 0, the ledger holds −120 really taken');
select pg_temp.check(public.xp_reverse((select id from took)) is not null and pg_temp.total(4) = 120,
  '2) reversing the take gives back exactly 120');
select pg_temp.check(public.xp_reverse((select id from took)) is null and pg_temp.total(4) = 120,
  '2) a second reversal: null, nothing changes');
select pg_temp.check((select reversed_by from public.xp_ledger where id = (select id from took)) is not null,
  '2) the reversed row knows its reversal');

-- ====================================================================
-- 3) xp_reverse_source; awarding again after a reversal
-- ====================================================================
select pg_temp.check(public.xp_reverse_source('booking', 'b1') = 2 and pg_temp.total(1) = 150,
  '3) xp_reverse_source reverses both rows of the booking');
select pg_temp.check(public.xp_reverse_source('booking', 'b1') = 0 and pg_temp.total(1) = 150,
  '3) …again: nothing left to reverse');
select pg_temp.check(pg_temp.league(1) = 'bronze'
  and exists (select 1 from public.xp_events where user_id = pg_temp.u(1) and kind = 'league_down'),
  '3) the league falls back to bronze with a league_down event');
select pg_temp.check(public.xp_award(pg_temp.u(1), 100, 'booking', 'b1', 'tour_completed') is not null
  and pg_temp.total(1) = 250,
  '3) after the reversal the booking can count once more');
select public.xp_reverse_source('booking', 'b1');

-- ====================================================================
-- 4) Achievements
-- ====================================================================
select pg_temp.check(public.xp_unlock_achievement(pg_temp.u(1), 'first_tour') and pg_temp.total(1) = 200,
  '4) first_tour unlocks with its 50 bonus');
select pg_temp.check(not public.xp_unlock_achievement(pg_temp.u(1), 'first_tour') and pg_temp.total(1) = 200,
  '4) …only once');
select pg_temp.check((select ledger_id is not null from public.xp_user_achievements
    where user_id = pg_temp.u(1) and code = 'first_tour')
  and exists (select 1 from public.xp_events where user_id = pg_temp.u(1) and kind = 'achievement_unlocked'
    and payload ->> 'code' = 'first_tour'),
  '4) the unlock keeps its ledger row and writes an event');
update public.xp_achievements set enabled = false where code = 'tours_5';
select pg_temp.check(not public.xp_unlock_achievement(pg_temp.u(1), 'tours_5')
  and not exists (select 1 from public.xp_user_achievements where user_id = pg_temp.u(1) and code = 'tours_5'),
  '4) a switched-off achievement is not given');
update public.xp_achievements set enabled = true where code = 'tours_5';
select public.xp_award(pg_temp.u(6), 10000, 'backfill', 'x', 'backfill', null, null, null, true);
select pg_temp.check(pg_temp.league(6) = 'legend'
  and exists (select 1 from public.xp_user_achievements where user_id = pg_temp.u(6) and code = 'legend')
  and (select bool_and(quiet) from public.xp_events where user_id = pg_temp.u(6)),
  '4) reaching legend unlocks «legend»; quiet awards write quiet events');
update public.xp_achievements set enabled = false where code = 'legend';
select public.xp_award(pg_temp.u(5), 10000, 'backfill', 'x5', 'backfill', null, null, null, true);
update public.xp_achievements set enabled = true where code = 'legend';
select public.xp_award(pg_temp.u(5), 1, 'backfill', 'y5', 'backfill', null, null, null, true);
select pg_temp.check(exists (select 1 from public.xp_user_achievements where user_id = pg_temp.u(5) and code = 'legend'),
  '4) «legend» switched on later is given at the next award inside the league');
select public.xp_reverse_source('backfill', 'x5', null, true);
select pg_temp.check(pg_temp.league(5) = 'bronze'
  and (select bool_and(quiet) from public.xp_events where user_id = pg_temp.u(5) and kind = 'league_down'),
  '4) reversing a quiet award can be quiet too');
select pg_temp.check(public.xp_award(pg_temp.u(7), -10, 'manual', null, 'manual') is null
  and not exists (select 1 from public.xp_ledger where user_id = pg_temp.u(7)),
  '4) taking from nothing writes no row');
select pg_temp.check(not exists (select 1 from public.xp_events where payload ? 'ledger_id'),
  '4) events carry no ledger ids');

-- ====================================================================
-- 5) Who sees the ledger
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of('select count(*) from public.xp_ledger') is not null,
  '5) a traveller cannot read xp_ledger');
select pg_temp.check(pg_temp.error_of('select * from public.staff_xp_ledger()') = 'moderator_only',
  '5) a traveller cannot call staff_xp_ledger');
select pg_temp.check(pg_temp.error_of($$select public.xp_award(pg_temp.u(1), 1000, 'manual', null, 'manual')$$) is not null,
  '5) xp_award is not callable by authenticated');
select pg_temp.check(pg_temp.error_of($$select public.xp_reverse(1)$$) is not null
  and pg_temp.error_of($$select public.xp_unlock_achievement(pg_temp.u(1), 'tours_20')$$) is not null
  and pg_temp.error_of($$select public.xp_reverse_source('booking', 'b1')$$) is not null,
  '5) xp_reverse, xp_unlock_achievement, xp_reverse_source are not callable either');
select pg_temp.check(pg_temp.error_of('select * from public.xp_rules') is not null
  and pg_temp.error_of('select * from public.xp_restrictions') is not null
  and pg_temp.error_of('select * from public.xp_events') is not null,
  '5) rules, restrictions and events are closed to the traveller');
select pg_temp.check((select count(*) from public.traveller_xp) = 1
  and (select user_id from public.traveller_xp) = pg_temp.u(1),
  '5) traveller_xp: only the own row');
select pg_temp.check((select bool_and(user_id = pg_temp.u(1)) from public.xp_user_achievements),
  '5) xp_user_achievements: only the own rows');
select pg_temp.check(not (public.get_my_xp() ?| array['ledger', 'reason_code', 'comment', 'actor_id']),
  '5) get_my_xp has no ledger fields');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select count(*) from public.staff_xp_ledger(pg_temp.u(4))) = 3,
  '5) a moderator reads the ledger of a person');
select pg_temp.check((select nick from public.staff_xp_ledger(pg_temp.u(4)) limit 1) = 'xp_user_4'
  and (select actor_nick from public.staff_xp_ledger(pg_temp.u(4), 'manual') where reverses_id is null) = 'xp_user_3',
  '5) …with nicks of the person and of who acted');
select pg_temp.check((select count(*) from public.staff_xp_ledger(p_limit => 2)) = 2
  and (select min(id) from public.staff_xp_ledger(p_limit => 2))
    > (select max(id) from public.staff_xp_ledger(p_before_id => (select min(id) from public.staff_xp_ledger(p_limit => 2)))),
  '5) the ledger pages by id');

-- ====================================================================
-- 6) staff_xp_adjust: limits (Review Focus 4)
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_adjust(pg_temp.u(4), 501, 'community_help', 'Помог')$$) = 'xp_action_limit',
  '6) a moderator cannot give 501 at once');
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_adjust(pg_temp.u(4), 100, 'nonsense', 'Помог')$$) = 'xp_reason_invalid',
  '6) the reason comes from the list');
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_adjust(pg_temp.u(4), 100, 'community_help', '  ')$$) = 'xp_comment_required',
  '6) the comment is required');
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_adjust(pg_temp.u(2), 100, 'community_help', 'Себе')$$) = 'xp_self_forbidden',
  '6) a moderator cannot give experience to himself');
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_adjust(pg_temp.u(4), 0, 'community_help', 'Ноль')$$) = 'xp_amount_invalid',
  '6) zero is not an adjustment');
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_adjust(pg_temp.u(5), 100, 'community_help', 'Коллеге')$$) = 'moderator_target_forbidden'
  and pg_temp.error_of($$select public.staff_xp_adjust(pg_temp.u(3), -100, 'rules_violation', 'Админу')$$) = 'moderator_target_forbidden',
  '6) a moderator cannot change the experience of other staff');
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_adjust(pg_temp.u(7), -100, 'rules_violation', 'Нечего')$$) = 'xp_nothing_to_take',
  '6) taking from a person with nothing is refused');
select public.staff_xp_adjust(pg_temp.u(4), 500, 'community_help', 'Помог ' || n) from generate_series(1, 3) n;
create temp table mod_own as select public.staff_xp_adjust(pg_temp.u(4), -500, 'rules_violation', 'Нарушил') as id;
select pg_temp.check(pg_temp.total(4) = 1120, '6) four adjustments of 500 pass');
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_adjust(pg_temp.u(4), 1, 'community_help', 'Ещё')$$) = 'xp_daily_limit',
  '6) the fifth hits the daily limit of 2000');
select pg_temp.check(pg_temp.audit('xp.adjust', pg_temp.u(2)) = 4,
  '6) every adjustment is in the admin log');
select pg_temp.owner();
delete from public.xp_rules where code = 'moderator_daily_max';
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_adjust(pg_temp.u(4), 1, 'community_help', 'Ещё')$$) = 'xp_daily_limit',
  '6) without its rule row the daily limit still holds (2000)');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(public.staff_xp_adjust(pg_temp.u(4), 10, 'promo', 'Акция') is not null,
  '6) the daily limit is per moderator');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(public.staff_xp_adjust(pg_temp.u(4), 5000, 'promo', 'Большая акция') is not null
  and pg_temp.total(4) = 6130,
  '6) an admin gives 5000 at once');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_adjust(pg_temp.u(4), 10, 'promo', 'Акция')$$) = 'moderator_only',
  '6) a traveller cannot adjust');

-- ====================================================================
-- 7) staff_xp_reverse
-- ====================================================================
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_reverse((select id from mod_own), 'error_fix', 'Ошибка')$$) = 'xp_reverse_forbidden',
  '7) a moderator cannot reverse another moderator''s adjustment');
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_reverse((select id from took), 'error_fix', 'Ошибка')$$) = 'xp_reverse_forbidden',
  '7) …nor an admin''s');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.staff_xp_reverse((select id from mod_own), 'error_fix', 'Ошибся') is not null
  and pg_temp.total(4) = 6630,
  '7) a moderator reverses his own adjustment within 24 h');
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_reverse((select id from mod_own), 'error_fix', 'Ещё раз')$$) = 'xp_already_reversed',
  '7) …once');
select pg_temp.owner();
create temp table old_own as
  select public.xp_award(pg_temp.u(4), 20, 'manual', null, 'manual', pg_temp.u(2), 'promo', 'Старое') as id;
update public.xp_ledger set created_at = now() - interval '25 hours' where id = (select id from old_own);
grant select on mod_own, old_own to authenticated;
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_reverse((select id from old_own), 'error_fix', 'Поздно')$$) = 'xp_reverse_forbidden',
  '7) …but not after 24 h');
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_reverse((select id from public.staff_xp_ledger(pg_temp.u(4), 'booking') limit 1), 'error_fix', 'Тур')$$) = 'xp_reverse_forbidden',
  '7) a moderator cannot reverse an automatic award');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(public.staff_xp_reverse((select id from old_own), 'error_fix', 'Админ') is not null
  and public.staff_xp_reverse((select id from public.staff_xp_ledger(pg_temp.u(4), 'booking') limit 1), 'error_fix', 'Админ') is not null,
  '7) an admin reverses anything');
select pg_temp.check(pg_temp.audit('xp.reverse') = 3,
  '7) reversals are in the admin log');

-- ====================================================================
-- 8) staff_xp_restrict
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_restrict(pg_temp.u(4), 'battle', 31, 'Накрутка')$$) = 'xp_restrict_limit',
  '8) a moderator restricts for 30 days at most');
select public.staff_xp_restrict(pg_temp.u(4), 'battle', 30, 'Накрутка');
select pg_temp.owner();
select pg_temp.check((select battle_banned_until > now() + interval '29 days' and claims_banned_until is null
    from public.xp_restrictions where user_id = pg_temp.u(4)),
  '8) the battle is closed for 30 days, claims stay open');
select pg_temp.act_as(pg_temp.u(3));
select public.staff_xp_restrict(pg_temp.u(4), 'claims', 365, 'Фальшивые заявки');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_restrict(pg_temp.u(4), 'claims', 0, null)$$) = 'xp_restrict_limit',
  '8) a moderator cannot lift an admin''s longer restriction');
select public.staff_xp_restrict(pg_temp.u(4), 'battle', 0, null);
select pg_temp.owner();
select pg_temp.check((select battle_banned_until is null and claims_banned_until is not null
    and claims_reason = 'Фальшивые заявки' and claims_set_by = pg_temp.u(3)
    from public.xp_restrictions where user_id = pg_temp.u(4)),
  '8) p_days = 0 lifts the restriction; the other kind keeps its reason and author');
update public.xp_restrictions set claims_banned_until = now() + interval '10 days' where user_id = pg_temp.u(4);
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_restrict(pg_temp.u(4), 'claims', 0, null)$$) = 'xp_restrict_limit',
  '8) …even when less than 30 days of it are left');
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_restrict(pg_temp.u(3), 'battle', 1, 'Админу')$$) = 'moderator_target_forbidden',
  '8) a moderator cannot restrict staff');
select pg_temp.check(pg_temp.error_of($$select public.staff_xp_restrict(pg_temp.u(4), 'chat', 1, 'x')$$) is not null,
  '8) only battle and claims');

-- ====================================================================
-- 9) Site functions: get_my_xp, get_traveller_xp, get_xp_catalog, events
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((public.get_my_xp() ->> 'total')::int = 200 and public.get_my_xp() ->> 'league' = 'bronze'
  and public.get_my_xp() ->> 'next_league' = 'silver' and (public.get_my_xp() ->> 'next_threshold')::int = 300,
  '9) get_my_xp: total, league and the next one');
select pg_temp.check(jsonb_array_length(public.get_my_xp() -> 'achievements') = 1
  and public.get_my_xp() -> 'achievements' -> 0 ->> 'code' = 'first_tour',
  '9) get_my_xp: the own achievements');
select pg_temp.check(jsonb_array_length(public.get_my_xp() -> 'unseen_events') >= 3,
  '9) get_my_xp: unseen events');
select public.mark_xp_events_seen(array(select (e ->> 'id')::bigint from jsonb_array_elements(public.get_my_xp() -> 'unseen_events') e));
select pg_temp.check(jsonb_array_length(public.get_my_xp() -> 'unseen_events') = 0,
  '9) mark_xp_events_seen marks them');
select pg_temp.owner();
create temp table ev6 as select id from public.xp_events where user_id = pg_temp.u(6);
grant select on ev6 to authenticated;
select pg_temp.act_as(pg_temp.u(4));
select public.mark_xp_events_seen(array(select id from ev6));
select pg_temp.owner();
select pg_temp.check(exists (select 1 from public.xp_events where user_id = pg_temp.u(6) and seen_at is null),
  '9) …only the own ones');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(jsonb_array_length(public.get_my_xp() -> 'unseen_events') = 0,
  '9) quiet events are not shown as unseen');
select pg_temp.check(public.get_my_xp() -> 'next_league' = 'null'::jsonb,
  '9) legend has no next league');

select pg_temp.anon();
select pg_temp.check((public.get_traveller_xp(pg_temp.u(1)) ->> 'total')::int = 200
  and public.get_traveller_xp(pg_temp.u(1)) ->> 'league' = 'bronze'
  and public.get_traveller_xp(pg_temp.u(1)) ? 'achievements',
  '9) a guest sees total, league and open achievements');
select pg_temp.act_as(pg_temp.u(1));
select public.save_profile_privacy(p_achievements => 'friends');
select pg_temp.anon();
select pg_temp.check(not (public.get_traveller_xp(pg_temp.u(1)) ? 'achievements')
  and (public.get_traveller_xp(pg_temp.u(1)) ->> 'total')::int = 200,
  '9) achievements for friends: a guest sees no achievements');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(public.get_traveller_xp(pg_temp.u(1)) ? 'achievements',
  '9) …a friend sees them');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.save_profile_privacy(p_achievements => 'only_me') ->> 'achievements' = 'only_me',
  '9) save_profile_privacy keeps the achievements setting');
select pg_temp.check(public.get_traveller_xp(pg_temp.u(1)) ? 'achievements',
  '9) the owner always sees his achievements');
select pg_temp.check(pg_temp.error_of($$select public.save_profile_privacy(p_achievements => 'nobody')$$) = 'privacy_invalid',
  '9) an unknown visibility is refused');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(not (public.get_traveller_xp(pg_temp.u(1)) ? 'achievements'),
  '9) achievements «only me»: a friend sees none');
select pg_temp.anon();
select pg_temp.check(public.get_traveller_xp(pg_temp.u(7)) is null,
  '9) a blocked account shows nothing');
select pg_temp.owner();
insert into public.user_blocks (blocker_id, blocked_id) values (pg_temp.u(1), pg_temp.u(4));
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(public.get_traveller_xp(pg_temp.u(1)) is null,
  '9) a person blocked by the owner sees nothing');
select pg_temp.anon();
select pg_temp.check(pg_temp.error_of('select public.get_my_xp()') is not null,
  '9) a guest has no get_my_xp');
select pg_temp.check(jsonb_array_length(public.get_xp_catalog() -> 'leagues') = 6
  and jsonb_array_length(public.get_xp_catalog() -> 'achievements') = 24,
  '9) get_xp_catalog for a guest: 6 leagues, 24 achievements');
select pg_temp.check(exists (select 1 from jsonb_array_elements(public.get_xp_catalog() -> 'rules') r
    where r ->> 'code' = 'tour_completed' and (r ->> 'amount')::int = 100)
  and not exists (select 1 from jsonb_array_elements(public.get_xp_catalog() -> 'rules') r
    where r ->> 'code' like 'moderator_%'),
  '9) the catalog lists how to earn, without staff limits');
select pg_temp.check((select count(*) from public.xp_leagues) = 6 and (select count(*) from public.battle_regions) = 9,
  '9) a guest reads leagues and battle regions');
select pg_temp.check(pg_temp.error_of('select * from public.traveller_xp') is not null
  and pg_temp.error_of('select * from public.xp_ledger') is not null
  and pg_temp.error_of('select * from public.xp_claims') is not null,
  '9) a guest reads no XP tables of people');
select pg_temp.owner();
update public.xp_achievements set enabled = false where code = 'tours_20';
select pg_temp.anon();
select pg_temp.check(jsonb_array_length(public.get_xp_catalog() -> 'achievements') = 23,
  '9) the catalog lists only switched-on achievements');
select pg_temp.check((select count(*) from public.xp_achievements) = 23,
  '9) a guest does not read switched-off achievements from the table either');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check((select count(*) from public.xp_achievements) = 24,
  '9) the staff do');

-- ====================================================================
-- 10) xp_claims: the traveller sees his own claim, without the staff comment
-- ====================================================================
select pg_temp.owner();
insert into public.xp_claims (id, user_id, kind, place_text, hike_date, description, staff_comment)
values ('7f100000-0000-4000-8000-000000000001', pg_temp.u(1), 'lake', 'Ала-Куль', current_date - 3, 'Был', 'Внутреннее');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((select count(*) from public.xp_claims) = 1, '10) the own claim is visible');
select pg_temp.check(pg_temp.error_of('select staff_comment from public.xp_claims') is not null,
  '10) …but not the staff comment');
select pg_temp.check(pg_temp.error_of($$insert into public.xp_claims (user_id, kind, place_text, hike_date, description) values (pg_temp.u(1), 'lake', 'x', current_date, 'x')$$) is not null,
  '10) claims are not written directly');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check((select count(*) from public.xp_claims) = 0, '10) another person''s claim is not visible');

-- ====================================================================
-- 11) Account deletion (docs/account-deletion.md): the person's XP goes with
-- the account; what a deleted staff member did stays without him.
-- ====================================================================
select pg_temp.owner();
delete from auth.users where id = pg_temp.u(2);
select pg_temp.check(exists (select 1 from public.xp_ledger where user_id = pg_temp.u(4) and source = 'manual'
    and actor_id is null and reason_code = 'community_help'),
  '11) the adjustments of a deleted moderator stay, without him');
delete from auth.users where id in (pg_temp.u(1), pg_temp.u(4));
select pg_temp.check(not exists (select 1 from public.traveller_xp where user_id in (pg_temp.u(1), pg_temp.u(4)))
  and not exists (select 1 from public.xp_ledger where user_id in (pg_temp.u(1), pg_temp.u(4)))
  and not exists (select 1 from public.xp_user_achievements where user_id = pg_temp.u(1))
  and not exists (select 1 from public.xp_events where user_id = pg_temp.u(1))
  and not exists (select 1 from public.xp_claims where user_id = pg_temp.u(1))
  and not exists (select 1 from public.xp_restrictions where user_id = pg_temp.u(4)),
  '11) a deleted account takes its total, ledger, achievements, events, claims and restrictions');

rollback;
