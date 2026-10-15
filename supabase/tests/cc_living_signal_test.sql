-- Tests for supabase/migrations/20261015090000_cc_living_signal.sql
-- (docs/living-home.md, «Живые обновления»): one row everyone reads, touched
-- by every change of categories and site_hero_media.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_living_signal_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …»; the
-- first failing check aborts.

\set ON_ERROR_STOP on
begin;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if _ok is not true then
    raise exception 'FAIL %', _name;
  end if;
  raise notice 'PASS %', _name;
end
$$;

create function pg_temp.act_as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  execute 'set local role anon';
end
$$;

create function pg_temp.act_as_system() returns void language plpgsql as $$
begin
  execute 'reset role';
end
$$;

select pg_temp.check((select count(*) = 1 from public.site_live_signal), 'one signal row');

select pg_temp.act_as_anon();
select pg_temp.check((select count(*) = 1 from public.site_live_signal), 'guests read the signal');
select pg_temp.check(
  not has_function_privilege('anon', 'public.living_signal_touch()', 'execute'),
  'guests cannot call the trigger function');
select pg_temp.act_as_system();

-- now() is fixed inside a transaction: set the row back to see it touched.
update public.site_live_signal set changed_at = '2000-01-01', source = null where id = 1;
insert into public.categories (id, name_ru, name_en, slug, sort_order)
  values ('f1000000-0000-0000-0000-000000000001', 'Сигнал', 'Signal', 'living-signal', 99);
select pg_temp.check((select changed_at > '2000-01-01' and source = 'categories' from public.site_live_signal),
  'a new category touches the signal');

update public.site_live_signal set changed_at = '2000-01-01', source = null where id = 1;
update public.categories set is_active = false where id = 'f1000000-0000-0000-0000-000000000001';
select pg_temp.check((select changed_at > '2000-01-01' from public.site_live_signal),
  'hiding a category touches the signal (guests get no event for the hidden row itself)');

select pg_temp.act_as_anon();
select pg_temp.check(not exists (select 1 from public.categories where id = 'f1000000-0000-0000-0000-000000000001'),
  '…which guests no longer read');
select pg_temp.act_as_system();

update public.site_live_signal set changed_at = '2000-01-01', source = null where id = 1;
delete from public.categories where id = 'f1000000-0000-0000-0000-000000000001';
select pg_temp.check((select changed_at > '2000-01-01' from public.site_live_signal),
  'deleting a category touches the signal');

update public.site_live_signal set changed_at = '2000-01-01', source = null where id = 1;
update public.site_hero_media set focal_x = focal_x where is_active;
select pg_temp.check((select changed_at > '2000-01-01' and source = 'site_hero_media' from public.site_live_signal),
  'a change of the background touches the signal');

rollback;
