-- Tests for drizzle/migrations/0026_cc_booking_emails.sql:
-- the booking outbox, who gets which email, the worker's functions, the ping.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_booking_emails_test.sql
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

create function pg_temp.act_as_service() returns void language plpgsql as $$
begin
  perform set_config('role', 'service_role', true);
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

create function pg_temp.emails(_kind text, _booking uuid) returns setof public.booking_emails
language sql as $$
  select * from public.booking_emails where kind = _kind and booking_id = _booking
$$;

-- ---------- fixtures (as the migration owner) ----------
-- …01 a tourist (English), …02 an organizer (Russian), …03 an admin, …04 a demo organizer.
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('be000000-0000-0000-0000-000000000001', 'be-tourist@test.kg', '{"name": "Aigul"}', now()),
  ('be000000-0000-0000-0000-000000000002', 'be-org@test.kg', '{"initial_mode": "organizer", "name": "Нурлан"}', now()),
  ('be000000-0000-0000-0000-000000000003', 'be-admin@test.kg', '{"name": "Админ"}', now()),
  ('be000000-0000-0000-0000-000000000004', 'be-demo@test.kg', '{"initial_mode": "organizer", "name": "Демо"}', now());
update public.profiles set is_admin = true where id = 'be000000-0000-0000-0000-000000000003';
update public.profiles set preferred_language = 'en' where id = 'be000000-0000-0000-0000-000000000001';
insert into public.organizer_profiles (id, user_id, display_name, phone, whatsapp, telegram) values
  ('be300000-0000-0000-0000-000000000002', 'be000000-0000-0000-0000-000000000002', 'Нурлан Абдыкадыров',
   '+996 555 000 222', '+996 555 000 222', '@nurlan');
insert into public.organizer_profiles (id, user_id, display_name, is_demo) values
  ('be300000-0000-0000-0000-000000000004', 'be000000-0000-0000-0000-000000000004', 'Демо-организатор', true);
insert into public.tours (id, organizer_id, slug, title, price_kgs, status, published_at, max_participants) values
  ('be400000-0000-0000-0000-000000000002', 'be300000-0000-0000-0000-000000000002',
   'be-tour', 'Лёгкий поход в Ала-Арчу', 2500, 'published', now(), 12),
  ('be400000-0000-0000-0000-000000000004', 'be300000-0000-0000-0000-000000000004',
   'be-demo-tour', 'Демо-тур', 2500, 'published', now(), 12);
update public.tours set is_demo = true where id = 'be400000-0000-0000-0000-000000000004';

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated, anon, service_role;

-- ---------- 0) the migration ----------
select pg_temp.check(not exists (select 1 from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname like 'booking_emails%'
      -- The one exception: the pg_cron safety net starts booking-emails itself
      -- (20261129180000_cc_worker_schedule.sql, supabase/tests/cc_worker_schedule_test.sql).
      and p.proname <> 'booking_emails_kick'
      and (p.prosrc ~ 'net\.http' or p.prosrc ~ 'cron\.')),
  '0) no function makes HTTP calls or touches pg_cron (but the scheduled kick)');
select pg_temp.check(not exists (select 1 from pg_constraint c
    where c.contype = 'f' and c.confrelid = 'auth.users'::regclass
      and c.conrelid in ('public.booking_emails'::regclass, 'public.booking_email_settings'::regclass)),
  '0) no link to auth.users (Lovable refuses them)');
select pg_temp.check((select site_url from public.booking_email_settings) = 'https://tourricon.app',
  '0) the site address for the links');

-- ---------- 1) a new booking: the organizer is told ----------
select pg_temp.act_as('be000000-0000-0000-0000-000000000001');
insert into ids select 'b1', public.create_booking('be400000-0000-0000-0000-000000000002', 'Aigul', '+996 700 111 222',
  'aigul-contact@test.kg', (now() at time zone 'Asia/Bishkek')::date + 10, 2, 'We are vegetarians');
select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) from pg_temp.emails('booking_new', (select id from ids where name = 'b1'))) = 1,
  '1) one booking_new per booking');
select pg_temp.check(
  (select to_email = 'be-org@test.kg' and lang = 'ru' and status = 'pending'
     and data ->> 'tour_title' = 'Лёгкий поход в Ала-Арчу'
     and data ->> 'tourist_name' = 'Aigul'
     and data ->> 'tourist_phone' = '+996 700 111 222'
     and data ->> 'tourist_lang' = 'en'
     and data ->> 'comment' = 'We are vegetarians'
     and (data ->> 'participants')::int = 2
   from pg_temp.emails('booking_new', (select id from ids where name = 'b1'))),
  '1) to the organizer''s account email, in the organizer''s language, with the tourist''s details');
select pg_temp.check(
  not exists (select 1 from public.booking_emails where kind <> 'booking_new'),
  '1) nothing else yet');

-- ---------- 2) accepted: the tourist gets the contacts ----------
select pg_temp.act_as('be000000-0000-0000-0000-000000000002');
select public.change_booking_status((select id from ids where name = 'b1'), 'accepted');
select pg_temp.act_as_system();
select pg_temp.check(
  (select to_email = 'aigul-contact@test.kg' and lang = 'en'
     and data ->> 'organizer_name' = 'Нурлан Абдыкадыров'
     and data ->> 'phone' = '+996 555 000 222'
     and data ->> 'telegram' = '@nurlan'
   from pg_temp.emails('booking_accepted', (select id from ids where name = 'b1'))),
  '2) booking_accepted to the form''s email, in the booking''s language, with the organizer''s contacts');
select pg_temp.check(
  not exists (select 1 from public.booking_emails where data::text like '%+996 555 000 222%' and kind = 'booking_new'),
  '2) the organizer''s contacts are not in the organizer''s own email');

-- ---------- 3) the organizer cancels: the tourist is told, not the organizer ----------
select pg_temp.act_as('be000000-0000-0000-0000-000000000002');
select public.change_booking_status((select id from ids where name = 'b1'), 'cancelled', 'Нет машины');
select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) from pg_temp.emails('booking_cancelled_by_organizer', (select id from ids where name = 'b1'))) = 1
  and (select data ->> 'reason' from pg_temp.emails('booking_cancelled_by_organizer', (select id from ids where name = 'b1'))) = 'Нет машины'
  and (select count(*) from pg_temp.emails('booking_cancelled_by_tourist', (select id from ids where name = 'b1'))) = 0,
  '3) booking_cancelled_by_organizer with the reason; the organizer gets nothing');

-- ---------- 4) the tourist cancels a new booking: the organizer is told ----------
select pg_temp.act_as('be000000-0000-0000-0000-000000000001');
insert into ids select 'b2', public.create_booking('be400000-0000-0000-0000-000000000002', 'Aigul', '+996 700 111 222',
  '', (now() at time zone 'Asia/Bishkek')::date + 11, 1, '');
select public.change_booking_status((select id from ids where name = 'b2'), 'cancelled', 'Changed plans');
select pg_temp.act_as_system();
select pg_temp.check(
  (select to_email from pg_temp.emails('booking_cancelled_by_tourist', (select id from ids where name = 'b2'))) = 'be-org@test.kg'
  and (select count(*) from pg_temp.emails('booking_cancelled_by_organizer', (select id from ids where name = 'b2'))) = 0,
  '4) booking_cancelled_by_tourist to the organizer only');

-- ---------- 5) rejected, completed; the account email when the form has none ----------
select pg_temp.act_as('be000000-0000-0000-0000-000000000001');
insert into ids select 'b3', public.create_booking('be400000-0000-0000-0000-000000000002', 'Aigul', '+996 700 111 222',
  '', (now() at time zone 'Asia/Bishkek')::date + 12, 3, '');
select pg_temp.act_as('be000000-0000-0000-0000-000000000002');
select public.change_booking_status((select id from ids where name = 'b3'), 'rejected', 'Группа набрана');
select pg_temp.act_as_system();
select pg_temp.check(
  (select to_email = 'be-tourist@test.kg' and data ->> 'reason' = 'Группа набрана'
   from pg_temp.emails('booking_rejected', (select id from ids where name = 'b3'))),
  '5) booking_rejected to the account''s email when the form had none, with the reason');

select pg_temp.act_as('be000000-0000-0000-0000-000000000001');
insert into ids select 'b4', public.create_booking('be400000-0000-0000-0000-000000000002', 'Aigul', '+996 700 111 222',
  '', (now() at time zone 'Asia/Bishkek')::date + 1, 1, '');
select pg_temp.act_as('be000000-0000-0000-0000-000000000002');
select public.change_booking_status((select id from ids where name = 'b4'), 'accepted');
select pg_temp.act_as_system();
update public.bookings set desired_date = current_date - 1 where id = (select id from ids where name = 'b4');
select pg_temp.act_as('be000000-0000-0000-0000-000000000002');
select public.change_booking_status((select id from ids where name = 'b4'), 'completed');
select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) from pg_temp.emails('booking_completed', (select id from ids where name = 'b4'))) = 1
  and (select lang from pg_temp.emails('booking_completed', (select id from ids where name = 'b4'))) = 'en',
  '5) booking_completed to the tourist in their language');

-- ---------- 6) an admin cancels: both sides ----------
select pg_temp.act_as('be000000-0000-0000-0000-000000000001');
insert into ids select 'b5', public.create_booking('be400000-0000-0000-0000-000000000002', 'Aigul', '+996 700 111 222',
  '', (now() at time zone 'Asia/Bishkek')::date + 13, 1, '');
select pg_temp.act_as('be000000-0000-0000-0000-000000000003');
select public.admin_change_booking_status((select id from ids where name = 'b5'), 'cancelled', 'Жалоба');
select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) from pg_temp.emails('booking_cancelled_by_tourist', (select id from ids where name = 'b5'))) = 1
  and (select count(*) from pg_temp.emails('booking_cancelled_by_organizer', (select id from ids where name = 'b5'))) = 1,
  '6) after an admin both the organizer and the tourist are told');

-- ---------- 7) demo bookings send nothing ----------
select pg_temp.act_as('be000000-0000-0000-0000-000000000001');
insert into ids select 'b6', public.create_booking('be400000-0000-0000-0000-000000000004', 'Aigul', '+996 700 111 222',
  '', (now() at time zone 'Asia/Bishkek')::date + 14, 1, '');
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from public.booking_emails where booking_id = (select id from ids where name = 'b6')),
  '7) a booking on a demo tour queues no email');

-- ---------- 8) rights ----------
select pg_temp.act_as('be000000-0000-0000-0000-000000000001');
select pg_temp.check_error($$select * from public.booking_emails$$, 'permission denied',
  '8) a signed-in person cannot read the outbox');
select pg_temp.check_error($$select public.booking_emails_claim(10)$$, 'permission denied',
  '8) a signed-in person cannot claim emails');
select pg_temp.check_error($$select public.booking_emails_mark(gen_random_uuid(), true)$$, 'permission denied',
  '8) a signed-in person cannot mark emails');
select pg_temp.check_error($$select * from public.booking_email_settings$$, 'permission denied',
  '8) a signed-in person cannot read the settings (the cron secret)');

-- ---------- 9) the worker: claim, mark, retries ----------
select pg_temp.act_as_service();
create temp table batch as select public.booking_emails_claim(100) as b;
select pg_temp.check(
  (select jsonb_array_length(b) from batch) = (select count(*) from public.booking_emails)
  and (select bool_and(e ->> 'site_url' = 'https://tourricon.app' and e ? 'to' and e ? 'data') from batch, jsonb_array_elements(b) e),
  '9) claim takes every pending email with the site address');
select pg_temp.check(jsonb_array_length(public.booking_emails_claim(100)) = 0, '9) nothing twice');
-- The first booking's two emails: booking_new is sent, booking_accepted fails once.
create temp table marks as
  select (e ->> 'id')::uuid as id, e ->> 'kind' as kind from batch, jsonb_array_elements(b) e
  where (e ->> 'booking_id')::uuid = (select id from ids where name = 'b1');
select public.booking_emails_mark((select id from marks where kind = 'booking_new'), true, null, 're_1');
select public.booking_emails_mark((select id from marks where kind = 'booking_accepted'), false, '500 boom', null);
select pg_temp.act_as_system();
select pg_temp.check(
  (select status = 'sent' and provider_id = 're_1' from public.booking_emails
     where id = (select id from marks where kind = 'booking_new'))
  and (select status = 'pending' and last_error = '500 boom' from public.booking_emails
     where id = (select id from marks where kind = 'booking_accepted')),
  '9) sent is sent; a failure goes back to pending with the error');
update public.booking_emails set attempts = 5 where id = (select id from marks where kind = 'booking_accepted');
select pg_temp.act_as_service();
select pg_temp.check(
  (select count(*) from jsonb_array_elements(public.booking_emails_claim(100)) e
     where (e ->> 'id')::uuid = (select id from marks where kind = 'booking_accepted')) = 1,
  '9) a failed-once email is claimed again');
select public.booking_emails_mark((select id from marks where kind = 'booking_accepted'), false, '500 again', null);
select pg_temp.act_as_system();
select pg_temp.check(
  (select status from public.booking_emails where id = (select id from marks where kind = 'booking_accepted')) = 'failed',
  '9) after five attempts the email is failed');

-- ---------- 10) the ping from the site ----------
select pg_temp.act_as('be000000-0000-0000-0000-000000000001');
select pg_temp.check(public.booking_emails_ping() = true, '10) a signed-in visitor starts the mailer');
select pg_temp.check(public.booking_emails_ping() = false, '10) …but not twice within 10 seconds');
set local role anon;
select pg_temp.check_error($$select public.booking_emails_ping()$$, 'permission denied',
  '10) a guest cannot');

rollback;
