-- Tests for the second game, «Отара» — supabase/migrations/20270104100000_cc_game_otara.sql
-- (docs/game.md): a day on the pasture is opened by game_start and closed by
-- game_finish_otara, its figures are checked against the rules of the game, and
-- the two games share the experience of one day.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_game_otara_test.sql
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
  select ('7b000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.total(_n integer) returns integer language sql security definer as $$
  select coalesce((select total from public.traveller_xp where user_id = pg_temp.u(_n)), 0) $$;
create function pg_temp.began(_run uuid, _seconds numeric) returns void language sql security definer as $$
  update public.game_runs set started_at = now() - make_interval(secs => _seconds::float8) where id = _run $$;
-- A day that began _passed seconds ago and is closed with these figures: the hint of the refusal, or null.
create function pg_temp.day(_passed numeric, _sheep integer, _taken integer, _place integer, _points integer, _seconds numeric)
returns jsonb language plpgsql as $$
declare _run uuid := public.game_start('otara');
begin
  perform pg_temp.began(_run, _passed);
  return public.game_finish_otara(_run, _sheep, _taken, _place, _points, _seconds) || jsonb_build_object('run', _run);
end $$;
create function pg_temp.lie(_passed numeric, _sheep integer, _taken integer, _place integer, _points integer, _seconds numeric)
returns text language plpgsql as $$
begin
  return pg_temp.hint_of(format('select pg_temp.day(%s, %s, %s, %s, %s, %s)', _passed, _sheep, _taken, _place, _points, _seconds));
end $$;
create function pg_temp.ride(_metres integer, _seconds numeric) returns jsonb language plpgsql as $$
declare _run uuid := public.game_start('jailoo');
begin
  perform pg_temp.began(_run, _seconds);
  return public.game_finish(_run, _metres, 0, _metres, _seconds);
end $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'otara-' || n || '@test.kg', jsonb_build_object('name', 'Чабан ' || n), now()
from generate_series(1, 4) n;
update public.profiles set status = 'blocked' where id = pg_temp.u(4);

-- ---------- who ----------
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.hint_of($q$select public.game_start('otara')$q$) = 'game_closed', 'one switch for both games: off');
select pg_temp.owner();
update public.site_flags set audience = 'all' where key = 'game';
select pg_temp.anon();
select pg_temp.check(pg_temp.hint_of($q$select public.game_start('otara')$q$) is not null
  and pg_temp.hint_of($q$select public.game_finish_otara(gen_random_uuid(), 5, 0, 8, 0, 1)$q$) is not null, 'a guest has no days');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.hint_of($q$select public.game_finish_otara(gen_random_uuid(), 5, 0, 8, 0, 1)$q$) = 'blocked',
  'a blocked account does not play for experience');

-- ---------- a day ----------
select pg_temp.act_as(pg_temp.u(1));
create temp table d as select pg_temp.day(150, 248, 26, 1, 1448, 150.02) as a;
select pg_temp.check((select (a ->> 'xp')::int = 2 and (a ->> 'best')::int = 1448 and (a ->> 'today_points')::int = 1448 from d),
  'a day to the sunset: 1448 points, 2 of experience, the record');
select pg_temp.check(pg_temp.total(1) = 2, 'the experience is in the account');
select pg_temp.owner();
select pg_temp.check((select r.sheep = 248 and r.taken = 26 and r.place = 1 and r.metres is null and r.xp = 2
  from public.game_runs r where r.id = (select (a ->> 'run')::uuid from d)), 'the day is written down with its sheep');
select pg_temp.check((select count(*) = 1 and bool_and(l.rule_code = 'game_run') from public.xp_ledger l
  where l.user_id = pg_temp.u(1) and l.source = 'game'), 'one line of the ledger');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((select (public.game_finish_otara((a ->> 'run')::uuid, 248, 26, 1, 1448, 150.02) ->> 'xp')::int = 2 from d)
  and pg_temp.total(1) = 2, 'sent twice, counted once');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.hint_of(format('select public.game_finish_otara(%L, 5, 0, 8, 0, 1)', (select a ->> 'run' from d))) = 'game_run_unknown',
  'someone else''s day is not there');

-- ---------- a run of one game is not closed by the other ----------
select pg_temp.check(pg_temp.hint_of(format('select public.game_finish(%L, 10, 0, 10, 2)', public.game_start('otara'))) = 'game_run_unknown',
  'a day on the pasture is not a gallop');
select pg_temp.check(pg_temp.hint_of(format('select public.game_finish_otara(%L, 5, 0, 8, 0, 1)', public.game_start('jailoo'))) = 'game_run_unknown',
  'a gallop is not a day on the pasture');

-- ---------- made-up figures ----------
select pg_temp.check(pg_temp.lie(5, 200, 0, 1, 1200, 150) = 'game_score_invalid', 'more seconds than have passed');
select pg_temp.check(pg_temp.lie(600, 200, 0, 1, 1200, 400) = 'game_score_invalid', 'a day is not longer than its sun');
select pg_temp.check(pg_temp.lie(150, 200, 0, 1, 9000, 150) = 'game_score_invalid', 'more points than a day can give');
select pg_temp.check(pg_temp.lie(150, 400, 0, 1, 900, 150) = 'game_score_invalid', 'a flock bigger than its points');
select pg_temp.check(pg_temp.lie(150, 100, 300, 1, 900, 150) = 'game_score_invalid', 'more sheep led away than the points say');
select pg_temp.check(pg_temp.lie(150, 100, 0, 0, 900, 150) = 'game_score_invalid'
  and pg_temp.lie(150, 100, 0, 9, 900, 150) = 'game_score_invalid'
  and pg_temp.lie(150, -1, 0, 1, 900, 150) = 'game_score_invalid'
  and pg_temp.hint_of(format('select public.game_finish_otara(%L, null, 0, 8, 0, 1)', public.game_start('otara'))) = 'game_score_invalid',
  'a place there is not, no sheep at all, nothing');
select pg_temp.check(pg_temp.total(2) = 0, 'none of them gave experience');
select pg_temp.check(pg_temp.lie(12, 5, 0, 8, 0, 12.5) is null, 'lost at once: a day all the same');
select pg_temp.check(pg_temp.lie(150, 520, 380, 1, 5600, 150) is null, 'a day better than any bot has played is still honest');
select pg_temp.check(pg_temp.lie(100, 273, 48, 1, 2100, 150) is null, 'the word of the start came late: the day counts');

-- ---------- one day of experience for both games ----------
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check((pg_temp.ride(300, 20) ->> 'xp')::int = 0, 'a gallop of 300 points gives nothing yet');
select pg_temp.check((pg_temp.day(60, 40, 5, 4, 250, 60) ->> 'xp')::int = 1, 'the day on the pasture fills the 500');
select pg_temp.check((public.my_game('jailoo') ->> 'best')::int = 300 and (public.my_game('otara') ->> 'best')::int = 250,
  'each game has a record of its own');
select pg_temp.check((public.my_game('jailoo') ->> 'today_xp')::int = 1 and (public.my_game('otara') ->> 'today_points')::int = 550,
  'the day is one');
select pg_temp.day(150, 300, 90, 1, 2600, 150), pg_temp.day(150, 300, 90, 1, 2600, 150);
select pg_temp.check(pg_temp.total(3) = 10 and (pg_temp.ride(4000, 200) ->> 'xp')::int = 0, 'no more than 10 a day from the two');

rollback;
