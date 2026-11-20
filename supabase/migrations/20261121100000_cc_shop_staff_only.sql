-- «Магазин для туристов» (docs/shop.md): shops are made by the staff only, and
-- the staff switch rent off.
--
--   * Nobody becomes a shop by themselves any more: submit_shop_seller_application
--     is closed to everyone. A shop writes to us with its @nickname and an
--     administrator or a moderator makes it in /admin/shop (admin_save_shop_seller,
--     the «account» field). The applications that exist stay where they are.
--   * Rent is switched off in three places, each by the staff:
--       a thing   — shop_items.rent_blocked;
--       a shop    — shop_sellers.rent_allowed = false;
--       the site  — the flag «shop_rent» of site_flags.
--     While rent is off for a thing, its rent price and deposit are kept aside
--     (rent_price_saved, rent_deposit_saved) and rent_price_day is null, so
--     every function that reads a thing — cards, the page, the search, a
--     request — sees a thing that is only for sale, and none of them changes.
--     A thing with nothing but a rent price leaves the site (is_active = false,
--     rent_hidden = true) and comes back by itself when rent is on again. A
--     rent price a shop saves meanwhile is kept aside too.
--   * site_flags — a few yes/no switches of the site everyone may read:
--     «shop_rent» and «investors_link» (the «Инвесторам» link of the footer,
--     for administrators).
--
-- Only adds: no existing function is replaced. Running this again changes nothing.

-- ---------- site flags ----------
create table if not exists public.site_flags (
  key text primary key constraint site_flags_key_check check (key in ('shop_rent', 'investors_link')),
  is_on boolean not null default true,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.site_flags enable row level security;
revoke all on public.site_flags from public, anon, authenticated;
insert into public.site_flags (key) values ('shop_rent'), ('investors_link') on conflict (key) do nothing;

-- A flag nobody has set is on.
create or replace function public.site_flag(p_key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select f.is_on from public.site_flags f where f.key = p_key), true)
$$;

-- {"shop_rent": true, "investors_link": true}: for every visitor.
create or replace function public.get_site_flags()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'shop_rent', public.site_flag('shop_rent'),
    'investors_link', public.site_flag('investors_link'))
$$;

-- ---------- rent: the columns ----------
alter table public.shop_sellers
  add column if not exists rent_allowed boolean not null default true;
alter table public.shop_items
  add column if not exists rent_blocked boolean not null default false,
  add column if not exists rent_price_saved integer,
  add column if not exists rent_deposit_saved integer,
  -- The thing left the site because rent was its only price.
  add column if not exists rent_hidden boolean not null default false;

-- A thing keeps a price: one it shows or the rent price kept aside.
alter table public.shop_items drop constraint if exists shop_items_price_check;
alter table public.shop_items add constraint shop_items_price_check
  check (rent_price_day is not null or sale_price is not null or rent_price_saved is not null);
-- On the site — only a thing with a price to show.
alter table public.shop_items drop constraint if exists shop_items_shown_price_check;
alter table public.shop_items add constraint shop_items_shown_price_check
  check (not is_active or rent_price_day is not null or sale_price is not null);

-- Is rent off for this thing: by the thing, by its shop or for the whole site.
create or replace function public.shop_rent_off(p_item_blocked boolean, p_seller_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(p_item_blocked, false)
    or not coalesce((select s.rent_allowed from public.shop_sellers s where s.id = p_seller_id), true)
    or not public.site_flag('shop_rent')
$$;

-- Every write of a thing passes here: the rent price goes aside or comes back.
create or replace function public.shop_items_rent_gate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.shop_rent_off(new.rent_blocked, new.seller_id) then
    if new.rent_price_day is not null then
      new.rent_price_saved := new.rent_price_day;
      new.rent_deposit_saved := new.rent_deposit;
      new.rent_price_day := null;
      new.rent_deposit := null;
    end if;
    if new.sale_price is null and new.is_active then
      new.is_active := false;
      new.rent_hidden := true;
    end if;
  else
    if new.rent_price_saved is not null then
      if new.rent_price_day is null then
        new.rent_price_day := new.rent_price_saved;
        new.rent_deposit := coalesce(new.rent_deposit, new.rent_deposit_saved);
      end if;
      new.rent_price_saved := null;
      new.rent_deposit_saved := null;
    end if;
    if new.rent_hidden then
      if new.status = 'published' and (new.rent_price_day is not null or new.sale_price is not null) then
        new.is_active := true;
      end if;
      new.rent_hidden := false;
    end if;
  end if;
  return new;
end
$$;

drop trigger if exists shop_items_rent_gate on public.shop_items;
create trigger shop_items_rent_gate before insert or update on public.shop_items
  for each row execute function public.shop_items_rent_gate();

-- ---------- the staff's switches ----------
-- p_scope 'item' or 'seller' with p_id, or 'site'. p_on false switches rent off.
-- Returns how many things changed what they show.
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
    update public.shop_items set updated_at = now();
    get diagnostics _n = row_count;
  else
    raise exception 'shop_invalid_data: Нет данных' using errcode = '22023', hint = 'invalid_data';
  end if;
  return _n;
end
$$;

-- The «Инвесторам» link of the footer: administrators only.
create or replace function public.admin_set_investors_link(p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _on boolean := coalesce(p_on, true);
begin
  insert into public.site_flags (key, is_on, updated_by, updated_at) values ('investors_link', _on, _uid, now())
  on conflict (key) do update set is_on = excluded.is_on, updated_by = excluded.updated_by, updated_at = now();
  return _on;
end
$$;

-- ---------- nobody becomes a shop by themselves ----------
revoke all on function public.submit_shop_seller_application(jsonb) from public, anon, authenticated;

-- ---------- rights ----------
revoke all on function public.site_flag(text) from public, anon, authenticated;
revoke all on function public.shop_rent_off(boolean, uuid) from public, anon, authenticated;
revoke all on function public.shop_items_rent_gate() from public, anon, authenticated;
revoke all on function public.get_site_flags() from public;
grant execute on function public.get_site_flags() to anon, authenticated, service_role;
revoke all on function public.staff_set_shop_rent(text, uuid, boolean) from public, anon;
grant execute on function public.staff_set_shop_rent(text, uuid, boolean) to authenticated;
revoke all on function public.admin_set_investors_link(boolean) from public, anon;
grant execute on function public.admin_set_investors_link(boolean) to authenticated;
