-- Tests for the site's error log — supabase/migrations/20261129210000_cc_app_errors.sql
-- and 20261201160000_cc_app_errors_limits.sql (docs/errors.md; health audit
-- HA-0041): who may write and read app_errors, what is cleaned out of a
-- report, the limits of the server, of signed-in users and of guests — each
-- its own, a guest's by the sender — and the purge.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_app_errors_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if not coalesce(_ok, false) then
    raise exception 'FAIL %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.act_as(_uid uuid, _role text default 'authenticated') returns void language plpgsql as $$
begin
  perform set_config('role', _role, true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', _role)::text end, true);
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

create function pg_temp.report(_fp text, _message text default 'TypeError: x is undefined')
returns void language sql as $$
  select public.report_client_error(_fp, _message, null, '/tours', 'abc1234', 'ru', 'Test')
$$;

create function pg_temp.n(_fp text) returns bigint language sql security definer as $$
  select count(*) from public.app_errors where fingerprint = _fp
$$;

-- A clean table: the limits count every row of the last 10 minutes.
select pg_temp.owner();
delete from public.app_errors where true;
insert into auth.users (id, email) values ('7c000000-0000-4000-8000-000000000001', 'errors-user@e2e.kg');

-- ---------- 1) rights ----------
select pg_temp.act_as(null, 'anon');
select pg_temp.report('fp-guest');
select pg_temp.check(pg_temp.n('fp-guest') = 1, '1) a guest reports an error');
select pg_temp.check(pg_temp.error_of('select count(*) from public.app_errors') like '%permission denied%',
  '1) a guest cannot read app_errors');
select pg_temp.check(pg_temp.error_of($$insert into public.app_errors (source, fingerprint) values ('client', 'x')$$)
  like '%permission denied%', '1) a guest cannot write app_errors directly');
select pg_temp.check(pg_temp.error_of($$select public.report_server_error('ssr', 'x', 'm', null, '/', null, null, null)$$)
  like '%permission denied%', '1) a guest cannot report a server error');
select pg_temp.check(pg_temp.error_of('select public.app_errors_purge()') like '%permission denied%',
  '1) a guest cannot purge');

select pg_temp.act_as('7c000000-0000-4000-8000-000000000001');
select pg_temp.report('fp-user');
select pg_temp.check(pg_temp.error_of('select count(*) from public.app_errors') like '%permission denied%',
  '1) a signed-in user cannot read app_errors');
select pg_temp.check(pg_temp.error_of($$select public.report_server_error('ssr', 'x', 'm', null, '/', null, null, null)$$)
  like '%permission denied%', '1) a signed-in user cannot report a server error');

select pg_temp.owner();
select pg_temp.check((select user_id from public.app_errors where fingerprint = 'fp-user')
  = '7c000000-0000-4000-8000-000000000001', '1) the signed-in user is written as user_id = auth.uid()');
select pg_temp.check((select user_id is null and source = 'client' from public.app_errors where fingerprint = 'fp-guest'),
  '1) a guest''s report has no user and source client');

select pg_temp.act_as(null, 'service_role');
select public.report_server_error('ssr', 'fp-ssr', 'Error: boom', 'Error: boom\n    at x (/srv/a.js:1)', '/tours?q=1', 'abc1234', null, null);
select public.report_server_error('nonsense', 'fp-bad-source', 'Error', null, '/', null, null, null);
select pg_temp.owner();
select pg_temp.check((select source = 'ssr' and path = '/tours' from public.app_errors where fingerprint = 'fp-ssr'),
  '1) the server reports with source ssr');
select pg_temp.check(pg_temp.n('fp-bad-source') = 0, '1) an unknown source is dropped');

-- ---------- 2) cleaning ----------
-- A signed-in user's report: the full lengths.
select pg_temp.act_as('7c000000-0000-4000-8000-000000000001');
select public.report_client_error('fp-clean',
  -- A made-up JWT ({"alg":"HS256"}.{"sub":"1"}."signature"), put together here
  -- so that secret scanners do not take the file for a leak.
  'Bad token ' || concat_ws('.', 'eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxIn0', 'c2lnbmF0dXJl')
    || ' and sb_' || 'secret_AbCdEf1234567890',
  'Error\n    at f (https://tourricon.com/assets/a.js:1)\n    key 0123456789abcdef0123456789abcdef '
    || 'b64 QWxhZGRpbjpvcGVuIHNlc2FtZQQWxhZGRpbjpvcGVuIHNlc2FtZQ1==',
  '/tours/ala-kul?token=secret#top', ' abc1234 ', 'ru-RU-extra-long', repeat('U', 400));
select public.report_client_error(null, repeat('m', 900), repeat('s', 9000), '/' || repeat('p', 900), repeat('r', 90), 'ru', 'x');
select public.report_client_error('bad fingerprint with spaces!', 'Error: first line' || chr(10) || 'second', null, null, null, null, null);
-- A guest's report is shorter.
select pg_temp.act_as(null, 'anon');
select public.report_client_error('fp-guest-long', repeat('g', 900), repeat('s', 9000), '/' || repeat('p', 900),
  repeat('r', 90), 'ru', repeat('U', 400));
select public.report_client_error('fp-guest-clean', 'Bad token sb_' || 'secret_AbCdEf1234567890', null,
  '/tours?token=secret#top', null, null, null);
select pg_temp.owner();
select pg_temp.check((select message = 'Bad token [token] and [token]' from public.app_errors where fingerprint = 'fp-clean'),
  '2) a JWT and a Supabase key in the message become [token]');
select pg_temp.check((select stack not like '%0123456789abcdef%' and stack not like '%QWxhZGRp%'
    and stack like '%[token]%' and stack like '%tourricon.com/assets/a.js:1%'
  from public.app_errors where fingerprint = 'fp-clean'),
  '2) a hex and a base64 string in the stack become [token], the frame stays');
select pg_temp.check((select path = '/tours/ala-kul' from public.app_errors where fingerprint = 'fp-clean'),
  '2) the path loses its query string and hash');
select pg_temp.check((select release = 'abc1234' and lang = 'ru-RU-ex' and char_length(user_agent) = 300
  from public.app_errors where fingerprint = 'fp-clean'), '2) release trimmed, lang and user agent clipped');
select pg_temp.check((select char_length(message) = 500 and char_length(stack) = 4000 and char_length(path) = 500
    and char_length(release) = 40 and fingerprint ~ '^[0-9a-f]{32}$'
  from public.app_errors where message like 'mmm%'), '2) long fields are clipped; no fingerprint — one is made');
select pg_temp.check((select fingerprint = md5('client:Error: first line') from public.app_errors where message like 'Error: first line%'),
  '2) a fingerprint that is not one is replaced by the source and the first line');
select pg_temp.check((select char_length(message) = 300 and char_length(stack) = 1500 and char_length(path) = 300
    and char_length(user_agent) = 200 and char_length(release) = 40
  from public.app_errors where fingerprint = 'fp-guest-long'),
  '2) a guest''s report is shorter: message 300, stack 1500, path 300, user agent 200');
select pg_temp.check((select message = 'Bad token [token]' and path = '/tours' from public.app_errors
  where fingerprint = 'fp-guest-clean'), '2) …and cleaned the same way');

-- ---------- 3) limits ----------
-- Who sends a guest's report: the address Cloudflare gives, as a hash.
create function pg_temp.from_ip(_ip text) returns void language sql as $$
  select set_config('request.headers',
    case when _ip is null then '' else json_build_object('cf-connecting-ip', _ip)::text end, true)
$$;
create function pg_temp.guests() returns bigint language sql security definer as $$
  select count(*) from public.app_errors where source = 'client' and user_id is null
    and created_at > now() - interval '10 minutes'
$$;
select pg_temp.owner();
delete from public.app_errors where true;

-- 3a) the sender
select pg_temp.check(public._app_error_sender() = 'unknown', '3a) no address: the sender «unknown»');
select pg_temp.from_ip('203.0.113.7');
select pg_temp.check(public._app_error_sender() = md5('app_errors:203.0.113.7')
  and public._app_error_sender() !~ '203', '3a) the address is kept as a hash');
select set_config('request.headers', '{"x-forwarded-for": "198.51.100.9, 10.0.0.1"}', true);
select pg_temp.check(public._app_error_sender() = md5('app_errors:198.51.100.9'),
  '3a) without Cloudflare: the first address of x-forwarded-for');
select set_config('request.headers', '{"cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "1.2.3.4"}', true);
select pg_temp.check(public._app_error_sender() = md5('app_errors:203.0.113.7'),
  '3a) cf-connecting-ip comes before x-forwarded-for, which the sender writes');
select pg_temp.from_ip('2001:db8:1:2:aaaa:bbbb:cccc:dddd');
create temp table v6 as select public._app_error_sender() as sender;
select pg_temp.from_ip('2001:db8:1:2::1');
select pg_temp.check(public._app_error_sender() = (select sender from v6), '3a) IPv6: one /64 is one sender');
select pg_temp.from_ip('2001:db8:1:3::1');
select pg_temp.check(public._app_error_sender() <> (select sender from v6), '3a) …another /64 is another');
select pg_temp.from_ip('not an address');
select pg_temp.check(public._app_error_sender() = md5('app_errors:not an address'), '3a) not an address: taken as text');

-- 3b) a guest: by the sender, whatever the fingerprint and the text
select pg_temp.act_as(null, 'anon');
select pg_temp.from_ip('203.0.113.7');
select pg_temp.report('fp-g-' || i, 'Error: text ' || i) from generate_series(1, 25) i;
select pg_temp.check(pg_temp.guests() = 10,
  '3b) a guest: 10 rows in 10 minutes from one address — a new fingerprint and a new text do not help');
select pg_temp.owner();
select pg_temp.check((select bool_and(sender = md5('app_errors:203.0.113.7')) from public.app_errors),
  '3b) a guest''s row keeps the sender');
select pg_temp.act_as(null, 'anon');
select pg_temp.from_ip('203.0.113.8');
select pg_temp.report('fp-g-other');
select pg_temp.check(pg_temp.n('fp-g-other') = 1, '3b) another address is written');
-- Rows older than 10 minutes do not count for the 10 — they do for the day's 50.
select pg_temp.owner();
update public.app_errors set created_at = now() - interval '11 minutes' where sender = md5('app_errors:203.0.113.7');
select pg_temp.act_as(null, 'anon');
select pg_temp.from_ip('203.0.113.7');
select pg_temp.report('fp-g-later');
select pg_temp.check(pg_temp.n('fp-g-later') = 1, '3b) after 10 minutes the same address is written again');
select pg_temp.owner();
insert into public.app_errors (source, fingerprint, message, sender, created_at)
select 'client', 'fp-g-day-' || i, 'day', md5('app_errors:203.0.113.7'), now() - interval '2 hours'
from generate_series(1, 39) i;
select pg_temp.act_as(null, 'anon');
select pg_temp.report('fp-g-day-end');
select pg_temp.check(pg_temp.n('fp-g-day-end') = 0, '3b) 50 rows a day from one address, the rest dropped silently');
select pg_temp.from_ip('203.0.113.8');
select pg_temp.report('fp-g-other-2');
select pg_temp.check(pg_temp.n('fp-g-other-2') = 1, '3b) …another address is still written');

-- 3c) all guests together: 60 in 10 minutes, 2000 a day
select pg_temp.owner();
delete from public.app_errors where true;
select pg_temp.act_as(null, 'anon');
select pg_temp.from_ip('198.51.100.' || a), pg_temp.report('fp-many-' || a || '-' || k)
from generate_series(1, 9) a, generate_series(1, 9) k;
select pg_temp.check(pg_temp.guests() = 60,
  '3c) guests from many addresses: 60 rows in 10 minutes in all, the rest dropped silently');
select pg_temp.owner();
delete from public.app_errors where true;
insert into public.app_errors (source, fingerprint, message, sender, created_at)
select 'client', 'fp-yesterday', 'day', md5('app_errors:day-' || i), now() - interval '5 hours'
from generate_series(1, 2000) i;
select pg_temp.act_as(null, 'anon');
select pg_temp.from_ip('198.51.100.200');
select pg_temp.report('fp-day-full');
select pg_temp.check(pg_temp.n('fp-day-full') = 0, '3c) guests: 2000 rows a day in all');

-- 3d) the flood of guests takes nothing from the server and from signed-in users (HA-0041)
select pg_temp.act_as(null, 'service_role');
select public.report_server_error('ssr', 'fp-real-ssr', 'Error: real server crash', null, '/tours', 'abc1234', null, null);
select public.report_server_error('edge', 'fp-real-edge', 'Error: real worker crash', null, null, null, null, null);
select pg_temp.act_as('7c000000-0000-4000-8000-000000000001');
select pg_temp.report('fp-real-client', 'TypeError: real bug');
select pg_temp.owner();
select pg_temp.check(pg_temp.n('fp-real-ssr') = 1 and pg_temp.n('fp-real-edge') = 1,
  '3d) with the guests'' limit spent the server''s errors are written');
select pg_temp.check(pg_temp.n('fp-real-client') = 1, '3d) …and a signed-in user''s');
select pg_temp.check((select sender is null from public.app_errors where fingerprint = 'fp-real-client'),
  '3d) only a guest''s row keeps a sender');

-- 3e) the server: 20 per fingerprint, 300 in all — its own rows only
delete from public.app_errors where true;
select pg_temp.act_as(null, 'anon');
select pg_temp.from_ip('203.0.113.' || a), pg_temp.report('fp-ssr-loop') from generate_series(1, 5) a, generate_series(1, 5);
select pg_temp.act_as(null, 'service_role');
select public.report_server_error('ssr', 'fp-ssr-loop', 'Error: loop', null, '/', null, null, null) from generate_series(1, 25);
select pg_temp.owner();
select pg_temp.check((select count(*) from public.app_errors where fingerprint = 'fp-ssr-loop' and source = 'ssr') = 20,
  '3e) the server: 20 rows per fingerprint in 10 minutes; a guest''s rows with that fingerprint do not count');
select pg_temp.act_as(null, 'service_role');
select public.report_server_error('edge', 'fp-ssr-flood-' || i, 'Error', null, '/', null, null, null) from generate_series(1, 400) i;
select pg_temp.owner();
select pg_temp.check((select count(*) from public.app_errors where source in ('ssr', 'edge')) = 300,
  '3e) the server: 300 rows in 10 minutes in all');

-- 3f) a signed-in user: 20 per account, 20 per fingerprint, 300 in all
delete from public.app_errors where true;
insert into auth.users (id, email)
select ('7c000000-0000-4000-8000-0000000001' || lpad(i::text, 2, '0'))::uuid, 'errors-user-' || i || '@e2e.kg'
from generate_series(1, 20) i;
select pg_temp.act_as('7c000000-0000-4000-8000-000000000001');
select pg_temp.report('fp-u-' || i) from generate_series(1, 25) i;
select pg_temp.owner();
select pg_temp.check((select count(*) from public.app_errors
  where user_id = '7c000000-0000-4000-8000-000000000001') = 20,
  '3f) a signed-in user: 20 rows per account in 10 minutes, whatever the fingerprint');
select pg_temp.act_as('7c000000-0000-4000-8000-000000000101');
select pg_temp.report('fp-u-1');
select pg_temp.check(pg_temp.n('fp-u-1') = 2, '3f) another account is written');
select pg_temp.owner();
delete from public.app_errors where true;
select pg_temp.act_as(('7c000000-0000-4000-8000-0000000001' || lpad(u::text, 2, '0'))::uuid), pg_temp.report('fp-u-same')
from generate_series(1, 3) u, generate_series(1, 10);
select pg_temp.owner();
select pg_temp.check(pg_temp.n('fp-u-same') = 20, '3f) signed-in users: 20 rows per fingerprint in 10 minutes');
delete from public.app_errors where true;
select pg_temp.act_as(('7c000000-0000-4000-8000-0000000001' || lpad(u::text, 2, '0'))::uuid),
  pg_temp.report('fp-u-all-' || u || '-' || k)
from generate_series(1, 20) u, generate_series(1, 18) k;
select pg_temp.owner();
select pg_temp.check((select count(*) from public.app_errors where user_id is not null) = 300,
  '3f) signed-in users: 300 rows in 10 minutes in all');
select pg_temp.act_as(null, 'service_role');
select public.report_server_error('ssr', 'fp-after-users', 'Error', null, '/', null, null, null);
select pg_temp.owner();
select pg_temp.check(pg_temp.n('fp-after-users') = 1, '3f) …and the server is still written');

-- ---------- 4) purge ----------
select pg_temp.owner();
delete from public.app_errors where true;
select pg_temp.act_as(null, 'anon');
select pg_temp.from_ip(null);
select pg_temp.report('fp-guest');
select pg_temp.act_as('7c000000-0000-4000-8000-000000000001');
select pg_temp.report('fp-user');
select pg_temp.owner();
insert into public.app_errors (created_at, source, fingerprint, message, user_id) values
  (now() - interval '31 days', 'ssr', 'fp-old', 'old', null),
  (now() - interval '29 days', 'ssr', 'fp-recent', 'recent', null),
  (now() - interval '31 days', 'client', 'fp-old', 'old', '7c000000-0000-4000-8000-000000000001'),
  (now() - interval '29 days', 'client', 'fp-recent', 'recent', '7c000000-0000-4000-8000-000000000001'),
  (now() - interval '8 days', 'client', 'fp-guest-old', 'old', null),
  (now() - interval '6 days', 'client', 'fp-guest-recent', 'recent', null);
select pg_temp.act_as(null, 'service_role');
select pg_temp.check(public.app_errors_purge() = 3,
  '4) the purge removes the rows older than 30 days and a guest''s older than 7');
select pg_temp.owner();
select pg_temp.check(pg_temp.n('fp-old') = 0 and pg_temp.n('fp-recent') = 2, '4) …keeps the 29-day ones');
select pg_temp.check(pg_temp.n('fp-guest-old') = 0 and pg_temp.n('fp-guest-recent') = 1,
  '4) …and a guest''s 6-day one');

-- ---------- 5) a deleted account ----------
delete from auth.users where id = '7c000000-0000-4000-8000-000000000001';
select pg_temp.check(pg_temp.n('fp-user') = 0 and pg_temp.n('fp-guest') = 1,
  '5) the errors of a deleted account go with it, a guest''s stay');

rollback;
