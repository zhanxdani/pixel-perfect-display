-- Награды лиг (docs/xp.md, «Награды»; ТЗ опыта, разделы 6, 10.1, 10.2):
-- скидка лиги на eSIM и скидки организаторов со снимком в заявке.
--
-- 1) eSIM. Скидка лиги (xp_leagues.perks.esim_percent) применяется при
--    создании заказа сама — триггером before insert на esim_orders, потому
--    что esim_create_order защищена. Цена со скидкой, лига и процент
--    фиксируются в заказе (league_code, league_percent, price_list_usd —
--    цена без скидки). С другими акциями не суммируется: если цена заказа уже
--    ниже, чем дала бы лига, она остаётся. Ниже нашей цены у TransitPay
--    (cost_usd, до цента вверх) скидка не опускает: иначе фоновая функция
--    поставила бы заказ на «Пакет подорожал» (price_up). Переключатель —
--    esim_settings.league_discount_enabled (сначала включён),
--    admin_esim_set_league_discount; в журнале админки — esim.league_discount.
--    Оформление — my_esim_league_discount(), админка —
--    admin_esim_league_discount(), admin_esim_order_discounts(ids).
-- 2) organizer_league_discounts — скидки организатора: для всех его туров
--    (tour_id пуст) или для одного тура; минимальная лига — из тех, что
--    открывают скидки организаторов (perks.organizer_discounts: Золото и
--    выше); процент 1–30. По одной на тур и одна «для всех туров». Скидка тура
--    важнее скидки «для всех туров» целиком. Таблица закрыта: функции
--    organizer_save_league_discount, organizer_delete_league_discount,
--    organizer_my_league_discounts; страница тура — get_tour_league_discount
--    (и гостю); «Мои награды» — my_league_rewards; снимки заявок для
--    персонала — staff_booking_league_discounts.
-- 3) bookings.league_discount — снимок при создании заявки (триггер before
--    insert на bookings: функции заявок защищены). Цена — tours.price_kgs за
--    человека. Строка — на каждого участника с аккаунтом по его лиге: в
--    обычной заявке это сам турист, в поездке вместе — участники «в деле»,
--    которых везёт эта заявка; люди без аккаунта платят полную цену.
--    {discount_id, scope, min_league, percent, price_kgs, participants,
--     lines:[{user_id, league, percent, price_kgs, discounted_kgs}],
--     total_kgs, total_discounted_kgs}. Скидки нет ни у кого — снимок пуст.
--    Пока заявка новая и в ней меняются люди (поездка вместе, «Обновить
--    заявку»), снимок пересчитывается по своему же правилу: прежние строки
--    остаются, новым людям — по их лиге сейчас; изменение скидки
--    организатором действует только на новые заявки. После ответа
--    организатора снимок не меняется. Записывают его только эти триггеры.
-- 4) Письмо и Telegram организатору (booking_new, booking_reminder) несут
--    снимок в data.league_discount: триггеры before insert на очередях
--    booking_emails и telegram_notifications (функции очередей защищены).
-- 5) Флаг league_discounts (docs/flags.md): база проверяет «включён / нет»;
--    на ступени staff — только для персонала. Выключен — организатор не
--    сохраняет скидки, страница тура их не показывает, новые заявки без
--    снимка. Скидка eSIM от флага не зависит (свой переключатель).
-- Ошибки: league_discounts_off, league_discount_invalid_percent,
--   league_discount_invalid_league, league_discount_not_found, tour_not_found,
--   organizer_required.
--
-- Только добавляет; защищённые функции не меняет.

-- ---------- 1) eSIM ----------
alter table public.esim_settings
  add column if not exists league_discount_enabled boolean not null default true;
alter table public.esim_orders
  add column if not exists league_code text,
  add column if not exists league_percent integer
    constraint esim_orders_league_percent_check check (league_percent between 1 and 100),
  -- The price without the league's discount: «$10.00 → $9.50».
  add column if not exists price_list_usd numeric(12,2);

-- The percent of a person's league on eSIM, when the switch is on; 0 otherwise.
create or replace function public._esim_league_percent(_uid uuid, out league text, out percent integer)
language sql
stable
security definer
set search_path = public
as $$
  select x.league_code,
    case when coalesce((select s.league_discount_enabled from public.esim_settings s where s.id), false)
      then greatest(coalesce((l.perks ->> 'esim_percent')::int, 0), 0) else 0 end
  from public.traveller_xp x
  join public.xp_leagues l on l.code = x.league_code
  where x.user_id = _uid
$$;

-- The price with the league's percent: rounded to a cent, never below our
-- cost at TransitPay (up to a cent).
create or replace function public._esim_league_price(_list numeric, _cost numeric, _percent integer)
returns numeric
language sql
immutable
set search_path = public
as $$
  select greatest(round(_list * (100 - least(greatest(_percent, 0), 100)) / 100, 2),
    (ceil(_cost * 100) / 100)::numeric(12,2), 0.01)::numeric(12,2)
$$;

create or replace function public.esim_orders_league_discount()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _lg record;
  _list numeric(12,2);
  _price numeric(12,2);
begin
  new.league_code := null;
  new.league_percent := null;
  new.price_list_usd := null;
  if new.user_id is null then
    return new;
  end if;
  select * into _lg from public._esim_league_percent(new.user_id);
  if coalesce(_lg.percent, 0) <= 0 then
    return new;
  end if;
  -- The price of the shop without any promotion.
  _list := coalesce(public.esim_customer_price(new.cost_usd), new.price_usd);
  _price := public._esim_league_price(_list, new.cost_usd, _lg.percent);
  -- Another promotion already gave more: they do not add up.
  if _price < new.price_usd then
    new.price_list_usd := greatest(_list, new.price_usd);
    new.price_usd := _price;
    new.league_code := _lg.league;
    new.league_percent := _lg.percent;
  end if;
  return new;
end
$$;
drop trigger if exists esim_orders_league_discount on public.esim_orders;
create trigger esim_orders_league_discount before insert on public.esim_orders
  for each row execute function public.esim_orders_league_discount();

-- The checkout: «−5% · Gold» before the order; null — no discount. With a
-- package: its price as the order will have it ({price_usd, price_list_usd};
-- null — the discount would not lower it).
create or replace function public.my_esim_league_discount(p_package_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _lg record;
  _p public.esim_packages;
  _list numeric(12,2);
  _price numeric(12,2);
begin
  if _uid is null then
    return null;
  end if;
  select * into _lg from public._esim_league_percent(_uid);
  if coalesce(_lg.percent, 0) <= 0 then
    return null;
  end if;
  if p_package_id is not null then
    select * into _p from public.esim_packages p where p.id = p_package_id;
    if found then
      _list := public.esim_customer_price(_p.cost_usd);
      _price := public._esim_league_price(_list, _p.cost_usd, _lg.percent);
      if _price >= _list then
        return null;
      end if;
    end if;
  end if;
  return jsonb_build_object('league', _lg.league, 'percent', _lg.percent,
    'price_usd', _price, 'price_list_usd', _list);
end
$$;

create or replace function public.admin_esim_league_discount()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
begin
  return (select jsonb_build_object('enabled', s.league_discount_enabled,
      'leagues', coalesce((select jsonb_agg(jsonb_build_object('code', l.code, 'names', l.names,
          'percent', coalesce((l.perks ->> 'esim_percent')::int, 0)) order by l.sort) from public.xp_leagues l), '[]'::jsonb))
    from public.esim_settings s where s.id);
end
$$;

create or replace function public.admin_esim_set_league_discount(p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old boolean;
begin
  if p_enabled is null then
    raise exception 'invalid_data: Нужно включить или выключить' using errcode = '22023', hint = 'invalid_data';
  end if;
  select s.league_discount_enabled into _old from public.esim_settings s where s.id for update;
  update public.esim_settings set league_discount_enabled = p_enabled, updated_at = now() where id;
  if _old is distinct from p_enabled then
    perform public.log_admin_action('esim.league_discount', 'esim_settings', null,
      jsonb_build_object('enabled', _old), jsonb_build_object('enabled', p_enabled));
  end if;
  return p_enabled;
end
$$;

-- The orders' discounts for the admin panel: {order id: {league, percent,
-- price_list_usd}}, only the orders that have one (admin_esim_orders is
-- protected and keeps its fields).
create or replace function public.admin_esim_order_discounts(p_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
begin
  return coalesce((select jsonb_object_agg(o.id::text, jsonb_build_object('league', o.league_code,
        'percent', o.league_percent, 'price_list_usd', o.price_list_usd))
    from public.esim_orders o
    where o.id = any (coalesce(p_ids, '{}')) and o.league_code is not null), '{}'::jsonb);
end
$$;

-- ---------- 2) скидки организаторов ----------
create table if not exists public.organizer_league_discounts (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.organizer_profiles (id) on delete cascade,
  -- Null — every tour of the organizer.
  tour_id uuid references public.tours (id) on delete cascade,
  min_league text not null references public.xp_leagues (code) on update cascade,
  percent integer not null constraint organizer_league_discounts_percent_check check (percent between 1 and 30),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists organizer_league_discounts_all_idx
  on public.organizer_league_discounts (organizer_id) where tour_id is null;
create unique index if not exists organizer_league_discounts_tour_idx
  on public.organizer_league_discounts (tour_id) where tour_id is not null;
alter table public.organizer_league_discounts enable row level security;
revoke all on public.organizer_league_discounts from public, anon, authenticated;

-- The flag league_discounts for a person: on — percent and all; staff — the staff only.
create or replace function public._league_discounts_on(_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case coalesce((select f.audience from public.site_flags f where f.key = 'league_discounts'), 'off')
    when 'all' then true
    when 'percent' then true
    when 'staff' then _uid is not null
      and exists (select 1 from public.profiles p where p.id = _uid and (p.is_admin or p.is_moderator))
    else false end
$$;

-- The discount that works for a tour: the tour's own, else the organizer's
-- «for every tour». {discount_id, scope, min_league, percent}; null — none.
create or replace function public._league_discount_rule(_tour uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('discount_id', d.id, 'scope', case when d.tour_id is null then 'all' else 'tour' end,
      'min_league', d.min_league, 'percent', d.percent)
  from public.tours t
  join public.organizer_league_discounts d on d.organizer_id = t.organizer_id and (d.tour_id = t.id or d.tour_id is null)
  where t.id = _tour
  order by d.tour_id is null
  limit 1
$$;

-- A person's league now (bronze without experience).
create or replace function public._league_of(_uid uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select x.league_code from public.traveller_xp x where x.user_id = _uid),
    (select l.code from public.xp_leagues l order by l.threshold limit 1))
$$;

-- Whether a league reaches the rule's minimum.
create or replace function public._league_reaches(_league text, _min text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select a.sort >= b.sort from public.xp_leagues a, public.xp_leagues b
    where a.code = _league and b.code = _min), false)
$$;

-- The price with a percent, in whole som (rounded half up).
create or replace function public._league_price(_price integer, _percent integer)
returns integer
language sql
immutable
set search_path = public
as $$
  select round(_price::numeric * (100 - _percent) / 100)::int
$$;

-- The snapshot: the rule, the price for one person, the people with an
-- account in the booking. Lines already in _old (the same person) are kept as
-- they are. Null when nobody has a discount, unless it recounts a snapshot
-- (_old): then the rule stays, for people who come later.
create or replace function public._league_discount_build(
  _rule jsonb, _price integer, _participants integer, _users uuid[], _old jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _lines jsonb := '[]'::jsonb;
  _u uuid;
  _line jsonb;
  _league text;
  _pct integer;
  _discount integer := 0;
  _n integer := 0;
begin
  if _rule is null or coalesce(_price, 0) <= 0 then
    return null;
  end if;
  foreach _u in array coalesce(_users, '{}') loop
    continue when _u is null or _n >= greatest(coalesce(_participants, 1), 1);
    select l.value into _line from jsonb_array_elements(coalesce(_old -> 'lines', '[]'::jsonb)) l
    where l.value ->> 'user_id' = _u::text limit 1;
    if _line is null then
      _league := public._league_of(_u);
      _pct := case when public._league_reaches(_league, _rule ->> 'min_league') then (_rule ->> 'percent')::int else 0 end;
      _line := jsonb_build_object('user_id', _u, 'league', _league, 'percent', _pct,
        'price_kgs', _price, 'discounted_kgs', public._league_price(_price, _pct));
    end if;
    _lines := _lines || jsonb_build_array(_line);
    _discount := _discount + ((_line ->> 'price_kgs')::int - (_line ->> 'discounted_kgs')::int);
    _n := _n + 1;
  end loop;
  if _discount <= 0 and _old is null then
    return null;
  end if;
  return _rule || jsonb_build_object('price_kgs', _price, 'participants', greatest(coalesce(_participants, 1), 1),
    'lines', _lines, 'total_kgs', _price * greatest(coalesce(_participants, 1), 1),
    'total_discounted_kgs', _price * greatest(coalesce(_participants, 1), 1) - _discount);
end
$$;

-- The people with an account a booking carries: the tourist, or in a group
-- trip the members «in» whom this booking carries (_new: not yet in any live
-- booking — the booking being created).
create or replace function public._league_discount_people(_b public.bookings, _new boolean)
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select case when _b.group_trip_id is null then array[_b.tourist_id]
    else array(
      select m.user_id
      from public.group_trip_members m
      join public.profiles p on p.id = m.user_id and p.status = 'active'
      where m.trip_id = _b.group_trip_id and m.status = 'joined'
        and case when _new then not public._member_covered(m.trip_id, m.user_id) else m.covered_by = _b.id end
      order by m.user_id = _b.tourist_id desc, m.created_at, m.user_id)
    end
$$;

-- ---------- 3) снимок в заявке ----------
alter table public.bookings add column if not exists league_discount jsonb;

-- A new booking: the snapshot by the rule of the tour now.
create or replace function public.bookings_league_discount_snapshot()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _rule jsonb;
  _price integer;
begin
  new.league_discount := null;
  if not public._league_discounts_on(new.tourist_id) then
    return new;
  end if;
  _rule := public._league_discount_rule(new.tour_id);
  if _rule is null then
    return new;
  end if;
  select t.price_kgs into _price from public.tours t where t.id = new.tour_id;
  new.league_discount := public._league_discount_build(_rule, _price, new.participants_count,
    public._league_discount_people(new, true), null);
  return new;
end
$$;
drop trigger if exists bookings_league_discount_snapshot on public.bookings;
create trigger bookings_league_discount_snapshot before insert on public.bookings
  for each row execute function public.bookings_league_discount_snapshot();

-- Only these triggers write the snapshot; while the booking is new, a change
-- of its people or places recounts it by its own rule.
create or replace function public.bookings_league_discount_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('cc.league_discount_refresh', true), '') <> 'on' then
    new.league_discount := old.league_discount;
  end if;
  if old.status = 'new' and new.status = 'new' and old.league_discount is not null
    and new.participants_count is distinct from old.participants_count then
    new.league_discount := public._league_discount_build(old.league_discount - 'lines' - 'price_kgs'
        - 'participants' - 'total_kgs' - 'total_discounted_kgs',
      (old.league_discount ->> 'price_kgs')::int, new.participants_count,
      public._league_discount_people(new, false), old.league_discount);
  end if;
  return new;
end
$$;
drop trigger if exists bookings_league_discount_guard on public.bookings;
create trigger bookings_league_discount_guard before update on public.bookings
  for each row execute function public.bookings_league_discount_guard();

create or replace function public._league_discount_refresh(_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _b public.bookings;
  _snap jsonb;
begin
  select * into _b from public.bookings where id = _id;
  if not found or _b.status <> 'new' or _b.league_discount is null then
    return;
  end if;
  _snap := public._league_discount_build(_b.league_discount - 'lines' - 'price_kgs' - 'participants'
      - 'total_kgs' - 'total_discounted_kgs',
    (_b.league_discount ->> 'price_kgs')::int, _b.participants_count,
    public._league_discount_people(_b, false), _b.league_discount);
  if _snap is distinct from _b.league_discount then
    perform set_config('cc.league_discount_refresh', 'on', true);
    update public.bookings set league_discount = _snap where id = _id;
    perform set_config('cc.league_discount_refresh', 'off', true);
  end if;
end
$$;

-- A group trip: who a booking carries changes (group_trip_members.covered_by).
create or replace function public.group_trip_members_league_discount()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.covered_by is not null then
    perform public._league_discount_refresh(old.covered_by);
  end if;
  if new.covered_by is not null and new.covered_by is distinct from old.covered_by then
    perform public._league_discount_refresh(new.covered_by);
  end if;
  return null;
end
$$;
drop trigger if exists group_trip_members_league_discount on public.group_trip_members;
create trigger group_trip_members_league_discount after update of covered_by, status on public.group_trip_members
  for each row when (old.covered_by is distinct from new.covered_by or old.status is distinct from new.status)
  execute function public.group_trip_members_league_discount();

-- ---------- 4) письмо и Telegram организатору ----------
create or replace function public.booking_queue_league_discount()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _snap jsonb;
begin
  if new.booking_id is not null and new.kind in ('booking_new', 'booking_reminder') then
    select b.league_discount into _snap from public.bookings b where b.id = new.booking_id;
    if _snap is not null and (_snap ->> 'total_discounted_kgs')::int < (_snap ->> 'total_kgs')::int then
      new.data := coalesce(new.data, '{}'::jsonb) || jsonb_build_object('league_discount', _snap
        || jsonb_build_object('league_names', (select jsonb_object_agg(l.code, l.names) from public.xp_leagues l)));
    end if;
  end if;
  return new;
end
$$;
drop trigger if exists booking_emails_league_discount on public.booking_emails;
create trigger booking_emails_league_discount before insert on public.booking_emails
  for each row execute function public.booking_queue_league_discount();
drop trigger if exists telegram_notifications_league_discount on public.telegram_notifications;
create trigger telegram_notifications_league_discount before insert on public.telegram_notifications
  for each row execute function public.booking_queue_league_discount();

-- ---------- 5) функции для сайта ----------
create or replace function public._league_discount_org()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _org uuid := public.my_organizer_id();
begin
  if _org is null then
    raise exception 'organizer_required: Нужен профиль организатора' using errcode = '42501', hint = 'organizer_required';
  end if;
  if not public._league_discounts_on(_uid) then
    raise exception 'league_discounts_off: Скидки по лигам пока не включены' using errcode = '42501', hint = 'league_discounts_off';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('league-discounts:' || _org, 0));
  return _org;
end
$$;

-- Saves the discount for every tour (p_tour null) or for one tour of the
-- organizer; saving again for the same tour changes it. Returns its id.
create or replace function public.organizer_save_league_discount(p_tour uuid, p_min_league text, p_percent integer)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _org uuid := public._league_discount_org();
  _id uuid;
begin
  if p_percent is null or p_percent not between 1 and 30 then
    raise exception 'league_discount_invalid_percent: Скидка — от 1 до 30%%' using errcode = '22023', hint = 'league_discount_invalid_percent';
  end if;
  if not exists (select 1 from public.xp_leagues l
      where l.code = p_min_league and coalesce((l.perks ->> 'organizer_discounts')::boolean, false)) then
    raise exception 'league_discount_invalid_league: Скидку можно дать лиге, которая открывает скидки организаторов'
      using errcode = '22023', hint = 'league_discount_invalid_league';
  end if;
  if p_tour is not null and not exists (select 1 from public.tours t
      where t.id = p_tour and t.organizer_id = _org and t.deleted_at is null) then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002', hint = 'tour_not_found';
  end if;
  select d.id into _id from public.organizer_league_discounts d
  where d.organizer_id = _org and d.tour_id is not distinct from p_tour;
  if _id is null then
    insert into public.organizer_league_discounts (organizer_id, tour_id, min_league, percent)
    values (_org, p_tour, p_min_league, p_percent)
    returning id into _id;
  else
    update public.organizer_league_discounts
    set min_league = p_min_league, percent = p_percent, updated_at = now()
    where id = _id;
  end if;
  return _id;
end
$$;

create or replace function public.organizer_delete_league_discount(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _org uuid := public._league_discount_org();
begin
  delete from public.organizer_league_discounts d where d.id = p_id and d.organizer_id = _org;
  if not found then
    raise exception 'league_discount_not_found: Скидка не найдена' using errcode = 'P0002', hint = 'league_discount_not_found';
  end if;
end
$$;

-- The organizer's discounts, «for every tour» first; and the leagues to choose from.
create or replace function public.organizer_my_league_discounts()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _org uuid := public.my_organizer_id();
begin
  if _org is null then
    raise exception 'organizer_required: Нужен профиль организатора' using errcode = '42501', hint = 'organizer_required';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'tour_id', d.tour_id,
        'tour_title', t.title, 'tour_slug', t.slug, 'price_kgs', t.price_kgs,
        'min_league', d.min_league, 'percent', d.percent, 'updated_at', d.updated_at)
      order by d.tour_id is not null, t.title, d.created_at)
    from public.organizer_league_discounts d
    left join public.tours t on t.id = d.tour_id
    where d.organizer_id = _org), '[]'::jsonb);
end
$$;

-- The tour page: «−7% for Gold and above». {discount_id, scope, min_league,
-- percent, price_kgs, discounted_kgs, my}; my — for a signed-in person:
-- {league, eligible, price_kgs}. Null: no discount, the flag off, the tour
-- not on the site.
create or replace function public.get_tour_league_discount(p_tour uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _rule jsonb;
  _price integer;
  _league text;
  _ok boolean;
begin
  if not public._league_discounts_on(_uid) or not public.tour_is_visible(p_tour) then
    return null;
  end if;
  _rule := public._league_discount_rule(p_tour);
  select t.price_kgs into _price from public.tours t where t.id = p_tour;
  if _rule is null or coalesce(_price, 0) <= 0 then
    return null;
  end if;
  if _uid is not null then
    _league := public._league_of(_uid);
    _ok := public._league_reaches(_league, _rule ->> 'min_league');
  end if;
  return _rule || jsonb_build_object('price_kgs', _price,
    'discounted_kgs', public._league_price(_price, (_rule ->> 'percent')::int),
    'my', case when _uid is null then null else jsonb_build_object('league', _league, 'eligible', _ok,
      'price_kgs', case when _ok then public._league_price(_price, (_rule ->> 'percent')::int) else _price end) end);
end
$$;

-- «My rewards» (/account/xp): the eSIM discount now and the tours with a
-- discount for my league (with the flag on), the biggest first, up to 50.
create or replace function public.my_league_rewards()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _league text := public._league_of(_uid);
  _esim record;
begin
  select * into _esim from public._esim_league_percent(_uid);
  return jsonb_build_object(
    'league', _league,
    'esim_percent', coalesce(_esim.percent, 0),
    'esim_enabled', coalesce((select s.league_discount_enabled from public.esim_settings s where s.id), false),
    'tours', case when public._league_discounts_on(_uid) then coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'slug', x.slug, 'title', x.title,
          'percent', x.percent, 'min_league', x.min_league, 'price_kgs', x.price_kgs,
          'discounted_kgs', public._league_price(x.price_kgs, x.percent))
        order by x.percent desc, x.title)
      from (
        select t.id, t.slug, t.title, t.price_kgs, (r.rule ->> 'percent')::int as percent, r.rule ->> 'min_league' as min_league
        from public.tours t
        cross join lateral (select public._league_discount_rule(t.id) as rule) r
        where t.organizer_id in (select d.organizer_id from public.organizer_league_discounts d)
          and r.rule is not null and t.price_kgs > 0
          and public._league_reaches(_league, r.rule ->> 'min_league')
          and public.tour_is_visible(t.id)
        order by (r.rule ->> 'percent')::int desc, t.title
        limit 50) x), '[]'::jsonb) else '[]'::jsonb end);
end
$$;

-- The snapshots of bookings for the staff (/admin/bookings): complaints about
-- a discount refused after the confirmation are judged by it (spec 10.2).
-- {booking id: snapshot}, only the bookings that have one.
create or replace function public.staff_booking_league_discounts(p_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.xp_is_staff() then
    raise exception 'moderator_only: Только для модераторов' using errcode = '42501', hint = 'moderator_only';
  end if;
  return coalesce((select jsonb_object_agg(b.id::text, b.league_discount)
    from public.bookings b
    where b.id = any (coalesce(p_ids, '{}')) and b.league_discount is not null), '{}'::jsonb);
end
$$;

-- ---------- права ----------
do $$
declare
  _f text;
begin
  -- Внутренние.
  foreach _f in array array[
    'public._esim_league_percent(uuid)',
    'public._esim_league_price(numeric, numeric, integer)',
    'public.esim_orders_league_discount()',
    'public._league_discounts_on(uuid)',
    'public._league_discount_rule(uuid)',
    'public._league_of(uuid)',
    'public._league_reaches(text, text)',
    'public._league_price(integer, integer)',
    'public._league_discount_build(jsonb, integer, integer, uuid[], jsonb)',
    'public._league_discount_people(public.bookings, boolean)',
    'public.bookings_league_discount_snapshot()',
    'public.bookings_league_discount_guard()',
    'public._league_discount_refresh(uuid)',
    'public.group_trip_members_league_discount()',
    'public.booking_queue_league_discount()',
    'public._league_discount_org()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', _f);
  end loop;

  -- Сайт, только вошедший.
  foreach _f in array array[
    'public.my_esim_league_discount(uuid)',
    'public.admin_esim_league_discount()',
    'public.admin_esim_set_league_discount(boolean)',
    'public.admin_esim_order_discounts(uuid[])',
    'public.organizer_save_league_discount(uuid, text, integer)',
    'public.organizer_delete_league_discount(uuid)',
    'public.organizer_my_league_discounts()',
    'public.my_league_rewards()',
    'public.staff_booking_league_discounts(uuid[])'
  ] loop
    execute format('revoke all on function %s from public, anon', _f);
    execute format('grant execute on function %s to authenticated', _f);
  end loop;

  -- И гостю.
  execute 'revoke all on function public.get_tour_league_discount(uuid) from public';
  execute 'grant execute on function public.get_tour_league_discount(uuid) to anon, authenticated';
end $$;

insert into public.cc_migration_marks(name) values ('20261207150000_cc_xp_rewards') on conflict do nothing;
