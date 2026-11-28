-- Tests for «Разное» — supabase/migrations/20261128140000_cc_shop_other_category.sql
-- (docs/shop.md, «Категории»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_shop_other_category_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

\ir ../migrations/20261128140000_cc_shop_other_category.sql
\ir ../migrations/20261128140000_cc_shop_other_category.sql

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

create function pg_temp.owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.last_slug() returns text language sql as $$
  select c.slug from public.shop_categories c order by c.sort_order desc, c.name_ru desc limit 1 $$;

-- ====================================================================
-- 1) The category
-- ====================================================================
select pg_temp.check(
  (select count(*) = 1 and bool_and(c.name_ru = 'Разное' and c.name_en = 'Other' and c.name_ky = 'Ар түрдүү'
     and c.icon = 'package' and c.is_active)
   from public.shop_categories c where c.slug = 'other'),
  '1) «Разное» in three languages, once although the migration ran twice');
select pg_temp.check(pg_temp.last_slug() = 'other', '1) it is the last');

-- ====================================================================
-- 2) A new category of the staff goes before it
-- ====================================================================
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
values ('7c000000-0000-4000-8000-000000000001', 'other-cat@test.kg', '{"name": "Модератор"}', now());
update public.profiles set is_moderator = true where id = '7c000000-0000-4000-8000-000000000001';
select pg_temp.act_as('7c000000-0000-4000-8000-000000000001');
select public.admin_save_shop_category(null, '{"name_ru": "Лодки", "icon": "package"}');
select pg_temp.owner();
select pg_temp.check(pg_temp.last_slug() = 'other'
    and (select c.sort_order from public.shop_categories c where c.slug = 'other')
      > (select c.sort_order from public.shop_categories c where c.name_ru = 'Лодки'),
  '2) a category the staff add goes before «Разное»');
update public.shop_categories set sort_order = 5000 where name_ru = 'Лодки';
select pg_temp.check(pg_temp.last_slug() = 'other', '2) …and one moved to the end');

-- ====================================================================
-- 3) The staff may rename it; it stays last
-- ====================================================================
select set_config('test.other', (select id::text from public.shop_categories where slug = 'other'), true);
select pg_temp.act_as('7c000000-0000-4000-8000-000000000001');
select public.admin_save_shop_category(current_setting('test.other')::uuid,
  '{"name_ru": "Прочее", "icon": "package", "slug": "other"}');
select pg_temp.owner();
select pg_temp.check(pg_temp.last_slug() = 'other'
    and (select name_ru from public.shop_categories where slug = 'other') = 'Прочее',
  '3) renamed, still last');

-- ====================================================================
-- 4) Rights
-- ====================================================================
select pg_temp.check(
  not has_function_privilege('authenticated', 'public._shop_category_other_last()', 'execute')
    and not has_function_privilege('anon', 'public._shop_category_other_last()', 'execute'),
  '4) the trigger function is nobody''s to call');

rollback;
