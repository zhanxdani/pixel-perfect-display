-- Tests for the fixes after the review of the gamification plan —
-- supabase/migrations/20261207200000_cc_xp_audit_fixes.sql (docs/xp.md,
-- docs/xp-claims.md, docs/battle.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_xp_audit_fixes_test.sql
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

-- …01 a traveller, …02 a moderator, …03 a traveller with many events.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7f0000af-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.has(_n integer, _code text) returns boolean language sql security definer as $$
  select exists (select 1 from public.xp_user_achievements where user_id = pg_temp.u(_n) and code = _code) $$;
-- What the bell, Telegram and push get for an event of this kind and payload.
create function pg_temp.delivered(_kind text, _payload jsonb) returns jsonb language sql as $$
  select public._xp_event_data(row(0, pg_temp.u(1), _kind, _payload, false, now(),
    null, null, null, 0, null)::public.xp_events) $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'xp-fixes-' || n || '@test.kg', jsonb_build_object('name', 'Проверка ' || n), now()
from generate_series(1, 3) n;
update public.profiles set username = 'xp_fixes_' || right(id::text, 1),
  created_at = now() - interval '30 days'
where id in (select pg_temp.u(n) from generate_series(1, 3) n);
update public.profiles set is_moderator = true where id = pg_temp.u(2);
update public.site_flags set audience = 'all' where key in ('battle', 'xp_claims');

-- ====================================================================
-- 0) The migration
-- ====================================================================
select pg_temp.check(exists (select 1 from public.cc_migration_marks where name = '20261207200000_cc_xp_audit_fixes'),
  '0) the migration left its mark');

-- ====================================================================
-- 1) What the notifications say: the decision on a claim, the season's place
-- ====================================================================
select pg_temp.check(
  pg_temp.delivered('claim_decided', '{"claim_id": 1, "decision": "approve", "xp": 150}') ->> 'status' = 'approved'
  and pg_temp.delivered('claim_decided', '{"claim_id": 1, "decision": "reject", "reason_code": "other"}') ->> 'status'
    = 'rejected'
  and pg_temp.delivered('claim_decided', '{"claim_id": 1, "decision": "request_info"}') ->> 'status'
    = 'info_requested',
  '1) claim_decided: the decision reaches the bell as status approved / rejected / info_requested');
select pg_temp.check(
  (pg_temp.delivered('claim_decided', '{"claim_id": 1, "decision": "approve", "xp": 150}') ->> 'xp')::int = 150
  and not pg_temp.delivered('claim_decided', '{"claim_id": 1, "decision": "reject", "reason_code": "other"}')
    ? 'reason_code',
  '1) …with the experience; the reason and the rest stay out');
select pg_temp.check(
  not pg_temp.delivered('claim_decided', '{"claim_id": 1, "decision": "approve", "xp": 150, "place": "Секретное озеро"}')
    ? 'place',
  '1) …and the place of the claim (a name or the traveller''s own text) stays out: «place» is a number');
select pg_temp.check(
  (pg_temp.delivered('season_result', '{"region": "naryn", "region_place": 1, "place": 37, "points": 120}')
    ->> 'place')::int = 1
  and (pg_temp.delivered('season_result', '{"region": "naryn", "region_place": 3, "place": null, "points": 0}')
    ->> 'place')::int = 3,
  '1) season_result: «place» is the region''s place, also for a participant without points');
select pg_temp.check(
  (pg_temp.delivered('battle_region_place', '{"region": "naryn", "place": 2}') ->> 'place')::int = 2
  and (pg_temp.delivered('achievement_unlocked', '{"code": "first_tour", "bonus": 50}') ->> 'code') = 'first_tour',
  '1) the other kinds keep their keys');

-- ====================================================================
-- 2) Congratulations are not crowded out by 50 unseen events of other kinds
-- ====================================================================
insert into public.xp_events (user_id, kind, payload)
select pg_temp.u(3), 'claim_decided', jsonb_build_object('claim_id', n, 'decision', 'reject')
from generate_series(1, 60) n;
select public.xp_award(pg_temp.u(3), 600, 'manual', 'fixes-test', 'manual');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check((select public.get_my_xp() ->> 'league') = 'silver'
  and exists (select 1 from jsonb_array_elements(public.get_my_xp() -> 'unseen_events') e
              where e ->> 'kind' = 'league_up'),
  '2) 60 unseen claim decisions, then Silver: get_my_xp still has the league_up');
select pg_temp.check(jsonb_array_length(public.get_my_xp() -> 'unseen_events') = 50,
  '2) …and still 50 events at most');
select pg_temp.check((select bool_and((a ->> 'id')::bigint < (b ->> 'id')::bigint)
    from (select e as a, lead(e) over (order by ord) as b
          from jsonb_array_elements(public.get_my_xp() -> 'unseen_events') with ordinality x(e, ord)) p
    where b is not null),
  '2) …in the order they happened');
select pg_temp.owner();

-- ====================================================================
-- 3) An achievement taken away takes its congratulation with it
-- ====================================================================
select public.xp_unlock_achievement(pg_temp.u(1), 'season_champion');
select pg_temp.check(exists (select 1 from public.xp_events where user_id = pg_temp.u(1)
    and kind = 'achievement_unlocked' and payload ->> 'code' = 'season_champion' and seen_at is null),
  '3) season_champion unlocked: its congratulation waits');
delete from public.xp_user_achievements where user_id = pg_temp.u(1) and code = 'season_champion';
select pg_temp.check(not exists (select 1 from public.xp_events where user_id = pg_temp.u(1)
    and kind = 'achievement_unlocked' and payload ->> 'code' = 'season_champion'
    and (seen_at is null or delivered_at is null)),
  '3) the achievement taken away (a recount of the season): the congratulation is not shown nor sent');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.get_my_xp() -> 'unseen_events') e
    where e -> 'payload' ->> 'code' = 'season_champion'),
  '3) …get_my_xp does not offer it');
select pg_temp.owner();

-- ====================================================================
-- 4) A claim that confirms an achievement the tours gave keeps it
-- ====================================================================
-- alt_3000 from a tour: the reconciliation (task 5) gave it and owns it.
select public.xp_unlock_achievement(pg_temp.u(1), 'alt_3000', true);
insert into public.xp_auto_achievements (user_id, code) values (pg_temp.u(1), 'alt_3000');
insert into storage.objects (bucket_id, name, owner, metadata)
values ('xp-claim-photos', pg_temp.u(1)::text || '/peak.jpg', pg_temp.u(1), '{"mimetype": "image/jpeg", "size": 1000}');
select pg_temp.act_as(pg_temp.u(1));
create temp table claim3500 as
select public.submit_xp_claim('peak', null, 'Пик 3500 (проверка)', 'naryn',
  make_date(extract(year from now())::int - 1, 7, 10), 3500, null, 'Поднялись с рассвета',
  jsonb_build_array(jsonb_build_object('path', pg_temp.u(1)::text || '/peak.jpg',
    'sha256', encode(sha256('fixes-peak'::bytea), 'hex')))) as id;
select pg_temp.owner();
grant select on claim3500 to authenticated;
update public.xp_claims set created_at = now() - interval '8 days' where id = (select id from claim3500);
select pg_temp.act_as(pg_temp.u(2));
select public.staff_claim_xp_claim((select id from claim3500));
select public.staff_decide_xp_claim((select id from claim3500), 'approve');
select pg_temp.owner();
select pg_temp.check(not exists (select 1 from public.xp_auto_achievements
    where user_id = pg_temp.u(1) and code = 'alt_3000'),
  '4) the approved claim (3500 m) confirms alt_3000: the reconciliation no longer owns it');
-- The tour is gone (no completed booking): the reconciliation leaves alt_3000.
select public._xp_sync_user(pg_temp.u(1), true);
select pg_temp.check(pg_temp.has(1, 'alt_3000'),
  '4) …and the reconciliation without the tour keeps alt_3000');

-- ====================================================================
-- 5) The traveller's achievements carry no ledger id
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of($$ select ledger_id from public.xp_user_achievements $$) is not null,
  '5) a traveller may not read ledger_id of the own achievements');
select pg_temp.check((select count(*) from public.xp_user_achievements where code = 'alt_3000') = 1
  and pg_temp.error_of($$ select user_id, code, unlocked_at from public.xp_user_achievements $$) is null,
  '5) …the code and the date are read as before');
select pg_temp.owner();

rollback;
