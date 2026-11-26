-- Deleting an account does what /delete-account and the Privacy Policy say
-- (docs/account-deletion.md; health audit HA-0002, HA-0004).
--
-- delete_own_account() (20261101140000_cc_launch_hardening.sql) was written
-- before the shop and the departures and knew one rule: an organizer with
-- open requests on their tours stays. Everything added since was left to the
-- foreign keys, and they disagreed with the page:
--
--   * a traveller's requests for tours stayed with the name, phone and email
--     (the page: «closed requests are deleted»);
--   * requests to shops were deleted by cascade and took the reviews with
--     them, so a shop lost its rating (the page: «reviews may stay»);
--   * an open request on a departure went on holding its seats for nobody;
--   * a shop's account left with accepted requests open, and the shop stayed
--     on the storefront with no one to answer.
--
-- The owner's decision (26.11.2026): nobody is left waiting, and what stays is
-- without the person.
--
--   1. Open requests block the deletion, each with its own message:
--      the traveller's requests for tours (new, accepted), the traveller's
--      requests to shops (new, accepted), the requests in the account's own
--      shop (new, accepted) — next to the organizer's rule, which stays.
--   2. What is closed stays without the person: «Аккаунт удалён» for the
--      name, no phone, no email, no comment — in the requests for tours and
--      in the requests to shops. Emails queued for those requests go. The
--      numbers, the dates and the status stay: they are the organizer's and
--      the shop's history, and a review keeps hanging on its request.
--   3. shop_requests.user_id: «set null» instead of «cascade» (and nullable),
--      so a request and its review outlive the account — as bookings.tourist_id
--      and shop_reviews.user_id already do.
--   4. The account's shop is switched off: nobody is left to answer for it.
--      The staff see it in the panel without an account and decide.
--
-- Running this again changes nothing.

alter table public.shop_requests alter column user_id drop not null;
alter table public.shop_requests drop constraint if exists shop_requests_user_id_fkey;
alter table public.shop_requests add constraint shop_requests_user_id_fkey
  foreign key (user_id) references public.profiles (id) on delete set null;

create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _organizer_id uuid;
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

  -- The account's shop: off the storefront, nobody is left to answer.
  update public.shop_sellers s set is_active = false where s.user_id = _uid and s.is_active;

  delete from auth.users where id = _uid;
end
$function$;

revoke all on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;
