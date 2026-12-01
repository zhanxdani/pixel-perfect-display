-- Tests for an organizer's tour statistics:
-- supabase/migrations/20261201170000_cc_organizer_analytics.sql (docs/funnel.md,
-- «Аналитика тура для организатора»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_organizer_analytics_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».
-- Dates are relative to today in Bishkek: the functions always count the last
-- 7, 30 or 90 days.

begin;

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

create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('0a200000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;
create function pg_temp.t(_n integer) returns uuid language sql immutable as $$
  select ('0a210000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;
create function pg_temp.b(_n integer) returns uuid language sql immutable as $$
  select ('0a220000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;
create function pg_temp.o(_n integer) returns uuid language sql immutable as $$
  select ('0a230000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;
create function pg_temp.c(_n integer) returns uuid language sql immutable as $$
  select ('0a240000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;
create function pg_temp.today() returns date language sql stable as $$
  select (now() at time zone 'Asia/Bishkek')::date
$$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  (pg_temp.u(1), 'stats-org-a@test.kg', '{"name": "Гид А"}', now()),
  (pg_temp.u(2), 'stats-org-b@test.kg', '{"name": "Гид Б"}', now()),
  (pg_temp.u(3), 'stats-tourist@test.kg', '{"name": "Турист"}', now()),
  (pg_temp.u(4), 'stats-tourist2@test.kg', '{"name": "Турист 2"}', now()),
  (pg_temp.u(5), 'stats-moderator@test.kg', '{"name": "Модератор"}', now());
update public.profiles set is_moderator = true where id = pg_temp.u(5);

insert into public.organizer_profiles (id, user_id, display_name) values
  (pg_temp.o(1), pg_temp.u(1), 'Статистика: гид А'),
  (pg_temp.o(2), pg_temp.u(2), 'Статистика: гид Б');

insert into public.categories (id, name_ru, name_en, slug, sort_order, is_active) values
  (pg_temp.c(1), 'Статистика: горы', 'Stats mountains', 'stats-test-mountains', 3101, true),
  (pg_temp.c(2), 'Статистика: озёра', 'Stats lakes', 'stats-test-lakes', 3102, true);

insert into public.tours (id, organizer_id, slug, title, price_kgs, status, published_at, deleted_at,
  max_participants, short_description, description, duration_hours, is_demo)
values
  -- organizer A
  (pg_temp.t(1), pg_temp.o(1), 'stats-a1', 'Статистика: А1', 5000, 'published', now(), null, 10, 'К', 'П', 8, false),
  (pg_temp.t(2), pg_temp.o(1), 'stats-a2', 'Статистика: А2', 5000, 'published', now(), null, 10, 'К', 'П', 8, false),
  -- a draft never published and a deleted tour: not in the list
  (pg_temp.t(3), pg_temp.o(1), 'stats-a3', 'Статистика: А3', 5000, 'draft', null, null, 10, 'К', 'П', 8, false),
  (pg_temp.t(4), pg_temp.o(1), 'stats-a4', 'Статистика: А4', 5000, 'published', now(), now(), 10, 'К', 'П', 8, false),
  -- organizer B: five tours of the same kind as А1 with enough views…
  (pg_temp.t(11), pg_temp.o(2), 'stats-b11', 'Статистика: Б11', 5000, 'published', now(), null, 10, 'К', 'П', 8, false),
  (pg_temp.t(12), pg_temp.o(2), 'stats-b12', 'Статистика: Б12', 5000, 'published', now(), null, 10, 'К', 'П', 8, false),
  (pg_temp.t(13), pg_temp.o(2), 'stats-b13', 'Статистика: Б13', 5000, 'published', now(), null, 10, 'К', 'П', 8, false),
  (pg_temp.t(14), pg_temp.o(2), 'stats-b14', 'Статистика: Б14', 5000, 'published', now(), null, 10, 'К', 'П', 8, false),
  (pg_temp.t(15), pg_temp.o(2), 'stats-b15', 'Статистика: Б15', 5000, 'published', now(), null, 10, 'К', 'П', 8, false),
  -- …one with too few views and a demo one: not among the similar tours
  (pg_temp.t(16), pg_temp.o(2), 'stats-b16', 'Статистика: Б16', 5000, 'published', now(), null, 10, 'К', 'П', 8, false),
  (pg_temp.t(17), pg_temp.o(2), 'stats-b17', 'Статистика: Б17', 5000, 'published', now(), null, 10, 'К', 'П', 8, true);

insert into public.tour_categories (tour_id, category_id)
  select pg_temp.t(n), pg_temp.c(1) from unnest(array[1, 3, 4, 11, 12, 13, 14, 15, 16, 17]) n;
insert into public.tour_categories (tour_id, category_id) values (pg_temp.t(2), pg_temp.c(2));
insert into public.tour_media (tour_id, url, is_cover) values (pg_temp.t(1), 'https://example.com/a1.jpg', true);

insert into public.tour_daily_stats (tour_id, day, views, clicks, whatsapp) values
  (pg_temp.t(1), pg_temp.today(), 40, 6, 2),
  (pg_temp.t(1), pg_temp.today() - 10, 60, 4, 1),
  (pg_temp.t(1), pg_temp.today() - 40, 500, 50, 5),   -- in 90 days only
  (pg_temp.t(4), pg_temp.today(), 999, 99, 9),        -- deleted
  (pg_temp.t(11), pg_temp.today(), 20, 0, 0),
  (pg_temp.t(12), pg_temp.today(), 40, 0, 0),
  (pg_temp.t(13), pg_temp.today(), 50, 0, 0),
  (pg_temp.t(14), pg_temp.today(), 100, 0, 0),
  (pg_temp.t(15), pg_temp.today(), 200, 0, 0),
  (pg_temp.t(16), pg_temp.today(), 19, 0, 0),
  (pg_temp.t(17), pg_temp.today(), 100, 0, 0);

insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status,
  status_changed_at, created_at, is_demo)
values
  (pg_temp.b(1), pg_temp.t(1), null, 'Гость 1', '+996555100001', current_date + 30, 'accepted', now(),
    now() - interval '2 days', false),
  (pg_temp.b(2), pg_temp.t(1), null, 'Гость 2', '+996555100002', current_date + 30, 'rejected', now(),
    now() - interval '3 days', false),
  (pg_temp.b(3), pg_temp.t(1), null, 'Гость 3', '+996555100003', current_date + 30, 'new', null,
    now() - interval '1 day', false),
  -- a demo request and one 50 days ago (90 days only)
  (pg_temp.b(4), pg_temp.t(1), null, 'Гость 4', '+996555100004', current_date + 30, 'accepted', now(),
    now() - interval '1 day', true),
  (pg_temp.b(5), pg_temp.t(1), null, 'Гость 5', '+996555100005', current_date + 30, 'accepted', now(),
    now() - interval '50 days', false);

-- Organizer B's requests: Б12 — 2, Б13 — 1, Б14 — 1, Б15 — 20 (Б11 none).
insert into public.bookings (tour_id, tourist_id, contact_name, contact_phone, desired_date, status, created_at)
  select pg_temp.t(x.tour), null, 'Гость Б', '+9965552' || lpad((x.tour * 100 + g)::text, 5, '0'),
    current_date + 30, 'new', now() - interval '1 day'
  from (values (12, 2), (13, 1), (14, 1), (15, 20)) x(tour, n)
  cross join lateral generate_series(1, x.n) g;

delete from public.booking_status_history where booking_id in (
  select pg_temp.b(n) from generate_series(1, 5) n);
insert into public.booking_status_history (booking_id, from_status, to_status, changed_by_role, created_at) values
  (pg_temp.b(1), 'new', 'accepted', 'organizer', now() - interval '2 days' + interval '2 hours'),   -- 120 min
  (pg_temp.b(2), 'new', 'rejected', 'organizer', now() - interval '3 days' + interval '4 hours'),   -- 240 min
  (pg_temp.b(4), 'new', 'accepted', 'organizer', now() - interval '1 day' + interval '1 minute'),
  (pg_temp.b(5), 'new', 'accepted', 'organizer', now() - interval '50 days' + interval '10 hours');

insert into public.tour_likes (tour_id, user_id, created_at) values
  (pg_temp.t(1), pg_temp.u(3), now() - interval '1 day'),
  (pg_temp.t(1), pg_temp.u(4), now() - interval '60 days');

-- What organizer A gets.
select pg_temp.act_as(pg_temp.u(1));
create temp table sx as select public.my_tour_stats(30) as j;
create temp table s90 as select public.my_tour_stats(90) as j;
create function pg_temp.tour(_j jsonb, _id uuid) returns jsonb language sql as $$
  select e from jsonb_array_elements(_j -> 'tours') e where e ->> 'tour_id' = _id::text
$$;

-- ---------- 1) who may call it ----------
select pg_temp.act_as_anon();
select pg_temp.check_error($q$select public.my_tour_stats(30)$q$,
  'permission denied', '1) a guest cannot read the statistics');
select pg_temp.check_error($q$select * from public.my_tour_stats_daily('0a210000-0000-0000-0000-000000000001', 30)$q$,
  'permission denied', '1) nor the daily numbers');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error($q$select public.my_tour_stats(30)$q$,
  'organizer_required', '1) a tourist without an organizer profile gets organizer_required');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error($q$select public.my_tour_stats(14)$q$,
  'stats_invalid_period', '1) only 7, 30 or 90 days');
select pg_temp.check_error($q$select * from public.my_tour_stats_daily('0a210000-0000-0000-0000-000000000001', null)$q$,
  'stats_invalid_period', '1) the daily numbers too');

-- ---------- 2) other organizers' tours are not visible ----------
select pg_temp.check(
  (select array_agg(e ->> 'tour_id' order by e ->> 'tour_id') from sx, jsonb_array_elements(sx.j -> 'tours') e)
    = array[pg_temp.t(1)::text, pg_temp.t(2)::text],
  '2) organizer A sees А1 and А2 only (not a draft, not a deleted tour, nothing of B)');
select pg_temp.check(
  position('stats-b1' in (select j::text from sx)) = 0 and position('Б1' in (select j::text from sx)) = 0,
  '2) no slug or title of another organizer in the answer');
select pg_temp.check_error(
  format('select * from public.my_tour_stats_daily(%L, 30)', pg_temp.t(11)),
  'tour_not_found', '2) another organizer''s tour by its id is «not found»');
select pg_temp.check_error(
  format('select * from public.my_tour_stats_daily(%L, 30)', pg_temp.t(4)),
  'tour_not_found', '2) an own deleted tour too');
select pg_temp.check(
  (select count(*) from public.tour_daily_stats where tour_id = pg_temp.t(1)) = 0,
  '2) tour_daily_stats itself stays closed to the organizer');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select count(*) from jsonb_array_elements(public.my_tour_stats(30) -> 'tours') e
    where e ->> 'tour_id' in (pg_temp.t(1)::text, pg_temp.t(2)::text)) = 0
  and jsonb_array_length(public.my_tour_stats(30) -> 'tours') = 7,
  '2) organizer B sees B''s seven tours, none of A''s');
select pg_temp.check_error(
  format('select * from public.my_tour_stats_daily(%L, 30)', pg_temp.t(1)),
  'tour_not_found', '2) and cannot read А1 by day');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(
  (select count(*) from public.tour_daily_stats where tour_id = pg_temp.t(1)) = 3,
  '2) a moderator still reads tour_daily_stats');
select pg_temp.act_as(pg_temp.u(1));

-- ---------- 3) the numbers of a tour ----------
select pg_temp.check((select j -> 'days' from sx) = '30'::jsonb
  and (select (j ->> 'from')::date from sx) = pg_temp.today() - 29
  and (select (j ->> 'to')::date from sx) = pg_temp.today(),
  '3) the period: the last 30 days, today included');
select pg_temp.check(
  (select pg_temp.tour(j, pg_temp.t(1)) from sx) @> jsonb_build_object(
    'views', 100, 'clicks', 10, 'whatsapp', 3, 'likes', 1, 'likes_total', 2,
    'bookings', 3, 'accepted', 1, 'answered', 2, 'response_minutes', 180,
    'has_cover', true, 'status', 'published', 'category_name', 'Статистика: горы'),
  '3) А1 over 30 days: views, clicks, WhatsApp, 👍, requests (no demo), accepted, median answer');
select pg_temp.check((select (pg_temp.tour(j, pg_temp.t(1)) ->> 'conversion')::numeric from sx) = 3.0,
  '3) А1: 3 requests per 100 views');
select pg_temp.check(
  (select pg_temp.tour(j, pg_temp.t(1)) from s90) @> jsonb_build_object(
    'views', 600, 'clicks', 60, 'whatsapp', 8, 'likes', 2, 'bookings', 4, 'accepted', 2),
  '3) А1 over 90 days takes the older days in');
select pg_temp.check(
  (select pg_temp.tour(j, pg_temp.t(2)) from sx) @> jsonb_build_object(
    'views', 0, 'bookings', 0, 'has_cover', false, 'conversion', null, 'response_minutes', null),
  '3) А2 without numbers: zeros, no conversion');
select pg_temp.check(
  (select j -> 'response' from sx) @> '{"requests": 3, "answered": 2, "median_minutes": 180, "avg_minutes": 180}'::jsonb,
  '3) the organizer''s time to answer over the period (_organizer_response_stats)');

-- ---------- 4) similar tours ----------
-- Conversions of the kind «горы» with ≥ 20 views: А1 3, Б11 0, Б12 5, Б13 2,
-- Б14 1, Б15 10 → the median of six is 2.5 (Б16 has 19 views, Б17 is demo).
select pg_temp.check(
  (select pg_temp.tour(j, pg_temp.t(1)) from sx) @> '{"peer_tours": 6}'::jsonb
  and (select (pg_temp.tour(j, pg_temp.t(1)) ->> 'peer_conversion')::numeric from sx) = 2.5,
  '4) А1 is compared with the median of six similar tours');
select pg_temp.check(
  (select pg_temp.tour(j, pg_temp.t(2)) from sx) @> '{"peer_tours": 0, "peer_conversion": null}'::jsonb,
  '4) no similar tours with views: no median');
-- Fewer than five similar tours: the median is not given.
select pg_temp.act_as_system();
update public.tour_daily_stats set views = 10 where tour_id in (pg_temp.t(14), pg_temp.t(15));
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select pg_temp.tour(public.my_tour_stats(30), pg_temp.t(1))) @> '{"peer_tours": 4, "peer_conversion": null}'::jsonb,
  '4) four similar tours are too few: no median');

-- ---------- 5) by day ----------
create temp table dx as select * from public.my_tour_stats_daily(pg_temp.t(1), 30);
select pg_temp.check((select count(*) from dx) = 30
  and (select min(day) from dx) = pg_temp.today() - 29 and (select max(day) from dx) = pg_temp.today(),
  '5) a row for each of the 30 days');
select pg_temp.check(
  (select sum(views) from dx) = 100 and (select sum(clicks) from dx) = 10
  and (select sum(whatsapp) from dx) = 3 and (select sum(likes) from dx) = 1
  and (select sum(bookings) from dx) = 3 and (select sum(accepted) from dx) = 1,
  '5) the days add up to the period');
select pg_temp.check(
  (select views from dx where day = pg_temp.today()) = 40
  and (select views from dx where day = pg_temp.today() - 10) = 60
  and (select views from dx where day = pg_temp.today() - 1) = 0,
  '5) each day its own numbers, empty days are zeros');
select pg_temp.check(
  (select count(*) from public.my_tour_stats_daily(pg_temp.t(1), 7)) = 7
  and (select count(*) from public.my_tour_stats_daily(pg_temp.t(1), 90)) = 90
  and (select sum(views) from public.my_tour_stats_daily(pg_temp.t(1), 90)) = 600,
  '5) 7 and 90 days');

-- ---------- 6) track_tour feeds it ----------
select pg_temp.act_as_anon();
select set_config('request.headers', '{"cf-connecting-ip": "203.0.113.70", "user-agent": "stats-test"}', true);
select public.track_tour(pg_temp.t(2), 'view');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select pg_temp.tour(public.my_tour_stats(7), pg_temp.t(2)) ->> 'views')::int = 1,
  '6) a guest''s view through track_tour is in the organizer''s numbers');

-- ---------- 7) grants ----------
select pg_temp.act_as_system();
select pg_temp.check(
  not has_function_privilege('anon', 'public.my_tour_stats(integer)', 'execute')
  and not has_function_privilege('anon', 'public.my_tour_stats_daily(uuid, integer)', 'execute')
  and has_function_privilege('authenticated', 'public.my_tour_stats(integer)', 'execute')
  and has_function_privilege('authenticated', 'public.my_tour_stats_daily(uuid, integer)', 'execute')
  and not has_function_privilege('authenticated', 'public._tour_stats_from(integer)', 'execute'),
  '7) signed-in people only; the helper for no one');
select pg_temp.check(
  exists (select 1 from public.cc_migration_marks where name = '20261201170000_cc_organizer_analytics'),
  '7) the migration mark is there');

rollback;
