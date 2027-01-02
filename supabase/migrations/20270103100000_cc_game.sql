-- Игра «Галоп по джайлоо» (docs/game.md): очки игры идут в опыт аккаунта.
--
--   1. Флаг выкатки «game» (docs/flags.md): страница /game и входы на неё.
--   2. game_runs — забеги. Забег открывает game_start, закрывает game_finish:
--      цифры сверяются с прошедшим временем, скоростью коня и числом монет на
--      пути (те же числа, что в src/components/game/engine/rules.ts).
--   3. Очки → опыт: «очков за 1 XP» и «XP в день» — правила xp_rules, админ
--      меняет их в «Опыт и лиги». День — по Бишкеку. Очки забегов за день
--      складываются, поэтому короткие забеги не пропадают.
--   4. В «Батл областей» опыт за игру не идёт: там считают поездки.

-- ---------- 1. Флаг ----------
alter table public.site_flags drop constraint if exists site_flags_key_check;
alter table public.site_flags add constraint site_flags_key_check
  check (key in ('shop_rent', 'investors_link', 'shop', 'agents_credit',
    'weather_widget', 'web_push', 'organizer_analytics', 'participants_list',
    'reply_templates', 'review_diff',
    'battle', 'xp_claims', 'league_discounts',
    'battle_nav', 'hike_guides',
    'hotels', 'android_app',
    'game'));
insert into public.site_flags (key, is_on, audience) values ('game', false, 'off')
on conflict (key) do nothing;

-- ---------- 2. Опыт: источник и пределы ----------
alter table public.xp_ledger drop constraint if exists xp_ledger_source_check;
alter table public.xp_ledger add constraint xp_ledger_source_check
  check (source in ('booking', 'review', 'contest_entry', 'contest_result', 'claim',
    'manual', 'achievement', 'invite', 'group_trip', 'backfill', 'game'));

insert into public.xp_rules (code, amount, params) values
  ('game_points_per_xp', 500, '{"kind": "limit"}'),
  ('game_xp_per_day', 10, '{"kind": "limit"}')
on conflict (code) do nothing;

-- Опыт за игру не идёт в очки сезона: условие на триггере, функция прежняя.
drop trigger if exists xp_ledger_battle_points on public.xp_ledger;
create trigger xp_ledger_battle_points
  after insert on public.xp_ledger
  for each row when (new.source <> 'game')
  execute function public._battle_ledger_points();

-- ---------- 3. Забеги ----------
create table public.game_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  game text not null check (game in ('jailoo')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  seconds numeric(7, 2),
  metres integer,
  coins integer,
  points integer,
  xp integer not null default 0
);
create index game_runs_day_idx on public.game_runs (user_id, game, finished_at);
create index game_runs_best_idx on public.game_runs (user_id, game, points desc nulls last);
alter table public.game_runs enable row level security;
-- Читают и пишут только функции ниже.
revoke all on table public.game_runs from public, anon, authenticated;

-- Игра есть и открыта этому человеку.
create or replace function public._game_open(p_game text, p_user uuid)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_game is null or p_game not in ('jailoo') then
    raise exception 'game_unknown: Такой игры нет' using errcode = '22023', hint = 'game_unknown';
  end if;
  if not public._flag_on('game', p_user) then
    raise exception 'game_closed: Игра пока закрыта' using errcode = '42501', hint = 'game_closed';
  end if;
end
$$;
revoke all on function public._game_open(text, uuid) from public, anon, authenticated;

-- Рекорд, очки и опыт за сегодня (день по Бишкеку), правило.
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
    where r.user_id = p_user and r.game = p_game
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

create or replace function public.my_game(p_game text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  return public._game_state(_uid, p_game);
end
$$;
revoke all on function public.my_game(text) from public, anon;
grant execute on function public.my_game(text) to authenticated;

-- Забег начался. Незаконченные (закрыли вкладку) не копятся: остаются пять.
create or replace function public.game_start(p_game text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _id uuid;
begin
  perform public._game_open(p_game, _uid);
  delete from public.game_runs r
  where r.user_id = _uid and r.finished_at is null and r.id not in (
    select k.id from public.game_runs k
    where k.user_id = _uid and k.finished_at is null
    order by k.started_at desc, k.id limit 4);
  insert into public.game_runs (user_id, game) values (_uid, p_game) returning id into _id;
  return _id;
end
$$;
revoke all on function public.game_start(text) from public, anon;
grant execute on function public.game_start(text) to authenticated;

-- Забег закончен. Повтор того же забега (ответ не дошёл) отвечает так же и
-- ничего не добавляет.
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
  _state jsonb;
  _give integer;
begin
  -- Два забега одного человека закрываются по очереди: предел дня один.
  perform pg_advisory_xact_lock(hashtext('public.game_runs'), hashtext(_uid::text));
  select * into _run from public.game_runs r where r.id = p_run and r.user_id = _uid for update;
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

  _state := public._game_state(_uid, _run.game);
  _give := greatest(0, least((_state ->> 'day_xp')::integer,
      coalesce((_state ->> 'today_points')::integer / nullif((_state ->> 'points_per_xp')::integer, 0), 0))
    - (_state ->> 'today_xp')::integer);
  if _give > 0 and public.xp_award(_uid, _give, 'game', _run.id::text, 'game_run') is not null then
    update public.game_runs r set xp = _give where r.id = _run.id;
  else
    _give := 0;
  end if;
  return public._game_state(_uid, _run.game) || jsonb_build_object('xp', _give);
end
$$;
revoke all on function public.game_finish(uuid, integer, integer, integer, numeric) from public, anon;
grant execute on function public.game_finish(uuid, integer, integer, integer, numeric) to authenticated;

insert into public.cc_migration_marks(name) values ('20270103100000_cc_game') on conflict do nothing;
