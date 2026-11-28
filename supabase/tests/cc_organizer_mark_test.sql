-- Tests for the «Организатор» mark — supabase/migrations/20261128200000_cc_organizer_mark.sql
-- (docs/social.md, «Значок «Организатор»»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_organizer_mark_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

\ir ../migrations/20261128200000_cc_organizer_mark.sql
\ir ../migrations/20261128200000_cc_organizer_mark.sql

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

-- …01 an organizer (and a traveller), …02 a traveller, his friend.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7e000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'mark-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 2) n;
update public.profiles set username = 'nurlan_org', first_name = 'Нурлан', profile_completed_at = now(),
  social_onboarded_at = now() where id = pg_temp.u(1);
update public.profiles set username = 'dana_trav', first_name = 'Дана', profile_completed_at = now(),
  social_onboarded_at = now() where id = pg_temp.u(2);
insert into public.organizer_profiles (id, user_id, display_name, type, slug)
values ('7e100000-0000-4000-8000-000000000001', pg_temp.u(1), 'Тянь-Шань Тур', 'company', 'tian-shan-mark');
insert into public.friendships (user_low, user_high, requested_by, status, accepted_at)
values (least(pg_temp.u(1), pg_temp.u(2)), greatest(pg_temp.u(1), pg_temp.u(2)), pg_temp.u(2), 'accepted', now());

-- ====================================================================
-- 1) The card
-- ====================================================================
select pg_temp.check(
  public._person(pg_temp.u(1)) -> 'organizer' = '{"name": "Тянь-Шань Тур", "slug": "tian-shan-mark"}'::jsonb
    and public._friend_person(pg_temp.u(1)) -> 'organizer' ->> 'slug' = 'tian-shan-mark',
  '1) an organizer''s card names the company');
select pg_temp.check(
  public._person(pg_temp.u(2)) -> 'organizer' = 'null'::jsonb
    and public._friend_person(pg_temp.u(2)) -> 'organizer' = 'null'::jsonb,
  '1) a traveller''s card has none');
select pg_temp.check(
  (select public._person(pg_temp.u(1)) ?& array['id', 'username', 'name', 'first_name', 'avatar_url'])
    and public._person(pg_temp.u(1)) ->> 'first_name' = 'Нурлан',
  '1) the card keeps its fields');

-- ====================================================================
-- 2) Where people see it
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select p -> 'user' -> 'organizer' ->> 'name' = 'Тянь-Шань Тур'
   from public.get_traveller_profile('nurlan_org', 'ru', false) p),
  '2) on the traveller''s profile');
select public.send_friend_message('nurlan_org', 'Привет! Есть места на Сон-Куль?');
select pg_temp.check(
  (select c -> 'other' -> 'organizer' ->> 'slug' = 'tian-shan-mark' from public.friend_chat('nurlan_org') c)
    and (select c -> 0 -> 'other' -> 'organizer' ->> 'slug' = 'tian-shan-mark' from public.my_friend_chats() c),
  '2) in the chat with a friend and the list of chats');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select c -> 'other' -> 'organizer' = 'null'::jsonb from public.friend_chat('dana_trav') c),
  '2) a traveller in the organizer''s chat — no mark');

-- ====================================================================
-- 3) A blocked account is not marked
-- ====================================================================
select pg_temp.owner();
update public.profiles set status = 'blocked' where id = pg_temp.u(1);
select pg_temp.check(public._person(pg_temp.u(1)) -> 'organizer' = 'null'::jsonb, '3) blocked — no mark');

-- ====================================================================
-- 4) Rights
-- ====================================================================
select pg_temp.check(
  not has_function_privilege('authenticated', 'public._organizer_mark(uuid)', 'execute')
    and not has_function_privilege('anon', 'public._organizer_mark(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public._person(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public._friend_person(uuid)', 'execute'),
  '4) the helpers are internal');

rollback;
