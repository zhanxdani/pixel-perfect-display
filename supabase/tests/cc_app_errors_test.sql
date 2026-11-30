-- Tests for the site's error log — supabase/migrations/20261129210000_cc_app_errors.sql
-- (docs/errors.md): who may write and read app_errors, the limits on a flood,
-- what is cleaned out of a report, the 30-day purge.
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
select pg_temp.act_as(null, 'anon');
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

-- ---------- 3) limits ----------
select pg_temp.act_as(null, 'anon');
select pg_temp.report('fp-loop') from generate_series(1, 25);
select pg_temp.check(pg_temp.n('fp-loop') = 20, '3) one fingerprint: 20 rows in 10 minutes, the rest dropped silently');

-- Rows older than 10 minutes do not count.
select pg_temp.owner();
update public.app_errors set created_at = now() - interval '11 minutes' where fingerprint = 'fp-loop';
select pg_temp.act_as(null, 'anon');
select pg_temp.report('fp-loop');
select pg_temp.check(pg_temp.n('fp-loop') = 21, '3) after 10 minutes the same fingerprint is written again');

select pg_temp.owner();
create temp table before_flood as select count(*) as n from public.app_errors where created_at > now() - interval '10 minutes';
select pg_temp.act_as(null, 'anon');
select pg_temp.report('fp-flood-' || i) from generate_series(1, 400) i;
select pg_temp.owner();
select pg_temp.check((select count(*) from public.app_errors where created_at > now() - interval '10 minutes') = 300,
  '3) the whole table: 300 rows in 10 minutes, the rest dropped silently');
select pg_temp.check(pg_temp.n('fp-flood-1') = 1 and pg_temp.n('fp-flood-400') = 0,
  '3) …the first of the flood are kept, the last dropped');

-- ---------- 4) purge ----------
select pg_temp.owner();
insert into public.app_errors (created_at, source, fingerprint, message)
values (now() - interval '31 days', 'client', 'fp-old', 'old'), (now() - interval '29 days', 'client', 'fp-recent', 'recent');
select pg_temp.act_as(null, 'service_role');
select pg_temp.check(public.app_errors_purge() = 1, '4) the purge removes the one row older than 30 days');
select pg_temp.owner();
select pg_temp.check(pg_temp.n('fp-old') = 0 and pg_temp.n('fp-recent') = 1, '4) …and keeps the 29-day one');

-- ---------- 5) a deleted account ----------
delete from auth.users where id = '7c000000-0000-4000-8000-000000000001';
select pg_temp.check(pg_temp.n('fp-user') = 0 and pg_temp.n('fp-guest') = 1,
  '5) the errors of a deleted account go with it, a guest''s stay');

rollback;
