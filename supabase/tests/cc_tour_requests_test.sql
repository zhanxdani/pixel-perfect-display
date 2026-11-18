-- Tests for «Не нашёл тур? Оставьте запрос» —
-- supabase/migrations/20261118150000_cc_tour_requests.sql (docs/kochkor-helper.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_tour_requests_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

\ir ../migrations/20261118150000_cc_tour_requests.sql
\ir ../migrations/20261118150000_cc_tour_requests.sql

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

delete from public.tour_requests;
delete from public.tour_request_hits;
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000001a1', 'req-org@test.kg'),
  ('00000000-0000-4000-8000-0000000001b1', 'req-tourist@test.kg'),
  ('00000000-0000-4000-8000-0000000001c1', 'req-mod@test.kg');
insert into public.organizer_profiles (id, user_id, display_name, type)
values ('00000000-0000-4000-8000-0000000001d1', '00000000-0000-4000-8000-0000000001a1', 'Запрос Тур', 'company');
update public.profiles set is_moderator = true where id = '00000000-0000-4000-8000-0000000001c1';
insert into public.categories (id, name_ru, name_en, slug)
values ('00000000-0000-4000-8000-0000000001e1', 'Лошади (тест)', 'Horses (test)', 'req-test-horses');

-- A guest from one address and browser.
select pg_temp.act_as(null, 'anon');
select set_config('request.headers', '{"cf-connecting-ip": "203.0.113.7", "user-agent": "test"}', true);

select pg_temp.check(public.submit_tour_request('00000000-0000-4000-8000-0000000001e1', 'days', 15000, 'group', 7, 'ru'),
  'a guest leaves a request');
select pg_temp.check(public.submit_tour_request('00000000-0000-4000-8000-0000000001e1', 'days', 15000, 'group', 7, 'ky'),
  'the same request again counts (another traveller may want it too)');
select public.submit_tour_request(null, null, null, null, null, 'en');
select public.submit_tour_request(null, 'long', null, null, null, 'ru');
select pg_temp.check(public.submit_tour_request(null, 'day', 5000, null, null, 'ru'), 'the fifth request today');
select pg_temp.check(not public.submit_tour_request(null, 'day', 5000, null, null, 'ru'),
  'the sixth from the same visitor today: refused');
-- Another address: its own five.
select set_config('request.headers', '{"cf-connecting-ip": "203.0.113.8", "user-agent": "test"}', true);
select pg_temp.check(public.submit_tour_request('00000000-0000-4000-8000-0000000001e1', 'days', 15000, 'group', 7, 'ru'),
  'another visitor: saved');

-- Wrong values are refused; an unknown category is dropped, the rest kept.
do $$
begin
  perform public.submit_tour_request(null, 'week', null, null, null, 'ru');
  raise exception 'no error';
exception when others then
  perform pg_temp.check(sqlerrm like 'invalid_request%', 'a wrong duration: invalid_request');
end $$;
do $$
begin
  perform public.submit_tour_request(null, null, null, null, 13, 'ru');
  raise exception 'no error';
exception when others then
  perform pg_temp.check(sqlerrm like 'invalid_request%', 'a wrong month: invalid_request');
end $$;
select set_config('request.headers', '{"cf-connecting-ip": "203.0.113.9", "user-agent": "test"}', true);
select public.submit_tour_request('00000000-0000-4000-8000-00000000ffff', 'short', null, null, null, 'xx');

reset role;
select pg_temp.check((select count(*) from public.tour_requests) = 7, 'seven requests saved');
select pg_temp.check(
  (select category_id is null and lang = 'ru' from public.tour_requests where duration = 'short'),
  'an unknown category becomes «any», an unknown language «ru»');
select pg_temp.check(
  not exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'tour_requests'
      and column_name in ('user_id', 'ip', 'visitor', 'email', 'phone')),
  'no person in a request');

-- The table is closed; the counts are for those who make tours.
select pg_temp.act_as(null, 'anon');
do $$
begin
  perform 1 from public.tour_requests;
  raise exception 'no error';
exception when insufficient_privilege then
  perform pg_temp.check(true, 'a guest cannot read the requests');
end $$;
do $$
begin
  perform 1 from public.tour_demand_summary(60);
  raise exception 'no error';
exception when insufficient_privilege then
  perform pg_temp.check(true, 'a guest cannot call the summary');
end $$;
select pg_temp.act_as('00000000-0000-4000-8000-0000000001b1');
select pg_temp.check((select count(*) from public.tour_demand_summary(60)) = 0, 'a traveller gets no rows');
select pg_temp.act_as('00000000-0000-4000-8000-0000000001a1');
select pg_temp.check(
  (select requests = 3 and category_name = 'Лошади (тест)' and duration = 'days' and price_max = 15000
      and format = 'group' and month = 7
    from public.tour_demand_summary(60) limit 1),
  'a tour operator: the most asked first, with the category''s name');
select pg_temp.act_as('00000000-0000-4000-8000-0000000001c1');
select pg_temp.check((select count(*) from public.tour_demand_summary(60)) > 0, 'a moderator sees the counts');

rollback;
