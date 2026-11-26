-- The rules of «Магазин для туристов» that lived only in the pages now hold in
-- the database too (docs/shop.md; health audit HA-0016, HA-0017, HA-0019).
--
-- 1) shop-documents: no uploads (HA-0016). The policy «shop documents own
--    insert» was written for the form «Стать продавцом»
--    (20261120100100_cc_shop_sellers_storage.sql); the form is closed
--    (20261121100000_cc_shop_staff_only.sql) and nothing on the site uploads
--    there any more, but any signed-in account could still store files of up
--    to 10 MB, as many as it liked. The policy goes: nobody uploads. The
--    documents of the old applications stay, and so do reading them (the
--    applicant and the staff) and deleting them (as before).
--
-- 2) The site's switches are in the staff's log (HA-0019). admin_set_site_flag,
--    admin_set_investors_link and the «whole site» branch of
--    staff_set_shop_rent remembered only the last one who changed a switch, in
--    its row. A trigger on site_flags now writes every change to
--    admin_audit_log — «site.flag», with the key and the old and new state —
--    whichever function makes it, the next switch included. A change made
--    without a person (a migration) is not logged.
--
-- 3) No requests to a hidden section or to a sample shop (HA-0017). The switch
--    «shop» (20261121180000_cc_site_switches.sql) and «sample shops take no
--    requests» (20261120180000_cc_shop_demo.sql) held only in the pages:
--    submit_shop_request accepted a request either way (an open tab, a direct
--    call), and it went to the staff in Telegram. A trigger before a request
--    is inserted now refuses it:
--      * the section is hidden — shop_closed, unless the one asking is staff
--        (they see the section and may try it);
--      * the shop is a sample — shop_sample.
--    A sample shop is now marked by a column, shop_sellers.is_sample, not by
--    its address alone. The address keeps its meaning for the pages
--    (isSampleShop in src/lib/shop.ts), so the two must agree: «demo-…» is
--    reserved for sample shops, and a real shop named, say, «Демо-спорт»
--    gets shop_sample_slug instead of becoming a sample unawares.
--    Reading the section while it is hidden stays open: the data are public
--    and the pages decide what to show (docs/shop.md, «Скрыть раздел»).
--
-- Only adds; no function is replaced. Running this again changes nothing.

-- ---------- 1) shop-documents: no uploads ----------
drop policy if exists "shop documents own insert" on storage.objects;

-- ---------- 2) the site's switches in the log ----------
create or replace function public._site_flags_log()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if auth.uid() is null then
    return null;
  end if;
  if tg_op = 'UPDATE' and old.is_on is not distinct from new.is_on then
    return null;
  end if;
  perform public.log_admin_action('site.flag', 'site_flag', null,
    case when tg_op = 'UPDATE' then jsonb_build_object('key', old.key, 'on', old.is_on) end,
    jsonb_build_object('key', new.key, 'on', new.is_on));
  return null;
end
$function$;

drop trigger if exists site_flags_log on public.site_flags;
create trigger site_flags_log
  after insert or update of is_on on public.site_flags
  for each row execute function public._site_flags_log();

-- ---------- 3) sample shops and the hidden section ----------
alter table public.shop_sellers add column if not exists is_sample boolean not null default false;
update public.shop_sellers set is_sample = true where slug like 'demo-%' and not is_sample;

-- «demo-…» is the address of a sample shop, and only of one.
create or replace function public._shop_sellers_sample_slug()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if (new.slug like 'demo-%') is distinct from new.is_sample then
    raise exception 'shop_sample_slug: Адрес на «demo-» — только у примеров магазинов; выберите другой адрес страницы'
      using errcode = '22023', hint = 'sample_slug';
  end if;
  return new;
end
$function$;

drop trigger if exists shop_sellers_sample_slug on public.shop_sellers;
create trigger shop_sellers_sample_slug
  before insert or update of slug, is_sample on public.shop_sellers
  for each row execute function public._shop_sellers_sample_slug();

create or replace function public._shop_requests_open()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if not public.site_flag('shop') and not coalesce(public.is_moderator(), false) then
    raise exception 'shop_closed: Магазин для туристов временно закрыт'
      using errcode = '22023', hint = 'shop_closed';
  end if;
  if exists (select 1 from public.shop_sellers s where s.id = new.seller_id and s.is_sample) then
    raise exception 'shop_sample: Это пример магазина — он заявок не принимает'
      using errcode = '22023', hint = 'sample_shop';
  end if;
  return new;
end
$function$;

drop trigger if exists shop_requests_open on public.shop_requests;
create trigger shop_requests_open
  before insert on public.shop_requests
  for each row execute function public._shop_requests_open();

revoke all on function public._site_flags_log() from public, anon, authenticated;
revoke all on function public._shop_sellers_sample_slug() from public, anon, authenticated;
revoke all on function public._shop_requests_open() from public, anon, authenticated;
