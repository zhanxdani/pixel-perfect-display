-- Даты выездов и свободные места (docs/departures.md).
--
-- У группового тура организатор заводит выезды: дата и число мест. Турист
-- записывается на выезд — место держится, пока заявка новая или
-- подтверждена; отказ и отмена место возвращают. «Другая дата» (желаемая
-- дата, как раньше) остаётся, пока организатор её не выключит. На полный
-- выезд можно встать в лист ожидания: когда место освобождается, приходит
-- уведомление в колокольчик и в Telegram.
--
-- 1) tour_departures, departure_waitlist; bookings.departure_id;
--    tours.allow_custom_date.
-- 2) Занятые места: _departure_taken() — сумма людей в заявках new,
--    accepted, completed.
-- 3) book_departure(): блокирует строку выезда (две записи не займут одно
--    место), затем обычное ядро _create_booking() (все прежние проверки и
--    письма организатору). Выезд попадает в заявку через настройку
--    транзакции tourricon.departure и триггер перед вставкой.
-- 4) Тот же триггер не пускает заявку и поездку с друзьями на свою дату,
--    если организатор выключил «Другую дату».
-- 5) Функции организатора: список, добавить даты (по одной или серией),
--    места и запись, отмена выезда с причиной (заявки отменяются, туристы
--    получают обычные письма и сообщения), «Другая дата».
-- 6) Лист ожидания и seat_free: колокольчик (social_notifications) и
--    Telegram (telegram_notifications; telegram_notifications_claim отдаёт
--    seat_free только с p_seat_free — старая версия telegram-notify его не
--    увидит).
--
-- Таблицы закрыты для клиента: всё — через функции (docs/dual-mode.md).

-- ---------- 1) данные ----------

create table if not exists public.tour_departures (
  id uuid primary key default gen_random_uuid(),
  tour_id uuid not null references public.tours (id) on delete cascade,
  starts_on date not null,
  seats integer not null check (seats between 1 and 500),
  -- open — запись идёт; closed — организатор закрыл запись; cancelled — выезд отменён.
  status text not null default 'open' check (status in ('open', 'closed', 'cancelled')),
  cancel_reason text check (char_length(cancel_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Одна дата — один выезд (отменённый не мешает завести дату заново).
create unique index if not exists tour_departures_tour_date_key
  on public.tour_departures (tour_id, starts_on) where status <> 'cancelled';
create index if not exists tour_departures_tour_idx on public.tour_departures (tour_id, starts_on);
alter table public.tour_departures enable row level security;
revoke all on public.tour_departures from anon, authenticated;
grant all on public.tour_departures to service_role;

drop trigger if exists tour_departures_set_updated_at on public.tour_departures;
create trigger tour_departures_set_updated_at before update on public.tour_departures
  for each row execute function public.set_updated_at();

create table if not exists public.departure_waitlist (
  departure_id uuid not null references public.tour_departures (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- Когда последний раз сообщили «освободилось место» (не чаще раза в 6 часов).
  notified_at timestamptz,
  primary key (departure_id, user_id)
);
create index if not exists departure_waitlist_user_idx on public.departure_waitlist (user_id);
alter table public.departure_waitlist enable row level security;
revoke all on public.departure_waitlist from anon, authenticated;
grant all on public.departure_waitlist to service_role;

alter table public.bookings add column if not exists departure_id uuid
  references public.tour_departures (id) on delete restrict;
create index if not exists bookings_departure_idx on public.bookings (departure_id) where departure_id is not null;

-- «Другая дата»: заявки на желаемую дату у группового тура с выездами.
alter table public.tours add column if not exists allow_custom_date boolean not null default true;

-- Колокольчик: «Освободилось место».
alter table public.social_notifications drop constraint if exists social_notifications_kind_check;
alter table public.social_notifications add constraint social_notifications_kind_check
  check (kind in ('friend_request', 'friend_accepted', 'go_with_you', 'wish_match',
    'trip_invite', 'trip_join_request', 'trip_member_joined', 'trip_member_left', 'trip_booking_sent',
    'trip_status', 'seat_free'));

-- Telegram: «Освободилось место».
alter table public.telegram_notifications drop constraint if exists telegram_notifications_kind_check;
alter table public.telegram_notifications add constraint telegram_notifications_kind_check
  check (kind = any (array['booking_new', 'booking_accepted', 'booking_rejected',
    'booking_cancelled_by_tourist', 'booking_cancelled_by_organizer', 'booking_completed',
    'test', 'tour_edited', 'whatsapp_login', 'trip_reminder', 'seat_free']));

-- ---------- 2) места ----------

-- Сколько людей уже записано: новые, подтверждённые и состоявшиеся заявки.
create or replace function public._departure_taken(_departure_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $function$
  select coalesce(sum(b.participants_count), 0)::int
  from public.bookings b
  where b.departure_id = _departure_id and b.status in ('new', 'accepted', 'completed')
$function$;

-- Выезд можно показать туристу и записаться: тур опубликован и групповой,
-- организатор активен, выезд не отменён и не раньше завтрашнего дня.
create or replace function public._departure_visible(_d public.tour_departures)
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select _d.status <> 'cancelled'
    and _d.starts_on >= (now() at time zone 'Asia/Bishkek')::date + 1
    and exists (
      select 1 from public.tours t
      where t.id = _d.tour_id and t.status = 'published' and t.deleted_at is null
        and t.format = 'group' and public.is_active_organizer(t.organizer_id))
$function$;

-- ---------- 3) заявка на выезд ----------

-- Перед вставкой заявки: выезд из настройки транзакции (book_departure) и
-- правило «Другой даты».
create or replace function public._bookings_departure()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  _setting text := nullif(current_setting('tourricon.departure', true), '');
begin
  if new.departure_id is null and _setting is not null then
    new.departure_id := _setting::uuid;
  end if;
  if new.departure_id is null and new.group_trip_id is null and exists (
    select 1 from public.tours t
    where t.id = new.tour_id and t.format = 'group' and not t.allow_custom_date
  ) then
    raise exception 'custom_date_off: Организатор принимает заявки только на даты выездов'
      using errcode = '22023', hint = 'custom_date_off';
  end if;
  return new;
end
$function$;

drop trigger if exists bookings_departure on public.bookings;
create trigger bookings_departure before insert on public.bookings
  for each row execute function public._bookings_departure();

-- Поездка с друзьями — на свою дату: тоже только при «Другой дате».
create or replace function public._group_trips_custom_date()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if exists (
    select 1 from public.tours t
    where t.id = new.tour_id and t.format = 'group' and not t.allow_custom_date
  ) then
    raise exception 'custom_date_off: Организатор принимает заявки только на даты выездов'
      using errcode = '22023', hint = 'custom_date_off';
  end if;
  return new;
end
$function$;

drop trigger if exists group_trips_custom_date on public.group_trips;
create trigger group_trips_custom_date before insert on public.group_trips
  for each row execute function public._group_trips_custom_date();

create or replace function public.book_departure(
  p_departure_id uuid,
  contact_name text,
  contact_phone text,
  contact_email text,
  participants_count integer,
  comment text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _d public.tour_departures%rowtype;
  _left integer;
  _id uuid;
begin
  -- Строка выезда заблокирована до конца транзакции: вторая запись ждёт и
  -- считает места уже с первой.
  select * into _d from public.tour_departures d where d.id = p_departure_id for update;
  if not found or not public._departure_visible(_d) then
    raise exception 'departure_unavailable: Этот выезд недоступен для записи'
      using errcode = 'P0002', hint = 'departure_unavailable';
  end if;
  if _d.status <> 'open' then
    raise exception 'departure_closed: Организатор закрыл запись на этот выезд'
      using errcode = '22023', hint = 'departure_closed';
  end if;
  _left := _d.seats - public._departure_taken(_d.id);
  if book_departure.participants_count is not null and book_departure.participants_count > _left then
    if _left <= 0 then
      raise exception 'departure_full: На этот выезд мест нет'
        using errcode = '22023', hint = 'departure_full';
    end if;
    raise exception 'departure_not_enough_seats: Осталось мест: %', _left
      using errcode = '22023', hint = 'departure_not_enough_seats';
  end if;

  perform set_config('tourricon.departure', _d.id::text, true);
  _id := public._create_booking(_uid, _d.tour_id, book_departure.contact_name, book_departure.contact_phone,
    book_departure.contact_email, _d.starts_on, book_departure.participants_count, book_departure.comment, null);
  perform set_config('tourricon.departure', '', true);

  delete from public.departure_waitlist w where w.departure_id = _d.id and w.user_id = _uid;
  return _id;
end
$function$;

-- ---------- выезды на странице тура ----------

-- Ближайшие выезды тура: дата, сколько осталось мест, идёт ли запись и стоит
-- ли спрашивающий в листе ожидания. Плюс «Другая дата». Для всех, гостям тоже.
create or replace function public.get_tour_departures(p_tour_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _uid uuid := auth.uid();
  _t public.tours%rowtype;
begin
  select * into _t from public.tours t where t.id = p_tour_id;
  if not found or _t.deleted_at is not null or _t.status <> 'published'
    or not public.is_active_organizer(_t.organizer_id) then
    return jsonb_build_object('allow_custom_date', true, 'departures', '[]'::jsonb);
  end if;
  if _t.format <> 'group' then
    return jsonb_build_object('allow_custom_date', true, 'departures', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'allow_custom_date', _t.allow_custom_date,
    'departures', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', x.id,
          'starts_on', x.starts_on,
          'seats_left', greatest(x.seats - x.taken, 0),
          'status', case when x.status = 'closed' then 'closed'
            when x.seats - x.taken <= 0 then 'full' else 'open' end,
          'waiting', _uid is not null and exists (
            select 1 from public.departure_waitlist w where w.departure_id = x.id and w.user_id = _uid))
        order by x.starts_on)
      from (
        select d.*, public._departure_taken(d.id) as taken
        from public.tour_departures d
        where d.tour_id = _t.id and public._departure_visible(d)
        order by d.starts_on
        limit 60
      ) x), '[]'::jsonb));
end
$function$;

-- «Сообщить, если освободится»: встать в лист ожидания или выйти из него.
create or replace function public.set_departure_waitlist(p_departure_id uuid, p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _d public.tour_departures%rowtype;
begin
  select * into _d from public.tour_departures d where d.id = p_departure_id;
  if not found or not public._departure_visible(_d) then
    raise exception 'departure_unavailable: Этот выезд недоступен для записи'
      using errcode = 'P0002', hint = 'departure_unavailable';
  end if;
  if public.tour_owner_id(_d.tour_id) = _uid then
    raise exception 'own_tour_booking: Нельзя оставить заявку на собственный тур'
      using errcode = '42501', hint = 'own_tour';
  end if;
  if coalesce(p_on, false) then
    insert into public.departure_waitlist (departure_id, user_id) values (_d.id, _uid)
    on conflict do nothing;
    return true;
  end if;
  delete from public.departure_waitlist w where w.departure_id = _d.id and w.user_id = _uid;
  return false;
end
$function$;

-- ---------- 6) «Освободилось место» ----------

-- Всем из листа ожидания, кому не писали последние 6 часов: колокольчик и,
-- если бот может писать и включены сообщения о заявках, Telegram.
create or replace function public._departure_seat_free(_departure_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $function$
declare
  _d public.tour_departures%rowtype;
  _left integer;
  _w record;
  _n integer := 0;
  _lang text;
  _tour jsonb;
begin
  select * into _d from public.tour_departures d where d.id = _departure_id;
  if not found or _d.status <> 'open' or not public._departure_visible(_d) then
    return 0;
  end if;
  _left := _d.seats - public._departure_taken(_d.id);
  if _left <= 0 then
    return 0;
  end if;
  for _w in
    select w.user_id from public.departure_waitlist w
    where w.departure_id = _d.id
      and (w.notified_at is null or w.notified_at < now() - interval '6 hours')
      and public.is_active_user(w.user_id)
    for update of w
  loop
    insert into public.social_notifications (recipient_id, kind, tour_id, data)
    values (_w.user_id, 'seat_free', _d.tour_id,
      jsonb_build_object('departure_id', _d.id, 'starts_on', _d.starts_on, 'seats_left', _left));

    _lang := coalesce((select p.preferred_language from public.profiles p where p.id = _w.user_id), 'ru');
    _tour := public._social_tour(_d.tour_id, _lang);
    insert into public.telegram_notifications (dedupe_key, kind, user_id, chat_id, lang, data)
    select 'seat_free:' || _d.id || ':' || _w.user_id || ':' || extract(epoch from now())::bigint,
      'seat_free', _w.user_id, a.chat_id, _lang,
      jsonb_build_object('tour_title', _tour ->> 'title', 'tour_slug', _tour ->> 'slug',
        'departure_id', _d.id, 'desired_date', _d.starts_on, 'seats_left', _left)
    from public.telegram_accounts a
    where a.user_id = _w.user_id and a.chat_id is not null and a.bot_can_message
      and a.notify_bookings and a.bot_blocked_at is null
    on conflict (dedupe_key) do nothing;

    update public.departure_waitlist w set notified_at = now()
    where w.departure_id = _d.id and w.user_id = _w.user_id;
    _n := _n + 1;
  end loop;
  return _n;
end
$function$;

-- Заявка на выезд отклонена или отменена: место вернулось.
create or replace function public._bookings_departure_freed()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  perform public._departure_seat_free(new.departure_id);
  return null;
end
$function$;

drop trigger if exists bookings_departure_freed on public.bookings;
create trigger bookings_departure_freed after update of status on public.bookings
  for each row
  when (new.departure_id is not null and old.status in ('new', 'accepted')
    and new.status in ('rejected', 'cancelled'))
  execute function public._bookings_departure_freed();

-- ---------- 5) организатор ----------

-- Тур организатора (для его функций): свой, аккаунт активен.
create or replace function public._own_tour(_tour_id uuid)
returns public.tours
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _t public.tours%rowtype;
begin
  select * into _t from public.tours t where t.id = _tour_id and t.deleted_at is null;
  if not found or public.tour_owner_id(_t.id) is distinct from _uid then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002', hint = 'tour_not_found';
  end if;
  return _t;
end
$function$;

-- Выезды тура в кабинете: будущие и прошедшие за 30 дней (не отменённые),
-- с занятыми местами, числом заявок и листом ожидания.
create or replace function public.organizer_tour_departures(p_tour_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _t public.tours := public._own_tour(p_tour_id);
  _today date := (now() at time zone 'Asia/Bishkek')::date;
begin
  return jsonb_build_object(
    'tour', jsonb_build_object('id', _t.id, 'title', _t.title, 'slug', _t.slug, 'status', _t.status,
      'format', _t.format, 'max_participants', _t.max_participants,
      'allow_custom_date', _t.allow_custom_date),
    'departures', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', d.id,
          'starts_on', d.starts_on,
          'seats', d.seats,
          'taken', public._departure_taken(d.id),
          'status', d.status,
          'past', d.starts_on <= _today,
          'new_count', (select count(*) from public.bookings b where b.departure_id = d.id and b.status = 'new'),
          'accepted_count', (select count(*) from public.bookings b
            where b.departure_id = d.id and b.status in ('accepted', 'completed')),
          'waitlist', (select count(*) from public.departure_waitlist w where w.departure_id = d.id))
        order by d.starts_on)
      from public.tour_departures d
      where d.tour_id = _t.id and d.status <> 'cancelled' and d.starts_on >= _today - 30), '[]'::jsonb));
end
$function$;

-- Добавить даты (одну или серию «каждую субботу»): не раньше завтрашнего дня,
-- не дальше двух лет, до 120 дат за раз и до 200 будущих выездов у тура.
-- Уже заведённые даты пропускаются. Возвращает, сколько добавлено.
create or replace function public.organizer_add_departures(p_tour_id uuid, p_dates date[], p_seats integer)
returns integer
language plpgsql
security definer
set search_path = public
as $function$
declare
  _t public.tours := public._own_tour(p_tour_id);
  _tomorrow date := (now() at time zone 'Asia/Bishkek')::date + 1;
  _dates date[];
  _n integer;
begin
  if _t.format <> 'group' then
    raise exception 'departure_group_only: Выезды — для групповых туров'
      using errcode = '22023', hint = 'departure_group_only';
  end if;
  if p_seats is null or p_seats not between 1 and 500 then
    raise exception 'departure_invalid_seats: Мест — от 1 до 500'
      using errcode = '22023', hint = 'departure_invalid_seats';
  end if;
  select coalesce(array_agg(distinct x order by x), '{}') into _dates from unnest(p_dates) x where x is not null;
  if cardinality(_dates) = 0 or cardinality(_dates) > 120
    or _dates[1] < _tomorrow or _dates[cardinality(_dates)] > _tomorrow + 730 then
    raise exception 'departure_invalid_dates: Даты — с завтрашнего дня и не дальше двух лет, до 120 за раз'
      using errcode = '22023', hint = 'departure_invalid_dates';
  end if;
  if (select count(*) from public.tour_departures d
      where d.tour_id = _t.id and d.status <> 'cancelled' and d.starts_on >= _tomorrow)
    + cardinality(_dates) > 200 then
    raise exception 'departure_too_many: У тура может быть до 200 будущих выездов'
      using errcode = '22023', hint = 'departure_too_many';
  end if;

  insert into public.tour_departures (tour_id, starts_on, seats)
  select _t.id, x, p_seats from unnest(_dates) x
  where not exists (
    select 1 from public.tour_departures d
    where d.tour_id = _t.id and d.starts_on = x and d.status <> 'cancelled');
  get diagnostics _n = row_count;
  return _n;
end
$function$;

-- Места и запись: мест не меньше, чем уже занято; open / closed. Больше мест
-- или открытая запись — листу ожидания «Освободилось место».
create or replace function public.organizer_update_departure(
  p_departure_id uuid,
  p_seats integer default null,
  p_status text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _d public.tour_departures%rowtype;
  _taken integer;
begin
  select * into _d from public.tour_departures d where d.id = p_departure_id for update;
  if not found or _d.status = 'cancelled' then
    raise exception 'departure_not_found: Выезд не найден' using errcode = 'P0002', hint = 'departure_not_found';
  end if;
  perform public._own_tour(_d.tour_id);
  _taken := public._departure_taken(_d.id);
  if p_seats is not null then
    if p_seats not between 1 and 500 then
      raise exception 'departure_invalid_seats: Мест — от 1 до 500'
        using errcode = '22023', hint = 'departure_invalid_seats';
    end if;
    if p_seats < _taken then
      raise exception 'departure_seats_below_taken: Уже записано человек: %', _taken
        using errcode = '22023', hint = 'departure_seats_below_taken';
    end if;
  end if;
  if p_status is not null and p_status not in ('open', 'closed') then
    raise exception 'departure_invalid_status: Неизвестный статус выезда'
      using errcode = '22023', hint = 'departure_invalid_status';
  end if;
  update public.tour_departures d
  set seats = coalesce(p_seats, d.seats), status = coalesce(p_status, d.status)
  where d.id = _d.id;
  perform public._departure_seat_free(_d.id);
end
$function$;

-- Отменить выезд. Без заявок — дата просто удаляется. С заявками — нужна
-- причина: новые заявки отклоняются, подтверждённые отменяются (письма и
-- сообщения — как при обычном отказе и отмене), выезд остаётся отменённым.
-- Возвращает, сколько заявок отменено.
create or replace function public.organizer_cancel_departure(p_departure_id uuid, p_reason text default null)
returns integer
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _d public.tour_departures%rowtype;
  _reason text := nullif(btrim(coalesce(p_reason, '')), '');
  _b record;
  _n integer := 0;
begin
  select * into _d from public.tour_departures d where d.id = p_departure_id for update;
  if not found or _d.status = 'cancelled' then
    raise exception 'departure_not_found: Выезд не найден' using errcode = 'P0002', hint = 'departure_not_found';
  end if;
  perform public._own_tour(_d.tour_id);

  if not exists (select 1 from public.bookings b where b.departure_id = _d.id) then
    delete from public.tour_departures d where d.id = _d.id;
    return 0;
  end if;
  if exists (select 1 from public.bookings b where b.departure_id = _d.id and b.status in ('new', 'accepted')) then
    if _reason is null or char_length(_reason) > 500 then
      raise exception 'departure_reason_required: Напишите туристам причину отмены (до 500 знаков)'
        using errcode = '22023', hint = 'departure_reason_required';
    end if;
  end if;

  -- Сначала выезд: «Освободилось место» листу ожидания не нужно.
  update public.tour_departures d set status = 'cancelled', cancel_reason = _reason where d.id = _d.id;
  for _b in
    select b.id, b.status from public.bookings b
    where b.departure_id = _d.id and b.status in ('new', 'accepted')
    order by b.created_at
  loop
    perform public._change_booking_status(_uid, _b.id,
      case when _b.status = 'new' then 'rejected' else 'cancelled' end, _reason);
    _n := _n + 1;
  end loop;
  delete from public.departure_waitlist w where w.departure_id = _d.id;
  return _n;
end
$function$;

-- «Другая дата» у тура.
create or replace function public.set_tour_allow_custom_date(p_tour_id uuid, p_allow boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $function$
declare
  _t public.tours := public._own_tour(p_tour_id);
begin
  update public.tours t set allow_custom_date = coalesce(p_allow, true) where t.id = _t.id;
  return coalesce(p_allow, true);
end
$function$;

-- ---------- Telegram: seat_free только для новой telegram-notify ----------

-- Живое определение (20261118120000_cc_telegram_trip_reminder.sql) с p_seat_free.
drop function if exists public.telegram_notifications_claim(integer, boolean, boolean, boolean);

create or replace function public.telegram_notifications_claim(
  p_limit integer default 20,
  p_tour_edits boolean default false,
  p_whatsapp_login boolean default false,
  p_trip_reminders boolean default false,
  -- …and seat_free (docs/departures.md).
  p_seat_free boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _site text;
  _batch jsonb;
begin
  update public.telegram_notifications set status = 'pending', locked_at = null
  where status = 'sending' and locked_at < now() - interval '15 minutes';

  select s.site_url into _site from public.telegram_settings s where s.id;
  with batch as (
    select m.id from public.telegram_notifications m
    where m.status = 'pending'
      and (coalesce(p_tour_edits, false) or m.kind <> 'tour_edited')
      and (coalesce(p_whatsapp_login, false) or m.kind <> 'whatsapp_login')
      and (coalesce(p_trip_reminders, false) or m.kind <> 'trip_reminder')
      and (coalesce(p_seat_free, false) or m.kind <> 'seat_free')
    order by m.created_at, m.id
    limit greatest(coalesce(p_limit, 20), 1)
    for update skip locked
  ), claimed as (
    update public.telegram_notifications m
    set status = 'sending', attempts = m.attempts + 1, locked_at = now()
    from batch
    where m.id = batch.id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'dedupe_key', c.dedupe_key,
      'chat_id', c.chat_id, 'lang', c.lang, 'booking_id', c.booking_id, 'user_id', c.user_id,
      'data', c.data, 'site_url', _site)
    order by c.created_at, c.id), '[]'::jsonb)
  into _batch
  from claimed c;
  return _batch;
end
$function$;

revoke all on function public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean)
  from public, anon, authenticated;
grant execute on function public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean)
  to service_role;

-- ---------- права на функции ----------

-- Внутренние: только сервер.
revoke all on function public._departure_taken(uuid) from public, anon, authenticated;
revoke all on function public._departure_visible(public.tour_departures) from public, anon, authenticated;
revoke all on function public._bookings_departure() from public, anon, authenticated;
revoke all on function public._group_trips_custom_date() from public, anon, authenticated;
revoke all on function public._departure_seat_free(uuid) from public, anon, authenticated;
revoke all on function public._bookings_departure_freed() from public, anon, authenticated;
revoke all on function public._own_tour(uuid) from public, anon, authenticated;

-- Выезды на странице тура — всем.
revoke all on function public.get_tour_departures(uuid) from public;
grant execute on function public.get_tour_departures(uuid) to anon, authenticated;

-- Остальное — вошедшим.
revoke all on function public.book_departure(uuid, text, text, text, integer, text) from public, anon;
grant execute on function public.book_departure(uuid, text, text, text, integer, text) to authenticated;
revoke all on function public.set_departure_waitlist(uuid, boolean) from public, anon;
grant execute on function public.set_departure_waitlist(uuid, boolean) to authenticated;
revoke all on function public.organizer_tour_departures(uuid) from public, anon;
grant execute on function public.organizer_tour_departures(uuid) to authenticated;
revoke all on function public.organizer_add_departures(uuid, date[], integer) from public, anon;
grant execute on function public.organizer_add_departures(uuid, date[], integer) to authenticated;
revoke all on function public.organizer_update_departure(uuid, integer, text) from public, anon;
grant execute on function public.organizer_update_departure(uuid, integer, text) to authenticated;
revoke all on function public.organizer_cancel_departure(uuid, text) from public, anon;
grant execute on function public.organizer_cancel_departure(uuid, text) to authenticated;
revoke all on function public.set_tour_allow_custom_date(uuid, boolean) from public, anon;
grant execute on function public.set_tour_allow_custom_date(uuid, boolean) to authenticated;
