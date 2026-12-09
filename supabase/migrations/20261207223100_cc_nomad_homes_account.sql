-- «Дом кочевника» (docs/nomad-homes.md): удаление аккаунта и сообщения
-- Telegram. Отдельно от 20261207223000_cc_nomad_homes.sql: тесты, что
-- применяют прежние delete_own_account() и список видов очереди магазина
-- снова, применяют и этот файл — он короткий.
--
--   1. delete_own_account() (20261126180000_cc_account_deletion.sql) знает
--      дома: открытые заявки держат аккаунт — у хозяина новые и принятые, по
--      которым гость ещё не выехал; у гостя — новые и принятые до выезда.
--      Закрытые заявки гостя остаются без человека («Аккаунт удалён», без
--      телефона и комментария); дома хозяина уходят каскадом вместе с
--      заявками и отзывами — как туры организатора.
--   2. Виды сообщений очереди магазина (telegram_shop_notifications): к ним
--      добавлены сообщения домов. Шаблоны — supabase/functions/telegram-notify/homes.ts.
--
-- Повторный запуск ничего не меняет.

alter table public.telegram_shop_notifications drop constraint if exists telegram_shop_notifications_kind_check;
alter table public.telegram_shop_notifications add constraint telegram_shop_notifications_kind_check
  check (kind in ('shop_request_new', 'shop_request_status', 'shop_application_result', 'shop_item_reviewed',
    'shop_review_new', 'shop_application_new', 'shop_item_purge_soon', 'shop_deleted', 'shop_purge_soon',
    'home_application_new', 'home_application_result', 'home_reviewed', 'home_request_new',
    'home_request_status', 'home_request_cancelled', 'home_review_new'));

create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _organizer_id uuid;
  _today date := (now() at time zone 'Asia/Bishkek')::date;
begin
  if exists (select 1 from public.profiles p where p.id = _uid and p.is_admin) then
    raise exception 'admin_account_delete: Аккаунт администратора здесь удалить нельзя'
      using errcode = '42501', hint = 'admin';
  end if;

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
  if _organizer_id is not null and exists (
    select 1 from public.nomad_home_requests r
    join public.nomad_homes h on h.id = r.home_id
    where h.organizer_id = _organizer_id
      and (r.status = 'new' or (r.status = 'accepted' and r.check_out > _today))
  ) then
    raise exception 'host_open_home_requests: Сначала закройте заявки на ваши дома: ответьте на новые, а принятые отмените или дождитесь выезда гостей'
      using errcode = '42501', hint = 'host_open_home_requests';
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
    select 1 from public.nomad_home_requests r
    where r.user_id = _uid and (r.status = 'new' or (r.status = 'accepted' and r.check_out > _today))
  ) then
    raise exception 'home_open_requests: Сначала отмените заявки на дома кочевника — они в «Моих заявках»'
      using errcode = '42501', hint = 'home_open_requests';
  end if;

  if _organizer_id is not null then
    -- Closed requests go with the tours (bookings.tour_id is «on delete restrict»);
    -- their reviews follow by cascade.
    delete from public.bookings b
    where b.tour_id in (select t.id from public.tours t where t.organizer_id = _organizer_id);
  end if;

  -- The traveller's closed requests stay without the person.
  delete from public.booking_emails e
  where e.booking_id in (select b.id from public.bookings b where b.tourist_id = _uid);
  update public.bookings b
  set contact_name = 'Аккаунт удалён', contact_phone = '', contact_email = null, comment = null
  where b.tourist_id = _uid;
  update public.shop_requests r
  set name = 'Аккаунт удалён', phone = '', comment = null
  where r.user_id = _uid;
  update public.nomad_home_requests r
  set name = 'Аккаунт удалён', phone = '', comment = null
  where r.user_id = _uid;

  -- The account's shop: off the storefront, nobody is left to answer.
  update public.shop_sellers s set is_active = false where s.user_id = _uid and s.is_active;

  delete from auth.users where id = _uid;
end
$function$;

revoke all on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;

insert into public.cc_migration_marks(name) values ('20261207223100_cc_nomad_homes_account') on conflict do nothing;
