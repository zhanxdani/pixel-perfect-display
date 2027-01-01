-- Удаление аккаунта: личное уходит, кто бы ни удалял (docs/account-deletion.md,
-- аудит HA-0117).
--
--   1. Имя, телефон, почту и комментарий из заявок на туры и в магазины стирала
--      функция delete_own_account(). Когда аккаунт удаляла команда — по письму,
--      «delete from auth.users», — они оставались в bookings, booking_emails и
--      shop_requests, а магазин — на витрине, с телефоном и адресом. Теперь это
--      делает триггер на удаление профиля, как у жилья и очередей сообщений.
--   2. Перед удалением командой никто не проверяет открытых заявок. Они
--      закрываются, и второй стороне об этом пишут — как гостям ушедшего
--      владельца жилья (HA-0112). Заявки самого гостя на жильё — тоже здесь.
--   3. Кто собирал поездку с друзьями и отправил по ней заявку, не мог удалить
--      аккаунт и сам: заявку меняли и тут же каскадом стирали поездку, на
--      которую она ссылается, — база отвечала ошибкой внешнего ключа.
--
-- Разовой чистки нет: 01.01.2027 на рабочей базе не было ни одной заявки,
-- оставшейся без аккаунта.

create or replace function public._profiles_forget_requests()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  _today date := public._hotel_today();
  _organizer uuid := (select o.id from public.organizer_profiles o where o.user_id = old.id);
  _shop uuid := (select s.id from public.shop_sellers s where s.user_id = old.id);
  _trip public.group_trips;
  _member uuid;
  _stay public.hotel_requests;
  _request uuid;
begin
  -- Сначала заявки, потом поездки: в этом порядке их берут send_trip_booking и
  -- cancel_group_trip.
  perform 1 from public.bookings b
  where b.tourist_id = old.id or b.group_trip_id in (select g.id from public.group_trips g where g.host_id = old.id)
  order by b.id for update;

  -- Организатор. Заявки уходят вместе с турами, а с заявками и сообщения о них:
  -- туристу было бы не узнать, что поездки не будет. Поэтому открытые закрывают
  -- до удаления — сам организатор или команда.
  if exists (
    select 1 from public.bookings b join public.tours t on t.id = b.tour_id
    where t.organizer_id = _organizer and b.status in ('new', 'accepted')
  ) then
    raise exception 'organizer_open_bookings: Сначала закройте открытые заявки на туры этого организатора: туристы узнают об отмене'
      using errcode = '42501', hint = 'organizer_open_bookings';
  end if;
  delete from public.bookings b
  where b.tour_id in (select t.id from public.tours t where t.organizer_id = _organizer);

  -- Поездки, которые человек собирал, ушли бы каскадом и так — но позже, чем
  -- изменятся его заявки, а изменённая заявка не может ссылаться на стёртую поездку.
  -- Кого он звал, узнают: «Поездка отменена», без его имени и без ссылки на поездку.
  for _trip in
    select g.* from public.group_trips g
    where g.host_id = old.id and g.status in ('gathering', 'requested', 'accepted') and g.desired_date > _today
    order by g.id
  loop
    for _member in
      select m.user_id from public.group_trip_members m
      where m.trip_id = _trip.id and m.status in ('joined', 'invited', 'requested') and m.user_id <> old.id
    loop
      perform public._social_notify(_member, 'trip_status', null, _trip.tour_id, null, '{"status": "cancelled"}'::jsonb);
    end loop;
  end loop;
  delete from public.group_trips g where g.host_id = old.id;

  -- Заявки на туры остаются организатору без человека. Сначала имя, потом
  -- отмена: письмо о ней пишется с уже изменённой заявки.
  delete from public.booking_emails e
  where e.booking_id in (select b.id from public.bookings b where b.tourist_id = old.id);
  update public.bookings b
  set contact_name = 'Аккаунт удалён', contact_phone = '', contact_email = null, comment = null
  where b.tourist_id = old.id;
  -- Подтверждённую, день которой настал, отмечает организатор: тур мог состояться.
  update public.bookings b
  set status = 'cancelled', status_changed_at = now(),
      cancel_reason = case p.preferred_language
        when 'en' then 'The traveller''s account was deleted.'
        when 'ky' then 'Саякатчынын аккаунту өчүрүлдү.'
        else 'Аккаунт туриста удалён.' end
  from public.tours t
  join public.organizer_profiles o on o.id = t.organizer_id
  join public.profiles p on p.id = o.user_id
  where t.id = b.tour_id and b.tourist_id = old.id
    and (b.status = 'new' or (b.status = 'accepted' and b.desired_date > _today));

  -- Заявки в магазины — так же. Начавшийся прокат закрывает магазин: вещь уже
  -- могли выдать. Ссылка на собственный тур уходит сейчас, как и поездка выше.
  update public.shop_requests r
  set name = 'Аккаунт удалён', phone = '', comment = null,
      tour_id = (select t.id from public.tours t where t.id = r.tour_id and t.organizer_id is distinct from _organizer),
      status = case when r.status = 'new' or (r.status = 'accepted' and (r.date_from is null or r.date_from > _today))
        then 'cancelled' else r.status end
  where r.user_id = old.id;

  -- Заявки гостя на жильё: имя в них уже стёр profiles_forget_hotels. Места
  -- свободны, владелец узнаёт. Кто уже заехал, остаётся до выезда.
  for _stay in
    select r.* from public.hotel_requests r
    where r.user_id = old.id and r.status in ('new', 'accepted') and r.check_in > _today
    order by r.id for update
  loop
    update public.hotel_requests r set status = 'cancelled', cancelled_by = 'guest', status_at = now() where r.id = _stay.id;
    perform public._hotel_host_notify((select h.host_id from public.hotels h where h.id = _stay.hotel_id),
      'hotel_request_cancelled', 'hotel_req:' || _stay.id || ':cancelled',
      public._hotel_request_data(_stay, 'ru') || jsonb_build_object('name', 'Гость (аккаунт удалён)', 'was', _stay.status));
  end loop;

  -- Магазин человека: с витрины и без его контактов, отвечать в нём некому.
  update public.shop_sellers s
  set is_active = false, phone = null, whatsapp = null, address = null, hours = null, telegram_chat_id = null, updated_at = now()
  where s.id = _shop;
  for _request in
    update public.shop_requests r
    set status = 'rejected', updated_at = now(),
        seller_note = case r.lang
          when 'en' then 'The shop is no longer on Tourricon.'
          when 'ky' then 'Дүкөн мындан ары Tourricon''до иштебейт.'
          else 'Магазин больше не работает на Tourricon.' end
    where r.seller_id = _shop
      and (r.status = 'new' or (r.status = 'accepted' and (r.date_from is null or r.date_from > _today)))
    returning r.id
  loop
    perform public.shop_request_notify(_request, 'shop_request_status');
  end loop;
  -- В прежних сообщениях покупателям его контакты тоже есть.
  update public.telegram_shop_notifications n
  set data = n.data - array['address', 'hours', 'whatsapp']
  where n.kind = 'shop_request_status' and n.request_id in (select r.id from public.shop_requests r where r.seller_id = _shop);
  return old;
end
$function$;
revoke all on function public._profiles_forget_requests() from public, anon, authenticated;

-- Имя важно, триггеры идут по алфавиту: profiles_forget_hotels и
-- profiles_forget_queues — раньше. Второй ищет сообщения друзьям с именем
-- человека по поездкам, которые стираются здесь.
drop trigger if exists profiles_forget_requests on public.profiles;
create trigger profiles_forget_requests before delete on public.profiles
  for each row execute function public._profiles_forget_requests();

-- Тело — из 20261223040000_cc_hotels.sql. Проверки те же; то, что стиралось
-- здесь после них, теперь стирает триггер выше.
create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _organizer_id uuid;
  _today date := public._hotel_today();
begin
  if exists (select 1 from public.profiles p where p.id = _uid and p.is_admin) then
    raise exception 'admin_account_delete: Аккаунт администратора здесь удалить нельзя'
      using errcode = '42501', hint = 'admin';
  end if;

  -- The account's hotels and requests stay as they are until it is gone: no new
  -- request comes between the checks and the deletion. The order is that of the
  -- whole section: hotel, unit, request.
  perform pg_advisory_xact_lock(hashtextextended('hotel-request:' || _uid, 0));
  perform 1 from public.hotels h
  where h.host_id = (select s.id from public.hotel_hosts s where s.user_id = _uid) order by h.id for update;
  perform 1 from public.hotel_units u
  where u.hotel_id in (select h.id from public.hotels h join public.hotel_hosts s on s.id = h.host_id where s.user_id = _uid)
  order by u.id for update;
  perform 1 from public.hotel_requests r where r.user_id = _uid order by r.id for update;

  -- Nobody is left waiting: open requests block the deletion.
  select o.id into _organizer_id from public.organizer_profiles o where o.user_id = _uid;
  if _organizer_id is not null and exists (
    select 1 from public.bookings b
    join public.tours t on t.id = b.tour_id
    where t.organizer_id = _organizer_id and b.status in ('new', 'accepted')
  ) then
    raise exception 'organizer_open_bookings: Сначала закройте открытые заявки на ваши туры: ответьте на новые и завершите или отмените подтверждённые'
      using errcode = '42501', hint = 'organizer_open_bookings';
  end if;
  if exists (
    select 1 from public.shop_requests r
    join public.shop_sellers s on s.id = r.seller_id
    where s.user_id = _uid and r.status in ('new', 'accepted')
  ) then
    raise exception 'seller_open_requests: Сначала закройте открытые заявки в вашем магазине: ответьте на новые и отметьте выданные'
      using errcode = '42501', hint = 'seller_open_requests';
  end if;
  if exists (
    select 1 from public.hotel_requests r
    join public.hotels h on h.id = r.hotel_id
    join public.hotel_hosts s on s.id = h.host_id
    where s.user_id = _uid
      and ((r.status = 'new' and r.check_in > _today) or (r.status = 'accepted' and r.check_out > _today))
  ) then
    raise exception 'hotel_host_open_requests: Сначала закройте заявки на ваше жильё: ответьте на новые, а принятые отмените или дождитесь выезда гостей'
      using errcode = '42501', hint = 'hotel_host_open_requests';
  end if;
  if exists (
    select 1 from public.bookings b where b.tourist_id = _uid and b.status in ('new', 'accepted')
  ) then
    raise exception 'tourist_open_bookings: Сначала отмените открытые заявки на туры — они в «Моих заявках»'
      using errcode = '42501', hint = 'tourist_open_bookings';
  end if;
  if exists (
    select 1 from public.shop_requests r where r.user_id = _uid and r.status in ('new', 'accepted')
  ) then
    raise exception 'shop_open_requests: Сначала закройте заявки в магазинах: новую можно отменить в «Моих заявках», о подтверждённой напишите в магазин'
      using errcode = '42501', hint = 'shop_open_requests';
  end if;
  if exists (
    select 1 from public.hotel_requests r where r.user_id = _uid
      and ((r.status = 'new' and r.check_in > _today) or (r.status = 'accepted' and r.check_out > _today))
  ) then
    raise exception 'hotel_open_requests: Сначала отмените заявки на жильё в «Моих заявках»; если вы уже заехали — дождитесь дня выезда'
      using errcode = '42501', hint = 'hotel_open_requests';
  end if;

  -- What is left loses the person in the triggers «profiles_forget…».
  delete from auth.users where id = _uid;
end
$function$;

revoke all on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;

insert into public.cc_migration_marks(name) values ('20270101120000_cc_account_erasure') on conflict do nothing;
