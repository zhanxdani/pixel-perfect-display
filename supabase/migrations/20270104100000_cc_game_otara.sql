-- Вторая игра, «Отара» (docs/game.md): тот же флаг «game», те же забеги и тот же
-- опыт. Предел дня один на обе игры: очки «Галопа» и «Отары» складываются.
--
--   1. game_runs: игра «otara» и её цифры — овцы, сколько уведено, место.
--   2. _game_award — начисление, общее для двух игр; game_finish зовёт его же и
--      закрывает только забеги «Галопа».
--   3. game_finish_otara — конец дня на пастбище: цифры сверяются с правилами
--      (те же числа, что в src/components/game/otara/rules.ts).

-- ---------- 1. Игра ----------
alter table public.game_runs drop constraint if exists game_runs_game_check;
alter table public.game_runs add constraint game_runs_game_check check (game in ('jailoo', 'otara'));
alter table public.game_runs
  add column sheep integer,
  add column taken integer,
  add column place smallint;

create or replace function public._game_open(p_game text, p_user uuid)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_game is null or p_game not in ('jailoo', 'otara') then
    raise exception 'game_unknown: Такой игры нет' using errcode = '22023', hint = 'game_unknown';
  end if;
  if not public._flag_on('game', p_user) then
    raise exception 'game_closed: Игра пока закрыта' using errcode = '42501', hint = 'game_closed';
  end if;
end
$$;
revoke all on function public._game_open(text, uuid) from public, anon, authenticated;

-- Рекорд — у каждой игры свой; очки и опыт за сегодня — общие (день по Бишкеку).
create or replace function public._game_state(p_user uuid, p_game text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with today as (
    select coalesce(sum(r.points), 0) as points, coalesce(sum(r.xp), 0) as xp
    from public.game_runs r
    where r.user_id = p_user
      and r.finished_at >= date_trunc('day', now() at time zone 'Asia/Bishkek') at time zone 'Asia/Bishkek'
  )
  select jsonb_build_object(
    'best', coalesce((select max(r.points) from public.game_runs r where r.user_id = p_user and r.game = p_game), 0),
    'today_points', t.points,
    'today_xp', t.xp,
    'day_xp', coalesce((select x.amount from public.xp_rules x where x.code = 'game_xp_per_day'), 0),
    'points_per_xp', coalesce((select x.amount from public.xp_rules x where x.code = 'game_points_per_xp'), 0))
  from today t
$$;
revoke all on function public._game_state(uuid, text) from public, anon, authenticated;
drop index if exists public.game_runs_day_idx;
create index game_runs_day_idx on public.game_runs (user_id, finished_at);

-- ---------- 2. Опыт за законченный забег ----------
create or replace function public._game_award(p_user uuid, p_run uuid, p_game text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _state jsonb := public._game_state(p_user, p_game);
  _give integer;
begin
  _give := greatest(0, least((_state ->> 'day_xp')::integer,
      coalesce((_state ->> 'today_points')::integer / nullif((_state ->> 'points_per_xp')::integer, 0), 0))
    - (_state ->> 'today_xp')::integer);
  if _give > 0 and public.xp_award(p_user, _give, 'game', p_run::text, 'game_run') is not null then
    update public.game_runs r set xp = _give where r.id = p_run;
  else
    _give := 0;
  end if;
  return public._game_state(p_user, p_game) || jsonb_build_object('xp', _give);
end
$$;
revoke all on function public._game_award(uuid, uuid, text) from public, anon, authenticated;

-- Забег «Галопа». От прежней (20270103100000_cc_game.sql) отличается двумя
-- местами: чужая игра — «забег не найден», начисление — _game_award.
create or replace function public.game_finish(
  p_run uuid, p_metres integer, p_coins integer, p_points integer, p_seconds numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _run public.game_runs%rowtype;
begin
  -- Два забега одного человека закрываются по очереди: предел дня один.
  perform pg_advisory_xact_lock(hashtext('public.game_runs'), hashtext(_uid::text));
  select * into _run from public.game_runs r
  where r.id = p_run and r.user_id = _uid and r.game = 'jailoo' for update;
  if not found then
    raise exception 'game_run_unknown: Забег не найден' using errcode = '22023', hint = 'game_run_unknown';
  end if;
  if _run.finished_at is not null then
    return public._game_state(_uid, _run.game) || jsonb_build_object('xp', _run.xp);
  end if;
  perform public._game_open(_run.game, _uid);

  -- Конь идёт 14 м/с и разгоняется до 33: больше этого пути за это время не
  -- проскакать. Монет на метр — около 0,1; под кымызом монета — две. Минута —
  -- на случай, когда game_start дошёл не сразу: конь его не ждёт.
  if p_metres is null or p_coins is null or p_points is null or p_seconds is null
     or p_metres < 0 or p_coins < 0 or p_seconds < 0 or p_seconds > 7200
     or p_seconds > extract(epoch from now() - _run.started_at) + 60
     or p_metres > (33 * p_seconds - 19 * 80 * (1 - exp(-p_seconds / 80.0))) * 1.02 + 5
     or p_coins > p_metres * 0.2 + 10
     or p_points < p_metres + 10 * p_coins
     or p_points > p_metres + 20 * p_coins then
    raise exception 'game_score_invalid: Очки не сходятся с забегом' using errcode = '22023', hint = 'game_score_invalid';
  end if;

  update public.game_runs r
  set finished_at = now(), seconds = p_seconds, metres = p_metres, coins = p_coins, points = p_points
  where r.id = _run.id;
  return public._game_award(_uid, _run.id, _run.game);
end
$$;
revoke all on function public.game_finish(uuid, integer, integer, integer, numeric) from public, anon;
grant execute on function public.game_finish(uuid, integer, integer, integer, numeric) to authenticated;

-- ---------- 3. День на пастбище ----------
-- p_sheep — самая большая отара за день, p_taken — уведено у соседей, p_place —
-- место в конце. Повтор того же дня отвечает так же и ничего не добавляет.
create or replace function public.game_finish_otara(
  p_run uuid, p_sheep integer, p_taken integer, p_place integer, p_points integer, p_seconds numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _run public.game_runs%rowtype;
begin
  perform pg_advisory_xact_lock(hashtext('public.game_runs'), hashtext(_uid::text));
  select * into _run from public.game_runs r
  where r.id = p_run and r.user_id = _uid and r.game = 'otara' for update;
  if not found then
    raise exception 'game_run_unknown: Забег не найден' using errcode = '22023', hint = 'game_run_unknown';
  end if;
  if _run.finished_at is not null then
    return public._game_state(_uid, _run.game) || jsonb_build_object('xp', _run.xp);
  end if;
  perform public._game_open(_run.game, _uid);

  -- День — 150 секунд, овец на поле не больше 900, чабанов восемь. Начинают с
  -- пятью овцами; каждая следующая принесла не меньше 4 очков, уведённая — 7.
  -- Потолок — 45 очков в секунду и 300 за место. Внимательный человек набирает
  -- 1000–2000 за день, лучший день бота в сотнях прогонов — 4600, потолок — 7050.
  if p_sheep is null or p_taken is null or p_place is null or p_points is null or p_seconds is null
     or p_sheep not between 0 and 900 or p_taken < 0 or p_place not between 1 and 8
     or p_seconds < 0 or p_seconds > 155
     or p_seconds > extract(epoch from now() - _run.started_at) + 60
     or p_points < 4 * (p_sheep - 5) or p_points < 7::bigint * p_taken
     or p_points < 0 or p_points > 300 + 45 * p_seconds then
    raise exception 'game_score_invalid: Очки не сходятся с забегом' using errcode = '22023', hint = 'game_score_invalid';
  end if;

  update public.game_runs r
  set finished_at = now(), seconds = p_seconds, sheep = p_sheep, taken = p_taken, place = p_place, points = p_points
  where r.id = _run.id;
  return public._game_award(_uid, _run.id, _run.game);
end
$$;
revoke all on function public.game_finish_otara(uuid, integer, integer, integer, integer, numeric) from public, anon;
grant execute on function public.game_finish_otara(uuid, integer, integer, integer, integer, numeric) to authenticated;

insert into public.cc_migration_marks(name) values ('20270104100000_cc_game_otara') on conflict do nothing;
