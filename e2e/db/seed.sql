-- Fixed data for the e2e tests. Passwords are stored as plain text: the local
-- auth emulator (support/local-supabase.mjs) compares them as is.
insert into public.regions (id, name_ru, name_en, slug) values
  ('e1000000-0000-0000-0000-000000000001', 'Чуйская область', 'Chuy', 'chuy'),
  ('e1000000-0000-0000-0000-000000000002', 'Иссык-Кульская область', 'Issyk-Kul', 'issyk-kul');
insert into public.locations (id, region_id, name_ru, name_en, slug) values
  ('e2000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'Ала-Арча', 'Ala-Archa', 'ala-archa'),
  ('e2000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000002', 'Каракол', 'Karakol', 'karakol');
insert into public.categories (id, name_ru, name_en, slug) values
  ('e3000000-0000-0000-0000-000000000001', 'Походы', 'Hiking', 'hiking');

-- Users: an admin, an organizer, and a tourist who books the new organizer's tour.
insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at) values
  ('e0000000-0000-0000-0000-000000000001', 'admin@e2e.kg', 'password123', '{"name": "Админ"}', now()),
  ('e0000000-0000-0000-0000-000000000002', 'altyn@e2e.kg', 'password123', '{"name": "Айбек", "initial_mode": "organizer"}', now()),
  ('e0000000-0000-0000-0000-000000000003', 'aigul@e2e.kg', 'password123', '{"name": "Айгуль"}', now());
update public.profiles set is_admin = true where id = 'e0000000-0000-0000-0000-000000000001';

insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone, whatsapp)
values ('e4000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000002',
  'Алтын Тоо', 'company', 'e1000000-0000-0000-0000-000000000001', 'Бишкек', '+996 555 100 200', '+996 555 100 200');

-- A published tour and one waiting for moderation.
insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
  duration_hours, min_participants, max_participants, format, difficulty, start_point, end_point,
  status, published_at)
values
  ('e5000000-0000-0000-0000-000000000001', 'e4000000-0000-0000-0000-000000000001', 'ala-archa-hike',
   'Поход в ущелье Ала-Арча', 'Треккинг к водопаду Ак-Сай рядом с Бишкеком.',
   'Маршрут средней сложности через сосновый лес к водопаду.', 2500, 8, 1, 12, 'group', 'medium',
   'Бишкек', 'Бишкек', 'published', now() - interval '10 days'),
  ('e5000000-0000-0000-0000-000000000002', 'e4000000-0000-0000-0000-000000000001', 'karakol-skitour',
   'Скитур в Караколе', 'Два дня на лыжах по склонам Каракола.',
   'Подъём на склоны, спуск по целине, ночёвка в гостевом доме.', 14000, 48, 2, 6, 'group', 'hard',
   'Каракол', 'Каракол', 'pending_review', null);
-- Older than the hike: the organizer's list is by created_at, and two equal times have no order.
update public.tours set submitted_at = now() - interval '1 day', created_at = now() - interval '2 days'
where id = 'e5000000-0000-0000-0000-000000000002';
insert into public.tour_media (tour_id, url, is_cover, sort_order) values
  ('e5000000-0000-0000-0000-000000000001', '/demo/kyrgyzstan.jpg', true, 0),
  ('e5000000-0000-0000-0000-000000000002', '/demo/kyrgyzstan.jpg', true, 0);
insert into public.tour_locations (tour_id, location_id) values
  ('e5000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000001'),
  ('e5000000-0000-0000-0000-000000000002', 'e2000000-0000-0000-0000-000000000002');
insert into public.tour_categories (tour_id, category_id) values
  ('e5000000-0000-0000-0000-000000000001', 'e3000000-0000-0000-0000-000000000001');

-- ---------- carousels (get_home_feed, get_similar_tours) ----------
-- A second organizer with five public tours around Bishkek, Chuy and Issyk-Kul,
-- one promoted, and reviews from a separate traveller.
insert into public.regions (id, name_ru, name_en, slug) values
  ('e1000000-0000-0000-0000-000000000003', 'Бишкек', 'Bishkek', 'bishkek');
insert into public.locations (id, region_id, name_ru, name_en, slug) values
  ('e2000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000003', 'Бишкек', 'Bishkek', 'bishkek-city'),
  ('e2000000-0000-0000-0000-000000000004', 'e1000000-0000-0000-0000-000000000001', 'Чон-Кемин', 'Chon-Kemin', 'chon-kemin'),
  ('e2000000-0000-0000-0000-000000000005', 'e1000000-0000-0000-0000-000000000001', 'Бурана', 'Burana', 'burana');
insert into public.categories (id, name_ru, name_en, slug) values
  ('e3000000-0000-0000-0000-000000000002', 'Конные туры', 'Horse tours', 'horse-tours');

insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at) values
  ('e0000000-0000-0000-0000-000000000004', 'trek@e2e.kg', 'password123', '{"name": "Эрлан", "initial_mode": "organizer"}', now()),
  ('e0000000-0000-0000-0000-000000000005', 'nurbek@e2e.kg', 'password123', '{"name": "Нурбек Алиев"}', now());
update public.profiles set avatar_url = '/demo/kyrgyzstan.jpg' where id = 'e0000000-0000-0000-0000-000000000005';
insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone, telegram)
values ('e4000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-000000000004',
  'Ала-Тоо Трек', 'company', 'e1000000-0000-0000-0000-000000000001', 'Бишкек', '+996 555 300 900', '@alatoo_trek');

insert into public.tours (id, organizer_id, slug, title, short_description, price_kgs, duration_hours,
  max_participants, format, status, published_at, is_promoted, promoted_until)
values
  ('e5000000-0000-0000-0000-000000000003', 'e4000000-0000-0000-0000-000000000002', 'chon-kemin-horse',
   'Конный тур в Чон-Кемин', 'Верхом по ущелью Чон-Кемин.', 6000, 8, 8, 'group', 'published', now() - interval '9 days', false, null),
  ('e5000000-0000-0000-0000-000000000004', 'e4000000-0000-0000-0000-000000000002', 'issyk-kul-horse',
   'Конный тур у Иссык-Куля', 'Два дня верхом по южному берегу.', 15000, 48, 6, 'group', 'published', now() - interval '8 days', false, null),
  ('e5000000-0000-0000-0000-000000000005', 'e4000000-0000-0000-0000-000000000002', 'bishkek-city-walk',
   'Прогулка по Бишкеку', 'Центр города за полдня.', 1500, 4, 15, 'group', 'published', now() - interval '7 days', false, null),
  ('e5000000-0000-0000-0000-000000000006', 'e4000000-0000-0000-0000-000000000002', 'karakol-day',
   'Каракол за один день', 'Дунганская мечеть и пристань.', 3000, 10, 12, 'group', 'published', now() - interval '6 days', false, null),
  ('e5000000-0000-0000-0000-000000000007', 'e4000000-0000-0000-0000-000000000002', 'burana-day',
   'Башня Бурана за один день', 'Древний минарет и петроглифы.', 2500, 8, 20, 'group', 'published', now() - interval '5 days',
   true, now() + interval '30 days');
insert into public.tour_media (tour_id, url, is_cover, sort_order)
select id, '/demo/kyrgyzstan.jpg', true, 0 from public.tours
where id in ('e5000000-0000-0000-0000-000000000003', 'e5000000-0000-0000-0000-000000000004',
  'e5000000-0000-0000-0000-000000000005', 'e5000000-0000-0000-0000-000000000006', 'e5000000-0000-0000-0000-000000000007');
-- More photos for one tour: card photo arrows, dots and the gallery lightbox.
insert into public.tour_media (tour_id, url, is_cover, sort_order) values
  ('e5000000-0000-0000-0000-000000000003', '/demo/kyrgyzstan.jpg?photo=2', false, 1),
  ('e5000000-0000-0000-0000-000000000003', '/demo/kyrgyzstan.jpg?photo=3', false, 2);
insert into public.tour_locations (tour_id, location_id) values
  ('e5000000-0000-0000-0000-000000000003', 'e2000000-0000-0000-0000-000000000004'),
  ('e5000000-0000-0000-0000-000000000004', 'e2000000-0000-0000-0000-000000000002'),
  ('e5000000-0000-0000-0000-000000000005', 'e2000000-0000-0000-0000-000000000003'),
  ('e5000000-0000-0000-0000-000000000006', 'e2000000-0000-0000-0000-000000000002'),
  ('e5000000-0000-0000-0000-000000000007', 'e2000000-0000-0000-0000-000000000005');
insert into public.tour_categories (tour_id, category_id) values
  ('e5000000-0000-0000-0000-000000000003', 'e3000000-0000-0000-0000-000000000002'),
  ('e5000000-0000-0000-0000-000000000004', 'e3000000-0000-0000-0000-000000000002');

-- ---------- home hero categories (docs/living-home.md) ----------
-- More categories for the hero's rows, each with a tour (its photo is the tour's cover).
insert into public.categories (id, name_ru, name_en, slug) values
  ('998c3112-6685-4a03-b5ca-c1c606977e6b', 'Горные туры', 'Mountain tours', 'mountain-tours'),
  ('82b6b7c4-a376-48a7-a066-45b8c9b20e9b', 'Озёра', 'Lakes', 'lakes'),
  ('8888bb55-e06e-4678-8eb5-f139d074a0a9', 'Кочевая жизнь', 'Nomad life', 'nomad-life');
insert into public.tour_categories (tour_id, category_id) values
  ('e5000000-0000-0000-0000-000000000001', '998c3112-6685-4a03-b5ca-c1c606977e6b'),
  ('e5000000-0000-0000-0000-000000000004', '82b6b7c4-a376-48a7-a066-45b8c9b20e9b'),
  ('e5000000-0000-0000-0000-000000000003', '8888bb55-e06e-4678-8eb5-f139d074a0a9');

-- Completed trips with reviews (the recalc trigger sets the ratings).
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at)
values
  ('e6000000-0000-0000-0000-000000000001', 'e5000000-0000-0000-0000-000000000003', 'e0000000-0000-0000-0000-000000000005',
   'Нурбек', '+996 555 444 555', current_date - 10, 'completed', now() - interval '9 days'),
  ('e6000000-0000-0000-0000-000000000002', 'e5000000-0000-0000-0000-000000000007', 'e0000000-0000-0000-0000-000000000005',
   'Нурбек', '+996 555 444 555', current_date - 4, 'completed', now() - interval '3 days');
insert into public.reviews (booking_id, tour_id, organizer_id, tourist_id, rating, text, created_at) values
  ('e6000000-0000-0000-0000-000000000001', 'e5000000-0000-0000-0000-000000000003', 'e4000000-0000-0000-0000-000000000002',
   'e0000000-0000-0000-0000-000000000005', 5,
   'Отличный конный тур: спокойные лошади, внимательный гид и очень красивое ущелье. Обязательно поеду ещё раз.',
   now() - interval '8 days'),
  ('e6000000-0000-0000-0000-000000000002', 'e5000000-0000-0000-0000-000000000007', 'e4000000-0000-0000-0000-000000000002',
   'e0000000-0000-0000-0000-000000000005', 4,
   'Интересная поездка к Буране, гид много рассказывал об истории. Немного долго ехали, но в целом всё понравилось.',
   now() - interval '2 days');

-- Kyrgyz names of the reference rows above (drizzle/migrations/0015_*_cc_i18n_ky_dictionaries.sql).
select public.i18n_apply_reference_dictionary_ky();

-- The sample partners of the cc_partners_demo migration: specs add their own.
delete from public.partners where slug like 'demo-%';
-- The sample shops of the cc_shop_demo migration: specs add their own shops and things.
delete from public.shop_items where seller_id in (select id from public.shop_sellers where slug like 'demo-%');
delete from public.shop_sellers where slug like 'demo-%';
-- The tour types the cc_category_types migration adds: specs use their own categories.
delete from public.categories where slug like 'type-%';
