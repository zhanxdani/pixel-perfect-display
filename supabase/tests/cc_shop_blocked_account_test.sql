-- Tests for a blocked account's shop — supabase/migrations/20261126200000_cc_shop_blocked_account.sql
-- (docs/shop.md, «Заблокированный аккаунт»; health audit HA-0006).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_shop_blocked_account_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …». Only
-- this migration runs here again: it is the newest that touches these objects.

begin;

\ir ../migrations/20261126200000_cc_shop_blocked_account.sql
\ir ../migrations/20261126200000_cc_shop_blocked_account.sql

create function pg_temp.act_as(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', 'authenticated')::text end, true);
end $$;

create function pg_temp.act_as_system() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if _ok is distinct from true then
    raise exception 'FAIL: %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.check_error(_sql text, _code text, _name text) returns void
language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    if position(_code in sqlerrm) <> 1 then
      raise exception 'FAIL: % — unexpected error: %', _name, sqlerrm;
    end if;
    raise notice 'PASS % (%)', _name, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % — no error, expected «%»', _name, _code;
end $$;

create function pg_temp.act_as_anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- Is the shop on the storefront for a guest: in the list and by its address.
create function pg_temp.on_site(_slug text) returns boolean language plpgsql as $$
declare
  _home jsonb;
  _page jsonb;
begin
  perform pg_temp.act_as_anon();
  _home := public.get_shop_home('ru');
  _page := public.get_shop_seller(_slug, 'ru');
  perform pg_temp.act_as_system();
  return _home::text like '%' || _slug || '%' and _page is not null;
end $$;

-- People: an administrator, the accounts of two shops, a traveller.
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('00000000-0000-4000-8000-0000000b1a01', 'admin-blk@test.kg', '{"name": "Админ"}', now()),
  ('00000000-0000-4000-8000-0000000b1a02', 'shop1-blk@test.kg', '{"name": "Магазин один"}', now()),
  ('00000000-0000-4000-8000-0000000b1a03', 'shop2-blk@test.kg', '{"name": "Магазин два"}', now()),
  ('00000000-0000-4000-8000-0000000b1b01', 'trav-blk@test.kg', '{"name": "Айжан"}', now());
update public.profiles set is_admin = true where id = '00000000-0000-4000-8000-0000000b1a01';
insert into public.shop_sellers (id, slug, name, kind, city, user_id, is_active, sort_order, phone) values
  ('00000000-0000-4000-8000-0000000b1e01', 'blocked-shop-one', 'Прокат «Один»', 'both', 'Бишкек',
    '00000000-0000-4000-8000-0000000b1a02', true, 1, '+996700111222'),
  -- The staff switched this one off before anything happened.
  ('00000000-0000-4000-8000-0000000b1e02', 'blocked-shop-two', 'Прокат «Два»', 'both', 'Бишкек',
    '00000000-0000-4000-8000-0000000b1a03', false, 2, '+996700111333');
insert into public.shop_items (id, seller_id, category_id, slug, title_ru, rent_price_day, rent_deposit,
  sale_price, is_active, status)
values
  ('00000000-0000-4000-8000-0000000b1f01', '00000000-0000-4000-8000-0000000b1e01',
    (select id from public.shop_categories order by sort_order limit 1), 'bag', 'Спальник', 300, 5000, 9000,
    true, 'published'),
  ('00000000-0000-4000-8000-0000000b1f02', '00000000-0000-4000-8000-0000000b1e02',
    (select id from public.shop_categories order by sort_order limit 1), 'tent', 'Палатка', 500, 6000, null,
    true, 'published');

select pg_temp.check(pg_temp.on_site('blocked-shop-one'), '0) the shop is on the storefront');

-- ---------- 1) blocking the account takes its shop off the site ----------

select pg_temp.act_as('00000000-0000-4000-8000-0000000b1a01');
select public.admin_set_user_status('00000000-0000-4000-8000-0000000b1a02', 'blocked', 'Жалобы туристов');
select pg_temp.act_as_system();
select pg_temp.check(
  (select not s.is_active and s.blocked_off from public.shop_sellers s where s.slug = 'blocked-shop-one'),
  '1) blocked: the shop is off, and marked as off by the block');
select pg_temp.check(not pg_temp.on_site('blocked-shop-one'), '1) guests no longer see it');
select pg_temp.act_as('00000000-0000-4000-8000-0000000b1b01');
select pg_temp.check_error(
  $$select public.submit_shop_request('00000000-0000-4000-8000-0000000b1f01', 'rent',
      current_date + 3, current_date + 5, 1, null, 'Айжан', '+996 555 000 111', null, null, 'ru')$$,
  'shop_item_unavailable', '1) …and it takes no requests');

-- ---------- 2) unblocking brings it back ----------

select pg_temp.act_as('00000000-0000-4000-8000-0000000b1a01');
select public.admin_set_user_status('00000000-0000-4000-8000-0000000b1a02', 'active', null);
select pg_temp.act_as_system();
select pg_temp.check(
  (select s.is_active and not s.blocked_off from public.shop_sellers s where s.slug = 'blocked-shop-one'),
  '2) unblocked: the shop is on again, the mark is gone');
select pg_temp.check(pg_temp.on_site('blocked-shop-one'), '2) guests see it again');
select pg_temp.act_as('00000000-0000-4000-8000-0000000b1b01');
select pg_temp.check(
  public.submit_shop_request('00000000-0000-4000-8000-0000000b1f01', 'rent',
    current_date + 3, current_date + 5, 1, null, 'Айжан', '+996 555 000 111', null, null, 'ru') is not null,
  '2) …and takes requests');

-- ---------- 3) a shop the staff switched off stays off ----------

select pg_temp.act_as('00000000-0000-4000-8000-0000000b1a01');
select public.admin_set_user_status('00000000-0000-4000-8000-0000000b1a03', 'blocked', 'Проверка');
select public.admin_set_user_status('00000000-0000-4000-8000-0000000b1a03', 'active', null);
select pg_temp.act_as_system();
select pg_temp.check(
  (select not s.is_active and not s.blocked_off from public.shop_sellers s where s.slug = 'blocked-shop-two'),
  '3) off before the block: still off after the unblock');

-- ---------- 4) accounts blocked before the migration ----------

update public.profiles set status = 'blocked' where id = '00000000-0000-4000-8000-0000000b1a02';
-- As it was before the trigger: the account blocked, the shop on.
update public.shop_sellers set is_active = true, blocked_off = false where slug = 'blocked-shop-one';
\ir ../migrations/20261126200000_cc_shop_blocked_account.sql
select pg_temp.check(
  (select not s.is_active and s.blocked_off from public.shop_sellers s where s.slug = 'blocked-shop-one'),
  '4) the migration switches off the shops of accounts that are blocked already');

-- ---------- 5) files ----------

insert into storage.objects (bucket_id, name, owner, metadata) values
  ('shop-media', '00000000-0000-4000-8000-0000000b1a02/spare.jpg', '00000000-0000-4000-8000-0000000b1a02',
    '{"mimetype": "image/jpeg"}'),
  ('shop-media', '00000000-0000-4000-8000-0000000b1a03/spare.jpg', '00000000-0000-4000-8000-0000000b1a03',
    '{"mimetype": "image/jpeg"}');
select pg_temp.act_as('00000000-0000-4000-8000-0000000b1a02');
delete from storage.objects where bucket_id = 'shop-media' and name like '00000000-0000-4000-8000-0000000b1a02/%';
select pg_temp.act_as('00000000-0000-4000-8000-0000000b1a03');
delete from storage.objects where bucket_id = 'shop-media' and name like '00000000-0000-4000-8000-0000000b1a03/%';
select pg_temp.act_as_system();
select pg_temp.check(
  exists (select 1 from storage.objects where name = '00000000-0000-4000-8000-0000000b1a02/spare.jpg'),
  '5) a blocked account does not delete its files');
select pg_temp.check(
  not exists (select 1 from storage.objects where name = '00000000-0000-4000-8000-0000000b1a03/spare.jpg'),
  '5) an active one deletes its unused file as before');

-- ---------- 6) rights ----------

select pg_temp.check(
  not has_function_privilege('anon', 'public._profiles_shop_follows_block()', 'execute')
    and not has_function_privilege('authenticated', 'public._profiles_shop_follows_block()', 'execute'),
  '6) the trigger''s function is the server''s');

rollback;
