
-- Сколько мест занимает человек (он и до трёх людей без аккаунта).
create or replace function public.set_trip_seats(p_trip_id uuid, p_seats integer)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype;
  _m public.group_trip_members%rowtype;
begin
  select * into _g from public.group_trips g where g.id = p_trip_id for update;
  select * into _m from public.group_trip_members m where m.trip_id = p_trip_id and m.user_id = _uid for update;
  if _g.id is null or _m.status is null or _m.status not in ('joined', 'invited', 'requested') then
    raise exception 'trip_not_member: Вас нет в этой поездке' using errcode = '42501', hint = 'trip_not_member';
  end if;
  if not public._trip_open(_g) then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  if p_seats is null or p_seats < 1 or p_seats > (case when _g.host_id = _uid then _g.seats else 4 end) then
    raise exception 'trip_invalid_seats: С собой — до трёх человек' using errcode = '22023', hint = 'trip_invalid_seats';
  end if;
  if _m.status = 'joined' and public._trip_taken(_g.id) - _m.seats + p_seats > _g.seats then
    raise exception 'trip_full: Мест больше нет' using errcode = '22023', hint = 'trip_full';
  end if;
  update public.group_trip_members m set seats = p_seats, updated_at = now()
  where m.trip_id = _g.id and m.user_id = _uid;
end
$function$;

create or replace function public.approve_trip_member(p_trip_id uuid, p_user_id uuid, p_approve boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype := public._trip_for_host(p_trip_id, _uid);
  _m public.group_trip_members%rowtype;
begin
  select * into _m from public.group_trip_members m where m.trip_id = _g.id and m.user_id = p_user_id for update;
  if _m.status is distinct from 'requested' or not public.is_active_user(p_user_id) then
    raise exception 'trip_not_member: Этого человека нет в поездке' using errcode = '42501', hint = 'trip_not_member';
  end if;
  if not coalesce(p_approve, false) then
    update public.group_trip_members m set status = 'removed', covered_by = null, updated_at = now()
    where m.trip_id = _g.id and m.user_id = p_user_id;
    return jsonb_build_object('status', 'removed');
  end if;
  if not public._trip_open(_g) then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  if public._trip_taken(_g.id) + _m.seats > _g.seats then
    raise exception 'trip_full: Мест больше нет' using errcode = '22023', hint = 'trip_full';
  end if;
  update public.group_trip_members m set status = 'joined', updated_at = now()
  where m.trip_id = _g.id and m.user_id = p_user_id;
  perform public._trip_cover(_g.id, p_user_id);
  perform public._social_notify(p_user_id, 'trip_status', _uid, _g.tour_id, _g.id, jsonb_build_object('status', 'approved'));
  return jsonb_build_object('status', 'joined');
end
$function$;

create or replace function public.remove_trip_member(p_trip_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype := public._trip_for_host(p_trip_id, _uid);
begin
  if _g.status in ('completed', 'cancelled', 'rejected') then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  update public.group_trip_members m set status = 'removed', covered_by = null, updated_at = now()
  where m.trip_id = _g.id and m.user_id = p_user_id and p_user_id <> _uid
    and m.status in ('invited', 'requested', 'joined');
  if not found then
    raise exception 'trip_not_member: Этого человека нет в поездке' using errcode = '42501', hint = 'trip_not_member';
  end if;
end
$function$;

-- Выйти можно, пока организатор не подтвердил заявку; потом «Выйти» только
-- просит собирающего (он знает, что организатор ждёт столько человек).
create or replace function public.leave_trip(p_trip_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype;
  _m public.group_trip_members%rowtype;
begin
  select * into _g from public.group_trips g where g.id = p_trip_id for update;
  select * into _m from public.group_trip_members m where m.trip_id = p_trip_id and m.user_id = _uid for update;
  if _g.id is null or _m.status is null or _m.status not in ('invited', 'requested', 'joined') then
    raise exception 'trip_not_member: Вас нет в этой поездке' using errcode = '42501', hint = 'trip_not_member';
  end if;
  if _g.host_id = _uid then
    raise exception 'trip_host_leave: Вы собираете эту поездку — её можно отменить' using errcode = '42501', hint = 'trip_host_leave';
  end if;
  if _g.status in ('rejected', 'cancelled', 'completed') then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  if _m.status = 'joined' and _g.status = 'accepted' then
    perform public._social_notify(_g.host_id, 'trip_member_left', _uid, _g.tour_id, _g.id, jsonb_build_object('ask', true));
    return jsonb_build_object('status', 'joined', 'asked', true);
  end if;
  update public.group_trip_members m
  set status = case when _m.status = 'invited' then 'declined' else 'left' end, covered_by = null, updated_at = now()
  where m.trip_id = _g.id and m.user_id = _uid;
  if _m.status = 'joined' then
    perform public._social_notify(_g.host_id, 'trip_member_left', _uid, _g.tour_id, _g.id);
  end if;
  return jsonb_build_object('status', case when _m.status = 'invited' then 'declined' else 'left' end, 'asked', false);
end
$function$;

-- Одна заявка на всех. Нет заявки — новая, на занятые места (ядро
-- create_booking); заявка ещё new — новое число человек; подтверждена — на
-- присоединившихся после этого «Дополнение к группе».
create or replace function public.send_trip_booking(
  p_trip_id uuid,
  contact_name text,
  contact_phone text,
  contact_email text default null,
  comment text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype;
  _b public.bookings%rowtype;
  _s public.bookings%rowtype;
  _taken integer;
  _extra integer;
  _id uuid;
  _max integer;
  _m uuid;
begin
  -- Заявки поездки — раньше самой поездки, в том же порядке, что у организатора
  -- (заявка, затем триггер на поездку): так нет взаимных блокировок.
  perform 1 from public.bookings b
  where b.id = (select g.booking_id from public.group_trips g where g.id = p_trip_id) or b.group_trip_id = p_trip_id
  order by b.id = (select g.booking_id from public.group_trips g where g.id = p_trip_id) desc, b.id
  for update;
  _g := public._trip_for_host(p_trip_id, _uid);
  _taken := public._trip_taken(p_trip_id);
  if _g.status not in ('gathering', 'requested', 'accepted') then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  if _taken < 2 then
    raise exception 'trip_too_small: Для общей заявки нужно хотя бы два места' using errcode = '22023', hint = 'trip_too_small';
  end if;

  if _g.booking_id is null then
    _id := public._create_booking(_uid, _g.tour_id, send_trip_booking.contact_name, send_trip_booking.contact_phone,
      send_trip_booking.contact_email, _g.desired_date, _taken,
      nullif(concat_ws(E'\n\n', _g.note, nullif(btrim(coalesce(send_trip_booking.comment, '')), '')), ''), _g.id);
    update public.group_trips g set booking_id = _id, status = 'requested', updated_at = now() where g.id = _g.id;
    update public.group_trip_members m set covered_by = case when m.status = 'joined' then _id end
    where m.trip_id = _g.id;
  else
    select * into _b from public.bookings b where b.id = _g.booking_id for update;
    if _b.status = 'new' then
      _max := coalesce((select t.max_participants from public.tours t where t.id = _g.tour_id), 50);
      if _taken > _max then
        raise exception 'booking_invalid_participants: Количество человек — от 1 до %', _max
          using errcode = '22023', hint = 'invalid_participants';
      end if;
      update public.bookings b set participants_count = _taken, group_trip_id = _g.id where b.id = _b.id;
      update public.group_trip_members m set covered_by = case when m.status = 'joined' then _b.id end
      where m.trip_id = _g.id and (m.status = 'joined' or m.covered_by = _b.id);
      update public.group_trips g set status = 'requested', updated_at = now()
      where g.id = _g.id and g.status = 'gathering';
      _id := _b.id;
    elsif _b.status = 'accepted' then
      -- Мест больше, чем в живых заявках (отклонённое дополнение не считается).
      _extra := _taken - public._trip_booked(_g);
      if _extra <= 0 then
        raise exception 'trip_nothing_to_send: Все участники уже в заявке' using errcode = '22023', hint = 'trip_nothing_to_send';
      end if;
      update public.bookings b set group_trip_id = _g.id where b.id = _b.id and b.group_trip_id is null;
      select * into _s from public.bookings b
      where b.group_trip_id = _g.id and b.id <> _b.id and b.status = 'new'
      order by b.created_at desc limit 1
      for update;
      if found then
        update public.bookings b set participants_count = b.participants_count + _extra where b.id = _s.id;
        _id := _s.id;
      else
        _id := public._create_booking(_uid, _g.tour_id, send_trip_booking.contact_name, send_trip_booking.contact_phone,
          send_trip_booking.contact_email, _g.desired_date, _extra, 'Дополнение к группе', _g.id);
      end if;
      update public.group_trip_members m set covered_by = _id
      where m.trip_id = _g.id and m.status = 'joined' and not public._member_covered(_g.id, m.user_id);
    else
      raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
    end if;
  end if;

  for _m in
    select m.user_id from public.group_trip_members m where m.trip_id = _g.id and m.status = 'joined' and m.user_id <> _uid
  loop
    perform public._social_notify(_m, 'trip_booking_sent', _uid, _g.tour_id, _g.id,
      jsonb_build_object('people', _taken));
  end loop;
  return jsonb_build_object('booking_id', _id, 'people', _taken,
    'status', (select g.status from public.group_trips g where g.id = _g.id));
end
$function$;

-- Отменить поездку: и её заявки организатору (причина обязательна, если заявка есть).
create or replace function public.cancel_group_trip(p_trip_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype;
  _bid uuid;
  _m uuid;
begin
  perform 1 from public.bookings b
  where b.id = (select g.booking_id from public.group_trips g where g.id = p_trip_id) or b.group_trip_id = p_trip_id
  order by b.id = (select g.booking_id from public.group_trips g where g.id = p_trip_id) desc, b.id
  for update;
  _g := public._trip_for_host(p_trip_id, _uid);
  if _g.status not in ('gathering', 'requested', 'accepted') then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  for _bid in
    select b.id from public.bookings b
    where (b.id = _g.booking_id or b.group_trip_id = _g.id) and b.tourist_id = _uid and b.status in ('new', 'accepted')
    order by b.created_at
  loop
    -- Отмена главной заявки уже закрыла открытые дополнения (триггер на bookings).
    continue when (select b.status from public.bookings b where b.id = _bid) not in ('new', 'accepted');
    perform public._change_booking_status(_uid, _bid, 'cancelled', p_reason);
  end loop;
  update public.group_trips g set status = 'cancelled', updated_at = now() where g.id = _g.id;
  for _m in
    select m.user_id from public.group_trip_members m
    where m.trip_id = _g.id and m.status in ('joined', 'invited', 'requested') and m.user_id <> _uid
  loop
    perform public._social_notify(_m, 'trip_status', _uid, _g.tour_id, _g.id, jsonb_build_object('status', 'cancelled'));
  end loop;
end
$function$;

-- Участники для страницы поездки: без контактов; без неактивных и тех, кто
-- в блокировке со зрителем.
create or replace function public._trip_members_json(_g public.group_trips, _viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  select coalesce(jsonb_agg(public._person(m.user_id) || jsonb_build_object(
      'status', m.status, 'seats', m.seats, 'is_host', m.user_id = _g.host_id)
    order by m.user_id = _g.host_id desc,
      case m.status when 'joined' then 0 when 'invited' then 1 else 2 end, m.created_at, m.user_id), '[]'::jsonb)
  from public.group_trip_members m
  join public.profiles p on p.id = m.user_id and p.status = 'active'
  where m.trip_id = _g.id
    and (m.status in ('joined', 'invited') or (m.status = 'requested' and (_viewer = _g.host_id or m.user_id = _viewer)))
    and (_viewer is null or m.user_id = _viewer or not public._blocked_pair(_viewer, m.user_id))
$function$;

-- Страница поездки (и гостю). Без доступа — только тур, имя собирающего и
-- «Вас пригласили» / «Запросить участие». Доступ: собирающий, «в деле»,
-- приглашённые и друзья собирающего.
create or replace function public.get_group_trip(p_code text, p_lang text default 'ru')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _viewer uuid := auth.uid();
  _g public.group_trips%rowtype;
  _my public.group_trip_members%rowtype;
  _host jsonb;
  _friend boolean;
  _full boolean;
  _base jsonb;
begin
  -- Пустой код — вопрос сайта «соцсеть установлена?» (useSocialInstalled у
  -- гостя на странице тура): ответ без ошибки, чтобы не было 404 в консоли.
  if btrim(coalesce(p_code, '')) = '' then
    return null;
  end if;
  if _viewer is not null and not public.is_active_user(_viewer) then
    _viewer := null;
  end if;
  select * into _g from public.group_trips g where g.code = lower(btrim(coalesce(p_code, '')));
  if not found or not public.is_active_user(_g.host_id)
    or (_viewer is not null and public._blocked_pair(_viewer, _g.host_id)) then
    raise exception 'not_found: Поездка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _viewer is not null then
    select * into _my from public.group_trip_members m where m.trip_id = _g.id and m.user_id = _viewer;
  end if;
  _friend := public._are_friends(_viewer, _g.host_id);
  _full := _viewer = _g.host_id or _my.status in ('joined', 'invited')
    or (_friend and _my.status is distinct from 'removed');
  _host := public._person(_g.host_id);
  _base := jsonb_build_object(
    'id', _g.id,
    'code', _g.code,
    'status', _g.status,
    'open', public._trip_open(_g),
    'tour', public._social_tour(_g.tour_id, p_lang),
    'host', jsonb_build_object('first_name', _host ->> 'first_name', 'avatar_url', _host -> 'avatar_url'),
    'access', case when coalesce(_full, false) then 'full' else 'limited' end,
    'viewer', jsonb_build_object(
      'signed_in', _viewer is not null,
      'is_host', _viewer is not distinct from _g.host_id,
      'status', _my.status,
      'seats', _my.seats,
      'is_friend', coalesce(_friend, false),
      'can_join_directly', coalesce(_friend, false) or _my.status = 'invited'));
  if not coalesce(_full, false) then
    return _base;
  end if;
  return _base || jsonb_build_object(
    'host', _host,
    'desired_date', _g.desired_date,
    'seats', _g.seats,
    'taken', public._trip_taken(_g.id),
    'note', _g.note,
    'members', public._trip_members_json(_g, _viewer),
    'booking', case when _g.booking_id is not null then (
      select jsonb_build_object('status', b.status, 'people', b.participants_count)
        || case when _viewer = _g.host_id then jsonb_build_object('id', b.id, 'booked', public._trip_booked(_g),
          'can_update', b.status = 'accepted' and public._trip_taken(_g.id) > public._trip_booked(_g)) else '{}'::jsonb end
      from public.bookings b where b.id = _g.booking_id) end);
end
$function$;

-- Мои поездки вместе: где я «в деле», приглашён или прошусь. Отменённые и
-- отклонённые — 30 дней.
create or replace function public.my_group_trips(p_lang text default 'ru')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', g.id,
        'code', g.code,
        'status', g.status,
        'my_status', m.status,
        'my_seats', m.seats,
        'is_host', g.host_id = _uid,
        'tour', public._social_tour(g.tour_id, p_lang),
        'desired_date', case when a.has_full then g.desired_date end,
        'seats', case when a.has_full then g.seats end,
        'taken', case when a.has_full then public._trip_taken(g.id) end,
        'host', case when a.has_full then public._person(g.host_id)
          else jsonb_build_object('first_name', public._person(g.host_id) ->> 'first_name',
            'avatar_url', public._person(g.host_id) -> 'avatar_url') end,
        'members', case when a.has_full then (
          select coalesce(jsonb_agg(public._person(x.user_id) order by x.user_id = g.host_id desc, x.created_at, x.user_id), '[]'::jsonb)
          from (select mm.user_id, mm.created_at from public.group_trip_members mm
            join public.profiles pp on pp.id = mm.user_id and pp.status = 'active'
            where mm.trip_id = g.id and mm.status = 'joined' and not public._blocked_pair(_uid, mm.user_id)
            order by mm.user_id = g.host_id desc, mm.created_at, mm.user_id limit 5) x) else '[]'::jsonb end,
        'booking_id', case when m.status = 'joined' then g.booking_id end,
        'booking_status', case when a.has_full then (select b.status from public.bookings b where b.id = g.booking_id) end,
        'bookings', case when g.host_id = _uid then (
          select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'people', b.participants_count, 'status', b.status)
            order by b.created_at), '[]'::jsonb)
          from public.bookings b where b.id = g.booking_id or b.group_trip_id = g.id) end,
        'can_update', g.host_id = _uid and g.status = 'accepted' and public._trip_taken(g.id) > public._trip_booked(g),
        'went', public._member_went(g.id, _uid),
        'reviewed', exists (select 1 from public.reviews r where r.booking_id = g.booking_id and r.tourist_id = _uid),
        'review_until', case when g.status = 'completed' then
          (select coalesce(b.status_changed_at, b.updated_at) + interval '60 days' from public.bookings b where b.id = g.booking_id) end)
      order by case when g.status in ('gathering', 'requested', 'accepted') then 0 else 1 end, g.desired_date, g.created_at)
    from public.group_trips g
    join public.group_trip_members m on m.trip_id = g.id and m.user_id = _uid
    -- Как в get_group_trip: всё видят собирающий, участники, приглашённые и
    -- его друзья; кто только попросился по ссылке — тур и имя собирающего.
    cross join lateral (select g.host_id = _uid or m.status in ('joined', 'invited')
      or public._are_friends(_uid, g.host_id) as has_full) a
    where m.status in ('joined', 'invited', 'requested')
      and public.is_active_user(g.host_id) and not public._blocked_pair(_uid, g.host_id)
      and (g.status not in ('cancelled', 'rejected') or g.updated_at > now() - interval '30 days')
  ), '[]'::jsonb);
end
$function$;

-- Организатор: у заявок поездки вместе — «Группа друзей · N чел.», имена
-- участников с аккаунтом и «+K без аккаунта». Контактов участников нет.
create or replace function public.organizer_group_bookings(p_booking_ids uuid[] default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('booking_id', b.id, 'group_trip_id', b.group_trip_id)
      || public._booking_group(b.id))
    from public.bookings b
    where b.group_trip_id is not null and public.tour_owner_id(b.tour_id) = _uid
      and (p_booking_ids is null or b.id = any (p_booking_ids))
  ), '[]'::jsonb);
end
$function$;

-- booking_emails_queue (drizzle/migrations/0027_cc_telegram.sql): у заявки
-- поездки вместе в данных письма и сообщения есть group.
create or replace function public.booking_emails_queue()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _t public.tours%rowtype;
  _o public.organizer_profiles%rowtype;
  _organizer_email text;
  _organizer_lang text;
  _tourist_email text;
  _tourist_lang text := coalesce(new.language, 'ru');
  _base jsonb;
  _actor text;
begin
  if new.is_demo then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;

  select * into _t from public.tours t where t.id = new.tour_id;
  if not found then
    return new;
  end if;
  select * into _o from public.organizer_profiles o where o.id = _t.organizer_id;
  if not found then
    return new;
  end if;
  if _t.is_demo or _o.is_demo then
    return new;
  end if;

  _organizer_email := public.booking_email_of(_o.user_id);
  _organizer_lang := coalesce((select p.preferred_language from public.profiles p where p.id = _o.user_id), 'ru');
  _tourist_email := coalesce(nullif(btrim(coalesce(new.contact_email, '')), ''),
    case when new.tourist_id is not null then public.booking_email_of(new.tourist_id) end);

  _base := jsonb_build_object(
    'tour_title', _t.title,
    'tour_slug', _t.slug,
    'organizer_name', _o.display_name,
    'tourist_name', new.contact_name,
    'desired_date', new.desired_date,
    'participants', new.participants_count
  );
  -- Группа друзей (docs/social.md): имена участников с аккаунтом и сколько без.
  if new.group_trip_id is not null then
    _base := _base || jsonb_build_object('group', public._booking_group(new.id));
  end if;

  _actor := case
    when _uid is null then 'system'
    when _uid = new.tourist_id then 'tourist'
    when _uid = _o.user_id then 'organizer'
    else 'admin'
  end;

  if tg_op = 'INSERT' then
    if new.status = 'new' then
      perform public.booking_notify('booking_new', new.id, _o.user_id, _organizer_email, _organizer_lang,
        _base || jsonb_build_object('comment', new.comment, 'tourist_phone', new.contact_phone,
          'tourist_email', new.contact_email, 'tourist_lang', _tourist_lang));
    end if;
    return new;
  end if;

  if new.status = 'accepted' then
    perform public.booking_notify('booking_accepted', new.id, new.tourist_id, _tourist_email, _tourist_lang,
      _base || jsonb_build_object('phone', _o.phone, 'whatsapp', _o.whatsapp, 'telegram', _o.telegram));
  elsif new.status = 'rejected' then
    perform public.booking_notify('booking_rejected', new.id, new.tourist_id, _tourist_email, _tourist_lang,
      _base || jsonb_build_object('reason', new.cancel_reason));
  elsif new.status = 'cancelled' then
    -- The side that did not act is told; after an admin, both.
    if _actor in ('tourist', 'admin', 'system') then
      perform public.booking_notify('booking_cancelled_by_tourist', new.id, _o.user_id, _organizer_email,
        _organizer_lang, _base || jsonb_build_object('reason', new.cancel_reason));
    end if;
    if _actor in ('organizer', 'admin', 'system') then
      perform public.booking_notify('booking_cancelled_by_organizer', new.id, new.tourist_id, _tourist_email,
        _tourist_lang, _base || jsonb_build_object('reason', new.cancel_reason));
    end if;
  elsif new.status = 'completed' then
    perform public.booking_notify('booking_completed', new.id, new.tourist_id, _tourist_email, _tourist_lang, _base);
  end if;
  return new;
end
$$;


-- ---------- 9) «Поеду с тобой», совпадения, карточки ----------

-- «Поеду с тобой» на «Хочу поехать» друга; второе нажатие молча снимает.
create or replace function public.toggle_go_with(p_owner uuid, p_tour_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
begin
  if p_owner is null or p_owner = _uid or not public._are_friends(_uid, p_owner)
    or not public.tour_is_visible(p_tour_id)
    or not exists (select 1 from public.tour_likes l where l.user_id = p_owner and l.tour_id = p_tour_id)
    or not public.can_see(_uid, p_owner, public._section_visibility(p_owner, 'wishlist')) then
    raise exception 'not_found: Тур не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  delete from public.wish_intents w where w.user_id = _uid and w.owner_id = p_owner and w.tour_id = p_tour_id;
  if found then
    return jsonb_build_object('on', false);
  end if;
  insert into public.wish_intents (user_id, owner_id, tour_id) values (_uid, p_owner, p_tour_id);
  perform public._social_notify(p_owner, 'go_with_you', _uid, p_tour_id);
  return jsonb_build_object('on', true);
end
$function$;

create or replace function public._matches_today(_uid uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $function$
  select count(*)::int from public.social_notifications n
  where n.recipient_id = _uid and n.kind = 'wish_match'
    and n.created_at >= (public._bishkek_today()::timestamp at time zone 'Asia/Bishkek')
$function$;

-- 👍 → «Хочу поехать»: событие ленты (одно в день, туры копятся) и совпадение
-- с друзьями — обоим одно уведомление на пару и тур навсегда, не больше трёх
-- совпадений человеку в день. Только если 👍 обоих видны друг другу.
create or replace function public._tour_likes_social()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  _f uuid;
  _tid text := new.tour_id::text;
begin
  insert into public.social_events (actor_id, kind, tour_id, day, data)
  values (new.user_id, 'wish', new.tour_id, public._bishkek_today(), jsonb_build_object('tour_ids', jsonb_build_array(_tid)))
  on conflict (actor_id, day) where kind = 'wish' do update
  set data = jsonb_set(public.social_events.data, '{tour_ids}',
    (coalesce(public.social_events.data -> 'tour_ids', '[]'::jsonb) - _tid) || jsonb_build_array(_tid));

  if not public.is_active_user(new.user_id) then
    return new;
  end if;
  for _f in
    select l.user_id from public.tour_likes l
    where l.tour_id = new.tour_id and l.user_id <> new.user_id
      and l.user_id in (select fid from public._friend_ids(new.user_id) fid)
      and not public._blocked_pair(new.user_id, l.user_id)
  loop
    continue when not public.can_see(_f, new.user_id, public._section_visibility(new.user_id, 'wishlist'))
      or not public.can_see(new.user_id, _f, public._section_visibility(_f, 'wishlist'));
    insert into public.wish_match_log (user_low, user_high, tour_id)
    values (least(_f, new.user_id), greatest(_f, new.user_id), new.tour_id)
    on conflict do nothing;
    continue when not found;
    if public._matches_today(new.user_id) < 3 then
      perform public._social_notify(new.user_id, 'wish_match', _f, new.tour_id);
    end if;
    if public._matches_today(_f) < 3 then
      perform public._social_notify(_f, 'wish_match', new.user_id, new.tour_id);
    end if;
  end loop;
  return new;
end
$function$;

drop trigger if exists tour_likes_social on public.tour_likes;
create trigger tour_likes_social after insert on public.tour_likes
  for each row execute function public._tour_likes_social();

-- Совпадение сразу после 👍 — для окна «Совпадение: … тоже хочет сюда».
create or replace function public.my_wish_matches(p_tour_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
begin
  return coalesce((
    select jsonb_agg(public._person(n.actor_id) order by n.created_at desc)
    from public.social_notifications n
    where n.recipient_id = _uid and n.kind = 'wish_match' and n.tour_id = p_tour_id
      and n.created_at > now() - interval '10 minutes'
      and public.is_active_user(n.actor_id) and not public._blocked_pair(_uid, n.actor_id)
  ), '[]'::jsonb);
end
$function$;

-- Карточки туров: до трёх друзей, которые тоже хотят (их 👍 видны мне), и сколько всего.
create or replace function public.friends_wanting(p_tour_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
begin
  return coalesce((
    with vf as (
      select fid from public._friend_ids(_uid) fid
      where not public._blocked_pair(_uid, fid)
        and public.can_see(_uid, fid, public._section_visibility(fid, 'wishlist'))
    ),
    l as (
      select l.tour_id, l.user_id, l.created_at,
        row_number() over (partition by l.tour_id order by l.created_at desc, l.user_id) as rn
      from public.tour_likes l
      where l.tour_id = any (coalesce(p_tour_ids[1:100], '{}'::uuid[])) and l.user_id in (select fid from vf)
    )
    select jsonb_agg(jsonb_build_object('tour_id', x.tour_id, 'total', x.total, 'friends', x.friends))
    from (
      select l.tour_id, count(*) as total,
        jsonb_agg(public._person(l.user_id) order by l.rn) filter (where l.rn <= 3) as friends
      from l group by l.tour_id
    ) x
  ), '[]'::jsonb);
end
$function$;

-- ---------- 10) лента ----------

-- Событие видно по текущей видимости раздела и тура; тур — только на сайте.
create or replace function public._event_visible(_e public.social_events, _viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select case _e.kind
    when 'completed' then public.tour_is_visible(_e.tour_id)
      and public.can_see(_viewer, _e.actor_id, public._item_visibility(_e.actor_id, 'completed', _e.ref_id))
      and (exists (select 1 from public.bookings b
          where b.id = _e.ref_id and b.tourist_id = _e.actor_id and b.status = 'completed')
        or exists (select 1 from public.group_trips g
          join public.group_trip_members m on m.trip_id = g.id and m.user_id = _e.actor_id and m.status = 'joined'
          where g.id = _e.ref_id and g.status = 'completed'))
    when 'wish' then public.can_see(_viewer, _e.actor_id, public._section_visibility(_e.actor_id, 'wishlist'))
      and exists (select 1 from jsonb_array_elements_text(coalesce(_e.data -> 'tour_ids', '[]'::jsonb)) x(id)
        join public.tour_likes l on l.tour_id = x.id::uuid and l.user_id = _e.actor_id
        where public.tour_is_visible(l.tour_id))
    when 'trip' then public.tour_is_visible(_e.tour_id)
      and exists (select 1 from public.group_trips g
        where g.id = _e.ref_id and g.host_id = _e.actor_id and public._trip_open(g)
          and public._trip_taken(g.id) < g.seats)
      and public.can_see(_viewer, _e.actor_id, public._item_visibility(_e.actor_id, 'upcoming', _e.ref_id))
    when 'review' then public.tour_is_visible(_e.tour_id)
      and exists (select 1 from public.reviews r
        where r.id = _e.ref_id and r.tourist_id = _e.actor_id and r.status = 'published')
      and public.can_see(_viewer, _e.actor_id, public._section_visibility(_e.actor_id, 'reviews'))
    when 'friends' then _viewer is not null and _viewer <> _e.actor_id and _viewer <> _e.ref_id
      and public._are_friends(_e.actor_id, _e.ref_id)
      and public.can_see(_viewer, _e.actor_id, public._section_visibility(_e.actor_id, 'friends_list'))
      and public.can_see(_viewer, _e.ref_id, public._section_visibility(_e.ref_id, 'friends_list'))
    else false
  end
$function$;

create or replace function public._event_json(_e public.social_events, _viewer uuid, _lang text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  select jsonb_build_object('id', _e.id, 'kind', _e.kind, 'created_at', _e.created_at)
    || case _e.kind
      when 'friends' then
        -- Мой друг — первым: «Нурлан и Дана теперь друзья».
        case when public._are_friends(_viewer, _e.actor_id)
          then jsonb_build_object('actor', public._person(_e.actor_id), 'other', public._person(_e.ref_id))
          else jsonb_build_object('actor', public._person(_e.ref_id), 'other', public._person(_e.actor_id)) end
      when 'wish' then jsonb_build_object('actor', public._person(_e.actor_id)) || (
        select jsonb_build_object(
          'count', count(*),
          'tours', coalesce(jsonb_agg(public._social_tour(t.tour_id, _lang) order by t.created_at desc)
            filter (where t.rn <= 3), '[]'::jsonb),
          'go_with', count(*) = 1 and bool_or(exists (select 1 from public.wish_intents w
            where w.user_id = _viewer and w.owner_id = _e.actor_id and w.tour_id = t.tour_id)))
        from (
          select l.tour_id, l.created_at, row_number() over (order by l.created_at desc) as rn
          from jsonb_array_elements_text(coalesce(_e.data -> 'tour_ids', '[]'::jsonb)) x(id)
          join public.tour_likes l on l.tour_id = x.id::uuid and l.user_id = _e.actor_id
          where public.tour_is_visible(l.tour_id)
        ) t)
      when 'trip' then jsonb_build_object('actor', public._person(_e.actor_id),
        'tour', public._social_tour(_e.tour_id, _lang),
        'trip', (select jsonb_build_object('id', g.id, 'code', g.code, 'status', g.status, 'seats', g.seats,
            'taken', public._trip_taken(g.id), 'desired_date', g.desired_date,
            'viewer_status', (select m.status from public.group_trip_members m where m.trip_id = g.id and m.user_id = _viewer))
          from public.group_trips g where g.id = _e.ref_id))
      when 'review' then jsonb_build_object('actor', public._person(_e.actor_id),
        'tour', public._social_tour(_e.tour_id, _lang),
        'review', (select jsonb_build_object('rating', r.rating, 'text', r.text, 'language', r.language)
          from public.reviews r where r.id = _e.ref_id))
      else jsonb_build_object('actor', public._person(_e.actor_id),
        'tour', public._social_tour(_e.tour_id, _lang),
        'month', (select to_char(x.d, 'YYYY-MM') from (
          select b.desired_date as d from public.bookings b where b.id = _e.ref_id
          union all select g.desired_date from public.group_trips g where g.id = _e.ref_id) x limit 1))
    end
$function$;

-- Лента друзей: новые первыми, по 20, за 90 дней. p_before — created_at
-- последнего события предыдущей страницы.
-- Курсор страницы — «время|id» последнего события: события с одинаковым
-- временем (участники одной поездки) не теряются между страницами.
drop function if exists public.friends_feed(timestamptz, text);
create or replace function public.friends_feed(p_before text default null, p_lang text default 'ru')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _ts timestamptz;
  _id uuid;
begin
  if nullif(btrim(coalesce(p_before, '')), '') is not null then
    begin
      _ts := split_part(p_before, '|', 1)::timestamptz;
      _id := nullif(split_part(p_before, '|', 2), '')::uuid;
    exception when others then
      _ts := null;
      _id := null;
    end;
  end if;
  return (
    with fr as (
      select fid from public._friend_ids(_uid) fid where not public._blocked_pair(_uid, fid)
    ),
    ev as (
      select e as r, e.created_at, e.id from public.social_events e
      where e.created_at > now() - interval '90 days'
        and (_ts is null or e.created_at < _ts or (e.created_at = _ts and _id is not null and e.id < _id))
        and e.actor_id <> _uid
        and (e.actor_id in (select fid from fr) or (e.kind = 'friends' and e.ref_id in (select fid from fr)))
        and public.is_active_user(e.actor_id)
        and public._event_visible(e, _uid)
      order by e.created_at desc, e.id desc
      limit 20
    )
    select jsonb_build_object(
      'items', coalesce(jsonb_agg(public._event_json(ev.r, _uid, p_lang) order by ev.created_at desc, ev.id desc), '[]'::jsonb),
      'next', case when count(*) = 20 then
        (array_agg(ev.created_at::text || '|' || ev.id::text order by ev.created_at, ev.id))[1] end)
    from ev);
end
$function$;

-- «У друзей» на главной: одна открытая поездка друга со свободными местами и
-- до двух событий ленты. Ничего нет — пустой объект (секции нет).
create or replace function public.home_social_strip(p_lang text default 'ru')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _trip jsonb;
  _events jsonb;
begin
  select jsonb_build_object('id', g.id, 'code', g.code, 'status', g.status,
      'tour', public._social_tour(g.tour_id, p_lang), 'host', public._person(g.host_id),
      'seats', g.seats, 'taken', public._trip_taken(g.id), 'desired_date', g.desired_date,
      'my_status', (select m.status from public.group_trip_members m where m.trip_id = g.id and m.user_id = _uid))
  into _trip
  from public.group_trips g
  where g.host_id in (select fid from public._friend_ids(_uid) fid where not public._blocked_pair(_uid, fid))
    and public._trip_open(g) and public.tour_is_visible(g.tour_id)
    and public._trip_taken(g.id) < g.seats
    and public.can_see(_uid, g.host_id, public._item_visibility(g.host_id, 'upcoming', g.id))
    and not exists (select 1 from public.group_trip_members m
      where m.trip_id = g.id and m.user_id = _uid and m.status in ('joined', 'requested', 'removed'))
  order by g.created_at desc
  limit 1;

  select coalesce(jsonb_agg(x.e), '[]'::jsonb) into _events
  from (
    select e from jsonb_array_elements(public.friends_feed(null, p_lang) -> 'items') e
    where _trip is null or e -> 'trip' ->> 'id' is distinct from _trip ->> 'id'
    limit 2
  ) x;

  return jsonb_build_object('trip', _trip, 'events', _events);
end
$function$;

-- ---------- 11) уведомления ----------

drop function if exists public.my_notifications(timestamptz, text);
create or replace function public.my_notifications(p_before text default null, p_lang text default 'ru')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _ts timestamptz;
  _id uuid;
begin
  if nullif(btrim(coalesce(p_before, '')), '') is not null then
    begin
      _ts := split_part(p_before, '|', 1)::timestamptz;
      _id := nullif(split_part(p_before, '|', 2), '')::uuid;
    exception when others then
      _ts := null;
      _id := null;
    end;
  end if;
  return (
    with n as (
      select n.* from public.social_notifications n
      where n.recipient_id = _uid
        and (_ts is null or n.created_at < _ts or (n.created_at = _ts and _id is not null and n.id < _id))
        and (n.actor_id is null or (public.is_active_user(n.actor_id) and not public._blocked_pair(_uid, n.actor_id)))
      order by n.created_at desc, n.id desc
      limit 30
    )
    select jsonb_build_object(
      'items', coalesce(jsonb_agg(jsonb_build_object(
          'id', n.id, 'kind', n.kind, 'created_at', n.created_at, 'read_at', n.read_at,
          'actor', public._person(n.actor_id),
          'tour', case when n.tour_id is not null then public._social_tour(n.tour_id, p_lang) end,
          'trip', (select jsonb_build_object('id', g.id, 'code', g.code, 'status', g.status)
            from public.group_trips g where g.id = n.trip_id),
          'data', n.data)
        order by n.created_at desc, n.id desc), '[]'::jsonb),
      'next', case when count(*) = 30 then
        (array_agg(n.created_at::text || '|' || n.id::text order by n.created_at, n.id))[1] end)
    from n);
end
$function$;

-- Прочитать отмеченные или все.
create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _n integer;
begin
  update public.social_notifications n set read_at = now()
  where n.recipient_id = _uid and n.read_at is null and (p_ids is null or n.id = any (p_ids));
  get diagnostics _n = row_count;
  return _n;
end
$function$;

-- Счётчики колокольчика, «Друзей», вкладки «Поездки» и признаки для сайта.
create or replace function public.social_badge_counts()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
begin
  return jsonb_build_object(
    'unread', (select count(*) from public.social_notifications n
      where n.recipient_id = _uid and n.read_at is null
        and (n.actor_id is null or (public.is_active_user(n.actor_id) and not public._blocked_pair(_uid, n.actor_id)))),
    'requests', (select count(*) from public.friendships f
      where (f.user_low = _uid or f.user_high = _uid) and f.status = 'pending' and f.requested_by <> _uid
        and f.created_at > now() - interval '60 days'
        and public.is_active_user(f.requested_by) and not public._blocked_pair(_uid, f.requested_by)),
    'invites', (select count(*) from public.group_trip_members m
      join public.group_trips g on g.id = m.trip_id
      where m.user_id = _uid and m.status = 'invited' and public._trip_open(g)
        and public.is_active_user(g.host_id) and not public._blocked_pair(_uid, g.host_id)),
    'friends', (select count(*) from public._friend_ids(_uid) fid where not public._blocked_pair(_uid, fid)),
    'trips', (select count(*) from public.group_trip_members m
      join public.group_trips g on g.id = m.trip_id
      where m.user_id = _uid and m.status in ('joined', 'invited', 'requested') and public._trip_open(g)),
    'onboarded', (select p.social_onboarded_at is not null from public.profiles p where p.id = _uid),
    'username', (select p.username from public.profiles p where p.id = _uid));
end
$function$;

-- ---------- 12) статусы заявок → поездки и лента ----------

-- Поездка повторяет статус своей главной заявки (и при смене админом);
-- участникам — trip_status. «Прошёл тур» в ленту — тому, чья заявка, и
-- участникам поездки.
create or replace function public._bookings_social()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  _g public.group_trips%rowtype;
  _st text;
  _m uuid;
  _a uuid;
  _r record;
begin
  if new.status is not distinct from old.status then
    return new;
  end if;
  -- Отклонённая или отменённая заявка больше никого не везёт. Кого везло
  -- «Дополнение к группе», узнают, что их место не подтверждено, — кроме случая,
  -- когда закрыта вся поездка: тогда придёт «Отклонена» или «Отменена».
  if new.status in ('rejected', 'cancelled') then
    for _r in
      select m.user_id, g.id as trip_id, g.host_id, g.tour_id
      from public.group_trip_members m
      join public.group_trips g on g.id = m.trip_id
      where m.covered_by = new.id and m.status = 'joined' and g.booking_id is distinct from new.id
        and not exists (select 1 from public.bookings mb
          where mb.id = g.booking_id and mb.status in ('rejected', 'cancelled'))
    loop
      perform public._social_notify(_r.user_id, 'trip_status', _r.host_id, _r.tour_id, _r.trip_id,
        jsonb_build_object('status', 'dropped'));
    end loop;
    update public.group_trip_members m set covered_by = null, updated_at = now() where m.covered_by = new.id;
  end if;
  -- Принятое дополнение: «Подтверждена» тем, кого оно везёт.
  if new.status = 'accepted' then
    for _r in
      select m.user_id, g.id as trip_id, g.host_id, g.tour_id
      from public.group_trip_members m
      join public.group_trips g on g.id = m.trip_id
      where m.covered_by = new.id and m.status = 'joined' and g.booking_id is distinct from new.id
    loop
      perform public._social_notify(_r.user_id, 'trip_status', _r.host_id, _r.tour_id, _r.trip_id,
        jsonb_build_object('status', 'accepted'));
    end loop;
  end if;
  -- Главная заявка поездки закрыта или тур проведён: её открытые дополнения
  -- отменяются (от имени собирающего), чтобы не висели у организатора и не
  -- мешали новой заявке. По id — тот же порядок блокировок, что у собирающего.
  if new.status in ('rejected', 'cancelled', 'completed') then
    for _a in
      select b.id from public.group_trips g
      join public.bookings b on b.group_trip_id = g.id and b.id <> new.id and b.status = 'new'
      where g.booking_id = new.id
      order by b.id
    loop
      perform public._change_booking_status(new.tourist_id, _a, 'cancelled',
        case when new.status = 'completed' then 'Тур уже проведён' else 'Главная заявка поездки закрыта' end);
    end loop;
  end if;
  for _g in select * from public.group_trips g where g.booking_id = new.id loop
    _st := case new.status when 'new' then 'requested' else new.status end;
    continue when _g.status is not distinct from _st;
    update public.group_trips g set status = _st, updated_at = now() where g.id = _g.id;
    if new.status in ('accepted', 'rejected', 'completed', 'cancelled') then
      -- «Подтверждена» — тем, кого везёт заявка; «Состоялась, оставьте отзыв» —
      -- тем, кто был в туре; «Отклонена», «Отменена» — всем в поездке.
      for _m in
        select m.user_id from public.group_trip_members m
        where m.trip_id = _g.id and m.status = 'joined' and m.user_id is distinct from new.tourist_id
          and case new.status
            when 'accepted' then public._member_covered(_g.id, m.user_id)
            when 'completed' then public._member_went(_g.id, m.user_id)
            else true end
      loop
        perform public._social_notify(_m, 'trip_status', _g.host_id, _g.tour_id, _g.id,
          jsonb_build_object('status', new.status));
      end loop;
    end if;
  end loop;

  if new.status = 'completed' then
    if new.tourist_id is not null and (new.group_trip_id is null or exists (
      select 1 from public.group_trips g where g.id = new.group_trip_id and g.booking_id = new.id)) then
      insert into public.social_events (actor_id, kind, tour_id, ref_id)
      values (new.tourist_id, 'completed', new.tour_id, new.id)
      on conflict (actor_id, kind, ref_id) where ref_id is not null do nothing;
    end if;
    insert into public.social_events (actor_id, kind, tour_id, ref_id)
    select m.user_id, 'completed', new.tour_id, g.id
    from public.group_trips g
    join public.group_trip_members m on m.trip_id = g.id and m.status = 'joined'
    where g.booking_id = new.id and m.user_id is distinct from new.tourist_id and m.user_id <> g.host_id
      and public._member_went(g.id, m.user_id)
    on conflict (actor_id, kind, ref_id) where ref_id is not null do nothing;
  end if;
  return new;
end
$function$;

drop trigger if exists bookings_social on public.bookings;
create trigger bookings_social after update of status on public.bookings
  for each row execute function public._bookings_social();

create or replace function public._reviews_social()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if new.status = 'published' and new.tourist_id is not null then
    insert into public.social_events (actor_id, kind, tour_id, ref_id)
    values (new.tourist_id, 'review', new.tour_id, new.id)
    on conflict (actor_id, kind, ref_id) where ref_id is not null do nothing;
  end if;
  return new;
end
$function$;

drop trigger if exists reviews_social on public.reviews;
create trigger reviews_social after insert on public.reviews
  for each row execute function public._reviews_social();

-- ---------- 13) Telegram: «Друзья и поездки» ----------

-- Сообщения о друзьях и поездках вместе — по правилам общей очереди
-- (telegram_notifications_claim / _mark, drizzle/migrations/0027_cc_telegram.sql):
-- зависшие 15 минут уходят на повтор, 5 попыток. Каждое отмечено 'social': true —
-- telegram-notify отмечает отправку через telegram_social_mark.
create or replace function public.telegram_social_claim(p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _site text;
  _batch jsonb;
begin
  update public.telegram_social_notifications set status = 'pending', locked_at = null
  where status = 'sending' and locked_at < now() - interval '15 minutes';

  select s.site_url into _site from public.telegram_settings s where s.id;
  with batch as (
    select m.id from public.telegram_social_notifications m
    where m.status = 'pending'
    order by m.created_at, m.id
    limit greatest(coalesce(p_limit, 20), 1)
    for update skip locked
  ), claimed as (
    update public.telegram_social_notifications m
    set status = 'sending', attempts = m.attempts + 1, locked_at = now()
    from batch
    where m.id = batch.id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'dedupe_key', c.dedupe_key,
      'chat_id', c.chat_id, 'lang', c.lang, 'user_id', c.user_id, 'data', c.data, 'site_url', _site,
      'social', true)
    order by c.created_at, c.id), '[]'::jsonb)
  into _batch
  from claimed c;
  return _batch;
end
$function$;

create or replace function public.telegram_social_mark(
  p_id uuid, p_ok boolean, p_error text default null, p_message_id bigint default null, p_final boolean default false)
returns void
language sql
security definer
set search_path = public
as $$
  update public.telegram_social_notifications set
    status = case when p_ok then 'sent' when p_final or attempts >= 5 then 'failed' else 'pending' end,
    sent_at = case when p_ok then now() end,
    last_error = case when p_ok then null else left(coalesce(p_error, 'error'), 500) end,
    telegram_message_id = coalesce(p_message_id, telegram_message_id),
    locked_at = null
  where id = p_id and status = 'sending'
$$;

-- telegram_set_notify (drizzle/migrations/0027_cc_telegram.sql): /stop в боте
-- выключает оба вида уведомлений; включают их обратно переключатели в профиле.
create or replace function public.telegram_set_notify(_telegram_id bigint, _enabled boolean)
returns void
language sql
security definer
set search_path = public
as $$
  update public.telegram_accounts set notify_bookings = _enabled, notify_social = _enabled where telegram_id = _telegram_id
$$;

-- my_telegram_status (supabase/migrations/20261105230000_cc_whatsapp_login.sql): плюс notify_social.
CREATE OR REPLACE FUNCTION public.my_telegram_status()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'linked', a.user_id is not null,
    'telegram_username', a.telegram_username,
    'bot_can_message', coalesce(a.bot_can_message, false),
    'bot_blocked', a.bot_blocked_at is not null,
    'notify_bookings', coalesce(a.notify_bookings, true),
    'notify_social', coalesce(a.notify_social, true),
    'notify_email', p.notify_email,
    'telegram_only_login', public.is_synthetic_email((select u.email::text from auth.users u where u.id = auth.uid()))
      and not exists (select 1 from public.whatsapp_accounts w where w.user_id = auth.uid()),
    'bot_username', (select s.bot_username from public.telegram_settings s where s.id)
  )
  from public.profiles p
  left join public.telegram_accounts a on a.user_id = p.id
  where p.id = auth.uid()
$function$;

-- «Друзья и поездки в Telegram» — рядом с переключателем заявок.
create or replace function public.set_telegram_social_notifications(enabled boolean)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
begin
  update public.telegram_accounts set notify_social = coalesce(enabled, true) where user_id = _uid;
  if not found then
    raise exception 'telegram_not_connected: Сначала подключите Telegram' using errcode = 'P0002', hint = 'telegram_not_connected';
  end if;
end
$function$;

-- ---------- 14) права ----------

-- Внутренние: только из других функций и триггеров.
do $$
declare
  _f text;
begin
  foreach _f in array array[
    'public._bishkek_today()',
    'public._are_friends(uuid, uuid)',
    'public._blocked_pair(uuid, uuid)',
    'public._friend_ids(uuid)',
    'public._vis_rank(text)',
    'public._stricter(text, text)',
    'public._section_visibility(uuid, text)',
    'public._item_visibility(uuid, text, uuid)',
    'public.can_see(uuid, uuid, text)',
    'public._person(uuid)',
    'public._social_tour(uuid, text)',
    'public._trip_taken(uuid)',
    'public._member_covered(uuid, uuid)',
    'public._member_went(uuid, uuid)',
    'public._trip_cover(uuid, uuid)',
    'public._rate_count(uuid, text, interval)',
    'public._social_notify(uuid, text, uuid, uuid, uuid, jsonb)',
    'public._friends_accepted(uuid, uuid)',
    'public._may_add(uuid, uuid)',
    'public._mutual_count(uuid, uuid)',
    'public._relation(uuid, uuid)',
    'public._privacy_json(uuid)',
    'public._tp_completed(uuid, uuid, boolean, text, integer, integer)',
    'public._tp_upcoming(uuid, uuid, boolean, text, integer, integer)',
    'public._open_hosted_trip(uuid, uuid)',
    'public._tp_wishlist(uuid, uuid, boolean, text, integer, integer)',
    'public._tp_reviews(uuid, text, integer, integer)',
    'public._tp_friends(uuid, uuid, integer, integer)',
    'public._create_booking(uuid, uuid, text, text, text, date, integer, text, uuid)',
    'public._trip_open(public.group_trips)',
    'public._trip_booked(public.group_trips)',
    'public._booking_group(uuid)',
    'public._trip_for_host(uuid, uuid)',
    'public._trip_seat_range(uuid)',
    'public._trip_join(public.group_trips, uuid)',
    'public._trip_members_json(public.group_trips, uuid)',
    'public._matches_today(uuid)',
    'public._tour_likes_social()',
    'public._event_visible(public.social_events, uuid)',
    'public._event_json(public.social_events, uuid, text)',
    'public._bookings_social()',
    'public._reviews_social()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', _f);
  end loop;
end $$;

-- Для RLS поездок: свой статус в поездке.
revoke all on function public._my_trip_status(uuid) from public, anon;
grant execute on function public._my_trip_status(uuid) to authenticated;

-- Сайт, только вошедший.
do $$
declare
  _f text;
begin
  foreach _f in array array[
    'public.send_friend_request(uuid)',
    'public.respond_friend_request(uuid, boolean)',
    'public.cancel_friend_request(uuid)',
    'public.remove_friend(uuid)',
    'public.block_user(uuid)',
    'public.unblock_user(uuid)',
    'public.my_friends(text)',
    'public.my_friend_requests()',
    'public.friend_suggestions(text)',
    'public.search_travellers(text)',
    'public.my_blocked_users()',
    'public.save_profile_privacy(text, text, text, text, text, text)',
    'public.complete_social_onboarding(text, text, text, text, text, text)',
    'public.set_item_visibility(text, uuid, text)',
    'public.save_my_profile(text, text, text, text, text, text, text)',
    'public.get_traveller_section(text, text, text, text)',
    'public.report_profile(text, text, text)',
    'public.staff_profile_reports(text)',
    'public.staff_resolve_profile_report(uuid)',
    'public.create_booking(uuid, text, text, text, date, integer, text)',
    'public.create_review(uuid, integer, text)',
    'public.create_group_trip(uuid, date, integer, text, uuid)',
    'public.update_group_trip(uuid, date, integer, text)',
    'public.invite_to_trip(uuid, uuid[])',
    'public.trip_link_join(text)',
    'public.want_to_join(uuid, text, uuid)',
    'public.respond_trip(uuid, boolean)',
    'public.set_trip_seats(uuid, integer)',
    'public.approve_trip_member(uuid, uuid, boolean)',
    'public.remove_trip_member(uuid, uuid)',
    'public.leave_trip(uuid)',
    'public.send_trip_booking(uuid, text, text, text, text)',
    'public.cancel_group_trip(uuid, text)',
    'public.my_group_trips(text)',
    'public.organizer_group_bookings(uuid[])',
    'public.toggle_go_with(uuid, uuid)',
    'public.my_wish_matches(uuid)',
    'public.friends_wanting(uuid[])',
    'public.friends_feed(text, text)',
    'public.home_social_strip(text)',
    'public.my_notifications(text, text)',
    'public.mark_notifications_read(uuid[])',
    'public.social_badge_counts()',
    'public.my_telegram_status()',
    'public.set_telegram_social_notifications(boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon', _f);
    execute format('grant execute on function %s to authenticated', _f);
  end loop;
end $$;

-- Публичные: профиль путешественника и страница поездки (и гостю).
revoke all on function public.get_traveller_profile(text, text, boolean) from public;
grant execute on function public.get_traveller_profile(text, text, boolean) to anon, authenticated;
revoke all on function public.get_group_trip(text, text) from public;
grant execute on function public.get_group_trip(text, text) to anon, authenticated;

-- Только функции на сервере (service role).
revoke all on function public.telegram_social_claim(integer) from public, anon, authenticated;
grant execute on function public.telegram_social_claim(integer) to service_role;
revoke all on function public.telegram_social_mark(uuid, boolean, text, bigint, boolean) from public, anon, authenticated;
grant execute on function public.telegram_social_mark(uuid, boolean, text, bigint, boolean) to service_role;
revoke all on function public.telegram_set_notify(bigint, boolean) from public, anon, authenticated;
grant execute on function public.telegram_set_notify(bigint, boolean) to service_role;
