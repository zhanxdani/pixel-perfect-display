-- Tests for the home page's link preview edited in the admin panel:
-- supabase/migrations/20261129160000_cc_share_preview.sql (docs/share-preview.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_share_preview_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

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

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('f9200000-0000-0000-0000-000000000001', 'share-admin@test.kg', '{"name": "Админ"}', now()),
  ('f9200000-0000-0000-0000-000000000002', 'share-user@test.kg', '{"name": "Турист"}', now());
update public.profiles set is_admin = true where id = 'f9200000-0000-0000-0000-000000000001';

-- ---------- 1. reading and rights ----------
select pg_temp.act_as_anon();
select pg_temp.check((select count(*) from public.share_preview) = 0,
  '1) nothing saved: the site shows its own preview');
select pg_temp.check_error(
  $q$insert into public.share_preview (title_ru) values ('x')$q$,
  'permission denied', '1) a guest cannot write the preview');
select pg_temp.check_error(
  $q$select public.admin_save_share_preview('{}')$q$,
  'permission denied', '1) a guest cannot run the save');

select pg_temp.act_as('f9200000-0000-0000-0000-000000000002');
select pg_temp.check_error(
  $q$select public.admin_save_share_preview('{"title_ru": "x"}')$q$,
  'admin_only', '1) a non-admin cannot save the preview');

-- ---------- 2. saving ----------
select pg_temp.act_as('f9200000-0000-0000-0000-000000000001');
select pg_temp.check(
  (public.admin_save_share_preview(jsonb_build_object(
    'image_url', 'https://x.supabase.co/storage/v1/object/public/site-media/share/a1.jpg',
    'image_alt_ru', ' Сон-Куль ',
    'title_ru', '  −20% на туры в декабре  ',
    'title_en', '',
    'description_ru', 'Только до 31 декабря'
  )) ->> 'title_ru') = '−20% на туры в декабре',
  '2) the save returns the saved row');

select pg_temp.act_as_anon();
select pg_temp.check(
  (select image_url like '%/site-media/share/a1.jpg' and image_alt_ru = 'Сон-Куль'
     and title_ru = '−20% на туры в декабре' and title_en is null and title_ky is null
     and description_ru = 'Только до 31 декабря'
   from public.share_preview),
  '2) guests read the saved preview: trimmed, empty → null');

select pg_temp.act_as('f9200000-0000-0000-0000-000000000001');
select public.admin_save_share_preview('{"title_en": "Winter deals"}');
select pg_temp.check(
  (select count(*) from public.share_preview) = 1
  and (select image_url is null and title_ru is null and title_en = 'Winter deals' from public.share_preview),
  '2) one row; a second save replaces everything (picture back to the site''s)');

select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) from public.admin_audit_log where action = 'share_preview.update' and entity = 'share_preview') = 2
  and exists (select 1 from public.admin_audit_log where action = 'share_preview.update'
              and old_value is null and new_value ->> 'title_ru' = '−20% на туры в декабре'),
  '2) each save is in the admin log with the old and new preview');

-- ---------- 3. validation ----------
select pg_temp.act_as('f9200000-0000-0000-0000-000000000001');
select pg_temp.check_error(
  $q$select public.admin_save_share_preview('{"image_url": "https://evil.example/x.jpg"}')$q$,
  'invalid_data', '3) the picture is a file uploaded by the panel');
select pg_temp.check_error(
  $q$select public.admin_save_share_preview('{"image_url": "https://x.supabase.co/storage/v1/object/public/site-media/hero/x.jpg"}')$q$,
  'invalid_data', '3) the picture is in site-media/share/');
select pg_temp.check_error(
  $q$select public.admin_save_share_preview(jsonb_build_object('title_ru', repeat('я', 101)))$q$,
  'invalid_data', '3) title up to 100 characters');
select pg_temp.check_error(
  $q$select public.admin_save_share_preview(jsonb_build_object('description_ky', repeat('я', 301)))$q$,
  'invalid_data', '3) description up to 300 characters');
select pg_temp.check_error(
  $q$select public.admin_save_share_preview('[]')$q$,
  'invalid_data', '3) data must be an object');
select pg_temp.check((select title_en = 'Winter deals' from public.share_preview),
  '3) a failed save leaves the preview as it was');

rollback;
