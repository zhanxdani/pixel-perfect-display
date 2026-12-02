-- The data of the stand the video tutorials are recorded on
-- (docs/tutorials-videos-plan.md). Applied once on top of e2e/db/seed.sql by
-- scripts/tutorials/stand.sh; never on a real database.
--
-- Everyone here is made up: phones are +996 555 000 xxx, emails @example.com.
-- Dates are counted from the day the stand is created, so departures are
-- always ahead and completed trips behind.
begin;

-- An avatar or a logo with initials: an image that needs no file.
create function pg_temp.initials(_letters text, _bg text) returns text language sql as $$
  select 'data:image/svg+xml;base64,' || replace(encode(convert_to(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">'
    || '<rect width="256" height="256" fill="' || _bg || '"/>'
    || '<text x="128" y="128" dy=".35em" text-anchor="middle" fill="#fff" font-size="104" '
    || 'font-weight="600" font-family="Inter, system-ui, sans-serif">' || _letters || '</text></svg>',
    'UTF8'), 'base64'), E'\n', '')
$$;

-- ---------- people ----------
-- The seed's accounts get made-up emails: the booking form shows the email.
update auth.users set email = 'aigul@example.com' where id = 'e0000000-0000-0000-0000-000000000003';
update auth.users set email = 'nurbek@example.com' where id = 'e0000000-0000-0000-0000-000000000005';
update auth.users set email = 'altyn@example.com' where id = 'e0000000-0000-0000-0000-000000000002';
update auth.users set email = 'trek@example.com' where id = 'e0000000-0000-0000-0000-000000000004';

-- More travellers: they left the reviews and the organizers' new requests.
insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at) values
  ('f0000000-0000-0000-0000-000000000001', 'begimai@example.com', 'password123', '{"name": "Бегимай Токтосунова"}', now()),
  ('f0000000-0000-0000-0000-000000000002', 'timur@example.com', 'password123', '{"name": "Тимур Ибраев"}', now()),
  ('f0000000-0000-0000-0000-000000000003', 'asel@example.com', 'password123', '{"name": "Асель Жумабаева"}', now()),
  ('f0000000-0000-0000-0000-000000000004', 'daniyar@example.com', 'password123', '{"name": "Данияр Сыдыков"}', now()),
  ('f0000000-0000-0000-0000-000000000005', 'zhyldyz@example.com', 'password123', '{"name": "Жылдыз Осмонова"}', now());

-- A complete profile (first name, last name, nickname, avatar): the booking
-- form does not stop at «Сначала расскажите о себе».
update public.profiles p set
  first_name = v.first_name, last_name = v.last_name, name = v.first_name || ' ' || v.last_name,
  username = v.username, phone = v.phone, city = v.city, cover = v.cover,
  avatar_url = pg_temp.initials(left(v.first_name, 1) || left(v.last_name, 1), v.bg),
  profile_completed_at = now(), social_onboarded_at = now()
from (values
  ('e0000000-0000-0000-0000-000000000003'::uuid, 'Айгуль', 'Касымова', 'aigul_travels', '+996 555 000 101', 'Бишкек', 'lake', '#0f766e'),
  ('e0000000-0000-0000-0000-000000000005'::uuid, 'Нурбек', 'Алиев', 'nurbek_trips', '+996 555 000 102', 'Бишкек', 'sunset', '#b45309'),
  ('f0000000-0000-0000-0000-000000000001'::uuid, 'Бегимай', 'Токтосунова', 'begimai_t', '+996 555 000 103', 'Ош', 'gold', '#7c3aed'),
  ('f0000000-0000-0000-0000-000000000002'::uuid, 'Тимур', 'Ибраев', 'timur_ibraev', '+996 555 000 104', 'Бишкек', 'teal', '#1d4ed8'),
  ('f0000000-0000-0000-0000-000000000003'::uuid, 'Асель', 'Жумабаева', 'asel_zh', '+996 555 000 105', 'Каракол', 'lake', '#be185d'),
  ('f0000000-0000-0000-0000-000000000004'::uuid, 'Данияр', 'Сыдыков', 'daniyar_s', '+996 555 000 106', 'Бишкек', 'teal', '#15803d'),
  ('f0000000-0000-0000-0000-000000000005'::uuid, 'Жылдыз', 'Осмонова', 'zhyldyz_o', '+996 555 000 107', 'Нарын', 'gold', '#c2410c'),
  ('e0000000-0000-0000-0000-000000000002'::uuid, 'Айбек', 'Маматов', 'aibek_altyn', '+996 555 000 201', 'Бишкек', 'gold', '#a16207'),
  ('e0000000-0000-0000-0000-000000000004'::uuid, 'Эрлан', 'Бакиров', 'erlan_trek', '+996 555 000 202', 'Бишкек', 'teal', '#0e7490')
) as v (id, first_name, last_name, username, phone, city, cover, bg)
where p.id = v.id;
update public.profiles set bio = 'Люблю горы, озёра и походы выходного дня.'
where id = 'e0000000-0000-0000-0000-000000000003';

-- Aigul and Nurbek are friends («Поехать с друзьями»).
insert into public.friendships (user_low, user_high, requested_by, status, accepted_at) values
  ('e0000000-0000-0000-0000-000000000003', 'e0000000-0000-0000-0000-000000000005',
   'e0000000-0000-0000-0000-000000000005', 'accepted', now() - interval '20 days');

-- ---------- organizers ----------
-- Full profiles and a linked Telegram: without it «Опубликовать» opens
-- «Подключите Telegram» (the row is the one e2e/tour-rejection.spec.ts makes).
update public.organizer_profiles set
  description = 'Небольшая команда гидов из Бишкека. С 2018 года водим в горы Тянь-Шаня: Сон-Куль, Ала-Куль, Ала-Арча. Группы до 10 человек, юрты и домашняя еда у местных семей.',
  logo_url = pg_temp.initials('АТ', '#a16207'), city = 'Бишкек',
  phone = '+996 555 000 201', whatsapp = '+996 555 000 201', whatsapp_public = true,
  telegram = '@altyn_too_demo', instagram = 'altyn_too_demo', website = 'https://altyn-too.example.com',
  completed_tours_count = 46
where id = 'e4000000-0000-0000-0000-000000000001';
update public.organizer_profiles set
  description = 'Конные и пешие туры по Чуйской долине и Иссык-Кулю. Свои лошади, опытные проводники, маршруты для новичков и семей с детьми.',
  logo_url = pg_temp.initials('АТ', '#0e7490'), city = 'Бишкек',
  phone = '+996 555 000 202', whatsapp = '+996 555 000 202', whatsapp_public = true,
  telegram = '@alatoo_trek_demo', instagram = 'alatoo_trek_demo', website = 'https://alatoo-trek.example.com',
  completed_tours_count = 31
where id = 'e4000000-0000-0000-0000-000000000002';
-- «На Tourricon с …» on an organizer's page: not since the day the stand was made.
update public.organizer_profiles set created_at = now() - interval '2 years 3 months'
where id = 'e4000000-0000-0000-0000-000000000001';
update public.organizer_profiles set created_at = now() - interval '1 year 5 months'
where id = 'e4000000-0000-0000-0000-000000000002';
update public.profiles set active_mode = 'organizer'
where id in ('e0000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-000000000004');
-- The bot's name: without it «Подключить бота» has no chat to open.
update public.telegram_settings set bot_username = 'TourriconBot' where id;
insert into public.telegram_accounts (user_id, telegram_id, chat_id, telegram_username, first_name, bot_can_message) values
  ('e0000000-0000-0000-0000-000000000002', 5550002010, 5550002010, 'altyn_too_demo', 'Айбек', true),
  ('e0000000-0000-0000-0000-000000000004', 5550002020, 5550002020, 'alatoo_trek_demo', 'Эрлан', true);

-- ---------- places ----------
insert into public.regions (id, name_ru, name_en, slug) values
  ('f1000000-0000-0000-0000-000000000001', 'Нарынская область', 'Naryn', 'naryn');
insert into public.locations (id, region_id, name_ru, name_en, slug) values
  ('f2000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'Сон-Куль', 'Son-Kul', 'son-kul'),
  ('f2000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000002', 'Ала-Куль', 'Ala-Kul', 'ala-kul'),
  ('f2000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000002', 'Южный берег Иссык-Куля', 'South shore of Issyk-Kul', 'issyk-kul-south'),
  -- The catalogue's Russian search looks for the typed text as it is in titles
  -- and places: «Иссык-Куль» finds a tour only where the word stands in this form.
  ('f2000000-0000-0000-0000-000000000004', 'e1000000-0000-0000-0000-000000000002', 'Иссык-Куль', 'Issyk-Kul', 'issyk-kul-lake');
select public.i18n_apply_reference_dictionary_ky();

-- ---------- tours ----------
-- Four tours with everything a tour page shows: a programme by days,
-- «Включено / Не включено / Что взять с собой», departures, reviews, photos.
insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
  duration_hours, min_participants, max_participants, format, difficulty, min_age, start_point, end_point,
  status, published_at, submitted_at)
values
  ('f5000000-0000-0000-0000-000000000001', 'e4000000-0000-0000-0000-000000000001', 'son-kul-yurts',
   'Сон-Куль: три дня в юртах', 'Высокогорное озеро, ночёвки в юртах и конная прогулка по джайлоо.',
   'Три дня на берегу Сон-Куля на высоте 3016 метров. Живём в юртах у семьи чабанов, пробуем кумыс и боорсоки, катаемся верхом и встречаем рассвет над озером. Дорога — через перевал Калмак-Ашуу и ущелье Кочкор.',
   18500, 72, 2, 10, 'group', 'medium', 7, 'Бишкек', 'Бишкек',
   'published', now() - interval '60 days', now() - interval '61 days'),
  ('f5000000-0000-0000-0000-000000000002', 'e4000000-0000-0000-0000-000000000001', 'ala-kul-trek',
   'Треккинг к озеру Ала-Куль', 'Четыре дня в горах над Караколом: бирюзовое озеро, перевал и горячие источники.',
   'Классический маршрут Терскей-Ала-Тоо: ущелье Каракол, озеро Ала-Куль на высоте 3532 метра, перевал 3860 метров и спуск к горячим источникам Алтын-Арашан. Палатки и еду несут портеры, вы — только дневной рюкзак.',
   24000, 96, 2, 8, 'group', 'hard', 14, 'Каракол', 'Каракол',
   'published', now() - interval '45 days', now() - interval '46 days');

-- Two more tours by the lake, for the lesson about the search: «Иссык-Куль»
-- finds several, and the filters and the sorting have something to choose from.
insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
  duration_hours, min_participants, max_participants, format, difficulty, min_age, start_point, end_point,
  included, not_included, what_to_bring, status, published_at, submitted_at)
values
  ('f5000000-0000-0000-0000-000000000003', 'e4000000-0000-0000-0000-000000000002', 'issyk-kul-weekend',
   'Иссык-Куль за выходные: Сказка и Джети-Огуз', 'Два дня на южном берегу: каньон Сказка, скалы Джети-Огуз и ночь у озера.',
   'Выезжаем из Бишкека в субботу утром. Каньон Сказка, купание и ночёвка в гостевом доме на берегу. В воскресенье — ущелье Джети-Огуз, скалы «Семь быков» и «Разбитое сердце», к вечеру возвращаемся в город.',
   12000, 48, 2, 12, 'group', 'easy', 6, 'Бишкек', 'Бишкек',
   array['Трансфер из Бишкека и обратно', 'Ночь в гостевом доме', 'Завтрак и ужин', 'Гид'],
   array['Обеды в кафе по дороге', 'Личная страховка'],
   array['Купальник и полотенце', 'Удобная обувь', 'Головной убор'],
   'published', now() - interval '3 days', now() - interval '4 days'),
  ('f5000000-0000-0000-0000-000000000004', 'e4000000-0000-0000-0000-000000000002', 'issyk-kul-yurt-camp',
   'Иссык-Куль: два дня в юрточном лагере', 'Юрты прямо у воды, костёр на закате и прогулка в предгорья.',
   'Спокойные выходные на берегу Иссык-Куля. Живём в юрточном лагере в ста метрах от воды: купание, сап-доски, вечером костёр и чай из самовара. Утром — лёгкая прогулка в предгорья с видом на озеро.',
   9500, 48, 2, 14, 'group', 'easy', 5, 'Бишкек', 'Бишкек',
   array['Трансфер из Бишкека и обратно', 'Ночь в юрте', 'Питание', 'Сап-доски'],
   array['Личная страховка', 'Конная прогулка — по желанию'],
   array['Купальник', 'Тёплая кофта на вечер', 'Солнцезащитный крем'],
   'published', now() - interval '20 days', now() - interval '21 days');

update public.tours set
  description = 'Однодневный поход из Бишкека в национальный парк Ала-Арча. Идём по тропе через сосновый лес к водопаду Ак-Сай, обедаем с видом на ледник и к вечеру возвращаемся в город.',
  min_age = 10
where id = 'e5000000-0000-0000-0000-000000000001';
update public.tours set
  description = 'Два дня верхом вдоль южного берега Иссык-Куля: каньон Сказка, ночёвка в юрточном лагере у воды и купание в озере. Лошади спокойные, подойдут и тем, кто в седле впервые.',
  min_participants = 2, difficulty = 'easy', min_age = 8, start_point = 'Бишкек', end_point = 'Бишкек'
where id = 'e5000000-0000-0000-0000-000000000004';

update public.tours t set included = v.included, not_included = v.not_included, what_to_bring = v.what_to_bring
from (values
  ('f5000000-0000-0000-0000-000000000001'::uuid,
   array['Трансфер Бишкек — Сон-Куль — Бишкек', 'Две ночи в юрте', 'Трёхразовое питание', 'Конная прогулка, 2 часа', 'Гид на всём маршруте'],
   array['Личная страховка', 'Сувениры и кумыс с собой'],
   array['Тёплая куртка и шапка', 'Солнцезащитный крем и очки', 'Удобная обувь', 'Фонарик', 'Паспорт']),
  ('f5000000-0000-0000-0000-000000000002'::uuid,
   array['Трансфер из Каракола и обратно', 'Палатки и коврики', 'Питание на маршруте', 'Горный гид и портеры', 'Сбор за вход в парк'],
   array['Спальный мешок (можно взять в прокат)', 'Личная страховка', 'Купание в источниках Алтын-Арашана'],
   array['Треккинговые ботинки', 'Дождевик', 'Тёплая одежда', 'Треккинговые палки', 'Рюкзак на 30 литров']),
  ('e5000000-0000-0000-0000-000000000001'::uuid,
   array['Трансфер из Бишкека и обратно', 'Вход в национальный парк', 'Гид', 'Обед-пикник'],
   array['Личная страховка', 'Прокат треккинговых палок'],
   array['Треккинговая обувь', 'Ветровка', 'Вода, 1,5 литра', 'Головной убор']),
  ('e5000000-0000-0000-0000-000000000004'::uuid,
   array['Трансфер из Бишкека и обратно', 'Лошадь и снаряжение', 'Ночь в юрточном лагере', 'Питание', 'Проводник'],
   array['Личная страховка', 'Алкогольные напитки'],
   array['Длинные брюки', 'Закрытая обувь', 'Купальник', 'Солнцезащитный крем'])
) as v (id, included, not_included, what_to_bring)
where t.id = v.id;

insert into public.tour_days (tour_id, day_number, title, description) values
  ('f5000000-0000-0000-0000-000000000001', 1, 'Бишкек — Кочкор — Сон-Куль',
   'Выезд в 8:00. Обед в Кочкоре, мастер-класс по войлоку. Через перевал Калмак-Ашуу поднимаемся к озеру, размещаемся в юртах, ужин.'),
  ('f5000000-0000-0000-0000-000000000001', 2, 'День на джайлоо',
   'Рассвет над озером. Конная прогулка по берегу, знакомство с семьёй чабанов, кумыс и боорсоки. Вечером — костёр и звёздное небо.'),
  ('f5000000-0000-0000-0000-000000000001', 3, 'Сон-Куль — Бишкек',
   'Завтрак, прогулка к петроглифам. Обратная дорога через ущелье Кочкор, в Бишкеке — около 19:00.'),
  ('f5000000-0000-0000-0000-000000000002', 1, 'Каракол — ущелье Каракол',
   'Заброска на машине до начала тропы. Идём вдоль реки до лагеря Сирота, 12 км, набор высоты 700 м.'),
  ('f5000000-0000-0000-0000-000000000002', 2, 'Подъём к озеру Ала-Куль',
   'Крутой подъём мимо водопада к озеру, 3532 м. Лагерь на берегу, закат над бирюзовой водой.'),
  ('f5000000-0000-0000-0000-000000000002', 3, 'Перевал Ала-Куль — Алтын-Арашан',
   'Подъём на перевал 3860 м с видом на озеро и ледники, длинный спуск в долину. Вечером — горячие источники.'),
  ('f5000000-0000-0000-0000-000000000002', 4, 'Алтын-Арашан — Каракол',
   'Спускаемся по ущелью через еловый лес, 14 км. В Караколе — около 15:00.'),
  ('e5000000-0000-0000-0000-000000000001', 1, 'Бишкек — Ала-Арча — водопад Ак-Сай',
   'Выезд в 8:00, 40 минут до парка. Тропа через лес к водопаду, 4 км в одну сторону. Обед у воды, в 17:00 — в Бишкеке.'),
  ('e5000000-0000-0000-0000-000000000004', 1, 'Бишкек — каньон Сказка — лагерь',
   'Переезд на южный берег, прогулка по каньону Сказка. После обеда садимся на лошадей и едем вдоль берега до лагеря, 3 часа.'),
  ('e5000000-0000-0000-0000-000000000004', 2, 'Берег Иссык-Куля — Бишкек',
   'Утреннее купание, конная прогулка в предгорья. Обед в лагере и дорога в Бишкек.'),
  ('f5000000-0000-0000-0000-000000000003', 1, 'Бишкек — каньон Сказка — берег озера',
   'Выезд в 7:00. Прогулка по каньону Сказка, купание, ужин и ночь в гостевом доме в Тамге.'),
  ('f5000000-0000-0000-0000-000000000003', 2, 'Джети-Огуз — Бишкек',
   'Ущелье Джети-Огуз, скалы «Семь быков», обед на джайлоо. В Бишкеке — около 20:00.'),
  ('f5000000-0000-0000-0000-000000000004', 1, 'Бишкек — юрточный лагерь',
   'Дорога вдоль озера, заселение в юрты, купание и сап-доски. Вечером — костёр.'),
  ('f5000000-0000-0000-0000-000000000004', 2, 'Предгорья — Бишкек',
   'Прогулка в предгорья с видом на озеро, обед в лагере и дорога домой.');

-- Photos: the one photo of the repository under different addresses, so that a
-- gallery has several. stand.sh replaces them with public/demo/tutorials/*
-- when the folder has photos.
delete from public.tour_media where tour_id in
  ('e5000000-0000-0000-0000-000000000001', 'e5000000-0000-0000-0000-000000000004');
insert into public.tour_media (tour_id, url, is_cover, sort_order)
select t.id, '/demo/kyrgyzstan.jpg?photo=' || t.n || '-' || s, s = 0, s
from (values
  ('f5000000-0000-0000-0000-000000000001'::uuid, 1), ('f5000000-0000-0000-0000-000000000002'::uuid, 2),
  ('e5000000-0000-0000-0000-000000000001'::uuid, 3), ('e5000000-0000-0000-0000-000000000004'::uuid, 4),
  ('f5000000-0000-0000-0000-000000000003'::uuid, 5), ('f5000000-0000-0000-0000-000000000004'::uuid, 6)
) as t (id, n), generate_series(0, 3) as s;

insert into public.tour_locations (tour_id, location_id) values
  ('f5000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000001'),
  ('f5000000-0000-0000-0000-000000000002', 'f2000000-0000-0000-0000-000000000002'),
  ('f5000000-0000-0000-0000-000000000002', 'e2000000-0000-0000-0000-000000000002'),
  ('e5000000-0000-0000-0000-000000000004', 'f2000000-0000-0000-0000-000000000003'),
  ('e5000000-0000-0000-0000-000000000004', 'f2000000-0000-0000-0000-000000000004'),
  ('e5000000-0000-0000-0000-000000000006', 'f2000000-0000-0000-0000-000000000004'),
  ('f5000000-0000-0000-0000-000000000003', 'f2000000-0000-0000-0000-000000000004'),
  ('f5000000-0000-0000-0000-000000000004', 'f2000000-0000-0000-0000-000000000004');
insert into public.tour_categories (tour_id, category_id) values
  ('f5000000-0000-0000-0000-000000000001', '82b6b7c4-a376-48a7-a066-45b8c9b20e9b'),
  ('f5000000-0000-0000-0000-000000000001', '8888bb55-e06e-4678-8eb5-f139d074a0a9'),
  ('f5000000-0000-0000-0000-000000000002', 'e3000000-0000-0000-0000-000000000001'),
  ('f5000000-0000-0000-0000-000000000002', '998c3112-6685-4a03-b5ca-c1c606977e6b'),
  ('f5000000-0000-0000-0000-000000000002', '82b6b7c4-a376-48a7-a066-45b8c9b20e9b'),
  ('f5000000-0000-0000-0000-000000000003', '82b6b7c4-a376-48a7-a066-45b8c9b20e9b'),
  ('f5000000-0000-0000-0000-000000000004', '82b6b7c4-a376-48a7-a066-45b8c9b20e9b'),
  ('f5000000-0000-0000-0000-000000000004', '8888bb55-e06e-4678-8eb5-f139d074a0a9');

-- The English catalogue (the lesson about the language): titles of the public tours.
insert into public.tour_translations (tour_id, lang, title, short_description, source) values
  ('f5000000-0000-0000-0000-000000000001', 'en', 'Son-Kul: three days in yurts', 'An alpine lake, nights in yurts and a horse ride across the summer pastures.', 'organizer'),
  ('f5000000-0000-0000-0000-000000000002', 'en', 'Trek to Lake Ala-Kul', 'Four days in the mountains above Karakol: a turquoise lake, a pass and hot springs.', 'organizer'),
  ('f5000000-0000-0000-0000-000000000003', 'en', 'Issyk-Kul in a weekend: Skazka and Jeti-Oguz', 'Two days on the south shore: the Skazka canyon, the Jeti-Oguz rocks and a night by the lake.', 'organizer'),
  ('f5000000-0000-0000-0000-000000000004', 'en', 'Issyk-Kul: two days in a yurt camp', 'Yurts by the water, a fire at sunset and a walk in the foothills.', 'organizer'),
  ('e5000000-0000-0000-0000-000000000001', 'en', 'Hike in the Ala-Archa gorge', 'A trek to the Ak-Sai waterfall near Bishkek.', 'organizer'),
  ('e5000000-0000-0000-0000-000000000003', 'en', 'Horse tour in Chon-Kemin', 'On horseback through the Chon-Kemin gorge.', 'organizer'),
  ('e5000000-0000-0000-0000-000000000004', 'en', 'Horse tour by Issyk-Kul', 'Two days on horseback along the south shore.', 'organizer'),
  ('e5000000-0000-0000-0000-000000000005', 'en', 'A walk around Bishkek', 'The city centre in half a day.', 'organizer'),
  ('e5000000-0000-0000-0000-000000000006', 'en', 'Karakol in one day', 'The Dungan mosque and the pier.', 'organizer'),
  ('e5000000-0000-0000-0000-000000000007', 'en', 'Burana Tower in one day', 'An ancient minaret and petroglyphs.', 'organizer')
on conflict (tour_id, lang) do nothing;

-- ---------- a rejected tour ----------
-- «Алтын Тоо» sent a tour without a programme and with one photo; the moderator
-- rejected it with two reasons and a note (the lesson about moderation fixes it).
insert into public.locations (id, region_id, name_ru, name_en, slug) values
  ('f2000000-0000-0000-0000-000000000005', 'f1000000-0000-0000-0000-000000000001', 'Кёль-Суу', 'Kel-Suu', 'kel-suu');
insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
  duration_hours, min_participants, max_participants, format, difficulty, min_age, start_point, end_point,
  included, not_included, what_to_bring, status, submitted_at, rejection_codes, rejection_reason)
values
  ('f5000000-0000-0000-0000-000000000005', 'e4000000-0000-0000-0000-000000000001', 'kel-suu-jeep',
   'Джип-тур на озеро Кёль-Суу', 'Два дня на внедорожниках к горному озеру у границы с Китаем.',
   'Едем на подготовленных внедорожниках через Нарын и долину Ак-Сай. Ночёвка в юрточном лагере, утром — пеший выход к озеру Кёль-Суу и прогулка на лодке между скал.',
   16000, 48, 3, 9, 'group', 'medium', 12, 'Бишкек', 'Бишкек',
   array['Внедорожник с водителем', 'Ночь в юрте', 'Питание', 'Пропуск в погранзону'],
   array['Прогулка на лодке', 'Личная страховка'],
   array['Паспорт', 'Тёплая куртка', 'Удобная обувь'],
   'rejected', now() - interval '2 days', array['no_program', 'photos'],
   'Добавьте программу по дням и ещё два-три фото маршрута.');
insert into public.tour_media (tour_id, url, is_cover, sort_order) values
  ('f5000000-0000-0000-0000-000000000005', '/demo/kyrgyzstan.jpg?photo=7-0', true, 0);
insert into public.tour_locations (tour_id, location_id) values
  ('f5000000-0000-0000-0000-000000000005', 'f2000000-0000-0000-0000-000000000005');
insert into public.tour_categories (tour_id, category_id) values
  ('f5000000-0000-0000-0000-000000000005', '998c3112-6685-4a03-b5ca-c1c606977e6b');
select public.i18n_apply_reference_dictionary_ky();

-- ---------- departures ----------
-- Son-Kul: one departure with seats left, one full, one empty. «Поход в ущелье
-- Ала-Арча» has none: the lesson about departures adds them.
insert into public.tour_departures (id, tour_id, starts_on, seats) values
  ('f7000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000001', current_date + 9, 10),
  ('f7000000-0000-0000-0000-000000000002', 'f5000000-0000-0000-0000-000000000001', current_date + 16, 6),
  ('f7000000-0000-0000-0000-000000000003', 'f5000000-0000-0000-0000-000000000001', current_date + 30, 10),
  ('f7000000-0000-0000-0000-000000000004', 'f5000000-0000-0000-0000-000000000002', current_date + 12, 8),
  ('f7000000-0000-0000-0000-000000000005', 'f5000000-0000-0000-0000-000000000002', current_date + 26, 8),
  ('f7000000-0000-0000-0000-000000000006', 'e5000000-0000-0000-0000-000000000004', current_date + 7, 6),
  ('f7000000-0000-0000-0000-000000000007', 'e5000000-0000-0000-0000-000000000004', current_date + 21, 6);

-- ---------- completed trips and reviews ----------
-- The seed's two trips of Nurbek: made-up contacts, and sent long ago — in
-- «Мои заявки» the newest come first, and those are his requests ahead.
update public.bookings set contact_phone = '+996 555 000 102', contact_email = 'nurbek@example.com',
  created_at = status_changed_at - interval '12 days'
where tourist_id = 'e0000000-0000-0000-0000-000000000005';

insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, contact_email, desired_date,
  participants_count, status, status_changed_at, created_at)
select v.id, v.tour_id, v.tourist_id, p.name, p.phone, u.email, current_date - v.days_ago,
  v.people, 'completed', now() - make_interval(days => v.days_ago - 1), now() - make_interval(days => v.days_ago + 12)
from (values
  ('f6000000-0000-0000-0000-000000000001'::uuid, 'f5000000-0000-0000-0000-000000000001'::uuid, 'f0000000-0000-0000-0000-000000000001'::uuid, 40, 2),
  ('f6000000-0000-0000-0000-000000000002'::uuid, 'f5000000-0000-0000-0000-000000000001'::uuid, 'f0000000-0000-0000-0000-000000000002'::uuid, 33, 1),
  ('f6000000-0000-0000-0000-000000000003'::uuid, 'f5000000-0000-0000-0000-000000000001'::uuid, 'f0000000-0000-0000-0000-000000000005'::uuid, 19, 3),
  -- Nurbek's completed trip without a review, his latest (the first in «Завершённые
  -- туры»): the lesson «Отзыв» leaves it.
  ('f6000000-0000-0000-0000-000000000004'::uuid, 'f5000000-0000-0000-0000-000000000001'::uuid, 'e0000000-0000-0000-0000-000000000005'::uuid, 3, 1),
  ('f6000000-0000-0000-0000-000000000005'::uuid, 'f5000000-0000-0000-0000-000000000002'::uuid, 'f0000000-0000-0000-0000-000000000003'::uuid, 44, 2),
  ('f6000000-0000-0000-0000-000000000006'::uuid, 'f5000000-0000-0000-0000-000000000002'::uuid, 'f0000000-0000-0000-0000-000000000004'::uuid, 44, 1),
  ('f6000000-0000-0000-0000-000000000007'::uuid, 'e5000000-0000-0000-0000-000000000001'::uuid, 'f0000000-0000-0000-0000-000000000005'::uuid, 15, 2),
  ('f6000000-0000-0000-0000-000000000008'::uuid, 'e5000000-0000-0000-0000-000000000001'::uuid, 'f0000000-0000-0000-0000-000000000002'::uuid, 12, 1),
  ('f6000000-0000-0000-0000-000000000009'::uuid, 'e5000000-0000-0000-0000-000000000004'::uuid, 'f0000000-0000-0000-0000-000000000001'::uuid, 25, 2),
  ('f6000000-0000-0000-0000-000000000010'::uuid, 'e5000000-0000-0000-0000-000000000004'::uuid, 'f0000000-0000-0000-0000-000000000003'::uuid, 18, 2),
  ('f6000000-0000-0000-0000-000000000020'::uuid, 'f5000000-0000-0000-0000-000000000004'::uuid, 'f0000000-0000-0000-0000-000000000004'::uuid, 13, 2),
  ('f6000000-0000-0000-0000-000000000021'::uuid, 'f5000000-0000-0000-0000-000000000004'::uuid, 'f0000000-0000-0000-0000-000000000005'::uuid, 13, 3),
  ('f6000000-0000-0000-0000-000000000022'::uuid, 'f5000000-0000-0000-0000-000000000004'::uuid, 'f0000000-0000-0000-0000-000000000002'::uuid, 6, 2),
  ('f6000000-0000-0000-0000-000000000023'::uuid, 'f5000000-0000-0000-0000-000000000003'::uuid, 'f0000000-0000-0000-0000-000000000001'::uuid, 2, 2)
) as v (id, tour_id, tourist_id, days_ago, people)
join public.profiles p on p.id = v.tourist_id
join auth.users u on u.id = v.tourist_id;

insert into public.reviews (booking_id, tour_id, organizer_id, tourist_id, rating, text, created_at)
select b.id, b.tour_id, t.organizer_id, b.tourist_id, v.rating, v.text, b.status_changed_at + interval '1 day'
from (values
  ('f6000000-0000-0000-0000-000000000001'::uuid, 5, 'Лучшие выходные за лето. Юрты тёплые, хозяйка кормила как родных, а рассвет над озером не забуду.'),
  ('f6000000-0000-0000-0000-000000000002'::uuid, 5, 'Всё чётко по программе: выехали вовремя, гид Айбек много рассказывал по дороге. Конная прогулка — отдельный восторг.'),
  ('f6000000-0000-0000-0000-000000000003'::uuid, 4, 'Очень красиво и душевно. Ночью на озере холодно — берите тёплые вещи, как и написано в описании.'),
  ('f6000000-0000-0000-0000-000000000005'::uuid, 5, 'Сложный, но невероятный маршрут. Портеры и гид — настоящие профессионалы, озеро стоит каждого шага.'),
  ('f6000000-0000-0000-0000-000000000006'::uuid, 4, 'Перевал дался тяжело, зато виды космические. Горячие источники в конце — лучшая награда.'),
  ('f6000000-0000-0000-0000-000000000007'::uuid, 5, 'Отличный поход на один день. Темп спокойный, успевали фотографировать, обед у водопада — супер.'),
  ('f6000000-0000-0000-0000-000000000008'::uuid, 4, 'Хороший маршрут рядом с городом. В выходной на тропе людно, но гид знал тихие места.'),
  ('f6000000-0000-0000-0000-000000000009'::uuid, 5, 'Первый раз села на лошадь — и ни разу не было страшно. Лагерь прямо у воды, купались на закате.'),
  ('f6000000-0000-0000-0000-000000000010'::uuid, 5, 'Каньон Сказка и берег Иссык-Куля верхом — это надо видеть. Лошади ухоженные, проводники внимательные.'),
  ('f6000000-0000-0000-0000-000000000020'::uuid, 5, 'Юрты в двух шагах от воды, тишина и звёзды. Отдохнули лучше, чем за неделю в городе.'),
  ('f6000000-0000-0000-0000-000000000021'::uuid, 5, 'Ездили с детьми — им понравились сап-доски и костёр. Кормят вкусно, в юртах чисто.'),
  ('f6000000-0000-0000-0000-000000000022'::uuid, 4, 'Хороший лагерь и доброжелательные хозяева. Дорога из Бишкека долгая, зато виды по пути отличные.'),
  ('f6000000-0000-0000-0000-000000000023'::uuid, 5, 'За два дня увидели и Сказку, и Джети-Огуз. Всё организовано чётко, гид Эрлан — отличный рассказчик.')
) as v (booking_id, rating, text)
join public.bookings b on b.id = v.booking_id
join public.tours t on t.id = b.tour_id;
-- One review has the organizer's answer; the reviews of «Ала-Тоо Трек» have
-- none: the lesson about the organizer's profile answers one.
update public.reviews set
  organizer_reply = 'Бегимай, спасибо! Передали ваши слова Гульнаре-эже — ждём вас снова.',
  organizer_replied_at = created_at + interval '1 day'
where booking_id = 'f6000000-0000-0000-0000-000000000001';

-- ---------- bookings ahead ----------
-- Accepted ones fill the departures: Son-Kul in 9 days has seats left, in 16
-- days it is full.
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, contact_email, desired_date,
  participants_count, comment, status, status_changed_at, created_at, departure_id)
select v.id, d.tour_id, v.tourist_id, p.name, p.phone, u.email, d.starts_on,
  v.people, v.comment, v.status, now() - make_interval(hours => v.hours_ago - 1), now() - make_interval(hours => v.hours_ago), d.id
from (values
  ('f6000000-0000-0000-0000-000000000011'::uuid, 'f7000000-0000-0000-0000-000000000001'::uuid, 'f0000000-0000-0000-0000-000000000004'::uuid, 2, null, 'accepted', 96),
  ('f6000000-0000-0000-0000-000000000012'::uuid, 'f7000000-0000-0000-0000-000000000001'::uuid, 'f0000000-0000-0000-0000-000000000003'::uuid, 2, null, 'accepted', 72),
  ('f6000000-0000-0000-0000-000000000013'::uuid, 'f7000000-0000-0000-0000-000000000002'::uuid, 'f0000000-0000-0000-0000-000000000005'::uuid, 4, null, 'accepted', 120),
  ('f6000000-0000-0000-0000-000000000014'::uuid, 'f7000000-0000-0000-0000-000000000002'::uuid, 'f0000000-0000-0000-0000-000000000002'::uuid, 2, null, 'accepted', 100),
  -- Nurbek: a confirmed booking (the organizer's contacts, the chat) …
  ('f6000000-0000-0000-0000-000000000015'::uuid, 'f7000000-0000-0000-0000-000000000006'::uuid, 'e0000000-0000-0000-0000-000000000005'::uuid, 2,
   'Едем вдвоём с братом, в седле впервые.', 'accepted', 50),
  -- … and «Алтын Тоо»'s new requests: one on a departure …
  ('f6000000-0000-0000-0000-000000000016'::uuid, 'f7000000-0000-0000-0000-000000000001'::uuid, 'f0000000-0000-0000-0000-000000000001'::uuid, 2,
   'Здравствуйте! Можно ли взять с собой ребёнка 8 лет?', 'new', 3)
) as v (id, departure_id, tourist_id, people, comment, status, hours_ago)
join public.tour_departures d on d.id = v.departure_id
join public.profiles p on p.id = v.tourist_id
join auth.users u on u.id = v.tourist_id;

-- Two travellers wait for a seat on the full departure («ждут место: 2»).
insert into public.departure_waitlist (departure_id, user_id) values
  ('f7000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000001'),
  ('f7000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000004');

-- … one on another date, and Nurbek's own «Ожидает подтверждения».
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, contact_email, desired_date,
  participants_count, comment, status, status_changed_at, created_at)
select v.id, v.tour_id, v.tourist_id, p.name, p.phone, u.email, current_date + v.in_days,
  v.people, v.comment, 'new', now() - make_interval(hours => v.hours_ago), now() - make_interval(hours => v.hours_ago)
from (values
  ('f6000000-0000-0000-0000-000000000017'::uuid, 'e5000000-0000-0000-0000-000000000001'::uuid, 'f0000000-0000-0000-0000-000000000002'::uuid, 5, 3,
   'Нас трое коллег, хотим в субботу. Есть ли трансфер от филармонии?', 6),
  ('f6000000-0000-0000-0000-000000000018'::uuid, 'e5000000-0000-0000-0000-000000000006'::uuid, 'e0000000-0000-0000-0000-000000000005'::uuid, 14, 1,
   null, 20)
) as v (id, tour_id, tourist_id, in_days, people, comment, hours_ago)
join public.profiles p on p.id = v.tourist_id
join auth.users u on u.id = v.tourist_id;

-- «Группа друзей»: Asel gathered three friends for Ala-Kul and sent one request
-- for four (the fourth has no account).
insert into public.group_trips (id, code, tour_id, host_id, desired_date, seats, note, status, created_at)
values ('f8000000-0000-0000-0000-000000000001', 'f80000000000000000a1', 'f5000000-0000-0000-0000-000000000002',
  'f0000000-0000-0000-0000-000000000003', current_date + 12, 4, 'Идём компанией с работы.', 'gathering', now() - interval '3 days');
insert into public.group_trip_members (trip_id, user_id, status, seats, invited_by, created_at) values
  ('f8000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000003', 'joined', 2, 'f0000000-0000-0000-0000-000000000003', now() - interval '3 days'),
  ('f8000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000004', 'joined', 1, 'f0000000-0000-0000-0000-000000000003', now() - interval '2 days'),
  ('f8000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000005', 'joined', 1, 'f0000000-0000-0000-0000-000000000003', now() - interval '2 days');
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, contact_email, desired_date,
  participants_count, comment, status, status_changed_at, created_at, departure_id, group_trip_id)
values ('f6000000-0000-0000-0000-000000000019', 'f5000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000003',
  'Асель Жумабаева', '+996 555 000 105', 'asel@example.com', current_date + 12, 4, 'Идём компанией с работы.',
  'new', now() - interval '1 hour', now() - interval '1 hour', 'f7000000-0000-0000-0000-000000000004',
  'f8000000-0000-0000-0000-000000000001');
update public.group_trips set booking_id = 'f6000000-0000-0000-0000-000000000019', status = 'requested'
where id = 'f8000000-0000-0000-0000-000000000001';
update public.group_trip_members set covered_by = 'f6000000-0000-0000-0000-000000000019'
where trip_id = 'f8000000-0000-0000-0000-000000000001';

-- The emails these rows queued are not for anyone.
delete from public.booking_emails;

commit;
