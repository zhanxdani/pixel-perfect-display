-- Tests for the staff's tools of experience — supabase/migrations/20261207120000_cc_xp_admin.sql
-- (docs/xp.md, «Персонал»): staff_xp_user, admin_xp_settings,
-- admin_xp_save_rules / _leagues / _achievements / _battle_regions,
-- admin_xp_summary.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_xp_admin_test.sql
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

-- …01 a traveller with 950, …02 a moderator, …03 an admin, …04 a traveller
-- with 1200, …05 a second moderator, …06 a traveller with 0.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7f0000a0-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.league(_n integer) returns text language sql security definer as $$
  select coalesce((select league_code from public.traveller_xp where user_id = pg_temp.u(_n)), 'bronze') $$;
create function pg_temp.events(_n integer, _quiet boolean) returns bigint language sql security definer as $$
  select count(*) from public.xp_events where user_id = pg_temp.u(_n) and quiet = _quiet $$;
create function pg_temp.audit(_action text) returns bigint language sql security definer as $$
  select count(*) from public.admin_audit_log where action = _action $$;
create function pg_temp.threshold(_code text) returns integer language sql security definer as $$
  select threshold from public.xp_leagues where code = _code $$;
create function pg_temp.gained() returns text language sql security definer as $$
  select sum(amount)::text from public.xp_ledger
  where amount > 0 and reverses_id is null and reversed_by is null and created_at >= now() - interval '7 days' $$;
create function pg_temp.rule(_code text) returns public.xp_rules language sql security definer as $$
  select * from public.xp_rules where code = _code $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'xpa-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 6) n;
update public.profiles set username = 'xpa_user_' || right(id::text, 1) where id in (select pg_temp.u(n) from generate_series(1, 6) n);
update public.profiles set is_moderator = true where id in (pg_temp.u(2), pg_temp.u(5));
update public.profiles set is_admin = true where id = pg_temp.u(3);

-- Totals through the core, as the database would write them.
select public.xp_award(pg_temp.u(1), 950, 'backfill', 'seed-1', 'tour_completed', null, null, null, true);
select public.xp_award(pg_temp.u(4), 1200, 'backfill', 'seed-4', 'tour_completed', null, null, null, true);

-- ====================================================================
-- 0) The migration
-- ====================================================================
select pg_temp.check(exists (select 1 from public.cc_migration_marks where name = '20261207120000_cc_xp_admin'),
  '0) the migration left its mark');
select pg_temp.check(pg_temp.league(1) = 'silver' and pg_temp.league(4) = 'gold', '0) 950 is silver, 1200 is gold');

-- Guests run none of the functions; signed-in users may call them (each checks the role).
select pg_temp.check(not has_function_privilege('anon', f, 'execute')
    and has_function_privilege('authenticated', f, 'execute'),
  '0) ' || f || ': signed-in only')
from unnest(array[
  'public.staff_xp_user(uuid)',
  'public.admin_xp_settings()',
  'public.admin_xp_save_rules(jsonb)',
  'public.admin_xp_save_leagues(jsonb, boolean)',
  'public.admin_xp_save_achievements(jsonb)',
  'public.admin_xp_save_battle_regions(jsonb)',
  'public.admin_xp_summary()']) f;
-- The recount is internal.
select pg_temp.check(not has_function_privilege('authenticated', 'public.xp_recount_leagues()', 'execute')
    and not has_function_privilege('anon', 'public.xp_recount_leagues()', 'execute'),
  '0) xp_recount_leagues is internal');

-- ====================================================================
-- 1) staff_xp_user — the «Опыт» block of the user card
-- ====================================================================
select pg_temp.anon();
select pg_temp.check(pg_temp.error_of(format('select public.staff_xp_user(%L)', pg_temp.u(1))) = 'permission denied for function staff_xp_user',
  '1) a guest cannot call staff_xp_user');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(pg_temp.error_of(format('select public.staff_xp_user(%L)', pg_temp.u(1))) = 'moderator_only',
  '1) a traveller gets moderator_only');
select pg_temp.check(pg_temp.error_of(format('select public.staff_xp_user(%L)', pg_temp.u(6))) = 'moderator_only',
  '1) …even about himself: the ledger is never his');

select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of(format('select public.staff_xp_user(%L)', gen_random_uuid())) = 'user_not_found',
  '1) an unknown id is user_not_found');
-- Twenty-four rows of the ledger: the card shows the last twenty, newest first.
select public.staff_xp_adjust(pg_temp.u(6), 10, 'community_help', 'Строка ' || n) from generate_series(1, 4) n;
select pg_temp.owner();
select public.xp_award(pg_temp.u(6), 1, 'booking', 'b-' || n, 'tour_completed') from generate_series(1, 20) n;
select pg_temp.act_as(pg_temp.u(2));
select public.staff_xp_restrict(pg_temp.u(6), 'claims', 7, 'Фальшивые фото');
select pg_temp.check(r ->> 'total' = '60' and r ->> 'league' = 'bronze' and r ->> 'nick' = 'xpa_user_6'
    and jsonb_array_length(r -> 'ledger') = 20
    and (r -> 'ledger' -> 0 ->> 'id')::bigint > (r -> 'ledger' -> 19 ->> 'id')::bigint
    and r -> 'ledger' -> 0 ? 'reversed_by' and r -> 'ledger' -> 0 ? 'actor_nick'
    and r -> 'restrictions' ->> 'claims_reason' = 'Фальшивые фото'
    and (r -> 'restrictions' ->> 'claims_banned_until')::timestamptz > now() + interval '6 days'
    and r -> 'restrictions' ->> 'battle_banned_until' is null
    and r ->> 'ledger_total' = '24'
    and (r ->> 'is_staff')::boolean = false,
  '1) a moderator sees the total, the league, the restrictions and the last 20 rows')
from (select public.staff_xp_user(pg_temp.u(6)) r) x;
-- The moderator's own room for today: 4 × 10 used of 2000; one action up to 500.
select pg_temp.check(r -> 'limits' ->> 'action_max' = '500' and r -> 'limits' ->> 'daily_max' = '2000'
    and r -> 'limits' ->> 'daily_used' = '40' and (r -> 'limits' ->> 'unlimited')::boolean = false,
  '1) the moderator sees his limits and what he has used today')
from (select public.staff_xp_user(pg_temp.u(6)) r) x;
select pg_temp.check((r ->> 'is_staff')::boolean, '1) a staff target is marked (the moderator may not act on him)')
from (select public.staff_xp_user(pg_temp.u(5)) r) x;
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check((r -> 'limits' ->> 'unlimited')::boolean, '1) the admin has no limits')
from (select public.staff_xp_user(pg_temp.u(6)) r) x;
-- A person without a row of traveller_xp: zero, bronze, an empty ledger.
select pg_temp.check(r ->> 'total' = '0' and r ->> 'league' = 'bronze' and jsonb_array_length(r -> 'ledger') = 0,
  '1) nobody yet: 0, bronze, no rows')
from (select public.staff_xp_user(pg_temp.u(5)) r) x;

-- ====================================================================
-- 2) Only the admin changes the settings
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of(q) = 'admin_only', '2) a moderator: ' || left(q, 40) || '… → admin_only')
from unnest(array[
  'select public.admin_xp_settings()',
  $q$select public.admin_xp_save_rules('[{"code": "tour_completed", "amount": 1}]')$q$,
  $q$select public.admin_xp_save_leagues('[{"code": "gold", "threshold": 900}]')$q$,
  $q$select public.admin_xp_save_achievements('[{"code": "first_tour", "enabled": false}]')$q$,
  $q$select public.admin_xp_save_battle_regions('[{"code": "chui", "region_id": null}]')$q$,
  'select public.admin_xp_summary()']) q;
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(pg_temp.error_of('select public.admin_xp_summary()') = 'admin_only', '2) a traveller → admin_only');
select pg_temp.check(pg_temp.threshold('gold') = 1000, '2) nothing changed');

-- ====================================================================
-- 3) Leagues: thresholds strictly increase, bronze at 0; a change of the
--    thresholds recounts every league quietly
-- ====================================================================
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_leagues('[{"code": "silver", "threshold": 0}]')$q$)
    = 'xp_league_thresholds', '3) silver at 0 → xp_league_thresholds');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_leagues('[{"code": "gold", "threshold": 200}]')$q$)
    = 'xp_league_thresholds', '3) gold below silver → xp_league_thresholds');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_leagues('[{"code": "platinum", "threshold": 1000}]')$q$)
    = 'xp_league_thresholds', '3) platinum equal to gold → xp_league_thresholds');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_leagues('[{"code": "bronze", "threshold": 10}]')$q$)
    = 'xp_league_thresholds', '3) bronze not at 0 → xp_league_thresholds');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_leagues('[{"code": "mythic", "threshold": 20000}]')$q$)
    = 'xp_league_unknown', '3) a new league → xp_league_unknown');
-- The names and the colours are in the code of the site and the apps, and so are
-- the frame and «Опытный турист»: a setting that changed nothing is not taken.
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_leagues('[{"code": "gold", "names": {"ru": "Золото Ала-Тоо", "en": "Ala-Too Gold", "ky": "Ала-Тоо алтыны"}}]')$q$)
    = 'xp_value_invalid', '3) a name is not a setting → xp_value_invalid');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_leagues('[{"code": "gold", "perks": {"experienced_badge": false}}]')$q$)
    = 'xp_value_invalid'
  and pg_temp.error_of($q$select public.admin_xp_save_leagues('[{"code": "gold", "perks": {"special_frame": true}}]')$q$)
    = 'xp_value_invalid', '3) nor are the frame and «Опытный турист» → xp_value_invalid');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_leagues('[{"code": "gold", "perks": {"esim_percent": 150}}]')$q$)
    = 'xp_value_invalid', '3) eSIM 150 % → xp_value_invalid');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_leagues('[{"code": "gold", "color_token": "--league-gold"}]')$q$)
    = 'xp_value_invalid', '3) nor is the colour → xp_value_invalid');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_leagues('{"code": "gold"}')$q$)
    = 'invalid_data', '3) not a list → invalid_data');
select pg_temp.check(pg_temp.threshold('gold') = 1000 and pg_temp.league(1) = 'silver', '3) a refused save changes nothing');

-- A dry run first: what the save would do, and nothing written.
select pg_temp.check(public.admin_xp_save_leagues('[{"code": "gold", "threshold": 900}]', true)
    = '{"preview": {"changed": 1, "up": 1, "down": 0, "new_legends": 0}}'::jsonb,
  '3) a dry run counts who changes league: one up');
select pg_temp.check(public.admin_xp_save_leagues('[{"code": "silver", "threshold": 1000}, {"code": "gold", "threshold": 1300}]', true)
    = '{"preview": {"changed": 2, "up": 0, "down": 2, "new_legends": 0}}'::jsonb,
  '3) … and who goes down');
select pg_temp.check(pg_temp.threshold('gold') = 1000 and pg_temp.league(1) = 'silver' and pg_temp.audit('xp.leagues') = 0,
  '3) a dry run writes nothing');

-- Gold from 1000 to 900: 950 becomes gold, quietly; 1200 stays gold, no event.
select pg_temp.owner();
update public.xp_events set seen_at = now();
select pg_temp.act_as(pg_temp.u(3));
select public.admin_xp_save_leagues('[{"code": "gold", "threshold": 900}]');
select pg_temp.check(pg_temp.threshold('gold') = 900, '3) gold starts at 900');
select pg_temp.check(pg_temp.league(1) = 'gold', '3) 950 is gold now');
select pg_temp.owner();
select pg_temp.check(pg_temp.events(1, true) = 2 and pg_temp.events(1, false) = 0
    and exists (select 1 from public.xp_events e where e.user_id = pg_temp.u(1) and e.kind = 'league_up'
                and e.quiet and e.payload ->> 'to' = 'gold' and (e.payload ->> 'recount')::boolean),
  '3) the change of league is a quiet league_up');
select pg_temp.check(pg_temp.league(4) = 'gold'
    and not exists (select 1 from public.xp_events e where e.user_id = pg_temp.u(4) and e.payload ? 'recount'),
  '3) 1200 stays gold, no event');
select pg_temp.check(pg_temp.audit('xp.leagues') = 1, '3) the save is in the admin log');
-- Recounted, not re-awarded: the ledger did not move.
select pg_temp.check((select count(*) from public.xp_ledger where user_id = pg_temp.u(1)) = 1,
  '3) past awards are not recounted');
select pg_temp.act_as(pg_temp.u(3));

-- Silver 200 and gold 300 together (gold takes silver's old place in one save).
select public.admin_xp_save_leagues('[{"code": "silver", "threshold": 200}, {"code": "gold", "threshold": 300}]');
select pg_temp.check(pg_temp.threshold('silver') = 200 and pg_temp.threshold('gold') = 300,
  '3) thresholds that take each other''s place are saved in one go');
-- Back to the defaults: 950 is silver again, by a quiet league_down.
select public.admin_xp_save_leagues('[{"code": "silver", "threshold": 300}, {"code": "gold", "threshold": 1000}]');
select pg_temp.owner();
select pg_temp.check(pg_temp.league(1) = 'silver'
    and exists (select 1 from public.xp_events e where e.user_id = pg_temp.u(1) and e.kind = 'league_down'
                and e.quiet and e.payload ->> 'to' = 'silver'),
  '3) raising gold back takes 950 down to silver quietly');
select pg_temp.check(not exists (select 1 from public.xp_events e where not e.quiet and e.seen_at is null
                                 and e.user_id in (pg_temp.u(1), pg_temp.u(4))),
  '3) no loud league event from the recount');
-- get_my_xp shows no quiet events: the traveller is not congratulated or told off.
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(jsonb_array_length(public.get_my_xp() -> 'unseen_events') = 0, '3) get_my_xp: nothing to show');

-- Perks: the eSIM discount and the organizers' discounts.
select pg_temp.act_as(pg_temp.u(3));
select public.admin_xp_save_leagues('[{"code": "gold", "perks": {"esim_percent": 6, "organizer_discounts": true}}]');
select pg_temp.check(c -> 'leagues' -> 2 -> 'perks' ->> 'esim_percent' = '6'
    and c -> 'leagues' -> 2 -> 'names' ->> 'ru' = 'Золото'
    and c -> 'leagues' -> 2 -> 'perks' ->> 'experienced_badge' = 'true',
  '3) perks are saved (get_xp_catalog shows them), the rest is as it was')
from (select public.get_xp_catalog() c) x;
-- A perk left out stays as it was.
select public.admin_xp_save_leagues('[{"code": "gold", "perks": {"esim_percent": 5}}]');
select pg_temp.check(c -> 'leagues' -> 2 -> 'perks' ->> 'organizer_discounts' = 'true'
    and c -> 'leagues' -> 2 -> 'perks' ->> 'esim_percent' = '5',
  '3) a perk left out is kept')
from (select public.get_xp_catalog() c) x;
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_leagues('[{"code": "gold", "perks": {"free_lunch": true}}]')$q$)
    = 'xp_value_invalid', '3) an unknown perk → xp_value_invalid');

-- The legend threshold lowered below a total: the person gets the league and,
-- quietly, its achievement — which a dry run tells the admin first.
select pg_temp.check((public.admin_xp_save_leagues('[{"code": "platinum", "threshold": 1050}, {"code": "diamond", "threshold": 1100},
  {"code": "legend", "threshold": 1150}]', true) -> 'preview' ->> 'new_legends') = '1',
  '3) a dry run counts who would get the legend achievement');
select public.admin_xp_save_leagues('[{"code": "platinum", "threshold": 1050}, {"code": "diamond", "threshold": 1100},
  {"code": "legend", "threshold": 1150}]');
select pg_temp.owner();
select pg_temp.check(pg_temp.league(4) = 'legend'
    and exists (select 1 from public.xp_user_achievements where user_id = pg_temp.u(4) and code = 'legend')
    and exists (select 1 from public.xp_events where user_id = pg_temp.u(4) and kind = 'achievement_unlocked' and quiet),
  '3) a recount into legend unlocks its achievement quietly');
select pg_temp.act_as(pg_temp.u(3));
select public.admin_xp_save_leagues('[{"code": "platinum", "threshold": 2500}, {"code": "diamond", "threshold": 5000},
  {"code": "legend", "threshold": 10000}]');
select pg_temp.check(pg_temp.league(4) = 'gold', '3) and back');

-- ====================================================================
-- 4) Rules: amounts, switches, numeric params
-- ====================================================================
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_rules('[{"code": "no_such_rule", "amount": 5}]')$q$)
    = 'xp_rule_unknown', '4) an unknown rule → xp_rule_unknown');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_rules('[{"code": "tour_completed", "amount": -5}]')$q$)
    = 'xp_value_invalid', '4) a negative amount → xp_value_invalid');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_rules('[{"code": "tour_completed", "amount": 1.5}]')$q$)
    = 'xp_value_invalid', '4) a fraction → xp_value_invalid');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_rules('[{"code": "moderator_daily_max", "amount": 100}]')$q$)
    = 'xp_value_invalid', '4) a daily limit below the one-action limit → xp_value_invalid');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_rules('[{"code": "moderator_action_max", "amount": 0}]')$q$)
    = 'xp_value_invalid', '4) a one-action limit of 0 → xp_value_invalid');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_rules('[{"code": "claim_adjust_percent", "amount": 120}]')$q$)
    = 'xp_value_invalid', '4) ±120 % → xp_value_invalid');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_rules('[{"code": "moderator_action_max", "enabled": false}]')$q$)
    = 'xp_value_invalid', '4) a limit cannot be switched off');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_rules('[{"code": "contest_winner", "params": {"places": [300, 150]}}]')$q$)
    = 'xp_value_invalid', '4) two places instead of three → xp_value_invalid');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_rules('[{"code": "tour_altitude", "params": {"kind": "limit"}}]')$q$)
    = 'xp_value_invalid', '4) the kind of a rule is not a setting');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_rules('[{"code": "tour_altitude", "params": {"new_key": 1}}]')$q$)
    = 'xp_value_invalid', '4) a param the rule does not have → xp_value_invalid');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_rules('[{"code": "tour_altitude", "params": {"high_altitude": 2500}}]')$q$)
    = 'xp_value_invalid', '4) a tour''s «high» altitude below its «from» → xp_value_invalid');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_rules('[{"code": "claim_4000", "params": {"min_altitude": 5200}}]')$q$)
    = 'xp_value_invalid', '4) claim altitudes out of order → xp_value_invalid');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_rules('[{"code": "claim_base", "params": {"below_altitude": 3500}}]')$q$)
    = 'xp_value_invalid', '4) a lake above the first claim altitude → xp_value_invalid');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_rules('[{"code": "claim_winter", "params": {"months": [12, 12, 12]}}]')$q$)
    = 'xp_value_invalid', '4) a winter month twice → xp_value_invalid');

select public.admin_xp_save_rules($j$[
  {"code": "tour_completed", "amount": 120},
  {"code": "review", "enabled": false},
  {"code": "contest_winner", "params": {"places": [400, 200, 100]}},
  {"code": "tour_altitude", "params": {"high_amount": 120}},
  {"code": "moderator_action_max", "amount": 300},
  {"code": "moderator_daily_max", "amount": 1500}]$j$);
select pg_temp.check((pg_temp.rule('tour_completed')).amount = 120
    and not (pg_temp.rule('review')).enabled
    and (pg_temp.rule('contest_winner')).params -> 'places' = '[400, 200, 100]'::jsonb
    and (pg_temp.rule('contest_winner')).params ->> 'kind' = 'earn'
    and (pg_temp.rule('tour_altitude')).params ->> 'high_amount' = '120'
    and (pg_temp.rule('tour_altitude')).params ->> 'min_altitude' = '3000'
    and (pg_temp.rule('moderator_action_max')).amount = 300,
  '4) amounts, switches and params are saved; the rest of params is kept');
select pg_temp.check(not (c -> 'rules' @> '[{"code": "review"}]')
    and c -> 'rules' @> '[{"code": "tour_completed", "amount": 120}]',
  '4) get_xp_catalog follows: «review» is off, a tour gives 120')
from (select public.get_xp_catalog() c) x;
select pg_temp.owner();
select pg_temp.check(pg_temp.audit('xp.rules') = 1
    and (select (new_value -> 'rules') @> '[{"code": "tour_completed", "amount": 120}]'
                and (old_value -> 'rules') @> '[{"code": "tour_completed", "amount": 100}]'
         from public.admin_audit_log where action = 'xp.rules'),
  '4) the admin log has what was and what became');
-- The new limits hold for a moderator at once.
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of(format($q$select public.staff_xp_adjust(%L, 400, 'promo', 'Акция')$q$, pg_temp.u(6)))
    = 'xp_action_limit', '4) a moderator now stops at 300 for one action');
select pg_temp.check((public.staff_xp_user(pg_temp.u(6)) -> 'limits' ->> 'action_max') = '300',
  '4) staff_xp_user shows the new limit');
-- A save that leaves nothing changed writes nothing to the log.
select pg_temp.act_as(pg_temp.u(3));
select public.admin_xp_save_rules('[{"code": "tour_completed", "amount": 120}]');
select pg_temp.check(pg_temp.audit('xp.rules') = 1, '4) no change — no log row');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_rules('[{"code": "claim_3000", "params": {"min_altitude": 3200}}, {"code": "claim_base", "params": {"below_altitude": 3200}}]')$q$)
    is null, '4) altitudes moved together in one save pass');
select pg_temp.check((pg_temp.rule('claim_3000')).params ->> 'min_altitude' = '3200', '4) … and are saved');

-- ====================================================================
-- 5) Achievements: on/off, bonus, texts — not the condition
-- ====================================================================
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_achievements('[{"code": "no_such", "enabled": false}]')$q$)
    = 'xp_achievement_unknown', '5) an unknown achievement → xp_achievement_unknown');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_achievements('[{"code": "first_tour", "bonus": -1}]')$q$)
    = 'xp_value_invalid', '5) a negative bonus → xp_value_invalid');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_achievements('[{"code": "first_tour", "names": {"ru": "Шаг", "en": "Step"}}]')$q$)
    = 'xp_text_invalid', '5) a name without Kyrgyz → xp_text_invalid');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_achievements('[{"code": "first_tour", "rarity": "legendary"}]')$q$)
    = 'xp_value_invalid', '5) the rarity is not a setting');
select public.admin_xp_save_achievements($j$[
  {"code": "first_tour", "enabled": false},
  {"code": "tours_5", "bonus": 120,
   "names": {"ru": "Опытный", "en": "Experienced", "ky": "Тажрыйбалуу"},
   "descriptions": {"ru": "5 туров", "en": "5 tours", "ky": "5 тур"},
   "share_texts": {"ru": "Пять туров!", "en": "Five tours!", "ky": "Беш тур!"}}]$j$);
select pg_temp.check(jsonb_array_length(c -> 'achievements') = 23
    and not (c -> 'achievements' @> '[{"code": "first_tour"}]')
    and c -> 'achievements' @> '[{"code": "tours_5", "bonus": 120}]'
    and c -> 'achievements' @> '[{"code": "tours_5", "names": {"ru": "Опытный"}}]'
    and c -> 'achievements' @> '[{"code": "tours_5", "share_texts": {"ky": "Беш тур!"}}]',
  '5) the switch, the bonus and the texts are saved')
from (select public.get_xp_catalog() c) x;
select pg_temp.check(pg_temp.audit('xp.achievements') = 1, '5) the save is in the admin log');
-- A switched-off achievement is not given.
select pg_temp.owner();
select pg_temp.check(not public.xp_unlock_achievement(pg_temp.u(6), 'first_tour'), '5) off — not given');
-- The admin still sees it in the settings.
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(s -> 'achievements' @> '[{"code": "first_tour", "enabled": false}]'
    and jsonb_array_length(s -> 'achievements') = 24
    and s -> 'rules' @> '[{"code": "moderator_daily_max", "amount": 1500, "kind": "limit"}]'
    and jsonb_array_length(s -> 'leagues') = 6
    and jsonb_array_length(s -> 'battle_regions') = 9
    and s -> 'regions' is not null,
  '5) admin_xp_settings: every rule, league, achievement, battle region')
from (select public.admin_xp_settings() s) x;

-- ====================================================================
-- 6) Battle regions ↔ regions of the catalogue
-- ====================================================================
select pg_temp.owner();
insert into public.regions (id, name_ru, name_en, slug)
values ('7f0000a0-0000-4000-8000-0000000000aa', 'Тестовая область', 'Test region', 'xpa-test-region');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_battle_regions('[{"code": "bishkek", "region_id": "7f0000a0-0000-4000-8000-0000000000aa"}]')$q$)
    = 'xp_value_invalid', '6) a city has no region of the catalogue');
select pg_temp.check(pg_temp.error_of(format($q$select public.admin_xp_save_battle_regions('[{"code": "talas", "region_id": "%s"}]')$q$, gen_random_uuid()))
    = 'xp_value_invalid', '6) an unknown region → xp_value_invalid');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_battle_regions('[{"code": "atlantis", "region_id": null}]')$q$)
    = 'xp_value_invalid', '6) an unknown battle region → xp_value_invalid');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_battle_regions('[{"code": "talas"}]')$q$)
    = 'xp_value_invalid', '6) no region_id is an error, not «unlink» (null unlinks)');
select public.admin_xp_save_battle_regions('[{"code": "talas", "region_id": "7f0000a0-0000-4000-8000-0000000000aa"}]');
select pg_temp.check((select region_id from public.battle_regions where code = 'talas') = '7f0000a0-0000-4000-8000-0000000000aa'
    and pg_temp.audit('xp.battle_regions') = 1, '6) Talas points to the region; logged');
select pg_temp.check(pg_temp.error_of($q$select public.admin_xp_save_battle_regions('[{"code": "naryn", "region_id": "7f0000a0-0000-4000-8000-0000000000aa"}]')$q$)
    = 'xp_value_invalid', '6) one region of the catalogue for one battle region');

-- ====================================================================
-- 7) The summary
-- ====================================================================
select pg_temp.owner();
insert into public.xp_claims (user_id, kind, place_text, hike_date, status, created_at)
values (pg_temp.u(6), 'lake', 'Кёль-Суу', current_date - 10, 'pending', now() - interval '2 days'),
       (pg_temp.u(6), 'peak', 'Пик Учитель', current_date - 20, 'info_requested', now() - interval '1 day'),
       (pg_temp.u(1), 'pass', 'Перевал Тюз', current_date - 30, 'approved', now() - interval '3 days'),
       (pg_temp.u(4), 'lake', 'Ала-Кёль', current_date - 30, 'rejected', now() - interval '3 days');
update public.xp_claims set decided_by = pg_temp.u(5), decided_at = now() - interval '1 day'
where status in ('approved', 'rejected');
-- A row of last month does not count for the week.
insert into public.xp_ledger (user_id, amount, source, source_ref, rule_code, created_at)
values (pg_temp.u(6), 5, 'review', 'old', 'review', now() - interval '20 days');
-- A row of this week, reversed: neither it nor its reversal counts as awarded.
select public.xp_reverse(public.xp_award(pg_temp.u(6), 70, 'review', 'xpa-week', 'review', null, null, null, true),
  null, null, null, true);
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(s -> 'queue' ->> 'pending' = '1' and s -> 'queue' ->> 'info_requested' = '1'
    and (s -> 'queue' ->> 'oldest_at')::timestamptz < now() - interval '1 day',
  '7) the queue of hike claims')
from (select public.admin_xp_summary() s) x;
select pg_temp.check(s -> 'week' ->> 'gained' = (select pg_temp.gained())
    and s -> 'week' -> 'by_source' @> '[{"source": "manual", "rows": 4, "amount": 40}]'
    and not (s -> 'week' -> 'by_source' @> '[{"source": "review"}]'),
  '7) awards of the week, by source')
from (select public.admin_xp_summary() s) x;
select pg_temp.check(s -> 'top_moderators' -> 0 ->> 'actor_id' = pg_temp.u(5)::text
    and s -> 'top_moderators' -> 0 ->> 'decisions' = '2'
    and s -> 'top_moderators' @> format('[{"actor_id": "%s", "manual": 4, "decisions": 0}]', pg_temp.u(2))::jsonb,
  '7) top moderators by decisions, then manual actions')
from (select public.admin_xp_summary() s) x;
select pg_temp.check(jsonb_array_length(s -> 'participants_by_region') = 9
    and s -> 'participants_by_region' -> 0 ->> 'code' = 'bishkek'
    and s -> 'participants_by_region' -> 0 ? 'participants'
    and (s ->> 'battle')::boolean = (to_regclass('public.battle_participants') is not null),
  '7) participants by region: nine regions (zero until the battle exists)')
from (select public.admin_xp_summary() s) x;
select pg_temp.check(s -> 'leagues' @> '[{"code": "silver", "people": 1}]' and s ? 'people',
  '7) people by league')
from (select public.admin_xp_summary() s) x;
-- Participants of the battle: whoever left is not counted (20261207170000_cc_xp_summary_battle).
select pg_temp.owner();
insert into public.battle_participants (user_id, battle_region, left_at)
values (pg_temp.u(1), 'chui', null), (pg_temp.u(4), 'chui', now() - interval '1 day'),
       (pg_temp.u(6), 'talas', null);
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(s -> 'participants_by_region' @> '[{"code": "chui", "participants": 1}, {"code": "talas", "participants": 1}, {"code": "naryn", "participants": 0}]'
    and (s ->> 'battle')::boolean,
  '7) participants by region: only those still in the battle')
from (select public.admin_xp_summary() s) x;

rollback;
