-- Two more yes/no switches of the site (docs/shop.md «Скрыть раздел»,
-- docs/agents-demo.md «Выключатель»), kept in site_flags next to «shop_rent»
-- and «investors_link» (20261121100000_cc_shop_staff_only.sql):
--
--   * shop          — «Всё для туристов» for visitors. Off: no links to the
--                     section, its pages say it is closed for now and are
--                     noindex, the shop's sitemap is empty. The staff keep
--                     seeing it, to fix things there.
--   * agents_credit — «Дирижёр … и оркестр AI-Agents» at the bottom of every
--                     page (src/components/agents/AgentsCredit.tsx).
--
-- Both are on until an administrator switches them, with one button on the
-- panel's overview (admin_set_site_flag). get_site_flags() keeps its keys and
-- adds the two. Running this again changes nothing.

alter table public.site_flags drop constraint if exists site_flags_key_check;
alter table public.site_flags add constraint site_flags_key_check
  check (key in ('shop_rent', 'investors_link', 'shop', 'agents_credit'));
insert into public.site_flags (key) values ('shop'), ('agents_credit') on conflict (key) do nothing;

-- {"shop_rent": …, "investors_link": …, "shop": …, "agents_credit": …}: for every visitor.
create or replace function public.get_site_flags()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'shop_rent', public.site_flag('shop_rent'),
    'investors_link', public.site_flag('investors_link'),
    'shop', public.site_flag('shop'),
    'agents_credit', public.site_flag('agents_credit'))
$$;

-- The section and the credit: administrators only. Rent keeps staff_set_shop_rent
-- (it moves prices), the investors link keeps admin_set_investors_link.
create or replace function public.admin_set_site_flag(p_key text, p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _on boolean := coalesce(p_on, true);
begin
  if p_key is null or p_key not in ('shop', 'agents_credit') then
    raise exception 'invalid_data: Нет такого выключателя' using errcode = '22023', hint = 'invalid_data';
  end if;
  insert into public.site_flags (key, is_on, updated_by, updated_at) values (p_key, _on, _uid, now())
  on conflict (key) do update set is_on = excluded.is_on, updated_by = excluded.updated_by, updated_at = now();
  return _on;
end
$$;

revoke all on function public.get_site_flags() from public;
grant execute on function public.get_site_flags() to anon, authenticated, service_role;
revoke all on function public.admin_set_site_flag(text, boolean) from public, anon;
grant execute on function public.admin_set_site_flag(text, boolean) to authenticated;
