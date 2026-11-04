-- Tests for the home page's destinations without repeated photos and the
-- tour page's reviews by slug — supabase/migrations/20261105090000_cc_home_speed.sql
-- (docs/carousels.md, «Направления»; docs/seo.md, «Ответ сервера»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_home_speed_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …». The
-- migration runs here (twice), so the database may have it or not. The
-- destinations checks expect no other public tours (a clean database).

begin;

\ir ../migrations/20261105090000_cc_home_speed.sql
\ir ../migrations/20261105090000_cc_home_speed.sql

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

-- The cover the home feed shows for a fixture location.
create function pg_temp.cover(_feed jsonb, _loc text) returns text language sql as $$
  select d ->> 'cover_url' from jsonb_array_elements(_feed -> 'destinations') d
  where d ->> 'location_slug' = _loc
$$;

-- ---------- fixtures ----------
-- One active organizer, two travellers.
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('da000000-0000-0000-0000-000000000001', 'org@cc-hs.kg', '{"name": "Орг"}', now()),
  ('da000000-0000-0000-0000-000000000011', 'aigul@cc-hs.kg', '{"name": "Айгуль Сатыбалдиева"}', now()),
  ('da000000-0000-0000-0000-000000000012', 'bakyt@cc-hs.kg', '{"name": "Бакыт"}', now());
insert into public.organizer_profiles (id, user_id, display_name) values
  ('db000000-0000-0000-0000-000000000001', 'da000000-0000-0000-0000-000000000001', 'Орг');

insert into public.regions (id, name_ru, name_en, slug) values
  ('dc000000-0000-0000-0000-000000000001', 'Регион cc-hs', 'Region cc-hs', 'cc-hs-region');
-- loc-1 and loc-2 have two tours each, loc-3 and loc-4 one: the tiles go 1, 2, 3, 4.
insert into public.locations (id, region_id, name_ru, name_en, slug)
select ('dd000000-0000-0000-0000-00000000000' || i)::uuid, 'dc000000-0000-0000-0000-000000000001',
       'cc-hs Локация ' || i, 'cc-hs Location ' || i, 'cc-hs-loc-' || i
from generate_series(1, 4) i;

-- a (best rated): loc-1, loc-2, loc-4; photos a1 (cover), a2.
-- b: loc-1; photo b1. c: loc-2; photo c1. d: loc-3; its only photo is a1's address.
insert into public.tours (id, organizer_id, slug, title, price_kgs, status, published_at, duration_hours, max_participants)
values
  ('de000000-0000-0000-0000-00000000000a', 'db000000-0000-0000-0000-000000000001', 'cc-hs-a', 'Тур A', 1000, 'published', now() - interval '1 day', 8, 10),
  ('de000000-0000-0000-0000-00000000000b', 'db000000-0000-0000-0000-000000000001', 'cc-hs-b', 'Тур B', 1000, 'published', now() - interval '2 days', 8, 10),
  ('de000000-0000-0000-0000-00000000000c', 'db000000-0000-0000-0000-000000000001', 'cc-hs-c', 'Тур C', 1000, 'published', now() - interval '3 days', 8, 10),
  ('de000000-0000-0000-0000-00000000000d', 'db000000-0000-0000-0000-000000000001', 'cc-hs-d', 'Тур D', 1000, 'published', now() - interval '4 days', 8, 10),
  ('de000000-0000-0000-0000-0000000000ee', 'db000000-0000-0000-0000-000000000001', 'cc-hs-draft', 'Черновик', 1000, 'draft', null, 8, 10);
insert into public.tour_locations (tour_id, location_id) values
  ('de000000-0000-0000-0000-00000000000a', 'dd000000-0000-0000-0000-000000000001'),
  ('de000000-0000-0000-0000-00000000000a', 'dd000000-0000-0000-0000-000000000002'),
  ('de000000-0000-0000-0000-00000000000a', 'dd000000-0000-0000-0000-000000000004'),
  ('de000000-0000-0000-0000-00000000000b', 'dd000000-0000-0000-0000-000000000001'),
  ('de000000-0000-0000-0000-00000000000c', 'dd000000-0000-0000-0000-000000000002'),
  ('de000000-0000-0000-0000-00000000000d', 'dd000000-0000-0000-0000-000000000003'),
  ('de000000-0000-0000-0000-0000000000ee', 'dd000000-0000-0000-0000-000000000004');
insert into public.tour_media (tour_id, url, is_cover, sort_order) values
  ('de000000-0000-0000-0000-00000000000a', 'https://cdn.example/cc-hs-a2.jpg', false, 1),
  ('de000000-0000-0000-0000-00000000000a', 'https://cdn.example/cc-hs-a1.jpg', true, 0),
  ('de000000-0000-0000-0000-00000000000b', 'https://cdn.example/cc-hs-b1.jpg', true, 0),
  ('de000000-0000-0000-0000-00000000000c', 'https://cdn.example/cc-hs-c1.jpg', true, 0),
  ('de000000-0000-0000-0000-00000000000d', 'https://cdn.example/cc-hs-a1.jpg', true, 0),
  ('de000000-0000-0000-0000-0000000000ee', 'https://cdn.example/cc-hs-draft.jpg', true, 0);

-- Reviews of a: two published (one by a traveller with a full name), one hidden.
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at)
values
  ('df000000-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-00000000000a', 'da000000-0000-0000-0000-000000000011', 'К', '+996555999888', current_date - 1, 'completed', now()),
  ('df000000-0000-0000-0000-000000000002', 'de000000-0000-0000-0000-00000000000a', 'da000000-0000-0000-0000-000000000012', 'К', '+996555999888', current_date - 1, 'completed', now()),
  ('df000000-0000-0000-0000-000000000003', 'de000000-0000-0000-0000-00000000000a', 'da000000-0000-0000-0000-000000000012', 'К', '+996555999888', current_date - 1, 'completed', now());
insert into public.reviews (booking_id, tour_id, organizer_id, tourist_id, rating, text, status, created_at) values
  ('df000000-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-00000000000a', 'db000000-0000-0000-0000-000000000001',
   'da000000-0000-0000-0000-000000000011', 5, 'Отлично', 'published', now() - interval '1 hour'),
  ('df000000-0000-0000-0000-000000000002', 'de000000-0000-0000-0000-00000000000a', 'db000000-0000-0000-0000-000000000001',
   'da000000-0000-0000-0000-000000000012', 4, 'Хорошо', 'published', now() - interval '2 hours'),
  ('df000000-0000-0000-0000-000000000003', 'de000000-0000-0000-0000-00000000000a', 'db000000-0000-0000-0000-000000000001',
   'da000000-0000-0000-0000-000000000012', 1, 'Скрыт', 'hidden', now() - interval '3 hours');

-- Ratings (set after the reviews, which recalculate them): a first, then b, c, d.
update public.tours set average_rating = 4.9, total_reviews = 10 where slug = 'cc-hs-a';
update public.tours set average_rating = 4.5, total_reviews = 5 where slug = 'cc-hs-b';
update public.tours set average_rating = 4.0, total_reviews = 3 where slug = 'cc-hs-c';
update public.tours set average_rating = 3.0, total_reviews = 1 where slug = 'cc-hs-d';

-- ---------- 1) destinations ----------
select pg_temp.act_as_anon();
create temp table cc_feed as select public.get_home_feed('ru') as f;

select pg_temp.check(
  (select array_agg(d ->> 'location_slug' order by n) from cc_feed,
     jsonb_array_elements(f -> 'destinations') with ordinality x(d, n)
   where d ->> 'location_slug' like 'cc-hs-%')
    = array['cc-hs-loc-1', 'cc-hs-loc-2', 'cc-hs-loc-3', 'cc-hs-loc-4'],
  '1) the tiles: most tours first, then by name');
select pg_temp.check(
  (select pg_temp.cover(f, 'cc-hs-loc-1') from cc_feed) = 'https://cdn.example/cc-hs-a1.jpg',
  '1) the first tile: the cover of the best-rated tour there');
select pg_temp.check(
  (select pg_temp.cover(f, 'cc-hs-loc-2') from cc_feed) = 'https://cdn.example/cc-hs-c1.jpg',
  '1) the next tile does not repeat it: the next tour''s cover');
select pg_temp.check(
  (select pg_temp.cover(f, 'cc-hs-loc-3') from cc_feed) = 'https://cdn.example/cc-hs-a1.jpg',
  '1) every photo there taken already: the preferred one anyway');
select pg_temp.check(
  (select pg_temp.cover(f, 'cc-hs-loc-4') from cc_feed) = 'https://cdn.example/cc-hs-a2.jpg',
  '1) its tour''s cover taken: that tour''s next photo (the draft''s photo never)');
select pg_temp.check(
  (select (d ->> 'tours_count')::int from cc_feed, jsonb_array_elements(f -> 'destinations') d
    where d ->> 'location_slug' = 'cc-hs-loc-4') = 1,
  '1) the counts are as before (the draft is not counted)');
select pg_temp.check(
  (select jsonb_typeof(f -> 'sections') = 'array' and jsonb_typeof(f -> 'reviews') = 'array' from cc_feed),
  '1) the rest of the feed is there');

-- A tile with no photo at all stays without a cover.
select pg_temp.act_as_system();
delete from public.tour_media where tour_id = 'de000000-0000-0000-0000-00000000000d';
select pg_temp.act_as_anon();
select pg_temp.check(
  (select pg_temp.cover(public.get_home_feed('en'), 'cc-hs-loc-3')) is null
    and (select pg_temp.cover(public.get_home_feed('en'), 'cc-hs-loc-4')) = 'https://cdn.example/cc-hs-a2.jpg',
  '1) no photo there: no cover (in English too)');

-- ---------- 2) tour_reviews_by_slug ----------
select pg_temp.check(
  (select array_agg(r.id order by r.created_at desc) from public.tour_reviews_by_slug('cc-hs-a') r)
    = (select array_agg(r.id order by r.created_at desc)
         from public.tour_reviews('de000000-0000-0000-0000-00000000000a', 100) r),
  '2) the same reviews as tour_reviews(id)');
select pg_temp.check(
  (select count(*) from public.tour_reviews_by_slug('cc-hs-a')) = 2
    and (select string_agg(author_name, ',' order by created_at desc) from public.tour_reviews_by_slug('cc-hs-a')) = 'Айгуль,Бакыт',
  '2) published only, newest first, first names');
select pg_temp.check(
  (select count(*) from public.tour_reviews_by_slug('cc-hs-a', 1)) = 1,
  '2) the limit');
select pg_temp.check(
  (select count(*) from public.tour_reviews_by_slug('cc-hs-draft')) = 0
    and (select count(*) from public.tour_reviews_by_slug('no-such-tour')) = 0,
  '2) a tour that is not public, or no such tour: nothing');

rollback;
