-- The answer to someone without a shop no longer sends them to the closed form
-- (docs/shop.md, «Как магазин появляется»; health audit HA-0018).
--
-- shop_my_seller() answered «Только для магазинов. Подайте заявку «Стать
-- продавцом»», but the form is closed (20261121100000_cc_shop_staff_only.sql):
-- a shop writes to us and the staff make it. Only the text changes; the code
-- (shop_seller_only), the hint and everything else stay.
--
-- Replaced, from its definition in 20261120100000_cc_shop_sellers.sql (kept
-- there for a rollback): shop_my_seller(boolean). Running this again changes
-- nothing.

create or replace function public.shop_my_seller(_write boolean default false)
returns public.shop_sellers
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _s public.shop_sellers;
begin
  select * into _s from public.shop_sellers s where s.user_id = _uid;
  if not found then
    raise exception 'shop_seller_only: Только для магазинов. Чтобы открыть магазин, напишите нам'
      using errcode = '42501', hint = 'seller_only';
  end if;
  if _write and not _s.is_active then
    raise exception 'shop_seller_inactive: Магазин выключен. Напишите нам, чтобы включить его снова'
      using errcode = '42501', hint = 'seller_inactive';
  end if;
  return _s;
end
$$;

revoke all on function public.shop_my_seller(boolean) from public, anon, authenticated;
