-- Tests for signing in with WhatsApp by messaging us —
-- supabase/migrations/20261106090000_cc_whatsapp_message_login.sql (docs/whatsapp.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_whatsapp_message_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …». The
-- migrations run here (the new one twice), so the database may have them or not.

begin;

\ir ../migrations/20261105230000_cc_whatsapp_login.sql
\ir ../migrations/20261106090000_cc_whatsapp_message_login.sql
\ir ../migrations/20261106090000_cc_whatsapp_message_login.sql

-- A database that already has 20261118120000_cc_telegram_trip_reminder.sql:
-- its four-argument telegram_notifications_claim() would stand next to the
-- one this migration brings back. These checks are about this migration's version.
drop function if exists public.telegram_notifications_claim(integer, boolean, boolean, boolean);
-- …and 20261126100000_cc_tour_departures.sql's five-argument one.
drop function if exists public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean);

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

-- 1 made by WhatsApp (a number), 2 an email account, 3 another one with a
-- number, 4 made by WhatsApp with a BSUID only, 5 an admin, 6 a moderator,
-- 7 blocked, 8 an email account with a Telegram chat.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('a3000000-0000-0000-0000-00000000000' || _n)::uuid
$$;
-- The request ids and the hashes: «code-<n>» for the code, «poll-<n>» for the browser's secret.
create function pg_temp.rid(_n integer) returns uuid language sql immutable as $$
  select ('a3900000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;
create function pg_temp.issue(_n integer, _mode text default 'login', _link uuid default null,
  _ip text default 'ip-1') returns jsonb
language sql as $$
  select public.whatsapp_request_issue(pg_temp.rid(_n), 'code-' || _n, 'poll-' || _n, _mode, _link,
    '{"lang": "ru", "mode": "tourist"}', _ip)
$$;
create function pg_temp.confirm(_n integer, _phone text, _bsuid text default null) returns jsonb
language sql as $$
  select public.whatsapp_request_confirm('code-' || _n, _phone, _bsuid)
$$;
create function pg_temp.poll(_n integer, _secret text default null) returns jsonb
language sql as $$
  select public.whatsapp_request_poll(pg_temp.rid(_n), coalesce(_secret, 'poll-' || _n))
$$;
create function pg_temp.req_status(_n integer) returns text language sql security definer as $$
  select r.status || ':' || coalesce(r.refuse_reason, '-') || ':' || coalesce(r.user_id::text, '-')
  from public.whatsapp_login_requests r where r.id = pg_temp.rid(_n)
$$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  (pg_temp.u(1), 'wa996555000001@users.tourricon.app', '{"name": "", "provider": "whatsapp"}', now()),
  (pg_temp.u(2), 'wam-email@test.kg', '{"name": "Айдана"}', now()),
  (pg_temp.u(3), 'wam-other@test.kg', '{"name": "Другой"}', now()),
  (pg_temp.u(4), 'wa-us-13491208655302741918@users.tourricon.app', '{"name": "", "provider": "whatsapp"}', now()),
  (pg_temp.u(5), 'wam-admin@test.kg', '{"name": "Админ"}', now()),
  (pg_temp.u(6), 'wam-moderator@test.kg', '{"name": "Модератор"}', now()),
  (pg_temp.u(7), 'wam-blocked@test.kg', '{"name": "Заблокирован"}', now()),
  (pg_temp.u(8), 'wam-telegram@test.kg', '{"name": "С Телеграмом"}', now());
update public.profiles set is_admin = true where id = pg_temp.u(5);
update public.profiles set is_moderator = true where id = pg_temp.u(6);
update public.profiles set status = 'blocked' where id = pg_temp.u(7);
update public.profiles set preferred_language = 'en' where id = pg_temp.u(8);
insert into public.whatsapp_accounts (user_id, phone, bsuid) values
  (pg_temp.u(1), '+996555000001', null),
  (pg_temp.u(3), '+996555333333', null),
  (pg_temp.u(4), null, 'US.13491208655302741918'),
  (pg_temp.u(5), '+996555000005', null),
  (pg_temp.u(6), '+996555000006', null),
  (pg_temp.u(7), '+996555000007', null),
  (pg_temp.u(8), '+996555000008', null);
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
values (pg_temp.u(8), 9900081, 9900081, true);

-- ---------- 1) issuing a request ----------
select pg_temp.act_as_service();
select pg_temp.check((pg_temp.issue(900, 'link', null) ->> 'status') = 'unauthorized',
  '1) linking without an account: refused');
select pg_temp.check((public.whatsapp_request_issue(pg_temp.rid(901), 'c', 'p', 'other', null, '{}', 'ip') ->> 'status')
  = 'unauthorized', '1) an unknown mode: refused');
select pg_temp.check(
  (select r ->> 'status' = 'ok' and (r ->> 'expires_in')::int = 600 and r ->> 'id' = pg_temp.rid(1)::text
     from (select pg_temp.issue(1) r) x),
  '1) a request: ten minutes');
select pg_temp.check(
  (select r.status = 'pending' and r.mode = 'login' and r.link_user_id is null and r.intent ->> 'lang' = 'ru'
     from public.whatsapp_login_requests r where r.id = pg_temp.rid(1)),
  '1) …pending, with what the person was doing');
-- One place: twenty an hour.
do $$ begin
  for i in 101..119 loop
    perform pg_temp.issue(i, 'login', null, 'ip-shared');
  end loop;
end $$;
select pg_temp.check((pg_temp.issue(120, 'login', null, 'ip-shared') ->> 'status') = 'ok',
  '1) the twentieth request from one place: still fine');
select pg_temp.check((pg_temp.issue(121, 'login', null, 'ip-shared') ->> 'status') = 'limit',
  '1) the twenty-first: no more for the hour');
select pg_temp.act_as_system();
update public.whatsapp_login_requests set created_at = created_at - interval '61 minutes' where ip_hash = 'ip-shared';
select pg_temp.act_as_service();
select pg_temp.check((pg_temp.issue(122, 'login', null, 'ip-shared') ->> 'status') = 'ok',
  '1) the hour passed: again');
-- One linking account: ten an hour.
do $$ begin
  for i in 131..140 loop
    perform pg_temp.issue(i, 'link', pg_temp.u(2), 'ip-link-' || i);
  end loop;
end $$;
select pg_temp.check((pg_temp.issue(141, 'link', pg_temp.u(2), 'ip-link-x') ->> 'status') = 'limit',
  '1) ten linking requests of one account in an hour: no more');
select pg_temp.check((pg_temp.issue(142, 'link', pg_temp.u(3), 'ip-link-y') ->> 'status') = 'ok',
  '1) …another account is not held by it');
select pg_temp.act_as_system();
update public.whatsapp_login_requests set created_at = created_at - interval '61 minutes' where link_user_id = pg_temp.u(2);
select pg_temp.act_as_service();
-- The site: 5000 a day.
select pg_temp.act_as_system();
insert into public.whatsapp_login_requests (id, code_hash, poll_hash, mode, expires_at, ip_hash)
select gen_random_uuid(), 'bulk-code-' || g, 'bulk-poll-' || g, 'login', now(), 'bulk-' || (g % 50)
from generate_series(1, 5000) g;
select pg_temp.act_as_service();
select pg_temp.check((pg_temp.issue(143, 'login', null, 'ip-day') ->> 'status') = 'daily_limit',
  '1) 5000 requests a day on the site: no more');
select pg_temp.act_as_system();
delete from public.whatsapp_login_requests where code_hash like 'bulk-code-%';
-- Old rows go on the way.
insert into public.whatsapp_login_requests (id, code_hash, poll_hash, mode, expires_at, created_at)
values (pg_temp.rid(999), 'old-code', 'old-poll', 'login', now() - interval '3 days', now() - interval '3 days');
select pg_temp.act_as_service();
select pg_temp.issue(2);
select pg_temp.check(not exists (select 1 from public.whatsapp_login_requests where code_hash = 'old-code'),
  '1) a request older than two days is deleted on the way');

-- ---------- 2) confirming: the codes that do not count ----------
select pg_temp.check((pg_temp.confirm(777, '+996555000001') ->> 'status') = 'not_found',
  '2) an unknown code: not found');
select pg_temp.check((public.whatsapp_request_confirm('code-1', null, null) ->> 'status') = 'not_found',
  '2) a message without a sender: not found');
select pg_temp.check((pg_temp.confirm(1, '996555000001') ->> 'status') = 'not_found',
  '2) a sender that is not +<digits>: not found');
select pg_temp.act_as_system();
update public.whatsapp_login_requests set expires_at = now() - interval '1 second' where id = pg_temp.rid(2);
select pg_temp.act_as_service();
select pg_temp.check((pg_temp.confirm(2, '+996555000001') ->> 'status') = 'not_found',
  '2) an expired code: not found');
select pg_temp.check((pg_temp.poll(2) ->> 'status') = 'expired',
  '2) …and the browser is told it expired');

-- ---------- 3) signing in ----------
-- By the number.
select pg_temp.check(
  (select r ->> 'status' = 'confirmed' and r ->> 'user_id' = pg_temp.u(1)::text and r ->> 'mode' = 'login'
      and not (r ->> 'first_login')::boolean and r ->> 'request_id' = pg_temp.rid(1)::text
     from (select pg_temp.confirm(1, '+996555000001') r) x),
  '3) a message from a known number: confirmed for its account');
select pg_temp.check(pg_temp.req_status(1) = 'confirmed:-:' || pg_temp.u(1),
  '3) …the request remembers the account');
select pg_temp.check((pg_temp.confirm(1, '+996555000001') ->> 'status') = 'not_found',
  '3) the same message again (a retry from Meta): nothing changes');
select pg_temp.check(pg_temp.req_status(1) = 'confirmed:-:' || pg_temp.u(1),
  '3) …still confirmed');
-- The browser takes it once.
select pg_temp.check((pg_temp.poll(1, 'wrong') ->> 'status') = 'not_found',
  '3) a poll with another secret: nothing');
select pg_temp.check(
  (select r ->> 'status' = 'confirmed' and r ->> 'user_id' = pg_temp.u(1)::text and r ->> 'phone' = '+996555000001'
      and r ->> 'bsuid' is null and r -> 'intent' ->> 'mode' = 'tourist'
     from (select pg_temp.poll(1) r) x),
  '3) the poll: the account, the sender, what the person was doing');
select pg_temp.check((pg_temp.poll(1) ->> 'status') = 'not_found',
  '3) the second poll: nothing — one token per request');
select pg_temp.check(pg_temp.req_status(1) = 'consumed:-:' || pg_temp.u(1),
  '3) …the request is consumed');
select pg_temp.check((pg_temp.confirm(1, '+996555000001') ->> 'status') = 'not_found',
  '3) a consumed code is never confirmed again');
-- By the BSUID.
select pg_temp.issue(3);
select pg_temp.check(
  (select r ->> 'status' = 'confirmed' and r ->> 'user_id' = pg_temp.u(4)::text
     from (select pg_temp.confirm(3, null, 'US.13491208655302741918') r) x),
  '3) a message with a BSUID only: the account by it');
select pg_temp.check(
  (select r ->> 'phone' is null and r ->> 'bsuid' = 'US.13491208655302741918'
     from (select pg_temp.poll(3) r) x),
  '3) …the poll carries the BSUID');
-- By both: the BSUID is backfilled when the function signs the person in.
select pg_temp.issue(4);
select pg_temp.check(
  (select r ->> 'status' = 'confirmed' and r ->> 'user_id' = pg_temp.u(1)::text
     from (select pg_temp.confirm(4, '+996555000001', 'US.10000000000000000001') r) x),
  '3) a message with the number and a BSUID: the account by the number');
select pg_temp.poll(4);
create temp table both_in as
  select public.whatsapp_sign_in_identity(pg_temp.u(1), '+996555000001', 'US.10000000000000000001') as r;
grant all on both_in to service_role;
select pg_temp.check(
  not (select (r ->> 'first_login')::boolean from both_in)
    and (select a.bsuid from public.whatsapp_accounts a where a.user_id = pg_temp.u(1)) = 'US.10000000000000000001',
  '3) the sign-in writes the BSUID next to the number');
select pg_temp.check(public.whatsapp_user_by_bsuid('US.10000000000000000001') = pg_temp.u(1),
  '3) …and the account is found by it from now on');
select public.whatsapp_sign_in_identity(pg_temp.u(1), null, 'US.10000000000000000001');
select pg_temp.check(
  (select a.phone = '+996555000001' and a.bsuid = 'US.10000000000000000001'
     from public.whatsapp_accounts a where a.user_id = pg_temp.u(1)),
  '3) a later sign-in by the BSUID alone keeps the number');
-- A newcomer: no account yet, the edge function makes it.
select pg_temp.issue(5);
select pg_temp.check(
  (select r ->> 'status' = 'confirmed' and r ->> 'user_id' is null and (r ->> 'first_login')::boolean
     from (select pg_temp.confirm(5, '+996555000055') r) x),
  '3) a message from a new number: confirmed without an account');
select pg_temp.check(
  (select r ->> 'status' = 'confirmed' and r ->> 'user_id' is null and r ->> 'phone' = '+996555000055'
     from (select pg_temp.poll(5) r) x),
  '3) …the poll hands the number over for the account to be made');
create temp table first_in as
  select public.whatsapp_sign_in_identity(pg_temp.u(2), '+996555000055', null) as r;
grant all on first_in to service_role;
select pg_temp.check(
  (select (r ->> 'first_login')::boolean from first_in)
    and (select phone from public.profiles where id = pg_temp.u(2)) = '+996555000055',
  '3) the first sign-in: the number is the account''s, the profile''s phone filled');
select pg_temp.check_error(
  format($q$select public.whatsapp_sign_in_identity(%L, '+996555000055', null)$q$, pg_temp.u(3)),
  'whatsapp_other_account', '3) a number of another account: refused');
select pg_temp.check_error(
  format($q$select public.whatsapp_sign_in_identity(%L, null, 'US.13491208655302741918')$q$, pg_temp.u(3)),
  'whatsapp_other_account', '3) a BSUID of another account: refused');
select pg_temp.check_error(
  format($q$select public.whatsapp_sign_in_identity(%L, null, null)$q$, pg_temp.u(3)),
  'whatsapp_invalid_identity', '3) a sign-in without an identity: refused');
select pg_temp.check_error(
  format($q$select public.whatsapp_sign_in_identity(%L, null, 'x')$q$, pg_temp.u(3)),
  'whatsapp_invalid_identity', '3) a BSUID that is not one: refused');
-- The paid flow's function is as it was.
select pg_temp.check(
  not (public.whatsapp_sign_in(pg_temp.u(3), '+996555333333') ->> 'first_login')::boolean,
  '3) whatsapp_sign_in() of the code flow still works');

-- ---------- 4) refused ----------
select pg_temp.issue(6);
select pg_temp.check(
  (select r ->> 'status' = 'refused' and r ->> 'reason' = 'blocked' from (select pg_temp.confirm(6, '+996555000007') r) x),
  '4) a blocked account: refused');
select pg_temp.check(
  (select r ->> 'status' = 'refused' and r ->> 'reason' = 'blocked' from (select pg_temp.poll(6) r) x),
  '4) …and the browser is told why');
select pg_temp.check((pg_temp.confirm(6, '+996555000007') ->> 'status') = 'not_found',
  '4) …a retry changes nothing');
select pg_temp.issue(7);
select pg_temp.check(
  (select r ->> 'status' = 'refused' and r ->> 'reason' = 'privileged_account'
     from (select pg_temp.confirm(7, '+996555000005') r) x),
  '4) an administrator: refused (nobody can ask «was it you?»)');
select pg_temp.issue(8);
select pg_temp.check(
  (select r ->> 'status' = 'refused' and r ->> 'reason' = 'privileged_account'
     from (select pg_temp.confirm(8, '+996555000006') r) x),
  '4) a moderator: refused');
select pg_temp.check((pg_temp.poll(8) ->> 'reason') = 'privileged_account',
  '4) …the browser learns it');
select pg_temp.check(
  (select count(*) from public.whatsapp_accounts a where a.user_id in (pg_temp.u(5), pg_temp.u(6)) and a.last_login_at is not null) = 0,
  '4) no sign-in was written for them');

-- ---------- 5) linking ----------
select pg_temp.issue(9, 'link', pg_temp.u(2));
select pg_temp.check(
  (select r ->> 'status' = 'refused' and r ->> 'reason' = 'other_account'
     from (select pg_temp.confirm(9, '+996555333333') r) x),
  '5) linking a number of another account: refused');
select pg_temp.check(
  (select r ->> 'status' = 'refused' and r ->> 'reason' = 'other_account' from (select pg_temp.poll(9) r) x),
  '5) …the browser is told');
select pg_temp.issue(10, 'link', pg_temp.u(2));
select pg_temp.check(
  (select r ->> 'status' = 'refused' and r ->> 'reason' = 'other_account'
     from (select pg_temp.confirm(10, null, 'US.13491208655302741918') r) x),
  '5) linking a BSUID of another account: refused');
select pg_temp.act_as_system();
delete from public.whatsapp_accounts where user_id = pg_temp.u(2);
update public.profiles set phone = null where id = pg_temp.u(2);
select pg_temp.act_as_service();
select pg_temp.issue(11, 'link', pg_temp.u(2));
select pg_temp.check(
  (select r ->> 'status' = 'linked' and r ->> 'user_id' = pg_temp.u(2)::text and (r ->> 'first_login')::boolean
     from (select pg_temp.confirm(11, '+996555000222', 'US.20000000000000000002') r) x),
  '5) linking: bound at once');
select pg_temp.check(
  (select a.phone = '+996555000222' and a.bsuid = 'US.20000000000000000002'
     from public.whatsapp_accounts a where a.user_id = pg_temp.u(2))
    and (select phone from public.profiles where id = pg_temp.u(2)) = '+996555000222',
  '5) …the number and the BSUID are the account''s, the profile''s phone filled');
select pg_temp.check((pg_temp.poll(11) ->> 'status') = 'linked' and (pg_temp.poll(11) ->> 'status') = 'linked',
  '5) the browser sees «linked», as often as it asks');
select pg_temp.check(pg_temp.req_status(11) = 'consumed:-:' || pg_temp.u(2),
  '5) …the request is consumed');
select pg_temp.issue(12, 'link', pg_temp.u(2));
select pg_temp.check((pg_temp.confirm(12, '+996555000222') ->> 'status') = 'linked',
  '5) linking one''s own number again: fine');

-- ---------- 6) the poll's states ----------
select pg_temp.issue(13);
select pg_temp.check((pg_temp.poll(13) ->> 'status') = 'pending', '6) nothing yet: pending');
select pg_temp.check((pg_temp.poll(777) ->> 'status') = 'not_found', '6) an unknown request: nothing');
select pg_temp.check((public.whatsapp_request_poll(pg_temp.rid(13), '') ->> 'status') = 'not_found',
  '6) an empty secret: nothing');

-- ---------- 7) the profile page ----------
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(
  (select (s ->> 'linked')::boolean and s ->> 'phone' is null and (s ->> 'bsuid_only')::boolean
      and (s ->> 'whatsapp_only_login')::boolean
     from (select public.my_whatsapp_status() s) x),
  '7) a BSUID-only account: linked, no number, the only way in');
select pg_temp.check_error('select public.unlink_whatsapp()', 'whatsapp_only_login',
  '7) …cannot be unlinked while it is the only way in');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select (s ->> 'linked')::boolean and s ->> 'phone' = '+996555000222' and not (s ->> 'bsuid_only')::boolean
     from (select public.my_whatsapp_status() s) x),
  '7) an account with a number: not bsuid_only');
select pg_temp.act_as_system();
update public.whatsapp_accounts set phone = null where user_id = pg_temp.u(2);
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((public.my_whatsapp_status() ->> 'bsuid_only')::boolean,
  '7) the number hidden: bsuid_only');
select public.unlink_whatsapp();
select pg_temp.check(not (public.my_whatsapp_status() ->> 'linked')::boolean,
  '7) an email account unlinks a BSUID-only WhatsApp');

-- ---------- 8) Telegram ----------
select pg_temp.act_as_service();
select pg_temp.issue(14);
select pg_temp.confirm(14, '+996555000008');
select pg_temp.check(
  (select count(*) from public.telegram_notifications n
     where n.kind = 'whatsapp_login' and n.user_id = pg_temp.u(8) and n.chat_id = 9900081 and n.lang = 'en'
       and n.dedupe_key = 'whatsapp_login:' || pg_temp.rid(14)) = 1,
  '8) a sign-in into an account with a Telegram chat: «Новый вход» queued, in the person''s language');
select pg_temp.check(
  (select count(*) from public.telegram_notifications n where n.kind = 'whatsapp_login' and n.user_id = pg_temp.u(1)) = 0,
  '8) an account without a chat: nothing queued');
select pg_temp.check(
  (select count(*) from jsonb_array_elements(public.telegram_notifications_claim(50, true, false)) j
     where j ->> 'kind' = 'whatsapp_login') = 0,
  '8) a mailer that does not know the kind does not get it');
select pg_temp.check(
  (select count(*) from jsonb_array_elements(public.telegram_notifications_claim(50, true, true)) j
     where j ->> 'kind' = 'whatsapp_login' and (j ->> 'user_id')::uuid = pg_temp.u(8)) = 1,
  '8) …the one that does, does');
select pg_temp.act_as_system();
update public.telegram_accounts set bot_blocked_at = now() where user_id = pg_temp.u(8);
select pg_temp.act_as_service();
select pg_temp.issue(15);
select pg_temp.confirm(15, '+996555000008');
select pg_temp.check(
  (select count(*) from public.telegram_notifications n where n.kind = 'whatsapp_login' and n.user_id = pg_temp.u(8)) = 1,
  '8) the bot blocked: nothing more is queued');

-- ---------- 9) the rights ----------
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error('select count(*) from public.whatsapp_login_requests', 'permission denied',
  '9) nobody on the site reads the requests');
select pg_temp.check_error(
  $q$select public.whatsapp_request_issue(gen_random_uuid(), 'c', 'p', 'login', null, '{}', 'x')$q$,
  'permission denied', '9) nor issues them');
select pg_temp.check_error($q$select public.whatsapp_request_confirm('c', '+996555000001', null)$q$,
  'permission denied', '9) nor confirms them');
select pg_temp.check_error($q$select public.whatsapp_request_poll(gen_random_uuid(), 'p')$q$,
  'permission denied', '9) nor polls them');
select pg_temp.check_error(
  format($q$select public.whatsapp_sign_in_identity(%L, '+996555000001', null)$q$, pg_temp.u(2)),
  'permission denied', '9) nor signs in by an identity');
select pg_temp.check_error($q$select public.whatsapp_user_by_bsuid('US.1')$q$,
  'permission denied', '9) nor looks accounts up by a BSUID');
select pg_temp.act_as_anon();
select pg_temp.check_error($q$select public.whatsapp_request_poll(gen_random_uuid(), 'p')$q$,
  'permission denied', '9) a guest neither');
select pg_temp.check_error($q$select public.whatsapp_request_confirm('c', '+996555000001', null)$q$,
  'permission denied', '9) …nor confirms');

rollback;
