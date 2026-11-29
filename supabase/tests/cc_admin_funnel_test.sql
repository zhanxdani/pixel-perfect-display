-- Tests for the business funnel of /admin/funnel:
-- supabase/migrations/20261129200000_cc_admin_funnel.sql (docs/funnel.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_admin_funnel_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».
-- The fixtures are built so that every number is known in advance: 3 weeks
-- (1–21 June 2026), 4 tours (one demo), 9 bookings (two demo, one outside).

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
  select ('af900000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;
create function pg_temp.t(_n integer) returns uuid language sql immutable as $$
  select ('af910000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;
create function pg_temp.b(_n integer) returns uuid language sql immutable as $$
  select ('af920000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;
create function pg_temp.o(_n integer) returns uuid language sql immutable as $$
  select ('af930000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;
create function pg_temp.c(_n integer) returns uuid language sql immutable as $$
  select ('af940000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;
create function pg_temp.r(_n integer) returns uuid language sql immutable as $$
  select ('af950000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  (pg_temp.u(1), 'funnel-admin@test.kg', '{"name": "Админ"}', now()),
  (pg_temp.u(2), 'funnel-moderator@test.kg', '{"name": "Модератор"}', now()),
  (pg_temp.u(3), 'funnel-tourist@test.kg', '{"name": "Турист"}', now()),
  (pg_temp.u(4), 'funnel-org-a@test.kg', '{"name": "Гид А"}', now()),
  (pg_temp.u(5), 'funnel-org-b@test.kg', '{"name": "Гид Б"}', now());
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id = pg_temp.u(2);

insert into public.organizer_profiles (id, user_id, display_name) values
  (pg_temp.o(1), pg_temp.u(4), 'Воронка: гид А'),
  (pg_temp.o(2), pg_temp.u(5), 'Воронка: гид Б');

insert into public.categories (id, name_ru, name_en, slug, sort_order, is_active) values
  (pg_temp.c(1), 'Воронка: горы', 'Funnel mountains', 'funnel-test-mountains', 3001, true),
  (pg_temp.c(2), 'Воронка: озёра', 'Funnel lakes', 'funnel-test-lakes', 3002, true);

insert into public.regions (id, name_ru, name_en, slug) values
  (pg_temp.r(1), 'Воронка: Нарын', 'Funnel Naryn', 'funnel-test-naryn'),
  (pg_temp.r(2), 'Воронка: Иссык-Куль', 'Funnel Issyk-Kul', 'funnel-test-issyk-kul');
insert into public.locations (id, region_id, name_ru, name_en, slug) values
  (pg_temp.r(11), pg_temp.r(1), 'Воронка: Кочкор', 'Funnel Kochkor', 'funnel-test-kochkor'),
  (pg_temp.r(12), pg_temp.r(2), 'Воронка: Каракол', 'Funnel Karakol', 'funnel-test-karakol');

insert into public.tours (id, organizer_id, slug, title, price_kgs, status, published_at, max_participants,
  short_description, description, duration_hours, is_demo)
values
  -- 1: organizer A, two kinds (an old tour: counted in the first, «горы»), Naryn.
  (pg_temp.t(1), pg_temp.o(1), 'funnel-t1', 'Воронка: тур 1', 5000, 'published', now(), 10, 'К', 'П', 8, false),
  -- 2: organizer A, «озёра», places in two regions.
  (pg_temp.t(2), pg_temp.o(1), 'funnel-t2', 'Воронка: тур 2', 5000, 'published', now(), 10, 'К', 'П', 8, false),
  -- 3: organizer B, «озёра», no places.
  (pg_temp.t(3), pg_temp.o(2), 'funnel-t3', 'Воронка: тур 3', 5000, 'published', now(), 10, 'К', 'П', 8, false),
  -- 4: a demo tour: never counted.
  (pg_temp.t(4), pg_temp.o(2), 'funnel-t4', 'Воронка: демо', 5000, 'published', now(), 10, 'К', 'П', 8, true);
insert into public.tour_categories (tour_id, category_id) values
  (pg_temp.t(1), pg_temp.c(1)), (pg_temp.t(1), pg_temp.c(2)),
  (pg_temp.t(2), pg_temp.c(2)), (pg_temp.t(3), pg_temp.c(2)), (pg_temp.t(4), pg_temp.c(1));
insert into public.tour_locations (tour_id, location_id) values
  (pg_temp.t(1), pg_temp.r(11)),
  (pg_temp.t(2), pg_temp.r(11)), (pg_temp.t(2), pg_temp.r(12)),
  (pg_temp.t(4), pg_temp.r(11));

insert into public.tour_daily_stats (tour_id, day, views, clicks, whatsapp) values
  (pg_temp.t(1), '2026-05-31', 999, 99, 9),   -- the Sunday before: outside
  (pg_temp.t(1), '2026-06-01', 100, 20, 5),
  (pg_temp.t(1), '2026-06-09', 50, 10, 2),
  (pg_temp.t(3), '2026-06-10', 20, 4, 0),
  (pg_temp.t(2), '2026-06-15', 30, 6, 1),
  (pg_temp.t(4), '2026-06-02', 1000, 100, 10); -- demo

insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status,
  status_changed_at, created_at, is_demo)
values
  -- week 1
  (pg_temp.b(1), pg_temp.t(1), null, 'Гость 1', '+996555000001', '2026-07-01', 'completed', now(),
    '2026-06-02 10:00+06', false),
  (pg_temp.b(2), pg_temp.t(1), null, 'Гость 2', '+996555000002', '2026-07-01', 'rejected', now(),
    '2026-06-03 10:00+06', false),
  -- 31 May 19:30 UTC is 1 June 01:30 in Bishkek: inside, week 1.
  (pg_temp.b(9), pg_temp.t(1), null, 'Гость 9', '+996555000009', '2026-07-01', 'new', null,
    '2026-05-31 19:30+00', false),
  -- week 2: accepted, then cancelled
  (pg_temp.b(3), pg_temp.t(2), null, 'Гость 3', '+996555000003', '2026-07-01', 'cancelled', now(),
    '2026-06-09 10:00+06', false),
  -- week 3: no answer yet; cancelled by the tourist before any answer
  (pg_temp.b(4), pg_temp.t(3), null, 'Гость 4', '+996555000004', '2026-07-01', 'new', null,
    '2026-06-16 10:00+06', false),
  (pg_temp.b(5), pg_temp.t(3), null, 'Гость 5', '+996555000005', '2026-07-01', 'cancelled', now(),
    '2026-06-16 12:00+06', false),
  -- not counted: a demo tour, a demo booking, 31 May 23:00 in Bishkek
  (pg_temp.b(6), pg_temp.t(4), null, 'Гость 6', '+996555000006', '2026-07-01', 'accepted', now(),
    '2026-06-02 10:00+06', false),
  (pg_temp.b(7), pg_temp.t(1), null, 'Гость 7', '+996555000007', '2026-07-01', 'accepted', now(),
    '2026-06-02 10:00+06', true),
  (pg_temp.b(8), pg_temp.t(1), null, 'Гость 8', '+996555000008', '2026-07-01', 'accepted', now(),
    '2026-05-31 17:00+00', false);

-- The history as it would have been written, with known times.
delete from public.booking_status_history where booking_id in (
  select pg_temp.b(n) from generate_series(1, 9) n);
insert into public.booking_status_history (booking_id, from_status, to_status, changed_by_role, created_at) values
  (pg_temp.b(1), null, 'new', 'tourist', '2026-06-02 10:00+06'),
  (pg_temp.b(1), 'new', 'accepted', 'organizer', '2026-06-02 12:00+06'),      -- 2 h
  (pg_temp.b(1), 'accepted', 'completed', 'organizer', '2026-07-02 10:00+06'),
  (pg_temp.b(2), null, 'new', 'tourist', '2026-06-03 10:00+06'),
  (pg_temp.b(2), 'new', 'rejected', 'organizer', '2026-06-03 20:00+06'),      -- 10 h
  (pg_temp.b(9), null, 'new', 'tourist', '2026-05-31 19:30+00'),
  (pg_temp.b(3), null, 'new', 'tourist', '2026-06-09 10:00+06'),
  (pg_temp.b(3), 'new', 'accepted', 'organizer', '2026-06-09 14:00+06'),      -- 4 h
  (pg_temp.b(3), 'accepted', 'cancelled', 'tourist', '2026-06-10 10:00+06'),
  (pg_temp.b(4), null, 'new', 'tourist', '2026-06-16 10:00+06'),
  (pg_temp.b(5), null, 'new', 'tourist', '2026-06-16 12:00+06'),
  (pg_temp.b(5), 'new', 'cancelled', 'tourist', '2026-06-16 13:00+06'),
  (pg_temp.b(6), null, 'new', 'tourist', '2026-06-02 10:00+06'),
  (pg_temp.b(6), 'new', 'accepted', 'organizer', '2026-06-02 11:00+06'),
  (pg_temp.b(7), null, 'new', 'tourist', '2026-06-02 10:00+06'),
  (pg_temp.b(7), 'new', 'accepted', 'organizer', '2026-06-02 11:00+06'),
  (pg_temp.b(8), null, 'new', 'tourist', '2026-05-31 17:00+00'),
  (pg_temp.b(8), 'new', 'accepted', 'organizer', '2026-05-31 18:00+00');

-- What the admin gets, kept in a table so the checks read it easily.
select pg_temp.act_as(pg_temp.u(1));
create temp table fx as
  select g.grp, x.*
  from unnest(array['total', 'week', 'category', 'organizer', 'region']) g(grp)
  cross join lateral public.admin_funnel('2026-06-01', '2026-06-21', g.grp) x;

create function pg_temp.fr(_grp text, _key text) returns fx language sql as $$
  select * from fx where grp = _grp and group_key = _key
$$;

-- ---------- 1) who may call it ----------
select pg_temp.act_as_anon();
select pg_temp.check_error($q$select * from public.admin_funnel('2026-06-01', '2026-06-21', 'total')$q$,
  'permission denied', '1) a guest cannot call it');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error($q$select * from public.admin_funnel('2026-06-01', '2026-06-21', 'total')$q$,
  'admin_only', '1) a tourist cannot');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error($q$select * from public.admin_funnel('2026-06-01', '2026-06-21', 'total')$q$,
  'admin_only', '1) nor a moderator');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error($q$select * from public.admin_funnel('2026-06-01', '2026-06-21', 'organizer')$q$,
  'admin_only', '1) nor an organizer');

select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error($q$select * from public.admin_funnel('2026-06-01', '2026-06-21', 'day')$q$,
  'funnel_invalid_group', '1) an unknown grouping');
select pg_temp.check_error($q$select * from public.admin_funnel('2026-06-21', '2026-06-01', 'week')$q$,
  'funnel_invalid_period', '1) the end before the start');
select pg_temp.check_error($q$select * from public.admin_funnel(null, '2026-06-01', 'week')$q$,
  'funnel_invalid_period', '1) no start');
select pg_temp.check_error($q$select * from public.admin_funnel('2024-01-01', '2026-06-01', 'week')$q$,
  'funnel_invalid_period', '1) more than 400 days');

-- ---------- 2) the period's total ----------
select pg_temp.check((select count(*) from fx where grp = 'total') = 1, '2) total: one row');
select pg_temp.check(
  (select (r.views, r.clicks, r.whatsapp) = (200, 40, 8) from pg_temp.fr('total', 'total') r),
  '2) views, clicks, WhatsApp: the days inside, no demo tour');
select pg_temp.check(
  (select (r.bookings, r.accepted, r.completed, r.rejected, r.cancelled, r.answered) = (6, 2, 1, 1, 2, 3)
   from pg_temp.fr('total', 'total') r),
  '2) bookings by Bishkek day without demo; accepted counts the one cancelled later');
select pg_temp.check((select r.response_hours = 4.0 from pg_temp.fr('total', 'total') r),
  '2) the median answer: 2, 4, 10 hours → 4');
select pg_temp.check((select r.group_label = 'Всего' from pg_temp.fr('total', 'total') r), '2) its label');

-- ---------- 3) weeks ----------
select pg_temp.check(
  (select array_agg(group_key order by group_key) from fx where grp = 'week')
    = array['2026-06-01', '2026-06-08', '2026-06-15'],
  '3) three weeks from Monday');
select pg_temp.check(
  (select (r.views, r.bookings, r.accepted, r.rejected, r.response_hours) = (100, 3, 1, 1, 6.0)
   from pg_temp.fr('week', '2026-06-01') r),
  '3) week 1: the night booking of 31 May UTC is in it; median of 2 and 10 is 6');
select pg_temp.check(
  (select (r.views, r.clicks, r.bookings, r.accepted, r.cancelled, r.response_hours) = (70, 14, 1, 1, 1, 4.0)
   from pg_temp.fr('week', '2026-06-08') r),
  '3) week 2');
select pg_temp.check(
  (select (r.views, r.bookings, r.cancelled, r.answered) = (30, 2, 1, 0) and r.response_hours is null
   from pg_temp.fr('week', '2026-06-15') r),
  '3) week 3: no answers — no median');
select pg_temp.check(
  (select array_agg(group_key order by group_key)
   from public.admin_funnel('2026-06-03', '2026-06-10', 'week'))
    = array['2026-06-01', '2026-06-08'],
  '3) a period from a Wednesday starts with that week');
select pg_temp.check(
  (select count(*) = 2 and sum(views) = 0 and sum(bookings) = 0
   from public.admin_funnel('2025-01-06', '2025-01-19', 'week')),
  '3) empty weeks are rows with zeros');
select pg_temp.check(
  (select count(*) = 1 and sum(bookings) = 0 and max(response_hours) is null
   from public.admin_funnel('2025-01-06', '2025-01-19', 'total')),
  '3) an empty period still has its total');

-- ---------- 4) groups: every tour in one group, the sums are the total ----------
select pg_temp.check(
  (select bool_and(s.ok) from (
    select (sum(views), sum(clicks), sum(whatsapp), sum(bookings), sum(accepted), sum(completed),
            sum(rejected), sum(cancelled), sum(answered)) = (200, 40, 8, 6, 2, 1, 1, 2, 3) as ok
    from fx where grp <> 'total' group by grp) s),
  '4) by week, kind, organizer and region the sums equal the total');

select pg_temp.check(
  (select (r.group_label, r.views, r.bookings, r.accepted, r.response_hours) = ('Воронка: гид А', 180, 4, 2, 4.0)
   from pg_temp.fr('organizer', pg_temp.o(1)::text) r),
  '4) organizer A: tours 1 and 2');
select pg_temp.check(
  (select (r.views, r.bookings, r.accepted) = (20, 2, 0) and r.response_hours is null
   from pg_temp.fr('organizer', pg_temp.o(2)::text) r),
  '4) organizer B: only the real tour');
select pg_temp.check(
  (select array_agg(group_key) from fx where grp = 'organizer') = array[pg_temp.o(1)::text, pg_temp.o(2)::text],
  '4) more bookings first');

select pg_temp.check(
  (select (r.group_label, r.views, r.bookings) = ('Воронка: горы', 150, 3)
   from pg_temp.fr('category', pg_temp.c(1)::text) r),
  '4) a tour with two kinds is counted once, in the first kind');
select pg_temp.check(
  (select (r.views, r.bookings) = (50, 3) from pg_temp.fr('category', pg_temp.c(2)::text) r),
  '4) «озёра»: tours 2 and 3');

select pg_temp.check(
  (select (r.group_label, r.views, r.bookings) = ('Воронка: Нарын', 150, 3)
   from pg_temp.fr('region', pg_temp.r(1)::text) r),
  '4) region: Naryn');
select pg_temp.check(
  (select (r.group_label, r.views, r.bookings) = ('Несколько регионов', 30, 1)
   from pg_temp.fr('region', 'multi') r),
  '4) places in two regions');
select pg_temp.check(
  (select (r.group_label, r.views, r.bookings) = ('Без региона', 20, 2)
   from pg_temp.fr('region', 'none') r),
  '4) no places');
select pg_temp.check(
  (select count(*) = 0 from fx where grp = 'region' and group_key = pg_temp.r(2)::text),
  '4) a region with no counted tour is not listed');

rollback;
