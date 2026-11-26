-- Tests for the carousels data layer (drizzle/migrations/0000_cc_carousels_data_layer.sql):
-- get_tour_cards(), get_home_feed(), get_similar_tours().
--
-- Plain SQL, no pgTAP: run with psql against a database where all migrations
-- are applied (local or a staging copy — not production):
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_carousels_test.sql
--
-- Everything runs in one transaction that is rolled back. Each check prints
-- «PASS …»; the first failing check aborts with an error. The fixtures are
-- the only tours the checks look at (their slugs start with «cc-car-»), so
-- the file also works on a database that already has tours.

begin;

-- ---------- helpers ----------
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

-- The fixture tours in a section of the feed, in order (slugs).
create function pg_temp.section_slugs(_feed jsonb, _key text) returns text[] language sql as $$
  select coalesce(array_agg(i ->> 'slug' order by n), '{}')
  from jsonb_array_elements(_feed -> 'sections') s,
       jsonb_array_elements(s -> 'items') with ordinality as x(i, n)
  where s ->> 'key' = _key and i ->> 'slug' like 'cc-car-%'
$$;

create function pg_temp.has_section(_feed jsonb, _key text) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(_feed -> 'sections') s where s ->> 'key' = _key)
$$;

create function pg_temp.all_feed_slugs(_feed jsonb) returns text[] language sql as $$
  select coalesce(array_agg(distinct i ->> 'slug'), '{}')
  from jsonb_array_elements(_feed -> 'sections') s, jsonb_array_elements(s -> 'items') i
$$;

-- ---------- fixtures ----------
-- Organizers: A and B active, C blocked. Travellers: two active, one blocked.
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('ca000000-0000-0000-0000-000000000001', 'org-a@cc-car.kg', '{"name": "Орг А"}', now()),
  ('ca000000-0000-0000-0000-000000000002', 'org-b@cc-car.kg', '{"name": "Орг Б"}', now()),
  ('ca000000-0000-0000-0000-000000000003', 'org-c@cc-car.kg', '{"name": "Орг Заблокирован"}', now()),
  ('ca000000-0000-0000-0000-000000000011', 'aigul@cc-car.kg', '{"name": "Айгуль Сатыбалдиева"}', now()),
  ('ca000000-0000-0000-0000-000000000012', 'bakyt@cc-car.kg', '{"name": "Бакыт"}', now()),
  ('ca000000-0000-0000-0000-000000000013', 'blocked@cc-car.kg', '{"name": "Заблокированный Автор"}', now());
update public.profiles set phone = '+996555123456', avatar_url = 'https://cdn.example/avatars/aigul.jpg'
  where id = 'ca000000-0000-0000-0000-000000000011';
update public.profiles set status = 'blocked' where id in
  ('ca000000-0000-0000-0000-000000000003', 'ca000000-0000-0000-0000-000000000013');

insert into public.organizer_profiles (id, user_id, display_name, logo_url, phone, whatsapp, telegram) values
  ('cb000000-0000-0000-0000-000000000001', 'ca000000-0000-0000-0000-000000000001', 'Орг А', 'https://cdn.example/a.png',
   '+996700111222', '+996700111222', '@orga_contact'),
  ('cb000000-0000-0000-0000-000000000002', 'ca000000-0000-0000-0000-000000000002', 'Орг Б', null, '+996700333444', null, null),
  ('cb000000-0000-0000-0000-000000000003', 'ca000000-0000-0000-0000-000000000003', 'Орг Заблокирован', null, null, null, null);

-- Regions and locations: Bishkek and Chuy count as «near Bishkek».
insert into public.regions (id, name_ru, name_en, slug) values
  ('cc000000-0000-0000-0000-000000000001', 'Бишкек', 'Bishkek', 'cc-car-bishkek'),
  ('cc000000-0000-0000-0000-000000000002', 'Чуйская область', 'Chuy', 'cc-car-chuy'),
  ('cc000000-0000-0000-0000-000000000003', 'Иссык-Кульская область', 'Issyk-Kul', 'cc-car-issyk-kul'),
  ('cc000000-0000-0000-0000-000000000004', 'Нарынская область', 'Naryn', 'cc-car-naryn');
insert into public.locations (id, region_id, name_ru, name_en, slug)
select ('cd000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid,
       case when i = 1 then 'cc000000-0000-0000-0000-000000000001'::uuid
            when i = 2 then 'cc000000-0000-0000-0000-000000000002'::uuid
            when i in (3, 4, 5, 6) then 'cc000000-0000-0000-0000-000000000003'::uuid
            else 'cc000000-0000-0000-0000-000000000004'::uuid end,
       'Локация ' || i, 'Location ' || i, 'cc-car-loc-' || i
from generate_series(1, 10) i;

insert into public.categories (id, name_ru, name_en, slug, sort_order) values
  ('ce000000-0000-0000-0000-000000000001', 'Конные туры', 'Horse tours', 'cc-car-horse', 0),
  ('ce000000-0000-0000-0000-000000000002', 'Походы', 'Hiking', 'cc-car-hiking', 1);

-- 14 public tours p01..p14 (A odd, B even). p01–p06 last 8 hours, the rest 2 days.
-- Locations: p01, p02 near Bishkek; tours spread over 10 locations.
insert into public.tours (id, organizer_id, slug, title, price_kgs, status, published_at, duration_hours, max_participants)
select ('cf000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid,
       case when i % 2 = 1 then 'cb000000-0000-0000-0000-000000000001'::uuid
            else 'cb000000-0000-0000-0000-000000000002'::uuid end,
       'cc-car-p' || lpad(i::text, 2, '0'), 'Тур ' || i, 1000 * i, 'published',
       now() - make_interval(days => i), case when i <= 6 then 8 else 48 end, 10
from generate_series(1, 14) i;

-- Special tours: a draft, a deleted, a hidden one, one of the blocked organizer,
-- and promotions (active, expired, promoted_until without the flag).
insert into public.tours (id, organizer_id, slug, title, price_kgs, status, published_at, deleted_at,
  duration_hours, max_participants, is_promoted, promoted_until) values
  ('cf000000-0000-0000-0000-000000000101', 'cb000000-0000-0000-0000-000000000001', 'cc-car-draft', 'Черновик', 100,
   'draft', null, null, 8, 10, true, now() + interval '7 days'),
  ('cf000000-0000-0000-0000-000000000102', 'cb000000-0000-0000-0000-000000000001', 'cc-car-deleted', 'Удалённый', 100,
   'published', now(), now(), 8, 10, true, now() + interval '7 days'),
  ('cf000000-0000-0000-0000-000000000103', 'cb000000-0000-0000-0000-000000000002', 'cc-car-hidden', 'Скрытый', 100,
   'hidden', now() - interval '1 day', null, 8, 10, true, now() + interval '7 days'),
  ('cf000000-0000-0000-0000-000000000104', 'cb000000-0000-0000-0000-000000000003', 'cc-car-blocked', 'Тур заблокированного', 100,
   'published', now(), null, 8, 10, true, now() + interval '7 days'),
  ('cf000000-0000-0000-0000-000000000201', 'cb000000-0000-0000-0000-000000000002', 'cc-car-promo-active', 'Продвигается', 5000,
   'published', now() - interval '30 days', null, 48, 10, true, now() + interval '7 days'),
  ('cf000000-0000-0000-0000-000000000202', 'cb000000-0000-0000-0000-000000000002', 'cc-car-promo-expired', 'Продвижение истекло', 5000,
   'published', now() - interval '31 days', null, 48, 10, true, now() - interval '1 day'),
  ('cf000000-0000-0000-0000-000000000203', 'cb000000-0000-0000-0000-000000000002', 'cc-car-promo-noflag', 'Без флага', 5000,
   'published', now() - interval '32 days', null, 48, 10, false, now() + interval '7 days');

-- Locations: each public tour in location ((i - 1) % 10) + 1; the hidden/draft/blocked ones in location 1 too.
insert into public.tour_locations (tour_id, location_id)
select t.id, ('cd000000-0000-0000-0000-0000000000' || lpad((((n - 1) % 10) + 1)::text, 2, '0'))::uuid
from (select id, row_number() over (order by slug) as n from public.tours where slug ~ '^cc-car-p[0-9]') t;
insert into public.tour_locations (tour_id, location_id)
select id, 'cd000000-0000-0000-0000-000000000001' from public.tours
where slug in ('cc-car-draft', 'cc-car-deleted', 'cc-car-hidden', 'cc-car-blocked');
-- p01 is also in location 2 (Chuy) and 3 (Issyk-Kul): its region is the one most of its locations are in.
insert into public.tour_locations (tour_id, location_id) values
  ('cf000000-0000-0000-0000-000000000001', 'cd000000-0000-0000-0000-000000000003'),
  ('cf000000-0000-0000-0000-000000000001', 'cd000000-0000-0000-0000-000000000004');

-- Categories: p01, p02 and the four invisible tours are horse tours; p03 hiking.
insert into public.tour_categories (tour_id, category_id)
select id, 'ce000000-0000-0000-0000-000000000001' from public.tours
where slug in ('cc-car-p01', 'cc-car-p02', 'cc-car-draft', 'cc-car-deleted', 'cc-car-hidden', 'cc-car-blocked');
insert into public.tour_categories (tour_id, category_id) values
  ('cf000000-0000-0000-0000-000000000001', 'ce000000-0000-0000-0000-000000000002'),
  ('cf000000-0000-0000-0000-000000000003', 'ce000000-0000-0000-0000-000000000002');

-- Photos: p01 has 7, the cover is the 4th by sort_order; every other tour one cover.
insert into public.tour_media (tour_id, url, is_cover, sort_order)
select 'cf000000-0000-0000-0000-000000000001', 'https://cdn.example/p01-' || i || '.jpg', i = 4, i
from generate_series(1, 7) i;
insert into public.tour_media (tour_id, url, is_cover, sort_order)
select id, 'https://cdn.example/' || slug || '.jpg', true, 0 from public.tours
where slug like 'cc-car-%' and slug <> 'cc-car-p01';

-- Reviews (each needs a booking). Long = at least 80 characters.
create temp table cc_review_plan (tour_slug text, tourist uuid, rating int, txt text, status text, age interval);
insert into cc_review_plan values
  -- p01: three long 5s — only the two newest make it (max 2 per tour).
  ('cc-car-p01', 'ca000000-0000-0000-0000-000000000011', 5, repeat('Прекрасный конный тур, очень понравилось. ', 3), 'published', '1 hour'),
  ('cc-car-p01', 'ca000000-0000-0000-0000-000000000012', 5, repeat('Лучшие горы и отличный гид, рекомендую. ', 3), 'published', '2 hours'),
  ('cc-car-p01', 'ca000000-0000-0000-0000-000000000011', 5, repeat('Третий отзыв на этот же тур, тоже хороший. ', 3), 'published', '3 hours'),
  ('cc-car-p02', 'ca000000-0000-0000-0000-000000000012', 4, repeat('Хороший тур, немного устали в дороге. ', 3), 'published', '4 hours'),
  ('cc-car-p03', 'ca000000-0000-0000-0000-000000000011', 3, repeat('Средне: тройка не попадает в подборку. ', 3), 'published', '5 hours'),
  ('cc-car-p04', 'ca000000-0000-0000-0000-000000000011', 5, 'Коротко, но пятёрка.', 'published', '6 hours'),
  ('cc-car-p05', 'ca000000-0000-0000-0000-000000000011', 5, repeat('Этот отзыв скрыт администратором и не виден. ', 3), 'hidden', '7 hours'),
  ('cc-car-p06', 'ca000000-0000-0000-0000-000000000013', 5, repeat('Автор заблокирован, отзыв не показываем. ', 3), 'published', '8 hours'),
  ('cc-car-draft', 'ca000000-0000-0000-0000-000000000011', 5, repeat('Отзыв на черновик не должен попасть на главную. ', 3), 'published', '9 hours'),
  ('cc-car-blocked', 'ca000000-0000-0000-0000-000000000011', 5, repeat('Тур заблокированного организатора не показываем. ', 3), 'published', '10 hours');
-- p07..p14: two long 5s each (16 more) — the feed keeps 10.
insert into cc_review_plan
select 'cc-car-p' || lpad(i::text, 2, '0'), 'ca000000-0000-0000-0000-000000000012', 5,
       repeat('Отличная поездка номер ' || i || ', всё было организовано. ', 3), 'published',
       make_interval(hours => 10 + i * 2 + k)
from generate_series(7, 14) i, generate_series(0, 1) k;

insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at)
select gen_random_uuid(), t.id, p.tourist, 'Контакт', '+996555999888', current_date - 1, 'completed', now()
from cc_review_plan p join public.tours t on t.slug = p.tour_slug;
insert into public.reviews (booking_id, tour_id, organizer_id, tourist_id, rating, text, status, created_at)
select b.id, b.tour_id, t.organizer_id, b.tourist_id, p.rating, p.txt, p.status, now() - p.age
from (select b.*, row_number() over (partition by b.tour_id, b.tourist_id order by b.id) as n
      from public.bookings b join public.tours t on t.id = b.tour_id where t.slug like 'cc-car-%') b
join public.tours t on t.id = b.tour_id
join (select p.*, row_number() over (partition by p.tour_slug, p.tourist order by p.age) as n from cc_review_plan p) p
  on p.tour_slug = t.slug and p.tourist = b.tourist_id and p.n = b.n;

-- Ratings for the sections (set after the reviews, which recalculate them).
-- From the reviews: p07–p14 have 5.0 from 2 reviews, p06 5.0 from 1, p05 none.
update public.tours set average_rating = 4.9, total_reviews = 12 where slug = 'cc-car-p01';
update public.tours set average_rating = 4.8, total_reviews = 5 where slug = 'cc-car-p02';
update public.tours set average_rating = 4.5, total_reviews = 3 where slug = 'cc-car-p03';
update public.tours set average_rating = 5.0, total_reviews = 2 where slug = 'cc-car-p04';
update public.tours set average_rating = 5.0, total_reviews = 50
  where slug in ('cc-car-draft', 'cc-car-deleted', 'cc-car-hidden', 'cc-car-blocked');
update public.organizer_profiles set average_rating = 4.7 where id = 'cb000000-0000-0000-0000-000000000001';

-- ---------- get_tour_cards ----------
select pg_temp.act_as_anon();
create temp table cc_cards as select * from public.get_tour_cards();
grant select on cc_cards to anon, authenticated;
select pg_temp.check(
  (select count(*) = 17 from cc_cards where slug like 'cc-car-%'),
  'tour cards: 14 public tours + 3 promotion tours, as a guest');
select pg_temp.check(
  not exists (select 1 from cc_cards
    where slug in ('cc-car-draft', 'cc-car-deleted', 'cc-car-hidden', 'cc-car-blocked')),
  'tour cards: no draft, deleted, hidden or blocked-organizer tour');
select pg_temp.check(
  (select cardinality(photos) = 5 and photos[1] = 'https://cdn.example/p01-4.jpg'
     and photos[2:5] = array['https://cdn.example/p01-1.jpg', 'https://cdn.example/p01-2.jpg',
                             'https://cdn.example/p01-3.jpg', 'https://cdn.example/p01-5.jpg']
   from cc_cards where slug = 'cc-car-p01'),
  'tour cards: photos — cover first, then by sort_order, at most 5');
select pg_temp.check(
  (select array_agg(slug order by slug) from cc_cards where is_promoted and slug like 'cc-car-%')
    = array['cc-car-promo-active'],
  'tour cards: is_promoted only while promoted_until is ahead and the flag is set');
select pg_temp.check(
  (select region_name = 'Иссык-Кульская область' and organizer_display_name = 'Орг А'
     and organizer_slug is not null and organizer_logo_url = 'https://cdn.example/a.png'
     and organizer_average_rating = 4.7
   from cc_cards where slug = 'cc-car-p01'),
  'tour cards: region with most of the tour''s locations; organizer fields');
select pg_temp.check(
  (select location_names = array['Локация 1', 'Локация 3', 'Локация 4'] from cc_cards where slug = 'cc-car-p01')
  and (select cardinality(region_ids) = 2 and category_ids @> array['ce000000-0000-0000-0000-000000000001'::uuid]
       from cc_cards where slug = 'cc-car-p01')
  and (select region_name is null and region_ids = '{}' and location_names = '{}' and category_ids = '{}'
            and photos = array['https://cdn.example/cc-car-promo-noflag.jpg']
       from cc_cards where slug = 'cc-car-promo-noflag'),
  'tour cards: location names, region and category ids; empty arrays when there are none');
select pg_temp.check(
  not exists (
    select 1 from pg_attribute
    where attrelid = (select typrelid from pg_type where oid = 'public.tour_card'::regtype)
      and attname ~ '(phone|whatsapp|telegram|email|contact)'),
  'tour cards: no contact fields');
select pg_temp.check(
  (select array_agg(slug order by slug) from public.get_tour_cards(array[
     'cf000000-0000-0000-0000-000000000001', 'cf000000-0000-0000-0000-000000000101',
     'cf000000-0000-0000-0000-000000000104']::uuid[]))
  = array['cc-car-p01'],
  'tour cards: p_ids picks tours, still only public ones');

-- The same for the service role (no RLS) and a signed-in user.
select pg_temp.act_as_system();
select pg_temp.check(
  (select array_agg(id order by id) from public.get_tour_cards()) = (select array_agg(id order by id) from cc_cards),
  'tour cards: the same set without RLS (its own filters)');

-- An organizer sees their own draft in tours (RLS), never in the cards.
select pg_temp.act_as('ca000000-0000-0000-0000-000000000001');
select pg_temp.check(
  exists (select 1 from public.tours where slug = 'cc-car-draft')
    and not exists (select 1 from public.get_tour_cards() where slug = 'cc-car-draft'),
  'tour cards: an organizer''s own draft is not a card');

-- ---------- get_home_feed: as a guest ----------
select pg_temp.act_as_anon();
create temp table cc_feed as select public.get_home_feed() as f;
grant select on cc_feed to anon, authenticated;

select pg_temp.check(
  (select jsonb_typeof(f -> 'sections') = 'array' and jsonb_typeof(f -> 'destinations') = 'array'
     and jsonb_typeof(f -> 'reviews') = 'array' from cc_feed),
  'home feed: a guest can call get_home_feed (sections, destinations, reviews)');

select pg_temp.check(
  (select not (pg_temp.all_feed_slugs(f) && array['cc-car-draft', 'cc-car-deleted', 'cc-car-hidden', 'cc-car-blocked'])
   from cc_feed),
  'home feed: no unpublished, deleted, hidden or blocked-organizer tour in any section');

select pg_temp.check(
  (select array(select s ->> 'key' from jsonb_array_elements(f -> 'sections') s)
     = array['recommended', 'top_rated', 'one_day', 'near_bishkek', 'new'] from cc_feed),
  'home feed: sections in order; «horse» (2 tours) is omitted');

select pg_temp.check(
  (select pg_temp.section_slugs(f, 'recommended') = array['cc-car-promo-active']
     and (select bool_and((i ->> 'is_promoted')::boolean)
          from jsonb_array_elements(f -> 'sections') s, jsonb_array_elements(s -> 'items') i
          where s ->> 'key' = 'recommended')
   from cc_feed),
  'home feed: «recommended» has active promotions only');

select pg_temp.check(
  (select pg_temp.section_slugs(f, 'top_rated') = array['cc-car-p01', 'cc-car-p02', 'cc-car-p03'] from cc_feed),
  'home feed: «top_rated» — total_reviews >= 3, by rating');

select pg_temp.check(
  (select pg_temp.section_slugs(f, 'one_day')
     = array['cc-car-p04', 'cc-car-p06', 'cc-car-p01', 'cc-car-p02', 'cc-car-p03', 'cc-car-p05'] from cc_feed),
  'home feed: «one_day» — up to 24 hours, by rating, then number of reviews');

select pg_temp.check(
  (select pg_temp.section_slugs(f, 'near_bishkek') = array['cc-car-p11', 'cc-car-p12', 'cc-car-p01', 'cc-car-p02']
   from cc_feed),
  'home feed: «near_bishkek» — tours in the Bishkek and Chuy regions');

select pg_temp.check(
  (select jsonb_array_length(s -> 'items') <= 12
     and (select array_agg(i ->> 'slug' order by n) from jsonb_array_elements(s -> 'items') with ordinality x(i, n)
          where i ->> 'slug' like 'cc-car-p%')
         = (select array_agg(slug order by published_at desc) from (
              select slug, published_at from cc_cards where slug like 'cc-car-p%'
              order by published_at desc limit 12) newest)
   from cc_feed, jsonb_array_elements(f -> 'sections') s where s ->> 'key' = 'new'),
  'home feed: «new» — newest first, at most 12');

select pg_temp.check(
  (select bool_and(jsonb_array_length(s -> 'items') <= 12) from cc_feed, jsonb_array_elements(f -> 'sections') s),
  'home feed: every section has at most 12 items');

select pg_temp.check(
  (select (s ->> 'see_all_query') = 'region=cc000000-0000-0000-0000-000000000001,cc000000-0000-0000-0000-000000000002&sort=rating'
   from cc_feed, jsonb_array_elements(f -> 'sections') s where s ->> 'key' = 'near_bishkek')
  and (select (s ->> 'see_all_query') = 'min_reviews=3&sort=rating'
   from cc_feed, jsonb_array_elements(f -> 'sections') s where s ->> 'key' = 'top_rated')
  and (select (s ->> 'see_all_query') = 'sort=new'
   from cc_feed, jsonb_array_elements(f -> 'sections') s where s ->> 'key' = 'new'),
  'home feed: see_all_query uses the catalog parameters');

select pg_temp.check(
  (select (select array_agg(k order by k) from jsonb_object_keys(i) k) = array[
      'average_rating', 'duration_hours', 'format', 'id', 'is_promoted', 'is_translated',
      'max_participants', 'organizer_average_rating', 'organizer_display_name', 'organizer_logo_url',
      'organizer_slug', 'original_language', 'photos', 'price_kgs', 'region_name', 'slug', 'title',
      'total_reviews']
   from cc_feed, jsonb_array_elements(f -> 'sections') s, jsonb_array_elements(s -> 'items') i
   where i ->> 'slug' = 'cc-car-p01' limit 1),
  'home feed: items have exactly the tour card fields');

-- Destinations: top 8 locations by public tours; the cover of the best-rated tour there.
select pg_temp.check(
  (select jsonb_array_length(f -> 'destinations') <= 8 from cc_feed),
  'home feed: at most 8 destinations');
select pg_temp.check(
  (select d ->> 'cover_url' = 'https://cdn.example/cc-car-p11.jpg' and (d ->> 'tours_count')::int = 2
     and d ->> 'region_name' = 'Бишкек'
   from cc_feed, jsonb_array_elements(f -> 'destinations') d where d ->> 'location_slug' = 'cc-car-loc-1'),
  'home feed: destination cover is the best-rated tour''s cover; hidden tours are not counted');

-- Reviews.
select pg_temp.check(
  (select jsonb_array_length(f -> 'reviews') = 10 from cc_feed),
  'home feed: 10 reviews');
select pg_temp.check(
  (select bool_and(
      (r ->> 'rating')::int >= 4 and char_length(r ->> 'text') >= 80
      -- By bytes: a linguistic collation (en_US) puts «tourist_…» before «tour_…».
      and (select array_agg(k order by k collate "C") from jsonb_object_keys(r) k) = array[
        'created_at', 'id', 'language', 'rating', 'text', 'tour_slug', 'tour_title', 'tourist_avatar_url',
        'tourist_name'])
   from cc_feed, jsonb_array_elements(f -> 'reviews') r),
  'home feed: reviews — rating >= 4, at least 80 characters, public fields only');
select pg_temp.check(
  (select max(c) <= 2 from (
     select count(*) as c from cc_feed, jsonb_array_elements(f -> 'reviews') r group by r ->> 'tour_slug') x),
  'home feed: at most 2 reviews per tour');
select pg_temp.check(
  (select array_agg(r ->> 'created_at' order by n) = array_agg(r ->> 'created_at' order by (r ->> 'created_at')::timestamptz desc)
   from cc_feed, jsonb_array_elements(f -> 'reviews') with ordinality x(r, n)),
  'home feed: reviews newest first');
select pg_temp.check(
  (select not exists (
     select 1 from jsonb_array_elements(f -> 'reviews') r
     where r ->> 'tour_slug' in ('cc-car-p03', 'cc-car-p04', 'cc-car-p05', 'cc-car-p06', 'cc-car-draft', 'cc-car-blocked'))
   from cc_feed),
  'home feed: no low-rated, short, hidden, blocked-author or invisible-tour reviews');
select pg_temp.check(
  (select (select r ->> 'tourist_name' from jsonb_array_elements(f -> 'reviews') r where r ->> 'tour_slug' = 'cc-car-p01'
             and r ->> 'tourist_avatar_url' is not null limit 1) = 'Айгуль' from cc_feed),
  'home feed: the author''s first name only');
select pg_temp.check(
  (select f::text !~ '(\+996|@|cc-car\.kg|orga_contact)' from cc_feed),
  'home feed: no phones, emails or messenger contacts anywhere in the feed');

-- The same feed for a signed-in user.
select pg_temp.act_as('ca000000-0000-0000-0000-000000000011');
select pg_temp.check(
  (select public.get_home_feed() = f from cc_feed),
  'home feed: the same for a signed-in user');

-- ---------- sections with fewer than 3 items ----------
select pg_temp.act_as_system();
-- A third public horse tour brings «horse» back.
insert into public.tour_categories (tour_id, category_id)
values ('cf000000-0000-0000-0000-000000000005', 'ce000000-0000-0000-0000-000000000001');
-- No active promotion: «recommended» disappears.
update public.tours set promoted_until = now() - interval '1 minute' where slug = 'cc-car-promo-active';
select pg_temp.act_as_anon();
select pg_temp.check(
  (select pg_temp.has_section(f, 'horse') and not pg_temp.has_section(f, 'recommended')
     and pg_temp.section_slugs(f, 'horse') = array['cc-car-p01', 'cc-car-p02', 'cc-car-p05']
   from (select public.get_home_feed() as f) x),
  'home feed: «horse» appears with 3 tours; «recommended» is omitted without active promotions');
select pg_temp.check(
  (select s ->> 'see_all_query' = 'category=ce000000-0000-0000-0000-000000000001&sort=rating'
   from (select public.get_home_feed() as f) x, jsonb_array_elements(f -> 'sections') s where s ->> 'key' = 'horse'),
  'home feed: «horse» see_all_query uses the category id');

-- ---------- get_similar_tours ----------
-- p01: regions Bishkek (loc 1), Issyk-Kul (locs 3, 4); categories horse, hiking.
-- p03 (Issyk-Kul + hiking) and p05 (Issyk-Kul + horse) share two, p04 one (5.0, newest of the ties).
select pg_temp.check(
  (select count(*) > 0 from public.get_similar_tours('cf000000-0000-0000-0000-000000000001')),
  'similar tours: a guest can call get_similar_tours');
select pg_temp.check(
  not exists (select 1 from public.get_similar_tours('cf000000-0000-0000-0000-000000000001', 24)
              where id = 'cf000000-0000-0000-0000-000000000001'),
  'similar tours: never the tour itself');
select pg_temp.check(
  not exists (select 1 from public.get_similar_tours('cf000000-0000-0000-0000-000000000001', 24)
              where slug in ('cc-car-draft', 'cc-car-deleted', 'cc-car-hidden', 'cc-car-blocked')),
  'similar tours: only public tours');
select pg_temp.check(
  (select array_agg(x.slug order by x.ordinality)
   from public.get_similar_tours('cf000000-0000-0000-0000-000000000001', 3) with ordinality x)
   = array['cc-car-p03', 'cc-car-p05', 'cc-car-p04'],
  'similar tours: most shared regions/categories first, then rating');
select pg_temp.check(
  (select count(*) = 2 from public.get_similar_tours('cf000000-0000-0000-0000-000000000001', 2)),
  'similar tours: p_limit is respected');
select pg_temp.check(
  not exists (select 1 from public.get_similar_tours('cf000000-0000-0000-0000-000000000101')),
  'similar tours: nothing for a tour that is not public');
-- Not even for the draft's owner, who can see the draft itself.
select pg_temp.act_as('ca000000-0000-0000-0000-000000000001');
select pg_temp.check(
  exists (select 1 from public.tours where id = 'cf000000-0000-0000-0000-000000000101')
    and not exists (select 1 from public.get_similar_tours('cf000000-0000-0000-0000-000000000101')),
  'similar tours: nothing for an own draft either');
select pg_temp.act_as_anon();
select pg_temp.check(
  (select bool_and(proretset and prorettype = 'public.tour_card'::regtype)
   from pg_proc where oid in ('public.get_similar_tours(uuid, integer, text)'::regprocedure,
                              'public.get_tour_cards(uuid[], text)'::regprocedure)),
  'similar tours and tour cards: rows of the same tour_card type');

-- ---------- grants ----------
select pg_temp.act_as_system();
select pg_temp.check(
  has_function_privilege('anon', 'public.get_home_feed(text)', 'execute')
  and has_function_privilege('authenticated', 'public.get_home_feed(text)', 'execute')
  and has_function_privilege('anon', 'public.get_similar_tours(uuid, integer, text)', 'execute')
  and has_function_privilege('authenticated', 'public.get_similar_tours(uuid, integer, text)', 'execute')
  and has_function_privilege('anon', 'public.get_tour_cards(uuid[], text)', 'execute')
  and has_function_privilege('authenticated', 'public.get_tour_cards(uuid[], text)', 'execute'),
  'grants: anon and authenticated can call all three functions');
select pg_temp.check(
  (select bool_and(prosecdef and provolatile = 's' and proconfig @> array['search_path=public'])
   from pg_proc where oid in ('public.get_home_feed(text)'::regprocedure, 'public.get_similar_tours(uuid, integer, text)'::regprocedure,
                              'public.get_tour_cards(uuid[], text)'::regprocedure)),
  'all three functions: security definer, stable, explicit search_path');

rollback;
