-- Every UPDATE and DELETE in the database's functions has a WHERE (health
-- audit HA-0011).
--
-- The live database runs API requests with pg-safeupdate, which refuses an
-- UPDATE or a DELETE without WHERE — inside functions and triggers too. A local
-- database usually has no such library (e2e/run.sh switches it on only where it
-- is installed; CI's postgres:16 has none), so a statement without WHERE
-- passes every check and fails only on the site: that is how #166
-- (20261121120000_cc_shop_rent_where.sql) came about. This test reads the
-- text of every function of the schema public instead, so it needs no library.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_update_where_test.sql
--
-- One transaction, rolled back at the end. It runs on a database with every
-- migration (scripts/sql-tests.sh) and applies none.
--
-- How it reads: comments and string literals out, the body split at «;», and
-- in each statement an «update <table> set» (not «on conflict do update set»)
-- or a «delete from <table>» needs a «where» after it. Statements built at run
-- time («execute format(…)») are not seen. A deliberate statement over every
-- row needs «where true», which pg-safeupdate accepts too.

begin;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if not coalesce(_ok, false) then
    raise exception 'FAIL %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

-- The statements of a function's body without WHERE.
create function pg_temp.without_where(_src text) returns setof text language sql immutable as $$
  with clean as (
    select regexp_replace(regexp_replace(regexp_replace(_src,
      '--[^\n]*', '', 'g'),          -- line comments
      '/\*.*?\*/', '', 'g'),         -- block comments
      '''([^'']|'''')*''', '''''', 'g') as src  -- string literals
  ), stmt as (
    select btrim(s) as s from clean, regexp_split_to_table(clean.src, ';') s
  ), dml as (
    select s,
      coalesce(substring(s from '(?i)(\mupdate\s+(?:only\s+)?[a-z_][\w.]*(?:\s+(?:as\s+)?[a-z_]\w*)?\s+set\M.*)$'),
               substring(s from '(?i)(\mdelete\s+from\s+(?:only\s+)?[a-z_][\w.]*.*)$')) as tail
    from stmt
  )
  select regexp_replace(left(s, 160), '\s+', ' ', 'g')
  from dml
  where tail is not null
    and tail !~* '\mwhere\M'
    and s !~* '\mdo\s+update\s+set\M'
$$;

-- The helper itself: what it must and must not report.
select pg_temp.check(
  (select count(*) from pg_temp.without_where($b$
     update public.t set a = 1;
     delete from public.t;
     with gone as (delete from public.t returning id) select 1;
   $b$)) = 3,
  'the reader finds UPDATE and DELETE without WHERE, also inside WITH');
select pg_temp.check(
  (select count(*) from pg_temp.without_where($b$
     update public.t set a = 1 where id = 2;
     update public.t x set a = y.a from public.u y where y.id = x.id;
     delete from public.t where true;
     insert into public.t (id) values (1) on conflict (id) do update set a = excluded.a;
     select * from public.t for update;
     raise exception 'update public.t set a = 1';
     -- delete from public.t
   $b$)) = 0,
  'the reader passes WHERE, UPDATE … FROM … WHERE, ON CONFLICT DO UPDATE, FOR UPDATE, texts and comments');

-- Every function of the schema public.
do $$
declare
  _found text;
begin
  select string_agg(p.oid::regprocedure::text || ': ' || w, E'\n  ' order by p.oid::regprocedure::text)
  into _found
  from pg_proc p, pg_temp.without_where(p.prosrc) w
  where p.pronamespace = 'public'::regnamespace and p.prolang in (
    select oid from pg_language where lanname in ('plpgsql', 'sql'));
  if _found is not null then
    raise exception E'FAIL UPDATE or DELETE without WHERE (pg-safeupdate refuses them on the live database):\n  %\n'
      'Add the WHERE the statement means; over every row on purpose — «where true».', _found;
  end if;
  perform pg_temp.check(true, format('no UPDATE or DELETE without WHERE in the %s functions of public',
    (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace)));
end $$;

rollback;
