-- Tests for «Вход через Apple» — supabase/migrations/20261218120000_cc_apple_sign_in.sql
-- (docs/apple-sign-in.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_apple_sign_in_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

-- Running the migration again changes nothing.
\ir ../migrations/20261218120000_cc_apple_sign_in.sql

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

-- Two accounts as Supabase Auth makes them for Apple: no name in the metadata,
-- one with «Hide My Email». A third had a name before Apple was linked to it.
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('00000000-0000-4000-8000-0000000a9901', 'x7k2m9@privaterelay.appleid.com',
   '{"provider": "apple", "sub": "001.aaa", "email": "x7k2m9@privaterelay.appleid.com"}', now()),
  ('00000000-0000-4000-8000-0000000a9902', 'apple-open@test.kg',
   '{"provider": "apple", "sub": "001.bbb", "email": "apple-open@test.kg"}', now()),
  ('00000000-0000-4000-8000-0000000a9903', 'apple-old@test.kg', '{"name": "Айгуль"}', now());

-- ---------- 1) the name ----------
select pg_temp.check(
  (select p.name is null and p.first_name is null and p.last_name is null
   from public.profiles p where p.id = '00000000-0000-4000-8000-0000000a9901'),
  '1) an Apple account starts without a name: the token carries none');

select pg_temp.act_as('00000000-0000-4000-8000-0000000a9901');
select public.set_my_name_once('  Айбек ', ' Жумабаев  ');
select pg_temp.act_as_system();
select pg_temp.check(
  (select p.name = 'Айбек Жумабаев' and p.first_name = 'Айбек' and p.last_name = 'Жумабаев'
   from public.profiles p where p.id = '00000000-0000-4000-8000-0000000a9901'),
  '1) set_my_name_once() writes what Apple gave on the first sign-in');

select pg_temp.act_as('00000000-0000-4000-8000-0000000a9901');
select public.set_my_name_once('Other', 'Name');
select pg_temp.act_as_system();
select pg_temp.check(
  (select p.name = 'Айбек Жумабаев' and p.first_name = 'Айбек'
   from public.profiles p where p.id = '00000000-0000-4000-8000-0000000a9901'),
  '1) …and only once: a second call changes nothing');

select pg_temp.act_as('00000000-0000-4000-8000-0000000a9903');
select public.set_my_name_once('Aigul', 'Apple');
select pg_temp.act_as_system();
select pg_temp.check(
  (select p.name = 'Айгуль' and p.first_name is null
   from public.profiles p where p.id = '00000000-0000-4000-8000-0000000a9903'),
  '1) an account that had a name before Apple keeps it');

select pg_temp.act_as('00000000-0000-4000-8000-0000000a9902');
select public.set_my_name_once('', null);
select public.set_my_name_once('Нур', null);
select pg_temp.act_as_system();
select pg_temp.check(
  (select p.name = 'Нур' and p.first_name = 'Нур' and p.last_name is null
   from public.profiles p where p.id = '00000000-0000-4000-8000-0000000a9902'),
  '1) an empty name is not written; a first name alone is');

select pg_temp.check(
  not has_function_privilege('anon', 'public.set_my_name_once(text, text)', 'execute')
    and has_function_privilege('authenticated', 'public.set_my_name_once(text, text)', 'execute'),
  '1) set_my_name_once(): signed-in people only');

-- ---------- 2) the tokens ----------
select public.apple_token_save('00000000-0000-4000-8000-0000000a9901', 'com.tourricon.app', 'rt-first');
select public.apple_token_save('00000000-0000-4000-8000-0000000a9901', 'com.tourricon.app', 'rt-second');
select public.apple_token_save('00000000-0000-4000-8000-0000000a9902', 'com.tourricon.app', 'rt-open');
select pg_temp.check(
  (select count(*) = 2 from public.apple_tokens)
    and (select t.refresh_token = 'rt-second' from public.apple_tokens t
         where t.user_id = '00000000-0000-4000-8000-0000000a9901'),
  '2) one token per account: the newest sign-in''s');
select pg_temp.check(public.apple_revoke_kick() = 'idle', '2) nothing to revoke: the kick is idle');

-- ---------- 3) deleting the account ----------
select pg_temp.act_as('00000000-0000-4000-8000-0000000a9901');
select public.delete_own_account();
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from public.apple_tokens t where t.user_id = '00000000-0000-4000-8000-0000000a9901')
    and (select count(*) = 1 and bool_and(r.refresh_token = 'rt-second' and r.client_id = 'com.tourricon.app')
         from public.apple_token_revocations r),
  '3) delete_own_account(): the token leaves with the account and waits in the queue, without the person');
select pg_temp.check(
  (select count(*) = 1 from public.apple_tokens),
  '3) …and nobody else''s token is touched');
select pg_temp.check(public.apple_revoke_kick() = 'not_configured',
  '3) the kick sees the work (no pg_net here: not_configured)');

-- An account removed another way (the staff, the dashboard) leaves its token too.
delete from auth.users where id = '00000000-0000-4000-8000-0000000a9902';
select pg_temp.check((select count(*) = 2 from public.apple_token_revocations),
  '3) an account deleted any other way queues its token too');

-- ---------- 4) the queue ----------
create temp table claimed as select * from public.apple_revocations_claim(1);
select pg_temp.check(
  (select count(*) = 1 and bool_and(c.refresh_token = 'rt-second') from claimed c),
  '4) claim: the oldest first, as many as asked');
select pg_temp.check(
  (select count(*) = 1 from public.apple_revocations_claim(20)),
  '4) a claimed token is not offered again at once');
select pg_temp.check(
  (select count(*) = 0 from public.apple_revocations_claim(20)),
  '4) …and neither is the second');

-- Apple refused: the token stays, with the error, for a later run.
select public.apple_revocations_mark((select id from claimed), false, '500 server_error');
select pg_temp.check(
  (select r.attempts = 1 and r.last_error = '500 server_error' and r.next_attempt_at > now()
   from public.apple_token_revocations r where r.refresh_token = 'rt-second'),
  '4) a failed revocation stays in the queue and waits before the next attempt');
update public.apple_token_revocations set next_attempt_at = now() - interval '1 minute';
select pg_temp.check(
  (select count(*) = 2 from public.apple_revocations_claim(20)),
  '4) when its time comes it is offered again');

-- Revoked: nothing of it is kept.
select public.apple_revocations_mark(r.id, true) from public.apple_token_revocations r;
select pg_temp.check(
  (select count(*) = 0 from public.apple_token_revocations)
    and (select s.last_run_at is not null from public.apple_settings s),
  '4) a revoked token is removed from the queue; the run is noted');

-- Eight attempts: left for a person to look at, not taken by the runs.
insert into public.apple_token_revocations (client_id, refresh_token, attempts)
values ('com.tourricon.app', 'rt-stuck', 8);
select pg_temp.check(
  (select count(*) = 0 from public.apple_revocations_claim(20)) and public.apple_revoke_kick() = 'idle',
  '4) after eight attempts a token is not taken again and does not wake the function');

-- ---------- 5) rights ----------
select pg_temp.check(
  not exists (
    select 1 from unnest(array['apple_settings', 'apple_tokens', 'apple_token_revocations']) t,
      unnest(array['anon', 'authenticated']) r,
      unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
    where has_table_privilege(r, 'public.' || t, p)),
  '5) the site''s visitors have no rights on the three tables');
select pg_temp.check(
  (select bool_and(c.relrowsecurity) from pg_class c
   where c.oid in ('public.apple_settings'::regclass, 'public.apple_tokens'::regclass,
     'public.apple_token_revocations'::regclass)),
  '5) row level security is on');
select pg_temp.check(
  not exists (
    select 1 from unnest(array['public.apple_token_save(uuid, text, text)',
      'public.apple_revocations_claim(integer)', 'public.apple_revocations_mark(bigint, boolean, text)',
      'public.apple_revoke_kick()', 'public._apple_tokens_forget()']) f,
      unnest(array['anon', 'authenticated']) r
    where has_function_privilege(r, f, 'execute')),
  '5) the token functions are for the service role only');
select pg_temp.check(
  (select count(*) = 0 from pg_constraint c
   where c.contype = 'f' and c.conrelid = 'public.apple_token_revocations'::regclass),
  '5) the queue has no link to an account');

rollback;
