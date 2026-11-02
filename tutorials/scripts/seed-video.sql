-- Demo content for the tutorial videos (tutorials/README.md, «Стенд»).
-- Applied by scripts/stack.sh after e2e/db/seed.sql on the local stack only;
-- never run it on the production database. Everything here is obviously
-- fake: +996 700 000 00x, @example.com.
--
--   * the tourist «Айгерим» (aigerim.demo@example.com), profile complete;
--   * the organizer «Азамат» from Karakol (azamat.demo@example.com), a
--     private guide with Telegram connected (required to submit a tour),
--     three tours in different statuses and four bookings;
--   * a few more published tours from the e2e organizers, so the catalog
--     looks alive: photos, ratings and reviews.
-- Not run in this repository's CI: check it on the stack before recording.

-- ---------- people ----------
insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at) values
  ('f1000000-0000-0000-0000-000000000001', 'aigerim.demo@example.com', 'password123', '{"name": "Айгерим"}', now()),
  ('f1000000-0000-0000-0000-000000000002', 'azamat.demo@example.com', 'password123', '{"name": "Азамат", "initial_mode": "organizer"}', now())
on conflict (id) do nothing;

update public.profiles
set name = 'Айгерим', first_name = 'Айгерим', last_name = 'Сапарова', username = 'aigerim',
    phone = '+996 700 000 001', avatar_url = '/demo/kyrgyzstan.jpg', profile_completed_at = now(),
    active_mode = 'tourist'
where id = 'f1000000-0000-0000-0000-000000000001';

update public.profiles
set name = 'Азамат', first_name = 'Азамат', last_name = 'Жумабаев', username = 'azamat',
    phone = '+996 700 000 002', avatar_url = '/demo/kyrgyzstan.jpg', profile_completed_at = now(),
    active_mode = 'organizer'
where id = 'f1000000-0000-0000-0000-000000000002';

insert into public.organizer_profiles (id, user_id, slug, display_name, type, region_id, city, phone, whatsapp, telegram, description)
values ('f2000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000002', 'azamat-karakol',
  'Азамат, Каракол', 'individual', 'e1000000-0000-0000-0000-000000000002', 'Каракол',
  '+996 700 000 002', '+996 700 000 002', '@azamat_demo',
  'Частный гид из Каракола: конные и пешие маршруты по Терскей Ала-Тоо, ночёвки в юртах.')
on conflict (id) do nothing;

-- Telegram connected (telegram_required_for_organizers: a tour cannot be submitted without it).
insert into public.telegram_accounts (user_id, telegram_id, telegram_username, first_name, chat_id, bot_can_message, notify_bookings)
values ('f1000000-0000-0000-0000-000000000002', 700000002, 'azamat_demo', 'Азамат', 700000002, true, true)
on conflict (user_id) do nothing;

-- ---------- Azamat's tours: published, in moderation, draft ----------
insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
  duration_hours, min_participants, max_participants, format, difficulty, start_point, end_point,
  included, not_included, what_to_bring, status, published_at, submitted_at)
values
  ('f3000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000001', 'demo-son-kul-horse-trek',
   'Конный тур к озеру Сон-Куль', 'Три дня в седле, ночёвки в юртах и звёздное небо над высокогорным озером.',
   'Маршрут для тех, кто хочет увидеть настоящий Кыргызстан: джайлоо, табуны лошадей и гостеприимство чабанов. Подходит и новичкам: первый день — обучение посадке и шагу.',
   18500, 72, 2, 8, 'group', 'medium', 'Кочкор', 'Кочкор',
   array['Лошади и снаряжение', 'Проживание в юрте', 'Трёхразовое питание', 'Сопровождение гида'],
   array['Трансфер из Бишкека', 'Личные расходы', 'Страховка'],
   array['Тёплая одежда', 'Удобная обувь', 'Солнцезащитный крем', 'Налобный фонарь'],
   'published', now() - interval '20 days', now() - interval '21 days'),
  ('f3000000-0000-0000-0000-000000000002', 'f2000000-0000-0000-0000-000000000001', 'demo-tosor-pass-horse',
   'Конный тур к перевалу Тосор', 'Два дня верхом от Иссык-Куля к перевалу с видом на Нарынскую долину.',
   'Старт у южного берега, подъём по ущелью Тосор, ночёвка у реки и выход к перевалу на рассвете.',
   16000, 48, 2, 8, 'group', 'medium', 'Боконбаево', 'Боконбаево',
   array['Лошади и снаряжение', 'Палатки', 'Питание'], array['Трансфер'], array['Тёплая одежда', 'Спальник'],
   'pending_review', null, now() - interval '1 day'),
  ('f3000000-0000-0000-0000-000000000003', 'f2000000-0000-0000-0000-000000000001', 'demo-altyn-arashan-walk',
   'Прогулка к Алтын-Арашану', 'Однодневный выход к горячим источникам из Каракола.',
   'Черновик: маршрут ещё согласовывается с хозяевами источников.',
   4500, 10, 1, 10, 'group', 'easy', 'Каракол', 'Каракол',
   array['Гид'], array['Транспорт'], array['Купальник'],
   'draft', null, null)
on conflict (id) do nothing;

insert into public.tour_media (tour_id, url, is_cover, sort_order) values
  ('f3000000-0000-0000-0000-000000000001', '/demo/kyrgyzstan.jpg', true, 0),
  ('f3000000-0000-0000-0000-000000000001', '/demo/kyrgyzstan.jpg?2', false, 1),
  ('f3000000-0000-0000-0000-000000000001', '/demo/kyrgyzstan.jpg?3', false, 2),
  ('f3000000-0000-0000-0000-000000000001', '/demo/kyrgyzstan.jpg?4', false, 3),
  ('f3000000-0000-0000-0000-000000000002', '/demo/kyrgyzstan.jpg', true, 0),
  ('f3000000-0000-0000-0000-000000000003', '/demo/kyrgyzstan.jpg', true, 0)
on conflict do nothing;

insert into public.tour_days (tour_id, day_number, title, description)
select 'f3000000-0000-0000-0000-000000000001', n, t, d from (values
  (1, 'Кочкор — юрточный лагерь', 'Знакомство с лошадьми, подъём к джайлоо, ужин у чабанов.'),
  (2, 'Вдоль берега Сон-Куля', 'Переход вдоль озера, обед на стоянке, вечер у костра.'),
  (3, 'Рассвет и возвращение', 'Рассвет над озером, спуск в Кочкор, прощальный чай.')
) as v(n, t, d)
on conflict do nothing;

insert into public.tour_locations (tour_id, location_id)
select 'f3000000-0000-0000-0000-000000000001', id from public.locations where slug in ('karakol') limit 1
on conflict do nothing;
insert into public.tour_categories (tour_id, category_id)
select 'f3000000-0000-0000-0000-000000000001', id from public.categories where slug in ('horse-tours', 'horseback-tours') limit 1
on conflict do nothing;

-- ---------- bookings for Azamat's published tour ----------
-- Two waiting («Ожидает подтверждения»), one accepted («Подтверждена»), one
-- completed in the past («Тур состоялся») — so T5 has everything to show.
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, contact_email, desired_date, participants_count, comment, status, status_changed_at, created_at)
values
  ('f4000000-0000-0000-0000-000000000001', 'f3000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001',
   'Айгерим', '+996 700 000 001', 'aigerim.demo@example.com', date '2027-06-24', 3, 'Будем из Бишкека, нужен трансфер?', 'new', null, now() - interval '2 hours'),
  ('f4000000-0000-0000-0000-000000000002', 'f3000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000003',
   'Айгуль', '+996 700 000 003', null, date '2027-07-02', 2, null, 'new', null, now() - interval '1 day'),
  ('f4000000-0000-0000-0000-000000000003', 'f3000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000005',
   'Нурбек Алиев', '+996 700 000 005', null, date '2027-06-18', 4, 'Есть дети 12 и 14 лет', 'accepted', now() - interval '3 days', now() - interval '4 days'),
  ('f4000000-0000-0000-0000-000000000004', 'f3000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000005',
   'Нурбек Алиев', '+996 700 000 005', null, date '2027-05-28', 2, null, 'accepted', now() - interval '20 days', now() - interval '25 days')
on conflict (id) do nothing;

-- A review on the published tour from a completed trip of an e2e traveller.
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, participants_count, status, status_changed_at, created_at)
values ('f4000000-0000-0000-0000-000000000005', 'f3000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000003',
  'Айгуль', '+996 700 000 003', date '2027-05-10', 2, 'completed', now() - interval '12 days', now() - interval '30 days')
on conflict (id) do nothing;
insert into public.reviews (booking_id, tour_id, organizer_id, tourist_id, rating, text)
values ('f4000000-0000-0000-0000-000000000005', 'f3000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000001',
  'e0000000-0000-0000-0000-000000000003', 5, 'Азамат — замечательный гид, лошади спокойные, юрты тёплые. Рассвет над озером — лучшее, что я видела.')
on conflict do nothing;
