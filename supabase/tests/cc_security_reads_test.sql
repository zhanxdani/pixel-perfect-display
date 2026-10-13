-- Tests for supabase/migrations/20261013200000_cc_security_owner_reads.sql:
-- who can read (list) stored files, and hidden home hero slides.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_security_reads_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …»; the
-- first failing check aborts.

begin;

-- ---------- helpers ----------
create function pg_temp.act_as(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', 'authenticated')::text end, true);
end $$;

create function pg_temp.act_as_anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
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

-- …01 admin, …02 and …03 people.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('c6000000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;
-- Files of a bucket the current role can see.
create function pg_temp.visible(_bucket text) returns bigint language sql as $$
  select count(*) from storage.objects where bucket_id = _bucket
$$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'sec-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 3) n;
update public.profiles set is_admin = true where id = pg_temp.u(1);

-- Start from empty buckets: the counts below are about these files only.
delete from storage.objects where bucket_id in ('avatars', 'organizer-logos', 'contest-entries', 'site-media');
insert into storage.objects (bucket_id, name, owner) values
  ('avatars', pg_temp.u(2) || '/a.jpg', pg_temp.u(2)),
  ('avatars', pg_temp.u(3) || '/b.jpg', pg_temp.u(3)),
  ('organizer-logos', pg_temp.u(2) || '/logo.png', pg_temp.u(2)),
  ('organizer-logos', pg_temp.u(3) || '/logo.png', pg_temp.u(3)),
  ('contest-entries', 'd6000000-0000-0000-0000-000000000001/' || pg_temp.u(2) || '/x.jpg', pg_temp.u(2)),
  ('contest-entries', 'd6000000-0000-0000-0000-000000000001/' || pg_temp.u(3) || '/y.jpg', pg_temp.u(3)),
  ('site-media', 'hero/1.jpg', pg_temp.u(1));

insert into public.regions (id, name_ru, name_en, slug)
values ('d6000000-0000-0000-0000-0000000000aa', 'Тестовая область', 'Test region', 'test-region-sec');

delete from public.home_hero_slides;
insert into public.home_hero_slides (key, sort_order, is_active, image_url, label_ru) values
  ('shown', 1, true, '/demo/kyrgyzstan.jpg', 'Горы'),
  ('draft', 2, false, '/demo/kyrgyzstan.jpg', 'Скоро');

-- ---------- 1. guests list nothing (public URLs do not go through these rules) ----------
select pg_temp.act_as_anon();
select pg_temp.check(pg_temp.visible('avatars') = 0, '1) guests cannot list avatars');
select pg_temp.check(pg_temp.visible('organizer-logos') = 0, '1) guests cannot list organizer logos');
select pg_temp.check(pg_temp.visible('contest-entries') = 0, '1) guests cannot list contest photos');
select pg_temp.check(pg_temp.visible('site-media') = 0, '1) guests cannot list site media');

-- ---------- 2. a person reads their own folder only ----------
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select array_agg(name) = array[pg_temp.u(2) || '/a.jpg'] from storage.objects where bucket_id = 'avatars'),
  '2) a person lists their own avatar folder, not others''');
select pg_temp.check(pg_temp.visible('organizer-logos') = 1, '2) …their own logo folder');
select pg_temp.check((select array_agg(name) = array['d6000000-0000-0000-0000-000000000001/' || pg_temp.u(2) || '/x.jpg']
  from storage.objects where bucket_id = 'contest-entries'), '2) …their own contest uploads');
select pg_temp.check(pg_temp.visible('site-media') = 0, '2) …and no site media');
-- Deleting: their own file, never someone else's.
with gone as (delete from storage.objects where bucket_id = 'avatars' and name = pg_temp.u(2) || '/a.jpg' returning 1)
select pg_temp.check((select count(*) = 1 from gone), '2) a person deletes their own avatar');
with gone as (delete from storage.objects where bucket_id = 'avatars' and name = pg_temp.u(3) || '/b.jpg' returning 1)
select pg_temp.check((select count(*) = 0 from gone), '2) …but not someone else''s');

-- ---------- 3. admins: every contest photo and the site media ----------
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.visible('contest-entries') = 2, '3) admins list every contest photo');
select pg_temp.check(pg_temp.visible('site-media') = 1, '3) admins list the site media');
select pg_temp.check(pg_temp.visible('avatars') = 0, '3) avatars stay their owners''');

-- ---------- 4. hidden hero slides ----------
select pg_temp.act_as_anon();
select pg_temp.check((select array_agg(key) = array['shown'] from public.home_hero_slides),
  '4) guests read only the active hero slides');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select count(*) = 1 from public.home_hero_slides), '4) …people too');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((select count(*) = 2 from public.home_hero_slides), '4) admins read the hidden ones');

-- ---------- 5. the public reference data stays public ----------
select pg_temp.act_as_anon();
select pg_temp.check((select count(*) = 1 from public.regions where slug = 'test-region-sec'), '5) regions stay public');

rollback;
