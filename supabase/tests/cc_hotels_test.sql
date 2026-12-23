-- Tests for «Отели» — supabase/migrations/20261223040000_cc_hotels.sql
-- (docs/hotels-plan.md, О2). Two sessions at once: cc_hotels_race_test.sql.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_hotels_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».
-- «Today» of the section is public._hotel_today(): the test replaces it and moves
-- the day with pg_temp.today('2031-12-01').

begin;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if _ok is distinct from true then
    raise exception 'FAIL: %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.eq(_got anyelement, _want anyelement, _name text) returns void language plpgsql as $$
begin
  if _got is distinct from _want then
    raise exception 'FAIL: % — got «%», expected «%»', _name, _got, _want;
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

-- …1 an admin, …2 a moderator, …3 the host Бакыт, …4 the host Нурлан, …5–…7
-- travellers, …8 one with an unconfirmed e-mail, …9 a host who gets blocked,
-- …10 a moderator who leaves, …11 and …12 for deleting accounts.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7a000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.url(_path text) returns text language sql immutable as $$
  select 'https://test.supabase.co/storage/v1/object/public/hotels/' || _path $$;
create function pg_temp.photos(_n integer, _from integer, _to integer) returns jsonb language sql immutable as $$
  select jsonb_agg(pg_temp.url(pg_temp.u(_n) || '/p' || i || '.jpg') order by i) from generate_series(_from, _to) i $$;

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated, anon;
create function pg_temp.id(_name text) returns uuid language sql stable as $$ select id from ids where name = _name $$;
create function pg_temp.keep(_name text, _id uuid) returns void language sql as $$
  insert into ids values (_name, _id) on conflict (name) do update set id = excluded.id $$;

-- The forms, as the site sends them.
create function pg_temp.hotel(_over jsonb default '{}') returns jsonb language sql stable as $$
  select jsonb_build_object('kind', 'yurts', 'title', 'Юрты «Айгүл»', 'description',
    'Юрты на берегу Сон-Куля. Завтрак готовим сами, до озера три минуты пешком.',
    'region_id', '7b000000-0000-4000-8000-000000000001', 'location_id', '7c000000-0000-4000-8000-000000000001',
    'place', 'Сон-Куль, южный берег', 'address', 'Жайлоо Батай-Арал, третья стоянка', 'lat', '41.81234', 'lng', '75.12678',
    'whatsapp', '+996 555 000 777', 'photos', pg_temp.photos(3, 1, 3), 'amenities', '["bonfire", "parking"]'::jsonb)
    || _over $$;
create function pg_temp.unit(_over jsonb default '{}') returns jsonb language sql stable as $$
  select jsonb_build_object('kind', 'room', 'title', 'Двухместный номер', 'quantity', 10, 'max_guests', 2,
    'price', 3000) || _over $$;

delete from public.telegram_shop_notifications;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'ho-' || n || '@test.kg',
  jsonb_build_object('name', (array['Админ', 'Модератор', 'Бакыт Асанов', 'Нурлан', 'Айжан Тестова', 'Эрмек',
    'Прохожий', 'Без почты', 'Блок', 'Уходящий модератор', 'Гость уходит', 'Владелец уходит'])[n]),
  case when n <> 8 then now() end
from generate_series(1, 12) n;
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id in (pg_temp.u(2), pg_temp.u(10));
update public.profiles set username = 'aigul_yurts' where id = pg_temp.u(3);
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
select pg_temp.u(n), 780000 + n, 780000 + n, true from unnest(array[1, 3, 5, 6]) n;

insert into public.regions (id, name_ru, name_en, slug, names) values
  ('7b000000-0000-4000-8000-000000000001', 'Нарын (тест)', 'Naryn (test)', 'ho-test-naryn', '{"ky": "Нарын (тест)"}'),
  ('7b000000-0000-4000-8000-000000000002', 'Ош (тест)', 'Osh (test)', 'ho-test-osh', '{}');
insert into public.locations (id, region_id, slug, name_ru, name_en, lat, lng) values
  ('7c000000-0000-4000-8000-000000000001', '7b000000-0000-4000-8000-000000000001', 'ho-son-kul', 'Сон-Куль',
    'Son-Kul', 41.83333, 75.16667),
  ('7c000000-0000-4000-8000-000000000002', '7b000000-0000-4000-8000-000000000002', 'ho-osh-bazaar',
    'Ошский базар', 'Osh bazaar', null, null);

insert into storage.objects (bucket_id, name, metadata)
select 'hotels', pg_temp.u(u) || '/p' || n || '.jpg', '{"mimetype": "image/jpeg", "size": 120000}'
from unnest(array[2, 3, 4, 9, 10, 12]) u, generate_series(1, 8) n;
insert into storage.objects (bucket_id, name, metadata) values
  ('hotels', pg_temp.u(3) || '/big.png', '{"mimetype": "image/png", "size": 20000000}'),
  ('hotels', pg_temp.u(3) || '/doc.jpg', '{"mimetype": "application/pdf", "size": 1000}');

-- ====================================================================
-- 0) «Today» is Bishkek's, whatever the session's time zone is
-- ====================================================================
do $$
declare
  _want date := (now() at time zone 'Asia/Bishkek')::date;
  _zone text;
begin
  -- 25 hours apart: at any moment one of them has another date.
  foreach _zone in array array['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'UTC'] loop
    perform set_config('timezone', _zone, true);
    perform pg_temp.eq(public._hotel_today(), _want, '0) today in ' || _zone || ' is the day in Bishkek');
  end loop;
end $$;
select pg_temp.check(not exists (
  select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ 'hotel'
    and p.prosrc ~* 'current_date|now\(\)::date'), '0) no function of the section counts days by itself');

create or replace function public._hotel_today() returns date language sql stable as $$
  select current_setting('test.today')::date $$;
create function pg_temp.today(_day date) returns void language sql as $$
  select set_config('test.today', _day::text, true) $$;
grant execute on all functions in schema pg_temp to public;
select pg_temp.today('2031-12-01');

-- ====================================================================
-- 1) The flag is off: closed to everyone, the staff fills the section
-- ====================================================================
select pg_temp.eq((select audience from public.site_flags where key = 'hotels'), 'off', '1) the flag hotels is off');
select pg_temp.act_as(null, 'anon');
select pg_temp.eq(public.get_hotels(), '{"open": false, "total": 0, "items": [], "dates": null}'::jsonb,
  '1) a visitor gets no hotels');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.eq((public.my_hotel_state() ->> 'open')::boolean, false, '1) the section is not open to a traveller');
select pg_temp.check_error($$select public.submit_hotel_application('{}')$$, 'hotels_closed', '1) no applications');
select pg_temp.check_error(
  $$select public.submit_hotel_request(gen_random_uuid(), '2031-12-10', '2031-12-11', 1, 1, 1, 'А', '0555000111')$$,
  'hotels_closed', '1) no requests');
select pg_temp.check_error($$select public.host_hotels()$$, 'hotels_closed', '1) no cabinet');
select pg_temp.check_error($$select public.host_save_hotel(null, '{}')$$, 'hotels_closed', '1) a host adds nothing');
select pg_temp.check_error($$select public.host_hotel(gen_random_uuid())$$, 'hotels_closed', '1) a host opens nothing');
select pg_temp.check_error($$select public.staff_hotels()$$, 'moderator_only', '1) staff functions are for the staff');

select pg_temp.act_as(pg_temp.u(2));
select pg_temp.eq(public.staff_hotel_counts(), '{"applications": 0, "hotels": 0, "requests": 0, "reports": 0}'::jsonb,
  '1) the staff has its counters');
select pg_temp.keep('host_staff', public.staff_save_hotel_host(jsonb_build_object('name', 'Кемпинг «Ала-Арча»',
  'whatsapp', '0555 000 888', 'region_id', '7b000000-0000-4000-8000-000000000001')));
select pg_temp.check_error($$select public.host_save_hotel(null, pg_temp.hotel())$$, 'hotels_host_required',
  '1) the staff says whose hotel it adds');
select pg_temp.keep('camp', (public.host_save_hotel(null, pg_temp.hotel(jsonb_build_object('kind', 'campsite',
  'title', 'Кемпинг «Ала-Арча»', 'photos', pg_temp.photos(2, 1, 4), 'location_id', null, 'whatsapp', '',
  'address', 'Ала-Арча, 12-й км')), pg_temp.id('host_staff')) ->> 'id')::uuid);
select pg_temp.keep('pitch', (public.host_save_hotel_unit(pg_temp.id('camp'), null, pg_temp.unit(jsonb_build_object(
  'kind', 'pitch', 'title', 'Место под палатку', 'quantity', 20, 'max_guests', 4, 'price', 300, 'price_basis',
  'person'))) ->> 'id')::uuid);
select public.host_submit_hotel(pg_temp.id('camp'));
select public.staff_review_hotel(pg_temp.id('camp'), true);
select pg_temp.eq((select jsonb_agg(x ->> 'status') from jsonb_array_elements(public.host_hotels(pg_temp.id('host_staff'))) x),
  '["published"]'::jsonb, '1) the staff published a hotel for a host without an account');
select pg_temp.check(public.get_hotel('kemping-ala-archa') ->> 'preview' = 'true', '1) the staff sees its page before the start');
select pg_temp.owner();
select pg_temp.eq((select array_agg(l.action order by l.action) from public.admin_audit_log l where l.admin_id = pg_temp.u(2)
    and l.action like 'hotels.%'),
  array['hotels.host.create', 'hotels.hotel.approve', 'hotels.hotel.create', 'hotels.hotel.submit', 'hotels.unit.create'],
  '1) what the staff did for the host is in the log');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(public.get_hotel('kemping-ala-archa') is null, '1) a visitor does not see it yet');
select pg_temp.eq(public.hotel_unit_calendar(pg_temp.id('pitch'), '2031-12-10', '2031-12-11'), '[]'::jsonb,
  '1) … nor its calendar');

select pg_temp.owner();
update public.site_flags set audience = 'staff' where key = 'hotels';
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.eq((public.get_hotels() ->> 'open')::boolean, false, '1) «staff» is not for travellers');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.eq((public.get_hotels() ->> 'total')::integer, 1, '1) «staff» is for the staff');
select pg_temp.owner();
update public.site_flags set audience = 'all' where key = 'hotels';

-- ====================================================================
-- 2) «Отельный бизнес»: an application and a host
-- ====================================================================
create function pg_temp.application(_n integer, _over jsonb default '{}') returns jsonb language sql stable as $$
  select jsonb_build_object('name', 'Юрты «Айгүл»', 'kind', 'yurts', 'region_id', '7b000000-0000-4000-8000-000000000001',
    'place', 'Сон-Куль', 'about', 'Шесть юрт на южном берегу, кормим завтраком и ужином.', 'whatsapp', '0555 000 333',
    'photos', pg_temp.photos(_n, 1, 2), 'lang', 'ky') || _over $$;

select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error($$select public.host_hotels()$$, 'hotels_host_only', '2) no cabinet before the approval');
select pg_temp.check_error(format('select public.submit_hotel_application(pg_temp.application(3, %L))', o), c, '2) ' || c)
from (values
  ('{"name": "А"}', 'hotels_invalid_name'),
  ('{"kind": "castle"}', 'hotels_invalid_kind'),
  ('{"region_id": "7b000000-0000-4000-8000-0000000000ff"}', 'hotels_invalid_region'),
  ('{"region_id": "Нарын"}', 'hotels_invalid_region'),
  ('{"place": ""}', 'hotels_invalid_place'),
  ('{"about": "Коротко"}', 'hotels_invalid_about'),
  ('{"whatsapp": "123"}', 'hotels_invalid_whatsapp'),
  ('{"photos": []}', 'hotels_invalid_photos'),
  ('{"photos": ["https://example.com/a.jpg"]}', 'hotels_invalid_photo')) v (o, c);
select pg_temp.check_error(
  $$select public.submit_hotel_application(pg_temp.application(4))$$, 'hotels_invalid_photo', '2) photos of another person');
select pg_temp.check_error(format('select public.submit_hotel_application(pg_temp.application(3, %L))',
    jsonb_build_object('photos', jsonb_build_array(pg_temp.url(pg_temp.u(3) || '/' || f)))), 'hotels_invalid_photo', '2) ' || f)
from unnest(array['big.png', 'doc.jpg', 'missing.jpg']) f;
select pg_temp.keep('app', public.submit_hotel_application(pg_temp.application(3)));
select pg_temp.check_error($$select public.submit_hotel_application(pg_temp.application(3))$$, 'hotels_application_open',
  '2) one application at a time');
select pg_temp.eq(public.my_hotel_state() #>> '{application,status}', 'new', '2) the applicant sees it');

select pg_temp.owner();
select pg_temp.eq((select array_agg(n.user_id) from public.telegram_shop_notifications n where n.kind = 'hotel_application_new'),
  array[pg_temp.u(1)], '2) the staff with Telegram hears about it');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.eq(public.staff_hotel_applications('new') #>> '{0,account}', '@aigul_yurts', '2) the staff sees whose it is');
select pg_temp.check_error($$select public.staff_review_hotel_application(pg_temp.id('app'), false)$$, 'hotels_reason_required',
  '2) a rejection has a reason');
select public.staff_review_hotel_application(pg_temp.id('app'), false, 'Добавьте фото юрт внутри');
select pg_temp.check_error($$select public.staff_review_hotel_application(pg_temp.id('app'), true)$$,
  'hotels_application_transition', '2) once');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.eq(public.my_hotel_state() #>> '{application,reject_reason}', 'Добавьте фото юрт внутри', '2) the reason is shown');
select pg_temp.keep('app', public.submit_hotel_application(pg_temp.application(3)));
select pg_temp.act_as(pg_temp.u(2));
select public.staff_review_hotel_application(pg_temp.id('app'), true);
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check((s ->> 'is_host')::boolean and s #>> '{host,whatsapp}' = '996555000333' and s #>> '{host,requests_new}' = '0',
  '2) approved: the host has a cabinet') from (select public.my_hotel_state() s) x;
select pg_temp.check_error($$select public.submit_hotel_application(pg_temp.application(3))$$, 'hotels_host_exists',
  '2) a host applies no more');
select public.host_save_hotel_host(jsonb_build_object('name', 'Айгүл и Бакыт', 'whatsapp', '0555 000 334',
  'region_id', '7b000000-0000-4000-8000-000000000001'));
select pg_temp.owner();
select pg_temp.keep('host', (select s.id from public.hotel_hosts s where s.user_id = pg_temp.u(3) and s.name = 'Айгүл и Бакыт'));
select pg_temp.eq((select array_agg(n.lang || ' ' || (n.data ->> 'approved') order by n.created_at, n.data ->> 'approved')
    from public.telegram_shop_notifications n where n.kind = 'hotel_application_result' and n.user_id = pg_temp.u(3)),
  array['ky false', 'ky true'], '2) the applicant hears both answers in their language');

-- The staff gives an account its host, too.
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error($$select public.staff_save_hotel_host('{"name": "Нурлан", "whatsapp": "0555000444",
  "region_id": "7b000000-0000-4000-8000-000000000001", "account": "nobody"}')$$, 'hotels_account_not_found', '2) an unknown account');
select pg_temp.check_error($$select public.staff_save_hotel_host('{"name": "Нурлан", "whatsapp": "0555000444",
  "region_id": "7b000000-0000-4000-8000-000000000001", "account": "@aigul_yurts"}')$$, 'hotels_account_taken', '2) a taken account');
select pg_temp.keep('host4', public.staff_save_hotel_host('{"name": "Нурлан", "whatsapp": "0555000444",
  "region_id": "7b000000-0000-4000-8000-000000000001", "account": "HO-4@test.kg"}'));
select public.staff_save_hotel_host(jsonb_build_object('id', pg_temp.id('host4'), 'name', 'Нурлан-ата', 'whatsapp', '0555000444',
  'region_id', '7b000000-0000-4000-8000-000000000001'));
select pg_temp.eq(jsonb_path_query_array(public.staff_hotel_hosts('996555000444'), '$[*].user_id'),
  jsonb_build_array(pg_temp.u(4)), '2) an edit without «account» keeps the account; the search finds by WhatsApp');

-- ====================================================================
-- 3) A hotel and its units: draft, review, edits
-- ====================================================================
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error(format('select public.host_save_hotel(null, pg_temp.hotel(%L))', o), c, '3) ' || c)
from (values
  ('{"kind": "castle"}', 'hotels_invalid_kind'),
  ('{"title": "Ю"}', 'hotels_invalid_title'),
  ('{"title_ky": "Ю"}', 'hotels_invalid_title'),
  ('{"region_id": null}', 'hotels_invalid_region'),
  ('{"location_id": "7c000000-0000-4000-8000-000000000002"}', 'hotels_invalid_location'),
  ('{"lat": "141.2"}', 'hotels_invalid_point'),
  ('{"lng": ""}', 'hotels_invalid_point'),
  ('{"whatsapp": "12"}', 'hotels_invalid_whatsapp'),
  ('{"amenities": ["casino"]}', 'hotels_invalid_amenities'),
  ('{"check_in_time": "вечером"}', 'hotels_invalid_times'),
  ('{"season_months": []}', 'hotels_invalid_season'),
  ('{"season_months": [13]}', 'hotels_invalid_season'),
  ('{"photos": ["https://example.com/a.jpg"]}', 'hotels_invalid_photo')) v (o, c);
select pg_temp.check_error(
  $$select public.host_save_hotel(null, pg_temp.hotel(), pg_temp.id('host4'))$$, 'hotels_host_not_found',
  '3) a host adds hotels only to themselves');
select pg_temp.keep('hotel', (public.host_save_hotel(null, pg_temp.hotel()) ->> 'id')::uuid);
select pg_temp.eq(public.host_save_hotel(null, pg_temp.hotel()) ->> 'slug', 'yurty-aigul-2', '3) the same title gets the next address');
select public.host_delete_hotel((select (x ->> 'id')::uuid from jsonb_array_elements(public.host_hotels()) x
  where x ->> 'slug' = 'yurty-aigul-2'));
select pg_temp.check_error($$select public.host_submit_hotel(pg_temp.id('hotel'))$$, 'hotels_units_required',
  '3) no review without a unit');

select pg_temp.check_error(format('select public.host_save_hotel_unit(pg_temp.id(%L), null, pg_temp.unit(%L))', 'hotel', o), c, '3) unit: ' || c)
from (values
  ('{"kind": "castle"}', 'hotels_invalid_unit_kind'),
  ('{"title": ""}', 'hotels_invalid_title'),
  ('{"quantity": 0}', 'hotels_invalid_numbers'),
  ('{"quantity": 201}', 'hotels_invalid_numbers'),
  ('{"max_guests": 31}', 'hotels_invalid_numbers'),
  ('{"min_nights": 31}', 'hotels_invalid_numbers'),
  ('{"price": 49}', 'hotels_invalid_price'),
  ('{"price": 1000001}', 'hotels_invalid_price'),
  ('{"price": "много"}', 'hotels_invalid_price'),
  ('{"price_basis": "week"}', 'hotels_invalid_data'),
  ('{"meals": "banquet"}', 'hotels_invalid_data'),
  ('{"amenities": ["casino"]}', 'hotels_invalid_amenities')) v (o, c);
select pg_temp.keep('room', (public.host_save_hotel_unit(pg_temp.id('hotel'), null, pg_temp.unit()) ->> 'id')::uuid);
select pg_temp.keep('yurt', (public.host_save_hotel_unit(pg_temp.id('hotel'), null, pg_temp.unit(jsonb_build_object(
  'kind', 'yurt', 'title', 'Юрта', 'title_en', 'Yurt', 'quantity', 6, 'max_guests', 5, 'price', 1500, 'price_basis', 'person',
  'meals', 'half_board', 'photos', pg_temp.photos(3, 4, 5)))) ->> 'id')::uuid);
select pg_temp.eq(jsonb_path_query_array(public.host_hotel(pg_temp.id('hotel')), '$.units[*].title'),
  '["Двухместный номер", "Юрта"]'::jsonb, '3) units keep their order');
select public.host_save_hotel(pg_temp.id('hotel'), pg_temp.hotel(jsonb_build_object('photos', pg_temp.photos(3, 1, 2))));
select pg_temp.check_error($$select public.host_submit_hotel(pg_temp.id('hotel'))$$, 'hotels_photos_required', '3) three photos');
select public.host_save_hotel(pg_temp.id('hotel'), pg_temp.hotel('{"description": "Коротко"}'));
select pg_temp.check_error($$select public.host_submit_hotel(pg_temp.id('hotel'))$$, 'hotels_description_required', '3) a description');
select public.host_save_hotel(pg_temp.id('hotel'), pg_temp.hotel());
select pg_temp.check_error($$select public.host_set_hotel_active(pg_temp.id('hotel'), true)$$, 'hotels_not_published',
  '3) a draft cannot be shown');
select pg_temp.check((public.get_hotel('yurty-aigul') ->> 'preview')::boolean, '3) the host sees the page of a draft');
select public.host_submit_hotel(pg_temp.id('hotel'));
select pg_temp.check_error($$select public.host_submit_hotel(pg_temp.id('hotel'))$$, 'hotels_transition', '3) once');
select pg_temp.check(public.host_unit_calendar(pg_temp.id('room'), '2031-12-10', '2031-12-10')
  = '[{"day": "2031-12-10", "quantity": 10, "blocked": 0, "booked": 0, "free": 10, "price": 3000, "in_season": true}]'::jsonb,
  '3) a hotel that is not published has a calendar, too');

-- Another host and a traveller cannot touch it.
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error(q, c, '3) another host: ' || c || ' — ' || left(q, 48)) from (values
  ($$select public.host_hotel(pg_temp.id('hotel'))$$, 'hotels_not_found'),
  ($$select public.host_save_hotel(pg_temp.id('hotel'), pg_temp.hotel())$$, 'hotels_not_found'),
  ($$select public.host_submit_hotel(pg_temp.id('hotel'))$$, 'hotels_not_found'),
  ($$select public.host_set_hotel_active(pg_temp.id('hotel'), true)$$, 'hotels_not_found'),
  ($$select public.host_delete_hotel(pg_temp.id('hotel'))$$, 'hotels_not_found'),
  ($$select public.host_save_hotel_unit(pg_temp.id('hotel'), null, pg_temp.unit())$$, 'hotels_not_found'),
  ($$select public.host_save_hotel_unit(null, pg_temp.id('room'), pg_temp.unit())$$, 'hotels_not_found'),
  ($$select public.host_delete_hotel_unit(pg_temp.id('room'))$$, 'hotels_unit_not_found'),
  ($$select public.host_save_unit_price(pg_temp.id('room'), null, '2031-12-10', '2031-12-11', 500)$$, 'hotels_unit_not_found'),
  ($$select public.host_unit_calendar(pg_temp.id('room'), '2031-12-10', '2031-12-11')$$, 'hotels_unit_not_found'),
  ($$select public.host_set_unit_blocks(pg_temp.id('room'), array['2031-12-10'::date], 1)$$, 'hotels_unit_not_found')) v (q, c);
select pg_temp.check(public.get_hotel('yurty-aigul') is null, '3) … nor see its draft');
select pg_temp.check_error($$select * from public.hotels$$, 'permission denied', '3) tables are closed');

select pg_temp.act_as(pg_temp.u(2));
select pg_temp.eq(jsonb_path_query_array(public.staff_hotels(), '$[*].slug'), '["yurty-aigul"]'::jsonb, '3) the queue of the staff');
select pg_temp.check_error($$select public.staff_review_hotel(pg_temp.id('hotel'), true, null, '2020-01-01')$$, 'hotels_changed',
  '3) the host changed it meanwhile');
select public.staff_review_hotel(pg_temp.id('hotel'), false, 'Нужны фото внутри');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.eq(public.host_hotels() #>> '{0,reject_reason}', 'Нужны фото внутри', '3) the reason is shown');
select public.host_submit_hotel(pg_temp.id('hotel'));
select pg_temp.act_as(pg_temp.u(2));
select public.staff_review_hotel(pg_temp.id('hotel'), true, null,
  (public.staff_hotels() #>> '{0,updated_at}')::timestamptz);
select pg_temp.act_as(null, 'anon');
select pg_temp.eq(jsonb_path_query_array(public.get_hotels('ru', '7b000000-0000-4000-8000-000000000001', 'yurts'), '$.items[*].slug'),
  '["yurty-aigul"]'::jsonb, '3) approved: on the site');

-- A price is not a matter for the moderator, a text is.
select pg_temp.act_as(pg_temp.u(3));
select public.host_save_hotel_unit(null, pg_temp.id('room'), pg_temp.unit('{"price": 3100, "quantity": 11}'));
select public.host_save_hotel(pg_temp.id('hotel'), pg_temp.hotel('{"whatsapp": "0555 000 778"}'));
select pg_temp.eq((public.host_hotel(pg_temp.id('hotel')) ->> 'edited_after_review')::boolean, false, '3) a price needs no review');
select public.host_save_hotel_unit(null, pg_temp.id('room'), pg_temp.unit('{"title": "Номер с видом"}'));
select pg_temp.eq((public.host_hotel(pg_temp.id('hotel')) ->> 'edited_after_review')::boolean, true, '3) a title of a unit does');
select pg_temp.act_as(null, 'anon');
select pg_temp.eq(public.get_hotel('yurty-aigul') #>> '{units,0,title}', 'Номер с видом', '3) … and is on the site at once');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.eq(public.staff_hotel_counts() ->> 'hotels', '1', '3) … and in the queue');
select public.staff_review_hotel(pg_temp.id('hotel'), true);
select public.host_save_hotel_unit(null, pg_temp.id('room'), pg_temp.unit());
select pg_temp.eq(public.staff_hotel_counts() ->> 'hotels', '0', '3) an edit of the staff needs no review');
select pg_temp.owner();
select pg_temp.eq((select array_agg(x.v order by x.v) from (select (n.data ->> 'approved') || ' ' || (n.data ->> 'edit') as v
    from public.telegram_shop_notifications n where n.kind = 'hotel_reviewed' and n.user_id = pg_temp.u(3)) x),
  array['false false', 'true false', 'true true'], '3) the host hears every decision');
select pg_temp.eq((select count(*)::integer from public.telegram_shop_notifications n where n.kind = 'hotel_submitted'
    and n.data ->> 'hotel_id' = pg_temp.id('hotel')::text), 2, '3) the staff hears every submission');

-- ====================================================================
-- 4) Special prices, the calendar, closed places
-- ====================================================================
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.keep('price', public.host_save_unit_price(pg_temp.id('room'), null, '2031-12-20', '2031-12-31', 5000));
select pg_temp.check_error(format('select public.host_save_unit_price(pg_temp.id(%L), null, %L, %L, 4000)', 'room', f, t),
  'hotels_price_overlap', '4) prices do not overlap: ' || f || ' – ' || t)
from (values ('2031-12-31', '2032-01-05'), ('2031-12-10', '2031-12-20'), ('2031-12-22', '2031-12-23')) v (f, t);
select pg_temp.check_error(format('select public.host_save_unit_price(pg_temp.id(%L), null, %L, %L, %s)', 'room', f, t, p), c, '4) ' || c)
from (values ('2032-01-05', '2032-01-04', 900, 'hotels_invalid_dates'), ('2031-10-01', '2031-11-30', 900, 'hotels_invalid_dates'),
  ('2032-01-05', '2032-01-06', 49, 'hotels_invalid_price')) v (f, t, p, c);
select pg_temp.eq(public.host_save_unit_price(pg_temp.id('room'), pg_temp.id('price'), '2031-12-20', '2031-12-31', 5000),
  pg_temp.id('price'), '4) a price may be saved over itself');
select public.host_delete_unit_price(public.host_save_unit_price(pg_temp.id('room'), null, '2032-01-01', '2032-01-01', 9000));
select pg_temp.check_error($$select public.host_delete_unit_price(gen_random_uuid())$$, 'hotels_unit_not_found', '4) a price deleted already');

select pg_temp.act_as(null, 'anon');
select pg_temp.eq(public.hotel_unit_calendar(pg_temp.id('room'), '2031-12-19', '2031-12-20'),
  '[{"day": "2031-12-19", "free": 10, "price": 3000}, {"day": "2031-12-20", "free": 10, "price": 5000}]'::jsonb,
  '4) the calendar of a visitor');
select pg_temp.eq(jsonb_path_query_array(public.hotel_unit_calendar(pg_temp.id('room'), '2031-11-28', '2031-12-02'), '$[*].day'),
  '["2031-12-01", "2031-12-02"]'::jsonb, '4) … without the past');
select pg_temp.eq(jsonb_array_length(public.hotel_unit_calendar(pg_temp.id('room'), '2031-12-01', '2032-03-09')), 100, '4) … 100 days');
select pg_temp.check_error($$select public.hotel_unit_calendar(pg_temp.id('room'), '2031-12-01', '2032-03-10')$$,
  'hotels_invalid_dates', '4) … and no more');

select pg_temp.act_as(pg_temp.u(2));
select public.host_set_unit_blocks(pg_temp.id('pitch'), array['2031-12-10', '2031-12-11']::date[], 5);
select pg_temp.act_as(null, 'anon');
select pg_temp.eq(jsonb_path_query_array(public.hotel_unit_calendar(pg_temp.id('pitch'), '2031-12-10', '2031-12-12'), '$[*].free'),
  '[15, 15, 20]'::jsonb, '4) 20 pitches, 5 are closed: 15 free');
select pg_temp.act_as(pg_temp.u(2));
select public.host_set_unit_blocks(pg_temp.id('pitch'), array['2031-12-11']::date[], 0);
select pg_temp.eq(jsonb_path_query_array(public.host_unit_calendar(pg_temp.id('pitch'), '2031-12-10', '2031-12-11'), '$[*].blocked'),
  '[5, 0]'::jsonb, '4) 0 opens them all');
select pg_temp.check_error(format('select public.host_set_unit_blocks(pg_temp.id(%L), %L::date[], %s)', 'pitch', d, q), c, '4) ' || c)
from (values ('{2031-11-30}', '1', 'hotels_invalid_days'), ('{}', '1', 'hotels_invalid_days'), ('{2031-12-15}', '21', 'hotels_invalid_quantity'),
  ('{2031-12-15}', '-1', 'hotels_invalid_quantity'), ('{2031-12-15}', 'null', 'hotels_invalid_quantity')) v (d, q, c);

-- ====================================================================
-- 5) A request: the numbers and what is refused
-- ====================================================================
create function pg_temp.ask(_unit text, _in date, _out date, _quantity integer, _guests integer, _total bigint) returns uuid
language sql as $$
  select public.submit_hotel_request(pg_temp.id(_unit), _in, _out, _quantity, _guests, _total, 'Айжан', '+996 555 111 222',
    'Приедем вечером', 'en') $$;

select pg_temp.act_as(null, 'anon');
select pg_temp.check_error($$select pg_temp.ask('room', '2031-12-18', '2031-12-22', 2, 3, 32000)$$, 'permission denied',
  '5) a visitor signs in first');
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check_error($$select pg_temp.ask('room', '2031-12-18', '2031-12-22', 2, 3, 32000)$$, 'email_not_confirmed',
  '5) the e-mail is confirmed');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error($$select pg_temp.ask('room', '2031-12-18', '2031-12-22', 2, 3, 32000)$$, 'hotels_own_hotel', '5) not one''s own');

select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check_error(format('select pg_temp.ask(%L, %L, %L, %s, %s, %s)', u, i, o, q, g, t), c, '5) ' || c || ' ' || w)
from (values
  ('room', '2031-12-01', '2031-12-03', 1, 1, 6000, 'hotels_invalid_dates', 'today is too late'),
  ('room', '2032-12-02', '2032-12-03', 1, 1, 3000, 'hotels_invalid_dates', 'more than a year ahead'),
  ('room', '2031-12-10', '2031-12-10', 1, 1, 3000, 'hotels_invalid_dates', 'no night'),
  ('room', '2031-12-10', '2032-01-10', 1, 1, 3000, 'hotels_too_long', '31 nights'),
  ('room', '2031-12-10', '2031-12-11', 0, 1, 3000, 'hotels_invalid_quantity', 'none'),
  ('room', '2031-12-10', '2031-12-11', 11, 11, 33000, 'hotels_invalid_quantity', 'more than there are'),
  ('room', '2031-12-10', '2031-12-11', 2, 5, 6000, 'hotels_invalid_guests', 'five in two rooms for two'),
  ('room', '2031-12-10', '2031-12-11', 1, 0, 3000, 'hotels_invalid_guests', 'nobody'),
  ('pitch', '2031-12-15', '2031-12-16', 20, 1, 300, 'hotels_invalid_quantity', 'one guest, 20 pitches'),
  ('pitch', '2031-12-10', '2031-12-11', 16, 16, 4800, 'hotels_dates_busy', '15 are free'),
  ('room', '2031-12-18', '2031-12-22', 2, 3, 24000, 'hotels_price_changed', 'the guest saw another price')) v (u, i, o, q, g, t, c, w);
do $$
declare _detail text;
begin
  perform pg_temp.ask('room', '2031-12-18', '2031-12-22', 2, 3, null);
exception when others then
  get stacked diagnostics _detail = pg_exception_detail;
  perform pg_temp.eq(_detail, '32000', '5) hotels_price_changed tells the new total');
end $$;
select pg_temp.check_error(format('select public.submit_hotel_request(pg_temp.id(%L), %L, %L, 1, 1, 3000, %L, %L, %L)', 'room',
    '2031-12-10', '2031-12-11', n, p, m), c, '5) ' || c)
from (values (' ', '0555000111', null, 'hotels_invalid_name'), ('А', '12', null, 'hotels_invalid_phone'),
  ('А', '0555000111', repeat('я', 501), 'hotels_comment_too_long')) v (n, p, m, c);

-- 3 000, from 20 to 31 December 5 000: 18, 19 — 3 000 each, 20, 21 — 5 000 each.
select pg_temp.keep('r_room', pg_temp.ask('room', '2031-12-18', '2031-12-22', 2, 3, 32000));
select pg_temp.keep('r_yurt', pg_temp.ask('yurt', '2031-12-10', '2031-12-12', 1, 3, 9000));
select pg_temp.check_error($$select pg_temp.ask('room', '2031-12-26', '2031-12-27', 1, 1, 5000)$$, 'hotels_request_duplicate',
  '5) one open request per unit');
select pg_temp.owner();
select pg_temp.eq((select row(r.total, r.night_prices, r.nights)::text from public.hotel_requests r where r.id = pg_temp.id('r_room')),
  '(32000,"{3000,3000,5000,5000}",4)', '5) two rooms from 18 to 22 December: 32 000');
select pg_temp.eq((select row(r.total, r.price_basis, r.meals)::text from public.hotel_requests r where r.id = pg_temp.id('r_yurt')),
  '(9000,person,half_board)', '5) 1 500 a person, three guests, two nights: 9 000');
select pg_temp.eq((select n.data ->> 'phone' from public.telegram_shop_notifications n where n.kind = 'hotel_request_new'
    and n.user_id = pg_temp.u(3) and n.data ->> 'request_id' = pg_temp.id('r_room')::text), '+996 555 111 222', '5) the host hears about it');

select pg_temp.act_as(pg_temp.u(3));
select public.host_save_hotel_unit(null, pg_temp.id('room'), pg_temp.unit('{"price": 7000}'));
select pg_temp.eq((select (x ->> 'total')::integer from jsonb_array_elements(public.host_hotel_requests('new')) x
  where (x ->> 'id')::uuid = pg_temp.id('r_room')), 32000, '5) a new price does not touch a request');
select public.host_save_hotel_unit(null, pg_temp.id('room'), pg_temp.unit());

-- Before the approval nobody learns where exactly it is.
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(j::text !~ 'Батай-Арал|996555|41\.81|75\.12|address|whatsapp', '5) the page has no address, WhatsApp or exact point: ' || w)
from (select public.get_hotel('yurty-aigul') j, 'a guest' w union all select public.my_hotel_requests() #> '{0,hotel}', 'the card') x;
select pg_temp.eq(public.get_hotel('yurty-aigul') -> 'point', '{"lat": 41.83333, "lng": 75.16667}'::jsonb, '5) the point is that of the place');
select pg_temp.eq(public.get_hotel('kemping-ala-archa') -> 'point', '{"lat": 41.81, "lng": 75.13}'::jsonb, '5) … or two digits of its own');
select pg_temp.check(public.my_hotel_requests() #> '{0,contacts}' = 'null'::jsonb, '5) no contacts until the host accepts');

-- A hotel of the staff: the staff answers for the host.
select pg_temp.keep('r_camp', pg_temp.ask('pitch', '2031-12-15', '2031-12-17', 2, 5, 3000));
select pg_temp.owner();
select pg_temp.eq((select jsonb_agg(jsonb_build_array(n.user_id, n.data -> 'for_staff', n.data -> 'host_whatsapp'))
    from public.telegram_shop_notifications n where n.kind = 'hotel_request_new' and n.data ->> 'request_id' = pg_temp.id('r_camp')::text),
  jsonb_build_array(jsonb_build_array(pg_temp.u(1), true, '996555000888')), '5) a host without an account: the staff gets the request');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.eq(public.staff_hotel_counts() ->> 'requests', '1', '5) … and the counter');
select public.host_answer_hotel_request(pg_temp.id('r_camp'), 'accepted');
select pg_temp.eq((select x #>> '{host,has_telegram}' from jsonb_array_elements(public.staff_hotel_requests('accepted')) x
  where (x ->> 'id')::uuid = pg_temp.id('r_camp')), 'false', '5) … and the list');

-- ====================================================================
-- 6) Accepting: a place is not sold twice
-- ====================================================================
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.keep('r4', pg_temp.ask('room', '2031-12-05', '2031-12-06', 4, 8, 12000));
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.keep('r5', pg_temp.ask('room', '2031-12-05', '2031-12-07', 5, 10, 30000));
select pg_temp.act_as(pg_temp.u(11));
select pg_temp.keep('r2', pg_temp.ask('room', '2031-12-05', '2031-12-06', 2, 2, 6000));
select pg_temp.act_as(null, 'anon');
select pg_temp.eq(public.hotel_unit_calendar(pg_temp.id('room'), '2031-12-05', '2031-12-05') #>> '{0,free}', '10',
  '6) new requests hold no night');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error($$select public.host_answer_hotel_request(pg_temp.id('r4'), 'accepted')$$, 'hotels_request_not_found',
  '6) another host answers nothing');
select pg_temp.act_as(pg_temp.u(3));
select public.host_answer_hotel_request(pg_temp.id('r4'), 'accepted', 'Ждём вас');
select public.host_answer_hotel_request(pg_temp.id('r5'), 'accepted');
select pg_temp.eq(jsonb_path_query_array(public.host_unit_calendar(pg_temp.id('room'), '2031-12-05', '2031-12-07'), '$[*].free'),
  '[1, 5, 10]'::jsonb, '6) ten rooms, 4 and 5 are taken: one is free');
select pg_temp.check_error($$select public.host_answer_hotel_request(pg_temp.id('r2'), 'accepted')$$, 'hotels_dates_busy',
  '6) two rooms are not there');
select pg_temp.check_error($$select public.host_answer_hotel_request(pg_temp.id('r4'), 'accepted')$$, 'hotels_request_transition', '6) once');
select pg_temp.check_error(format('select public.host_answer_hotel_request(pg_temp.id(%L), %L)', 'r2', s), 'hotels_request_transition',
  '6) no such answer: ' || coalesce(s, 'null')) from unnest(array['cancelled', 'expired', null]) s;
select pg_temp.check_error($$select public.host_answer_hotel_request(pg_temp.id('r2'), 'rejected', ' ')$$, 'hotels_message_required',
  '6) a rejection has a reason');
select pg_temp.check_error($$select public.host_save_hotel_unit(null, pg_temp.id('room'), pg_temp.unit('{"quantity": 3}'))$$,
  'hotels_units_taken', '6) ten rooms do not become three while nine are taken');
select public.host_save_hotel_unit(null, pg_temp.id('room'), pg_temp.unit('{"quantity": 9}'));
select public.host_save_hotel_unit(null, pg_temp.id('room'), pg_temp.unit());
select pg_temp.check_error($$select public.host_set_unit_blocks(pg_temp.id('room'), array['2031-12-05'::date], 2)$$,
  'hotels_units_taken', '6) nor are taken rooms closed');
select public.host_set_unit_blocks(pg_temp.id('room'), array['2031-12-05'::date], 1);
select public.host_save_hotel_unit(null, pg_temp.id('room'), pg_temp.unit('{"quantity": 9}'));
select pg_temp.eq(public.host_unit_calendar(pg_temp.id('room'), '2031-12-05', '2031-12-05') #- '{0,day}' #- '{0,price}' #- '{0,in_season}',
  '[{"quantity": 9, "blocked": 0, "booked": 9, "free": 0}]'::jsonb, '6) a night never has less than nothing');
select public.host_save_hotel_unit(null, pg_temp.id('room'), pg_temp.unit());
select public.host_set_unit_blocks(pg_temp.id('room'), array['2031-12-05'::date], 0);
select public.host_answer_hotel_request(pg_temp.id('r2'), 'rejected', 'Уже всё занято');
select public.host_answer_hotel_request(pg_temp.id('r_room'), 'accepted');
select pg_temp.check_error($$select public.host_delete_hotel(pg_temp.id('hotel'))$$, 'hotels_has_requests', '6) a hotel with requests stays');
select pg_temp.check_error($$select public.host_delete_hotel_unit(pg_temp.id('room'))$$, 'hotels_has_requests', '6) … and a unit');

select pg_temp.act_as(pg_temp.u(5));
select pg_temp.eq((select x -> 'contacts' from jsonb_array_elements(public.my_hotel_requests('en')) x where (x ->> 'id')::uuid = pg_temp.id('r_room')),
  '{"address": "Жайлоо Батай-Арал, третья стоянка", "place": "Сон-Куль, южный берег", "lat": 41.81234, "lng": 75.12678,
    "whatsapp": "996555000778", "host_name": "Айгүл и Бакыт", "check_in_time": "14:00", "check_out_time": "12:00"}'::jsonb,
  '6) accepted: the guest gets the address, the exact point and WhatsApp');
select pg_temp.owner();
select pg_temp.eq((select n.lang || ' ' || (n.data ->> 'status') || ' ' || (n.data ->> 'whatsapp') from public.telegram_shop_notifications n
  where n.dedupe_key = 'hotel_req:' || pg_temp.id('r_room') || ':accepted'), 'en accepted 996555000778', '6) … and a message in their language');

-- The guest cancels; the host cancels an accepted one with a reason.
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check_error($$select public.cancel_hotel_request(pg_temp.id('r4'))$$, 'hotels_request_not_found', '6) not another guest''s');
select public.cancel_hotel_request(pg_temp.id('r5'));
select pg_temp.check_error($$select public.cancel_hotel_request(pg_temp.id('r5'))$$, 'hotels_request_transition', '6) once');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.eq(public.host_unit_calendar(pg_temp.id('room'), '2031-12-05', '2031-12-05') #>> '{0,free}', '6', '6) a cancelled one frees its rooms');
select pg_temp.check_error($$select public.host_answer_hotel_request(pg_temp.id('r4'), 'cancelled')$$, 'hotels_message_required',
  '6) a cancellation has a reason');
select public.host_answer_hotel_request(pg_temp.id('r4'), 'cancelled', 'Прорвало трубу');
select pg_temp.owner();
select pg_temp.eq((select array_agg(coalesce(r.cancelled_by, '-') order by r.quantity) from public.hotel_requests r
  where r.id in (pg_temp.id('r4'), pg_temp.id('r5'))), array['host', 'guest'], '6) who cancelled is kept');
select pg_temp.eq((select n.data ->> 'was' from public.telegram_shop_notifications n where n.kind = 'hotel_request_cancelled'
  and n.user_id = pg_temp.u(3)), 'accepted', '6) the host hears about the guest''s');

-- ====================================================================
-- 7) The day of arrival: nobody answered
-- ====================================================================
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.keep('r_late', pg_temp.ask('room', '2031-12-08', '2031-12-09', 3, 3, 9000));
select pg_temp.today('2031-12-08');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error($$select public.host_answer_hotel_request(pg_temp.id('r_late'), 'accepted')$$, 'hotels_request_expired',
  '7) the day of arrival is too late, though the schedule has not run');
select pg_temp.eq((select x ->> 'can_accept' from jsonb_array_elements(public.host_hotel_requests('new')) x
  where (x ->> 'id')::uuid = pg_temp.id('r_late')), 'false', '7) … and the cabinet knows it');
select pg_temp.owner();
select pg_temp.eq(public.hotels_expire(), 1, '7) hotels_expire() closes it');
select pg_temp.eq(public.hotels_expire(), 0, '7) … once');
select pg_temp.eq((select r.status from public.hotel_requests r where r.id = pg_temp.id('r_late')), 'expired', '7) expired');
select pg_temp.eq((select n.user_id from public.telegram_shop_notifications n where n.dedupe_key = 'hotel_req:' || pg_temp.id('r_late') || ':expired'),
  pg_temp.u(6), '7) the guest hears about it');
select pg_temp.act_as(null, 'anon');
select pg_temp.eq(public.hotel_unit_calendar(pg_temp.id('room'), '2031-12-08', '2031-12-08') #>> '{0,free}', '10', '7) the night is free');

-- ====================================================================
-- 8) The search
-- ====================================================================
create function pg_temp.found(_json jsonb) returns text language sql immutable as $$
  select coalesce(string_agg(x, ' ' order by x), '') from jsonb_array_elements_text(jsonb_path_query_array(_json, '$.items[*].slug')) x $$;
select pg_temp.eq(pg_temp.found(public.get_hotels()), 'kemping-ala-archa yurty-aigul', '8) both are on the site');
select pg_temp.eq(public.get_hotels(p_kind => 'yurts') #> '{items,0}' ->> 'price_from', '1500', '8) from the cheapest unit');
select pg_temp.eq(public.get_hotels(p_kind => 'yurts') #> '{items,0}' ->> 'price_basis', 'person', '8) … and what the price is for');
select pg_temp.eq(pg_temp.found(public.get_hotels(p_region => '7b000000-0000-4000-8000-000000000002')), '', '8) by region');
-- 10 rooms for 2 and 6 yurts for 5; 20 pitches for 4.
select pg_temp.eq(pg_temp.found(public.get_hotels(p_guests => 31)), 'kemping-ala-archa', '8) 31 guests: no yurts for so many');
select pg_temp.eq(pg_temp.found(public.get_hotels(p_guests => 81)), '', '8) 81 guests: nowhere');
select pg_temp.eq(pg_temp.found(public.get_hotels(p_guests => 2147483647)), '', '8) … and any number is safe');
-- Two guests a night: a room 3 000, a yurt 2 × 1 500, a pitch 2 × 300.
select pg_temp.eq(pg_temp.found(public.get_hotels(p_guests => 2, p_max_price => 2999)), 'kemping-ala-archa', '8) up to 2 999 for two');
select pg_temp.eq(pg_temp.found(public.get_hotels(p_guests => 2, p_max_price => 3000)), 'kemping-ala-archa yurty-aigul', '8) up to 3 000');
select pg_temp.eq(pg_temp.found(public.get_hotels(p_max_price => 1500)), 'kemping-ala-archa yurty-aigul', '8) without guests: one person or one unit');
select pg_temp.eq(public.get_hotels(p_kind => 'yurts', p_guests => 4, p_check_in => '2031-12-19', p_check_out => '2031-12-21') #> '{items,0,offer}',
  jsonb_build_object('unit_id', pg_temp.id('yurt'), 'unit_kind', 'yurt', 'unit_title', 'Юрта', 'quantity', 1, 'guests', 4, 'total', 12000),
  '8) with dates: what to take and the price of the stay (a yurt 12 000, two rooms 16 000)');
select pg_temp.act_as(pg_temp.u(3));
select public.host_set_unit_blocks(pg_temp.id('yurt'), array['2031-12-20'::date], 6);
select public.host_set_unit_blocks(pg_temp.id('room'), array['2031-12-19', '2031-12-20']::date[], 7);
select pg_temp.act_as(null, 'anon');
-- 18–22 December has two rooms accepted; 7 closed: one is free.
select pg_temp.eq(pg_temp.found(public.get_hotels(p_guests => 2, p_check_in => '2031-12-19', p_check_out => '2031-12-21')),
  'kemping-ala-archa yurty-aigul', '8) two guests: the last room');
select pg_temp.eq(pg_temp.found(public.get_hotels(p_guests => 3, p_check_in => '2031-12-19', p_check_out => '2031-12-21')),
  'kemping-ala-archa', '8) three guests: no place for these nights, no hotel in the list');
select pg_temp.eq((public.get_hotels(p_guests => 3, p_check_in => '2031-12-19', p_check_out => '2031-12-21') ->> 'total')::integer, 1, '8) … nor in the total');
select pg_temp.eq(jsonb_path_query_array(public.get_hotel('yurty-aigul', 'en', '2031-12-19', '2031-12-21'), '$.units[*].free'), '[1, 0]'::jsonb,
  '8) the page: how many are free all these nights');
select pg_temp.eq(jsonb_path_query_array(public.get_hotel('yurty-aigul', 'en', '2031-12-19', '2031-12-21'), '$.units[*].stay_price'), '[8000, 3000]'::jsonb,
  '8) … and their price');
select pg_temp.eq(public.get_hotel('yurty-aigul', 'en') #>> '{units,1,title}', 'Yurt', '8) … in the language of the visitor');
select pg_temp.eq(j -> 'dates', 'null'::jsonb, '8) dates nobody can book are not counted: ' || w)
from (values (public.get_hotels(p_check_in => '2020-01-01', p_check_out => '2020-01-05'), 'the past'),
  (public.get_hotels(p_check_in => '2031-12-20', p_check_out => '9999-01-05'), 'no end'),
  (public.get_hotels(p_check_in => '2031-12-20', p_check_out => '2031-12-10', p_max_price => 100000), 'back to front'),
  (public.get_hotels(p_check_in => '2031-12-20'), 'one date'),
  (public.get_hotel('yurty-aigul', 'ru', '2020-01-01', '2020-01-05'), 'the page')) v (j, w);
select pg_temp.eq(pg_temp.found(public.get_hotels(p_check_in => '2031-12-20', p_check_out => '2031-12-10', p_max_price => 299)), '',
  '8) … and the price is compared as without them');
select pg_temp.eq(jsonb_array_length(public.get_hotels(p_limit => 1, p_offset => 1) -> 'items'), 1, '8) pages');

-- Seasons and the minimum of nights.
select pg_temp.act_as(pg_temp.u(3));
select public.host_save_hotel(pg_temp.id('hotel'), pg_temp.hotel('{"season_months": [6, 7, 8, 12]}'));
select public.host_save_hotel_unit(null, pg_temp.id('room'), pg_temp.unit('{"min_nights": 2}'));
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check_error($$select pg_temp.ask('room', '2031-12-31', '2032-01-02', 1, 1, 8000)$$, 'hotels_out_of_season', '8) every night is in the season');
select pg_temp.check_error($$select pg_temp.ask('room', '2031-12-28', '2031-12-29', 1, 1, 5000)$$, 'hotels_too_short', '8) at least two nights');
select pg_temp.eq(public.hotel_unit_calendar(pg_temp.id('room'), '2031-12-31', '2032-01-01'),
  '[{"day": "2031-12-31", "free": 10, "price": 5000}, {"day": "2032-01-01", "free": 0, "price": 3000}]'::jsonb, '8) nothing is free out of season');
select pg_temp.eq(pg_temp.found(public.get_hotels(p_kind => 'yurts', p_check_in => '2031-12-31', p_check_out => '2032-01-02')), '', '8) … nor found');
select pg_temp.eq(jsonb_path_query_array(public.get_hotel('yurty-aigul', 'ru', '2031-12-28', '2031-12-29'), '$.units[*].free'), '[0, 6]'::jsonb,
  '8) fewer nights than the minimum: not free');
select pg_temp.act_as(pg_temp.u(3));
select public.host_save_hotel(pg_temp.id('hotel'), pg_temp.hotel());
select public.host_save_hotel_unit(null, pg_temp.id('room'), pg_temp.unit());

-- A switched-off unit, a hidden hotel, an example.
select public.host_save_hotel_unit(null, pg_temp.id('yurt'), jsonb_build_object('kind', 'yurt', 'title', 'Юрта', 'title_en', 'Yurt',
  'quantity', 6, 'max_guests', 5, 'price', 1500, 'price_basis', 'person', 'meals', 'half_board', 'photos', pg_temp.photos(3, 4, 5), 'is_active', false));
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check_error($$select pg_temp.ask('yurt', '2031-12-26', '2031-12-27', 1, 1, 1500)$$, 'hotels_unavailable', '8) a unit that is off');
select pg_temp.eq(public.get_hotels(p_kind => 'yurts') #> '{items,0}' ->> 'price_from', '3000', '8) … is not in the price');
select pg_temp.act_as(pg_temp.u(3));
select public.host_set_hotel_active(pg_temp.id('hotel'), false);
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(public.get_hotel('yurty-aigul') is null and pg_temp.found(public.get_hotels()) = 'kemping-ala-archa', '8) a hidden hotel');
select pg_temp.check_error($$select pg_temp.ask('room', '2031-12-26', '2031-12-27', 1, 1, 5000)$$, 'hotels_unavailable', '8) … takes no requests');
select pg_temp.act_as(pg_temp.u(3));
select public.host_set_hotel_active(pg_temp.id('hotel'), true);
select pg_temp.owner();
update public.hotels set is_sample = true where id = pg_temp.id('hotel');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check_error($$select pg_temp.ask('room', '2031-12-26', '2031-12-27', 1, 1, 5000)$$, 'hotels_sample', '8) an example');
select pg_temp.owner();
update public.hotels set is_sample = false where id = pg_temp.id('hotel');

-- ====================================================================
-- 9) Reviews: after the stay, by the guest who stayed
-- ====================================================================
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check_error($$select public.submit_hotel_review(pg_temp.id('r_room'), 5, null)$$, 'hotels_review_not_yet', '9) not before leaving');
select pg_temp.today('2031-12-22');
select pg_temp.eq((select x ->> 'can_review' from jsonb_array_elements(public.my_hotel_requests()) x where (x ->> 'id')::uuid = pg_temp.id('r_room')),
  'true', '9) from the day of leaving');
select pg_temp.check_error($$select public.submit_hotel_review(pg_temp.id('r_yurt'), 5, null)$$, 'hotels_review_not_yet', '9) a request nobody accepted');
select pg_temp.check_error($$select public.submit_hotel_review(pg_temp.id('r_room'), 6, null)$$, 'hotels_review_invalid_rating', '9) from 1 to 5');
select pg_temp.check_error($$select public.submit_hotel_review(pg_temp.id('r_room'), 5, 'Норм')$$, 'hotels_review_invalid_text', '9) a text has 20 characters');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check_error($$select public.submit_hotel_review(pg_temp.id('r_room'), 5, null)$$, 'hotels_request_not_found', '9) not another guest');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.keep('review', public.submit_hotel_review(pg_temp.id('r_room'), 4, 'Тепло, вкусно, хозяева очень приветливые.', 'ru'));
select pg_temp.check_error($$select public.submit_hotel_review(pg_temp.id('r_room'), 5, null)$$, 'hotels_review_duplicate', '9) once');
select public.update_hotel_review(pg_temp.id('review'), 5, 'Тепло, вкусно, хозяева очень приветливые. Вернёмся.');
select pg_temp.act_as(null, 'anon');
select pg_temp.eq(j ->> 'rating_avg' || ' ' || (j ->> 'rating_count') || ' ' || (j #>> '{reviews,0,author}') || ' ' || (j #>> '{reviews,0,stay_month}'),
  '5.0 1 Айжан 2031-12', '9) the page has the review and the rating') from (select public.get_hotel('yurty-aigul') j) x;
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error($$select public.host_reply_hotel_review(pg_temp.id('review'), 'Спасибо!')$$, 'hotels_review_not_found', '9) another host does not reply');
select pg_temp.act_as(pg_temp.u(3));
select public.host_reply_hotel_review(pg_temp.id('review'), 'Спасибо, ждём снова!');
select pg_temp.check_error($$select public.host_reply_hotel_review(pg_temp.id('review'), 'И ещё')$$, 'hotels_reply_exists', '9) one reply');
select pg_temp.eq(public.host_hotel_reviews() #>> '{0,reply}', 'Спасибо, ждём снова!', '9) the cabinet has it');
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check_error($$select public.report_hotel_review(pg_temp.id('review'), 'rude')$$, 'hotels_report_invalid_reason', '9) a reason of the list');
select pg_temp.check_error($$select public.report_hotel_review(pg_temp.id('review'), 'other')$$, 'hotels_report_comment_required', '9) «other» is explained');
select public.report_hotel_review(pg_temp.id('review'), 'spam');
select pg_temp.check_error($$select public.report_hotel_review(pg_temp.id('review'), 'spam')$$, 'hotels_report_duplicate', '9) once');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.eq(public.staff_hotel_review_reports() #>> '{0,hotel,slug}', 'yurty-aigul', '9) the staff sees the report');
select public.staff_set_hotel_review_hidden(pg_temp.id('review'), true, 'Реклама');
select pg_temp.eq(public.staff_hotel_counts() ->> 'reports', '0', '9) hiding answers the reports');
select pg_temp.act_as(null, 'anon');
select pg_temp.eq(j ->> 'rating_count' || ' ' || jsonb_array_length(j -> 'reviews'), '0 0', '9) a hidden review does not count')
from (select public.get_hotel('yurty-aigul') j) x;
select pg_temp.act_as(pg_temp.u(2));
select public.staff_set_hotel_review_hidden(pg_temp.id('review'), false);
select pg_temp.act_as(pg_temp.u(6));
select public.report_hotel_review(pg_temp.id('review'), 'insult');
select pg_temp.act_as(pg_temp.u(2));
select public.staff_dismiss_hotel_review_report((public.staff_hotel_review_reports() #>> '{0,id}')::uuid);
select pg_temp.eq(jsonb_array_length(public.staff_hotel_review_reports('new')), 0, '9) a dismissed report is gone');
select pg_temp.owner();
select pg_temp.eq((select count(*)::integer from public.admin_audit_log l where l.action = 'hotels.report.dismiss'
  and l.admin_id = pg_temp.u(2)), 1, '9) … and the journal knows who dismissed it');
select pg_temp.today('2032-02-20');
select pg_temp.owner();
delete from public.hotel_reviews where id = pg_temp.id('review');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check_error($$select public.submit_hotel_review(pg_temp.id('r_room'), 5, null)$$, 'hotels_review_too_late', '9) 60 days');
select pg_temp.today('2031-12-22');

-- ====================================================================
-- 10) A switched-off host and a blocked account
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select public.staff_save_hotel_host(jsonb_build_object('id', pg_temp.id('host'), 'name', 'Айгүл и Бакыт', 'whatsapp', '0555000334',
  'region_id', '7b000000-0000-4000-8000-000000000001', 'is_active', false));
select pg_temp.check((public.host_hotel(pg_temp.id('hotel')) ->> 'id') is not null, '10) the staff works for a switched-off host');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(public.get_hotel('yurty-aigul') is null, '10) a switched-off host is not on the site');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(jsonb_array_length(public.host_hotels()) = 1, '10) … reads the cabinet');
select pg_temp.check_error(q, 'hotels_host_inactive', '10) … and changes nothing: ' || left(q, 40)) from (values
  ($$select public.host_save_hotel(pg_temp.id('hotel'), pg_temp.hotel())$$), ($$select public.host_save_hotel(null, pg_temp.hotel())$$),
  ($$select public.host_set_unit_blocks(pg_temp.id('room'), array['2031-12-28'::date], 1)$$)) v (q);
-- Switched off by hand: a block and an unblock of the account do not bring it back.
select pg_temp.owner();
update public.profiles set status = 'blocked' where id = pg_temp.u(3);
update public.profiles set status = 'active' where id = pg_temp.u(3);
select pg_temp.eq((select s.is_active from public.hotel_hosts s where s.id = pg_temp.id('host')), false, '10) switched off by hand stays off');
update public.hotel_hosts set is_active = true where id = pg_temp.id('host');

update public.profiles set status = 'blocked' where id = pg_temp.u(3);
select pg_temp.act_as(null, 'anon');
select pg_temp.eq(pg_temp.found(public.get_hotels()), 'kemping-ala-archa', '10) a blocked account: its hotels leave the site');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check_error($$select pg_temp.ask('room', '2031-12-26', '2031-12-27', 1, 1, 5000)$$, 'hotels_unavailable', '10) … and take no requests');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error($$select public.host_hotels()$$, 'account_blocked', '10) … the person works with nothing');
select pg_temp.owner();
update public.profiles set status = 'active' where id = pg_temp.u(3);
select pg_temp.act_as(null, 'anon');
select pg_temp.eq(pg_temp.found(public.get_hotels()), 'kemping-ala-archa yurty-aigul', '10) unblocked: they are back');

-- ====================================================================
-- 11) Files of the bucket
-- ====================================================================
select pg_temp.act_as(pg_temp.u(7));
insert into storage.objects (bucket_id, name, metadata) values ('hotels', pg_temp.u(7) || '/a.jpg', '{"mimetype": "image/jpeg"}');
select pg_temp.check(true, '11) anyone signed in uploads while the section is open to them');
select pg_temp.check_error(format('insert into storage.objects (bucket_id, name, metadata) values (%L, %L, %L)', 'hotels', n, m),
  'new row violates', '11) not ' || w) from (values
  (pg_temp.u(3) || '/a.jpg', '{"mimetype": "image/jpeg"}', 'into another folder'),
  (pg_temp.u(7) || '/a.svg', '{"mimetype": "image/svg+xml"}', 'an SVG'),
  (pg_temp.u(7) || '/b.jpg', '{"mimetype": "text/html"}', 'a page named .jpg')) v (n, m, w);
create function pg_temp.deleted(_name text) returns integer language plpgsql as $$
declare _n integer;
begin
  delete from storage.objects where bucket_id = 'hotels' and name = _name;
  get diagnostics _n = row_count;
  return _n;
end $$;
select pg_temp.eq(pg_temp.deleted(pg_temp.u(7) || '/a.jpg'), 1, '11) and deletes their own');
select pg_temp.eq(pg_temp.deleted(pg_temp.u(3) || '/p8.jpg'), 0, '11) but nobody else''s');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.eq(pg_temp.deleted(pg_temp.u(3) || '/p1.jpg'), 0, '11) a photo of a hotel stays');
select pg_temp.eq(pg_temp.deleted(pg_temp.u(3) || '/p4.jpg'), 0, '11) … and of a unit');
select pg_temp.owner();
update public.profiles set status = 'blocked' where id = pg_temp.u(3);
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.eq(pg_temp.deleted(pg_temp.u(3) || '/p8.jpg'), 0, '11) a blocked account deletes nothing');
select pg_temp.check_error(format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'hotels', pg_temp.u(3) || '/new.jpg'),
  'new row violates', '11) … and uploads nothing');
select pg_temp.owner();
update public.profiles set status = 'active' where id = pg_temp.u(3);
update public.site_flags set audience = 'off' where key = 'hotels';
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check_error(format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'hotels', pg_temp.u(7) || '/c.jpg'),
  'new row violates', '11) the section is closed: no uploads');
select pg_temp.act_as(pg_temp.u(2));
insert into storage.objects (bucket_id, name) values ('hotels', pg_temp.u(2) || '/c.jpg');
select pg_temp.check(true, '11) … but for the staff');

-- The guest's own requests do not depend on the flag.
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check((select x #>> '{contacts,whatsapp}' from jsonb_array_elements(public.my_hotel_requests()) x
  where (x ->> 'id')::uuid = pg_temp.id('r_room')) = '996555000777', '11) the guest still sees where to go');
select pg_temp.owner();
update public.site_flags set audience = 'all' where key = 'hotels';

-- Deleting a hotel without requests: its photos go, unless another one shows them.
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.keep('spare', (public.host_save_hotel(null, pg_temp.hotel(jsonb_build_object('title', 'Запасной', 'photos', pg_temp.photos(3, 3, 6)))) ->> 'id')::uuid);
select pg_temp.keep('spare_unit', (public.host_save_hotel_unit(pg_temp.id('spare'), null, pg_temp.unit(jsonb_build_object('photos',
  pg_temp.photos(3, 7, 7)))) ->> 'id')::uuid);
select public.host_delete_hotel_unit(pg_temp.id('spare_unit'));
select public.host_delete_hotel(pg_temp.id('spare'));
select pg_temp.owner();
select pg_temp.eq((select array_agg(right(p.path, 6) order by p.path) from public.storage_purge p where p.bucket = 'hotels'),
  array['p6.jpg', 'p7.jpg'], '11) photos nobody shows are queued for deletion');

-- ====================================================================
-- 12) Deleting an account
-- ====================================================================
-- The guest …11 and the host …12, whose two hotels show photos of a moderator.
-- The host takes no letters, so the staff is told about their requests.
update public.profiles set notify_email = false where id = pg_temp.u(12);
select pg_temp.today('2031-12-22');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.keep('host12', public.staff_save_hotel_host('{"name": "Уходящий", "whatsapp": "0555001200",
  "region_id": "7b000000-0000-4000-8000-000000000002", "account": "ho-12@test.kg"}'));
select pg_temp.act_as(pg_temp.u(10));
select pg_temp.keep('hotel12', (public.host_save_hotel(null, pg_temp.hotel(jsonb_build_object('title', 'Дом у базара', 'kind', 'house',
  'region_id', '7b000000-0000-4000-8000-000000000002', 'location_id', null,
  'photos', pg_temp.photos(10, 1, 2) || pg_temp.photos(12, 1, 2))), pg_temp.id('host12')) ->> 'id')::uuid);
select pg_temp.keep('unit12', (public.host_save_hotel_unit(pg_temp.id('hotel12'), null, pg_temp.unit(jsonb_build_object(
  'kind', 'house', 'title', 'Дом целиком', 'quantity', 1, 'max_guests', 8, 'photos', pg_temp.photos(12, 3, 3)))) ->> 'id')::uuid);
select public.host_submit_hotel(pg_temp.id('hotel12'));
select public.staff_review_hotel(pg_temp.id('hotel12'), true);
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.keep('r12_past', pg_temp.ask('unit12', '2031-12-27', '2031-12-28', 1, 2, 3000));
select pg_temp.act_as(pg_temp.u(12));
select public.host_answer_hotel_request(pg_temp.id('r12_past'), 'accepted');
select pg_temp.act_as(pg_temp.u(11));
select pg_temp.keep('r12', public.submit_hotel_request(pg_temp.id('unit12'), '2031-12-24', '2031-12-26', 1, 4, 6000,
  'Тайный Гость', '0555 111 222', 'Личный комментарий', 'ru'));
select pg_temp.check_error($$select public.delete_own_account()$$, 'hotel_open_requests', '12) a guest with a new request stays');
select pg_temp.act_as(pg_temp.u(12));
select pg_temp.check_error($$select public.delete_own_account()$$, 'hotel_host_open_requests', '12) … and the host');
select public.host_answer_hotel_request(pg_temp.id('r12'), 'accepted');
select pg_temp.today('2031-12-25');
select pg_temp.check_error($$select public.delete_own_account()$$, 'hotel_host_open_requests', '12) the guest leaves tomorrow: the host stays');
select pg_temp.act_as(pg_temp.u(11));
select pg_temp.check_error($$select public.delete_own_account()$$, 'hotel_open_requests', '12) … and the guest');

-- A new request nobody answered until the day of arrival holds nobody, though the schedule has not run.
select pg_temp.today('2031-12-27');
select pg_temp.keep('r12_new', pg_temp.ask('unit12', '2031-12-29', '2031-12-30', 1, 4, 3000));
select pg_temp.today('2031-12-29');
select public.delete_own_account();
select pg_temp.owner();
select pg_temp.eq((select array_agg(distinct row(r.name, r.phone, r.comment, r.user_id)::text) from public.hotel_requests r
  where r.id in (pg_temp.id('r12'), pg_temp.id('r12_new'))), array['("Аккаунт удалён","",,)'], '12) the requests of the guest stay without them');
select pg_temp.eq((select sum(r.total)::integer from public.hotel_requests r where r.hotel_id = pg_temp.id('hotel12')), 12000, '12) … with their sums');
select pg_temp.eq((select string_agg(distinct concat_ws('|', n.data ->> 'name', n.data ->> 'phone', n.data ->> 'comment'), ', ')
  from public.telegram_shop_notifications n where n.data ->> 'request_id' = pg_temp.id('r12')::text and n.kind = 'hotel_request_new'),
  'Аккаунт удалён', '12) … and the bot''s messages about them, too');

-- The moderator who uploaded the photos leaves: they stay.
update public.profiles set is_moderator = false where id = pg_temp.u(10);
select pg_temp.act_as(pg_temp.u(10));
select public.delete_own_account();
select pg_temp.owner();
select pg_temp.eq((select cardinality(h.photos) from public.hotels h where h.id = pg_temp.id('hotel12')), 4, '12) the hotel keeps photos the moderator uploaded');
select pg_temp.eq((select array_agg(right(p.path, 6) order by p.path) from public.storage_purge p where p.path like pg_temp.u(10) || '/%'),
  array['p3.jpg', 'p4.jpg', 'p5.jpg', 'p6.jpg', 'p7.jpg', 'p8.jpg'], '12) … only the unused ones are deleted');

select pg_temp.act_as(pg_temp.u(6));
select pg_temp.eq((select x #>> '{contacts,address}' from jsonb_array_elements(public.my_hotel_requests()) x
  where (x ->> 'id')::uuid = pg_temp.id('r12_past')), 'Жайлоо Батай-Арал, третья стоянка', '12) a past guest still sees the address');
select pg_temp.act_as(pg_temp.u(12));
select public.delete_own_account();
select pg_temp.owner();
select pg_temp.eq((select row(s.user_id, s.is_active, s.name, s.whatsapp)::text from public.hotel_hosts s where s.id = pg_temp.id('host12')),
  '(,f,"Аккаунт удалён",)', '12) the host leaves: the hotels stay with the staff, off the site, without the person');
select pg_temp.eq((select row(h.address, h.lat, h.lng, h.whatsapp, h.place)::text from public.hotels h where h.id = pg_temp.id('hotel12')),
  '(,,,,"Сон-Куль, южный берег")', '12) … without the exact place and the phone');
select pg_temp.check(not exists (select 1 from public.telegram_shop_notifications n where n.data ->> 'request_id' in (
    pg_temp.id('r12')::text, pg_temp.id('r12_new')::text, pg_temp.id('r12_past')::text)
  and n.data ?| array['address', 'whatsapp', 'host_name', 'host_whatsapp']), '12) … nor in the bot''s messages');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.eq((select (x -> 'contacts') - array['check_in_time', 'check_out_time'] from jsonb_array_elements(public.my_hotel_requests()) x
  where (x ->> 'id')::uuid = pg_temp.id('r12_past')),
  '{"address": null, "place": "Сон-Куль, южный берег", "lat": null, "lng": null, "whatsapp": null, "host_name": "Аккаунт удалён"}'::jsonb,
  '12) … nor for those who stayed there');
select pg_temp.owner();
select pg_temp.eq((select array(select right(u, 43) from unnest(h.photos) u) || u.photos from public.hotels h
    join public.hotel_units u on u.hotel_id = h.id where h.id = pg_temp.id('hotel12')),
  array[right(pg_temp.u(10) || '/p1.jpg', 43), right(pg_temp.u(10) || '/p2.jpg', 43)], '12) … without links to files that are gone');
select pg_temp.eq((select count(*)::integer from public.storage_purge p where p.path like pg_temp.u(12) || '/%'), 8, '12) … and the files of the host go');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.eq((select h ->> 'hotels' from jsonb_array_elements(public.staff_hotel_hosts()) h where (h ->> 'id')::uuid = pg_temp.id('host12')),
  '1', '12) the staff still finds them');
-- An application goes with the account.
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.owner();
insert into public.hotel_applications (user_id, name, kind, place, about, whatsapp, photos)
values (pg_temp.u(4), 'Нурлан', 'house', 'Ош', 'Дом с садом и топчаном в центре.', '996555000444', array[pg_temp.url(pg_temp.u(4) || '/p1.jpg')]);
select pg_temp.act_as(pg_temp.u(4));
select public.delete_own_account();
select pg_temp.owner();
select pg_temp.check(not exists (select 1 from public.hotel_applications a where a.user_id = pg_temp.u(4))
  and exists (select 1 from public.storage_purge p where p.path = pg_temp.u(4) || '/p1.jpg'), '12) an application goes with the account, its photo, too');

-- ====================================================================
-- 13) Requests of a host who is off, and forms filled in strangely
-- ====================================================================
-- Switched off by the staff: nobody answers but the staff, so the staff is told;
-- the host accepts nothing, but refuses and cancels — else the guest waits and
-- the account cannot be deleted.
select pg_temp.today('2031-12-22');
create function pg_temp.host3(_active boolean) returns void language sql as $$
  update public.hotel_hosts set is_active = _active where id = pg_temp.id('host') $$;
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.keep('r_off', pg_temp.ask('room', '2032-01-10', '2032-01-11', 1, 1, 3000));
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.keep('r_off_yes', pg_temp.ask('room', '2032-01-10', '2032-01-11', 1, 1, 3000));
select pg_temp.act_as(pg_temp.u(3));
select public.host_answer_hotel_request(pg_temp.id('r_off_yes'), 'accepted');
select pg_temp.act_as(pg_temp.u(2));
create function pg_temp.waiting() returns text language sql stable as $$
  select (public.staff_hotel_counts() ->> 'requests') || ' of ' || count(*) filter (where (r #>> '{host,needs_staff}')::boolean)
    || ', this one: ' || coalesce(bool_or((r #>> '{host,needs_staff}')::boolean)
      filter (where (r ->> 'id')::uuid in (pg_temp.id('r_off'), pg_temp.id('r_blocked'))), false)
  from jsonb_array_elements(public.staff_hotel_requests('new')) r $$;
select pg_temp.eq(pg_temp.waiting(), '1 of 1, this one: false', '13) the staff answers for the host without an account, not for this one');
select pg_temp.owner();
select pg_temp.host3(false);
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.eq(pg_temp.waiting(), '3 of 3, this one: true', '13) a host who is off: the request is the staff''s to answer');
select pg_temp.eq((select (r -> 'host') - array['id', 'name', 'whatsapp'] from jsonb_array_elements(public.staff_hotel_requests('new')) r
  where (r ->> 'id')::uuid = pg_temp.id('r_off')), '{"is_active": false, "has_telegram": true, "needs_staff": true}'::jsonb, '13) … and the list says why');
select pg_temp.act_as(pg_temp.u(6));
select public.cancel_hotel_request(pg_temp.id('r_off_yes'));
select pg_temp.owner();
select pg_temp.eq((select array_agg(row(n.user_id = pg_temp.u(3), n.data ->> 'for_staff')::text order by n.user_id = pg_temp.u(3), n.user_id)
  from public.telegram_shop_notifications n where n.data ->> 'request_id' = pg_temp.id('r_off_yes')::text and n.kind = 'hotel_request_cancelled'),
  array['(f,true)', '(t,false)'], '13) a guest who does not come: both the host and the staff know');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error($$select public.host_answer_hotel_request(pg_temp.id('r_off'), 'accepted')$$, 'hotels_host_inactive', '13) … the host accepts nothing');
select pg_temp.check_error($$select public.delete_own_account()$$, 'hotel_host_open_requests', '13) … cannot leave yet');
select public.host_answer_hotel_request(pg_temp.id('r_off'), 'rejected', 'Мы закрылись');
select pg_temp.owner();
select pg_temp.eq((select r.status from public.hotel_requests r where r.id = pg_temp.id('r_off')), 'rejected', '13) … but refuses');
select pg_temp.host3(true);

-- The section is closed again: those who have requests finish them.
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.keep('r_shut', pg_temp.ask('room', '2032-01-12', '2032-01-13', 1, 1, 3000));
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.keep('r_shut_yes', pg_temp.ask('room', '2032-01-12', '2032-01-13', 1, 1, 3000));
select pg_temp.act_as(pg_temp.u(3));
select public.host_answer_hotel_request(pg_temp.id('r_shut_yes'), 'accepted');
select pg_temp.owner();
update public.site_flags set audience = 'off' where key = 'hotels';
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(exists (select 1 from jsonb_array_elements(public.host_hotel_requests('new')) r where (r ->> 'id')::uuid = pg_temp.id('r_shut')),
  '13) closed: the host still has the list');
select pg_temp.check_error($$select public.host_answer_hotel_request(pg_temp.id('r_shut'), 'accepted')$$, 'hotels_closed', '13) … takes nobody new');
select public.host_answer_hotel_request(pg_temp.id('r_shut'), 'rejected', 'Раздел закрыт');
select public.host_answer_hotel_request(pg_temp.id('r_shut_yes'), 'cancelled', 'Раздел закрыт');
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check_error($$select public.host_answer_hotel_request(pg_temp.id('r_shut'), 'rejected', 'Чужая')$$, 'hotels_request_not_found', '13) … a stranger answers nothing');
select pg_temp.check_error($$select public.host_hotel_requests()$$, 'hotels_host_only', '13) … nor reads');
select pg_temp.owner();
update public.site_flags set audience = 'all' where key = 'hotels';

-- A blocked account learns nothing: the staff does.
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.keep('r_blocked', pg_temp.ask('room', '2032-01-14', '2032-01-15', 1, 1, 3000));
select pg_temp.owner();
update public.profiles set status = 'blocked' where id = pg_temp.u(3);
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.eq(pg_temp.waiting(), '3 of 3, this one: true', '13) a blocked host: the request is the staff''s');
select pg_temp.act_as(pg_temp.u(6));
select public.cancel_hotel_request(pg_temp.id('r_blocked'));
select pg_temp.owner();
select pg_temp.eq((select array_agg(n.data ->> 'for_staff') from public.telegram_shop_notifications n
  where n.data ->> 'request_id' = pg_temp.id('r_blocked')::text and n.kind = 'hotel_request_cancelled'), array['true'], '13) … and the cancel, too');
update public.profiles set status = 'active' where id = pg_temp.u(3);

-- On the check the hotel lost what it was sent with.
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.keep('bare', (public.host_save_hotel(null, pg_temp.hotel('{"title": "Пустой дом"}')) ->> 'id')::uuid);
select pg_temp.keep('bare_unit', (public.host_save_hotel_unit(pg_temp.id('bare'), null, pg_temp.unit()) ->> 'id')::uuid);
select public.host_submit_hotel(pg_temp.id('bare'));
select public.host_delete_hotel_unit(pg_temp.id('bare_unit'));
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error($$select public.staff_review_hotel(pg_temp.id('bare'), true)$$, 'hotels_units_required', '13) nothing to book: not published');
select pg_temp.act_as(pg_temp.u(3));
select public.host_save_hotel_unit(pg_temp.id('bare'), null, pg_temp.unit());
select public.host_save_hotel(pg_temp.id('bare'), pg_temp.hotel('{"title": "Пустой дом", "photos": []}'));
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error($$select public.staff_review_hotel(pg_temp.id('bare'), true)$$, 'hotels_photos_required', '13) … nor without photos');
select public.staff_review_hotel(pg_temp.id('bare'), false, 'Нет фото');

-- Dates without an end, blank names, a photo that is not a link to a photo.
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.eq(public.get_hotels(p_check_in => a, p_check_out => b) -> 'dates', 'null'::jsonb, '13) dates from ' || a || ' to ' || b) from (values
  ('2031-12-28'::date, 'infinity'::date), ('-infinity', '2031-12-28'), ('infinity', 'infinity'), ('2031-12-28', '5874897-12-31'),
  ('5874897-12-31', '5874897-12-31')) v (a, b);
select pg_temp.eq(public.get_hotel('yurty-aigul', 'ru', '2031-12-28', 'infinity') -> 'dates', 'null'::jsonb, '13) … on the page');
select pg_temp.check_error(format('select public.hotel_unit_calendar(pg_temp.id(%L), %L, %L)', 'room', a, b), 'hotels_invalid_dates',
  '13) a calendar from ' || a || ' to ' || b) from (values ('2031-12-28', 'infinity'), ('-infinity', '2031-12-28'), ('infinity', 'infinity')) v (a, b);
select pg_temp.check_error($$select pg_temp.ask('room', '2031-12-28', 'infinity', 1, 1, 3000)$$, 'hotels_too_long', '13) a request without an end');
select pg_temp.check_error($$select pg_temp.ask('room', '-infinity', '2031-12-28', 1, 1, 3000)$$, 'hotels_invalid_dates', '13) … or a beginning');
select pg_temp.check_error($$select public.submit_hotel_request(pg_temp.id('room'), '2032-01-20', '2032-01-21', 1, 1, 3000, E' \n\t\u00a0\u200b', '0555000111')$$,
  'hotels_invalid_name', '13) a name of blanks');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error($$select public.host_save_hotel(null, pg_temp.hotel('{"title": "\n\t \u00a0\n"}'))$$, 'hotels_invalid_title', '13) … a title');
select pg_temp.check_error(format('select public.host_save_hotel(null, pg_temp.hotel(%L))', jsonb_build_object('photos', jsonb_build_array(u))),
  'hotels_invalid_photo', '13) not a photo: ' || left(u, 24)) from (values
  ('javascript:alert(1)//' || pg_temp.url(pg_temp.u(3) || '/p1.jpg')), ('https://evil.example/?u=' || pg_temp.url(pg_temp.u(3) || '/p1.jpg')),
  ('/storage/v1/object/public/hotels/' || pg_temp.u(3) || '/p1.jpg'), (pg_temp.url(pg_temp.u(3) || '/p1.jpg') || ' onerror=x')) v (u);
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.eq((select count(*)::integer from jsonb_array_elements(public.staff_hotel_hosts(q)) h where (h ->> 'id')::uuid = pg_temp.id('host')), 1,
  '13) the staff finds a host by ' || q) from (values ('996555000334'), ('+996 555 000 334'), ('0555 00-03-34'), ('айгүл')) v (q);

-- ====================================================================
-- 14) Closed by default
-- ====================================================================
select pg_temp.eq((select string_agg(p.oid::regprocedure::text, ', ' order by p.proname) from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname ~ 'hotel' and has_function_privilege('anon', p.oid, 'execute')),
  'get_hotel(text,text,date,date), get_hotels(text,uuid,text,integer,integer,date,date,integer,integer), hotel_unit_calendar(uuid,date,date), hotels_sitemap()',
  '14) a visitor calls four functions');
select pg_temp.check(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ '^_.*hotel'
  and p.proname <> '_hotel_today' and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))),
  '14) inner functions are nobody''s');
select pg_temp.check(not has_function_privilege('authenticated', 'public.hotels_expire()', 'execute')
  and has_function_privilege('service_role', 'public.hotels_expire()', 'execute'), '14) the schedule''s function is the server''s');
select pg_temp.check(not exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
  and c.relname like 'hotel%' and not c.relrowsecurity), '14) every table has row security');

rollback;
