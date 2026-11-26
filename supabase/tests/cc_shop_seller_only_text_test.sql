-- Tests for the answer to someone without a shop —
-- supabase/migrations/20261126234000_cc_shop_seller_only_text.sql
-- (docs/shop.md, «Как магазин появляется»; health audit HA-0018).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_shop_seller_only_text_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …». Only
-- this migration runs here again: it is the newest that touches the function.

begin;

\ir ../migrations/20261126234000_cc_shop_seller_only_text.sql
\ir ../migrations/20261126234000_cc_shop_seller_only_text.sql

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if not coalesce(_ok, false) then
    raise exception 'FAIL %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.error_of(_sql text) returns text language plpgsql as $$
begin
  execute _sql;
  return null;
exception when others then
  return sqlerrm;
end $$;

insert into auth.users (id, email, email_confirmed_at)
values ('7e400000-0000-4000-8000-000000000001', 'so-text@test.kg', now());
select set_config('role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '7e400000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '{"sub": "7e400000-0000-4000-8000-000000000001", "role": "authenticated"}', true);

select pg_temp.check(
  pg_temp.error_of('select public.seller_shop_overview()')
    = 'shop_seller_only: Только для магазинов. Чтобы открыть магазин, напишите нам',
  'a person without a shop is asked to write to us, not to the closed form');
select pg_temp.check(
  pg_temp.error_of('select public.shop_my_seller()') like 'permission denied%',
  'the helper itself stays closed to clients');

rollback;
