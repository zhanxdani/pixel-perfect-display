-- Tests for «Дом кочевника» — supabase/migrations/20261207223000_cc_nomad_homes.sql
-- and 20261207223100_cc_nomad_homes_account.sql (docs/nomad-homes.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_nomad_homes_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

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

create function pg_temp.act_as(_uid uuid, _role text default 'authenticated') returns void language plpgsql as $$
begin
  perform set_config('role', _role, true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', _role)::text end, true);
end $$;

create function pg_temp.owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- …1 an admin, …2 a moderator, …3 the host «Сон-Куль Стей», …4 another organizer,
-- …5 and …6 travellers, …7 a passer-by.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('6a000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.day(_n integer) returns date language sql as $$
  select (now() at time zone 'Asia/Bishkek')::date + _n $$;
create function pg_temp.url(_path text) returns text language sql immutable as $$
  select 'https://test.supabase.co/storage/v1/object/public/nomad-homes/' || _path $$;

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated, anon;

delete from public.telegram_shop_notifications;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'nh-' || n || '@test.kg',
  jsonb_build_object('name', (array['Админ', 'Модератор', 'Бакыт Асанов', 'Нурлан', 'Айжан Тестова', 'Эрмек',
    'Прохожий'])[n]), now()
from generate_series(1, 7) n;
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id = pg_temp.u(2);
update public.profiles set username = 'sonkul_stay' where id = pg_temp.u(3);
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
  (pg_temp.u(1), 770001, 770001, true),
  (pg_temp.u(3), 770003, 770003, true),
  (pg_temp.u(5), 770005, 770005, true);

insert into public.regions (id, name_ru, name_en, slug, names) values
  ('6b000000-0000-4000-8000-000000000001', 'Нарын (тест)', 'Naryn (test)', 'nh-test-naryn',
    '{"ky": "Нарын (тест)"}'),
  ('6b000000-0000-4000-8000-000000000002', 'Ош (тест)', 'Osh (test)', 'nh-test-osh', '{}');
insert into public.locations (id, region_id, slug, name_ru, name_en) values
  ('6c000000-0000-4000-8000-000000000001', '6b000000-0000-4000-8000-000000000001', 'nh-son-kul', 'Сон-Куль',
    'Son-Kul'),
  ('6c000000-0000-4000-8000-000000000002', '6b000000-0000-4000-8000-000000000002', 'nh-osh-bazaar',
    'Ошский базар', 'Osh bazaar');
insert into public.organizer_profiles (id, user_id, display_name, type, phone, whatsapp) values
  ('6d000000-0000-4000-8000-000000000003', pg_temp.u(3), 'Сон-Куль Стей', 'company', '+996 555 000 333',
    '+996 555 000 333'),
  ('6d000000-0000-4000-8000-000000000004', pg_temp.u(4), 'Другой Тур', 'individual', null, null);

-- Photos in the bucket: five of the host, one of another organizer.
insert into storage.objects (bucket_id, name, metadata)
select 'nomad-homes', pg_temp.u(3) || '/p' || n || '.jpg', '{"mimetype": "image/jpeg", "size": 120000}'
from generate_series(1, 5) n;
insert into storage.objects (bucket_id, name, metadata) values
  ('nomad-homes', pg_temp.u(4) || '/other.jpg', '{"mimetype": "image/jpeg", "size": 120000}'),
  ('nomad-homes', pg_temp.u(3) || '/big.png', '{"mimetype": "image/png", "size": 20000000}');

-- ====================================================================
-- 0) «Дом кочевника» is no kind of tour; running the migration again changes nothing
-- ====================================================================
insert into public.categories (name_ru, name_en, names, slug, icon, sort_order, is_active)
select v.ru, v.en, jsonb_build_object('ky', v.ky), v.slug, v.icon, v.pos, true
from (values
  ('Экскурсии', 'Excursions', 'Экскурсиялар', 'excursions', 'landmark', 60),
  ('Дом кочевника', 'Nomad home', 'Көчмөн үйү', 'type-nomad-home', 'tent', 110),
  ('Лошади', 'Horses', 'Аттар', 'horseback-tours', 'horse', 70)
) as v (ru, en, ky, slug, icon, pos)
where not exists (select 1 from public.categories c where c.slug = v.slug);
insert into public.tours (id, organizer_id, slug, title, price_kgs, status) values
  ('6e000000-0000-4000-8000-000000000001', '6d000000-0000-4000-8000-000000000004', 'nh-noch-v-yurte',
    'Ночь в юрте', 4000, 'published'),
  ('6e000000-0000-4000-8000-000000000002', '6d000000-0000-4000-8000-000000000004', 'nh-yurta-i-koni',
    'Юрта и кони', 9000, 'published');
alter table public.tour_categories disable trigger tour_categories_not_home;
insert into public.tour_categories (tour_id, category_id)
select '6e000000-0000-4000-8000-000000000001'::uuid, id from public.categories where slug = 'type-nomad-home'
union all
select '6e000000-0000-4000-8000-000000000002'::uuid, id from public.categories where slug in ('type-nomad-home', 'horseback-tours');
alter table public.tour_categories enable trigger tour_categories_not_home;

-- The migration declares the list of flag keys as it was then. A later one
-- (20261217120000_cc_hike_guides.sql) added a key, so its row steps aside while this
-- one runs again, and the later migration then puts the list and the row back.
delete from public.site_flags where key = 'hike_guides';
\ir ../migrations/20261207223000_cc_nomad_homes.sql
\ir ../migrations/20261207223000_cc_nomad_homes.sql
\ir ../migrations/20261217120000_cc_hike_guides.sql

select pg_temp.check(
  (select array_agg(c.slug) = array['excursions'] from public.tour_categories tc
   join public.categories c on c.id = tc.category_id where tc.tour_id = '6e000000-0000-4000-8000-000000000001'),
  '0) a tour that was only «Дом кочевника» is an excursion now');
select pg_temp.check(
  (select array_agg(c.slug) = array['horseback-tours'] from public.tour_categories tc
   join public.categories c on c.id = tc.category_id where tc.tour_id = '6e000000-0000-4000-8000-000000000002'),
  '0) a tour with another kind keeps only that one');
select pg_temp.check_error(
  $$insert into public.tour_categories (tour_id, category_id)
    select '6e000000-0000-4000-8000-000000000002', id from public.categories where slug = 'type-nomad-home'$$,
  'category_is_homes', '0) a tour cannot be put into «Дом кочевника» again');
select pg_temp.check(
  (select 'Юрта' = any (synonyms) and is_active from public.categories where slug = 'type-nomad-home'),
  '0) the kind stays on the site (the tile leads to the section), «Юрта» finds it');
select pg_temp.check(
  (select audience = 'off' from public.site_flags where key = 'nomad_homes'),
  '0) the flag nomad_homes exists and is off');

-- ====================================================================
-- 1) The flag is off: nothing works but the staff's lists
-- ====================================================================
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error(
  $$select public.submit_home_host_application('{"place": "Сон-Куль"}')$$, 'homes_closed',
  '1) flag off: no application');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(
  (select (public.get_nomad_homes('ru') ->> 'open')::boolean = false), '1) flag off: the list is closed for guests');
select pg_temp.owner();
update public.site_flags set audience = 'staff', is_on = true where key = 'nomad_homes';
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error(
  $$select public.submit_home_host_application('{"place": "Сон-Куль"}')$$, 'homes_closed',
  '1) flag «staff»: an organizer still cannot apply');
select pg_temp.owner();
update public.site_flags set audience = 'all' where key = 'nomad_homes';

-- ====================================================================
-- 2) «Сдавать дом кочевника»: the application
-- ====================================================================
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check_error(
  format($$select public.submit_home_host_application(%L)$$, jsonb_build_object(
    'region_id', '6b000000-0000-4000-8000-000000000001', 'place', 'Сон-Куль',
    'about', 'Юрта на берегу озера, три кровати и печка', 'whatsapp', '+996555000333',
    'photos', jsonb_build_array(pg_temp.url(pg_temp.u(5) || '/x.jpg')))),
  'homes_organizer_only', '2) a traveller without an organizer profile cannot apply');

select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error(
  format($$select public.submit_home_host_application(%L)$$, jsonb_build_object(
    'region_id', '6b000000-0000-4000-8000-000000000001', 'place', 'Сон-Куль',
    'about', 'Юрта на берегу озера, три кровати и печка', 'whatsapp', '123',
    'photos', jsonb_build_array(pg_temp.url(pg_temp.u(3) || '/p1.jpg')))),
  'homes_invalid_whatsapp', '2) WhatsApp must be a number');
select pg_temp.check_error(
  format($$select public.submit_home_host_application(%L)$$, jsonb_build_object(
    'region_id', '6b000000-0000-4000-8000-000000000001', 'place', 'Сон-Куль',
    'about', 'Юрта на берегу озера, три кровати и печка', 'whatsapp', '0555000333',
    'photos', jsonb_build_array(pg_temp.url(pg_temp.u(4) || '/other.jpg')))),
  'homes_invalid_photo', '2) another account''s photo is refused');
select pg_temp.check_error(
  format($$select public.submit_home_host_application(%L)$$, jsonb_build_object(
    'region_id', '6b000000-0000-4000-8000-000000000001', 'place', 'Сон-Куль',
    'about', 'Юрта на берегу озера, три кровати и печка', 'whatsapp', '0555000333',
    'photos', jsonb_build_array(pg_temp.url(pg_temp.u(3) || '/big.png')))),
  'homes_invalid_photo', '2) a photo over 10 MB is refused');
select pg_temp.check_error(
  format($$select public.submit_home_host_application(%L)$$, jsonb_build_object(
    'region_id', '6b000000-0000-4000-8000-000000000001', 'place', 'Сон-Куль', 'about', 'Коротко',
    'whatsapp', '0555000333', 'photos', jsonb_build_array(pg_temp.url(pg_temp.u(3) || '/p1.jpg')))),
  'homes_invalid_about', '2) the story needs 20 characters');
insert into ids
select 'app', public.submit_home_host_application(jsonb_build_object(
  'region_id', '6b000000-0000-4000-8000-000000000001', 'place', 'Сон-Куль',
  'about', 'Юрта на берегу озера, три кровати и печка', 'whatsapp', '0555000333', 'lang', 'ru',
  'photos', jsonb_build_array(pg_temp.url(pg_temp.u(3) || '/p1.jpg'), pg_temp.url(pg_temp.u(3) || '/p2.jpg'))));
select pg_temp.check(
  (select public.my_home_host_application() #>> '{application,status}' = 'new'
     and not (public.my_home_host_application() ->> 'is_host')::boolean),
  '2) the applicant sees the application on review');
select pg_temp.check_error(
  format($$select public.submit_home_host_application(%L)$$, jsonb_build_object(
    'region_id', '6b000000-0000-4000-8000-000000000001', 'place', 'Сон-Куль',
    'about', 'Юрта на берегу озера, три кровати и печка', 'whatsapp', '0555000333',
    'photos', jsonb_build_array(pg_temp.url(pg_temp.u(3) || '/p1.jpg')))),
  'homes_application_open', '2) one open application at a time');
select pg_temp.check_error($$select public.host_homes()$$, 'homes_host_only', '2) no homes before approval');
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 1 from public.telegram_shop_notifications n
   where n.kind = 'home_application_new' and n.user_id = pg_temp.u(1) and n.data ->> 'place' = 'Сон-Куль'),
  '2) the admin with Telegram hears of the application');

-- ====================================================================
-- 3) The staff decide
-- ====================================================================
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check_error(
  $$select public.staff_review_home_host_application((select id from ids where name = 'app'), true)$$,
  'moderator_only', '3) a passer-by cannot decide');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select jsonb_array_length(public.staff_home_host_applications('new')) = 1
     and public.staff_home_host_applications('new') -> 0 ->> 'organizer_name' = 'Сон-Куль Стей'),
  '3) the moderator sees the application with the organizer');
select pg_temp.check_error(
  $$select public.staff_review_home_host_application((select id from ids where name = 'app'), false, ' ')$$,
  'homes_reason_required', '3) a refusal needs a reason');
select public.staff_review_home_host_application((select id from ids where name = 'app'), true);
select pg_temp.check_error(
  $$select public.staff_review_home_host_application((select id from ids where name = 'app'), true)$$,
  'homes_application_transition', '3) decided once');
select pg_temp.owner();
select pg_temp.check(
  exists (select 1 from public.telegram_shop_notifications n
          where n.kind = 'home_application_result' and n.user_id = pg_temp.u(3) and (n.data ->> 'approved')::boolean),
  '3) the host hears the result in Telegram');
select pg_temp.check(
  exists (select 1 from public.admin_audit_log l where l.action = 'homes.application.approve'),
  '3) the decision is in the audit log');

-- ====================================================================
-- 4) The host's homes
-- ====================================================================
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check((select (public.my_home_host_application() ->> 'is_host')::boolean), '4) the organizer is a host now');
create temp table form as select jsonb_build_object(
  'kind', 'yurt', 'title', 'Юрта на берегу Сон-Куля', 'title_en', 'Yurt on the shore of Son-Kul',
  'description', 'Настоящая юрта у самой воды. Утром — кумыс и свежий хлеб, вечером — звёзды над озером.',
  'region_id', '6b000000-0000-4000-8000-000000000001', 'location_id', '6c000000-0000-4000-8000-000000000001',
  'place', 'Северный берег', 'address', 'Сон-Куль, северный берег, юрточный лагерь «Айгуль», третья юрта',
  'photos', jsonb_build_array(pg_temp.url(pg_temp.u(3) || '/p1.jpg'), pg_temp.url(pg_temp.u(3) || '/p2.jpg')),
  'max_guests', 4, 'rooms', 1, 'price_night', 4500, 'min_nights', 2,
  'amenities', jsonb_build_array('breakfast', 'dinner', 'horse_ride'),
  'check_in_time', '14:00', 'check_out_time', '11:00', 'kids_ok', true, 'pets_ok', false,
  'season_months', jsonb_build_array(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12)) as f;
grant all on form to authenticated;

select pg_temp.check_error(
  $$select public.host_save_home(null, (select f || '{"kind": "palace"}' from form))$$,
  'homes_invalid_kind', '4) an unknown kind of home');
select pg_temp.check_error(
  $$select public.host_save_home(null, (select f || '{"location_id": "6c000000-0000-4000-8000-000000000002"}' from form))$$,
  'homes_invalid_location', '4) a place of another region');
select pg_temp.check_error(
  $$select public.host_save_home(null, (select f || '{"price_night": 99999999}' from form))$$,
  'homes_invalid_numbers', '4) a price of eight digits');
select pg_temp.check_error(
  $$select public.host_save_home(null, (select f || '{"price_night": 50}' from form))$$,
  'homes_invalid_price', '4) a price under 100 сом');
select pg_temp.check_error(
  $$select public.host_save_home(null, (select f || '{"amenities": ["jacuzzi"]}' from form))$$,
  'homes_invalid_amenities', '4) an unknown amenity');
select pg_temp.check_error(
  $$select public.host_save_home(null, (select f || '{"season_months": []}' from form))$$,
  'homes_invalid_season', '4) a season needs a month');
select pg_temp.check_error(
  format($$select public.host_save_home(null, (select f || %L from form))$$,
    jsonb_build_object('photos', jsonb_build_array(pg_temp.url(pg_temp.u(4) || '/other.jpg')))),
  'homes_invalid_photo', '4) another account''s photo');
insert into ids select 'home', (public.host_save_home(null, (select f from form)) ->> 'id')::uuid;
insert into ids select 'home2', (public.host_save_home(null, (select f from form)) ->> 'id')::uuid;
select pg_temp.check(jsonb_array_length(public.host_homes()) = 2, '4) «Мои дома» lists both');
select pg_temp.owner();
select pg_temp.check(
  (select slug = 'yurta-na-beregu-son-kulya' and status = 'draft' and not is_active
   from public.nomad_homes where id = (select id from ids where name = 'home')),
  '4) a draft with a slug from the title');
select pg_temp.check(
  (select slug = 'yurta-na-beregu-son-kulya-2' from public.nomad_homes where id = (select id from ids where name = 'home2')),
  '4) the same title gets the next free slug');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error(
  $$select public.host_save_home((select id from ids where name = 'home'), (select f from form))$$,
  'homes_host_only', '4) another organizer (no approved application) cannot touch it');

select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error(
  $$select public.host_submit_home((select id from ids where name = 'home'))$$,
  'homes_photos_required', '4) three photos are needed for review');
select public.host_save_home((select id from ids where name = 'home'), (select f || jsonb_build_object('photos',
  jsonb_build_array(pg_temp.url(pg_temp.u(3) || '/p1.jpg'), pg_temp.url(pg_temp.u(3) || '/p2.jpg'),
    pg_temp.url(pg_temp.u(3) || '/p3.jpg'))) from form));
select pg_temp.owner();
delete from public.telegram_accounts where user_id = pg_temp.u(3);
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error(
  $$select public.host_submit_home((select id from ids where name = 'home'))$$,
  'homes_telegram_required', '4) Telegram is needed: the requests come there');
select pg_temp.owner();
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values (pg_temp.u(3), 770003, 770003, true);
select pg_temp.act_as(pg_temp.u(3));
select public.host_submit_home((select id from ids where name = 'home'));
select pg_temp.check_error(
  $$select public.host_submit_home((select id from ids where name = 'home'))$$,
  'homes_transition', '4) submitted once');
select pg_temp.check_error(
  $$select public.host_set_home_active((select id from ids where name = 'home'), true)$$,
  'homes_not_published', '4) a home on review cannot be shown');

-- Not on the site yet: guests see nothing, the host sees a preview.
select pg_temp.act_as(null, 'anon');
select pg_temp.check(public.get_nomad_home('yurta-na-beregu-son-kulya', 'ru') is null, '4) guests do not see a home on review');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select (j ->> 'preview')::boolean and (j ->> 'own')::boolean and j ->> 'status' = 'pending'
   from public.get_nomad_home('yurta-na-beregu-son-kulya', 'ru') j),
  '4) the host sees a preview');

-- ====================================================================
-- 5) Moderation of a home
-- ====================================================================
select pg_temp.owner();
-- How the moderator saw the home.
create temp table seen as select updated_at from public.nomad_homes where id = (select id from ids where name = 'home');
grant all on seen to authenticated;
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select count(*) = 1 from jsonb_array_elements(public.staff_homes('pending')) e
   where (e ->> 'id')::uuid = (select id from ids where name = 'home')),
  '5) the home is in the moderator''s queue');
select pg_temp.check_error(
  $$select public.staff_review_home((select id from ids where name = 'home'), true, null, now() - interval '1 day')$$,
  'homes_home_changed', '5) a stale view cannot decide');
select public.staff_review_home((select id from ids where name = 'home'), true, null, (select updated_at from seen));
select pg_temp.owner();
select pg_temp.check(
  (select status = 'published' and is_active and published_at is not null
   from public.nomad_homes where id = (select id from ids where name = 'home')),
  '5) approved: published and shown');
select pg_temp.check(
  exists (select 1 from public.telegram_shop_notifications n
          where n.kind = 'home_reviewed' and n.user_id = pg_temp.u(3) and (n.data ->> 'approved')::boolean),
  '5) the host hears it in Telegram');

select pg_temp.act_as(null, 'anon');
select pg_temp.check(
  (select (j ->> 'total')::integer = 1 and j #>> '{items,0,slug}' = 'yurta-na-beregu-son-kulya'
     and j #>> '{items,0,region}' = 'Нарын (тест)' and (j #>> '{items,0,price_night}')::integer = 4500
   from public.get_nomad_homes('ru') j),
  '5) guests see it in the list');
select pg_temp.check(
  (select j #>> '{items,0,title}' = 'Yurt on the shore of Son-Kul' and j #>> '{items,0,region}' = 'Naryn (test)'
   from public.get_nomad_homes('en') j),
  '5) …in English');
select pg_temp.check(
  (select (j ->> 'total')::integer = 0 from public.get_nomad_homes('ru', null, 5) j)
    and (select (j ->> 'total')::integer = 0 from public.get_nomad_homes('ru', '6b000000-0000-4000-8000-000000000002') j)
    and (select (j ->> 'total')::integer = 0 from public.get_nomad_homes('ru', null, null, 4000) j)
    and (select (j ->> 'total')::integer = 1 from public.get_nomad_homes('ru', null, 4, 4500, 'yurt') j),
  '5) filters: guests, region, price, kind');
select pg_temp.check(
  (select not (j ? 'address') and not (j ? 'whatsapp') and j #>> '{location,name}' = 'Сон-Куль'
     and j #>> '{host,name}' = 'Сон-Куль Стей' and jsonb_array_length(j -> 'photos') = 3
   from public.get_nomad_home('yurta-na-beregu-son-kulya', 'ru') j),
  '5) the page has no address and no WhatsApp');
select pg_temp.check_error($$select * from public.nomad_homes$$, 'permission denied', '5) guests cannot read the table');

-- Edits of a published home: the price alone needs no review, the title does.
select pg_temp.act_as(pg_temp.u(3));
select public.host_save_home((select id from ids where name = 'home'),
  (select f || jsonb_build_object('price_night', 5000, 'photos', jsonb_build_array(pg_temp.url(pg_temp.u(3) || '/p1.jpg'),
    pg_temp.url(pg_temp.u(3) || '/p2.jpg'), pg_temp.url(pg_temp.u(3) || '/p3.jpg'))) from form));
select pg_temp.owner();
select pg_temp.check(
  (select price_night = 5000 and not edited_after_review and status = 'published'
   from public.nomad_homes where id = (select id from ids where name = 'home')),
  '5) a new price: published, no review');
select pg_temp.act_as(pg_temp.u(3));
select public.host_save_home((select id from ids where name = 'home'),
  (select f || jsonb_build_object('price_night', 5000, 'title', 'Юрта у воды на Сон-Куле',
    'photos', jsonb_build_array(pg_temp.url(pg_temp.u(3) || '/p1.jpg'),
    pg_temp.url(pg_temp.u(3) || '/p2.jpg'), pg_temp.url(pg_temp.u(3) || '/p3.jpg'))) from form));
select pg_temp.owner();
select pg_temp.check(
  (select edited_after_review and status = 'published' and is_active and slug = 'yurta-na-beregu-son-kulya'
   from public.nomad_homes where id = (select id from ids where name = 'home')),
  '5) a new title: still on the site, marked for review, the address of the page stays');
select pg_temp.act_as(pg_temp.u(2));
select public.staff_review_home((select id from ids where name = 'home'), true);
select pg_temp.owner();
select pg_temp.check(
  (select not edited_after_review from public.nomad_homes where id = (select id from ids where name = 'home')),
  '5) the edit approved');

-- ====================================================================
-- 6) A traveller's request
-- ====================================================================
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error(
  $$select public.submit_home_request((select id from ids where name = 'home'), pg_temp.day(10), pg_temp.day(12), 2,
    'Бакыт', '+996555000333')$$,
  'homes_own_home', '6) the host cannot ask for their own home');
select public.host_set_home_busy((select id from ids where name = 'home'), array[pg_temp.day(30), pg_temp.day(31)], true);
select pg_temp.check_error(
  $$select public.host_set_home_busy((select id from ids where name = 'home'), array[pg_temp.day(-1)], true)$$,
  'homes_invalid_days', '6) no busy days in the past');

select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check_error(
  $$select public.submit_home_request((select id from ids where name = 'home'), pg_temp.day(0), pg_temp.day(2), 2,
    'Айжан', '+996555000005')$$,
  'homes_invalid_dates', '6) check-in from tomorrow');
select pg_temp.check_error(
  $$select public.submit_home_request((select id from ids where name = 'home'), pg_temp.day(10), pg_temp.day(11), 2,
    'Айжан', '+996555000005')$$,
  'homes_too_short', '6) the home''s minimum of nights');
select pg_temp.check_error(
  $$select public.submit_home_request((select id from ids where name = 'home'), pg_temp.day(10), pg_temp.day(50), 2,
    'Айжан', '+996555000005')$$,
  'homes_too_long', '6) not more than 30 nights');
select pg_temp.check_error(
  $$select public.submit_home_request((select id from ids where name = 'home'), pg_temp.day(10), pg_temp.day(12), 5,
    'Айжан', '+996555000005')$$,
  'homes_invalid_guests', '6) not more guests than the home takes');
select pg_temp.check_error(
  $$select public.submit_home_request((select id from ids where name = 'home'), pg_temp.day(29), pg_temp.day(31), 2,
    'Айжан', '+996555000005')$$,
  'homes_dates_busy', '6) a night the host marked busy');
select pg_temp.check_error(
  $$select public.submit_home_request((select id from ids where name = 'home'), pg_temp.day(10), pg_temp.day(12), 2,
    'Айжан', '12')$$,
  'homes_invalid_phone', '6) the phone is checked');
select pg_temp.owner();
update public.nomad_homes set season_months = (select array_agg(m::smallint) from generate_series(1, 12) m
  where m <> extract(month from pg_temp.day(100))) where id = (select id from ids where name = 'home');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check_error(
  $$select public.submit_home_request((select id from ids where name = 'home'), pg_temp.day(100), pg_temp.day(102), 2,
    'Айжан', '+996555000005')$$,
  'homes_out_of_season', '6) out of the home''s season');
select pg_temp.owner();
update public.nomad_homes set season_months = '{1,2,3,4,5,6,7,8,9,10,11,12}' where id = (select id from ids where name = 'home');

select pg_temp.act_as(pg_temp.u(5));
insert into ids select 'req', public.submit_home_request((select id from ids where name = 'home'),
  pg_temp.day(10), pg_temp.day(13), 3, 'Айжан', '+996555000005', 'Приедем на машине', 'en');
select pg_temp.check_error(
  $$select public.submit_home_request((select id from ids where name = 'home'), pg_temp.day(40), pg_temp.day(42), 2,
    'Айжан', '+996555000005')$$,
  'homes_request_duplicate', '6) one open request a home');
select pg_temp.owner();
select pg_temp.check(
  (select nights = 3 and total = 15000 and price_night = 5000 and status = 'new' and lang = 'en'
   from public.nomad_home_requests where id = (select id from ids where name = 'req')),
  '6) three nights × 5 000 сом = 15 000');
select pg_temp.check(
  exists (select 1 from public.telegram_shop_notifications n
          where n.kind = 'home_request_new' and n.user_id = pg_temp.u(3) and n.data ->> 'phone' = '+996555000005'),
  '6) the host hears of the request in Telegram, with the phone');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(
  (select j -> 0 ->> 'status' = 'new' and j -> 0 -> 'contacts' = 'null'::jsonb and (j -> 0 ->> 'can_cancel')::boolean
   from public.my_home_requests('ru') j),
  '6) the traveller sees the request, no contacts yet');

-- ====================================================================
-- 7) The host answers
-- ====================================================================
select pg_temp.act_as(pg_temp.u(6));
insert into ids select 'req6', public.submit_home_request((select id from ids where name = 'home'),
  pg_temp.day(11), pg_temp.day(14), 2, 'Эрмек', '+996555000006');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select jsonb_array_length(public.host_home_requests('new')) = 2), '7) the host sees both requests');
select pg_temp.check_error(
  $$select public.host_answer_home_request((select id from ids where name = 'req'), 'rejected')$$,
  'homes_message_required', '7) a refusal needs a message');
select public.host_answer_home_request((select id from ids where name = 'req'), 'accepted', 'Ждём!');
select pg_temp.check_error(
  $$select public.host_answer_home_request((select id from ids where name = 'req6'), 'accepted')$$,
  'homes_dates_busy', '7) an overlapping request cannot be accepted too');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(
  (select j -> 0 ->> 'status' = 'accepted' and j #>> '{0,contacts,address}' like 'Сон-Куль, северный берег%'
     and j #>> '{0,contacts,whatsapp}' = '996555000333' and j #>> '{0,home,title}' = 'Юрта у воды на Сон-Куле'
   from public.my_home_requests('ru') j),
  '7) accepted: the traveller sees the address and the host''s WhatsApp');
select pg_temp.check_error(
  $$select public.submit_home_review((select id from ids where name = 'req'), 5, null)$$,
  'homes_review_not_yet', '7) no review before the stay');
select pg_temp.owner();
select pg_temp.check(
  (select n.lang = 'en' and n.data ->> 'status' = 'accepted' and n.data ->> 'address' like 'Сон-Куль%'
   from public.telegram_shop_notifications n where n.kind = 'home_request_status' and n.user_id = pg_temp.u(5)),
  '7) the traveller hears it in Telegram in the language of the request, with the address');
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check(
  (select j -> 'busy_days' @> to_jsonb(array[pg_temp.day(10), pg_temp.day(11), pg_temp.day(12), pg_temp.day(30)])
     and not (j -> 'busy_days' @> to_jsonb(array[pg_temp.day(13)]))
   from public.get_nomad_home('yurta-na-beregu-son-kulya', 'ru') j),
  '7) the page shows the accepted nights and the marked ones as busy, the day of departure free');
select pg_temp.check_error(
  $$select public.submit_home_request((select id from ids where name = 'home'), pg_temp.day(12), pg_temp.day(14), 2,
    'Прохожий', '+996555000007')$$,
  'homes_dates_busy', '7) nobody else asks for the accepted nights');
insert into ids select 'req7', public.submit_home_request((select id from ids where name = 'home'),
  pg_temp.day(13), pg_temp.day(15), 2, 'Прохожий', '+996555000007');

-- The traveller cancels a new request; the host hears it.
select pg_temp.act_as(pg_temp.u(6));
select public.cancel_home_request((select id from ids where name = 'req6'));
select pg_temp.check_error(
  $$select public.cancel_home_request((select id from ids where name = 'req6'))$$,
  'homes_request_transition', '7) cancelled once');
select pg_temp.owner();
select pg_temp.check(
  (select status = 'cancelled' and cancelled_by = 'guest' from public.nomad_home_requests
   where id = (select id from ids where name = 'req6'))
    and exists (select 1 from public.telegram_shop_notifications n
                where n.kind = 'home_request_cancelled' and n.user_id = pg_temp.u(3)),
  '7) cancelled by the guest, the host hears it');

-- ====================================================================
-- 8) Reviews
-- ====================================================================
select pg_temp.owner();
update public.nomad_home_requests set check_in = pg_temp.day(-5), check_out = pg_temp.day(-2)
where id = (select id from ids where name = 'req');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check_error(
  $$select public.submit_home_review((select id from ids where name = 'req'), 5, null)$$,
  'homes_request_not_found', '8) only the traveller of the request reviews');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check_error(
  $$select public.submit_home_review((select id from ids where name = 'req'), 5, 'коротко')$$,
  'homes_review_invalid_text', '8) a text needs 20 characters');
insert into ids select 'rev', public.submit_home_review((select id from ids where name = 'req'), 4,
  'Тихо, тепло, хозяйка печёт лепёшки каждое утро', 'ru');
select pg_temp.check_error(
  $$select public.submit_home_review((select id from ids where name = 'req'), 5, null)$$,
  'homes_review_duplicate', '8) one review a request');
select public.update_home_review((select id from ids where name = 'rev'), 5, 'Тихо, тепло, хозяйка печёт лепёшки каждое утро!');
select pg_temp.owner();
select pg_temp.check(
  (select rating_avg = 5.0 and rating_count = 1 from public.nomad_homes where id = (select id from ids where name = 'home')),
  '8) the rating follows the review');
select pg_temp.check(
  exists (select 1 from public.telegram_shop_notifications n where n.kind = 'home_review_new' and n.user_id = pg_temp.u(3)),
  '8) the host hears of the review');
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check(
  (select j #>> '{reviews,0,author}' = 'Айжан' and (j #>> '{reviews,0,rating}')::integer = 5
   from public.get_nomad_home('yurta-na-beregu-son-kulya', 'ru') j),
  '8) the page shows the review with the first name only');
select public.report_home_review((select id from ids where name = 'rev'), 'spam');
select pg_temp.check_error(
  $$select public.report_home_review((select id from ids where name = 'rev'), 'spam')$$,
  'homes_report_duplicate', '8) one report a person');
select pg_temp.act_as(pg_temp.u(3));
select public.host_reply_home_review((select id from ids where name = 'rev'), 'Спасибо, приезжайте ещё!');
select pg_temp.check_error(
  $$select public.host_reply_home_review((select id from ids where name = 'rev'), 'Ещё раз спасибо')$$,
  'homes_reply_exists', '8) the host answers once');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select (public.staff_home_counts() ->> 'reports')::integer = 1), '8) the staff count the report');
select public.staff_set_home_review_hidden((select id from ids where name = 'rev'), true, 'проверка');
select pg_temp.owner();
select pg_temp.check(
  (select rating_count = 0 and rating_avg = 0 from public.nomad_homes where id = (select id from ids where name = 'home'))
    and not exists (select 1 from public.nomad_home_review_reports where status = 'new'),
  '8) a hidden review leaves the rating, its reports are closed');

-- ====================================================================
-- 9) Deleting a home, deleting accounts
-- ====================================================================
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error(
  $$select public.host_delete_home((select id from ids where name = 'home'))$$,
  'homes_has_requests', '9) a home with requests is only hidden');
select public.host_set_home_active((select id from ids where name = 'home'), false);
select public.host_save_home((select id from ids where name = 'home2'), (select f || jsonb_build_object('photos',
  jsonb_build_array(pg_temp.url(pg_temp.u(3) || '/p4.jpg'), pg_temp.url(pg_temp.u(3) || '/p1.jpg'))) from form));
select public.host_delete_home((select id from ids where name = 'home2'));
select pg_temp.owner();
select pg_temp.check(
  not exists (select 1 from public.nomad_homes where id = (select id from ids where name = 'home2'))
    and exists (select 1 from public.storage_purge where bucket = 'nomad-homes' and path = pg_temp.u(3) || '/p4.jpg')
    and not exists (select 1 from public.storage_purge where bucket = 'nomad-homes' and path = pg_temp.u(3) || '/p1.jpg'),
  '9) a deleted home''s photo goes, one another home carries stays');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(
  (select (j ->> 'total')::integer = 0 from public.get_nomad_homes('ru') j), '9) a hidden home is off the list');

-- The passer-by's request is new: neither the host nor the passer-by can go.
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error($$select public.delete_own_account()$$, 'host_open_home_requests',
  '9) a host with a new request stays');
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check_error($$select public.delete_own_account()$$, 'home_open_requests',
  '9) a traveller with a new request stays');

-- The traveller after the stay goes; the request stays without the person.
select pg_temp.act_as(pg_temp.u(5));
select public.delete_own_account();
select pg_temp.owner();
select pg_temp.check(
  (select user_id is null and name = 'Аккаунт удалён' and phone = '' and comment is null and status = 'accepted'
   from public.nomad_home_requests where id = (select id from ids where name = 'req'))
    and exists (select 1 from public.nomad_home_reviews where id = (select id from ids where name = 'rev') and user_id is null),
  '9) the closed request and the review stay without the person');

-- The host closes the open request and goes: the homes go, the files are queued.
select pg_temp.act_as(pg_temp.u(3));
select public.host_answer_home_request((select id from ids where name = 'req7'), 'rejected', 'Мы закрыты в эти дни');
select public.delete_own_account();
select pg_temp.owner();
select pg_temp.check(
  not exists (select 1 from public.nomad_homes where organizer_id = '6d000000-0000-4000-8000-000000000003')
    and not exists (select 1 from public.nomad_home_applications where user_id = pg_temp.u(3))
    and (select count(*) from public.storage_purge where bucket = 'nomad-homes' and path like pg_temp.u(3) || '/%') = 6,
  '9) the host''s homes and application go, every file of the account is queued');

rollback;
