-- «Другая дата» на день выезда — это запись на выезд (docs/departures.md,
-- «Места»; health audit HA-0015).
--
-- Турист, которому выезд ответил «мест нет», выбирал в календаре «Другой
-- даты» тот же день и отправлял обычную заявку без выезда: организатор
-- получал заявку на проданный день, а кабинет её не считал.
--
-- Теперь заявка группового тура на дату его действующего выезда (не
-- отменённого) сама становится заявкой на этот выезд:
--
--   * запись открыта — заявка получает выезд, и места проверяет триггер
--     bookings_departure_seats (20261126140000_cc_departure_seats.sql) под
--     блокировкой строки выезда: не помещаются — departure_full или
--     departure_not_enough_seats, как у book_departure;
--   * организатор закрыл запись — departure_closed, как у book_departure.
--
-- Так же — поездка с друзьями на свою дату: её первая заявка получает выезд,
-- дополнения к ней следуют за первой (триггер мест). Заявки, которые уже
-- есть, не меняются.
--
-- Заменяется одна функция 20261126100000_cc_tour_departures.sql (прежний текст
-- там, для отката): _bookings_departure(). Триггер bookings_departure срабатывает
-- раньше bookings_departure_seats (по имени), поэтому выезд в строке уже есть,
-- когда считаются места. Повторный запуск ничего не меняет.

create or replace function public._bookings_departure()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  _setting text := nullif(current_setting('tourricon.departure', true), '');
  _d public.tour_departures%rowtype;
begin
  if new.departure_id is null and _setting is not null then
    new.departure_id := _setting::uuid;
  end if;

  -- «Другая дата» на день выезда этого тура — запись на выезд.
  if new.departure_id is null then
    select d.* into _d
    from public.tour_departures d
    join public.tours t on t.id = d.tour_id and t.format = 'group'
    where d.tour_id = new.tour_id and d.starts_on = new.desired_date and d.status <> 'cancelled';
    if found then
      if _d.status = 'closed' then
        raise exception 'departure_closed: Организатор закрыл запись на этот выезд'
          using errcode = '22023', hint = 'departure_closed';
      end if;
      new.departure_id := _d.id;
    end if;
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

revoke all on function public._bookings_departure() from public, anon, authenticated;
