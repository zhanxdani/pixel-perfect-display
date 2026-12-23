-- Tests for the files whose removal fails —
-- supabase/migrations/20261222130000_cc_trash_retry.sql (docs/trash.md,
-- «Файлы»): a file of storage_purge is tried until Storage has removed it,
-- less and less often, at least once an hour; one already removed is not. The
-- alert about files that wait too long — cc_ops_alerts_test.sql, 10).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_trash_retry_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one):
-- there is no pg_net there, so a kick with work to do answers
-- 'not_configured'. now() is the transaction's start, so «later» moves the
-- queue's times back. One transaction, rolled back at the end. Each check
-- prints «PASS …».

begin;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if not coalesce(_ok, false) then
    raise exception 'FAIL %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

-- «_by later»: every time the queue keeps, moved back.
create function pg_temp.later(_by interval) returns void language plpgsql as $$
declare
  _c text;
begin
  for _c in
    select column_name from information_schema.columns
    where table_schema = 'public' and table_name = 'storage_purge' and data_type = 'timestamp with time zone'
  loop
    execute format('update public.storage_purge set %1$I = %1$I - $1 where true', _c) using _by;
  end loop;
end $$;

-- What a run of telegram-notify is given, as the service role: the paths. A
-- run whose removal fails says nothing to the database.
create function pg_temp.claim(_limit integer default 100) returns text[] language plpgsql as $$
declare
  _r jsonb;
begin
  perform set_config('role', 'service_role', true);
  _r := public.trash_files_claim(_limit);
  perform set_config('role', 'postgres', true);
  return coalesce((select array_agg(f ->> 'path' order by f ->> 'path') from jsonb_array_elements(_r) f), '{}');
end $$;

create function pg_temp.kick() returns text language plpgsql as $$
declare
  _r text;
begin
  perform set_config('role', 'service_role', true);
  _r := public.telegram_notify_kick();
  perform set_config('role', 'postgres', true);
  return _r;
end $$;

delete from public.telegram_notifications where true;
delete from public.telegram_social_notifications where true;
delete from public.telegram_shop_notifications where true;
delete from public.telegram_chat_notifications where true;
delete from public.storage_purge where true;

-- ---------- 1) Storage fails for a long time: the file is still tried ----------
insert into public.storage_purge (bucket, path) values ('shop-documents', 'tr/doc.pdf');
do $$
declare
  _failed integer := 0;
begin
  -- Two days of hours, each ending with Storage still failing.
  for _hour in 1..48 loop
    perform pg_temp.check(pg_temp.kick() = 'not_configured',
      format('1) after %s failed attempts the schedule still starts telegram-notify', _failed));
    perform pg_temp.check(pg_temp.claim() = array['tr/doc.pdf'],
      format('1) after %s failed attempts the file is tried again within the hour', _failed));
    _failed := _failed + 1;
    perform pg_temp.later('1 hour');
  end loop;
end $$;

-- ---------- 2) between the attempts it waits, longer each time ----------
delete from public.storage_purge where true;
insert into public.storage_purge (bucket, path) values ('shop-documents', 'tr/doc.pdf');
select pg_temp.check(pg_temp.claim() = array['tr/doc.pdf'], '2) a new file is taken at once');
select pg_temp.check(pg_temp.claim() = '{}', '2) …and not by a second run at the same time');
select pg_temp.check(pg_temp.kick() = 'idle', '2) nothing is due: the schedule starts no run');
select pg_temp.later('4 minutes');
select pg_temp.check(pg_temp.claim() = '{}', '2) 4 minutes after the 1st attempt: not yet');
select pg_temp.later('1 minute');
select pg_temp.check(pg_temp.kick() = 'not_configured', '2) 5 minutes after it: work for the schedule');
select pg_temp.check(pg_temp.claim() = array['tr/doc.pdf'], '2) …and the 2nd attempt');
select pg_temp.later('9 minutes');
select pg_temp.check(pg_temp.claim() = '{}', '2) 9 minutes after the 2nd attempt: not yet');
select pg_temp.later('1 minute');
select pg_temp.check(pg_temp.claim() = array['tr/doc.pdf'], '2) 10 minutes after it: the 3rd');

-- ---------- 3) a file already removed is not tried again ----------
insert into public.storage_purge (bucket, path) values ('xp-claim-photos', 'tr/hike.jpg');
select pg_temp.later('1 hour');
select pg_temp.check(pg_temp.claim() = array['tr/doc.pdf', 'tr/hike.jpg'], '3) both files are taken');
-- Storage removed one of them; the other failed.
set local role service_role;
select public.trash_files_done((select array_agg(id) from public.storage_purge where path = 'tr/doc.pdf'));
reset role;
select pg_temp.later('1 day');
select pg_temp.check(pg_temp.claim() = array['tr/hike.jpg'], '3) the removed one is not tried again, the failed one is');
set local role service_role;
select public.trash_files_done((select array_agg(id) from public.storage_purge));
reset role;
select pg_temp.later('1 day');
select pg_temp.check(pg_temp.claim() = '{}' and pg_temp.kick() = 'idle', '3) all removed: nothing to do');

-- ---------- 4) a file that keeps failing does not hold up a new one ----------
insert into public.storage_purge (bucket, path) values ('tour-media', 'tr/failing.jpg');
select pg_temp.check(pg_temp.claim(1) = array['tr/failing.jpg'], '4) the 1st attempt of a file fails');
select pg_temp.later('1 minute');
insert into public.storage_purge (bucket, path) values ('tour-media', 'tr/new.jpg');
select pg_temp.later('10 minutes');
select pg_temp.check(pg_temp.claim(1) = array['tr/new.jpg'], '4) both are due: the one that has waited longer goes first');
select pg_temp.check(pg_temp.claim(1) = array['tr/failing.jpg'], '4) …then the one that failed');

-- ---------- 5) the files given up on before this migration ----------
delete from public.storage_purge where true;
insert into public.storage_purge (bucket, path, attempts, created_at)
values ('shop-documents', 'tr/stuck.pdf', 5, now() - interval '20 days');
select pg_temp.check(pg_temp.kick() = 'not_configured' and pg_temp.claim() = array['tr/stuck.pdf'],
  '5) a file stuck after 5 attempts is taken again');

-- ---------- 6) rights ----------
select pg_temp.check(
  not has_function_privilege('anon', 'public.' || f, 'execute')
  and not has_function_privilege('authenticated', 'public.' || f, 'execute')
  and has_function_privilege('service_role', 'public.' || f, 'execute'),
  '6) ' || f || ': the service role only')
from unnest(array['trash_files_claim(integer)', 'trash_files_done(bigint[])', 'telegram_notify_kick()']) f;
select pg_temp.check(
  not has_table_privilege('anon', 'public.storage_purge', 'select')
  and not has_table_privilege('authenticated', 'public.storage_purge', 'select'),
  '6) the queue stays closed to the API');

rollback;
