-- Tests for supabase/migrations/20261121100000_cc_shop_staff_only.sql and
-- 20261121120000_cc_shop_rent_where.sql
-- (docs/shop.md): shops are made by the staff only; rent is switched off for
-- a thing, a shop and the whole site; the site's flags.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_shop_staff_only_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …». It runs
-- on a database with every migration (scripts/sql-tests.sh) and does not
-- apply its migration again: a later one replaced parts of it.

begin;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if not coalesce(_ok, false) then
    raise exception 'FAIL %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.act_as(_uid uuid, _role text default 'authenticated') returns void language plpgsql as $$
begin
  perform set_config('role', _role, true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', _role)::text end, true);
end $$;

create function pg_temp.fails(_sql text, _code text) returns boolean language plpgsql as $$
begin
  execute _sql;
  return false;
exception when others then
  return sqlerrm like _code || ':%' or sqlstate = _code;
end $$;

create function pg_temp.owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
end $$;

-- …01 an admin, …02 a moderator, …03 the shop's account, …04 a traveller.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7a000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.i(_n integer) returns uuid language sql immutable as $$
  select ('7d000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.item(_n integer) returns public.shop_items language sql as $$
  select * from public.shop_items where id = pg_temp.i(_n) $$;

delete from public.telegram_shop_notifications;
delete from public.shop_requests;
delete from public.shop_items;
delete from public.shop_seller_applications;
delete from public.shop_sellers;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'so-' || n || '@test.kg',
  jsonb_build_object('name', (array['Админ', 'Модератор', 'Бакыт', 'Айжан'])[n]), now()
from generate_series(1, 4) n;
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id = pg_temp.u(2);
update public.profiles set username = 'pereval_kg' where id = pg_temp.u(3);

insert into public.shop_sellers (id, slug, name, kind, city, user_id, is_active, sort_order) values
  ('7c000000-0000-4000-8000-000000000001', 'pereval', 'Перевал', 'both', 'Бишкек', pg_temp.u(3), true, 1),
  ('7c000000-0000-4000-8000-000000000002', 'tunduk', 'Тундук', 'both', 'Каракол', null, true, 2);
-- 1 rent only, 2 rent and sale, 3 sale only (all of «Перевал»); 4 rent only of «Тундук».
insert into public.shop_items (id, seller_id, category_id, slug, title_ru, rent_price_day, rent_deposit, sale_price, is_active) values
  (pg_temp.i(1), '7c000000-0000-4000-8000-000000000001', (select id from public.shop_categories where slug = 'sleeping'),
    'bag', 'Спальник', 300, 5000, null, true),
  (pg_temp.i(2), '7c000000-0000-4000-8000-000000000001', (select id from public.shop_categories where slug = 'footwear'),
    'boots', 'Ботинки', 400, 3000, 9500, true),
  (pg_temp.i(3), '7c000000-0000-4000-8000-000000000001', (select id from public.shop_categories where slug = 'electronics'),
    'lamp', 'Фонарь', null, null, 1200, true),
  (pg_temp.i(4), '7c000000-0000-4000-8000-000000000002', (select id from public.shop_categories where slug = 'tents'),
    'tent', 'Палатка', 500, 6000, null, true);

-- ====================================================================
-- 1) A shop: by the form or made by the staff
-- ====================================================================
select pg_temp.act_as(pg_temp.u(4));
-- The form is open again (20261127130000_cc_shop_applications_open.sql): an
-- incomplete one is refused by its checks, not by the rights.
select pg_temp.check(pg_temp.fails($q$ select public.submit_shop_seller_application('{"name": "Мой прокат"}'::jsonb) $q$, 'shop_invalid_kind'),
  '1) a traveller may send a seller application (its checks refuse an incomplete one)');
select pg_temp.check(pg_temp.fails($q$ select public.admin_save_shop_seller(null, '{"name": "Мой прокат"}'::jsonb) $q$, '42501'),
  '1) a traveller cannot make a shop');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.fails($q$ select public.submit_shop_seller_application('{}'::jsonb) $q$, '42501'),
  '1) a guest cannot send a seller application');
-- A moderator makes a shop for an account by its @nickname.
select pg_temp.owner();
update public.profiles set username = 'aizhan_gear' where id = pg_temp.u(4);
select pg_temp.act_as(pg_temp.u(2));
select public.admin_save_shop_seller(null, '{"name": "Айжан Прокат", "kind": "rental", "city": "Ош", "account": "@aizhan_gear"}'::jsonb);
select pg_temp.owner();
select pg_temp.check((select user_id from public.shop_sellers where name = 'Айжан Прокат') = pg_temp.u(4),
  '1) a moderator makes a shop for an account by its @nickname');

-- ====================================================================
-- 2) The flags
-- ====================================================================
select pg_temp.act_as(null, 'anon');
-- «shop» and «agents_credit» came with 20261121180000_cc_site_switches.sql.
-- The rollout flags of 20261129221000_cc_flag_rollout.sql are objects, not switches.
select pg_temp.check((select jsonb_object_agg(k, v) from jsonb_each(public.get_site_flags()) e(k, v)
    where jsonb_typeof(v) = 'boolean')
    = '{"shop_rent": true, "investors_link": true, "shop": true, "agents_credit": true}'::jsonb,
  '2) a guest reads the flags: all on');
select pg_temp.check(pg_temp.fails($q$ select 1 from public.site_flags $q$, '42501'), '2) the table is closed');
select pg_temp.check(pg_temp.fails($q$ select public.admin_set_investors_link(false) $q$, '42501'),
  '2) a guest cannot hide the investors link');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails($q$ select public.admin_set_investors_link(false) $q$, '42501'),
  '2) a moderator cannot hide the investors link');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.fails($q$ select public.staff_set_shop_rent('site', null, false) $q$, '42501'),
  '2) a traveller cannot switch rent off');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_set_investors_link(false);
select pg_temp.check((public.get_site_flags() ->> 'investors_link') = 'false', '2) an admin hides the investors link');
select public.admin_set_investors_link(true);
select pg_temp.check((public.get_site_flags() ->> 'investors_link') = 'true', '2) and shows it again');

-- ====================================================================
-- 3) Rent off for one thing
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select public.staff_set_shop_rent('item', pg_temp.i(2), false);
select pg_temp.owner();
select pg_temp.check((select rent_price_day is null and rent_deposit is null and rent_price_saved = 400
  and rent_deposit_saved = 3000 and sale_price = 9500 and is_active from pg_temp.item(2)),
  '3) a thing with both prices stays on the site for sale only; the rent price is kept aside');
select pg_temp.check((public.get_shop_item('pereval', 'boots', 'ru') ->> 'rent_price_day') is null
  and (public.get_shop_item('pereval', 'boots', 'ru') ->> 'sale_price') = '9500',
  '3) the page of the thing shows no rent');
select pg_temp.act_as(pg_temp.u(2));
select public.staff_set_shop_rent('item', pg_temp.i(1), false);
select pg_temp.owner();
select pg_temp.check((select not is_active and rent_hidden and rent_price_saved = 300 from pg_temp.item(1)),
  '3) a thing with a rent price only leaves the site');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(public.get_shop_item('pereval', 'bag', 'ru') is null, '3) a guest does not find it');
-- The shop cannot bring rent back: a rent price it saves is kept aside.
select pg_temp.owner();
update public.shop_items set rent_price_day = 450, is_active = true where id = pg_temp.i(2);
select pg_temp.check((select rent_price_day is null and rent_price_saved = 450 and is_active from pg_temp.item(2)),
  '3) a rent price saved meanwhile goes aside');
update public.shop_items set is_active = true where id = pg_temp.i(1);
select pg_temp.check((select not is_active from pg_temp.item(1)), '3) a thing without a price to show cannot be shown');
-- Back on.
select pg_temp.act_as(pg_temp.u(2));
select public.staff_set_shop_rent('item', pg_temp.i(1), true);
select public.staff_set_shop_rent('item', pg_temp.i(2), true);
select pg_temp.owner();
select pg_temp.check((select is_active and not rent_hidden and rent_price_day = 300 and rent_deposit = 5000
  and rent_price_saved is null from pg_temp.item(1)), '3) rent on again: the thing is back with its price and deposit');
select pg_temp.check((select rent_price_day = 450 and rent_price_saved is null from pg_temp.item(2)),
  '3) the price saved meanwhile is the one that comes back');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails($q$ select public.staff_set_shop_rent('item', gen_random_uuid(), false) $q$, 'shop_item_not_found'),
  '3) an unknown thing');

-- ====================================================================
-- 4) Rent off for a shop
-- ====================================================================
select public.staff_set_shop_rent('seller', '7c000000-0000-4000-8000-000000000001', false);
select pg_temp.owner();
select pg_temp.check((select count(*) from public.shop_items where seller_id = '7c000000-0000-4000-8000-000000000001'
  and rent_price_day is not null) = 0, '4) no thing of the shop is for rent');
select pg_temp.check((select not is_active from pg_temp.item(1)) and (select is_active from pg_temp.item(2))
  and (select is_active from pg_temp.item(3)), '4) rent-only things leave the site, the others stay');
select pg_temp.check((select rent_price_day = 500 and is_active from pg_temp.item(4)), '4) another shop is not touched');
-- A new thing of this shop with a rent price only is a hidden one.
insert into public.shop_items (id, seller_id, category_id, slug, title_ru, rent_price_day, is_active) values
  (pg_temp.i(5), '7c000000-0000-4000-8000-000000000001', (select id from public.shop_categories where slug = 'poles'),
    'poles', 'Палки', 150, true);
select pg_temp.check((select not is_active and rent_price_saved = 150 from pg_temp.item(5)),
  '4) a new rent-only thing of the shop is kept, hidden');
select pg_temp.act_as(pg_temp.u(2));
select public.staff_set_shop_rent('seller', '7c000000-0000-4000-8000-000000000001', true);
select pg_temp.owner();
select pg_temp.check((select is_active and rent_price_day = 300 from pg_temp.item(1))
  and (select rent_price_day = 450 from pg_temp.item(2)) and (select is_active and rent_price_day = 150 from pg_temp.item(5)),
  '4) rent allowed again: everything is back');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails($q$ select public.staff_set_shop_rent('seller', gen_random_uuid(), false) $q$, 'shop_seller_not_found'),
  '4) an unknown shop');
select pg_temp.check(pg_temp.fails($q$ select public.staff_set_shop_rent('all', null, false) $q$, 'shop_invalid_data'),
  '4) an unknown scope');

-- ====================================================================
-- 5) Rent off for the whole site
-- ====================================================================
-- One thing is blocked on its own: the site's switch does not bring it back.
select public.staff_set_shop_rent('item', pg_temp.i(2), false);
select public.staff_set_shop_rent('site', null, false);
select pg_temp.owner();
select pg_temp.check((public.get_site_flags() ->> 'shop_rent') = 'false', '5) the flag is off');
select pg_temp.check((select count(*) from public.shop_items where rent_price_day is not null) = 0,
  '5) nothing on the site is for rent');
select pg_temp.check((select count(*) from public.shop_items where is_active) = 2, '5) only things for sale are shown');
select pg_temp.act_as(null, 'anon');
select pg_temp.check((public.search_shop_items(null, null, 'rent', null, null, 24, 0, 'ru') ->> 'total') = '0',
  '5) «Напрокат» finds nothing');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.fails(format($q$ select public.submit_shop_request(%L, 'rent', current_date + 3, current_date + 5,
  1, null, 'Айжан', '+996555000004', null, null, 'ru') $q$, pg_temp.i(2)), 'shop_invalid_mode'),
  '5) a request for rent is refused');
select pg_temp.act_as(pg_temp.u(2));
select public.staff_set_shop_rent('site', null, true);
select pg_temp.owner();
select pg_temp.check((select count(*) from public.shop_items where rent_price_day is not null) = 3
  and (select count(*) from public.shop_items where is_active) = 5, '5) rent on again: things and prices are back');
select pg_temp.check((select rent_price_day is null and rent_price_saved = 450 from pg_temp.item(2)),
  '5) the thing blocked on its own stays without rent');

-- The live database refuses an UPDATE without WHERE (pg-safeupdate): the
-- switch of the whole site must not carry one (20261121120000_cc_shop_rent_where.sql).
select pg_temp.check(
  (select prosrc !~* 'update[^;]*set[^;]*;' or not exists (
     select 1 from regexp_matches(prosrc, 'update\s+public\.\w+\s+set[^;]*;', 'gi') m
     where m[1] !~* '\swhere\s')
   from pg_proc where proname = 'staff_set_shop_rent'),
  '5) every UPDATE of staff_set_shop_rent has a WHERE');

rollback;
