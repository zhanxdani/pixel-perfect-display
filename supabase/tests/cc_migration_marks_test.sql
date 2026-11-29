-- Tests for supabase/migrations/20261129173000_cc_migration_marks.sql: the
-- marks the Deploy workflow reads before it puts the site out (docs/deploy.md,
-- «База»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_migration_marks_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

create function pg_temp.act_as(_role text) returns void language plpgsql as $$
begin
  perform set_config('role', _role, true);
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

create function pg_temp.check_error(_sql text, _expected text, _name text) returns void
language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    if position(lower(_expected) in lower(sqlerrm)) = 0 then
      raise exception 'FAIL: % — unexpected error: %', _name, sqlerrm;
    end if;
    raise notice 'PASS % (%)', _name, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % — no error, expected «%»', _name, _expected;
end $$;

-- ---------- rights: the service key only ----------
select pg_temp.check(
  not has_function_privilege('anon', 'public.cc_migration_marks()', 'execute')
    and not has_function_privilege('authenticated', 'public.cc_migration_marks()', 'execute')
    and has_function_privilege('service_role', 'public.cc_migration_marks()', 'execute'),
  'cc_migration_marks(): service_role only');

select pg_temp.act_as('anon');
select pg_temp.check_error($$select public.cc_migration_marks()$$, 'permission denied',
  'a guest cannot call cc_migration_marks()');
select pg_temp.check_error($$select * from public.cc_migration_marks$$, 'permission denied',
  'a guest cannot read the table');

select pg_temp.act_as('authenticated');
select pg_temp.check_error($$select public.cc_migration_marks()$$, 'permission denied',
  'a signed-in user cannot call cc_migration_marks()');
select pg_temp.check_error(
  $$insert into public.cc_migration_marks(name) values ('20991231000000_cc_fake')$$,
  'permission denied', 'a signed-in user cannot add a mark');

-- ---------- what the service reads ----------
select pg_temp.act_as('service_role');
select pg_temp.check('20261129173000_cc_migration_marks' = any (public.cc_migration_marks()),
  'the migration left its own mark');
select pg_temp.check(
  not exists (select 1 from unnest(public.cc_migration_marks()) n
              where n < '20261129173000_cc_migration_marks'),
  'no marks for the migrations before it: the check starts here');

-- Later migrations add their own marks: compare with what is there now.
create temp table marks_before as select public.cc_migration_marks() as names;

select pg_temp.act_as('postgres');
insert into public.cc_migration_marks(name) values ('20991231000000_cc_b'), ('20991230000000_cc_a');
-- The same mark again (a migration run twice) changes nothing.
insert into public.cc_migration_marks(name) values ('20991230000000_cc_a') on conflict do nothing;
select pg_temp.act_as('service_role');
select pg_temp.check(
  public.cc_migration_marks()
    = (select names from marks_before) || array['20991230000000_cc_a', '20991231000000_cc_b'],
  'cc_migration_marks() returns every name once, sorted');

-- Running the migration again changes nothing.
select pg_temp.act_as('postgres');
\ir ../migrations/20261129173000_cc_migration_marks.sql
select pg_temp.check(
  (select count(*) from public.cc_migration_marks) = cardinality((select names from marks_before)) + 2,
  'running the migration again adds nothing');

rollback;
