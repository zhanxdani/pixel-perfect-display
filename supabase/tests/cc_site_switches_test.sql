-- Tests for supabase/migrations/20261121180000_cc_site_switches.sql
-- (docs/shop.md «Скрыть раздел», docs/agents-demo.md «Выключатель»): the
-- «shop» and «agents_credit» switches of site_flags.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_site_switches_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

-- The migration is not applied again here: 20261129221000_cc_flag_rollout.sql
-- replaced get_site_flags() and the key check (scripts/sql-tests-guard.mjs).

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

-- The yes/no switches only: the rollout flags (cc_flag_rollout_test.sql) are objects.
create function pg_temp.switches() returns jsonb language sql as $$
  select jsonb_object_agg(k, v) from jsonb_each(public.get_site_flags()) e(k, v)
  where jsonb_typeof(v) = 'boolean' $$;

create function pg_temp.owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
end $$;

-- …01 an admin, …02 a moderator, …03 a traveller.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7e000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'sw-' || n || '@test.kg',
  jsonb_build_object('name', (array['Админ', 'Модератор', 'Айжан'])[n]), now()
from generate_series(1, 3) n;
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id = pg_temp.u(2);
-- Whatever the database had: the test starts with everything on.
update public.site_flags set is_on = true
where key in ('shop_rent', 'investors_link', 'shop', 'agents_credit');

-- 1) Everyone reads the four switches; the new ones are on.
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.switches()
    = '{"shop_rent": true, "investors_link": true, "shop": true, "agents_credit": true}'::jsonb,
  '1) a guest reads the four switches, all on');
select pg_temp.check(pg_temp.fails($q$ select 1 from public.site_flags $q$, '42501'), '1) the table stays closed');

-- 2) Only an administrator switches them.
select pg_temp.check(pg_temp.fails($q$ select public.admin_set_site_flag('shop', false) $q$, '42501'),
  '2) a guest cannot hide the shop');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.fails($q$ select public.admin_set_site_flag('shop', false) $q$, 'admin_only'),
  '2) a traveller cannot hide the shop');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails($q$ select public.admin_set_site_flag('agents_credit', false) $q$, 'admin_only'),
  '2) a moderator cannot hide the credit');
select pg_temp.act_as(null, 'anon');
select pg_temp.check((public.get_site_flags() ->> 'shop') = 'true'
    and (public.get_site_flags() ->> 'agents_credit') = 'true', '2) …and nothing changed');

-- 3) The administrator: the shop off and on, the credit off.
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.admin_set_site_flag('shop', false) = false, '3) an admin hides the shop');
select pg_temp.act_as(null, 'anon');
select pg_temp.check((public.get_site_flags() ->> 'shop') = 'false', '3) a guest sees the shop is off');
select pg_temp.check((public.get_site_flags() ->> 'shop_rent') = 'true'
    and (public.get_site_flags() ->> 'agents_credit') = 'true', '3) the other switches stay as they were');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_set_site_flag('agents_credit', false);
select public.admin_set_site_flag('shop', true);
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.switches()
    = '{"shop_rent": true, "investors_link": true, "shop": true, "agents_credit": false}'::jsonb,
  '3) the shop is back, the credit is hidden');
select pg_temp.owner();
select pg_temp.check((select updated_by from public.site_flags where key = 'agents_credit') = pg_temp.u(1),
  '3) who switched it is kept');

-- 4) null is «on»; other keys are refused, rent and the investors link keep their own functions.
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.admin_set_site_flag('agents_credit', null) = true, '4) null switches on');
select pg_temp.check(pg_temp.fails($q$ select public.admin_set_site_flag('shop_rent', false) $q$, 'invalid_data'),
  '4) rent is not switched here');
select pg_temp.check(pg_temp.fails($q$ select public.admin_set_site_flag('investors_link', false) $q$, 'invalid_data'),
  '4) nor the investors link');
select pg_temp.check(pg_temp.fails($q$ select public.admin_set_site_flag('nonsense', false) $q$, 'invalid_data'),
  '4) an unknown key is refused');
select pg_temp.check(pg_temp.fails($q$ select public.admin_set_site_flag(null, false) $q$, 'invalid_data'),
  '4) no key is refused');
select pg_temp.owner();
select pg_temp.check(pg_temp.fails($q$ insert into public.site_flags (key) values ('nonsense') $q$, '23514'),
  '4) the table takes only the known keys');

-- 5) Rights.
select pg_temp.check(not has_function_privilege('anon', 'public.admin_set_site_flag(text, boolean)', 'execute'),
  '5) guests cannot execute admin_set_site_flag');
select pg_temp.check(has_function_privilege('anon', 'public.get_site_flags()', 'execute'),
  '5) guests execute get_site_flags');

rollback;
