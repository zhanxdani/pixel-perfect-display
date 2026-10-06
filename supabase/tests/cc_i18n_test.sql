-- Tests for the i18n data layer: drizzle/migrations/0001_cc_i18n.sql,
-- 0002_cc_i18n_dictionaries.sql, 0003_cc_i18n_demo_content.sql and
-- 0004_cc_i18n_error_codes.sql (docs/i18n.md).
--
-- Plain SQL, no pgTAP needed: run it with psql against a database where all
-- migrations are applied (local or a staging copy — not production):
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_i18n_test.sql
--
-- Everything runs in one transaction that is rolled back at the end. Each
-- check prints «PASS …»; the first failing check aborts with an error.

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

-- Runs _sql and requires it to fail with a message starting with _code.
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

-- Slugs of search_tours(_q, _lang), best first; only this test's tours.
create function pg_temp.found(_q text, _lang text) returns text[] language sql as $$
  select coalesce(array_agg(s.slug order by s.n), '{}')
  from (
    select c.slug, row_number() over () as n
    from public.search_tours(_q, _lang, 200) c
  ) s
  where s.slug like 'i18n-%'
$$;

-- ---------- fixtures (as the migration owner) ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('f0000000-0000-0000-0000-000000000001', 'i18n-org-a@test.kg', '{"name": "Организатор А", "initial_mode": "organizer"}', now()),
  ('f0000000-0000-0000-0000-000000000002', 'i18n-org-b@test.kg', '{"name": "Организатор Б", "initial_mode": "organizer"}', now()),
  ('f0000000-0000-0000-0000-000000000003', 'i18n-tourist@test.kg', '{"name": "John Smith"}', now()),
  ('f0000000-0000-0000-0000-000000000004', 'i18n-admin@test.kg', '{"name": "Админ"}', now()),
  ('f0000000-0000-0000-0000-000000000005', 'i18n-ru-tourist@test.kg', '{"name": "Айгуль"}', now());
update public.profiles set is_admin = true where id = 'f0000000-0000-0000-0000-000000000004';
update public.profiles set preferred_language = 'en' where id = 'f0000000-0000-0000-0000-000000000003';

-- Reference rows with Russian names only (name_en a copy of name_ru, as an
-- admin might leave it); the dictionary fixes them below.
insert into public.regions (id, name_ru, name_en, slug) values
  ('f1000000-0000-0000-0000-000000000001', 'Нарынская область', 'Нарынская область', 'i18n-naryn'),
  ('f1000000-0000-0000-0000-000000000002', 'Иссык-Кульская область', 'Иссык-Кульская область', 'i18n-issyk-kul'),
  ('f1000000-0000-0000-0000-000000000003', 'Чуйская область', 'Чуйская область', 'i18n-chuy');
insert into public.locations (id, region_id, name_ru, name_en, slug) values
  ('f2000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'Сон-Куль', 'Сон-Куль', 'i18n-son-kul'),
  ('f2000000-0000-0000-0000-000000000002', 'f1000000-0000-0000-0000-000000000002', 'Каньон Сказка', 'Каньон Сказка', 'i18n-skazka'),
  ('f2000000-0000-0000-0000-000000000003', 'f1000000-0000-0000-0000-000000000003', 'Ала-Арча', 'Ала-Арча', 'i18n-ala-archa'),
  ('f2000000-0000-0000-0000-000000000004', 'f1000000-0000-0000-0000-000000000002', 'Каракол', 'Каракол', 'i18n-karakol');
insert into public.categories (id, name_ru, name_en, slug) values
  ('f3000000-0000-0000-0000-000000000001', 'Конные туры', 'Конные туры', 'i18n-horse'),
  ('f3000000-0000-0000-0000-000000000002', 'Походы', 'Походы', 'i18n-hiking'),
  ('f3000000-0000-0000-0000-000000000003', 'Озера', 'Озера', 'i18n-lakes');

select pg_temp.check(
  (public.i18n_apply_reference_dictionary() ->> 'locations')::int >= 4,
  'dictionary: applies to reference rows by their Russian name');
select pg_temp.check(
  (select array_agg(name_en order by slug) from public.regions where slug like 'i18n-%')
    = array['Chuy Region', 'Issyk-Kul Region', 'Naryn Region'],
  'dictionary: region names (Chuy Region, Issyk-Kul Region, Naryn Region)');
select pg_temp.check(
  (select array_agg(name_en order by slug) from public.locations where slug like 'i18n-%')
    = array['Ala-Archa', 'Karakol', 'Skazka Canyon', 'Son-Kul'],
  'dictionary: location names (Ala-Archa, Karakol, Skazka Canyon, Son-Kul)');
select pg_temp.check(
  (select array_agg(name_en order by slug) from public.categories where slug like 'i18n-%')
    = array['Hiking', 'Horse riding', 'Lakes'],
  'dictionary: category names («Озера» without ё too)');
select pg_temp.check(
  (select 'Song-Kol' = any (synonyms) from public.locations where slug = 'i18n-son-kul')
    and (select 'horseback' = any (synonyms) from public.categories where slug = 'i18n-horse'),
  'dictionary: synonyms added');

insert into public.organizer_profiles (id, user_id, slug, display_name, type, description, region_id, is_demo) values
  ('f4000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 'i18n-org-a', 'Nomad Trails',
   'company', 'Конные и пешие туры по Кыргызстану с 2015 года.', 'f1000000-0000-0000-0000-000000000001', false),
  ('f4000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000002', 'i18n-org-b', 'Другой организатор',
   'individual', 'Частный гид.', null, true);

insert into public.tours (id, organizer_id, slug, title, short_description, description, included,
  duration_hours, max_participants, price_kgs, status, published_at, is_demo) values
  -- Demo tours with the slugs of supabase/seed/demo_tours.sql: get the English demo text.
  ('f5000000-0000-0000-0000-000000000001', 'f4000000-0000-0000-0000-000000000001', 'demo-son-kul-horse-trek',
   'Конный тур к озеру Сон-Куль', 'Три дня в седле и ночёвки в юртах.', 'Джайлоо и кочевой быт.',
   array['Трансфер из Бишкека'], 72, 8, 18500, 'published', now() - interval '3 days', true),
  ('f5000000-0000-0000-0000-000000000002', 'f4000000-0000-0000-0000-000000000001', 'demo-skazka-canyon',
   'Каньон Сказка и южный берег Иссык-Куля', 'Красные скалы каньона.', 'Однодневная поездка по южному берегу.',
   '{}', 9, 15, 3500, 'published', now() - interval '2 days', true),
  ('f5000000-0000-0000-0000-000000000003', 'f4000000-0000-0000-0000-000000000001', 'demo-ala-archa-hike',
   'Поход в ущелье Ала-Арча', 'Однодневный треккинг к водопаду.', 'Маршрут через сосновый лес.',
   '{}', 8, 12, 2500, 'published', now() - interval '1 day', true),
  -- A real tour without any translation.
  ('f5000000-0000-0000-0000-000000000004', 'f4000000-0000-0000-0000-000000000001', 'i18n-karakol-city',
   'Прогулка по Караколу', 'Дунганская мечеть и деревянный собор.', 'Пешая прогулка по старому городу.',
   array['Гид'], 4, 10, 1500, 'published', now() - interval '4 days', false),
  -- Another organizer's published tour, and its unpublished draft.
  ('f5000000-0000-0000-0000-000000000005', 'f4000000-0000-0000-0000-000000000002', 'i18n-other-published',
   'Чужой опубликованный тур', null, null, '{}', 6, 5, 1000, 'published', now() - interval '5 days', false),
  ('f5000000-0000-0000-0000-000000000006', 'f4000000-0000-0000-0000-000000000002', 'i18n-other-draft',
   'Чужой черновик', null, null, '{}', 6, 5, 1000, 'draft', null, false);
-- Test slugs start with i18n-: the demo tours are renamed after seeding.

insert into public.tour_days (id, tour_id, day_number, title, description, is_demo) values
  ('f6000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000001', 1, 'День 1', 'Выезд из Бишкека, ночёвка в юрточном лагере', true),
  ('f6000000-0000-0000-0000-000000000002', 'f5000000-0000-0000-0000-000000000001', 2, 'День 2', 'Конный переход вдоль берега озера', true),
  ('f6000000-0000-0000-0000-000000000003', 'f5000000-0000-0000-0000-000000000001', 3, 'День 3', 'Рассвет над Сон-Кулем и возвращение', true),
  ('f6000000-0000-0000-0000-000000000004', 'f5000000-0000-0000-0000-000000000004', 1, 'Старый город', 'Мечеть и собор', false),
  ('f6000000-0000-0000-0000-000000000005', 'f5000000-0000-0000-0000-000000000006', 1, 'День 1', 'Черновик', false);
insert into public.tour_media (tour_id, url, is_cover, sort_order) values
  ('f5000000-0000-0000-0000-000000000001', '/demo/kyrgyzstan.jpg', true, 0),
  ('f5000000-0000-0000-0000-000000000004', '/demo/kyrgyzstan.jpg', true, 0);
insert into public.tour_locations (tour_id, location_id) values
  ('f5000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000001'),
  ('f5000000-0000-0000-0000-000000000002', 'f2000000-0000-0000-0000-000000000002'),
  ('f5000000-0000-0000-0000-000000000003', 'f2000000-0000-0000-0000-000000000003'),
  ('f5000000-0000-0000-0000-000000000004', 'f2000000-0000-0000-0000-000000000004');
insert into public.tour_categories (tour_id, category_id) values
  ('f5000000-0000-0000-0000-000000000001', 'f3000000-0000-0000-0000-000000000001'),
  ('f5000000-0000-0000-0000-000000000001', 'f3000000-0000-0000-0000-000000000003'),
  ('f5000000-0000-0000-0000-000000000003', 'f3000000-0000-0000-0000-000000000002');

-- ---------- demo translations ----------
select pg_temp.check(public.i18n_seed_demo_translations() >= 3, 'demo: English text for the demo tours');
update public.tours set slug = 'i18n-' || slug where id in (
  'f5000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000002', 'f5000000-0000-0000-0000-000000000003');
select pg_temp.check(
  (select count(*) from public.tour_translations
    where tour_id in ('f5000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000002',
      'f5000000-0000-0000-0000-000000000003')
      and lang = 'en' and source = 'auto' and is_demo) = 3
  and (select count(*) from public.tour_day_translations dt
    join public.tour_days d on d.id = dt.tour_day_id
    where d.tour_id = 'f5000000-0000-0000-0000-000000000001' and dt.lang = 'en' and dt.is_demo) = 3,
  'demo: tours and their 3 days translated, source auto, is_demo');
insert into public.organizer_translations (organizer_id, lang, description, is_demo)
values ('f4000000-0000-0000-0000-000000000002', 'en', 'Private guide.', true);

-- ---------- 1. old calls without p_lang still work ----------
select pg_temp.act_as_anon();
select pg_temp.check(
  (select count(*) from public.get_tour_cards() where slug like 'i18n-%') = 5,
  '1) get_tour_cards() without p_lang: public tours only');
select pg_temp.check(
  (select title from public.get_tour_cards(array['f5000000-0000-0000-0000-000000000001'::uuid]))
    = 'Конный тур к озеру Сон-Куль',
  '1) get_tour_cards(ids): Russian by default');
select pg_temp.check(
  (select count(*) from public.get_similar_tours('f5000000-0000-0000-0000-000000000002')) >= 0
  and (select count(*) from public.get_similar_tours('f5000000-0000-0000-0000-000000000002', 4)) >= 0,
  '1) get_similar_tours(id) and (id, limit) still work');
select pg_temp.check(jsonb_typeof(public.get_home_feed() -> 'sections') = 'array', '1) get_home_feed() still works');
select pg_temp.check(
  (select count(*) from public.tour_reviews('f5000000-0000-0000-0000-000000000004')) = 0,
  '1) tour_reviews(id) still works');
select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('get_tour_cards', 'get_similar_tours', 'get_home_feed', 'search_tours',
      'get_tour_page', 'get_organizer_page', 'tour_reviews')) = 7,
  '1) one version of each read function (no ambiguous overloads for the API)');
select pg_temp.check(
  (select bool_and(has_function_privilege('anon', p.oid, 'execute'))
     from pg_proc p where p.pronamespace = 'public'::regnamespace
     and p.proname in ('get_tour_cards', 'get_similar_tours', 'get_home_feed', 'search_tours',
       'get_tour_page', 'get_organizer_page', 'tour_reviews'))
  and not has_function_privilege('anon', 'public.upsert_tour_translation(uuid, text, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.purge_demo_data()', 'execute'),
  '1) grants: guests read, only signed-in users write');

-- ---------- 2. fallback and is_translated ----------
select pg_temp.act_as_anon();
select pg_temp.check(
  (select title = 'Прогулка по Караколу' and is_translated = false and original_language = 'ru'
     and region_name = 'Issyk-Kul Region' and location_names = array['Karakol']
   from public.get_tour_cards(array['f5000000-0000-0000-0000-000000000004'::uuid], 'en')),
  '2) no translation: original text, is_translated = false, names in English');
select pg_temp.check(
  (select title = 'Horse trek to Son-Kul Lake' and is_translated and original_language = 'ru'
     and region_name = 'Naryn Region'
   from public.get_tour_cards(array['f5000000-0000-0000-0000-000000000001'::uuid], 'en')),
  '2) translation: English title, is_translated = true');
select pg_temp.check(
  (select title = 'Конный тур к озеру Сон-Куль' and is_translated = false and region_name = 'Нарынская область'
   from public.get_tour_cards(array['f5000000-0000-0000-0000-000000000001'::uuid], 'ru')),
  '2) Russian page of a translated tour: the original');
select pg_temp.check(
  (select title from public.get_tour_cards(array['f5000000-0000-0000-0000-000000000004'::uuid], 'de'))
    = 'Прогулка по Караколу',
  '2) unknown language: Russian');
select pg_temp.check(
  (select (p -> 'tour' ->> 'is_translated')::boolean = false
      and p -> 'tour' ->> 'title' = 'Прогулка по Караколу'
      and p -> 'tour' ->> 'content_language' = 'ru'
      and p -> 'days' -> 0 ->> 'title' = 'Старый город'
      and p -> 'locations' -> 0 ->> 'name' = 'Karakol'
      and p -> 'organizer' ->> 'region_name' = 'Naryn Region'
   from public.get_tour_page('i18n-karakol-city', 'en') p),
  '2) get_tour_page: falls back to the original, reference names in English');
select pg_temp.check(
  (select (p -> 'tour' ->> 'is_translated')::boolean
      and p -> 'tour' ->> 'title' = 'Horse trek to Son-Kul Lake'
      and p -> 'tour' ->> 'content_language' = 'en'
      and p -> 'tour' -> 'available_languages' = '["en", "ru"]'::jsonb
      and p -> 'days' -> 1 ->> 'title' = 'Day 2'
      and (p -> 'days' -> 1 ->> 'is_translated')::boolean
      and jsonb_array_length(p -> 'photos') = 1
      and p -> 'categories' @> '[{"name": "Horse riding"}]'
      and (p -> 'rating' -> 'distribution' ->> '5')::int = 0
   from public.get_tour_page('i18n-demo-son-kul-horse-trek', 'en') p),
  '2) get_tour_page: translated tour, days, photos, categories, rating');
select pg_temp.check(public.get_tour_page('i18n-other-draft', 'en') is null,
  '2) get_tour_page: a guest does not see a draft');

-- Field by field: a translation without a description keeps the original one.
select pg_temp.act_as('f0000000-0000-0000-0000-000000000001');
select public.upsert_tour_translation('f5000000-0000-0000-0000-000000000004', 'en',
  '{"title": "A walk around Karakol", "short_description": "The Dungan Mosque and the wooden cathedral.",
    "days": [{"tour_day_id": "f6000000-0000-0000-0000-000000000004", "title": "Old town"}]}');
select pg_temp.act_as_anon();
select pg_temp.check(
  (select p -> 'tour' ->> 'title' = 'A walk around Karakol'
      and p -> 'tour' ->> 'description' = 'Пешая прогулка по старому городу.'
      and p -> 'tour' -> 'included' = '["Гид"]'::jsonb
      and p -> 'days' -> 0 ->> 'title' = 'Old town'
      and p -> 'days' -> 0 ->> 'description' = 'Мечеть и собор'
   from public.get_tour_page('i18n-karakol-city', 'en') p),
  '2) each empty translated field falls back to the original');

-- ---------- 3. writing translations ----------
select pg_temp.act_as_system();
select pg_temp.check(
  (select status = 'published' and edited_after_review from public.tours
    where id = 'f5000000-0000-0000-0000-000000000004'),
  '3) upsert_tour_translation on a published tour: stays published, edited_after_review = true');
select pg_temp.check(
  (select source = 'organizer' and not is_demo from public.tour_translations
    where tour_id = 'f5000000-0000-0000-0000-000000000004' and lang = 'en'),
  '3) saved as the organizer''s own text');

select pg_temp.act_as('f0000000-0000-0000-0000-000000000001');
select pg_temp.check_error($$select public.upsert_tour_translation('f5000000-0000-0000-0000-000000000004', 'ru', '{"title": "Тест"}')$$,
  'translation_same_language: ', '3) no translation into the original language');
select pg_temp.check_error($$select public.upsert_tour_translation('f5000000-0000-0000-0000-000000000004', 'de', '{"title": "Test tour"}')$$,
  'translation_invalid_language: ', '3) unknown language refused');
select pg_temp.check_error($$select public.upsert_tour_translation('f5000000-0000-0000-0000-000000000004', 'en', '{"title": "No"}')$$,
  'translation_invalid_title: ', '3) title 3..120 characters');
select pg_temp.check_error($$select public.upsert_tour_translation('f5000000-0000-0000-0000-000000000004', 'en',
  '{"title": "Valid title", "days": [{"tour_day_id": "f6000000-0000-0000-0000-000000000001", "title": "Day"}]}')$$,
  'translation_invalid_day: ', '3) a day of another tour refused');
select pg_temp.check(
  public.delete_tour_translation('f5000000-0000-0000-0000-000000000004', 'en')
  and not public.delete_tour_translation('f5000000-0000-0000-0000-000000000004', 'en'),
  '3) delete_tour_translation removes it (true), then there is nothing (false)');
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from public.tour_day_translations where tour_day_id = 'f6000000-0000-0000-0000-000000000004'),
  '3) …with its days');

-- save_tour keeps day ids, so day translations survive an edit of the original.
select pg_temp.act_as('f0000000-0000-0000-0000-000000000001');
select public.upsert_tour_translation('f5000000-0000-0000-0000-000000000004', 'en',
  '{"title": "A walk around Karakol", "days": [{"tour_day_id": "f6000000-0000-0000-0000-000000000004", "title": "Old town"}]}');
select public.save_tour('f5000000-0000-0000-0000-000000000004', jsonb_build_object(
  'title', 'Прогулка по Караколу', 'price_kgs', 1500, 'duration_hours', 4,
  'days', jsonb_build_array(jsonb_build_object('title', 'Старый город и пристань', 'description', 'Мечеть'))));
select pg_temp.act_as_system();
-- save_tour also rewrites places and photos from the form: put the test ones back.
insert into public.tour_locations (tour_id, location_id)
values ('f5000000-0000-0000-0000-000000000004', 'f2000000-0000-0000-0000-000000000004');
insert into public.tour_media (tour_id, url, is_cover, sort_order)
values ('f5000000-0000-0000-0000-000000000004', '/demo/kyrgyzstan.jpg', true, 0);
select pg_temp.check(
  (select d.id = 'f6000000-0000-0000-0000-000000000004' and d.title = 'Старый город и пристань'
     from public.tour_days d where d.tour_id = 'f5000000-0000-0000-0000-000000000004')
  and exists (select 1 from public.tour_day_translations
    where tour_day_id = 'f6000000-0000-0000-0000-000000000004' and lang = 'en'),
  '3) save_tour updates days in place: the day translation is kept');
update public.tours set status = 'published', edited_after_review = false
where id = 'f5000000-0000-0000-0000-000000000004';

-- Organizer profile translation.
select pg_temp.act_as('f0000000-0000-0000-0000-000000000001');
select public.upsert_organizer_translation('en', 'Horse riding and hiking tours across Kyrgyzstan since 2015.');
select pg_temp.check_error($$select public.upsert_organizer_translation('ru', 'Тест')$$,
  'translation_same_language: ', '3) organizer: no translation into the original language');
select pg_temp.act_as_anon();
select pg_temp.check(
  (select p -> 'organizer' ->> 'description' = 'Horse riding and hiking tours across Kyrgyzstan since 2015.'
      and (p -> 'organizer' ->> 'is_translated')::boolean
      and p -> 'organizer' ->> 'region_name' = 'Naryn Region'
      and jsonb_array_length(p -> 'tours') = 4
      and p -> 'tours' @> '[{"title": "Horse trek to Son-Kul Lake", "is_translated": true}]'
   from public.get_organizer_page('i18n-org-a', 'en') p),
  '3) get_organizer_page: translated description, tours in English');
select pg_temp.check(
  (select p -> 'organizer' ->> 'description' = 'Конные и пешие туры по Кыргызстану с 2015 года.'
      and not (p -> 'organizer' ->> 'is_translated')::boolean
   from public.get_organizer_page('i18n-org-a') p),
  '3) get_organizer_page without p_lang: Russian original');
select pg_temp.act_as('f0000000-0000-0000-0000-000000000001');
select public.upsert_organizer_translation('en', '  ');
select pg_temp.act_as_anon();
select pg_temp.check(
  (select not (p -> 'organizer' ->> 'is_translated')::boolean from public.get_organizer_page('i18n-org-a', 'en') p),
  '3) an empty description removes the organizer translation');

-- ---------- 4. an organizer cannot touch another organizer's translations ----------
select pg_temp.act_as('f0000000-0000-0000-0000-000000000002');
select pg_temp.check_error($$select public.upsert_tour_translation('f5000000-0000-0000-0000-000000000001', 'en', '{"title": "Hijacked title"}')$$,
  'tour_not_found: ', '4) upsert_tour_translation on another organizer''s tour refused');
select pg_temp.check_error($$select public.delete_tour_translation('f5000000-0000-0000-0000-000000000001', 'en')$$,
  'tour_not_found: ', '4) delete_tour_translation on another organizer''s tour refused');
select pg_temp.check_error($$insert into public.tour_translations (tour_id, lang, title) values ('f5000000-0000-0000-0000-000000000004', 'ky', 'Чужой')$$,
  'new row violates row-level security', '4) direct insert into another organizer''s tour refused (RLS)');
update public.tour_translations set title = 'Hijacked' where tour_id = 'f5000000-0000-0000-0000-000000000001';
delete from public.tour_translations where tour_id = 'f5000000-0000-0000-0000-000000000001';
update public.organizer_translations set description = 'Hijacked' where organizer_id = 'f4000000-0000-0000-0000-000000000001';
select pg_temp.act_as_system();
select pg_temp.check(
  (select title from public.tour_translations where tour_id = 'f5000000-0000-0000-0000-000000000001' and lang = 'en')
    = 'Horse trek to Son-Kul Lake',
  '4) direct update and delete of another organizer''s translation change nothing (RLS)');
-- The owner may write directly (RLS) — saved as their own text, flagged for the admin.
select pg_temp.act_as('f0000000-0000-0000-0000-000000000002');
insert into public.tour_translations (tour_id, lang, title, source, is_demo)
values ('f5000000-0000-0000-0000-000000000005', 'en', 'Own tour', 'auto', true);
select pg_temp.act_as_system();
select pg_temp.check(
  (select source = 'organizer' and not is_demo from public.tour_translations
    where tour_id = 'f5000000-0000-0000-0000-000000000005' and lang = 'en')
  and (select edited_after_review from public.tours where id = 'f5000000-0000-0000-0000-000000000005'),
  '4) the owner''s direct write: source organizer, not demo, tour flagged for review');
-- Admins may write anything.
select pg_temp.act_as('f0000000-0000-0000-0000-000000000004');
select pg_temp.check(
  public.upsert_tour_translation('f5000000-0000-0000-0000-000000000006', 'en', '{"title": "Draft in English"}') is not null,
  '4) an admin can translate any tour');

-- ---------- 5. guests do not see translations of unpublished tours ----------
select pg_temp.act_as_anon();
select pg_temp.check(
  not exists (select 1 from public.tour_translations where tour_id = 'f5000000-0000-0000-0000-000000000006'),
  '5) anon: no translations of a draft');
select pg_temp.check(
  exists (select 1 from public.tour_translations where tour_id = 'f5000000-0000-0000-0000-000000000001')
  and exists (select 1 from public.tour_day_translations dt
    join public.tour_days d on d.id = dt.tour_day_id where d.tour_id = 'f5000000-0000-0000-0000-000000000001'),
  '5) anon: translations of a public tour and its days are readable');
select pg_temp.act_as_system();
update public.profiles set status = 'blocked' where id = 'f0000000-0000-0000-0000-000000000002';
select pg_temp.act_as_anon();
select pg_temp.check(
  not exists (select 1 from public.tour_translations where tour_id = 'f5000000-0000-0000-0000-000000000005')
  and not exists (select 1 from public.organizer_translations where organizer_id = 'f4000000-0000-0000-0000-000000000002')
  and public.get_organizer_page('i18n-org-b', 'en') is null,
  '5) anon: nothing of a blocked organizer');
select pg_temp.act_as_system();
update public.profiles set status = 'active' where id = 'f0000000-0000-0000-0000-000000000002';

-- ---------- 6. search ----------
select pg_temp.act_as_anon();
select pg_temp.check((pg_temp.found('Son-Kul horse', 'en'))[1] = 'i18n-demo-son-kul-horse-trek',
  '6) "Son-Kul horse" → the Son-Kul horse trek first');
select pg_temp.check(
  'i18n-demo-skazka-canyon' = any (pg_temp.found('Issyk Kul', 'en'))
  and 'i18n-karakol-city' = any (pg_temp.found('Issyk Kul', 'en'))
  and not 'i18n-demo-son-kul-horse-trek' = any (pg_temp.found('Issyk Kul', 'en')),
  '6) "Issyk Kul" → the tours at Issyk-Kul, not Son-Kul');
select pg_temp.check((pg_temp.found('one day hike Ala Archa', 'en'))[1] = 'i18n-demo-ala-archa-hike',
  '6) "one day hike Ala Archa" → the Ala-Archa hike first');
select pg_temp.check('i18n-demo-son-kul-horse-trek' = any (pg_temp.found('yurt', 'en')),
  '6) "yurt" → the trek with nights in yurts');
select pg_temp.check(
  pg_temp.found('Каньон Сказка', 'en') = array['i18n-demo-skazka-canyon']
  and 'i18n-demo-son-kul-horse-trek' = any (pg_temp.found('конный', 'en')),
  '6) English site: the Russian original is searched too');
select pg_temp.check(
  'i18n-demo-son-kul-horse-trek' = any (pg_temp.found('Song Kol', 'en'))
  and 'i18n-demo-son-kul-horse-trek' = any (pg_temp.found('Sonkul', 'en'))
  and 'i18n-demo-son-kul-horse-trek' = any (pg_temp.found('horses', 'en')),
  '6) synonyms, a joined spelling and plurals');
select pg_temp.check('i18n-karakol-city' = any (pg_temp.found('Karokol', 'en')),
  '6) near spellings (trigrams) for words of 5+ letters');
select pg_temp.check(
  'i18n-demo-son-kul-horse-trek' = any (pg_temp.found('Сон-Куль', 'ru'))
  and (pg_temp.found('Son-Kul horse', 'ru'))[1] = 'i18n-demo-son-kul-horse-trek'
  and cardinality(pg_temp.found('the', 'en')) = 5
  and cardinality(pg_temp.found(null, 'en')) = 5,
  '6) Russian site; stop words alone and an empty query list every tour');
select pg_temp.check(
  (select title from public.search_tours('Son-Kul horse', 'en') limit 1) = 'Horse trek to Son-Kul Lake',
  '6) search results are cards in p_lang');

-- ---------- 7. home feed, reviews and languages of bookings and reviews ----------
select pg_temp.check(
  (select bool_and(s ->> 'title' in ('Recommended', 'Top-rated tours', 'Day trips', 'Near Bishkek',
     'Horse riding tours', 'New on Tourricon'))
   from jsonb_array_elements(public.get_home_feed('en') -> 'sections') s),
  '7) get_home_feed(''en''): English section titles');
select pg_temp.check(
  (select bool_and(s ->> 'title' in ('Рекомендуем', 'Лучшие туры', 'Однодневные поездки', 'Рядом с Бишкеком',
     'Конные туры', 'Новые на Tourricon'))
   from jsonb_array_elements(public.get_home_feed() -> 'sections') s),
  '7) get_home_feed(): Russian titles as before');

select pg_temp.act_as('f0000000-0000-0000-0000-000000000003');
select public.set_preferred_language('en');
select pg_temp.check_error($$select public.set_preferred_language('de')$$, 'invalid_language: ', '7) set_preferred_language refuses unknown languages');
select public.create_booking('f5000000-0000-0000-0000-000000000004', 'John', '+996555000111', null,
  (now() at time zone 'Asia/Bishkek')::date + 3, 2, null);
select pg_temp.act_as('f0000000-0000-0000-0000-000000000005');
select public.create_booking('f5000000-0000-0000-0000-000000000004', 'Айгуль', '+996555000222', null,
  (now() at time zone 'Asia/Bishkek')::date + 3, 1, null);
select pg_temp.act_as_system();
select pg_temp.check(
  (select array_agg(language order by contact_name) from public.bookings
    where tour_id = 'f5000000-0000-0000-0000-000000000004') = array['en', 'ru'],
  '7) create_booking keeps the tourist''s language');

update public.bookings set status = 'completed', status_changed_at = now(), desired_date = current_date - 1
where tour_id = 'f5000000-0000-0000-0000-000000000004';
select pg_temp.act_as('f0000000-0000-0000-0000-000000000003');
select public.create_review((select id from public.bookings where contact_name = 'John'
  and tour_id = 'f5000000-0000-0000-0000-000000000004'), 5, 'A lovely walk with a great guide, highly recommended!');
select pg_temp.act_as('f0000000-0000-0000-0000-000000000005');
select public.create_review((select id from public.bookings where contact_name = 'Айгуль'
  and tour_id = 'f5000000-0000-0000-0000-000000000004'), 4, 'Хорошая прогулка, гид много рассказывал.');
select pg_temp.act_as_anon();
select pg_temp.check(
  (select array_agg(language || ':' || left(text, 6) order by language)
     from public.tour_reviews('f5000000-0000-0000-0000-000000000004'))
    = array['en:A love', 'ru:Хороша'],
  '7) reviews: language detected from the text, returned untranslated with it');
select pg_temp.check(
  public.i18n_detect_language('Привет', 'en') = 'ru'
  and public.i18n_detect_language('Салам, жакшы', 'ky') = 'ky'
  and public.i18n_detect_language('Great trip', 'ru') = 'en'
  and public.i18n_detect_language(null, 'en') = 'en',
  '7) language detection rules (the same as the backfill of old reviews)');

-- ---------- 8. error codes ----------
select pg_temp.act_as('f0000000-0000-0000-0000-000000000001');
select pg_temp.check_error($$select public.create_booking('f5000000-0000-0000-0000-000000000004', 'Я', '+996555000333', null, current_date + 3, 1, null)$$,
  'own_tour_booking: Нельзя оставить заявку на собственный тур', '8) own tour: code, then the Russian text');
select pg_temp.check_error($$select public.set_active_mode('hacker')$$, 'invalid_mode: ', '8) set_active_mode: invalid_mode');
select pg_temp.act_as(null);
select pg_temp.check_error($$select public.set_preferred_language('en')$$, 'auth_required: ', '8) not signed in: auth_required');
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (
    select 1
    from pg_proc p, lateral regexp_matches(p.prosrc, 'raise exception ''([^'']*)''', 'gi') m
    where p.pronamespace = 'public'::regnamespace
      and p.proname <> 'unique_reference_slug'
      and m[1] !~ '^[a-z_]+: '),
  '8) every error raised by public functions starts with a code');

-- ---------- 9. purge_demo_data removes demo translations ----------
select pg_temp.act_as('f0000000-0000-0000-0000-000000000003');
select pg_temp.check_error($$select public.purge_demo_data()$$, 'admin_only: ', '9) purge_demo_data: admins only');
select pg_temp.act_as('f0000000-0000-0000-0000-000000000004');
select pg_temp.check((public.purge_demo_data() ->> 'tour_translations')::int >= 3, '9) purge_demo_data runs for an admin');
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from public.tour_translations where is_demo)
  and not exists (select 1 from public.tour_day_translations where is_demo)
  and not exists (select 1 from public.organizer_translations where is_demo)
  and not exists (select 1 from public.tours where is_demo),
  '9) no demo tours or translations left');
select pg_temp.check(
  exists (select 1 from public.tour_translations where tour_id = 'f5000000-0000-0000-0000-000000000004' and not is_demo)
  and exists (select 1 from public.organizer_profiles where id = 'f4000000-0000-0000-0000-000000000002'),
  '9) real translations stay; a demo organizer with real tours stays');

rollback;
