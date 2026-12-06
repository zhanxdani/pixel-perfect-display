-- «Батл областей»: участники, сезоны, очки сезона, итоги (docs/battle.md;
-- ТЗ «Опыт, лиги, достижения и Батл областей», раздел 8, задача 8 плана).
--
-- Человек «выходит на батл» за одну из 9 областей (battle_regions — из ядра
-- опыта, 20261206100000_cc_xp_core.sql). Пока он участник, каждая строка его
-- журнала опыта (xp_ledger), созданная в датах сезона, идёт в его очки сезона
-- за область, за которую он сейчас играет: начисления, отмены, ручные снятия.
-- Очки области — сумма 50 лучших её участников. Раз в час задание pg_cron
-- закрывает сезон, у которого вышло время: итоги, достижения, уведомления.
--
--   таблицы:  battle_participants, battle_seasons, battle_season_points,
--             battle_season_results, battle_point_rows (какая строка журнала
--             пошла в какие очки), battle_season_members (кто был участником
--             на закрытии), battle_season_awards (какие достижения выдал
--             сезон — их забирает пересчёт)
--   внутри:   _battle_open, _battle_season_at, _battle_season_status,
--             _battle_add, _battle_ledger_points (триггер на xp_ledger),
--             _battle_people, _battle_region_scores, _battle_award_season,
--             _battle_write_results, battle_close_seasons
--   сайт:     battle_join, battle_change_region, battle_leave,
--             battle_update_visibility, get_battle (и гость),
--             admin_battle_seasons, admin_battle_save_season,
--             admin_battle_recalc_season
--   pg_cron:  battle-close-seasons (раз в час, где есть pg_cron)

-- ====================================================================
-- Таблицы
-- ====================================================================

-- Участник. Покинувший батл остаётся строкой с left_at: так смена области
-- «раз в сезон» не обходится выходом и новым входом, а номер входа (pioneer)
-- не выдаётся второй раз. Закрытый доступ — xp_restrictions.battle_banned_until
-- (ядро опыта).
create table public.battle_participants (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  battle_region text not null references public.battle_regions (code) on update cascade,
  city text check (char_length(city) <= 60),
  show_city boolean not null default false,
  show_in_ranking boolean not null default true,
  joined_at timestamptz not null default now(),
  region_changed_at timestamptz,
  left_at timestamptz,
  -- Номер первого входа: первые 100 — «Первопроходец».
  join_no integer,
  rules_accepted_at timestamptz not null default now()
);
create index battle_participants_region_idx on public.battle_participants (battle_region) where left_at is null;

-- Сезон. Даты — полуинтервал [starts_at, ends_at). status — для показа:
-- upcoming → active (по датам) → finished (закрыт заданием, closed_at).
create table public.battle_seasons (
  id uuid primary key default gen_random_uuid(),
  names jsonb not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'upcoming' check (status in ('upcoming', 'active', 'finished')),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (coalesce(names ->> 'ru', '') <> '')
);
create index battle_seasons_dates_idx on public.battle_seasons (starts_at, ends_at);

-- Очки человека в сезоне за область. Сменил область — новая строка, старая
-- остаётся за прежней областью. updated_at — когда очки последний раз
-- изменились: при равенстве выше тот, кто набрал раньше.
create table public.battle_season_points (
  season_id uuid not null references public.battle_seasons (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  battle_region text not null references public.battle_regions (code) on update cascade,
  points integer not null default 0 check (points >= 0),
  updated_at timestamptz not null default now(),
  primary key (season_id, user_id, battle_region)
);
create index battle_season_points_rank_idx on public.battle_season_points (season_id, battle_region, points desc, updated_at);
create index battle_season_points_user_idx on public.battle_season_points (user_id);

-- Строка журнала, которая пошла в очки, и сколько она реально изменила
-- (очки не уходят ниже 0). Отмена такой строки возвращает ровно это —
-- и в течение 7 дней после конца сезона тоже. Снятие после конца сезона
-- может задеть два сезона и две области — отсюда несколько строк на одну
-- строку журнала.
create table public.battle_point_rows (
  ledger_id bigint not null references public.xp_ledger (id) on delete cascade,
  season_id uuid not null references public.battle_seasons (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  battle_region text not null references public.battle_regions (code) on update cascade,
  amount integer not null,
  primary key (ledger_id, season_id, battle_region)
);
create index battle_point_rows_season_idx on public.battle_point_rows (season_id, user_id);

-- Итог сезона по областям: место, очки (50 лучших), участников.
create table public.battle_season_results (
  season_id uuid not null references public.battle_seasons (id) on delete cascade,
  battle_region text not null references public.battle_regions (code) on update cascade,
  place integer not null check (place >= 1),
  points integer not null check (points >= 0),
  participants integer not null check (participants >= 0),
  primary key (season_id, battle_region)
);

-- Кто был участником на закрытии сезона и за какую область. Пересчёт и
-- «Лучшие» прошлого сезона берут людей отсюда, а не из нынешнего состава:
-- кто покинул батл после закрытия, сохраняет то, что сезон ему дал; кто
-- вышел после — в итог не попадает.
create table public.battle_season_members (
  season_id uuid not null references public.battle_seasons (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  battle_region text not null references public.battle_regions (code) on update cascade,
  primary key (season_id, user_id)
);
create index battle_season_members_region_idx on public.battle_season_members (season_id, battle_region);

-- Достижения, которые выдал этот сезон (season_top10, season_champion,
-- region_winner): пересчёт забирает их у тех, кто больше не проходит.
create table public.battle_season_awards (
  season_id uuid not null references public.battle_seasons (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  code text not null check (code in ('season_top10', 'season_champion', 'region_winner')),
  primary key (season_id, user_id, code)
);

-- Права (docs/dual-mode.md): всё закрыто, читают и пишут только функции.
revoke all on public.battle_participants, public.battle_seasons, public.battle_season_points,
  public.battle_point_rows, public.battle_season_results, public.battle_season_members,
  public.battle_season_awards
  from anon, authenticated;
alter table public.battle_participants enable row level security;
alter table public.battle_seasons enable row level security;
alter table public.battle_season_points enable row level security;
alter table public.battle_point_rows enable row level security;
alter table public.battle_season_results enable row level security;
alter table public.battle_season_members enable row level security;
alter table public.battle_season_awards enable row level security;

-- ====================================================================
-- Внутренние функции
-- ====================================================================

-- Флаг battle (docs/flags.md): база проверяет только «включён / нет». Доля
-- посетителей решается в браузере, поэтому percent здесь — «включён».
-- Ступень staff — только сотрудникам.
create or replace function public._battle_open()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select f.audience in ('all', 'percent') or (f.audience = 'staff' and coalesce(public.is_moderator(), false))
    from public.site_flags f where f.key = 'battle'), false)
$$;

-- Сезон, в датах которого лежит момент: starts_at ≤ момент < ends_at.
-- Сезон, который начинается в полночь по Бишкеку, хранится как 18:00 UTC
-- накануне: даты — timestamptz, сравниваются как моменты.
create or replace function public._battle_season_at(p_at timestamptz)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select s.id from public.battle_seasons s
  where s.starts_at <= p_at and p_at < s.ends_at and s.closed_at is null
  order by s.starts_at
  limit 1
$$;

-- Статус для показа: закрытый — finished, ещё не начался — upcoming, иначе
-- active (и пока задание не закрыло вышедший сезон).
create or replace function public._battle_season_status(p_starts timestamptz, p_closed timestamptz)
returns text
language sql
stable
set search_path = public
as $$
  select case when p_closed is not null then 'finished' when now() < p_starts then 'upcoming' else 'active' end
$$;

-- Прибавить к очкам сезона (не ниже 0) и запомнить, что реально изменилось.
create or replace function public._battle_add(
  p_season uuid, p_user uuid, p_region text, p_amount integer, p_ledger bigint
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _points integer;
  _applied integer;
begin
  insert into public.battle_season_points (season_id, user_id, battle_region, points)
  values (p_season, p_user, p_region, 0)
  on conflict do nothing;
  select s.points into _points from public.battle_season_points s
  where s.season_id = p_season and s.user_id = p_user and s.battle_region = p_region
  for update;
  _applied := greatest(_points + p_amount, 0) - _points;
  if _applied <> 0 then
    update public.battle_season_points s set points = s.points + _applied, updated_at = now()
    where s.season_id = p_season and s.user_id = p_user and s.battle_region = p_region;
  end if;
  insert into public.battle_point_rows (ledger_id, season_id, user_id, battle_region, amount)
  values (p_ledger, p_season, p_user, p_region, _applied)
  on conflict (ledger_id, season_id, battle_region) do nothing;
end
$$;

-- Триггер на новую строку журнала опыта (ТЗ, 8.3).
--   * Достижения за итоги сезона в очки не идут никогда. Опыт задним числом
--     (source backfill и всё, что пишется, пока идёт расчёт задним числом:
--     он ставит tourricon.xp_backfill = on) — тоже (ТЗ, 13).
--   * Отмена строки, которая пошла в очки, возвращает ровно то, что та
--     изменила, той же области того же сезона — пока сезон не закрыт и ещё
--     7 дней после его конца (окно пересчёта). Отмена строки, которая в очки
--     не шла (до выхода на батл, при закрытом доступе), очков не меняет.
--   * Минус (снятие модератором) в течение 7 дней после конца сезона сначала
--     снимается с того сезона — со строки нынешней области, потом с другой,
--     — остаток с текущего (ТЗ, 8.3: «снятие … в течение 7 дней пересчёта
--     после конца сезона меняют его итоги»). Так — и у покинувшего батл, и
--     при закрытом доступе.
--   * Иначе строка идёт в очки, если человек сейчас участник (вышел на батл
--     не позже строки, не покинул) и строка создана в датах сезона: за
--     область, за которую он играет сейчас. При закрытом доступе плюсы не
--     идут, минусы идут. Очки не ниже 0.
create or replace function public._battle_ledger_points()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _orig public.battle_point_rows%rowtype;
  _p public.battle_participants%rowtype;
  _r record;
  _season uuid;
  _left integer := new.amount;
  _take integer;
begin
  if new.source = 'achievement' and new.source_ref in ('season_top10', 'season_champion', 'region_winner') then
    return null;
  end if;
  if new.source = 'backfill' or coalesce(current_setting('tourricon.xp_backfill', true), '') = 'on' then
    return null;
  end if;

  if new.reverses_id is not null then
    for _orig in
      select r.* from public.battle_point_rows r
      join public.battle_seasons s on s.id = r.season_id
      where r.ledger_id = new.reverses_id and new.created_at < s.ends_at + interval '7 days'
      order by r.season_id, r.battle_region
    loop
      perform public._battle_add(_orig.season_id, new.user_id, _orig.battle_region, -_orig.amount, new.id);
    end loop;
    return null;
  end if;

  select * into _p from public.battle_participants p where p.user_id = new.user_id;

  if _left < 0 then
    for _r in
      select sp.season_id, sp.battle_region, sp.points
      from public.battle_season_points sp
      join public.battle_seasons s on s.id = sp.season_id
      where sp.user_id = new.user_id and sp.points > 0
        and s.ends_at <= new.created_at and new.created_at < s.ends_at + interval '7 days'
      order by s.ends_at desc, (sp.battle_region = _p.battle_region) desc, sp.points desc, sp.battle_region
    loop
      exit when _left = 0;
      _take := greatest(_left, -_r.points);
      perform public._battle_add(_r.season_id, new.user_id, _r.battle_region, _take, new.id);
      _left := _left - _take;
    end loop;
    if _left = 0 then
      return null;
    end if;
  end if;

  if _p.user_id is null or _p.left_at is not null or _p.joined_at > new.created_at then
    return null;
  end if;
  if _left > 0 and exists (select 1 from public.xp_restrictions r
             where r.user_id = new.user_id and r.battle_banned_until > new.created_at) then
    return null;
  end if;
  _season := public._battle_season_at(new.created_at);
  if _season is null then
    return null;
  end if;
  perform public._battle_add(_season, new.user_id, _p.battle_region, _left, new.id);
  return null;
end
$$;

create trigger xp_ledger_battle_points
  after insert on public.xp_ledger
  for each row execute function public._battle_ledger_points();

-- Люди рейтинга сезона и их область. Текущий сезон — нынешние участники
-- за нынешнюю область; закрытый — участники на закрытии
-- (battle_season_members) за тогдашнюю область, кроме покинувших батл с тех
-- пор (из рейтинга они пропадают, ТЗ, 8.2). Закрытый доступ к батлу —
-- не в рейтинге и без наград (ТЗ, 11.1).
create or replace function public._battle_people(p_season uuid)
returns table (user_id uuid, battle_region text, show_in_ranking boolean, show_city boolean, city text)
language sql
stable
security definer
set search_path = public
as $$
  select p.user_id,
    case when s.closed_at is null then p.battle_region else m.battle_region end,
    p.show_in_ranking, p.show_city, p.city
  from public.battle_participants p
  join public.battle_seasons s on s.id = p_season
  left join public.battle_season_members m on m.season_id = p_season and m.user_id = p.user_id
  where p.left_at is null
    and (s.closed_at is null or m.user_id is not null)
    and not exists (select 1 from public.xp_restrictions r where r.user_id = p.user_id and r.battle_banned_until > now())
$$;

-- Очки областей сезона: сумма N лучших (xp_rules.battle_top_per_region, 50),
-- участников (сейчас в батле за область), место. Ничья — выше область,
-- которая набрала очки раньше: позже всех изменённая строка её лучших.
create or replace function public._battle_region_scores(p_season uuid)
returns table (code text, points integer, participants integer, reached_at timestamptz, place integer)
language sql
stable
security definer
set search_path = public
as $$
  with top_n as (
    select greatest(coalesce((select r.amount from public.xp_rules r where r.code = 'battle_top_per_region'), 50), 1) as n
  ), ranked as (
    select s.battle_region, s.points, s.updated_at,
      row_number() over (partition by s.battle_region order by s.points desc, s.updated_at, s.user_id) as rn
    from public.battle_season_points s
    where s.season_id = p_season and s.points > 0
  ), sums as (
    select r.battle_region, sum(r.points)::integer as points, max(r.updated_at) as reached_at
    from ranked r, top_n
    where r.rn <= top_n.n
    group by r.battle_region
  ), people as (
    select p.battle_region, count(*)::integer as n
    from public.battle_participants p
    where p.left_at is null
    group by p.battle_region
  )
  select b.code, coalesce(s.points, 0), coalesce(pe.n, 0), s.reached_at,
    (row_number() over (order by coalesce(s.points, 0) desc, s.reached_at nulls last, b.sort))::integer
  from public.battle_regions b
  left join sums s on s.battle_region = b.code
  left join people pe on pe.battle_region = b.code
$$;

-- Достижения итогов сезона (ТЗ, 7): лучший в своей области —
-- season_champion, десять лучших своей области — season_top10, все с очками
-- сезона, чья область победила, — region_winner. Люди — участники на
-- закрытии (battle_season_members) за ту область, за которую играли тогда:
-- кто сменил область, в прежней мест не занимает; кто покинул батл после
-- закрытия, своё сохраняет; закрытый доступ к батлу — без наград. Выдаёт
-- недостающее и забирает выданное этим сезоном у тех, кто больше не
-- проходит (пересчёт): бонус отменяется тихо, достижение снимается.
create or replace function public._battle_award_season(p_season uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _winner text;
  _r record;
  _ledger bigint;
begin
  select r.battle_region into _winner from public.battle_season_results r
  where r.season_id = p_season and r.place = 1 and r.points > 0;

  create temp table if not exists _battle_due (user_id uuid, code text) on commit drop;
  truncate _battle_due;
  insert into _battle_due (user_id, code)
  with members as (
    select m.user_id, m.battle_region from public.battle_season_members m
    where m.season_id = p_season
      and not exists (select 1 from public.xp_restrictions r where r.user_id = m.user_id and r.battle_banned_until > now())
  ), ranked as (
    select s.user_id, s.battle_region,
      row_number() over (partition by s.battle_region order by s.points desc, s.updated_at, s.user_id) as rn
    from public.battle_season_points s
    join members m on m.user_id = s.user_id and m.battle_region = s.battle_region
    where s.season_id = p_season and s.points > 0
  )
  select distinct x.user_id, x.code from (
    select r.user_id, 'season_champion' as code from ranked r where r.rn = 1
    union all
    select r.user_id, 'season_top10' from ranked r where r.rn <= 10
    union all
    select m.user_id, 'region_winner' from members m
    where m.battle_region = _winner
      and exists (select 1 from public.battle_season_points s
                  where s.season_id = p_season and s.user_id = m.user_id and s.points > 0)
  ) x;

  -- Забрать то, что этот сезон выдал зря.
  for _r in
    select a.user_id, a.code from public.battle_season_awards a
    where a.season_id = p_season
      and not exists (select 1 from _battle_due d where d.user_id = a.user_id and d.code = a.code)
    order by a.user_id, a.code
  loop
    select ua.ledger_id into _ledger from public.xp_user_achievements ua
    where ua.user_id = _r.user_id and ua.code = _r.code;
    if _ledger is not null then
      perform public.xp_reverse(_ledger, null, null, null, true);
    end if;
    delete from public.xp_user_achievements ua where ua.user_id = _r.user_id and ua.code = _r.code;
    delete from public.battle_season_awards a
    where a.season_id = p_season and a.user_id = _r.user_id and a.code = _r.code;
  end loop;

  -- Выдать недостающее. Достижение выдаётся один раз за всё время: у кого оно
  -- уже есть с прошлого сезона, тому этот сезон его не записывает.
  for _r in
    select d.user_id, d.code from _battle_due d
    where not exists (select 1 from public.battle_season_awards a
                      where a.season_id = p_season and a.user_id = d.user_id and a.code = d.code)
    order by d.user_id, d.code
  loop
    if public.xp_unlock_achievement(_r.user_id, _r.code) then
      insert into public.battle_season_awards (season_id, user_id, code) values (p_season, _r.user_id, _r.code)
      on conflict do nothing;
    end if;
  end loop;
end
$$;

-- Итоги сезона: таблица мест по областям заново. «Участников» — на
-- закрытии (battle_season_members), а не сегодня.
create or replace function public._battle_write_results(p_season uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.battle_season_results r where r.season_id = p_season;
  insert into public.battle_season_results (season_id, battle_region, place, points, participants)
  select p_season, s.code, s.place, s.points,
    (select count(*)::integer from public.battle_season_members m
     where m.season_id = p_season and m.battle_region = s.code)
  from public._battle_region_scores(p_season) s;
end
$$;

-- Задание pg_cron, раз в час: начавшиеся сезоны — active; сезон, у которого
-- вышло время, закрывается — итоги, достижения, уведомление участникам
-- (xp_events season_result). Повтор ничего не меняет: закрытый сезон не
-- закрывается снова. Число закрытых.
create or replace function public.battle_close_seasons()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.battle_seasons%rowtype;
  _n integer := 0;
begin
  update public.battle_seasons s set status = 'active'
  where s.status = 'upcoming' and s.closed_at is null and s.starts_at <= now();

  for _s in
    select * from public.battle_seasons s
    where s.closed_at is null and s.ends_at <= now()
    order by s.ends_at
    for update skip locked
  loop
    -- Кто участник на закрытии: вышел на батл до конца сезона и не покинул.
    insert into public.battle_season_members (season_id, user_id, battle_region)
    select _s.id, p.user_id, p.battle_region from public.battle_participants p
    where p.left_at is null and p.joined_at < _s.ends_at
    on conflict do nothing;
    perform public._battle_write_results(_s.id);
    perform public._battle_award_season(_s.id);
    update public.battle_seasons s set status = 'finished', closed_at = now() where s.id = _s.id;

    -- Одно уведомление каждому участнику на закрытии: его область, её место,
    -- его место в ней и очки за неё (без очков — место null).
    insert into public.xp_events (user_id, kind, payload)
    select m.user_id, 'season_result',
      jsonb_build_object('season_id', _s.id, 'season', _s.names, 'region', m.battle_region,
        'region_place', r.place, 'place', rk.place, 'points', coalesce(sp.points, 0))
    from public.battle_season_members m
    join public.battle_season_results r on r.season_id = _s.id and r.battle_region = m.battle_region
    left join public.battle_season_points sp
      on sp.season_id = _s.id and sp.user_id = m.user_id and sp.battle_region = m.battle_region
    left join (
      select s.user_id, row_number() over (partition by s.battle_region
          order by s.points desc, s.updated_at, s.user_id) as place
      from public.battle_season_points s
      join public.battle_season_members om
        on om.season_id = _s.id and om.user_id = s.user_id and om.battle_region = s.battle_region
      where s.season_id = _s.id and s.points > 0
    ) rk on rk.user_id = m.user_id
    where m.season_id = _s.id;
    _n := _n + 1;
  end loop;
  return _n;
end
$$;

-- ====================================================================
-- Участие
-- ====================================================================

create or replace function public._battle_check_banned(p_user uuid)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.xp_restrictions r where r.user_id = p_user and r.battle_banned_until > now()) then
    raise exception 'battle_banned: Доступ к батлу закрыт' using errcode = '42501', hint = 'battle_banned';
  end if;
end
$$;

-- Сменить область можно раз в сезон: смена уже была в датах текущего сезона —
-- нельзя. Без сезона — без ограничения.
create or replace function public._battle_check_region_change(p_changed_at timestamptz)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _season uuid := public._battle_season_at(now());
begin
  if p_changed_at is not null and _season is not null and exists (
    select 1 from public.battle_seasons s
    where s.id = _season and p_changed_at >= s.starts_at and p_changed_at < s.ends_at
  ) then
    raise exception 'battle_region_change_limit: Область можно сменить раз в сезон'
      using errcode = '22023', hint = 'battle_region_change_limit';
  end if;
end
$$;

-- Выйти на батл (ТЗ, 8.2): нужен ник; область из 9; город — по желанию, до 60
-- символов; видимость. Вызов — согласие с правилами. Достижения battle_join и
-- (первые 100) pioneer. Вернуться после выхода можно; за другую область —
-- это смена области (раз в сезон).
create or replace function public.battle_join(
  p_region text,
  p_city text,
  p_show_city boolean,
  p_show_in_ranking boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _city text := nullif(btrim(coalesce(p_city, '')), '');
  _old public.battle_participants%rowtype;
  _no integer;
begin
  if not public._battle_open() then
    raise exception 'battle_closed: Батл пока закрыт' using errcode = '42501', hint = 'battle_closed';
  end if;
  if not exists (select 1 from public.profiles p where p.id = _uid and nullif(btrim(p.username), '') is not null) then
    raise exception 'battle_nick_required: Сначала выберите ник в профиле' using errcode = '22023', hint = 'battle_nick_required';
  end if;
  perform public._battle_check_banned(_uid);
  if p_region is null or not exists (select 1 from public.battle_regions b where b.code = p_region) then
    raise exception 'battle_region_invalid: Неизвестная область' using errcode = '22023', hint = 'battle_region_invalid';
  end if;
  if char_length(_city) > 60 then
    raise exception 'battle_city_too_long: Город — до 60 символов' using errcode = '22023', hint = 'battle_city_too_long';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('battle_join', 0));
  select * into _old from public.battle_participants p where p.user_id = _uid for update;
  if found then
    if _old.left_at is null then
      raise exception 'battle_already_joined: Вы уже в батле' using errcode = '22023', hint = 'battle_already_joined';
    end if;
    if _old.battle_region <> p_region then
      perform public._battle_check_region_change(_old.region_changed_at);
    end if;
    update public.battle_participants p set
      battle_region = p_region,
      city = _city,
      show_city = coalesce(p_show_city, false),
      show_in_ranking = coalesce(p_show_in_ranking, true),
      joined_at = now(),
      left_at = null,
      region_changed_at = case when _old.battle_region <> p_region then now() else p.region_changed_at end,
      rules_accepted_at = now()
    where p.user_id = _uid;
  else
    select coalesce(max(p.join_no), 0) + 1 into _no from public.battle_participants p;
    insert into public.battle_participants (user_id, battle_region, city, show_city, show_in_ranking, join_no)
    values (_uid, p_region, _city, coalesce(p_show_city, false), coalesce(p_show_in_ranking, true), _no);
  end if;

  -- После строки участника: бонусы выхода — первые очки сезона.
  perform public.xp_unlock_achievement(_uid, 'battle_join');
  if coalesce(_no, _old.join_no, 101) <= 100 then
    perform public.xp_unlock_achievement(_uid, 'pioneer');
  end if;
end
$$;

-- Сменить область (раз в сезон): очки сезона остаются за прежней областью.
create or replace function public.battle_change_region(p_region text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _p public.battle_participants%rowtype;
begin
  if not public._battle_open() then
    raise exception 'battle_closed: Батл пока закрыт' using errcode = '42501', hint = 'battle_closed';
  end if;
  select * into _p from public.battle_participants p where p.user_id = _uid and p.left_at is null for update;
  if not found then
    raise exception 'battle_not_joined: Вы не в батле' using errcode = '22023', hint = 'battle_not_joined';
  end if;
  perform public._battle_check_banned(_uid);
  if p_region is null or not exists (select 1 from public.battle_regions b where b.code = p_region) then
    raise exception 'battle_region_invalid: Неизвестная область' using errcode = '22023', hint = 'battle_region_invalid';
  end if;
  if p_region = _p.battle_region then
    return;
  end if;
  perform public._battle_check_region_change(_p.region_changed_at);
  update public.battle_participants p set battle_region = p_region, region_changed_at = now()
  where p.user_id = _uid;
end
$$;

-- Покинуть батл: из рейтинга человек пропадает, общий опыт остаётся. Очки,
-- которые он уже принёс области, остаются у неё.
create or replace function public.battle_leave()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  update public.battle_participants p set left_at = now() where p.user_id = _uid and p.left_at is null;
end
$$;

-- Видимость: показывать ли город, показывать ли в рейтинге (null — как было).
create or replace function public.battle_update_visibility(p_show_city boolean, p_show_in_ranking boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  update public.battle_participants p set
    show_city = coalesce(p_show_city, p.show_city),
    show_in_ranking = coalesce(p_show_in_ranking, p.show_in_ranking)
  where p.user_id = _uid and p.left_at is null;
  if not found then
    raise exception 'battle_not_joined: Вы не в батле' using errcode = '22023', hint = 'battle_not_joined';
  end if;
end
$$;

-- ====================================================================
-- Страница /battle — одна функция на просмотр (ТЗ, 15)
-- ====================================================================

-- Сезон, области (очки, место, участников, в среднем, «стань первым»), лучшие
-- (50 всех или области; у прошлого сезона в области — 10), «я» для вошедшего.
-- p_season_id null — текущий сезон, иначе последний начавшийся, иначе
-- ближайший. Приватность (ТЗ, 15; Review Focus 3): скрытый участник —
-- «Скрытый участник» без ника, лиги и города; ник — только у активного
-- аккаунта, который зритель может видеть (блокировки); город — только с
-- согласия. Ни одного id человека в ответе. Флаг выключен — {"open": false}.
create or replace function public.get_battle(p_season_id uuid default null, p_region text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _viewer uuid := auth.uid();
  _s public.battle_seasons%rowtype;
  _finished boolean;
  _limit integer;
  _regions jsonb;
  _top jsonb;
  _me jsonb := null;
  _p public.battle_participants%rowtype;
  _banned timestamptz;
  _current uuid := public._battle_season_at(now());
begin
  if not public._battle_open() then
    return jsonb_build_object('open', false);
  end if;
  if _viewer is not null and not public.is_active_user(_viewer) then
    _viewer := null;
  end if;
  if p_region is not null and not exists (select 1 from public.battle_regions b where b.code = p_region) then
    p_region := null;
  end if;

  if p_season_id is not null then
    select * into _s from public.battle_seasons s where s.id = p_season_id;
  end if;
  if _s.id is null then
    select * into _s from public.battle_seasons s where s.id = _current;
  end if;
  if _s.id is null then
    select * into _s from public.battle_seasons s where s.starts_at <= now() order by s.ends_at desc limit 1;
  end if;
  if _s.id is null then
    select * into _s from public.battle_seasons s order by s.starts_at limit 1;
  end if;
  _finished := _s.closed_at is not null;
  _limit := case when _finished and p_region is not null then 10 else 50 end;

  -- Области.
  if _finished then
    select jsonb_agg(jsonb_build_object('code', b.code, 'names', b.names, 'is_city', b.is_city,
        'points', r.points, 'place', r.place, 'participants', r.participants,
        'avg', case when r.participants > 0 then round(r.points::numeric / r.participants)::int else 0 end,
        -- «Стань первым» — призыв в идущем сезоне, у закрытого его нет.
        'few', false) order by r.place)
    into _regions
    from public.battle_season_results r join public.battle_regions b on b.code = r.battle_region
    where r.season_id = _s.id;
  else
    select jsonb_agg(jsonb_build_object('code', b.code, 'names', b.names, 'is_city', b.is_city,
        'points', x.points, 'place', x.place, 'participants', x.participants,
        'avg', case when x.participants > 0 then round(x.points::numeric / x.participants)::int else 0 end,
        'few', x.participants < 3) order by x.place)
    into _regions
    from public._battle_region_scores(_s.id) x join public.battle_regions b on b.code = x.code;
  end if;

  -- Лучшие (_battle_people). «Все» — один человек одной строкой: его очки
  -- сезона во всех областях, под областью, за которую он играет. Область —
  -- кто за неё играет, с очками за неё.
  with people as (
    select * from public._battle_people(_s.id)
  ), scored as (
    select pe.user_id, pe.battle_region, pe.show_in_ranking, pe.show_city, pe.city,
      sum(s.points)::integer as points, max(s.updated_at) as updated_at
    from people pe
    join public.battle_season_points s on s.user_id = pe.user_id and s.season_id = _s.id
      and (p_region is null or s.battle_region = pe.battle_region)
    where s.points > 0 and (p_region is null or pe.battle_region = p_region)
    group by pe.user_id, pe.battle_region, pe.show_in_ranking, pe.show_city, pe.city
  ), ranked as (
    select sc.*, row_number() over (order by sc.points desc, sc.updated_at, sc.user_id) as place
    from scored sc
  ), shown as (
    select r.*, coalesce(r.user_id = _viewer, false) as me,
      (coalesce(r.user_id = _viewer, false)
        or (r.show_in_ranking and coalesce(public.can_see(_viewer, r.user_id, 'everyone'), false))) as visible
    from ranked r
    where r.place <= _limit
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'place', sh.place,
      'points', sh.points,
      'region', sh.battle_region,
      'me', sh.me,
      'hidden', not sh.visible,
      'nick', case when sh.visible then pr.username end,
      'avatar_url', case when sh.visible then pr.avatar_url end,
      'league', case when sh.visible then coalesce(t.league_code, 'bronze') end,
      'city', case when sh.visible and sh.show_city then sh.city end) order by sh.place), '[]'::jsonb)
  into _top
  from shown sh
  join public.profiles pr on pr.id = sh.user_id
  left join public.traveller_xp t on t.user_id = sh.user_id;

  -- «Я».
  if _viewer is not null then
    select r.battle_banned_until into _banned from public.xp_restrictions r
    where r.user_id = _viewer and r.battle_banned_until > now();
    select * into _p from public.battle_participants p where p.user_id = _viewer;
    if _p.user_id is not null and _p.left_at is null then
      _me := jsonb_build_object(
        'joined', true,
        'region', _p.battle_region,
        'city', _p.city,
        'show_city', _p.show_city,
        'show_in_ranking', _p.show_in_ranking,
        'joined_at', _p.joined_at,
        'banned_until', _banned,
        'can_change_region', _banned is null and not (_p.region_changed_at is not null and _current is not null
          and exists (select 1 from public.battle_seasons s where s.id = _current
                      and _p.region_changed_at >= s.starts_at and _p.region_changed_at < s.ends_at)),
        'points', coalesce((select s.points from public.battle_season_points s
          where s.season_id = _s.id and s.user_id = _viewer and s.battle_region = _p.battle_region), 0),
        'region_place', (
          select x.place from (
            select s.user_id, row_number() over (order by s.points desc, s.updated_at, s.user_id) as place
            from public.battle_season_points s
            join public._battle_people(_s.id) pe on pe.user_id = s.user_id and pe.battle_region = s.battle_region
            where s.season_id = _s.id and s.battle_region = _p.battle_region and s.points > 0) x
          where x.user_id = _viewer));
    else
      _me := jsonb_build_object(
        'joined', false,
        'has_nick', exists (select 1 from public.profiles p where p.id = _viewer and nullif(btrim(p.username), '') is not null),
        'banned_until', _banned,
        'left_region', case when _p.user_id is not null then _p.battle_region end);
    end if;
  end if;

  return jsonb_build_object(
    'open', true,
    'season', case when _s.id is null then null else jsonb_build_object(
      'id', _s.id, 'names', _s.names, 'starts_at', _s.starts_at, 'ends_at', _s.ends_at,
      'status', public._battle_season_status(_s.starts_at, _s.closed_at)) end,
    'seasons', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'names', s.names, 'starts_at', s.starts_at,
          'ends_at', s.ends_at, 'status', public._battle_season_status(s.starts_at, s.closed_at)) order by s.starts_at desc)
      from (select * from public.battle_seasons s where s.starts_at <= now() order by s.starts_at desc limit 12) s),
      '[]'::jsonb),
    'next', (select jsonb_build_object('id', s.id, 'names', s.names, 'starts_at', s.starts_at, 'ends_at', s.ends_at)
      from public.battle_seasons s where s.starts_at > now() order by s.starts_at limit 1),
    'winner', case when _finished then (select r.battle_region from public.battle_season_results r
      where r.season_id = _s.id and r.place = 1 and r.points > 0) end,
    'top_per_region', coalesce((select r.amount from public.xp_rules r where r.code = 'battle_top_per_region'), 50),
    'regions', coalesce(_regions, (select jsonb_agg(jsonb_build_object('code', b.code, 'names', b.names,
        'is_city', b.is_city, 'points', 0, 'place', b.sort, 'participants', 0, 'avg', 0, 'few', true) order by b.sort)
      from public.battle_regions b)),
    'region', p_region,
    'top', _top,
    'me', _me);
end
$$;

-- ====================================================================
-- Админ: сезоны (ТЗ, 11.3)
-- ====================================================================

-- Все сезоны с итогами (для /admin/xp/seasons и картинки «Итоги сезона»).
create or replace function public.admin_battle_seasons()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', s.id, 'names', s.names, 'starts_at', s.starts_at, 'ends_at', s.ends_at,
        'status', public._battle_season_status(s.starts_at, s.closed_at), 'closed_at', s.closed_at,
        'recalc_until', case when s.closed_at is not null then s.ends_at + interval '7 days' end,
        'participants', (select count(distinct sp.user_id) from public.battle_season_points sp
          where sp.season_id = s.id and sp.points > 0),
        'results', coalesce((select jsonb_agg(jsonb_build_object('region', r.battle_region, 'names', b.names,
            'place', r.place, 'points', r.points, 'participants', r.participants) order by r.place)
          from public.battle_season_results r join public.battle_regions b on b.code = r.battle_region
          where r.season_id = s.id), '[]'::jsonb))
      order by s.starts_at desc)
    from public.battle_seasons s), '[]'::jsonb);
end
$$;

-- Создать (p_id null) или изменить сезон. Названия ru/en/ky (en и ky — как
-- ru, если не заданы), до 60 символов. Сезоны не пересекаются. Новый сезон
-- не начинается в прошлом: очки идут с начала сезона, а прошлое уже прошло
-- мимо триггера. У начавшегося меняется только конец (не в прошлое),
-- закрытый не меняется.
create or replace function public.admin_battle_save_season(
  p_id uuid,
  p_names jsonb,
  p_starts_at timestamptz,
  p_ends_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _ru text := nullif(btrim(coalesce(p_names ->> 'ru', '')), '');
  _names jsonb;
  _old public.battle_seasons%rowtype;
  _id uuid;
begin
  perform public.assert_admin();
  if _ru is null or char_length(_ru) > 60
     or char_length(coalesce(p_names ->> 'en', '')) > 60 or char_length(coalesce(p_names ->> 'ky', '')) > 60 then
    raise exception 'battle_season_name: Нужно название сезона до 60 символов' using errcode = '22023', hint = 'battle_season_name';
  end if;
  _names := jsonb_build_object('ru', _ru,
    'en', coalesce(nullif(btrim(coalesce(p_names ->> 'en', '')), ''), _ru),
    'ky', coalesce(nullif(btrim(coalesce(p_names ->> 'ky', '')), ''), _ru));
  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    raise exception 'battle_season_dates: Конец сезона — позже начала' using errcode = '22023', hint = 'battle_season_dates';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('battle_seasons', 0));
  if p_id is not null then
    select * into _old from public.battle_seasons s where s.id = p_id for update;
    if not found then
      raise exception 'battle_season_not_found: Сезон не найден' using errcode = 'P0002', hint = 'not_found';
    end if;
    if _old.closed_at is not null then
      raise exception 'battle_season_finished: Закрытый сезон не меняется' using errcode = '22023', hint = 'battle_season_finished';
    end if;
    if _old.starts_at <= now() then
      if p_starts_at <> _old.starts_at then
        raise exception 'battle_season_started: У начавшегося сезона меняется только конец'
          using errcode = '22023', hint = 'battle_season_started';
      end if;
      if p_ends_at <= now() then
        raise exception 'battle_season_dates: Конец сезона — не в прошлом' using errcode = '22023', hint = 'battle_season_dates';
      end if;
    end if;
  end if;
  if (p_id is null or _old.starts_at > now()) and p_starts_at < now() - interval '1 minute' then
    raise exception 'battle_season_past: Сезон не начинается в прошлом' using errcode = '22023', hint = 'battle_season_past';
  end if;
  if exists (select 1 from public.battle_seasons s
             where s.id is distinct from p_id and s.starts_at < p_ends_at and p_starts_at < s.ends_at) then
    raise exception 'battle_season_overlap: Сезоны не пересекаются' using errcode = '22023', hint = 'battle_season_overlap';
  end if;

  if p_id is null then
    insert into public.battle_seasons (names, starts_at, ends_at, status)
    values (_names, p_starts_at, p_ends_at, case when p_starts_at <= now() then 'active' else 'upcoming' end)
    returning id into _id;
  else
    update public.battle_seasons s set names = _names, starts_at = p_starts_at, ends_at = p_ends_at,
      status = case when p_starts_at <= now() then 'active' else 'upcoming' end
    where s.id = p_id;
    _id := p_id;
  end if;
  perform public.log_admin_action('battle.season_save', 'battle_season', _id,
    case when p_id is null then null else jsonb_build_object('names', _old.names, 'starts_at', _old.starts_at,
      'ends_at', _old.ends_at) end,
    jsonb_build_object('names', _names, 'starts_at', p_starts_at, 'ends_at', p_ends_at));
  return _id;
end
$$;

-- Пересчитать итог закрытого сезона в течение 7 дней после конца (ТЗ, 8.5):
-- если модерация сняла накрученные очки. Итоги и достижения — заново.
create or replace function public.admin_battle_recalc_season(p_season uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.battle_seasons%rowtype;
begin
  perform public.assert_admin();
  select * into _s from public.battle_seasons s where s.id = p_season for update;
  if not found then
    raise exception 'battle_season_not_found: Сезон не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _s.closed_at is null then
    raise exception 'battle_season_not_finished: Сезон ещё не закрыт' using errcode = '22023', hint = 'battle_season_not_finished';
  end if;
  if now() >= _s.ends_at + interval '7 days' then
    raise exception 'battle_recalc_expired: Итог пересчитывают в течение 7 дней после конца сезона'
      using errcode = '22023', hint = 'battle_recalc_expired';
  end if;
  perform public._battle_write_results(p_season);
  perform public._battle_award_season(p_season);
  perform public.log_admin_action('battle.season_recalc', 'battle_season', p_season, null,
    (select jsonb_agg(jsonb_build_object('region', r.battle_region, 'place', r.place, 'points', r.points) order by r.place)
     from public.battle_season_results r where r.season_id = p_season));
end
$$;

-- ====================================================================
-- Права на функции
-- ====================================================================
do $$
declare
  _f text;
begin
  -- Внутренние: только другие функции базы и задание pg_cron.
  foreach _f in array array[
    'public._battle_open()',
    'public._battle_season_at(timestamptz)',
    'public._battle_season_status(timestamptz, timestamptz)',
    'public._battle_add(uuid, uuid, text, integer, bigint)',
    'public._battle_ledger_points()',
    'public._battle_people(uuid)',
    'public._battle_region_scores(uuid)',
    'public._battle_award_season(uuid)',
    'public._battle_write_results(uuid)',
    'public._battle_check_banned(uuid)',
    'public._battle_check_region_change(timestamptz)',
    'public.battle_close_seasons()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', _f);
  end loop;

  -- Сайт, только вошедший.
  foreach _f in array array[
    'public.battle_join(text, text, boolean, boolean)',
    'public.battle_change_region(text)',
    'public.battle_leave()',
    'public.battle_update_visibility(boolean, boolean)',
    'public.admin_battle_seasons()',
    'public.admin_battle_save_season(uuid, jsonb, timestamptz, timestamptz)',
    'public.admin_battle_recalc_season(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', _f);
    execute format('grant execute on function %s to authenticated', _f);
  end loop;

  -- И гостю.
  execute 'revoke all on function public.get_battle(uuid, text) from public';
  execute 'grant execute on function public.get_battle(uuid, text) to anon, authenticated';
end $$;

-- ====================================================================
-- pg_cron: раз в час (на 7-й минуте), где он есть (не на e2e и SQL-тестах).
-- Чистый SQL, pg_net не нужен.
-- ====================================================================
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute 'select cron.unschedule(jobid) from cron.job where jobname = $1' using 'battle-close-seasons';
    execute $cron$ select cron.schedule('battle-close-seasons', '7 * * * *', 'select public.battle_close_seasons()') $cron$;
  else
    raise notice 'pg_cron is not installed: seasons close only when battle_close_seasons() is called (docs/battle.md)';
  end if;
end
$$;

insert into public.cc_migration_marks(name) values ('20261207160000_cc_battle') on conflict do nothing;
