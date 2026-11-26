-- Tests for trips abroad («Вокруг света»): countries, cities, activities,
-- the package, «Копировать тур» and the home page's collections —
-- supabase/migrations/20261104200000_cc_world_tours.sql (docs/world-tours.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_world_tours_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …». It runs
-- on a database with every migration (scripts/sql-tests.sh) and does not
-- apply its migration again: a later one replaced parts of it.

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

-- 1 admin, 2 moderator, 3 tourist, 4 organizer, 5 another organizer.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('aa000000-0000-0000-0000-00000000000' || _n)::uuid
$$;
create function pg_temp.o(_n integer) returns uuid language sql immutable as $$
  select ('aa300000-0000-0000-0000-00000000000' || _n)::uuid
$$;

-- ---------- the migration (twice) ----------
insert into public.categories (name_ru, name_en, slug, sort_order, is_active)
select 'Вокруг света', 'Around the world', 'type-agencies', 130, true
where not exists (select 1 from public.categories where slug = 'type-agencies');

-- The staff's collections on the home page. Next to them it has one for each
-- country with tours, «country-…» (20261114170000_cc_world_country_collections.sql,
-- tested there).
create function pg_temp.staff_collections(_lang text) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(x order by n), '[]'::jsonb)
  from jsonb_array_elements(public.get_world_collections(_lang)) with ordinality e(x, n)
  where x ->> 'id' not like 'country-%' $$;
create function pg_temp.world() returns uuid language sql stable as $$
  select id from public.categories where slug = 'type-agencies'
$$;
create function pg_temp.city(_slug text) returns uuid language sql stable as $$
  select id from public.world_cities where slug = _slug
$$;
create function pg_temp.logged(_action text) returns bigint language sql security definer as $$
  select count(*) from public.admin_audit_log where action = _action and admin_id = pg_temp.u(2)
$$;

select pg_temp.check(
  (select count(*) from public.world_countries) >= 240
    and (select name_ru || '|' || name_en || '|' || (names ->> 'ky') from public.world_countries where code = 'TR')
      = 'Турция|Türkiye|Түркия'
    and (select continent from public.world_countries where code = 'AE') = 'asia'
    and (select popular from public.world_countries where code = 'TR') = 1,
  '0) countries in three languages, by continent, the popular first');
select pg_temp.check(
  (select country_code from public.world_cities where slug = 'istanbul') = 'TR'
    and (select names ->> 'ky' from public.world_cities where slug = 'beijing') = 'Бээжин'
    and (select count(*) from public.travel_activities where is_active) = 18,
  '0) cities and activities');

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  (pg_temp.u(1), 'world-admin@test.kg', '{"name": "Админ"}', now()),
  (pg_temp.u(2), 'world-moderator@test.kg', '{"name": "Модератор"}', now()),
  (pg_temp.u(3), 'world-tourist@test.kg', '{"name": "Турист"}', now()),
  (pg_temp.u(4), 'world-organizer@test.kg', '{"name": "Турфирма"}', now()),
  (pg_temp.u(5), 'world-other@test.kg', '{"name": "Другая"}', now());
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id = pg_temp.u(2);
insert into public.organizer_profiles (id, user_id, display_name) values
  (pg_temp.o(4), pg_temp.u(4), 'Турфирма мира'),
  (pg_temp.o(5), pg_temp.u(5), 'Другая турфирма');
-- Requests arrive in Telegram: submitting needs it.
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
values (pg_temp.u(4), 9900001, 9900001, true);

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated, anon;
create function pg_temp.id(_name text) returns uuid language sql stable as $$
  select id from ids where name = _name
$$;

-- A tour abroad as the form sends it.
create function pg_temp.draft(_world jsonb) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'title', 'Стамбул и Каппадокия',
    'short_description', 'Коротко',
    'description', 'Подробно',
    'format', 'group',
    'duration_hours', 168,
    'max_participants', 20,
    'price_kgs', 85000,
    'difficulty', 'easy',
    'days', jsonb_build_array(jsonb_build_object('title', 'Прилёт', 'description', 'Трансфер')),
    'photos', jsonb_build_array(
      'https://x.supabase.co/storage/v1/object/public/tour-media/' || pg_temp.u(4) || '/a.webp'),
    'category_ids', jsonb_build_array(pg_temp.world()),
    'location_ids', '[]'::jsonb,
    'world', _world)
$$;

-- ---------- 1) the form: route, activities, package ----------
select pg_temp.act_as(pg_temp.u(4));
insert into ids values ('trip', public.save_tour(null, pg_temp.draft(jsonb_build_object(
  'stops', jsonb_build_array(
    jsonb_build_object('country', 'TR', 'city_id', pg_temp.city('istanbul'), 'nights', 3),
    jsonb_build_object('country', 'tr', 'city', '  каппадокия ', 'nights', 2),
    jsonb_build_object('country', 'TR', 'city', 'Олюдениз', 'nights', 2),
    jsonb_build_object('country', 'GE')),
  'activities', jsonb_build_array('sightseeing', 'shopping', 'no-such'),
  'custom_activities', jsonb_build_array('Полёт на шаре', 'Шопинг', 'полёт  на шаре'),
  'flight', true, 'hotel_stars', 4, 'meals', 'BB', 'transfer', true, 'insurance', false))));

select pg_temp.act_as_system();
select pg_temp.check(
  (select string_agg(concat_ws('/', s.country_code, coalesce(c.slug, s.custom_city), s.nights), ' ' order by s.position)
     from public.tour_stops s left join public.world_cities c on c.id = s.city_id
     where s.tour_id = pg_temp.id('trip'))
    = 'TR/istanbul/3 TR/cappadocia/2 TR/Олюдениз/2 GE',
  '1) the route in order: a city from the list, a typed one that is in the list becomes it, an own one, a country alone');
select pg_temp.check(
  (select array_agg(a.slug order by a.slug) from public.tour_activities ta
     join public.travel_activities a on a.id = ta.activity_id where ta.tour_id = pg_temp.id('trip'))
    = array['shopping', 'sightseeing']
    and (select custom_activities from public.tours where id = pg_temp.id('trip')) = array['Полёт на шаре'],
  '1) activities: unknown ones skipped; an own one typed like a listed one becomes it; no doubles');
select pg_temp.check(
  (select includes_flight and hotel_stars = 4 and meal_plan = 'bb' and includes_transfer and not includes_insurance
     from public.tours where id = pg_temp.id('trip')),
  '1) the package');

select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error(format('select public.save_tour(%L, %L)', pg_temp.id('trip'),
    pg_temp.draft(jsonb_build_object('stops', jsonb_build_array(jsonb_build_object('country', 'XX'))))),
  'tour_invalid_world', '1) an unknown country');
select pg_temp.check_error(format('select public.save_tour(%L, %L)', pg_temp.id('trip'),
    pg_temp.draft(jsonb_build_object('stops', jsonb_build_array(
      jsonb_build_object('country', 'GE', 'city_id', pg_temp.city('istanbul')))))),
  'tour_invalid_world', '1) a city of another country');
select pg_temp.check_error(format('select public.save_tour(%L, %L)', pg_temp.id('trip'),
    pg_temp.draft(jsonb_build_object('stops', jsonb_build_array(
      jsonb_build_object('country', 'TR', 'nights', 120))))),
  'tour_invalid_world', '1) too many nights');
select pg_temp.check_error(format('select public.save_tour(%L, %L)', pg_temp.id('trip'),
    pg_temp.draft(jsonb_build_object('meals', 'all'))),
  'tour_invalid_world', '1) an unknown meal plan');
select pg_temp.check_error(format('select public.save_tour(%L, %L)', pg_temp.id('trip'),
    pg_temp.draft(jsonb_build_object('hotel_stars', 7))),
  'tour_invalid_world', '1) seven stars');
select pg_temp.check_error(format('select public.save_tour(%L, %L)', pg_temp.id('trip'),
    pg_temp.draft(jsonb_build_object('custom_activities', jsonb_build_array(repeat('а', 41))))),
  'list_item_too_long', '1) an own activity is at most 40 letters');

-- Without `world` (an older form) nothing of it changes.
select public.save_tour(pg_temp.id('trip'), pg_temp.draft(null) - 'world');
select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) from public.tour_stops where tour_id = pg_temp.id('trip')) = 4
    and (select includes_flight from public.tours where id = pg_temp.id('trip')),
  '1) a save without `world` keeps the route and the package');

-- Another organizer cannot see the draft's route; a guest neither.
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check((select count(*) from public.tour_stops where tour_id = pg_temp.id('trip')) = 0,
  '1) another organizer does not see a draft''s route');

-- ---------- 2) moderation with a country instead of a place ----------
select pg_temp.act_as(pg_temp.u(4));
select public.submit_tour_for_review(pg_temp.id('trip'));
select pg_temp.act_as(pg_temp.u(2));
select public.admin_publish_tour(pg_temp.id('trip'));
select pg_temp.act_as_system();
select pg_temp.check((select status from public.tours where id = pg_temp.id('trip')) = 'published',
  '2) a tour with a country and no place in Kyrgyzstan goes to moderation and is published');

select pg_temp.act_as(pg_temp.u(4));
insert into ids values ('nowhere', public.save_tour(null, pg_temp.draft(jsonb_build_object('stops', '[]'::jsonb))));
select pg_temp.check_error(format('select public.submit_tour_for_review(%L)', pg_temp.id('nowhere')),
  'tour_no_locations', '2) with neither a place nor a country it cannot be submitted');

-- ---------- 3) the card, the page, the search ----------
select pg_temp.act_as_anon();
create temp table card as select * from public.get_tour_cards(array[pg_temp.id('trip')], 'ru');
select pg_temp.check(
  (select region_name from card) = 'Турция, Грузия'
    and (select jsonb_array_length(world -> 'stops') from card) = 4
    and (select world -> 'stops' -> 1 ->> 'city_name' from card) = 'Каппадокия'
    and (select world -> 'stops' -> 2 ->> 'city_name' from card) = 'Олюдениз'
    and (select (world -> 'stops' -> 0 ->> 'nights')::int from card) = 3
    and (select world ->> 'meals' from card) = 'bb'
    and (select world -> 'activities' -> -1 ->> 'name' from card) = 'Полёт на шаре'
    and (select world -> 'activities' -> -1 -> 'slug' from card) = 'null'::jsonb,
  '3) the card: the countries as its place, the route with nights, activities, own last, the package');
select pg_temp.check(
  (select world -> 'stops' -> 0 ->> 'country_name' from public.get_tour_cards(array[pg_temp.id('trip')], 'ky')) = 'Түркия'
    and (select world -> 'stops' -> 0 ->> 'city_name' from public.get_tour_cards(array[pg_temp.id('trip')], 'en')) = 'Istanbul'
    and (select region_name from public.get_tour_cards(array[pg_temp.id('trip')], 'en')) = 'Türkiye, Georgia',
  '3) in English and Kyrgyz');
select pg_temp.check(
  (select world from public.get_tour_cards() where id <> pg_temp.id('trip') and world is not null limit 1) is null,
  '3) tours without any of it have world = null');
select pg_temp.check(
  (select public.get_tour_page(slug, 'ru') -> 'world' -> 'stops' -> 0 ->> 'city'
     from public.tours where id = pg_temp.id('trip')) = 'istanbul'
    and (select public.get_tour_page(slug, 'en') -> 'world' ->> 'hotel_stars'
     from public.tours where id = pg_temp.id('trip')) = '4',
  '3) the tour page has the route and the package');
select pg_temp.check(
  exists (select 1 from public.search_tours('Istanbul', 'en') where id = pg_temp.id('trip'))
    and exists (select 1 from public.search_tours('Түркия', 'ky') where id = pg_temp.id('trip'))
    and exists (select 1 from public.search_tours('shopping', 'en') where id = pg_temp.id('trip'))
    and exists (select 1 from public.search_tours('Олюдениз', 'en') where id = pg_temp.id('trip')),
  '3) found by a city, a country, an activity and an own city');
select pg_temp.check(
  (select count(*) from public.tour_stops where tour_id = pg_temp.id('trip')) = 4,
  '3) a guest reads a published tour''s route');

-- ---------- 4) «Копировать тур» ----------
select pg_temp.act_as_system();
insert into public.tour_translations (tour_id, lang, title, short_description)
values (pg_temp.id('trip'), 'en', 'Istanbul and Cappadocia', 'Short');
insert into public.tour_day_translations (tour_day_id, lang, title)
select d.id, 'en', 'Arrival' from public.tour_days d where d.tour_id = pg_temp.id('trip');
update public.tours set average_rating = 4.8, total_reviews = 5, is_promoted = true where id = pg_temp.id('trip');

select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check_error(format('select public.duplicate_tour(%L)', pg_temp.id('trip')),
  'tour_not_found', '4) not someone else''s tour');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error(format('select public.duplicate_tour(%L)', pg_temp.id('trip')),
  'organizer_required', '4) a tourist cannot copy');
select pg_temp.act_as(pg_temp.u(4));
insert into ids values ('copy', public.duplicate_tour(pg_temp.id('trip')));
select pg_temp.act_as_system();
select pg_temp.check(
  (select title = 'Стамбул и Каппадокия (копия)' and status = 'draft' and slug <> (select slug from public.tours where id = pg_temp.id('trip'))
      and price_kgs = 85000 and includes_flight and meal_plan = 'bb' and custom_activities = array['Полёт на шаре']
      and average_rating = 0 and total_reviews = 0 and not is_promoted
     from public.tours where id = pg_temp.id('copy')),
  '4) a draft «(копия)» with the texts and the package, without reviews or promotion');
select pg_temp.check(
  (select count(*) from public.tour_stops where tour_id = pg_temp.id('copy')) = 4
    and (select count(*) from public.tour_activities where tour_id = pg_temp.id('copy')) = 2
    and (select count(*) from public.tour_media where tour_id = pg_temp.id('copy')) = 1
    and (select count(*) from public.tour_days where tour_id = pg_temp.id('copy')) = 1
    and exists (select 1 from public.tour_categories where tour_id = pg_temp.id('copy') and category_id = pg_temp.world()),
  '4) the route, activities, photos, days and types');
select pg_temp.check(
  (select title from public.tour_translations where tour_id = pg_temp.id('copy') and lang = 'en') = 'Istanbul and Cappadocia (copy)'
    and (select dt.title from public.tour_day_translations dt join public.tour_days d on d.id = dt.tour_day_id
          where d.tour_id = pg_temp.id('copy')) = 'Arrival',
  '4) and the translations, of the days too');

-- ---------- 5) the reference for the form ----------
select pg_temp.act_as_anon();
select pg_temp.check(
  jsonb_array_length(public.get_world_reference('ru') -> 'countries') >= 240
    and (select x ->> 'name' from jsonb_array_elements(public.get_world_reference('ky') -> 'cities') x where x ->> 'slug' = 'mecca') = 'Мекке'
    and jsonb_array_length(public.get_world_reference('en') -> 'activities') = 18,
  '5) everyone reads the reference');
select pg_temp.check_error('insert into public.world_cities (country_code, slug, name_ru, name_en) values (''TR'', ''x'', ''X'', ''X'')',
  'permission denied', '5) and cannot write to it');

-- ---------- 6) collections ----------
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error('select public.staff_world()', 'moderator_only', '6) a tourist cannot open /admin/world');
select pg_temp.check_error(format('select public.staff_save_collection(%L)', '{"name_ru": "Турция"}'),
  'moderator_only', '6) nor make a collection');
select pg_temp.act_as_anon();
select pg_temp.check_error('select public.staff_world()', 'permission denied', '6) nor can a guest');

select pg_temp.act_as(pg_temp.u(2));
insert into ids values ('turkey', public.staff_save_collection(
  '{"name_ru": "Турция с перелётом", "name_en": "Türkiye with flights", "name_ky": "Түркия учуу менен", "emoji": "🇹🇷", "countries": ["tr"], "flight": true, "sort_order": 1}'));
insert into ids values ('beach', public.staff_save_collection(
  '{"name_ru": "Море", "activities": ["beach"], "sort_order": 2}'));
insert into ids values ('asia_ai', public.staff_save_collection(
  '{"name_ru": "Азия, всё включено", "continents": ["asia"], "all_inclusive": true, "sort_order": 3}'));
select pg_temp.check_error(format('select public.staff_save_collection(%L)', '{"name_ru": "Х"}'),
  'world_invalid_name', '6) a name of 2–60 letters');
select pg_temp.check_error(format('select public.staff_save_collection(%L)', '{"name_ru": "Где-то", "countries": ["XX"]}'),
  'world_invalid', '6) an unknown country');
select pg_temp.check_error(format('select public.staff_save_collection(%L)', '{"name_ru": "Где-то", "activities": ["flying"]}'),
  'world_invalid', '6) an unknown activity');

select pg_temp.act_as_anon();
select pg_temp.check(
  (select jsonb_agg(x ->> 'name') from jsonb_array_elements(pg_temp.staff_collections('ru')) x)
    = '["Турция с перелётом"]'::jsonb
    and (pg_temp.staff_collections('ky') -> 0 ->> 'name') = 'Түркия учуу менен'
    and (pg_temp.staff_collections('ru') -> 0 ->> 'tours_count')::int = 1
    and (pg_temp.staff_collections('ru') -> 0 ->> 'cover_url') like '%/a.webp'
    and (pg_temp.staff_collections('ru') -> 0 ->> 'category_id')::uuid = pg_temp.world(),
  '6) the home page gets only collections with tours, its count and a cover');

select pg_temp.act_as_system();
update public.tours set meal_plan = 'uai' where id = pg_temp.id('trip');
select pg_temp.act_as_anon();
select pg_temp.check(jsonb_array_length(pg_temp.staff_collections('ru')) = 2,
  '6) «всё включено» counts ultra all inclusive; a continent rule');
select pg_temp.act_as(pg_temp.u(2));
select public.staff_save_collection(jsonb_build_object('id', pg_temp.id('turkey'), 'name_ru', 'Турция',
  'countries', jsonb_build_array('TR'), 'is_active', false));
select pg_temp.act_as_anon();
select pg_temp.check(
  (select count(*) from jsonb_array_elements(pg_temp.staff_collections('ru')) x where x ->> 'name' = 'Турция') = 0,
  '6) a switched-off collection is not shown');
select pg_temp.act_as(pg_temp.u(2));
select public.staff_delete_collection(pg_temp.id('asia_ai'));
select pg_temp.check(
  jsonb_array_length(public.staff_world() -> 'collections') = 2
    and pg_temp.logged('world.collection') = 4 and pg_temp.logged('world.collection.delete') = 1,
  '6) /admin/world lists them all, switched-off too; every change is in the log');

-- ---------- 7) own cities and activities into the reference ----------
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  exists (select 1 from jsonb_array_elements(public.staff_world() -> 'custom_cities') x
          where x ->> 'name' = 'Олюдениз' and x ->> 'country' = 'TR' and (x ->> 'tours_count')::int = 2)
    and exists (select 1 from jsonb_array_elements(public.staff_world() -> 'custom_activities') x
          where x ->> 'name' = 'Полёт на шаре' and (x ->> 'tours_count')::int = 2),
  '7) /admin/world shows the organizers'' own cities and activities with their tours');

insert into ids values ('oludeniz', public.staff_save_city(
  '{"country": "TR", "name_ru": "Олюдениз", "name_en": "Oludeniz", "from_custom": "олюдениз"}'));
select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) from public.tour_stops where city_id = pg_temp.id('oludeniz')) = 2
    and not exists (select 1 from public.tour_stops where custom_city = 'Олюдениз')
    and (select slug from public.world_cities where id = pg_temp.id('oludeniz')) = 'oludeniz',
  '7) a moderator adds the own city to the list: the routes now have it');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error(format('select public.staff_save_city(%L)', '{"country": "TR", "name_ru": "олюдениз"}'),
  'world_city_exists', '7) the same city twice');

select public.staff_merge_custom_activity('ПОЛЁТ НА ШАРЕ', (select id from public.travel_activities where slug = 'sightseeing'));
select pg_temp.act_as_system();
select pg_temp.check(
  (select custom_activities from public.tours where id = pg_temp.id('copy')) = '{}'
    and exists (select 1 from public.tour_activities ta join public.travel_activities a on a.id = ta.activity_id
                where ta.tour_id = pg_temp.id('copy') and a.slug = 'sightseeing'),
  '7) an own activity merged into a listed one');

select pg_temp.act_as(pg_temp.u(2));
insert into ids values ('safari2', public.staff_save_activity(
  '{"name_ru": "Рыбалка", "name_en": "Fishing", "icon": "fishing"}'));
select public.staff_save_activity(jsonb_build_object('id', (select id from public.travel_activities where slug = 'shopping'),
  'name_ru', 'Шопинг', 'name_en', 'Shopping', 'icon', 'shopping', 'is_active', false));
select pg_temp.act_as_anon();
select pg_temp.check(
  (select slug from public.travel_activities where id = pg_temp.id('safari2')) = 'fishing'
    and not exists (select 1 from jsonb_array_elements(public.get_world_reference('ru') -> 'activities') x where x ->> 'slug' = 'shopping')
    and not exists (select 1 from public.get_tour_cards(array[pg_temp.id('trip')], 'ru') c,
                    jsonb_array_elements(c.world -> 'activities') x where x ->> 'slug' = 'shopping'),
  '7) a new activity; a switched-off one leaves the form and the cards');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error(format('select public.staff_save_activity(%L)', '{"name_ru": "Без иконки", "icon": "Bad Icon"}'),
  'world_invalid', '7) an icon key');
select pg_temp.check(pg_temp.logged('world.city') = 1 and pg_temp.logged('world.activity') = 2
    and pg_temp.logged('world.activity.merge') = 1,
  '7) every change is in the log');

-- The migration's data step (a route for the «Вокруг света» tours saved before
-- it, from their titles) ran once, on 04.11.2026, and was checked here then. It
-- is not run again: applying the file now would bring back the save_tour(),
-- get_tour_page() and get_world_collections() that later migrations replaced
-- (scripts/sql-tests-guard.mjs; health audit HA-0007).

rollback;
