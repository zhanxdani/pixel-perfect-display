-- Tests for one kind per tour and «Вокруг света» without places in Kyrgyzstan —
-- supabase/migrations/20261105150000_cc_one_category.sql (docs/catalog.md, «Один вид»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_one_category_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …». The
-- migration runs here (twice, and once more for the data step), so the
-- database may have it or not.

begin;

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

-- 1 admin, 4 organizer.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('ab000000-0000-0000-0000-00000000000' || _n)::uuid
$$;

-- ---------- the migration (twice) ----------
insert into public.categories (name_ru, name_en, slug, sort_order, is_active)
select v.name_ru, v.name_en, v.slug, v.sort_order, true
from (values ('Вокруг света', 'Around the world', 'type-agencies', 130),
             ('Пешие', 'Hiking', 'hiking', 10),
             ('Вода', 'Water', 'lakes', 30),
             ('Горы', 'Mountains', 'mountain-tours', 20)) v(name_ru, name_en, slug, sort_order)
where not exists (select 1 from public.categories c where c.slug = v.slug);

\ir ../migrations/20261105150000_cc_one_category.sql
\ir ../migrations/20261105150000_cc_one_category.sql

create function pg_temp.cat(_slug text) returns uuid language sql stable as $$
  select id from public.categories where slug = _slug
$$;
create function pg_temp.kinds(_tour uuid) returns text language sql stable security definer as $$
  select coalesce(string_agg(c.slug, ',' order by c.sort_order, c.slug), '')
  from public.tour_categories tc join public.categories c on c.id = tc.category_id
  where tc.tour_id = _tour
$$;
create function pg_temp.places(_tour uuid) returns bigint language sql stable security definer as $$
  select count(*) from public.tour_locations where tour_id = _tour
$$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  (pg_temp.u(1), 'one-admin@test.kg', '{"name": "Админ"}', now()),
  (pg_temp.u(4), 'one-organizer@test.kg', '{"name": "Гид"}', now());
update public.profiles set is_admin = true where id = pg_temp.u(1);
insert into public.organizer_profiles (id, user_id, display_name) values
  ('ab300000-0000-0000-0000-000000000004', pg_temp.u(4), 'Гид одного вида');
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
values (pg_temp.u(4), 9900041, 9900041, true);

insert into public.regions (id, name_ru, name_en, slug) values
  ('ab400000-0000-0000-0000-000000000001', 'Регион один вид', 'One kind region', 'cc-one-region');
insert into public.locations (id, region_id, name_ru, name_en, slug) values
  ('ab500000-0000-0000-0000-000000000001', 'ab400000-0000-0000-0000-000000000001', 'Место 1', 'Place 1', 'cc-one-loc-1'),
  ('ab500000-0000-0000-0000-000000000002', 'ab400000-0000-0000-0000-000000000001', 'Место 2', 'Place 2', 'cc-one-loc-2');

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated, anon;
create function pg_temp.id(_name text) returns uuid language sql stable as $$
  select id from ids where name = _name
$$;

-- A tour as the form sends it, with these kinds and places.
create function pg_temp.draft(_kinds jsonb, _places jsonb) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'title', 'Тур одного вида',
    'short_description', 'Коротко',
    'description', 'Подробно',
    'format', 'group',
    'duration_hours', 8,
    'max_participants', 10,
    'price_kgs', 3000,
    'difficulty', 'easy',
    'photos', jsonb_build_array(
      'https://x.supabase.co/storage/v1/object/public/tour-media/' || pg_temp.u(4) || '/a.webp'),
    'category_ids', _kinds,
    'location_ids', _places)
$$;

-- ---------- 1) save_tour: one kind ----------
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error(
  format($q$select public.save_tour(null, %L::jsonb)$q$,
    pg_temp.draft(jsonb_build_array(pg_temp.cat('hiking'), pg_temp.cat('lakes')), '[]'::jsonb)),
  'tour_one_category', '1) two kinds: refused');
select pg_temp.check(
  (select count(*) from public.tours where title = 'Тур одного вида') = 0,
  '1) and nothing is saved');
insert into ids values ('hike', public.save_tour(null, pg_temp.draft(
  jsonb_build_array(pg_temp.cat('hiking'), pg_temp.cat('hiking')),
  jsonb_build_array('ab500000-0000-0000-0000-000000000001'))));
select pg_temp.check(
  pg_temp.kinds(pg_temp.id('hike')) = 'hiking' and pg_temp.places(pg_temp.id('hike')) = 1,
  '1) one kind (sent twice counts once) and its place: saved');
select public.save_tour(pg_temp.id('hike'), pg_temp.draft('[]'::jsonb,
  jsonb_build_array('ab500000-0000-0000-0000-000000000001')));
select pg_temp.check(
  pg_temp.kinds(pg_temp.id('hike')) = '',
  '1) no kind at all: allowed, as before');
select pg_temp.check_error(
  format($q$select public.save_tour(%L, %L::jsonb)$q$, pg_temp.id('hike'),
    pg_temp.draft(jsonb_build_array(pg_temp.cat('hiking'), pg_temp.cat('mountain-tours')), '[]'::jsonb)),
  'tour_one_category', '1) an existing tour: two kinds refused too');

-- ---------- 2) «Вокруг света»: no places in Kyrgyzstan ----------
select public.save_tour(pg_temp.id('hike'), pg_temp.draft(
  jsonb_build_array(pg_temp.cat('type-agencies')),
  jsonb_build_array('ab500000-0000-0000-0000-000000000001', 'ab500000-0000-0000-0000-000000000002')));
select pg_temp.check(
  pg_temp.kinds(pg_temp.id('hike')) = 'type-agencies' and pg_temp.places(pg_temp.id('hike')) = 0,
  '2) a tour becomes «Вокруг света»: its places in Kyrgyzstan are dropped, the ones sent too');
select public.save_tour(pg_temp.id('hike'), pg_temp.draft(
  jsonb_build_array(pg_temp.cat('hiking')),
  jsonb_build_array('ab500000-0000-0000-0000-000000000002')));
select pg_temp.check(
  pg_temp.kinds(pg_temp.id('hike')) = 'hiking' and pg_temp.places(pg_temp.id('hike')) = 1,
  '2) back to another kind: places are saved again');

-- ---------- 3) review and publishing ----------
-- A tour saved with two kinds before the rule.
select pg_temp.act_as_system();
insert into public.tour_categories (tour_id, category_id) values (pg_temp.id('hike'), pg_temp.cat('lakes'));
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error(
  format($q$select public.submit_tour_for_review(%L)$q$, pg_temp.id('hike')),
  'tour_one_category', '3) two kinds: it cannot go to review');
select pg_temp.act_as_system();
update public.tours set status = 'pending_review' where id = pg_temp.id('hike');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error(
  format($q$select public.admin_publish_tour(%L)$q$, pg_temp.id('hike')),
  'tour_one_category', '3) two kinds: the admin cannot publish it');
select pg_temp.act_as_system();
delete from public.tour_categories where tour_id = pg_temp.id('hike') and category_id = pg_temp.cat('lakes');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_publish_tour(pg_temp.id('hike'));
select pg_temp.act_as_system();
select pg_temp.check(
  (select status from public.tours where id = pg_temp.id('hike')) = 'published',
  '3) one kind: published');

-- ---------- 4) the data step ----------
-- Demo tours: one in the plan (sary-chelek-lakes keeps hiking), one not (keeps the first
-- by the kinds' order). An organizer's own tour keeps its kinds. A «Вокруг света» tour
-- loses its places in Kyrgyzstan.
insert into public.tours (id, organizer_id, slug, title, price_kgs, status, is_demo) values
  ('ab600000-0000-0000-0000-000000000001', 'ab300000-0000-0000-0000-000000000004', 'sary-chelek-lakes', 'Демо в плане', 1, 'published', true),
  ('ab600000-0000-0000-0000-000000000002', 'ab300000-0000-0000-0000-000000000004', 'cc-one-demo', 'Демо вне плана', 1, 'published', true),
  ('ab600000-0000-0000-0000-000000000003', 'ab300000-0000-0000-0000-000000000004', 'cc-one-own', 'Свой', 1, 'published', false),
  ('ab600000-0000-0000-0000-000000000004', 'ab300000-0000-0000-0000-000000000004', 'cc-one-world', 'Мир', 1, 'published', false)
on conflict (slug) do nothing;
insert into public.tour_categories (tour_id, category_id) values
  ('ab600000-0000-0000-0000-000000000001', pg_temp.cat('lakes')),
  ('ab600000-0000-0000-0000-000000000001', pg_temp.cat('hiking')),
  ('ab600000-0000-0000-0000-000000000002', pg_temp.cat('lakes')),
  ('ab600000-0000-0000-0000-000000000002', pg_temp.cat('mountain-tours')),
  ('ab600000-0000-0000-0000-000000000003', pg_temp.cat('lakes')),
  ('ab600000-0000-0000-0000-000000000003', pg_temp.cat('hiking')),
  ('ab600000-0000-0000-0000-000000000004', pg_temp.cat('type-agencies'));
insert into public.tour_locations (tour_id, location_id) values
  ('ab600000-0000-0000-0000-000000000003', 'ab500000-0000-0000-0000-000000000001'),
  ('ab600000-0000-0000-0000-000000000004', 'ab500000-0000-0000-0000-000000000001'),
  ('ab600000-0000-0000-0000-000000000004', 'ab500000-0000-0000-0000-000000000002');

\ir ../migrations/20261105150000_cc_one_category.sql

select pg_temp.check(
  (select string_agg(pg_temp.kinds(id), ' ' order by slug) from public.tours
    where id = 'ab600000-0000-0000-0000-000000000001') = 'hiking',
  '4) a demo tour in the plan keeps the kind chosen for it');
select pg_temp.check(
  pg_temp.kinds('ab600000-0000-0000-0000-000000000002') = 'mountain-tours',
  '4) another demo tour keeps the first by the kinds'' order');
select pg_temp.check(
  pg_temp.kinds('ab600000-0000-0000-0000-000000000003') = 'hiking,lakes'
    and pg_temp.places('ab600000-0000-0000-0000-000000000003') = 1,
  '4) an organizer''s own tour keeps its kinds and places (they choose at the next edit)');
select pg_temp.check(
  pg_temp.places('ab600000-0000-0000-0000-000000000004') = 0,
  '4) a «Вокруг света» tour loses its places in Kyrgyzstan');

rollback;
