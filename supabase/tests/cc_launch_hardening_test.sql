-- Tests for supabase/migrations/20261101140000_cc_launch_hardening.sql:
-- file types in the user buckets and the deletion of an organizer's account.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_launch_hardening_test.sql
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

-- Runs _sql and requires it to fail with a message containing _expected.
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

-- Whether the current role may store a file with this name and recorded type.
create function pg_temp.can_upload(_bucket text, _name text, _mimetype text) returns boolean
language plpgsql as $$
begin
  insert into storage.objects (bucket_id, name, owner, metadata)
  values (_bucket, _name, auth.uid(),
    case when _mimetype is null then null else jsonb_build_object('mimetype', _mimetype) end);
  return true;
exception when insufficient_privilege or check_violation then
  return false;
end $$;

-- ---------- fixtures (as the migration owner) ----------
-- …01 a tourist, …02 an organizer with tours, …03 an organizer without bookings.
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('e0000000-0000-0000-0000-000000000001', 'lh-tourist@test.kg', '{"name": "Турист"}', now()),
  ('e0000000-0000-0000-0000-000000000002', 'lh-org@test.kg', '{"initial_mode": "organizer", "name": "Организатор"}', now()),
  ('e0000000-0000-0000-0000-000000000003', 'lh-org-quiet@test.kg', '{"initial_mode": "organizer", "name": "Тихий"}', now());
insert into public.organizer_profiles (id, user_id, display_name) values
  ('e3000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-000000000002', 'Организатор с заявками'),
  ('e3000000-0000-0000-0000-000000000003', 'e0000000-0000-0000-0000-000000000003', 'Организатор без заявок');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status, published_at, max_participants) values
  ('e4000000-0000-0000-0000-000000000002', 'e3000000-0000-0000-0000-000000000002',
   'lh-tour', 'Тур с заявками', 5000, 'published', now(), 10),
  ('e4000000-0000-0000-0000-000000000003', 'e3000000-0000-0000-0000-000000000003',
   'lh-tour-quiet', 'Тур без заявок', 5000, 'published', now(), 10);
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status) values
  ('e5000000-0000-0000-0000-000000000001', 'e4000000-0000-0000-0000-000000000002',
   'e0000000-0000-0000-0000-000000000001', 'Турист', '+996555000001', current_date + 7, 'accepted'),
  ('e5000000-0000-0000-0000-000000000002', 'e4000000-0000-0000-0000-000000000002',
   'e0000000-0000-0000-0000-000000000001', 'Турист', '+996555000001', current_date - 30, 'completed');
insert into public.reviews (booking_id, tour_id, organizer_id, tourist_id, rating, text) values
  ('e5000000-0000-0000-0000-000000000002', 'e4000000-0000-0000-0000-000000000002',
   'e3000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-000000000001', 5,
   'Отличный тур, всё понравилось, рекомендую всем друзьям.');

-- ---------- 1) file types ----------
select pg_temp.act_as('e0000000-0000-0000-0000-000000000001');
select pg_temp.check(
  pg_temp.can_upload('avatars', 'e0000000-0000-0000-0000-000000000001/1.webp', 'image/webp'),
  '1) a WebP avatar is accepted');
select pg_temp.check(
  pg_temp.can_upload('avatars', 'e0000000-0000-0000-0000-000000000001/2.jpg', null),
  '1) the check before the upload (no metadata yet) passes for a JPG name');
select pg_temp.check(
  not pg_temp.can_upload('avatars', 'e0000000-0000-0000-0000-000000000001/3.svg', 'image/svg+xml'),
  '1) an SVG avatar is refused');
select pg_temp.check(
  not pg_temp.can_upload('avatars', 'e0000000-0000-0000-0000-000000000001/4.jpg', 'text/html'),
  '1) a JPG name with an HTML content type is refused');
select pg_temp.check(
  not pg_temp.can_upload('avatars', 'e0000000-0000-0000-0000-000000000001/5', 'image/jpeg'),
  '1) a name without an extension is refused');
select pg_temp.act_as('e0000000-0000-0000-0000-000000000002');
select pg_temp.check(
  pg_temp.can_upload('organizer-logos', 'e0000000-0000-0000-0000-000000000002/logo.png', 'image/png'),
  '1) a PNG logo is accepted');
select pg_temp.check(
  not pg_temp.can_upload('organizer-logos', 'e0000000-0000-0000-0000-000000000002/logo.svg', 'image/svg+xml'),
  '1) an SVG logo is refused');
select pg_temp.check(
  pg_temp.can_upload('tour-media', 'e0000000-0000-0000-0000-000000000002/1-abc.jpg', 'image/jpeg'),
  '1) a JPG tour photo is accepted');
select pg_temp.check(
  not pg_temp.can_upload('tour-media', 'e0000000-0000-0000-0000-000000000002/page.html', 'text/html'),
  '1) an HTML file in tour-media is refused');
select pg_temp.check(
  not pg_temp.can_upload('tour-media', 'e0000000-0000-0000-0000-000000000001/1.jpg', 'image/jpeg'),
  '1) another person''s folder is still refused');

-- ---------- 2) account deletion ----------
select pg_temp.act_as('e0000000-0000-0000-0000-000000000002');
select pg_temp.check_error($$select public.delete_own_account()$$,
  'organizer_open_bookings', '2) an organizer with an accepted booking cannot delete the account');
select pg_temp.act_as_system();
select pg_temp.check(
  exists (select 1 from auth.users where id = 'e0000000-0000-0000-0000-000000000002'),
  '2) …and the account is still there');
update public.bookings set status = 'cancelled' where id = 'e5000000-0000-0000-0000-000000000001';

select pg_temp.act_as('e0000000-0000-0000-0000-000000000002');
select public.delete_own_account();
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from auth.users where id = 'e0000000-0000-0000-0000-000000000002'),
  '2) with only closed bookings the organizer''s account is deleted');
select pg_temp.check(
  not exists (select 1 from public.tours where id = 'e4000000-0000-0000-0000-000000000002'),
  '2) …with the tours');
select pg_temp.check(
  not exists (select 1 from public.bookings where tour_id = 'e4000000-0000-0000-0000-000000000002'),
  '2) …and the closed bookings');
select pg_temp.check(
  not exists (select 1 from public.reviews where organizer_id = 'e3000000-0000-0000-0000-000000000002'),
  '2) …and their reviews');
select pg_temp.check(
  exists (select 1 from auth.users where id = 'e0000000-0000-0000-0000-000000000001'),
  '2) the tourist is untouched');

select pg_temp.act_as('e0000000-0000-0000-0000-000000000003');
select public.delete_own_account();
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from auth.users where id = 'e0000000-0000-0000-0000-000000000003'),
  '2) an organizer without bookings is deleted as before');

select pg_temp.act_as('e0000000-0000-0000-0000-000000000001');
select public.delete_own_account();
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from auth.users where id = 'e0000000-0000-0000-0000-000000000001'),
  '2) a tourist is deleted as before');

rollback;
