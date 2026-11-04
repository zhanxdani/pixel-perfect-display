-- Tests for «Топ-выбор», golden categories and the tour counter:
-- supabase/migrations/20261104160000_cc_top_picks.sql (docs/top-picks.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_top_picks_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …». The
-- migration runs here (twice), so the database may have it or not.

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

-- The request's headers, as PostgREST sets them.
create function pg_temp.from_ip(_ip text, _agent text default 'Test browser') returns void language plpgsql as $$
begin
  perform set_config('request.headers', json_build_object('x-forwarded-for', _ip || ', 10.0.0.1', 'user-agent', _agent)::text, true);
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

-- 1 admin, 2 moderator, 3 tourist, 4 organizer.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('af000000-0000-0000-0000-00000000000' || _n)::uuid
$$;
create function pg_temp.t(_n integer) returns uuid language sql immutable as $$
  select ('af400000-0000-0000-0000-00000000000' || _n)::uuid
$$;
create function pg_temp.c(_n integer) returns uuid language sql immutable as $$
  select ('af500000-0000-0000-0000-00000000000' || _n)::uuid
$$;
create function pg_temp.has(_list jsonb, _id uuid) returns boolean language sql immutable as $$
  select _list @> to_jsonb(array[_id::text])
$$;
create function pg_temp.logged(_action text, _entity uuid) returns bigint language sql security definer as $$
  select count(*) from public.admin_audit_log where action = _action and entity_id = _entity
$$;

-- ---------- the migration ----------
insert into public.categories (name_ru, name_en, slug, sort_order, is_active)
select 'Вокруг света', 'Around the world', 'type-agencies', 130, true
where not exists (select 1 from public.categories where slug = 'type-agencies');
create temp table had_gold as
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'categories' and column_name = 'is_gold'
  ) as had;

\ir ../migrations/20261104160000_cc_top_picks.sql

select pg_temp.check(
  (select had from had_gold) or (select is_gold from public.categories where slug = 'type-agencies'),
  '0) «Вокруг света» is gold, as it was in the site''s code');

-- Reads past RLS: the checks look at the numbers, not at who may see them.
create function pg_temp.views(_tour uuid) returns integer language sql security definer as $$
  select coalesce(sum(views), 0)::int from public.tour_daily_stats where tour_id = _tour
$$;
create function pg_temp.clicks(_tour uuid) returns integer language sql security definer as $$
  select coalesce(sum(clicks), 0)::int from public.tour_daily_stats where tour_id = _tour
$$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  (pg_temp.u(1), 'top-admin@test.kg', '{"name": "Админ"}', now()),
  (pg_temp.u(2), 'top-moderator@test.kg', '{"name": "Модератор"}', now()),
  (pg_temp.u(3), 'top-tourist@test.kg', '{"name": "Турист"}', now()),
  (pg_temp.u(4), 'top-organizer@test.kg', '{"name": "Гид"}', now());
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id = pg_temp.u(2);

insert into public.categories (id, name_ru, name_en, slug, sort_order, is_active) values
  (pg_temp.c(1), 'Топ-горы', 'Top mountains', 'top-test-mountains', 2001, true),
  (pg_temp.c(2), 'Топ-вода', 'Top water', 'top-test-water', 2002, true),
  (pg_temp.c(3), 'Скрытая', 'Hidden', 'top-test-hidden', 2003, false);
insert into public.organizer_profiles (id, user_id, display_name)
values ('af300000-0000-0000-0000-000000000004', pg_temp.u(4), 'Организатор топа');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status, published_at, max_participants,
  short_description, description, duration_hours)
values
  (pg_temp.t(1), 'af300000-0000-0000-0000-000000000004', 'top-published', 'Опубликованный тур', 5000,
    'published', now() - interval '1 day', 10, 'Коротко', 'Подробно', 8),
  (pg_temp.t(2), 'af300000-0000-0000-0000-000000000004', 'top-pending', 'Тур на модерации', 6000,
    'pending_review', null, 10, 'Коротко', 'Подробно', 8);
insert into public.tour_categories (tour_id, category_id) values
  (pg_temp.t(1), pg_temp.c(1)), (pg_temp.t(1), pg_temp.c(3)), (pg_temp.t(2), pg_temp.c(2));

-- ---------- 1) golden categories ----------
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error(format('select public.staff_set_category_gold(%L, true)', pg_temp.c(1)),
  'moderator_only', '1) a tourist cannot mark a category');
select pg_temp.act_as_anon();
select pg_temp.check_error(format('select public.staff_set_category_gold(%L, true)', pg_temp.c(1)),
  'permission denied', '1) nor can a guest');

select pg_temp.act_as(pg_temp.u(2));
select public.staff_set_category_gold(pg_temp.c(1), true, now() + interval '7 days');
select pg_temp.act_as_anon();
select pg_temp.check(pg_temp.has(public.get_featured() -> 'gold_categories', pg_temp.c(1)),
  '1) a moderator marks a category gold until a date; a guest sees it');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error(format('select public.staff_set_category_gold(%L, true, now() - interval ''1 hour'')', pg_temp.c(2)),
  'featured_until_past', '1) an end date in the past is refused');
select pg_temp.check_error(format('select public.staff_set_category_gold(%L, true)', gen_random_uuid()),
  'featured_not_found', '1) an unknown category');
select public.staff_set_category_gold(pg_temp.c(2), true);
select pg_temp.act_as_system();
update public.categories set gold_until = now() - interval '1 minute' where id = pg_temp.c(1);
select pg_temp.act_as_anon();
select pg_temp.check(
  not pg_temp.has(public.get_featured() -> 'gold_categories', pg_temp.c(1))
    and pg_temp.has(public.get_featured() -> 'gold_categories', pg_temp.c(2)),
  '1) gold ends by itself at its date; without a date it stays');
select pg_temp.act_as(pg_temp.u(1));
select public.staff_set_category_gold(pg_temp.c(2), false, now() + interval '1 day');
select pg_temp.act_as_system();
select pg_temp.check(
  (select not is_gold and gold_until is null from public.categories where id = pg_temp.c(2)),
  '1) an admin turns it off; the date is cleared with it');
select pg_temp.check(pg_temp.logged('category.gold', pg_temp.c(2)) = 2, '1) every change is in the log');

-- ---------- 2) «Топ-выбор» ----------
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error(format('select public.staff_set_tour_top_pick(%L, true)', pg_temp.t(1)),
  'moderator_only', '2) an organizer cannot mark their own tour');
select pg_temp.act_as(pg_temp.u(2));
select public.staff_set_tour_top_pick(pg_temp.t(1), true);
select public.staff_set_tour_top_pick(pg_temp.t(2), true, now() + interval '3 days');
select pg_temp.act_as_anon();
select pg_temp.check(
  pg_temp.has(public.get_featured() -> 'top_tours', pg_temp.t(1))
    and not pg_temp.has(public.get_featured() -> 'top_tours', pg_temp.t(2)),
  '2) a published tour is a top pick; one not published is not shown yet');
select pg_temp.check(
  pg_temp.has(public.get_featured() -> 'top_categories', pg_temp.c(1))
    and not pg_temp.has(public.get_featured() -> 'top_categories', pg_temp.c(2))
    and not pg_temp.has(public.get_featured() -> 'top_categories', pg_temp.c(3)),
  '2) its shown categories get the orange ring; a hidden one and the unpublished tour''s do not');
select pg_temp.act_as_system();
update public.tours set top_pick_until = now() - interval '1 minute' where id = pg_temp.t(1);
select pg_temp.act_as_anon();
select pg_temp.check(not pg_temp.has(public.get_featured() -> 'top_tours', pg_temp.t(1)),
  '2) a top pick ends by itself at its date');
select pg_temp.act_as_system();
update public.tours set top_pick_until = null where id = pg_temp.t(1);
update public.profiles set status = 'blocked' where id = pg_temp.u(4);
select pg_temp.act_as_anon();
select pg_temp.check(not pg_temp.has(public.get_featured() -> 'top_tours', pg_temp.t(1)),
  '2) a blocked organizer''s tour is not shown');
select pg_temp.act_as_system();
update public.profiles set status = 'active' where id = pg_temp.u(4);
select pg_temp.check(pg_temp.logged('tour.top_pick', pg_temp.t(1)) = 1, '2) the change is in the log');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error(format('select public.staff_set_tour_top_pick(%L, true)', gen_random_uuid()),
  'featured_not_found', '2) an unknown tour');

-- ---------- 3) the counter ----------
select pg_temp.act_as_anon();
select pg_temp.from_ip('203.0.113.7');
select public.track_tour(pg_temp.t(1), 'view');
select public.track_tour(pg_temp.t(1), 'view');
select pg_temp.check(pg_temp.views(pg_temp.t(1)) = 1, '3) a view counts once a day per visitor');
select public.track_tour(pg_temp.t(1), 'click');
select pg_temp.from_ip('203.0.113.8');
select public.track_tour(pg_temp.t(1), 'view');
select pg_temp.from_ip('203.0.113.8', 'Another browser');
select public.track_tour(pg_temp.t(1), 'view');
select pg_temp.check(pg_temp.views(pg_temp.t(1)) = 3 and pg_temp.clicks(pg_temp.t(1)) = 1,
  '3) clicks apart from views; another address or browser is another visitor');
select public.track_tour(pg_temp.t(2), 'view');
select public.track_tour(pg_temp.t(1), 'like');
select pg_temp.check(pg_temp.views(pg_temp.t(2)) = 0 and pg_temp.views(pg_temp.t(1)) = 3,
  '3) a tour that is not shown and an unknown event count nothing');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.from_ip('203.0.113.9');
select public.track_tour(pg_temp.t(1), 'view');
select pg_temp.check(pg_temp.views(pg_temp.t(1)) = 3, '3) the organizer''s own visits do not count');

-- Nothing about visitors is readable from the site.
select pg_temp.act_as_anon();
select pg_temp.check_error('select count(*) from public.tour_stat_hits', 'permission denied', '3) a guest cannot read who was counted');
select pg_temp.check_error('select count(*) from public.tour_daily_stats', 'permission denied', '3) nor the numbers');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check((select count(*) from public.tour_daily_stats) = 0, '3) a tourist sees no numbers');
select pg_temp.check_error('select count(*) from public.tour_stat_salts', 'permission denied', '3) nor the salt');

-- 300 counted events a visitor a day at most.
select pg_temp.act_as_system();
insert into public.tour_stat_hits (day, visitor, tour_id, kind)
select (now() at time zone 'Asia/Bishkek')::date,
  encode(sha256(convert_to(s.salt || '|' || '198.51.100.1' || '|' || 'Bot', 'UTF8')), 'hex'),
  gen_random_uuid(), 'view'
from public.tour_stat_salts s, generate_series(1, 300)
where s.day = (now() at time zone 'Asia/Bishkek')::date;
select pg_temp.act_as_anon();
select pg_temp.from_ip('198.51.100.1', 'Bot');
select public.track_tour(pg_temp.t(1), 'view');
select pg_temp.check(pg_temp.views(pg_temp.t(1)) = 3, '3) after 300 events a day a visitor is not counted');

-- A new day forgets who was counted the day before yesterday.
select pg_temp.act_as_system();
insert into public.tour_stat_salts (day, salt) values ((now() at time zone 'Asia/Bishkek')::date - 3, 'old');
insert into public.tour_stat_hits (day, visitor, tour_id, kind)
values ((now() at time zone 'Asia/Bishkek')::date - 3, 'old-visitor', pg_temp.t(1), 'view');
delete from public.tour_stat_salts where day = (now() at time zone 'Asia/Bishkek')::date;
select pg_temp.act_as_anon();
select pg_temp.from_ip('192.0.2.1');
select public.track_tour(pg_temp.t(1), 'view');
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from public.tour_stat_hits where visitor = 'old-visitor')
    and not exists (select 1 from public.tour_stat_salts where salt = 'old')
    and exists (select 1 from public.tour_stat_salts where day = (now() at time zone 'Asia/Bishkek')::date),
  '3) hashes older than two days are deleted with their salt; the new day has a new salt');
select pg_temp.check(pg_temp.views(pg_temp.t(1)) = 4, '3) the new day''s visitor counts');

-- ---------- 4) the admin page ----------
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error('select public.staff_featured()', 'moderator_only', '4) a tourist cannot open it');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  exists (select 1 from jsonb_array_elements(public.staff_featured() -> 'categories') c
          where c ->> 'id' = pg_temp.c(1)::text and (c ->> 'is_gold')::boolean and not (c ->> 'gold_now')::boolean),
  '4) categories with their gold and whether it is on now');
select pg_temp.check(
  exists (select 1 from jsonb_array_elements(public.staff_featured() -> 'top_tours') x
          where x ->> 'id' = pg_temp.t(2)::text and not (x ->> 'visible')::boolean),
  '4) the pinned tours, with whether they are shown');
select pg_temp.check(
  exists (select 1 from jsonb_array_elements(public.staff_featured() -> 'popular') x
          where x ->> 'id' = pg_temp.t(1)::text and (x ->> 'views')::int = 4 and (x ->> 'clicks')::int = 1),
  '4) the last 14 days by tour');
select pg_temp.check(public.staff_featured() ->> 'stats_since' is not null, '4) since when the numbers are kept');

-- ---------- 5) again ----------
select pg_temp.act_as_system();
\ir ../migrations/20261104160000_cc_top_picks.sql
select pg_temp.check(
  (select is_top_pick from public.tours where id = pg_temp.t(1))
    and (select not is_gold from public.categories where id = pg_temp.c(2))
    and pg_temp.views(pg_temp.t(1)) = 4,
  '5) running it again keeps the marks and the numbers');

rollback;
