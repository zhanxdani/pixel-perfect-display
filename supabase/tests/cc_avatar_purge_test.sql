-- Tests for the profile photo of a deleted account —
-- supabase/migrations/20261222100000_cc_avatar_purge.sql
-- (docs/account-deletion.md, «Файл фото»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_avatar_purge_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

-- Running the migration again changes nothing.
\ir ../migrations/20261222100000_cc_avatar_purge.sql

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if not coalesce(_ok, false) then
    raise exception 'FAIL %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.act_as(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', _uid::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
end $$;

create function pg_temp.owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.error_of(_sql text) returns text language plpgsql as $$
begin
  execute _sql;
  return null;
exception when others then
  return sqlerrm;
end $$;

-- …01 an organizer, …02 a traveller with an open request, …03 one who stays,
-- …04 one whose files the app has removed itself, …05 one the team deletes.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7c000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.queued() returns text[] language sql as $$
  select coalesce(array_agg(bucket || ':' || path order by bucket, path), '{}') from public.storage_purge $$;

delete from public.storage_purge;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'avatar-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 5) n;
insert into public.organizer_profiles (id, user_id, display_name, type)
values ('7c100000-0000-4000-8000-000000000001', pg_temp.u(1), 'Фото Трек', 'company');
insert into public.tours (id, organizer_id, slug, title, price_kgs, duration_hours, format, status,
  published_at, max_participants)
values ('7c200000-0000-4000-8000-000000000001', '7c100000-0000-4000-8000-000000000001',
  'avatar-purge-test', 'Поход к Кёль-Суу', 5000, 48, 'group', 'published', now(), 10);
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date,
  participants_count, status, status_changed_at)
values ('7c300000-0000-4000-8000-000000000001', '7c200000-0000-4000-8000-000000000001', pg_temp.u(2),
  'Человек 2', '+996555000002', current_date + 14, 2, 'new', now());

-- Two files of …02 (an older one is left when its removal failed), a file of
-- everybody else, and one of …02 in a bucket the account does not take along.
insert into storage.objects (bucket_id, name, owner) values
  ('avatars', pg_temp.u(2) || '/1.jpg', pg_temp.u(2)),
  ('avatars', pg_temp.u(2) || '/2.webp', pg_temp.u(2)),
  ('avatars', pg_temp.u(3) || '/1.jpg', pg_temp.u(3)),
  ('avatars', pg_temp.u(4) || '/1.jpg', pg_temp.u(4)),
  ('avatars', pg_temp.u(5) || '/1.jpg', pg_temp.u(5)),
  ('site-media', pg_temp.u(2) || '/1.jpg', pg_temp.u(2));

-- ---------- 1) the deletion is refused ----------
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  pg_temp.error_of('select public.delete_own_account()') like 'tourist_open_bookings%',
  '1) an open request blocks the deletion');
select pg_temp.owner();
select pg_temp.check(exists (select 1 from public.profiles where id = pg_temp.u(2)), '1) …the account stays');
select pg_temp.check(pg_temp.queued() = '{}', '1) …and nothing is queued');

-- ---------- 2) the account is deleted ----------
update public.bookings set status = 'cancelled' where id = '7c300000-0000-4000-8000-000000000001';
select pg_temp.act_as(pg_temp.u(2));
select public.delete_own_account();
select pg_temp.owner();
select pg_temp.check(not exists (select 1 from public.profiles where id = pg_temp.u(2)), '2) the account is gone');
select pg_temp.check(
  pg_temp.queued() = array['avatars:' || pg_temp.u(2) || '/1.jpg', 'avatars:' || pg_temp.u(2) || '/2.webp'],
  '2) every photo of its folder is queued — nobody else''s, no other bucket');
select pg_temp.check(
  (select array_agg(f ->> 'bucket' || ':' || (f ->> 'path') order by f ->> 'path')
   from jsonb_array_elements(public.trash_files_claim(100)) f) = pg_temp.queued(),
  '2) the bot takes them');
delete from public.storage_purge;

-- ---------- 3) an app that removes the files itself, then deletes ----------
select pg_temp.act_as(pg_temp.u(4));
delete from storage.objects where bucket_id = 'avatars' and name = pg_temp.u(4) || '/1.jpg';
select public.delete_own_account();
select pg_temp.owner();
select pg_temp.check(not exists (select 1 from public.profiles where id = pg_temp.u(4)),
  '3) an app that removed the photo first still deletes the account');
select pg_temp.check(pg_temp.queued() = '{}', '3) …and there is nothing left to queue');

-- ---------- 4) an account deleted by the team ----------
delete from auth.users where id = pg_temp.u(5);
select pg_temp.check(pg_temp.queued() = array['avatars:' || pg_temp.u(5) || '/1.jpg'],
  '4) deleted by the team, not by the person: queued too');

-- ---------- 5) rights ----------
select pg_temp.check(
  not has_function_privilege('anon', 'public._profiles_forget_avatars()', 'execute')
    and not has_function_privilege('authenticated', 'public._profiles_forget_avatars()', 'execute'),
  '5) nobody calls the trigger''s function');

rollback;
