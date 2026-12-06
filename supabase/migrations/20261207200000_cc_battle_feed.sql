-- «Батл областей»: лента событий, обгоны областей и флаг кнопки «Батл»
-- (docs/battle.md, «Лента и обгоны»; docs/flags.md, battle_nav).
--
-- Сайт показывает батл «вживую» самым дешёвым способом: раз в 45 секунд
-- спрашивает get_battle_feed() — последние начисления видимых участников,
-- последние обгоны областей, места и очки областей. Потоков и realtime нет.
--
--   флаг:     battle_nav — кнопка «Батл» в шапке и меню (вместе с battle)
--   таблицы:  battle_region_places (места областей идущего сезона, какими их
--             видел последний пересчёт), battle_overtakes (кто кого обогнал)
--   внутри:   _battle_track_places (триггер на battle_season_points)
--   сайт:     get_battle_feed (и гость)
--
-- Приватность (ТЗ, 15; Review Focus 3 плана опыта). Событие ленты — только
-- то, что «Лучшие» get_battle уже показывают об этом человеке: ник, лига,
-- город с согласия, область, очки. Скрытый участник (show_in_ranking = false),
-- закрытый доступ к батлу, покинувший батл, неактивный аккаунт, блокировка
-- между зрителем и человеком, человек за пределами 50 лучших своей области —
-- в ленту не попадают вовсе, и для самого себя тоже. За что начислено
-- (тур, отзыв, заявка) не отдаётся: это разделы профиля со своей видимостью.
-- Обгоны и «где набирают очки» — только области, без людей.

-- ====================================================================
-- Флаг кнопки (docs/flags.md, «Как добавить флаг»)
-- ====================================================================
alter table public.site_flags drop constraint if exists site_flags_key_check;
alter table public.site_flags add constraint site_flags_key_check
  check (key in ('shop_rent', 'investors_link', 'shop', 'agents_credit',
    'weather_widget', 'web_push', 'organizer_analytics', 'participants_list',
    'reply_templates', 'review_diff',
    'battle', 'xp_claims', 'league_discounts',
    'battle_nav'));
insert into public.site_flags (key, is_on, audience) values ('battle_nav', false, 'off')
on conflict (key) do nothing;

-- ====================================================================
-- Таблицы
-- ====================================================================

-- Места областей идущего сезона после последнего изменения очков: с ними
-- сравнивается новый расчёт, чтобы увидеть обгон.
create table public.battle_region_places (
  season_id uuid not null references public.battle_seasons (id) on delete cascade,
  battle_region text not null references public.battle_regions (code) on update cascade,
  place integer not null check (place >= 1),
  points integer not null check (points >= 0),
  primary key (season_id, battle_region)
);

-- Обгон: область battle_region обошла passed_region и встала на place.
create table public.battle_overtakes (
  id bigserial primary key,
  season_id uuid not null references public.battle_seasons (id) on delete cascade,
  battle_region text not null references public.battle_regions (code) on update cascade,
  passed_region text not null references public.battle_regions (code) on update cascade,
  place integer not null check (place >= 1),
  created_at timestamptz not null default now(),
  check (battle_region <> passed_region)
);
create index battle_overtakes_season_idx on public.battle_overtakes (season_id, id desc);

-- Права (docs/dual-mode.md): всё закрыто, читает и пишет только база.
revoke all on public.battle_region_places, public.battle_overtakes from anon, authenticated;
revoke all on sequence public.battle_overtakes_id_seq from anon, authenticated;
alter table public.battle_region_places enable row level security;
alter table public.battle_overtakes enable row level security;

-- Последние строки очков сезона — для ленты.
create index battle_point_rows_feed_idx on public.battle_point_rows (season_id, ledger_id desc);

-- ====================================================================
-- Обгоны: триггер на очки сезона
-- ====================================================================

-- После каждого изменения очков идущего сезона места областей считаются
-- заново (_battle_region_scores) и сравниваются с запомненными. Область A
-- обогнала B, если была ниже, стала выше и у обеих есть очки: подъём над
-- областью без очков — не событие. Сезон, который ещё не начался, закончился
-- или закрыт, не отслеживается: отмены в окне пересчёта обгонов не пишут.
create or replace function public._battle_track_places()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _season uuid := case when tg_op = 'DELETE' then old.season_id else new.season_id end;
begin
  if not exists (select 1 from public.battle_seasons s
                 where s.id = _season and s.closed_at is null and s.starts_at <= now() and now() < s.ends_at) then
    return null;
  end if;
  -- Два начисления сразу считают места по очереди.
  perform pg_advisory_xact_lock(hashtext('battle_places'), hashtext(_season::text));

  if exists (select 1 from public.battle_region_places p where p.season_id = _season) then
    insert into public.battle_overtakes (season_id, battle_region, passed_region, place)
    select _season, a.code, b.code, a.place
    from public._battle_region_scores(_season) a
    join public.battle_region_places pa on pa.season_id = _season and pa.battle_region = a.code
    join public._battle_region_scores(_season) b on b.code <> a.code
    join public.battle_region_places pb on pb.season_id = _season and pb.battle_region = b.code
    where pa.place > pb.place and a.place < b.place and a.points > 0 and b.points > 0
    order by a.place, b.place;
  end if;

  insert into public.battle_region_places (season_id, battle_region, place, points)
  select _season, x.code, x.place, x.points from public._battle_region_scores(_season) x
  on conflict (season_id, battle_region) do update set place = excluded.place, points = excluded.points;
  return null;
end
$$;

create trigger battle_season_points_track_places
  after update of points on public.battle_season_points
  for each row when (old.points is distinct from new.points)
  execute function public._battle_track_places();
-- Удаление аккаунта уносит его очки — места тоже могут измениться.
create trigger battle_season_points_track_places_delete
  after delete on public.battle_season_points
  for each row when (old.points > 0)
  execute function public._battle_track_places();

-- Сезон, который уже идёт: запомнить места, чтобы первый же обгон был виден.
insert into public.battle_region_places (season_id, battle_region, place, points)
select s.id, x.code, x.place, x.points
from public.battle_seasons s, lateral public._battle_region_scores(s.id) x
where s.closed_at is null and s.starts_at <= now() and now() < s.ends_at
on conflict do nothing;

-- ====================================================================
-- Лента для сайта
-- ====================================================================

-- Идущий сезон: сколько человек в батле, области в порядке мест (те же числа,
-- что у get_battle), последние события (до 12), последние обгоны (до 5) и
-- области, где за 24 часа набирали очки. Сезона нет — открытый пустой ответ.
-- Флаг выключен — {"open": false}. Ни одного id человека в ответе.
create or replace function public.get_battle_feed()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _viewer uuid := auth.uid();
  _s public.battle_seasons%rowtype;
  _events jsonb := '[]'::jsonb;
  _overtakes jsonb := '[]'::jsonb;
  _hot jsonb := '[]'::jsonb;
  _regions jsonb;
begin
  if not public._battle_open() then
    return jsonb_build_object('open', false);
  end if;
  if _viewer is not null and not public.is_active_user(_viewer) then
    _viewer := null;
  end if;
  select * into _s from public.battle_seasons s where s.id = public._battle_season_at(now());

  select jsonb_agg(jsonb_build_object('code', x.code, 'points', x.points, 'place', x.place,
      'participants', x.participants) order by x.place)
  into _regions
  from public._battle_region_scores(_s.id) x;

  if _s.id is not null then
    -- События. Люди — как в «Лучших» области у get_battle: нынешние участники
    -- без закрытого доступа (_battle_people), первые 50 своей области, видимые
    -- в рейтинге и зрителю. Строки одного момента (два бонуса за выход на
    -- батл) — одно событие. Отменённые строки и снятия — не события.
    with people as (
      select * from public._battle_people(_s.id)
    ), ranked as (
      select pe.user_id, pe.battle_region, pe.show_in_ranking, pe.show_city, pe.city,
        row_number() over (partition by pe.battle_region order by sp.points desc, sp.updated_at, sp.user_id) as place
      from people pe
      join public.battle_season_points sp on sp.season_id = _s.id and sp.user_id = pe.user_id
        and sp.battle_region = pe.battle_region
      where sp.points > 0
    ), last_rows as (
      select r.ledger_id, r.user_id, r.battle_region, r.amount, l.created_at
      from public.battle_point_rows r
      join public.xp_ledger l on l.id = r.ledger_id
      where r.season_id = _s.id and r.amount > 0 and l.reverses_id is null and l.reversed_by is null
      order by r.ledger_id desc
      limit 300
    ), grouped as (
      select lr.user_id, lr.battle_region, lr.created_at, sum(lr.amount)::integer as points,
        min(lr.ledger_id) as first_id
      from last_rows lr
      group by lr.user_id, lr.battle_region, lr.created_at
    ), shown as (
      select g.first_id, g.created_at, g.points, g.battle_region, pr.username,
        coalesce(t.league_code, 'bronze') as league,
        case when k.show_city then k.city end as city
      from grouped g
      join ranked k on k.user_id = g.user_id and k.battle_region = g.battle_region
      join public.profiles pr on pr.id = g.user_id
      left join public.traveller_xp t on t.user_id = g.user_id
      where k.place <= 50 and k.show_in_ranking
        and nullif(btrim(pr.username), '') is not null
        and coalesce(public.can_see(_viewer, g.user_id, 'everyone'), false)
      order by g.created_at desc, g.first_id desc
      limit 12
    )
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', substr(md5(_s.id::text || ':' || sh.first_id::text), 1, 16),
        'nick', sh.username,
        'league', sh.league,
        'city', sh.city,
        'region', sh.battle_region,
        'points', sh.points,
        'at', sh.created_at) order by sh.created_at desc, sh.first_id desc), '[]'::jsonb)
    into _events
    from shown sh;

    select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'region', o.battle_region,
        'passed', o.passed_region, 'place', o.place, 'at', o.created_at) order by o.id desc), '[]'::jsonb)
    into _overtakes
    from (select * from public.battle_overtakes o where o.season_id = _s.id order by o.id desc limit 5) o;

    select coalesce(jsonb_agg(jsonb_build_object('region', h.battle_region, 'points', h.points, 'at', h.at)
        order by h.at desc, h.battle_region), '[]'::jsonb)
    into _hot
    from (
      select r.battle_region, sum(r.amount)::integer as points, max(l.created_at) as at
      from public.battle_point_rows r
      join public.xp_ledger l on l.id = r.ledger_id
      where r.season_id = _s.id and r.amount > 0 and l.reverses_id is null and l.reversed_by is null
        and l.created_at > now() - interval '24 hours'
      group by r.battle_region) h;
  end if;

  return jsonb_build_object(
    'open', true,
    'season', case when _s.id is null then null else jsonb_build_object('id', _s.id, 'names', _s.names,
      'starts_at', _s.starts_at, 'ends_at', _s.ends_at, 'status', 'active') end,
    'participants', (select count(*)::integer from public.battle_participants p where p.left_at is null),
    'regions', _regions,
    'events', _events,
    'overtakes', _overtakes,
    'hot', _hot);
end
$$;

-- ====================================================================
-- Права на функции
-- ====================================================================
revoke all on function public._battle_track_places() from public, anon, authenticated;
revoke all on function public.get_battle_feed() from public;
grant execute on function public.get_battle_feed() to anon, authenticated;

insert into public.cc_migration_marks(name) values ('20261207200000_cc_battle_feed') on conflict do nothing;
