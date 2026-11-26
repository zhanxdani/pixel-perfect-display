-- A departure never holds more people than it has seats — whichever way the
-- people get into a booking (docs/departures.md, «Места»; health audit HA-0001).
--
-- 20261126100000_cc_tour_departures.sql counts the seats in one place only:
-- book_departure. «Поехать с друзьями» (20261106120000_cc_social.sql,
-- send_trip_booking) changes a booking after that:
--
--   * a new booking on a departure: the friends are added to its people —
--     2 seats, 3 people;
--   * an accepted one: the friends go into a second booking («Дополнение к
--     группе») with the departure's date and no departure, so the cabinet
--     did not count them and cancelling the departure did not cancel them.
--
-- The rule now lives on the table, in one trigger, and send_trip_booking stays
-- as it is:
--
--   * a booking of a trip that began from a booking on a departure belongs to
--     the same departure;
--   * a booking that starts to hold seats of a departure, or more of them
--     (inserted, more people, moved to another departure), fits into the
--     seats left — under the lock on the departure's row that book_departure
--     takes, so two writers cannot both take the last seat.
--
-- The errors are book_departure's own (departure_full,
-- departure_not_enough_seats): the site already has their texts in three
-- languages. Fewer people, a rejection, a cancellation are never refused.
-- Bookings that are over the seats already stay as they are: the organizer
-- sees «занято 3 из 2» in the cabinet and decides.
--
-- One function of 20261126100000 is replaced (its earlier definition is there,
-- for a rollback): organizer_cancel_departure. With the additions on the
-- departure, closing the trip's first booking closes its addition too (the
-- trip does that), and the loop then met a booking that was closed already
-- and stopped with «booking_transition_not_allowed». It now looks at each
-- booking again before closing it.
--
-- Running this again changes nothing.

create or replace function public._bookings_departure_seats()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  _seats integer;
  _others integer;
  _held integer := 0;
  _left integer;
begin
  if tg_op = 'INSERT' then
    -- «Дополнение к группе»: the trip's first booking is on a departure.
    if new.departure_id is null and new.group_trip_id is not null then
      select b.departure_id into new.departure_id
      from public.group_trips g
      join public.bookings b on b.id = g.booking_id
      where g.id = new.group_trip_id and b.departure_id is not null
        and b.status in ('new', 'accepted');
    end if;
  elsif old.departure_id is not distinct from new.departure_id
    and old.status in ('new', 'accepted', 'completed') then
    -- The seats this booking holds already are its own.
    _held := old.participants_count;
  end if;

  if new.departure_id is null or new.status not in ('new', 'accepted', 'completed')
    or new.participants_count <= _held then
    return new;
  end if;

  select d.seats into _seats from public.tour_departures d where d.id = new.departure_id for update;
  select coalesce(sum(b.participants_count), 0)::int into _others
  from public.bookings b
  where b.departure_id = new.departure_id and b.status in ('new', 'accepted', 'completed')
    and b.id <> new.id;
  _left := _seats - _others - _held;
  if new.participants_count - _held > _left then
    if _left <= 0 then
      raise exception 'departure_full: На этот выезд мест нет'
        using errcode = '22023', hint = 'departure_full';
    end if;
    raise exception 'departure_not_enough_seats: Осталось мест: %', _left
      using errcode = '22023', hint = 'departure_not_enough_seats';
  end if;
  return new;
end
$function$;

-- After bookings_departure (triggers of one kind fire by name): the departure
-- from book_departure is in the row by now.
drop trigger if exists bookings_departure_seats on public.bookings;
create trigger bookings_departure_seats
  before insert or update of participants_count, departure_id, status on public.bookings
  for each row execute function public._bookings_departure_seats();

revoke all on function public._bookings_departure_seats() from public, anon, authenticated;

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
  _status text;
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
    select b.id from public.bookings b
    where b.departure_id = _d.id and b.status in ('new', 'accepted')
    order by b.created_at
  loop
    -- Заявку могла закрыть предыдущая: дополнение к группе закрывается
    -- вместе с первой заявкой поездки с друзьями.
    select b.status into _status from public.bookings b where b.id = _b.id for update;
    if _status in ('new', 'accepted') then
      perform public._change_booking_status(_uid, _b.id,
        case when _status = 'new' then 'rejected' else 'cancelled' end, _reason);
    end if;
    _n := _n + 1;
  end loop;
  delete from public.departure_waitlist w where w.departure_id = _d.id;
  return _n;
end
$function$;

revoke all on function public.organizer_cancel_departure(uuid, text) from public, anon;
grant execute on function public.organizer_cancel_departure(uuid, text) to authenticated;
