-- Tests for signing in with WhatsApp — supabase/migrations/20261105230000_cc_whatsapp_login.sql
-- (docs/whatsapp.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_whatsapp_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …». The
-- migration runs here (twice), so the database may have it or not.

begin;

\ir ../migrations/20261105230000_cc_whatsapp_login.sql
\ir ../migrations/20261105230000_cc_whatsapp_login.sql

create function pg_temp.act_as(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', 'authenticated')::text end, true);
end $$;

create function pg_temp.act_as_service() returns void language plpgsql as $$
begin
  perform set_config('role', 'service_role', true);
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

create function pg_temp.check_error(_sql text, _code text, _name text) returns void
language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    if position(_code in sqlerrm) <> 1 then
      raise exception 'FAIL: % — unexpected error: %', _name, sqlerrm;
    end if;
    raise notice 'PASS % (%)', _name, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % — no error, expected «%»', _name, _code;
end $$;

-- 1 made by WhatsApp (a service address), 2 an email account, 3 another one.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('a2000000-0000-0000-0000-00000000000' || _n)::uuid
$$;
create function pg_temp.issue(_id text, _phone text, _ip text default 'ip-1') returns jsonb
language sql as $$
  select public.whatsapp_code_issue(_id::uuid, _phone, 'hash-' || _id, 'login', null, '{"lang": "ru"}', _ip)
$$;
create temp table seq (n integer);
grant all on seq to service_role;
insert into seq values (0);
-- A fresh code id each call.
create function pg_temp.next_id() returns text language sql as $$
  update seq set n = n + 1 returning 'a2900000-0000-0000-0000-' || lpad(n::text, 12, '0')
$$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  (pg_temp.u(1), 'wa996555000001@users.tourricon.app', '{"name": "", "provider": "whatsapp"}', now()),
  (pg_temp.u(2), 'wa-email@test.kg', '{"name": "Айдана"}', now()),
  (pg_temp.u(3), 'wa-other@test.kg', '{"name": "Другой"}', now());
update public.profiles set phone = '+996 700 111 222' where id = pg_temp.u(2);

-- ---------- 1) issuing a code ----------
select pg_temp.act_as_service();
select pg_temp.check((pg_temp.issue(pg_temp.next_id(), '0555123456') ->> 'status') = 'invalid_phone',
  '1) a number not in +<country><number>: refused');
select pg_temp.check(
  (select r ->> 'status' = 'ok' and (r ->> 'expires_in')::int = 600 and (r ->> 'resend_in')::int = 60
     from (select pg_temp.issue(pg_temp.next_id(), '+996555000001') r) x),
  '1) a code: ten minutes, again in a minute');
select pg_temp.check(
  (select r ->> 'status' = 'too_soon' and (r ->> 'retry_in')::int between 1 and 60
     from (select pg_temp.issue(pg_temp.next_id(), '+996555000001') r) x),
  '1) again at once: wait');
-- Older codes: the minute passed; five in the hour is the end for the hour.
select pg_temp.act_as_system();
update public.whatsapp_auth_codes set created_at = created_at - interval '2 minutes';
select pg_temp.act_as_service();
do $$ begin
  for i in 1..4 loop
    perform pg_temp.issue(pg_temp.next_id(), '+996555000001', 'ip-' || i);
    perform set_config('role', 'postgres', true);
    update public.whatsapp_auth_codes set created_at = created_at - interval '2 minutes';
    perform set_config('role', 'service_role', true);
  end loop;
end $$;
select pg_temp.check((pg_temp.issue(pg_temp.next_id(), '+996555000001', 'ip-x') ->> 'status') = 'limit',
  '1) five codes in an hour: no more for the hour');
select pg_temp.act_as_system();
update public.whatsapp_auth_codes set created_at = created_at - interval '1 hour' where phone = '+996555000001';
select pg_temp.act_as_service();
select pg_temp.check((pg_temp.issue(pg_temp.next_id(), '+996555000001', 'ip-y') ->> 'status') = 'ok',
  '1) the hour passed: a code again');
-- One place, many numbers: ten an hour.
do $$ begin
  for i in 1..10 loop
    perform pg_temp.issue(pg_temp.next_id(), '+99677700000' || (i % 10), 'ip-shared');
  end loop;
end $$;
select pg_temp.check((pg_temp.issue(pg_temp.next_id(), '+996777000099', 'ip-shared') ->> 'status') = 'limit',
  '1) ten codes from one place in an hour: no more');
-- The site's cap: 500 a day.
select pg_temp.act_as_system();
insert into public.whatsapp_auth_codes (id, phone, code_hash, mode, expires_at, ip_hash)
select gen_random_uuid(), '+7701' || lpad(g::text, 7, '0'), 'x', 'login', now(), 'bulk-' || g
from generate_series(1, 500) g;
select pg_temp.act_as_service();
select pg_temp.check((pg_temp.issue(pg_temp.next_id(), '+996555777777', 'ip-z') ->> 'status') = 'daily_limit',
  '1) 500 codes a day on the site: no more');
select pg_temp.act_as_system();
delete from public.whatsapp_auth_codes where ip_hash like 'bulk-%';
-- Linking: a number of another account is refused before anything is sent.
insert into public.whatsapp_accounts (user_id, phone) values (pg_temp.u(3), '+996555333333');
select pg_temp.act_as_service();
select pg_temp.check(
  (public.whatsapp_code_issue(pg_temp.next_id()::uuid, '+996555333333', 'h', 'link', pg_temp.u(2), '{}', 'ip-l') ->> 'status')
    = 'other_account',
  '1) linking a number of another account: refused');
select pg_temp.check(
  (public.whatsapp_code_issue(pg_temp.next_id()::uuid, '+996555444444', 'h', 'link', null, '{}', 'ip-l') ->> 'status')
    = 'unauthorized',
  '1) linking without an account: refused');

-- ---------- 2) checking it ----------
select pg_temp.issue('a2910000-0000-0000-0000-000000000001', '+996555000002', 'ip-c');
select pg_temp.check(
  (public.whatsapp_code_check('a2910000-0000-0000-0000-000000000001', 'hash-a2910000-0000-0000-0000-000000000001') ->> 'status') = 'expired',
  '2) a code WhatsApp has not taken: not valid');
select public.whatsapp_code_sent('a2910000-0000-0000-0000-000000000001', true);
select pg_temp.check(
  (select r ->> 'status' = 'wrong' and (r ->> 'attempts_left')::int = 4
     from (select public.whatsapp_code_check('a2910000-0000-0000-0000-000000000001', 'nope') r) x),
  '2) a wrong code: four tries left');
select public.whatsapp_code_check('a2910000-0000-0000-0000-000000000001', 'nope') from generate_series(1, 3);
select pg_temp.check(
  (public.whatsapp_code_check('a2910000-0000-0000-0000-000000000001', 'nope') ->> 'status') = 'locked',
  '2) the fifth wrong one: closed');
select pg_temp.check(
  (public.whatsapp_code_check('a2910000-0000-0000-0000-000000000001', 'hash-a2910000-0000-0000-0000-000000000001') ->> 'status') = 'locked',
  '2) …even for the right code');
select pg_temp.act_as_system();
update public.whatsapp_auth_codes set created_at = created_at - interval '2 minutes' where phone = '+996555000002';
select pg_temp.act_as_service();
select pg_temp.issue('a2910000-0000-0000-0000-000000000002', '+996555000002', 'ip-c');
select public.whatsapp_code_sent('a2910000-0000-0000-0000-000000000002', true);
select pg_temp.check(
  (select r ->> 'status' = 'ok' and r ->> 'phone' = '+996555000002' and r ->> 'mode' = 'login'
     and r -> 'intent' ->> 'lang' = 'ru'
     from (select public.whatsapp_code_check('a2910000-0000-0000-0000-000000000002', 'hash-a2910000-0000-0000-0000-000000000002') r) x),
  '2) the right code: ok, with the number and what the person was doing');
select pg_temp.check(
  (public.whatsapp_code_check('a2910000-0000-0000-0000-000000000002', 'hash-a2910000-0000-0000-0000-000000000002') ->> 'status') = 'expired',
  '2) used once only');
select pg_temp.act_as_system();
update public.whatsapp_auth_codes set created_at = created_at - interval '2 minutes' where phone = '+996555000002';
select pg_temp.act_as_service();
select pg_temp.issue('a2910000-0000-0000-0000-000000000003', '+996555000002', 'ip-c');
select public.whatsapp_code_sent('a2910000-0000-0000-0000-000000000003', true);
select pg_temp.act_as_system();
update public.whatsapp_auth_codes set expires_at = now() - interval '1 second' where id = 'a2910000-0000-0000-0000-000000000003';
select pg_temp.act_as_service();
select pg_temp.check(
  (public.whatsapp_code_check('a2910000-0000-0000-0000-000000000003', 'hash-a2910000-0000-0000-0000-000000000003') ->> 'status') = 'expired',
  '2) after ten minutes: expired');

-- ---------- 3) signing in ----------
create temp table first_in as select public.whatsapp_sign_in(pg_temp.u(1), '+996555000001') as r;
grant all on first_in to service_role, authenticated;
select pg_temp.check(
  (select (r ->> 'first_login')::boolean from first_in)
    and (select phone from public.profiles where id = pg_temp.u(1)) = '+996555000001',
  '3) the first sign-in: the number is the account''s, the profile''s phone filled');
select pg_temp.check(
  not (public.whatsapp_sign_in(pg_temp.u(1), '+996555000001') ->> 'first_login')::boolean,
  '3) the next one: not the first');
select pg_temp.check(public.whatsapp_user_by_phone('+996555000001') = pg_temp.u(1),
  '3) the account found by the number');
select public.whatsapp_sign_in(pg_temp.u(2), '+996555000222');
select pg_temp.check(
  (select phone from public.profiles where id = pg_temp.u(2)) = '+996 700 111 222',
  '3) a phone the person wrote in the profile stays');
select pg_temp.check_error(
  format($q$select public.whatsapp_sign_in(%L, '+996555000001')$q$, pg_temp.u(3)),
  'whatsapp_other_account', '3) a number of another account: refused');

-- ---------- 4) the profile page ----------
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select s ->> 'phone' = '+996555000001' and (s ->> 'linked')::boolean and (s ->> 'whatsapp_only_login')::boolean
     from (select public.my_whatsapp_status() s) x),
  '4) the status: linked, the only way in');
select pg_temp.check_error('select public.unlink_whatsapp()', 'whatsapp_only_login',
  '4) the only way in cannot be unlinked');
select pg_temp.act_as_system();
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
values (pg_temp.u(1), 9900061, 9900061, true);
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  not (public.my_telegram_status() ->> 'telegram_only_login')::boolean
    and not (public.my_whatsapp_status() ->> 'whatsapp_only_login')::boolean,
  '4) with both: neither is the only way in');
select public.unlink_telegram();
select pg_temp.check(
  (select count(*) from public.telegram_accounts where user_id = pg_temp.u(1)) = 0,
  '4) Telegram unlinked: WhatsApp is still a way in');
select pg_temp.check((select count(*) from public.whatsapp_accounts) = 1,
  '4) a person reads only their own number');
select pg_temp.act_as(pg_temp.u(2));
select public.unlink_whatsapp();
select pg_temp.check(
  not (public.my_whatsapp_status() ->> 'linked')::boolean,
  '4) an email account unlinks WhatsApp');

-- ---------- 5) the rights ----------
select pg_temp.check_error('select count(*) from public.whatsapp_auth_codes', 'permission denied',
  '5) nobody on the site reads the codes');
select pg_temp.check_error(
  format($q$select public.whatsapp_sign_in(%L, '+996555000555')$q$, pg_temp.u(2)),
  'permission denied', '5) nor signs in by a number');
select pg_temp.check_error(
  $q$select public.whatsapp_code_issue(gen_random_uuid(), '+996555000555', 'h', 'login', null, '{}', 'x')$q$,
  'permission denied', '5) nor issues codes');
select pg_temp.check_error(
  $q$select public.whatsapp_code_check(gen_random_uuid(), 'h')$q$,
  'permission denied', '5) nor checks them');

rollback;
