-- Tests for the game «Галоп по джайлоо» — supabase/migrations/20270103100000_cc_game.sql
-- (docs/game.md): a run is opened and closed by the person who rides it, its
-- figures are checked against the time that has passed, its points turn into
-- experience up to the day's limit, and the battle of regions does not count it.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_game_test.sql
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

create function pg_temp.act_as(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', _uid::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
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

-- The error's hint, or null when there is none.
create function pg_temp.hint_of(_sql text) returns text language plpgsql as $$
declare _h text;
begin
  execute _sql;
  return null;
exception when others then
  get stacked diagnostics _h = pg_exception_hint;
  return coalesce(nullif(_h, ''), sqlerrm);
end $$;

create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7a000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.total(_n integer) returns integer language sql security definer as $$
  select coalesce((select total from public.traveller_xp where user_id = pg_temp.u(_n)), 0) $$;
-- A run of _seconds that began that long ago, ridden to the end with _coins.
create function pg_temp.began(_run uuid, _seconds numeric) returns void language sql security definer as $$
  update public.game_runs set started_at = now() - make_interval(secs => _seconds::float8) where id = _run $$;
create function pg_temp.metres(_seconds numeric) returns integer language sql immutable as $$
  select floor(33 * _seconds - 19 * 80 * (1 - exp(-_seconds / 80.0)))::integer $$;
create function pg_temp.ride(_seconds numeric, _coins integer) returns jsonb language plpgsql as $$
declare _run uuid := public.game_start('jailoo');
begin
  perform pg_temp.began(_run, _seconds);
  return public.game_finish(_run, pg_temp.metres(_seconds), _coins, pg_temp.metres(_seconds) + _coins * 10, _seconds)
    || jsonb_build_object('run', _run);
end $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'game-' || n || '@test.kg', jsonb_build_object('name', 'Всадник ' || n), now()
from generate_series(1, 5) n;
update public.profiles set is_admin = true where id = pg_temp.u(3);
update public.profiles set status = 'blocked' where id = pg_temp.u(4);

-- ---------- the switch ----------
select pg_temp.check((select audience = 'off' and not is_on from public.site_flags where key = 'game'),
  'the switch «game» is there and off');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.hint_of($q$select public.game_start('jailoo')$q$) = 'game_closed',
  'while it is off no run begins');
select pg_temp.owner();
update public.site_flags set audience = 'all' where key = 'game';

-- ---------- who ----------
select pg_temp.anon();
select pg_temp.check(pg_temp.hint_of($q$select public.game_start('jailoo')$q$) is not null
  and pg_temp.hint_of($q$select public.my_game('jailoo')$q$) is not null
  and pg_temp.hint_of($q$select * from public.game_runs$q$) is not null, 'a guest has neither runs nor the table');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.hint_of($q$select public.game_start('jailoo')$q$) = 'blocked'
  and pg_temp.hint_of($q$select public.my_game('jailoo')$q$) = 'blocked'
  and pg_temp.hint_of($q$select public.game_finish(gen_random_uuid(), 1, 0, 1, 1)$q$) = 'blocked',
  'a blocked account does not play for experience');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.hint_of($q$select * from public.game_runs$q$) is not null, 'the table is closed for a signed-in person too');
select pg_temp.check(pg_temp.hint_of($q$select public.game_start('chess')$q$) = 'game_unknown', 'a game nobody knows');
select pg_temp.check(public.my_game('jailoo') = '{"best": 0, "today_points": 0, "today_xp": 0, "day_xp": 10, "points_per_xp": 500}'::jsonb,
  'before the first run: no record, the rule of the day');

-- ---------- a run ----------
create temp table r as select pg_temp.ride(60, 50) as a;
select pg_temp.check((select (a ->> 'xp')::int = (pg_temp.metres(60) + 500) / 500 from r), 'points turn into experience: 1 for each 500');
select pg_temp.check((select (a ->> 'best')::int = pg_temp.metres(60) + 500 and (a ->> 'today_xp')::int = (a ->> 'xp')::int
  and (a ->> 'today_points')::int = pg_temp.metres(60) + 500 from r), 'the answer carries the record and the day');
select pg_temp.check(pg_temp.total(1) = (select (a ->> 'xp')::int from r), 'the experience is in the account');
select pg_temp.owner();
select pg_temp.check((select count(*) = 1 and bool_and(l.rule_code = 'game_run' and l.source_ref = (select a ->> 'run' from r))
  from public.xp_ledger l where l.user_id = pg_temp.u(1) and l.source = 'game'), 'one line of the ledger, with the run');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((select (public.game_finish((a ->> 'run')::uuid, pg_temp.metres(60), 50, pg_temp.metres(60) + 500, 60) ->> 'xp')::int
  = (a ->> 'xp')::int from r) and pg_temp.total(1) = (select (a ->> 'xp')::int from r), 'sent twice, counted once');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.hint_of(format('select public.game_finish(%L, 1, 0, 1, 1)', (select a ->> 'run' from r))) = 'game_run_unknown',
  'someone else''s run is not there');

-- ---------- small runs add up over the day ----------
select pg_temp.check((pg_temp.ride(20, 0) ->> 'xp')::int = 0, 'a run of fewer than 500 points gives nothing yet');
select pg_temp.check((pg_temp.ride(20, 0) ->> 'xp')::int = 1, 'the second one fills the 500');

-- ---------- made-up figures ----------
create function pg_temp.lie(_passed numeric, _metres integer, _coins integer, _points integer, _seconds numeric) returns text
language plpgsql as $$
declare _run uuid := public.game_start('jailoo');
begin
  perform pg_temp.began(_run, _passed);
  return pg_temp.hint_of(format('select public.game_finish(%L, %s, %s, %s, %s)', _run, _metres, _coins, _points, _seconds));
end $$;
select pg_temp.check(pg_temp.lie(5, pg_temp.metres(300), 0, pg_temp.metres(300), 300) = 'game_score_invalid', 'more seconds than have passed');
select pg_temp.check(pg_temp.lie(60, pg_temp.metres(60) * 2, 0, pg_temp.metres(60) * 2, 60) = 'game_score_invalid', 'farther than the horse runs in that time');
select pg_temp.check(pg_temp.lie(60, pg_temp.metres(60), 900, pg_temp.metres(60) + 9000, 60) = 'game_score_invalid', 'more coins than lie on the way');
select pg_temp.check(pg_temp.lie(60, pg_temp.metres(60), 10, pg_temp.metres(60) + 5000, 60) = 'game_score_invalid', 'points that the coins do not give');
select pg_temp.check(pg_temp.lie(60, -5, 0, 0, 60) = 'game_score_invalid' and pg_temp.lie(60, 0, 0, 0, 0) is null,
  'a negative way; a run that ended at once is a run');
select pg_temp.check(pg_temp.total(2) = 1, 'none of them gave experience');
-- A start that reached the database late: the horse did not wait for it.
select pg_temp.check(pg_temp.lie(20, pg_temp.metres(70), 5, pg_temp.metres(70) + 50, 70) is null, 'the word of the start came 50 seconds late: the run counts');

-- ---------- the limit of the day ----------
select pg_temp.check((pg_temp.ride(600, 800) ->> 'today_xp')::int = 10 and pg_temp.total(2) = 10, 'no more than 10 a day');
select pg_temp.check((pg_temp.ride(600, 800) ->> 'xp')::int = 0 and pg_temp.total(2) = 10, 'the day is full');
select pg_temp.owner();
update public.game_runs set finished_at = finished_at - interval '1 day' where user_id = pg_temp.u(2);
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((public.my_game('jailoo') ->> 'today_xp')::int = 0 and (public.my_game('jailoo') ->> 'best')::int > 15000,
  'a new day begins from nothing, the record stays');
select pg_temp.check((pg_temp.ride(60, 50) ->> 'xp')::int > 0, 'and gives experience again');

-- ---------- the administrator's values ----------
select pg_temp.act_as(pg_temp.u(3));
select public.admin_xp_save_rules('[{"code": "game_xp_per_day", "amount": 0}]'::jsonb);
select pg_temp.check((pg_temp.ride(60, 50) ->> 'xp')::int = 0, 'nought a day: the game goes on without experience');
select public.admin_xp_save_rules('[{"code": "game_xp_per_day", "amount": 10}, {"code": "game_points_per_xp", "amount": 0}]'::jsonb);
select pg_temp.check((pg_temp.ride(60, 50) ->> 'xp')::int = 0, 'nought points for one: none, and no error');
select public.admin_xp_save_rules('[{"code": "game_points_per_xp", "amount": 100}]'::jsonb);
select pg_temp.check((pg_temp.ride(20, 10) ->> 'xp')::int = 10, 'another price of one');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.get_xp_catalog() -> 'rules') x where x ->> 'code' like 'game%'),
  'the catalog of ways to earn does not name the limits');

-- ---------- the battle of regions ----------
select pg_temp.owner();
update public.battle_seasons set starts_at = now() + interval '10 years', ends_at = now() + interval '11 years';
insert into public.battle_seasons (names, starts_at, ends_at, status)
values ('{"ru": "Тест", "en": "Test", "ky": "Тест"}', now() - interval '1 day', now() + interval '1 day', 'active');
insert into public.battle_participants (user_id, battle_region, joined_at)
values (pg_temp.u(5), (select code from public.battle_regions limit 1), now() - interval '1 hour');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check((pg_temp.ride(60, 50) ->> 'xp')::int = 10, 'a person in the battle gets experience');
select pg_temp.owner();
select pg_temp.check(not exists (select 1 from public.battle_point_rows where user_id = pg_temp.u(5)), 'but the region gets no points for the game');
select public.xp_award(pg_temp.u(5), 30, 'review', 'game-test', 'review');
select pg_temp.check((select sum(amount) = 30 from public.battle_point_rows where user_id = pg_temp.u(5)), 'a review still counts for the region');

-- ---------- runs never finished do not pile up ----------
select pg_temp.act_as(pg_temp.u(5));
select public.game_start('jailoo') from generate_series(1, 12);
select pg_temp.owner();
select pg_temp.check((select count(*) <= 5 from public.game_runs where user_id = pg_temp.u(5) and finished_at is null), 'only the last few open runs are kept');
delete from public.profiles where id = pg_temp.u(5);
select pg_temp.check(not exists (select 1 from public.game_runs where user_id = pg_temp.u(5)), 'the runs go with the account');

rollback;
