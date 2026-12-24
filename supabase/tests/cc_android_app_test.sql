-- Tests for supabase/migrations/20261224130000_cc_android_app.sql
-- (docs/android-app.md, «Выпуск на сайт»): the open storage of the app's file
-- and the rollout flag of the page /app.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_android_app_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if not coalesce(_ok, false) then
    raise exception 'FAIL %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.act_as(_uid uuid, _role text) returns void language plpgsql as $$
begin
  perform set_config('role', _role, true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', _role)::text end, true);
end $$;

create function pg_temp.fails(_sql text) returns boolean language plpgsql as $$
begin
  execute _sql;
  return false;
exception when others then
  return true;
end $$;

-- ---------------------------------------------------------------- the storage
-- The local database has storage.objects only (e2e/db/bootstrap.sql): the
-- bucket's own settings are checked where there is a real storage.
do $$
begin
  if to_regclass('storage.buckets') is null then return; end if;
  perform pg_temp.check(
    (select public and file_size_limit = 52428800
       and allowed_mime_types = array['application/vnd.android.package-archive', 'application/json']
     from storage.buckets where id = 'app'),
    'the bucket «app» is open to read and takes only the app and its description');
end
$$;

insert into auth.users (id, email) values ('a9000000-0000-0000-0000-000000000001', 'admin@android.test');
update public.profiles set is_admin = true where id = 'a9000000-0000-0000-0000-000000000001';
insert into storage.objects (bucket_id, name) values ('app', 'android.json');

-- Nobody signed in may put a file there, change or delete it: an administrator neither.
select pg_temp.act_as('a9000000-0000-0000-0000-000000000001', 'authenticated');
select pg_temp.check(
  pg_temp.fails($q$insert into storage.objects (bucket_id, name, owner)
    values ('app', 'tourricon-9.apk', 'a9000000-0000-0000-0000-000000000001')$q$),
  'an administrator cannot put a file into «app»');
with gone as (delete from storage.objects where bucket_id = 'app' returning 1)
select pg_temp.check((select count(*) from gone) = 0, 'an administrator cannot delete from «app»');
with changed as (update storage.objects set name = 'x.json' where bucket_id = 'app' returning 1)
select pg_temp.check((select count(*) from changed) = 0, 'an administrator cannot change a file of «app»');
reset role;

select pg_temp.act_as(null, 'anon');
select pg_temp.check(
  pg_temp.fails($q$insert into storage.objects (bucket_id, name) values ('app', 'tourricon-9.apk')$q$),
  'a guest cannot put a file into «app»');
reset role;
select pg_temp.check((select count(*) from storage.objects where bucket_id = 'app') = 1, 'the file is still there');

-- ------------------------------------------------------------------- the flag
select pg_temp.check(
  (select audience = 'off' and not is_on from public.site_flags where key = 'android_app'),
  'the flag «android_app» starts switched off');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(
  public.get_site_flags() -> 'android_app' ->> 'audience' = 'off',
  'the site reads the flag');
reset role;
select pg_temp.check(
  (select count(*) from public.site_flags where key in ('hotels', 'hike_guides', 'battle', 'battle_nav', 'web_push')) = 5,
  'the other flags are in their place');

rollback;
