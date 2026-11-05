-- Tests for 👍 on tours and «Популярное» —
-- supabase/migrations/20261105210000_cc_tour_likes.sql (docs/top-picks.md, «👍 и Популярное»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_tour_likes_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …». The
-- migration runs here (twice), so the database may have it or not.

begin;

\ir ../migrations/20261105210000_cc_tour_likes.sql
\ir ../migrations/20261105210000_cc_tour_likes.sql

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

-- 1–4 travellers, 5 a blocked one, 6 the organizer, 7 a moderator.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('a1000000-0000-0000-0000-00000000000' || _n)::uuid
$$;
-- A published A, D, E, B; a draft C.
create function pg_temp.t(_name text) returns uuid language sql immutable as $$
  select ('a1200000-0000-0000-0000-00000000000' ||
    case _name when 'A' then '1' when 'B' then '2' when 'C' then '3' when 'D' then '4' else '5' end)::uuid
$$;
create function pg_temp.today() returns date language sql stable as $$
  select (now() at time zone 'Asia/Bishkek')::date
$$;
create function pg_temp.pop(_name text) returns record language sql stable as $$
  select (p.score, p.likes, p.likes_recent, p.views, p.requests, p.is_popular, p.popular_rank)
  from public._tour_popularity() p where p.tour_id = pg_temp.t(_name)
$$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'likes-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 7) n;
update public.profiles set status = 'blocked' where id = pg_temp.u(5);
update public.profiles set is_moderator = true where id = pg_temp.u(7);
insert into public.organizer_profiles (id, user_id, display_name) values
  ('a1300000-0000-0000-0000-000000000006', pg_temp.u(6), 'Гид с лайками');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status, published_at, average_rating, total_reviews)
select pg_temp.t(x.name), 'a1300000-0000-0000-0000-000000000006', 'cc-likes-' || lower(x.name), 'Тур ' || x.name,
  1000, x.status, now() - interval '3 days', 4.5, 0
from (values ('A', 'published'), ('B', 'published'), ('C', 'draft'), ('D', 'published'), ('E', 'published')) x(name, status);

-- ---------- 1) who may mark ----------
select pg_temp.act_as_anon();
select pg_temp.check_error(
  format($q$select public.set_tour_like(%L)$q$, pg_temp.t('A')), 'permission denied', '1) a guest cannot call it (the site asks to sign in first)');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check_error(
  format($q$select public.set_tour_like(%L)$q$, pg_temp.t('A')), 'like_auth_required', '1) a blocked account cannot');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check_error(
  format($q$select public.set_tour_like(%L)$q$, pg_temp.t('A')), 'like_own_tour', '1) not one''s own tour');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error(
  format($q$select public.set_tour_like(%L)$q$, pg_temp.t('C')), 'tour_not_found', '1) not a tour off the site (a draft)');
select pg_temp.check(
  public.set_tour_like(pg_temp.t('A')) = '{"liked": true, "likes": 1}'::jsonb,
  '1) 👍: marked, one');
select pg_temp.check(
  public.set_tour_like(pg_temp.t('A'), true) = '{"liked": true, "likes": 1}'::jsonb,
  '1) again: still one (once per person)');
select pg_temp.check(
  public.set_tour_like(pg_temp.t('A'), false) = '{"liked": false, "likes": 0}'::jsonb,
  '1) taken back: none');
select public.set_tour_like(pg_temp.t('A'));
select pg_temp.check_error(
  format($q$insert into public.tour_likes (tour_id, user_id) values (%L, %L)$q$, pg_temp.t('B'), pg_temp.u(1)),
  'permission denied', '1) nobody writes the table directly');

-- ---------- 2) what is seen ----------
select pg_temp.act_as(pg_temp.u(2));
select public.set_tour_like(pg_temp.t('A'));
select pg_temp.check(
  (select count(*) from public.tour_likes) = 1,
  '2) a person reads only their own marks');
select pg_temp.check(
  public.tour_like_state(pg_temp.t('A')) = '{"likes": 2, "liked": true, "own": false}'::jsonb,
  '2) the button: the total and «mine»');
select pg_temp.act_as_anon();
select pg_temp.check(
  public.tour_like_state(pg_temp.t('A')) = '{"likes": 2, "liked": false, "own": false}'::jsonb,
  '2) a guest: the total only');
select pg_temp.check_error('select count(*) from public.tour_likes', 'permission denied', '2) a guest reads no marks');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(
  (public.tour_like_state(pg_temp.t('A')) ->> 'own')::boolean,
  '2) the organizer: their own tour');
select pg_temp.check(
  (public.tour_like_state(pg_temp.t('C')) ->> 'likes')::int = 0,
  '2) a tour off the site: no total');

-- ---------- 3) the score ----------
-- A: 3 👍 today (1, 2, 3) and one 20 days ago (4) — 3 × 5 + 4; 2 views today → 21.
-- B: 1 👍 today — 5 + 1; 2 requests today — 20 (a demo one does not count); 10 views yesterday — 9 → 35.
-- D: 3 👍 today, 7 views and 3 clicks today → 28. E: 3 👍 today, 5 views today → 23.
select pg_temp.act_as(pg_temp.u(3));
select public.set_tour_like(pg_temp.t('A'));
select pg_temp.act_as(pg_temp.u(1));
select public.set_tour_like(pg_temp.t('B'));
select public.set_tour_like(pg_temp.t('D')), public.set_tour_like(pg_temp.t('E'));
select pg_temp.act_as(pg_temp.u(2));
select public.set_tour_like(pg_temp.t('D')), public.set_tour_like(pg_temp.t('E'));
select pg_temp.act_as(pg_temp.u(3));
select public.set_tour_like(pg_temp.t('D')), public.set_tour_like(pg_temp.t('E'));
select pg_temp.act_as_system();
insert into public.tour_likes (tour_id, user_id, created_at) values (pg_temp.t('A'), pg_temp.u(4), now() - interval '20 days');
insert into public.tour_daily_stats (tour_id, day, views, clicks) values
  (pg_temp.t('A'), pg_temp.today(), 2, 0),
  (pg_temp.t('B'), pg_temp.today() - 1, 10, 0),
  (pg_temp.t('D'), pg_temp.today(), 7, 3),
  (pg_temp.t('E'), pg_temp.today(), 5, 0),
  -- 15 days ago: out of the window.
  (pg_temp.t('E'), pg_temp.today() - 15, 100, 0);
insert into public.bookings (tour_id, contact_name, contact_phone, desired_date, is_demo) values
  (pg_temp.t('B'), 'Заявка', '+996 555 000 001', current_date + 7, false),
  (pg_temp.t('B'), 'Заявка', '+996 555 000 002', current_date + 7, false),
  (pg_temp.t('B'), 'Демо', '+996 555 000 003', current_date + 7, true);

select pg_temp.check(
  pg_temp.pop('A')::text = '(21.0,4,3,2,0,t,3)',
  '3) A: 3 × 5 for the new 👍, 1 for each of the 4, 2 views → 21; popular');
select pg_temp.check(
  pg_temp.pop('B')::text = '(35.0,1,1,10,2,f,)',
  '3) B: a day back weighs 0.9, requests ×10, no demo → 35; one 👍 is not enough for «Популярное»');
select pg_temp.check(
  pg_temp.pop('D')::text = '(28.0,3,3,7,0,t,1)' and pg_temp.pop('E')::text = '(23.0,3,3,5,0,t,2)',
  '3) D 28 and E 23 (views 15 days ago do not count): first and second');
select pg_temp.check(
  (select count(*) from public._tour_popularity() where tour_id = pg_temp.t('C')) = 0,
  '3) a tour off the site has no score');

-- ---------- 4) the site ----------
select pg_temp.act_as_anon();
create temp table f as select public.get_featured() as j;
grant all on f to anon, authenticated;
select pg_temp.check(
  (select j -> 'likes' ->> pg_temp.t('A')::text = '4' and j -> 'likes' ->> pg_temp.t('B')::text = '1'
     and not (j -> 'likes') ? pg_temp.t('C')::text from f),
  '4) get_featured: the 👍 count of every tour on the site');
select pg_temp.check(
  (select j -> 'popular' = jsonb_build_array(pg_temp.t('D'), pg_temp.t('E'), pg_temp.t('A')) from f),
  '4) get_featured: «Популярное» in its order');
select pg_temp.check(
  (select array_agg(x ->> 'id' order by n) from jsonb_array_elements(
     (select s -> 'items' from jsonb_array_elements(public.get_home_feed('ru') -> 'sections') s
      where s ->> 'key' = 'popular')) with ordinality y(x, n))
    = array[pg_temp.t('D')::text, pg_temp.t('E')::text, pg_temp.t('A')::text]
  and (select s ->> 'title' = 'Популярное' and s ->> 'see_all_query' = 'sort=popular'
       from jsonb_array_elements(public.get_home_feed('ru') -> 'sections') s where s ->> 'key' = 'popular')
  and (select s ->> 'title' from jsonb_array_elements(public.get_home_feed('en') -> 'sections') s
       where s ->> 'key' = 'popular') = 'Popular',
  '4) the home feed: «Популярное» / Popular, in the score''s order, see all — sort=popular');
-- Two left: the section is hidden (three at least).
select pg_temp.act_as(pg_temp.u(3));
select public.set_tour_like(pg_temp.t('E'), false);
select pg_temp.act_as(pg_temp.u(2));
select public.set_tour_like(pg_temp.t('E'), false);
select pg_temp.act_as_anon();
select pg_temp.check(
  not exists (select 1 from jsonb_array_elements(public.get_home_feed('ru') -> 'sections') s
              where s ->> 'key' = 'popular'),
  '4) fewer than three popular tours: no section');

-- ---------- 5) the admin panel and the rights ----------
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error('select public.staff_featured()', 'moderator_only', '5) staff_featured: staff only');
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check(
  (select x ->> 'score' = '21.0' and x ->> 'likes' = '4' and (x ->> 'is_popular')::boolean
     from jsonb_array_elements(public.staff_featured() -> 'popular') x where x ->> 'id' = pg_temp.t('A')::text),
  '5) the moderator sees 👍, the score and the mark');
select pg_temp.act_as_system();
select pg_temp.check(
  not has_function_privilege('authenticated', 'public._tour_popularity()', 'execute')
    and not has_function_privilege('anon', 'public._tour_popularity()', 'execute')
    and not has_function_privilege('anon', 'public.set_tour_like(uuid, boolean)', 'execute')
    and has_function_privilege('anon', 'public.tour_like_state(uuid)', 'execute'),
  '5) the score''s numbers are not public; guests read the total only');

-- A tour taken off the site keeps its marks but has no total and no place.
update public.tours set status = 'hidden' where id = pg_temp.t('D');
select pg_temp.act_as_anon();
select pg_temp.check(
  (public.tour_like_state(pg_temp.t('D')) ->> 'likes')::int = 0
    and not (public.get_featured() -> 'popular') ? pg_temp.t('D')::text,
  '5) hidden: no total and not popular');
select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) from public.tour_likes where tour_id = pg_temp.t('D')) = 3,
  '5) …the marks stay for when it is back');

rollback;
