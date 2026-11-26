-- Tests for the sitemap of «Магазин для туристов» —
-- supabase/migrations/20261126233000_cc_shop_sitemap_items.sql (docs/shop.md,
-- «Поиск и карта сайта»; health audit HA-0021).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_shop_sitemap_items_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …». Only
-- this migration runs here again: it is the newest that touches the function.

begin;

\ir ../migrations/20261126233000_cc_shop_sitemap_items.sql
\ir ../migrations/20261126233000_cc_shop_sitemap_items.sql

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

create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7e100000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
insert into auth.users (id, email, email_confirmed_at) values (pg_temp.u(1), 'sm-admin@test.kg', now());
update public.profiles set is_admin = true where id = pg_temp.u(1);

-- Shops: one with a thing for sale, a rental with a thing for rent only, one empty.
insert into public.shop_sellers (id, slug, name, kind, city, is_active, sort_order) values
  ('7e200000-0000-4000-8000-000000000001', 'sm-sale', 'Продажа', 'shop', 'Бишкек', true, 1),
  ('7e200000-0000-4000-8000-000000000002', 'sm-rent', 'Прокат', 'rental', 'Бишкек', true, 2),
  ('7e200000-0000-4000-8000-000000000003', 'sm-empty', 'Пусто', 'shop', 'Бишкек', true, 3);
insert into public.shop_items (id, seller_id, category_id, slug, title_ru, sale_price, rent_price_day, is_active) values
  ('7e300000-0000-4000-8000-000000000001', '7e200000-0000-4000-8000-000000000001',
    (select id from public.shop_categories where slug = 'electronics'), 'lamp', 'Фонарь', 1200, null, true),
  ('7e300000-0000-4000-8000-000000000002', '7e200000-0000-4000-8000-000000000002',
    (select id from public.shop_categories where slug = 'tents'), 'tent', 'Палатка', null, 500, true);
create function pg_temp.listed(_path text) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(public.shop_sitemap()) p where p ->> 'path' = _path) $$;

select pg_temp.check(pg_temp.listed('/shop/sellers/sm-sale') and pg_temp.listed('/shop/sellers/sm-rent')
    and pg_temp.listed('/shop/sm-sale/lamp') and pg_temp.listed('/shop/sm-rent/tent'),
  'shops with a thing on the site are in the sitemap, with their things');
select pg_temp.check(not pg_temp.listed('/shop/sellers/sm-empty'),
  'a shop without things is not: its page is closed to search');

-- Rent off on the whole site: the rental's only thing leaves the site, and so
-- does the shop from the sitemap.
select pg_temp.act_as(pg_temp.u(1));
select public.staff_set_shop_rent('site', null, false);
select pg_temp.owner();
select pg_temp.check(not pg_temp.listed('/shop/sellers/sm-rent') and not pg_temp.listed('/shop/sm-rent/tent'),
  'rent off: the rental shop and its thing leave the sitemap');
select pg_temp.check(pg_temp.listed('/shop/sellers/sm-sale'), '…the shop that sells stays');
select pg_temp.act_as(pg_temp.u(1));
select public.staff_set_shop_rent('site', null, true);
select pg_temp.owner();
select pg_temp.check(pg_temp.listed('/shop/sellers/sm-rent'), 'rent on again: the rental shop is back');

-- A thing of a switched-off kind does not count.
update public.shop_categories set is_active = false where slug = 'electronics';
select pg_temp.check(not pg_temp.listed('/shop/sellers/sm-sale'),
  'a shop whose only thing is of a switched-off kind is not in the sitemap');

select pg_temp.act_as(null, 'anon');
select pg_temp.check(jsonb_typeof(public.shop_sitemap()) = 'array', 'a guest reads the sitemap, as before');

rollback;
