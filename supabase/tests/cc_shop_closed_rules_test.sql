-- Tests for the shop's rules in the database —
-- supabase/migrations/20261126230000_cc_shop_closed_rules.sql (docs/shop.md;
-- health audit HA-0016, HA-0017, HA-0019).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_shop_closed_rules_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …». The
-- migration does not run here again: 20261127130000_cc_shop_applications_open.sql
-- brought the uploads of shop-documents back, within limits (its own test,
-- cc_shop_applications_open_test.sql).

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

-- …01 an admin, …02 a moderator, …03 a traveller.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7e000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'scr-' || n || '@test.kg',
  jsonb_build_object('name', (array['Админ', 'Модератор', 'Айжан'])[n]), now()
from generate_series(1, 3) n;
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id = pg_temp.u(2);

-- A real shop and a sample one, a thing for sale in each.
insert into public.shop_sellers (id, slug, name, kind, city, is_active, is_sample, sort_order) values
  ('7f000000-0000-4000-8000-000000000001', 'scr-real', 'Настоящий', 'shop', 'Бишкек', true, false, 1),
  ('7f000000-0000-4000-8000-000000000002', 'demo-scr', 'Пример', 'shop', 'Бишкек', true, true, 2);
insert into public.shop_items (id, seller_id, category_id, slug, title_ru, sale_price, is_active) values
  ('7f100000-0000-4000-8000-000000000001', '7f000000-0000-4000-8000-000000000001',
    (select id from public.shop_categories where slug = 'electronics'), 'lamp', 'Фонарь', 1200, true),
  ('7f100000-0000-4000-8000-000000000002', '7f000000-0000-4000-8000-000000000002',
    (select id from public.shop_categories where slug = 'electronics'), 'lamp', 'Фонарь-пример', 1200, true);
create function pg_temp.buy(_item integer) returns text language sql as $$
  select format($q$ select public.submit_shop_request(%L, 'buy', null, null, 1, null, 'Айжан',
    '+996555000003', null, null, 'ru') $q$, ('7f100000-0000-4000-8000-00000000000' || _item)::uuid) $$;
create function pg_temp.logged() returns bigint language sql as $$
  select count(*) from public.admin_audit_log where action = 'site.flag' $$;

-- ====================================================================
-- 1) shop-documents: nobody uploads into another account's folder (HA-0016)
-- ====================================================================
-- Uploads came back with the form «Стать продавцом», with limits:
-- cc_shop_applications_open_test.sql.
insert into storage.objects (bucket_id, name, owner, metadata) values
  ('shop-documents', pg_temp.u(3) || '/7f200000-0000-4000-8000-000000000001.pdf', pg_temp.u(3),
    '{"mimetype": "application/pdf", "size": 1000}');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.fails(format(
  'insert into storage.objects (bucket_id, name, owner, metadata) values (%L, %L, %L, %L)',
  'shop-documents', pg_temp.u(2) || '/7f200000-0000-4000-8000-000000000002.pdf', pg_temp.u(3),
  '{"mimetype": "application/pdf", "size": 1000}'), '42501'),
  '1) a traveller cannot upload a document into another account''s folder');
select pg_temp.check(
  (select count(*) = 1 from storage.objects where bucket_id = 'shop-documents' and owner = pg_temp.u(3)),
  '1) a document uploaded before is still theirs to read');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select count(*) = 1 from storage.objects where bucket_id = 'shop-documents' and owner = pg_temp.u(3)),
  '1) the staff still read the old documents');

-- ====================================================================
-- 2) the site's switches in the log (HA-0019)
-- ====================================================================
select pg_temp.owner();
update public.site_flags set is_on = true where key in ('shop', 'investors_link', 'shop_rent');
select pg_temp.check(pg_temp.logged() = 0, '2) a change without a person (a migration) is not logged');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_set_site_flag('shop', false);
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 1 from public.admin_audit_log
   where action = 'site.flag' and entity = 'site_flag' and admin_id = pg_temp.u(1)
     and old_value = '{"key": "shop", "on": true}' and new_value = '{"key": "shop", "on": false}'),
  '2) the admin hides the shop: logged, with who, the old and the new state');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_set_site_flag('shop', false);
select pg_temp.owner();
select pg_temp.check(pg_temp.logged() = 1, '2) the same state again: nothing new to log');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_set_investors_link(false);
select pg_temp.act_as(pg_temp.u(2));
select public.staff_set_shop_rent('site', null, false);
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 1 from public.admin_audit_log where action = 'site.flag' and admin_id = pg_temp.u(1)
     and new_value = '{"key": "investors_link", "on": false}')
  and (select count(*) = 1 from public.admin_audit_log where action = 'site.flag' and admin_id = pg_temp.u(2)
     and new_value = '{"key": "shop_rent", "on": false}'),
  '2) the investors link (admin) and rent on the whole site (a moderator) are logged too');
update public.site_flags set is_on = true where key in ('investors_link', 'shop_rent');

-- ====================================================================
-- 3) no requests to a hidden section or to a sample shop (HA-0017)
-- ====================================================================
-- The section is hidden (2).
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.fails(pg_temp.buy(1), 'shop_closed'),
  '3) the section is hidden: a traveller''s request is refused');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(not pg_temp.fails(pg_temp.buy(1), 'shop_closed'),
  '3) …the staff still may send one (they see the section)');
select pg_temp.owner();
select pg_temp.check(exists (select 1 from public.shop_requests where user_id = pg_temp.u(2)),
  '3) …and it is there');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_set_site_flag('shop', true);
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.fails(pg_temp.buy(2), 'shop_sample'), '3) a sample shop takes no requests');
select pg_temp.check(not pg_temp.fails(pg_temp.buy(1), 'shop_'), '3) a real shop does');
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 1 from public.shop_requests r
   join public.shop_sellers s on s.id = r.seller_id
   where r.user_id = pg_temp.u(3) and s.slug = 'scr-real')
  and not exists (select 1 from public.shop_requests r where r.seller_id = '7f000000-0000-4000-8000-000000000002'),
  '3) one request, to the real shop');

-- A sample shop is a column now; «demo-…» stays its address only.
select pg_temp.check(
  not exists (select 1 from public.shop_sellers where (slug like 'demo-%') <> is_sample),
  '3) every shop at «demo-…» is a sample, and only those');
select pg_temp.check(pg_temp.fails($q$
  insert into public.shop_sellers (slug, name, kind, city) values ('demo-sport', 'Демо-спорт', 'shop', 'Ош') $q$,
  'shop_sample_slug'), '3) a real shop cannot take a «demo-» address');
select pg_temp.check(pg_temp.fails($q$
  update public.shop_sellers set slug = 'demo-real' where slug = 'scr-real' $q$,
  'shop_sample_slug'), '3) …nor move to one');
select pg_temp.act_as(pg_temp.u(2));
-- A shop named «Демо-спорт» gets an address without «demo-»
-- (20261128200000_cc_shop_application_fixes.sql, health audit HA-0030).
select public.admin_save_shop_seller(null, '{"name": "Демо-спорт", "kind": "shop", "city": "Ош"}'::jsonb);
select pg_temp.owner();
select pg_temp.check(
  (select slug = 'shop-demo-sport' and not is_sample from public.shop_sellers where name = 'Демо-спорт'),
  '3) the panel makes a shop named «Демо-спорт» at «shop-demo-sport»');

rollback;
