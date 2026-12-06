-- Ядро опыта (XP) путешественника: итог, скрытый журнал, лиги, достижения
-- (docs/xp.md; ТЗ «Опыт, лиги, достижения и Батл областей», задача 1 плана).
--
-- Итог человека — traveller_xp.total, его видит он сам и (по видимости
-- профиля) другие. Откуда взялся каждый балл — журнал xp_ledger, его видят
-- только модераторы и админ (staff_xp_ledger). Все начисления и снятия идут
-- через одну внутреннюю функцию xp_award (и отмену xp_reverse): строка в
-- журнал, итог и лига под блокировкой строки traveller_xp, события для
-- уведомлений — в xp_events. Источники опыта (туры, отзывы, конкурсы, заявки
-- на походы, приглашения), батл и награды подключаются следующими задачами
-- через эти функции, не меняя друг друга.
--
--   таблицы:  traveller_xp, xp_ledger, xp_rules, xp_leagues, xp_achievements,
--             xp_user_achievements, xp_place_tags, xp_claims, xp_claim_photos,
--             battle_regions, xp_restrictions, xp_events
--   внутри:   xp_award, xp_reverse, xp_reverse_source, xp_unlock_achievement,
--             xp_league_for, xp_is_staff, xp_is_admin, _xp_apply
--   сайт:     get_my_xp, get_traveller_xp (и гость), get_xp_catalog (и гость),
--             mark_xp_events_seen, staff_xp_adjust, staff_xp_reverse,
--             staff_xp_ledger, staff_xp_restrict
--   ещё:      раздел «Достижения» в profile_privacy (save_profile_privacy
--             получает p_achievements), флаги battle, xp_claims, league_discounts

-- ====================================================================
-- Справочники
-- ====================================================================

-- Лиги (ТЗ, раздел 6). Порог — общий опыт «от»; названия ru/en/ky; награды:
-- esim_percent — скидка на eSIM, organizer_discounts — скидки организаторов
-- «от этой лиги», experienced_badge — значок «Опытный турист» в заявке,
-- special_frame — особая рамка.
create table public.xp_leagues (
  code text primary key,
  sort integer not null unique,
  threshold integer not null unique check (threshold >= 0),
  color_token text not null,
  names jsonb not null,
  perks jsonb not null default '{}'::jsonb
);

insert into public.xp_leagues (code, sort, threshold, color_token, names, perks) values
  ('bronze', 1, 0, '--league-bronze',
    '{"ru": "Бронза", "en": "Bronze", "ky": "Коло"}',
    '{"esim_percent": 0, "organizer_discounts": false, "experienced_badge": false, "special_frame": false}'),
  ('silver', 2, 300, '--league-silver',
    '{"ru": "Серебро", "en": "Silver", "ky": "Күмүш"}',
    '{"esim_percent": 3, "organizer_discounts": false, "experienced_badge": false, "special_frame": false}'),
  ('gold', 3, 1000, '--league-gold',
    '{"ru": "Золото", "en": "Gold", "ky": "Алтын"}',
    '{"esim_percent": 5, "organizer_discounts": true, "experienced_badge": true, "special_frame": false}'),
  ('platinum', 4, 2500, '--league-platinum',
    '{"ru": "Платина", "en": "Platinum", "ky": "Платина"}',
    '{"esim_percent": 7, "organizer_discounts": true, "experienced_badge": true, "special_frame": false}'),
  ('diamond', 5, 5000, '--league-diamond',
    '{"ru": "Алмаз", "en": "Diamond", "ky": "Алмаз"}',
    '{"esim_percent": 10, "organizer_discounts": true, "experienced_badge": true, "special_frame": false}'),
  ('legend', 6, 10000, '--league-legend',
    '{"ru": "Легенда Тянь-Шаня", "en": "Tian Shan Legend", "ky": "Теңир-Тоо легендасы"}',
    '{"esim_percent": 12, "organizer_discounts": true, "experienced_badge": true, "special_frame": true}');

-- Правила (ТЗ, разделы 5.1–5.3). params.kind: earn — «как заработать» (5.1),
-- claim — опыт за заявку на поход (5.2), limit — пределы и лимиты, не опыт.
-- Изменение правила не пересчитывает прошлое: начисления уже в журнале.
create table public.xp_rules (
  code text primary key,
  amount integer not null,
  enabled boolean not null default true,
  params jsonb not null default '{}'::jsonb,
  check (params ->> 'kind' in ('earn', 'claim', 'limit'))
);

insert into public.xp_rules (code, amount, params) values
  -- 5.1. Автоматически, за подтверждённое на сайте
  ('tour_completed', 100, '{"kind": "earn", "sort": 1}'),
  ('tour_multiday', 50, '{"kind": "earn", "sort": 2, "min_days": 2}'),
  ('tour_altitude', 50, '{"kind": "earn", "sort": 3, "min_altitude": 3000, "high_altitude": 4000, "high_amount": 100}'),
  ('new_region', 50, '{"kind": "earn", "sort": 4}'),
  ('review', 30, '{"kind": "earn", "sort": 5, "min_length": 60}'),
  ('contest_entry', 20, '{"kind": "earn", "sort": 6, "max_per_contest": 3}'),
  ('contest_winner', 300, '{"kind": "earn", "sort": 7, "places": [300, 150, 75]}'),
  ('friend_trip', 100, '{"kind": "earn", "sort": 8, "max_per_month": 10}'),
  ('group_trip', 30, '{"kind": "earn", "sort": 9}'),
  -- 5.2. Заявки на походы (проверяет модератор)
  ('claim_base', 40, '{"kind": "claim", "sort": 10, "below_altitude": 3000}'),
  ('claim_3000', 80, '{"kind": "claim", "sort": 11, "min_altitude": 3000}'),
  ('claim_4000', 150, '{"kind": "claim", "sort": 12, "min_altitude": 4000}'),
  ('claim_5000', 300, '{"kind": "claim", "sort": 13, "min_altitude": 5000}'),
  ('claim_multiday', 60, '{"kind": "claim", "sort": 14, "min_days": 3}'),
  ('claim_winter', 40, '{"kind": "claim", "sort": 15, "months": [12, 1, 2]}'),
  -- 5.2, 5.3, 5.4 и решения владельца: пределы
  ('claim_adjust_percent', 50, '{"kind": "limit"}'),
  ('claims_per_week', 5, '{"kind": "limit"}'),
  ('claims_pending_max', 3, '{"kind": "limit"}'),
  ('claim_place_per_year', 1, '{"kind": "limit"}'),
  ('claim_max_age_days', 730, '{"kind": "limit"}'),
  ('claim_min_account_age_days', 7, '{"kind": "limit"}'),
  ('moderator_action_max', 500, '{"kind": "limit"}'),
  ('moderator_daily_max', 2000, '{"kind": "limit"}'),
  ('tourist_mark_delay_days', 7, '{"kind": "limit"}'),
  ('battle_top_per_region', 50, '{"kind": "limit"}');

-- Достижения (ТЗ, раздел 7). Условие — это код (задачи 5, 6, 8, 11 решают,
-- когда выдать); админ меняет только enabled, бонус и тексты. В share_texts
-- {region} и {season} подставляет картинка «поделиться».
create table public.xp_achievements (
  code text primary key,
  enabled boolean not null default true,
  bonus integer not null default 0 check (bonus >= 0),
  rarity text not null check (rarity in ('common', 'rare', 'epic', 'legendary')),
  names jsonb not null,
  descriptions jsonb not null,
  share_texts jsonb not null,
  sort integer not null unique
);

insert into public.xp_achievements (code, sort, bonus, rarity, names, descriptions, share_texts) values
  ('first_tour', 1, 50, 'common',
    '{"ru": "Первый шаг", "en": "First step", "ky": "Биринчи кадам"}',
    '{"ru": "Первый пройденный тур", "en": "Your first completed tour", "ky": "Биринчи өткөн тур"}',
    '{"ru": "Мой первый тур с Tourricon — и это только начало 🏔", "en": "My first tour with Tourricon — and it''s only the beginning 🏔", "ky": "Tourricon менен биринчи турум — бул башталышы гана 🏔"}'),
  ('tours_5', 2, 100, 'common',
    '{"ru": "Бывалый", "en": "Seasoned", "ky": "Тажрыйбалуу"}',
    '{"ru": "5 пройденных туров", "en": "5 completed tours", "ky": "5 өткөн тур"}',
    '{"ru": "5 туров по Кыргызстану. Кто со мной на шестой?", "en": "5 tours around Kyrgyzstan. Who''s with me for the sixth?", "ky": "Кыргызстан боюнча 5 тур. Алтынчысына ким мени менен?"}'),
  ('tours_20', 3, 300, 'rare',
    '{"ru": "Свой в горах", "en": "At home in the mountains", "ky": "Тоодо өз киши"}',
    '{"ru": "20 пройденных туров", "en": "20 completed tours", "ky": "20 өткөн тур"}',
    '{"ru": "20 туров — горы уже узнают меня", "en": "20 tours — the mountains already know me", "ky": "20 тур — тоолор мени тааный баштады"}'),
  ('regions_3', 4, 75, 'common',
    '{"ru": "Три области", "en": "Three regions", "ky": "Үч облус"}',
    '{"ru": "Туры в 3 областях Кыргызстана", "en": "Tours in 3 regions of Kyrgyzstan", "ky": "Кыргызстандын 3 облусунда тур"}',
    '{"ru": "Уже 3 области Кыргызстана. Какая следующая?", "en": "3 regions of Kyrgyzstan already. Which one is next?", "ky": "Кыргызстандын 3 облусу артта. Кийинкиси кайсы?"}'),
  ('regions_all', 5, 500, 'legendary',
    '{"ru": "Весь Кыргызстан", "en": "All of Kyrgyzstan", "ky": "Бүт Кыргызстан"}',
    '{"ru": "Туры во всех 7 областях", "en": "Tours in all 7 regions", "ky": "Бардык 7 облуста тур"}',
    '{"ru": "Я побывал во всех областях Кыргызстана!", "en": "I''ve been to every region of Kyrgyzstan!", "ky": "Кыргызстандын бардык облустарында болдум!"}'),
  ('issyk_kul', 6, 30, 'common',
    '{"ru": "Жемчужина", "en": "The Pearl", "ky": "Бермет"}',
    '{"ru": "Тур или поход к Иссык-Кулю", "en": "A tour or a hike at Issyk-Kul", "ky": "Ысык-Көлгө тур же жөө жүрүш"}',
    '{"ru": "Иссык-Куль — отмечено ✅", "en": "Issyk-Kul — checked ✅", "ky": "Ысык-Көл — белгиленди ✅"}'),
  ('son_kul', 7, 50, 'rare',
    '{"ru": "Небесное озеро", "en": "Heavenly lake", "ky": "Асман көлү"}',
    '{"ru": "Тур или поход на Сон-Куль", "en": "A tour or a hike to Son-Kul", "ky": "Соң-Көлгө тур же жөө жүрүш"}',
    '{"ru": "Ночь у Сон-Куля. Звёзды ближе, чем кажется", "en": "A night at Son-Kul. The stars are closer than you think", "ky": "Соң-Көлдөгү түн. Жылдыздар ойлогондон да жакын"}'),
  ('alt_3000', 8, 50, 'common',
    '{"ru": "Выше облаков", "en": "Above the clouds", "ky": "Булуттан бийик"}',
    '{"ru": "Высота 3000 м и выше", "en": "An altitude of 3,000 m or more", "ky": "3000 м жана андан бийик"}',
    '{"ru": "3000 метров над уровнем моря — есть!", "en": "3,000 metres above sea level — done!", "ky": "Деңиз деңгээлинен 3000 метр бийик — бар!"}'),
  ('alt_4000', 9, 150, 'rare',
    '{"ru": "Четырёхтысячник", "en": "Four-thousander", "ky": "Төрт миңдик"}',
    '{"ru": "Высота 4000 м и выше", "en": "An altitude of 4,000 m or more", "ky": "4000 м жана андан бийик"}',
    '{"ru": "Мой первый четырёхтысячник 🏔", "en": "My first four-thousander 🏔", "ky": "Менин биринчи төрт миңдигим 🏔"}'),
  ('alt_5000', 10, 400, 'epic',
    '{"ru": "Пятитысячник", "en": "Five-thousander", "ky": "Беш миңдик"}',
    '{"ru": "Высота 5000 м и выше", "en": "An altitude of 5,000 m or more", "ky": "5000 м жана андан бийик"}',
    '{"ru": "5000+. Горы, спасибо!", "en": "5000+. Thank you, mountains!", "ky": "5000+. Тоолор, рахмат!"}'),
  ('lenin_peak', 11, 1000, 'legendary',
    '{"ru": "Пик Ленина", "en": "Lenin Peak", "ky": "Ленин чокусу"}',
    '{"ru": "Одобренная заявка на пик Ленина (7134 м)", "en": "An approved claim for Lenin Peak (7,134 m)", "ky": "Ленин чокусуна (7134 м) жактырылган арыз"}',
    '{"ru": "Пик Ленина. Без слов.", "en": "Lenin Peak. No words.", "ky": "Ленин чокусу. Сөз жок."}'),
  ('winter', 12, 75, 'rare',
    '{"ru": "Зимний ходок", "en": "Winter walker", "ky": "Кышкы саякатчы"}',
    '{"ru": "Тур или поход зимой (декабрь–февраль)", "en": "A tour or a hike in winter (December–February)", "ky": "Кышында тур же жөө жүрүш (декабрь–февраль)"}',
    '{"ru": "Горы зимой — это отдельная любовь ❄️", "en": "Mountains in winter are a love of their own ❄️", "ky": "Кышкы тоолор — өзгөчө сүйүү ❄️"}'),
  ('tent', 13, 50, 'common',
    '{"ru": "Под звёздами", "en": "Under the stars", "ky": "Жылдыздар астында"}',
    '{"ru": "Ночёвка в палатке или многодневный тур", "en": "A night in a tent or a multi-day tour", "ky": "Чатырда түнөө же көп күндүк тур"}',
    '{"ru": "Ночь в палатке под звёздами Тянь-Шаня", "en": "A night in a tent under the stars of the Tian Shan", "ky": "Теңир-Тоонун жылдыздары астында чатырда түнөдүм"}'),
  ('reviewer', 14, 75, 'common',
    '{"ru": "Голос путешественника", "en": "Traveller''s voice", "ky": "Саякатчынын үнү"}',
    '{"ru": "5 отзывов о турах", "en": "5 tour reviews", "ky": "Турлар тууралуу 5 пикир"}',
    '{"ru": "Мои 5 отзывов помогают другим выбрать тур", "en": "My 5 reviews help others choose a tour", "ky": "Менин 5 пикирим башкаларга тур тандоого жардам берет"}'),
  ('photographer', 15, 30, 'common',
    '{"ru": "Фотограф", "en": "Photographer", "ky": "Фотограф"}',
    '{"ru": "Работа в конкурсе прошла модерацию", "en": "A contest entry passed moderation", "ky": "Сынактагы сүрөтүң модерациядан өттү"}',
    '{"ru": "Моё фото — в конкурсе Tourricon", "en": "My photo is in a Tourricon contest", "ky": "Менин сүрөтүм — Tourricon сынагында"}'),
  ('champion', 16, 200, 'epic',
    '{"ru": "Чемпион", "en": "Champion", "ky": "Чемпион"}',
    '{"ru": "1–3 место в конкурсе", "en": "1st–3rd place in a contest", "ky": "Сынакта 1–3-орун"}',
    '{"ru": "Призёр фотоконкурса Tourricon 🏆", "en": "Tourricon photo contest prize-winner 🏆", "ky": "Tourricon фотосынагынын байге ээси 🏆"}'),
  ('inviter', 17, 200, 'rare',
    '{"ru": "Проводник", "en": "Guide", "ky": "Жол көрсөткүч"}',
    '{"ru": "3 приглашённых друга прошли тур", "en": "3 invited friends completed a tour", "ky": "Чакырган 3 досуң турга барды"}',
    '{"ru": "Трое друзей поехали в горы благодаря мне", "en": "Three friends went to the mountains thanks to me", "ky": "Үч досум мен аркылуу тоого барды"}'),
  ('group_leader', 18, 75, 'common',
    '{"ru": "Вожак", "en": "Pack leader", "ky": "Топ башчы"}',
    '{"ru": "Собрал поездку вместе, и она состоялась", "en": "Gathered a group trip and it took place", "ky": "Чогуу сапар уюштурдуң жана ал өттү"}',
    '{"ru": "Собрал друзей — и мы поехали!", "en": "Gathered my friends — and off we went!", "ky": "Досторду чогулттум — жана жолго чыктык!"}'),
  ('battle_join', 19, 20, 'common',
    '{"ru": "На поле боя", "en": "On the battlefield", "ky": "Майданда"}',
    '{"ru": "Вышел на батл", "en": "Joined the battle", "ky": "Баттлга чыктың"}',
    '{"ru": "Я в Батле областей за {region}! Поддержите", "en": "I''m in the Battle of Regions for {region}! Support us", "ky": "Мен Облустар баттлында {region} үчүн! Колдоп койгула"}'),
  ('season_top10', 20, 150, 'rare',
    '{"ru": "Десятка сезона", "en": "Season top 10", "ky": "Сезондун ондугу"}',
    '{"ru": "Топ-10 своей области по итогам сезона", "en": "Top 10 of your region at the end of a season", "ky": "Сезондун жыйынтыгы боюнча облусуңдун мыкты 10дугунда"}',
    '{"ru": "Топ-10 {region} в сезоне {season}", "en": "Top 10 of {region} in season {season}", "ky": "{season} сезонунда {region} боюнча мыкты 10дукта"}'),
  ('season_champion', 21, 400, 'epic',
    '{"ru": "Защитник области", "en": "Region defender", "ky": "Облус коргоочусу"}',
    '{"ru": "Первое место в своей области по итогам сезона", "en": "First in your region at the end of a season", "ky": "Сезондун жыйынтыгы боюнча облусуңда биринчи орун"}',
    '{"ru": "Лучший в {region} в сезоне {season}! 🥇", "en": "The best in {region} in season {season}! 🥇", "ky": "{season} сезонунда {region} боюнча эң мыктысы! 🥇"}'),
  ('region_winner', 22, 100, 'rare',
    '{"ru": "Область-победитель", "en": "Winning region", "ky": "Жеңүүчү облус"}',
    '{"ru": "Твоя область выиграла сезон, и у тебя есть очки сезона", "en": "Your region won the season and you have season points", "ky": "Облусуң сезонду утту жана сенин да сезондук упайларың бар"}',
    '{"ru": "{region} — победитель сезона {season}!", "en": "{region} — winner of season {season}!", "ky": "{region} — {season} сезонунун жеңүүчүсү!"}'),
  ('pioneer', 23, 50, 'rare',
    '{"ru": "Первопроходец", "en": "Pioneer", "ky": "Алгачкылардан"}',
    '{"ru": "Среди первых 100 участников батла", "en": "Among the first 100 battle participants", "ky": "Баттлдын алгачкы 100 катышуучусунун бири"}',
    '{"ru": "Я был в числе первых 100 в Батле областей", "en": "I was among the first 100 in the Battle of Regions", "ky": "Мен Облустар баттлынын алгачкы 100 катышуучусунун биримин"}'),
  ('legend', 24, 0, 'legendary',
    '{"ru": "Легенда Тянь-Шаня", "en": "Tian Shan Legend", "ky": "Теңир-Тоо легендасы"}',
    '{"ru": "Лига «Легенда Тянь-Шаня»", "en": "The «Tian Shan Legend» league", "ky": "«Теңир-Тоо легендасы» лигасы"}',
    '{"ru": "Легенда Тянь-Шаня. 10 000 XP опыта", "en": "Tian Shan Legend. 10,000 XP", "ky": "Теңир-Тоо легендасы. 10 000 XP тажрыйба"}');

-- Области батла (ТЗ, раздел 8.1): 9 «домашних» областей, не справочник
-- regions (тот — куда едут туры, его правит админ). region_id — только для
-- достижений «туры в N областях» и new_region (задача 5): у 7 областей,
-- у двух городов — нет. Коды — те же, что BattleRegionCode карты (задача 2).
create table public.battle_regions (
  code text primary key,
  sort integer not null unique,
  names jsonb not null,
  region_id uuid references public.regions (id) on delete set null,
  is_city boolean not null default false
);
create unique index battle_regions_region_idx on public.battle_regions (region_id) where region_id is not null;

insert into public.battle_regions (code, sort, is_city, names) values
  ('bishkek', 1, true, '{"ru": "Бишкек", "en": "Bishkek", "ky": "Бишкек"}'),
  ('osh_city', 2, true, '{"ru": "Ош (город)", "en": "Osh (city)", "ky": "Ош (шаар)"}'),
  ('chui', 3, false, '{"ru": "Чуйская область", "en": "Chüy Region", "ky": "Чүй облусу"}'),
  ('issyk_kul', 4, false, '{"ru": "Иссык-Кульская область", "en": "Issyk-Kul Region", "ky": "Ысык-Көл облусу"}'),
  ('naryn', 5, false, '{"ru": "Нарынская область", "en": "Naryn Region", "ky": "Нарын облусу"}'),
  ('talas', 6, false, '{"ru": "Таласская область", "en": "Talas Region", "ky": "Талас облусу"}'),
  ('jalal_abad', 7, false, '{"ru": "Джалал-Абадская область", "en": "Jalal-Abad Region", "ky": "Жалал-Абад облусу"}'),
  ('osh', 8, false, '{"ru": "Ошская область", "en": "Osh Region", "ky": "Ош облусу"}'),
  ('batken', 9, false, '{"ru": "Баткенская область", "en": "Batken Region", "ky": "Баткен облусу"}');

-- Связь с regions — по тем же признакам, что схема регионов каталога
-- (src/components/tours/catalog/regions.ts, regionTile): по slug или русскому
-- названию; регионы заводит админ руками. Не нашлось — null, админ поправит.
with matched as (
  select b.code,
    (select r.id from public.regions r
     where case b.code
       when 'chui' then lower(r.name_ru) like '%чуй%' or lower(r.slug) like 'chu%'
       when 'issyk_kul' then lower(r.name_ru) like '%иссык%' or lower(r.name_ru) like '%ысык%' or lower(r.slug) like 'issyk%'
       when 'naryn' then lower(r.name_ru) like '%нарын%' or lower(r.slug) like 'naryn%'
       when 'talas' then lower(r.name_ru) like '%талас%' or lower(r.slug) like 'talas%'
       when 'jalal_abad' then lower(r.name_ru) like '%джалал%' or lower(r.name_ru) like '%жалал%' or lower(r.slug) like 'jalal%'
       when 'osh' then (lower(r.name_ru) like '%ошск%' or lower(r.slug) in ('osh', 'osh-region'))
         and lower(btrim(r.name_ru)) !~ '^(г\.?\s*|город\s+)?ош$'
       when 'batken' then lower(r.name_ru) like '%баткен%' or lower(r.slug) like 'batken%'
       else false
     end
     order by r.created_at, r.id
     limit 1) as region_id
  from public.battle_regions b
  where not b.is_city
)
update public.battle_regions b set region_id = m.region_id
from matched m
where m.code = b.code and m.region_id is not null;

-- Места, которые узнают достижения issyk_kul, son_kul, lenin_peak (задачи 5
-- и 6 — одинаково). Засеяно по названиям мест; админ добавит остальные.
create table public.xp_place_tags (
  location_id uuid not null references public.locations (id) on delete cascade,
  tag text not null check (tag in ('issyk_kul', 'son_kul', 'lenin_peak')),
  primary key (location_id, tag)
);

-- Правило по названиям места (ru, en, ky): какие теги оно получает. Одно на
-- засев здесь и на места, которые админ добавит потом.
create or replace function public._xp_place_tags_for(p_ru text, p_en text, p_ky text)
returns text[]
language sql
immutable
set search_path = public
as $$
  select coalesce(array_agg(t.tag order by t.tag) filter (where t.ok), '{}')
  from (values
    ('issyk_kul', lower(coalesce(p_ru, '')) ~ '(иссык|ыссык)[- ]?кул'
                  or lower(coalesce(p_en, '')) ~ '(iss?yk|ysyk)[- ]?k[uoö]l'
                  or lower(coalesce(p_ky, '')) ~ 'ысык[- ]?көл'),
    ('son_kul', lower(coalesce(p_ru, '')) ~ 'сон[- ]?кул'
                or lower(coalesce(p_en, '')) ~ 'so[n]g?[- ]?k[uoö]l'
                or lower(coalesce(p_ky, '')) ~ 'соң[- ]?көл'),
    -- Только сама вершина: не «Базовый лагерь пика Ленина», не «село Ленинское».
    ('lenin_peak', lower(btrim(coalesce(p_ru, ''))) ~ '^(пик|вершина)\s+ленина(\s*\(.*\))?$'
                   or lower(btrim(coalesce(p_en, ''))) ~ '^(lenin\s+peak|peak\s+lenin)(\s*\(.*\))?$'
                   or lower(btrim(coalesce(p_ky, ''))) ~ '^ленин\s+чокусу(\s*\(.*\))?$')
  ) t(tag, ok)
$$;

insert into public.xp_place_tags (location_id, tag)
select l.id, t.tag
from public.locations l
cross join lateral unnest(public._xp_place_tags_for(l.name_ru, l.name_en, l.names ->> 'ky')) t(tag)
on conflict do nothing;

-- ====================================================================
-- Опыт человека и журнал
-- ====================================================================

create table public.traveller_xp (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  total integer not null default 0 check (total >= 0),
  league_code text not null default 'bronze' references public.xp_leagues (code) on update cascade,
  updated_at timestamptz not null default now()
);

-- Журнал. amount — реально начисленное или снятое (снятие больше итога
-- записывается тем, что снято). Отмена — строка с −amount и reverses_id;
-- у отменённой строки reversed_by. source_ref — id источника текстом
-- (заявка, отзыв, работа, заявка на поход, код достижения).
create table public.xp_ledger (
  id bigserial primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  amount integer not null,
  source text not null check (source in ('booking', 'review', 'contest_entry', 'contest_result', 'claim',
    'manual', 'achievement', 'invite', 'group_trip', 'backfill')),
  source_ref text,
  rule_code text not null,
  actor_id uuid references public.profiles (id) on delete set null,
  reason_code text,
  comment text,
  reverses_id bigint references public.xp_ledger (id) on delete set null,
  reversed_by bigint references public.xp_ledger (id) on delete set null,
  created_at timestamptz not null default now()
);
-- Одно действующее начисление на правило и источник (ручные — без этого).
create unique index xp_ledger_one_active_idx on public.xp_ledger (user_id, rule_code, source_ref)
  where reverses_id is null and reversed_by is null and source <> 'manual';
create index xp_ledger_user_idx on public.xp_ledger (user_id, id desc);
create index xp_ledger_source_idx on public.xp_ledger (source, source_ref);
create index xp_ledger_actor_idx on public.xp_ledger (actor_id, created_at) where actor_id is not null;
create index xp_ledger_created_idx on public.xp_ledger (created_at);

create table public.xp_user_achievements (
  user_id uuid not null references public.profiles (id) on delete cascade,
  code text not null references public.xp_achievements (code) on update cascade on delete cascade,
  unlocked_at timestamptz not null default now(),
  ledger_id bigint references public.xp_ledger (id) on delete set null,
  primary key (user_id, code)
);

-- События для уведомлений и поздравлений: задачи пишут, задача 11
-- доставляет (delivered_at), задача 9 показывает (seen_at). quiet — без
-- уведомлений (опыт задним числом).
create table public.xp_events (
  id bigserial primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind ~ '^(league_up|league_down|achievement_unlocked|claim_decided|season_result|battle_[a-z_]+)$'),
  payload jsonb not null default '{}'::jsonb,
  quiet boolean not null default false,
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  seen_at timestamptz
);
create index xp_events_unseen_idx on public.xp_events (user_id, id) where seen_at is null and not quiet;
create index xp_events_undelivered_idx on public.xp_events (id) where delivered_at is null and not quiet;

-- Закрытый доступ к батлу или к заявкам на походы (ТЗ, 11.1, 11.4).
create table public.xp_restrictions (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  battle_banned_until timestamptz,
  claims_banned_until timestamptz,
  -- Последнее действие (любого вида).
  reason text,
  "by" uuid references public.profiles (id) on delete set null,
  at timestamptz not null default now(),
  -- Причина и автор каждого вида отдельно: закрытие одного не стирает другое.
  battle_reason text,
  battle_set_by uuid references public.profiles (id) on delete set null,
  claims_reason text,
  claims_set_by uuid references public.profiles (id) on delete set null
);

-- Заявки на походы (ТЗ, 5.2, 14) — только таблицы; функции — задача 6.
create table public.xp_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('peak', 'pass', 'lake', 'multiday', 'tent', 'winter')),
  location_id uuid references public.locations (id) on delete set null,
  place_text text check (char_length(place_text) <= 200),
  region_code text references public.battle_regions (code) on update cascade,
  hike_date date not null,
  altitude integer check (altitude between 0 and 8000),
  days integer check (days between 1 and 60),
  description text not null default '' check (char_length(description) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'info_requested', 'approved', 'rejected')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  reason_code text,
  staff_comment text,
  xp_awarded integer,
  claimed_by uuid references public.profiles (id) on delete set null,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  check (location_id is not null or nullif(btrim(place_text), '') is not null)
);
create index xp_claims_user_idx on public.xp_claims (user_id, created_at desc);
create index xp_claims_queue_idx on public.xp_claims (created_at) where status in ('pending', 'info_requested');

create table public.xp_claim_photos (
  id bigserial primary key,
  claim_id uuid not null references public.xp_claims (id) on delete cascade,
  path text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  exif jsonb,
  created_at timestamptz not null default now(),
  unique (claim_id, path)
);
create index xp_claim_photos_sha_idx on public.xp_claim_photos (sha256);

-- ====================================================================
-- Права на таблицы (docs/dual-mode.md): сначала забрать всё, потом выдать
-- ====================================================================
revoke all on public.xp_leagues, public.xp_rules, public.xp_achievements, public.battle_regions,
  public.xp_place_tags, public.traveller_xp, public.xp_ledger, public.xp_user_achievements,
  public.xp_events, public.xp_restrictions, public.xp_claims, public.xp_claim_photos
  from anon, authenticated;
revoke all on sequence public.xp_ledger_id_seq, public.xp_events_id_seq, public.xp_claim_photos_id_seq
  from anon, authenticated;

alter table public.xp_leagues enable row level security;
alter table public.xp_rules enable row level security;
alter table public.xp_achievements enable row level security;
alter table public.battle_regions enable row level security;
alter table public.xp_place_tags enable row level security;
alter table public.traveller_xp enable row level security;
alter table public.xp_ledger enable row level security;
alter table public.xp_user_achievements enable row level security;
alter table public.xp_events enable row level security;
alter table public.xp_restrictions enable row level security;
alter table public.xp_claims enable row level security;
alter table public.xp_claim_photos enable row level security;

-- Справочники — всем.
grant select on public.xp_leagues, public.xp_achievements, public.battle_regions to anon, authenticated;
create policy "xp_leagues public read" on public.xp_leagues for select to anon, authenticated using (true);
-- Выключенные достижения (и заготовки новых) видит только персонал.
create policy "xp_achievements public read" on public.xp_achievements for select to anon using (enabled);
create policy "xp_achievements signed-in read" on public.xp_achievements for select to authenticated
  using (enabled or (select public.is_moderator()));
create policy "battle_regions public read" on public.battle_regions for select to anon, authenticated using (true);

-- Своё — себе. Чужое — только через get_traveller_xp.
grant select on public.traveller_xp, public.xp_user_achievements to authenticated;
create policy "traveller_xp own read" on public.traveller_xp for select to authenticated
  using (user_id = (select auth.uid()));
create policy "xp_user_achievements own read" on public.xp_user_achievements for select to authenticated
  using (user_id = (select auth.uid()));

-- Заявки на походы: свои (и персоналу), без внутренних полей модерации —
-- staff_comment, claimed_by, claimed_at, decided_by (ТЗ, 9.3). Писать — только
-- функциям задачи 6.
grant select (id, user_id, kind, location_id, place_text, region_code, hike_date, altitude, days,
  description, status, decided_at, reason_code, xp_awarded, created_at)
  on public.xp_claims to authenticated;
create policy "xp_claims own or staff read" on public.xp_claims for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_moderator()));
grant select on public.xp_claim_photos to authenticated;
create policy "xp_claim_photos own or staff read" on public.xp_claim_photos for select to authenticated
  using (exists (select 1 from public.xp_claims c where c.id = claim_id
                 and (c.user_id = (select auth.uid()) or (select public.is_moderator()))));

-- xp_ledger, xp_rules, xp_place_tags, xp_events, xp_restrictions — без прав:
-- только функции. Журнал путешественнику не отдаётся никогда.

-- ====================================================================
-- Раздел «Достижения» в приватности профиля (docs/social.md): тот же
-- механизм, что у остальных разделов — profile_privacy, _section_visibility,
-- can_see. По умолчанию — всем.
-- ====================================================================
alter table public.profile_privacy
  add column achievements text not null default 'everyone'
  check (achievements in ('everyone', 'friends', 'only_me'));

-- Из 20261106120000_cc_social.sql, плюс 'achievements'.
create or replace function public._section_visibility(_owner uuid, _section text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _p public.profile_privacy%rowtype;
  _v text;
begin
  select * into _p from public.profile_privacy p where p.user_id = _owner;
  _v := case _section
    when 'completed' then coalesce(_p.completed, 'friends')
    when 'wishlist' then coalesce(_p.wishlist, 'friends')
    when 'upcoming' then coalesce(_p.upcoming, 'friends')
    when 'reviews' then coalesce(_p.reviews, 'everyone')
    when 'friends_list' then coalesce(_p.friends_list, 'friends')
    when 'achievements' then coalesce(_p.achievements, 'everyone')
    else 'only_me'
  end;
  if _section = 'wishlist' and not exists (
    select 1 from public.profiles p where p.id = _owner and p.social_onboarded_at is not null
  ) then
    _v := 'only_me';
  end if;
  return _v;
end
$function$;

create or replace function public._privacy_json(_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  select jsonb_build_object(
    'completed', coalesce(p.completed, 'friends'),
    'wishlist', coalesce(p.wishlist, 'friends'),
    'upcoming', coalesce(p.upcoming, 'friends'),
    'reviews', coalesce(p.reviews, 'everyone'),
    'friends_list', coalesce(p.friends_list, 'friends'),
    'who_can_add', coalesce(p.who_can_add, 'everyone'),
    'achievements', coalesce(p.achievements, 'everyone'))
  from (select 1) one
  left join public.profile_privacy p on p.user_id = _uid
$function$;

-- Новый параметр p_achievements в конце, со значением по умолчанию: прежние
-- вызовы (сайт, complete_social_onboarding) работают как раньше.
drop function public.save_profile_privacy(text, text, text, text, text, text);
create function public.save_profile_privacy(
  p_completed text default null,
  p_wishlist text default null,
  p_upcoming text default null,
  p_reviews text default null,
  p_friends_list text default null,
  p_who_can_add text default null,
  p_achievements text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
begin
  if exists (
    select 1 from unnest(array[p_completed, p_wishlist, p_upcoming, p_reviews, p_friends_list, p_achievements]) v
    where v is not null and v not in ('everyone', 'friends', 'only_me')
  ) or (p_who_can_add is not null and p_who_can_add not in ('everyone', 'friends_of_friends', 'nobody')) then
    raise exception 'privacy_invalid: Неизвестное значение видимости' using errcode = '22023', hint = 'privacy_invalid';
  end if;
  insert into public.profile_privacy (user_id) values (_uid) on conflict (user_id) do nothing;
  update public.profile_privacy p set
    completed = coalesce(p_completed, p.completed),
    wishlist = coalesce(p_wishlist, p.wishlist),
    upcoming = coalesce(p_upcoming, p.upcoming),
    reviews = coalesce(p_reviews, p.reviews),
    friends_list = coalesce(p_friends_list, p.friends_list),
    who_can_add = coalesce(p_who_can_add, p.who_can_add),
    achievements = coalesce(p_achievements, p.achievements),
    updated_at = now()
  where p.user_id = _uid;
  return public._privacy_json(_uid);
end
$function$;
revoke all on function public.save_profile_privacy(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.save_profile_privacy(text, text, text, text, text, text, text) to authenticated;

-- ====================================================================
-- Флаги выкатки (docs/flags.md): battle — батл и всё видимое путешественнику,
-- xp_claims — заявки на походы, league_discounts — скидки организаторов.
-- База начисляет опыт и при выключенных флагах (ТЗ, раздел 13).
-- ====================================================================
alter table public.site_flags drop constraint if exists site_flags_key_check;
alter table public.site_flags add constraint site_flags_key_check
  check (key in ('shop_rent', 'investors_link', 'shop', 'agents_credit',
    'weather_widget', 'web_push', 'organizer_analytics', 'participants_list',
    'reply_templates', 'review_diff',
    'battle', 'xp_claims', 'league_discounts'));
insert into public.site_flags (key, is_on, audience) values
  ('battle', false, 'off'), ('xp_claims', false, 'off'), ('league_discounts', false, 'off')
on conflict (key) do nothing;

-- ====================================================================
-- Внутренние функции
-- ====================================================================

-- Персонал и админ — существующие проверки (docs/moderators.md), не копии.
create or replace function public.xp_is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select public.is_moderator() $$;

create or replace function public.xp_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select public.is_admin() $$;

-- Лига по общему опыту: самая высокая, чей порог достигнут.
create or replace function public.xp_league_for(p_total integer)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select l.code from public.xp_leagues l where l.threshold <= greatest(coalesce(p_total, 0), 0)
     order by l.threshold desc limit 1),
    'bronze')
$$;

-- Записать строку и пересчитать итог и лигу. Вызывающий уже держит строку
-- traveller_xp под for update. Отрицательная сумма больше итога — снимается
-- то, что есть (итог 0), и записывается реально снятое.
create or replace function public._xp_apply(
  p_user uuid,
  p_amount integer,
  p_source text,
  p_source_ref text,
  p_rule_code text,
  p_actor uuid,
  p_reason_code text,
  p_comment text,
  p_quiet boolean,
  p_reverses bigint
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  _row public.traveller_xp%rowtype;
  _amount integer;
  _total integer;
  _league text;
  _id bigint;
begin
  select * into strict _row from public.traveller_xp t where t.user_id = p_user;
  _amount := greatest(p_amount, -_row.total);
  -- Снимать нечего: строки нет. Отмена пишется и с нулём — она связывает
  -- отменённую строку (reversed_by), и источник можно начислить снова.
  if _amount = 0 and p_reverses is null then
    return null;
  end if;
  _total := _row.total + _amount;
  _league := public.xp_league_for(_total);

  insert into public.xp_ledger (user_id, amount, source, source_ref, rule_code, actor_id, reason_code,
    comment, reverses_id)
  values (p_user, _amount, p_source, p_source_ref, p_rule_code, p_actor, p_reason_code,
    nullif(btrim(p_comment), ''), p_reverses)
  returning id into _id;

  update public.traveller_xp t set total = _total, league_code = _league, updated_at = now()
  where t.user_id = p_user;

  if _league <> _row.league_code then
    insert into public.xp_events (user_id, kind, payload, quiet)
    values (p_user,
      case when (select sort from public.xp_leagues where code = _league)
              > (select sort from public.xp_leagues where code = _row.league_code)
           then 'league_up' else 'league_down' end,
      jsonb_build_object('from', _row.league_code, 'to', _league, 'total', _total),
      coalesce(p_quiet, false));
  end if;
  -- Не только при переходе: достижение могли включить, когда человек уже в лиге.
  if _league = 'legend' and not exists (
    select 1 from public.xp_user_achievements ua where ua.user_id = p_user and ua.code = 'legend'
  ) then
    perform public.xp_unlock_achievement(p_user, 'legend', p_quiet);
  end if;
  return _id;
end
$$;

-- Начислить (или снять — отрицательная сумма). Повтор действующего
-- начисления того же правила для того же source_ref — null, ничего не
-- меняется. Ручные (source 'manual') повторами не считаются.
create or replace function public.xp_award(
  p_user uuid,
  p_amount integer,
  p_source text,
  p_source_ref text,
  p_rule_code text,
  p_actor uuid default null,
  p_reason_code text default null,
  p_comment text default null,
  p_quiet boolean default false
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user is null or p_amount is null or p_amount = 0 or p_source is null or p_rule_code is null then
    return null;
  end if;
  insert into public.traveller_xp (user_id) values (p_user) on conflict (user_id) do nothing;
  perform 1 from public.traveller_xp t where t.user_id = p_user for update;

  if p_source <> 'manual' and p_source_ref is not null and exists (
    select 1 from public.xp_ledger l
    where l.user_id = p_user and l.rule_code = p_rule_code and l.source_ref = p_source_ref
      and l.reverses_id is null and l.reversed_by is null and l.source <> 'manual'
  ) then
    return null;
  end if;

  return public._xp_apply(p_user, p_amount, p_source, p_source_ref, p_rule_code, p_actor,
    p_reason_code, p_comment, p_quiet, null);
end
$$;

-- Отменить строку журнала: строка с −amount и reverses_id, у отменённой —
-- reversed_by. Отмену отменить нельзя; повторная отмена — null. p_quiet —
-- события лиги без уведомлений (отмена тихого начисления задним числом).
create or replace function public.xp_reverse(
  p_ledger_id bigint,
  p_actor uuid default null,
  p_reason_code text default null,
  p_comment text default null,
  p_quiet boolean default false
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid;
  _l public.xp_ledger%rowtype;
  _id bigint;
begin
  select l.user_id into _uid from public.xp_ledger l where l.id = p_ledger_id;
  if not found then
    return null;
  end if;
  -- Сначала итог человека (как в xp_award), потом строка: один порядок блокировок.
  perform 1 from public.traveller_xp t where t.user_id = _uid for update;
  select * into _l from public.xp_ledger l where l.id = p_ledger_id for update;
  if _l.reversed_by is not null or _l.reverses_id is not null then
    return null;
  end if;

  _id := public._xp_apply(_l.user_id, -_l.amount, _l.source, _l.source_ref, _l.rule_code, p_actor,
    p_reason_code, p_comment, p_quiet, _l.id);
  update public.xp_ledger l set reversed_by = _id where l.id = _l.id;
  return _id;
end
$$;

-- Отменить все действующие строки источника (у всех людей). Число отменённых.
-- Строки — по человеку, потом по id: два вызова берут блокировки в одном порядке.
create or replace function public.xp_reverse_source(
  p_source text,
  p_source_ref text,
  p_actor uuid default null,
  p_quiet boolean default false
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _id bigint;
  _n integer := 0;
begin
  for _id in
    select l.id from public.xp_ledger l
    where l.source = p_source and l.source_ref = p_source_ref
      and l.reverses_id is null and l.reversed_by is null
    order by l.user_id, l.id
  loop
    if public.xp_reverse(_id, p_actor, null, null, p_quiet) is not null then
      _n := _n + 1;
    end if;
  end loop;
  return _n;
end
$$;

-- Выдать достижение один раз. Выключенное — не выдаётся (false). Бонус —
-- через xp_award (source 'achievement', source_ref — код достижения).
create or replace function public.xp_unlock_achievement(
  p_user uuid,
  p_code text,
  p_quiet boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _a public.xp_achievements%rowtype;
  _ledger bigint;
begin
  select * into _a from public.xp_achievements a where a.code = p_code;
  if not found or not _a.enabled or p_user is null then
    return false;
  end if;
  insert into public.xp_user_achievements (user_id, code) values (p_user, p_code)
  on conflict do nothing;
  if not found then
    return false;
  end if;

  insert into public.xp_events (user_id, kind, payload, quiet)
  values (p_user, 'achievement_unlocked', jsonb_build_object('code', p_code, 'bonus', _a.bonus),
    coalesce(p_quiet, false));
  if _a.bonus > 0 then
    _ledger := public.xp_award(p_user, _a.bonus, 'achievement', p_code, 'achievement', null, null, null, p_quiet);
    update public.xp_user_achievements ua set ledger_id = _ledger
    where ua.user_id = p_user and ua.code = p_code;
  end if;
  return true;
end
$$;

-- ====================================================================
-- Функции сайта
-- ====================================================================

-- Свой опыт: итог, лига, следующая лига, свои достижения, непросмотренные
-- события (без тихих). Журнала здесь нет.
create or replace function public.get_my_xp()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _total integer;
  _league public.xp_leagues%rowtype;
  _next public.xp_leagues%rowtype;
begin
  select coalesce((select t.total from public.traveller_xp t where t.user_id = _uid), 0) into _total;
  select * into _league from public.xp_leagues l where l.code = public.xp_league_for(_total);
  select * into _next from public.xp_leagues l where l.threshold > _total order by l.threshold limit 1;
  return jsonb_build_object(
    'total', _total,
    'league', _league.code,
    'threshold', _league.threshold,
    'next_league', _next.code,
    'next_threshold', _next.threshold,
    'achievements', coalesce((
      select jsonb_agg(jsonb_build_object('code', ua.code, 'unlocked_at', ua.unlocked_at)
        order by ua.unlocked_at, a.sort)
      from public.xp_user_achievements ua
      join public.xp_achievements a on a.code = ua.code and a.enabled
      where ua.user_id = _uid), '[]'::jsonb),
    'unseen_events', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'payload', e.payload,
          'created_at', e.created_at) order by e.id)
      from (select * from public.xp_events e
            where e.user_id = _uid and e.seen_at is null and not e.quiet
            order by e.id limit 50) e), '[]'::jsonb));
end
$$;

-- Опыт другого человека: итог и лига — по видимости профиля (активный
-- аккаунт с ником, без блокировки), достижения — по настройке раздела
-- «Достижения». Нет доступа — null.
create or replace function public.get_traveller_xp(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _viewer uuid := auth.uid();
  _self boolean;
  _total integer;
  _out jsonb;
begin
  if _viewer is not null and not public.is_active_user(_viewer) then
    _viewer := null;
  end if;
  _self := _viewer is not distinct from p_user;
  if p_user is null or not exists (
    select 1 from public.profiles p where p.id = p_user and p.status = 'active' and (p.username is not null or _self)
  ) then
    return null;
  end if;
  if not _self and not public.can_see(_viewer, p_user, 'everyone') then
    return null;
  end if;

  select coalesce((select t.total from public.traveller_xp t where t.user_id = p_user), 0) into _total;
  _out := jsonb_build_object('user_id', p_user, 'total', _total, 'league', public.xp_league_for(_total));
  if _self or public.can_see(_viewer, p_user, public._section_visibility(p_user, 'achievements')) then
    _out := _out || jsonb_build_object('achievements', coalesce((
      select jsonb_agg(jsonb_build_object('code', ua.code, 'unlocked_at', ua.unlocked_at)
        order by ua.unlocked_at, a.sort)
      from public.xp_user_achievements ua
      join public.xp_achievements a on a.code = ua.code and a.enabled
      where ua.user_id = p_user), '[]'::jsonb));
  end if;
  return _out;
end
$$;

-- Каталог для всех (и гостя): лиги, включённые достижения, «как заработать».
create or replace function public.get_xp_catalog()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'leagues', coalesce((
      select jsonb_agg(jsonb_build_object('code', l.code, 'threshold', l.threshold,
          'color_token', l.color_token, 'names', l.names, 'perks', l.perks) order by l.sort)
      from public.xp_leagues l), '[]'::jsonb),
    'achievements', coalesce((
      select jsonb_agg(jsonb_build_object('code', a.code, 'bonus', a.bonus, 'rarity', a.rarity,
          'names', a.names, 'descriptions', a.descriptions, 'share_texts', a.share_texts) order by a.sort)
      from public.xp_achievements a where a.enabled), '[]'::jsonb),
    'rules', coalesce((
      select jsonb_agg(jsonb_build_object('code', r.code, 'amount', r.amount, 'kind', r.params ->> 'kind',
          'params', r.params - 'kind' - 'sort') order by (r.params ->> 'sort')::int, r.code)
      from public.xp_rules r where r.enabled and r.params ->> 'kind' in ('earn', 'claim')), '[]'::jsonb))
$$;

-- Отметить свои события просмотренными (чужие не трогает).
create or replace function public.mark_xp_events_seen(p_ids bigint[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  update public.xp_events e set seen_at = now()
  where e.id = any (coalesce(p_ids, '{}')) and e.user_id = _uid and e.seen_at is null;
end
$$;

-- Причины ручных начислений и снятий (ТЗ, 5.3): помощь сообществу,
-- волонтёрство, акция Tourricon, исправление ошибки, нарушение правил,
-- фальшивая заявка, другое.
create or replace function public._xp_check_reason(p_reason_code text, p_comment text)
returns void
language plpgsql
immutable
set search_path = public
as $$
begin
  if p_reason_code is null or p_reason_code not in ('community_help', 'volunteering', 'promo', 'error_fix',
      'rules_violation', 'fake_claim', 'other') then
    raise exception 'xp_reason_invalid: Причина не из списка' using errcode = '22023', hint = 'xp_reason_invalid';
  end if;
  if nullif(btrim(coalesce(p_comment, '')), '') is null then
    raise exception 'xp_comment_required: Нужен комментарий' using errcode = '22023', hint = 'xp_comment_required';
  end if;
  if char_length(p_comment) > 1000 then
    raise exception 'xp_comment_too_long: Комментарий длиннее 1000 символов' using errcode = '22023', hint = 'xp_comment_too_long';
  end if;
end
$$;

-- Модератор не трогает опыт и доступ сотрудников: это решает администратор
-- (как moderator_target_forbidden в admin_set_user_status, docs/moderators.md).
create or replace function public._xp_check_target(p_user uuid)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.profiles p where p.id = p_user and (p.is_moderator or p.is_admin)) then
    raise exception 'moderator_target_forbidden: Опыт и доступ сотрудника меняет администратор'
      using errcode = '42501', hint = 'forbidden';
  end if;
end
$$;

-- Ручное начисление или снятие. Модератор: не больше moderator_action_max за
-- раз и moderator_daily_max за сутки по Бишкеку (сумма модулей его ручных
-- строк) — под блокировкой на модератора, чтобы два запроса разом не обошли
-- предел; себе и другим сотрудникам — нельзя. Админ — без пределов. Снять у
-- человека с нулём нечего — xp_nothing_to_take.
create or replace function public.staff_xp_adjust(
  p_user uuid,
  p_amount integer,
  p_reason_code text,
  p_comment text
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  _actor uuid := public.assert_moderator();
  _admin boolean := public.is_admin();
  _day_start timestamptz := date_trunc('day', now() at time zone 'Asia/Bishkek') at time zone 'Asia/Bishkek';
  _used bigint;
  _id bigint;
  _amount integer;
begin
  if p_amount is null or p_amount = 0 then
    raise exception 'xp_amount_invalid: Сумма не задана' using errcode = '22023', hint = 'xp_amount_invalid';
  end if;
  perform public._xp_check_reason(p_reason_code, p_comment);
  if not exists (select 1 from public.profiles p where p.id = p_user) then
    raise exception 'user_not_found: Пользователь не найден' using errcode = 'P0002', hint = 'not_found';
  end if;

  if not _admin then
    if p_user = _actor then
      raise exception 'xp_self_forbidden: Себе опыт не начисляют' using errcode = '42501', hint = 'forbidden';
    end if;
    perform public._xp_check_target(p_user);
    -- Нет строки правила — значения ТЗ: предел не пропадает.
    if abs(p_amount) > coalesce((select r.amount from public.xp_rules r where r.code = 'moderator_action_max'), 500) then
      raise exception 'xp_action_limit: Больше предела за одно действие' using errcode = '22023', hint = 'xp_action_limit';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('xp_moderator_daily:' || _actor::text, 0));
    select coalesce(sum(abs(l.amount)), 0) into _used
    from public.xp_ledger l
    where l.actor_id = _actor and l.source = 'manual' and l.reverses_id is null and l.created_at >= _day_start;
    if _used + abs(p_amount) > coalesce((select r.amount from public.xp_rules r where r.code = 'moderator_daily_max'), 2000) then
      raise exception 'xp_daily_limit: Суточный предел модератора исчерпан' using errcode = '22023', hint = 'xp_daily_limit';
    end if;
  end if;

  _id := public.xp_award(p_user, p_amount, 'manual', null, 'manual', _actor, p_reason_code, p_comment);
  if _id is null then
    raise exception 'xp_nothing_to_take: У человека нет опыта, снимать нечего' using errcode = '22023', hint = 'xp_nothing_to_take';
  end if;
  select l.amount into _amount from public.xp_ledger l where l.id = _id;
  perform public.log_admin_action('xp.adjust', 'profile', p_user, null,
    jsonb_build_object('ledger_id', _id, 'amount', _amount, 'requested', p_amount,
      'reason_code', p_reason_code, 'comment', btrim(p_comment)));
  return _id;
end
$$;

-- Отмена начисления персоналом. Модератор — только своё ручное, не позже
-- 24 часов; админ — любое (кроме самой отмены).
create or replace function public.staff_xp_reverse(
  p_ledger_id bigint,
  p_reason_code text,
  p_comment text
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  _actor uuid := public.assert_moderator();
  _l public.xp_ledger%rowtype;
  _id bigint;
  _amount integer;
begin
  perform public._xp_check_reason(p_reason_code, p_comment);
  select * into _l from public.xp_ledger l where l.id = p_ledger_id;
  if not found then
    raise exception 'xp_ledger_not_found: Строка журнала не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if not public.is_admin() and (not (_l.source = 'manual' and _l.actor_id = _actor and _l.reverses_id is null
      and _l.created_at > now() - interval '24 hours') or _l.user_id = _actor) then
    raise exception 'xp_reverse_forbidden: Модератор отменяет только своё ручное начисление в течение 24 часов'
      using errcode = '42501', hint = 'forbidden';
  end if;

  _id := public.xp_reverse(p_ledger_id, _actor, p_reason_code, p_comment);
  if _id is null then
    raise exception 'xp_already_reversed: Уже отменено' using errcode = '22023', hint = 'xp_already_reversed';
  end if;
  select l.amount into _amount from public.xp_ledger l where l.id = _id;
  perform public.log_admin_action('xp.reverse', 'profile', _l.user_id,
    jsonb_build_object('ledger_id', _l.id, 'amount', _l.amount, 'source', _l.source, 'rule_code', _l.rule_code),
    jsonb_build_object('ledger_id', _id, 'amount', _amount, 'reason_code', p_reason_code, 'comment', btrim(p_comment)));
  return _id;
end
$$;

-- Журнал для персонала: фильтры по человеку, источнику, автору и периоду
-- [p_from, p_to), страницы — по id (p_before_id), новые сверху.
create or replace function public.staff_xp_ledger(
  p_user uuid default null,
  p_source text default null,
  p_actor uuid default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_before_id bigint default null,
  p_limit integer default 100
)
returns table (
  id bigint, user_id uuid, nick text, amount integer, source text, source_ref text, rule_code text,
  actor_id uuid, actor_nick text, reason_code text, comment text, reverses_id bigint, reversed_by bigint,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_moderator();
  return query
  select l.id, l.user_id, u.username, l.amount, l.source, l.source_ref, l.rule_code,
    l.actor_id, a.username, l.reason_code, l.comment, l.reverses_id, l.reversed_by, l.created_at
  from public.xp_ledger l
  left join public.profiles u on u.id = l.user_id
  left join public.profiles a on a.id = l.actor_id
  where (p_user is null or l.user_id = p_user)
    and (p_source is null or l.source = p_source)
    and (p_actor is null or l.actor_id = p_actor)
    and (p_from is null or l.created_at >= p_from)
    and (p_to is null or l.created_at < p_to)
    and (p_before_id is null or l.id < p_before_id)
  order by l.id desc
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
end
$$;

-- Закрыть доступ к батлу или к заявкам: модератор — до 30 дней, админ —
-- любой срок; p_days = 0 снимает. Модератор не меняет закрытие, которое
-- поставил администратор, и не закрывает доступ сотрудникам.
create or replace function public.staff_xp_restrict(
  p_user uuid,
  p_kind text,
  p_days integer,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _actor uuid := public.assert_moderator();
  _admin boolean := public.is_admin();
  _old public.xp_restrictions%rowtype;
  _current timestamptz;
  _setter uuid;
  _until timestamptz;
  _reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if p_kind is null or p_kind not in ('battle', 'claims') then
    raise exception 'invalid_data: Неизвестный вид ограничения' using errcode = '22023', hint = 'invalid_data';
  end if;
  if p_days is null or p_days < 0 then
    raise exception 'invalid_data: Неверный срок' using errcode = '22023', hint = 'invalid_data';
  end if;
  if p_days > 0 and nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'xp_comment_required: Нужна причина' using errcode = '22023', hint = 'xp_comment_required';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_user) then
    raise exception 'user_not_found: Пользователь не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if not _admin then
    perform public._xp_check_target(p_user);
  end if;

  insert into public.xp_restrictions (user_id, "by") values (p_user, _actor) on conflict (user_id) do nothing;
  select * into _old from public.xp_restrictions r where r.user_id = p_user for update;
  _current := case p_kind when 'battle' then _old.battle_banned_until else _old.claims_banned_until end;
  _setter := case p_kind when 'battle' then _old.battle_set_by else _old.claims_set_by end;
  if not _admin and (p_days > 30 or _current > now() + interval '30 days 1 minute'
      or (_current > now() and exists (select 1 from public.profiles p where p.id = _setter and p.is_admin))) then
    raise exception 'xp_restrict_limit: Модератор закрывает доступ не больше чем на 30 дней и не меняет решение администратора'
      using errcode = '42501', hint = 'forbidden';
  end if;
  _until := case when p_days = 0 then null else now() + make_interval(days => p_days) end;

  update public.xp_restrictions r set
    battle_banned_until = case when p_kind = 'battle' then _until else r.battle_banned_until end,
    claims_banned_until = case when p_kind = 'claims' then _until else r.claims_banned_until end,
    battle_reason = case when p_kind = 'battle' then _reason else r.battle_reason end,
    battle_set_by = case when p_kind = 'battle' then _actor else r.battle_set_by end,
    claims_reason = case when p_kind = 'claims' then _reason else r.claims_reason end,
    claims_set_by = case when p_kind = 'claims' then _actor else r.claims_set_by end,
    reason = _reason,
    "by" = _actor,
    at = now()
  where r.user_id = p_user;
  perform public.log_admin_action('xp.restrict', 'profile', p_user,
    jsonb_build_object('kind', p_kind, 'until', _current),
    jsonb_build_object('kind', p_kind, 'until', _until, 'days', p_days, 'reason', _reason));
end
$$;

-- ====================================================================
-- Права на функции
-- ====================================================================
do $$
declare
  _f text;
begin
  -- Внутренние: только другие функции базы.
  foreach _f in array array[
    'public.xp_is_staff()',
    'public.xp_is_admin()',
    'public.xp_league_for(integer)',
    'public._xp_apply(uuid, integer, text, text, text, uuid, text, text, boolean, bigint)',
    'public.xp_award(uuid, integer, text, text, text, uuid, text, text, boolean)',
    'public.xp_reverse(bigint, uuid, text, text, boolean)',
    'public.xp_reverse_source(text, text, uuid, boolean)',
    'public._xp_check_target(uuid)',
    'public._xp_place_tags_for(text, text, text)',
    'public.xp_unlock_achievement(uuid, text, boolean)',
    'public._xp_check_reason(text, text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', _f);
  end loop;

  -- Сайт, только вошедший.
  foreach _f in array array[
    'public.get_my_xp()',
    'public.mark_xp_events_seen(bigint[])',
    'public.staff_xp_adjust(uuid, integer, text, text)',
    'public.staff_xp_reverse(bigint, text, text)',
    'public.staff_xp_ledger(uuid, text, uuid, timestamptz, timestamptz, bigint, integer)',
    'public.staff_xp_restrict(uuid, text, integer, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', _f);
    execute format('grant execute on function %s to authenticated', _f);
  end loop;

  -- И гостю.
  foreach _f in array array[
    'public.get_traveller_xp(uuid)',
    'public.get_xp_catalog()'
  ] loop
    execute format('revoke all on function %s from public', _f);
    execute format('grant execute on function %s to anon, authenticated', _f);
  end loop;
end $$;

insert into public.cc_migration_marks(name) values ('20261206100000_cc_xp_core') on conflict do nothing;
