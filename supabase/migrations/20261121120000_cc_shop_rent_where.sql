-- «Магазин для туристов» (docs/shop.md, «Прокат выключен»): the switch «Прокат
-- на сайте» answered «UPDATE requires a WHERE clause». The live database
-- runs pg-safeupdate for requests of the site, and staff_set_shop_rent touched
-- every thing with an UPDATE that had no WHERE. The same function with
-- «where true»; nothing else changes. Running this again changes nothing.

create or replace function public.staff_set_shop_rent(p_scope text, p_id uuid, p_on boolean)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _on boolean := coalesce(p_on, true);
  _n integer := 0;
begin
  if p_scope = 'item' then
    update public.shop_items set rent_blocked = not _on, updated_at = now()
    where id = p_id and rent_blocked is distinct from (not _on);
    get diagnostics _n = row_count;
    if _n = 0 and not exists (select 1 from public.shop_items where id = p_id) then
      raise exception 'shop_item_not_found: Вещь не найдена' using errcode = 'P0002', hint = 'not_found';
    end if;
    perform public.log_admin_action('shop.item.rent', 'shop_item', p_id, null, jsonb_build_object('rent', _on));
  elsif p_scope = 'seller' then
    update public.shop_sellers set rent_allowed = _on, updated_at = now() where id = p_id;
    if not found then
      raise exception 'shop_seller_not_found: Магазин не найден' using errcode = 'P0002', hint = 'not_found';
    end if;
    -- The gate looks at every thing of the shop again.
    update public.shop_items set updated_at = now() where seller_id = p_id;
    get diagnostics _n = row_count;
    perform public.log_admin_action('shop.seller.rent', 'shop_seller', p_id, null, jsonb_build_object('rent', _on));
  elsif p_scope = 'site' then
    insert into public.site_flags (key, is_on, updated_by, updated_at) values ('shop_rent', _on, _uid, now())
    on conflict (key) do update set is_on = excluded.is_on, updated_by = excluded.updated_by, updated_at = now();
    -- «where true»: the database refuses an UPDATE without WHERE (pg-safeupdate).
    update public.shop_items set updated_at = now() where true;
    get diagnostics _n = row_count;
  else
    raise exception 'shop_invalid_data: Нет данных' using errcode = '22023', hint = 'invalid_data';
  end if;
  return _n;
end
$$;

revoke all on function public.staff_set_shop_rent(text, uuid, boolean) from public, anon;
grant execute on function public.staff_set_shop_rent(text, uuid, boolean) to authenticated;
