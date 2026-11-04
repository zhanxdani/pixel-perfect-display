-- ============ «Вокруг света»: страны, города, активности, пакет, подборки ============
-- docs/world-tours.md.
--
-- Тур вида «Вокруг света» (categories.slug = 'type-agencies') оператор
-- описывает в форме тура, в блоке «Куда едем»:
--   * маршрут — страны и города по порядку, у города можно указать ночи
--     (tour_stops). Город — из справочника (world_cities) или свой, как его
--     вписал оператор (custom_city); свой город, совпавший с городом
--     справочника этой страны, сразу становится им;
--   * активности — из справочника (travel_activities, tour_activities) и свои
--     (tours.custom_activities); своя, совпавшая с названием из справочника,
--     становится ею;
--   * что входит в пакет — перелёт, отель (звёзды), питание, трансфер,
--     страховка (колонки tours).
-- Всё это save_tour() принимает в ключе `world`; без ключа (старый клиент)
-- ничего не меняется. Отправить на модерацию и опубликовать тур можно с
-- местом в Кыргызстане или со страной маршрута.
--
-- Сайт получает это в карточке тура (tour_card.world, get_tour_cards) и на
-- странице тура (get_tour_page → world); region_name тура за границей — его
-- страны. Поиск (search_tours) находит туры по странам, городам и активностям.
--
-- duplicate_tour() — «Копировать тур» в кабинете: черновик со всем, что было в
-- туре, его фото и переводами.
--
-- Подборки на главной (tour_collections) задаёт модератор в /admin/world:
-- название на трёх языках, значок и правило — страны или части света,
-- активности, «с перелётом», «всё включено». get_world_collections() отдаёт
-- подборки, где есть туры, с числом туров и фото лучшего из них. Там же
-- модератор правит активности и города справочника и переносит в справочник
-- свои города и активности операторов (каждое изменение — в журнале).
--
-- Названия стран на трёх языках — из Unicode CLDR (как Intl.DisplayNames),
-- части света — как в каталоге eSIM (src/lib/esimContinents.ts).
--
-- Повторный запуск ничего не меняет.

-- ---------- справочники ----------
create table if not exists public.world_countries (
  code text primary key check (code ~ '^[A-Z]{2}$'),
  name_ru text not null,
  name_en text not null,
  names jsonb not null default '{}'::jsonb,
  continent text not null
    check (continent in ('asia', 'europe', 'africa', 'northAmerica', 'southAmerica', 'oceania')),
  -- Место в списке «Популярные» формы тура; null — не в нём.
  popular smallint,
  synonyms text[] not null default '{}'
);

create table if not exists public.world_cities (
  id uuid primary key default gen_random_uuid(),
  country_code text not null references public.world_countries(code),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name_ru text not null check (char_length(btrim(name_ru)) between 1 and 80),
  name_en text not null check (char_length(btrim(name_en)) between 1 and 80),
  names jsonb not null default '{}'::jsonb,
  synonyms text[] not null default '{}',
  -- Порядок среди городов страны в подсказках; null — после них, по алфавиту.
  popular smallint,
  created_at timestamptz not null default now()
);
create index if not exists world_cities_country_idx on public.world_cities(country_code);

create table if not exists public.travel_activities (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  -- Ключ иконки на сайте (ACTIVITY_ICONS в src/lib/world.ts).
  icon text not null check (icon ~ '^[a-z0-9-]{1,30}$'),
  name_ru text not null check (char_length(btrim(name_ru)) between 1 and 60),
  name_en text not null check (char_length(btrim(name_en)) between 1 and 60),
  names jsonb not null default '{}'::jsonb,
  synonyms text[] not null default '{}',
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------- маршрут и активности тура ----------
create table if not exists public.tour_stops (
  id uuid primary key default gen_random_uuid(),
  tour_id uuid not null references public.tours(id) on delete cascade,
  position smallint not null check (position between 1 and 30),
  country_code text not null references public.world_countries(code),
  city_id uuid references public.world_cities(id) on delete restrict,
  custom_city text check (custom_city is null or char_length(btrim(custom_city)) between 1 and 80),
  nights smallint check (nights between 0 and 90),
  unique (tour_id, position),
  check (city_id is null or custom_city is null)
);
create index if not exists tour_stops_city_idx on public.tour_stops(city_id) where city_id is not null;
create index if not exists tour_stops_country_idx on public.tour_stops(country_code);

create table if not exists public.tour_activities (
  tour_id uuid not null references public.tours(id) on delete cascade,
  activity_id uuid not null references public.travel_activities(id) on delete cascade,
  primary key (tour_id, activity_id)
);
create index if not exists tour_activities_activity_idx on public.tour_activities(activity_id);

alter table public.tours add column if not exists custom_activities text[] not null default '{}';
alter table public.tours add column if not exists includes_flight boolean not null default false;
alter table public.tours add column if not exists hotel_stars smallint check (hotel_stars between 1 and 5);
alter table public.tours add column if not exists meal_plan text
  check (meal_plan in ('ro', 'bb', 'hb', 'fb', 'ai', 'uai'));
alter table public.tours add column if not exists includes_transfer boolean not null default false;
alter table public.tours add column if not exists includes_insurance boolean not null default false;

-- ---------- подборки ----------
create table if not exists public.tour_collections (
  id uuid primary key default gen_random_uuid(),
  name_ru text not null check (char_length(btrim(name_ru)) between 2 and 60),
  name_en text not null default '' check (char_length(name_en) <= 60),
  names jsonb not null default '{}'::jsonb,
  emoji text check (emoji is null or char_length(emoji) between 1 and 8),
  countries text[] not null default '{}',
  continents text[] not null default '{}',
  activities text[] not null default '{}',
  flight boolean not null default false,
  all_inclusive boolean not null default false,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists tour_collections_set_updated_at on public.tour_collections;
create trigger tour_collections_set_updated_at before update on public.tour_collections
  for each row execute function public.set_updated_at();

-- ---------- доступ ----------
-- Справочники и маршрут читают все (маршрут — вместе с туром, как
-- tour_locations); пишут только функции ниже. Подборки закрыты: их отдают
-- get_world_collections() и staff_world().
alter table public.world_countries enable row level security;
alter table public.world_cities enable row level security;
alter table public.travel_activities enable row level security;
alter table public.tour_stops enable row level security;
alter table public.tour_activities enable row level security;
alter table public.tour_collections enable row level security;

revoke all on public.world_countries, public.world_cities, public.travel_activities,
  public.tour_stops, public.tour_activities, public.tour_collections from anon, authenticated;
grant select on public.world_countries, public.world_cities, public.travel_activities,
  public.tour_stops, public.tour_activities to anon, authenticated;
grant all on public.world_countries, public.world_cities, public.travel_activities,
  public.tour_stops, public.tour_activities, public.tour_collections to service_role;

drop policy if exists "world_countries public read" on public.world_countries;
create policy "world_countries public read" on public.world_countries
  for select to anon, authenticated using (true);
drop policy if exists "world_cities public read" on public.world_cities;
create policy "world_cities public read" on public.world_cities
  for select to anon, authenticated using (true);
drop policy if exists "travel_activities public read" on public.travel_activities;
create policy "travel_activities public read" on public.travel_activities
  for select to anon, authenticated using (true);
drop policy if exists "tour_stops read with the tour" on public.tour_stops;
create policy "tour_stops read with the tour" on public.tour_stops
  for select to anon, authenticated
  using (exists (select 1 from public.tours t where t.id = tour_stops.tour_id));
drop policy if exists "tour_activities read with the tour" on public.tour_activities;
create policy "tour_activities read with the tour" on public.tour_activities
  for select to anon, authenticated
  using (exists (select 1 from public.tours t where t.id = tour_activities.tour_id));

-- ---------- данные справочников ----------
-- Новые строки добавляются, правки модератора не перезаписываются.
insert into public.world_countries (code, name_ru, name_en, names, continent, popular, synonyms)
select v.code, v.name_ru, v.name_en, jsonb_build_object('ky', v.name_ky), v.continent, v.popular, v.synonyms
from (values
  ('AD', 'Андорра', 'Andorra', 'Андорра', 'europe', null, '{}'::text[]),
  ('AE', 'ОАЭ', 'United Arab Emirates', 'БАЭ', 'asia', 2, array['UAE', 'Emirates', 'Эмираты', 'Арабские Эмираты']),
  ('AF', 'Афганистан', 'Afghanistan', 'Афганистан', 'asia', null, '{}'::text[]),
  ('AG', 'Антигуа и Барбуда', 'Antigua & Barbuda', 'Антигуа жана Барбуда', 'northAmerica', null, '{}'::text[]),
  ('AI', 'Ангилья', 'Anguilla', 'Ангилья', 'northAmerica', null, '{}'::text[]),
  ('AL', 'Албания', 'Albania', 'Албания', 'europe', null, '{}'::text[]),
  ('AM', 'Армения', 'Armenia', 'Армения', 'asia', null, '{}'::text[]),
  ('AO', 'Ангола', 'Angola', 'Ангола', 'africa', null, '{}'::text[]),
  ('AR', 'Аргентина', 'Argentina', 'Аргентина', 'southAmerica', null, '{}'::text[]),
  ('AS', 'Американское Самоа', 'American Samoa', 'Америкалык Самоа', 'oceania', null, '{}'::text[]),
  ('AT', 'Австрия', 'Austria', 'Австрия', 'europe', null, '{}'::text[]),
  ('AU', 'Австралия', 'Australia', 'Австралия', 'oceania', null, '{}'::text[]),
  ('AW', 'Аруба', 'Aruba', 'Аруба', 'northAmerica', null, '{}'::text[]),
  ('AX', 'Аландские о-ва', 'Åland Islands', 'Аланд аралдары', 'europe', null, '{}'::text[]),
  ('AZ', 'Азербайджан', 'Azerbaijan', 'Азербайжан', 'asia', 17, '{}'::text[]),
  ('BA', 'Босния и Герцеговина', 'Bosnia & Herzegovina', 'Босния жана Герцеговина', 'europe', null, '{}'::text[]),
  ('BB', 'Барбадос', 'Barbados', 'Барбадос', 'northAmerica', null, '{}'::text[]),
  ('BD', 'Бангладеш', 'Bangladesh', 'Бангладеш', 'asia', null, '{}'::text[]),
  ('BE', 'Бельгия', 'Belgium', 'Бельгия', 'europe', null, '{}'::text[]),
  ('BF', 'Буркина-Фасо', 'Burkina Faso', 'Буркина-Фасо', 'africa', null, '{}'::text[]),
  ('BG', 'Болгария', 'Bulgaria', 'Болгария', 'europe', null, '{}'::text[]),
  ('BH', 'Бахрейн', 'Bahrain', 'Бахрейн', 'asia', null, '{}'::text[]),
  ('BI', 'Бурунди', 'Burundi', 'Бурунди', 'africa', null, '{}'::text[]),
  ('BJ', 'Бенин', 'Benin', 'Бенин', 'africa', null, '{}'::text[]),
  ('BL', 'Сен-Бартелеми', 'St. Barthélemy', 'Сент Бартелеми', 'northAmerica', null, '{}'::text[]),
  ('BM', 'Бермудские о-ва', 'Bermuda', 'Бермуд аралдары', 'northAmerica', null, '{}'::text[]),
  ('BN', 'Бруней', 'Brunei', 'Бруней', 'asia', null, '{}'::text[]),
  ('BO', 'Боливия', 'Bolivia', 'Боливия', 'southAmerica', null, '{}'::text[]),
  ('BQ', 'Бонэйр, Синт-Эстатиус и Саба', 'Caribbean Netherlands', 'Кариб Нидерланддары', 'northAmerica', null, '{}'::text[]),
  ('BR', 'Бразилия', 'Brazil', 'Бразилия', 'southAmerica', null, '{}'::text[]),
  ('BS', 'Багамы', 'Bahamas', 'Багама аралдары', 'northAmerica', null, '{}'::text[]),
  ('BT', 'Бутан', 'Bhutan', 'Бутан', 'asia', null, '{}'::text[]),
  ('BW', 'Ботсвана', 'Botswana', 'Ботсвана', 'africa', null, '{}'::text[]),
  ('BY', 'Беларусь', 'Belarus', 'Беларусь', 'europe', null, '{}'::text[]),
  ('BZ', 'Белиз', 'Belize', 'Белиз', 'northAmerica', null, '{}'::text[]),
  ('CA', 'Канада', 'Canada', 'Канада', 'northAmerica', null, '{}'::text[]),
  ('CD', 'ДР Конго', 'Congo - Kinshasa', 'Конго-Киншаса', 'africa', null, '{}'::text[]),
  ('CF', 'Центрально-Африканская Республика', 'Central African Republic', 'Борбордук Африка Республикасы', 'africa', null, '{}'::text[]),
  ('CG', 'Конго', 'Congo - Brazzaville', 'Конго-Браззавил', 'africa', null, '{}'::text[]),
  ('CH', 'Швейцария', 'Switzerland', 'Швейцария', 'europe', null, '{}'::text[]),
  ('CI', 'Кот-д’Ивуар', 'Côte d’Ivoire', 'Кот-д’Ивуар', 'africa', null, '{}'::text[]),
  ('CK', 'о-ва Кука', 'Cook Islands', 'Кук аралдары', 'oceania', null, '{}'::text[]),
  ('CL', 'Чили', 'Chile', 'Чили', 'southAmerica', null, '{}'::text[]),
  ('CM', 'Камерун', 'Cameroon', 'Камерун', 'africa', null, '{}'::text[]),
  ('CN', 'Китай', 'China', 'Кытай', 'asia', 4, '{}'::text[]),
  ('CO', 'Колумбия', 'Colombia', 'Колумбия', 'southAmerica', null, '{}'::text[]),
  ('CR', 'Коста-Рика', 'Costa Rica', 'Коста-Рика', 'northAmerica', null, '{}'::text[]),
  ('CU', 'Куба', 'Cuba', 'Куба', 'northAmerica', null, '{}'::text[]),
  ('CV', 'Кабо-Верде', 'Cape Verde', 'Кабо-Верде', 'africa', null, '{}'::text[]),
  ('CW', 'Кюрасао', 'Curaçao', 'Кюрасао', 'northAmerica', null, '{}'::text[]),
  ('CY', 'Кипр', 'Cyprus', 'Кипр', 'asia', null, '{}'::text[]),
  ('CZ', 'Чехия', 'Czechia', 'Чехия', 'europe', null, array['Czech Republic', 'Чешская Республика']),
  ('DE', 'Германия', 'Germany', 'Германия', 'europe', null, '{}'::text[]),
  ('DJ', 'Джибути', 'Djibouti', 'Джибути', 'africa', null, '{}'::text[]),
  ('DK', 'Дания', 'Denmark', 'Дания', 'europe', null, '{}'::text[]),
  ('DM', 'Доминика', 'Dominica', 'Доминика', 'northAmerica', null, '{}'::text[]),
  ('DO', 'Доминиканская Республика', 'Dominican Republic', 'Доминика Республикасы', 'northAmerica', null, '{}'::text[]),
  ('DZ', 'Алжир', 'Algeria', 'Алжир', 'africa', null, '{}'::text[]),
  ('EC', 'Эквадор', 'Ecuador', 'Эквадор', 'southAmerica', null, '{}'::text[]),
  ('EE', 'Эстония', 'Estonia', 'Эстония', 'europe', null, '{}'::text[]),
  ('EG', 'Египет', 'Egypt', 'Египет', 'africa', 5, '{}'::text[]),
  ('EH', 'Западная Сахара', 'Western Sahara', 'Батыш Сахара', 'africa', null, '{}'::text[]),
  ('ER', 'Эритрея', 'Eritrea', 'Эритрея', 'africa', null, '{}'::text[]),
  ('ES', 'Испания', 'Spain', 'Испания', 'europe', 20, '{}'::text[]),
  ('ET', 'Эфиопия', 'Ethiopia', 'Эфиопия', 'africa', null, '{}'::text[]),
  ('FI', 'Финляндия', 'Finland', 'Финляндия', 'europe', null, '{}'::text[]),
  ('FJ', 'Фиджи', 'Fiji', 'Фиджи', 'oceania', null, '{}'::text[]),
  ('FK', 'Фолклендские о-ва', 'Falkland Islands', 'Фолкленд аралдары', 'southAmerica', null, '{}'::text[]),
  ('FM', 'Федеративные Штаты Микронезии', 'Micronesia', 'Микронезия', 'oceania', null, '{}'::text[]),
  ('FO', 'Фарерские о-ва', 'Faroe Islands', 'Фарер аралдары', 'europe', null, '{}'::text[]),
  ('FR', 'Франция', 'France', 'Франция', 'europe', 19, '{}'::text[]),
  ('GA', 'Габон', 'Gabon', 'Габон', 'africa', null, '{}'::text[]),
  ('GB', 'Великобритания', 'United Kingdom', 'Улуу Британия', 'europe', null, array['UK', 'England', 'Англия']),
  ('GD', 'Гренада', 'Grenada', 'Гренада', 'northAmerica', null, '{}'::text[]),
  ('GE', 'Грузия', 'Georgia', 'Грузия', 'asia', 9, '{}'::text[]),
  ('GF', 'Французская Гвиана', 'French Guiana', 'Франция Гвианасы', 'southAmerica', null, '{}'::text[]),
  ('GG', 'Гернси', 'Guernsey', 'Гернси', 'europe', null, '{}'::text[]),
  ('GH', 'Гана', 'Ghana', 'Гана', 'africa', null, '{}'::text[]),
  ('GI', 'Гибралтар', 'Gibraltar', 'Гибралтар', 'europe', null, '{}'::text[]),
  ('GL', 'Гренландия', 'Greenland', 'Гренландия', 'northAmerica', null, '{}'::text[]),
  ('GM', 'Гамбия', 'Gambia', 'Гамбия', 'africa', null, '{}'::text[]),
  ('GN', 'Гвинея', 'Guinea', 'Гвинея', 'africa', null, '{}'::text[]),
  ('GP', 'Гваделупа', 'Guadeloupe', 'Гваделупа', 'northAmerica', null, '{}'::text[]),
  ('GQ', 'Экваториальная Гвинея', 'Equatorial Guinea', 'Экватордук Гвинея', 'africa', null, '{}'::text[]),
  ('GR', 'Греция', 'Greece', 'Греция', 'europe', null, '{}'::text[]),
  ('GT', 'Гватемала', 'Guatemala', 'Гватемала', 'northAmerica', null, '{}'::text[]),
  ('GU', 'Гуам', 'Guam', 'Гуам', 'oceania', null, '{}'::text[]),
  ('GW', 'Гвинея-Бисау', 'Guinea-Bissau', 'Гвинея-Бисау', 'africa', null, '{}'::text[]),
  ('GY', 'Гайана', 'Guyana', 'Гайана', 'southAmerica', null, '{}'::text[]),
  ('HK', 'Гонконг', 'Hong Kong', 'Гонконг', 'asia', null, '{}'::text[]),
  ('HN', 'Гондурас', 'Honduras', 'Гондурас', 'northAmerica', null, '{}'::text[]),
  ('HR', 'Хорватия', 'Croatia', 'Хорватия', 'europe', null, '{}'::text[]),
  ('HT', 'Гаити', 'Haiti', 'Гаити', 'northAmerica', null, '{}'::text[]),
  ('HU', 'Венгрия', 'Hungary', 'Венгрия', 'europe', null, '{}'::text[]),
  ('ID', 'Индонезия', 'Indonesia', 'Индонезия', 'asia', 13, '{}'::text[]),
  ('IE', 'Ирландия', 'Ireland', 'Ирландия', 'europe', null, '{}'::text[]),
  ('IL', 'Израиль', 'Israel', 'Израиль', 'asia', null, '{}'::text[]),
  ('IM', 'о-в Мэн', 'Isle of Man', 'Мэн аралы', 'europe', null, '{}'::text[]),
  ('IN', 'Индия', 'India', 'Индия', 'asia', null, '{}'::text[]),
  ('IQ', 'Ирак', 'Iraq', 'Ирак', 'asia', null, '{}'::text[]),
  ('IR', 'Иран', 'Iran', 'Иран', 'asia', null, '{}'::text[]),
  ('IS', 'Исландия', 'Iceland', 'Исландия', 'europe', null, '{}'::text[]),
  ('IT', 'Италия', 'Italy', 'Италия', 'europe', 18, '{}'::text[]),
  ('JE', 'Джерси', 'Jersey', 'Жерси', 'europe', null, '{}'::text[]),
  ('JM', 'Ямайка', 'Jamaica', 'Ямайка', 'northAmerica', null, '{}'::text[]),
  ('JO', 'Иордания', 'Jordan', 'Иордания', 'asia', null, '{}'::text[]),
  ('JP', 'Япония', 'Japan', 'Жапония', 'asia', 16, '{}'::text[]),
  ('KE', 'Кения', 'Kenya', 'Кения', 'africa', null, '{}'::text[]),
  ('KG', 'Кыргызстан', 'Kyrgyzstan', 'Кыргызстан', 'asia', null, '{}'::text[]),
  ('KH', 'Камбоджа', 'Cambodia', 'Камбоджа', 'asia', null, '{}'::text[]),
  ('KI', 'Кирибати', 'Kiribati', 'Кирибати', 'oceania', null, '{}'::text[]),
  ('KM', 'Коморы', 'Comoros', 'Коморос', 'africa', null, '{}'::text[]),
  ('KN', 'Сент-Китс и Невис', 'St. Kitts & Nevis', 'Сент-Китс жана Невис', 'northAmerica', null, '{}'::text[]),
  ('KP', 'Северная Корея', 'North Korea', 'Түндүк Корея', 'asia', null, '{}'::text[]),
  ('KR', 'Южная Корея', 'South Korea', 'Түштүк Корея', 'asia', 10, array['Korea', 'Корея']),
  ('KW', 'Кувейт', 'Kuwait', 'Кувейт', 'asia', null, '{}'::text[]),
  ('KY', 'о-ва Кайман', 'Cayman Islands', 'Кайман аралдары', 'northAmerica', null, '{}'::text[]),
  ('KZ', 'Казахстан', 'Kazakhstan', 'Казакстан', 'asia', 7, '{}'::text[]),
  ('LA', 'Лаос', 'Laos', 'Лаос', 'asia', null, '{}'::text[]),
  ('LB', 'Ливан', 'Lebanon', 'Ливан', 'asia', null, '{}'::text[]),
  ('LC', 'Сент-Люсия', 'St. Lucia', 'Сент-Люсия', 'northAmerica', null, '{}'::text[]),
  ('LI', 'Лихтенштейн', 'Liechtenstein', 'Лихтенштейн', 'europe', null, '{}'::text[]),
  ('LK', 'Шри-Ланка', 'Sri Lanka', 'Шри-Ланка', 'asia', null, '{}'::text[]),
  ('LR', 'Либерия', 'Liberia', 'Либерия', 'africa', null, '{}'::text[]),
  ('LS', 'Лесото', 'Lesotho', 'Лесото', 'africa', null, '{}'::text[]),
  ('LT', 'Литва', 'Lithuania', 'Литва', 'europe', null, '{}'::text[]),
  ('LU', 'Люксембург', 'Luxembourg', 'Люксембург', 'europe', null, '{}'::text[]),
  ('LV', 'Латвия', 'Latvia', 'Латвия', 'europe', null, '{}'::text[]),
  ('LY', 'Ливия', 'Libya', 'Ливия', 'africa', null, '{}'::text[]),
  ('MA', 'Марокко', 'Morocco', 'Марокко', 'africa', null, '{}'::text[]),
  ('MC', 'Монако', 'Monaco', 'Монако', 'europe', null, '{}'::text[]),
  ('MD', 'Молдова', 'Moldova', 'Молдова', 'europe', null, '{}'::text[]),
  ('ME', 'Черногория', 'Montenegro', 'Черногория', 'europe', null, '{}'::text[]),
  ('MF', 'Сен-Мартен', 'St. Martin', 'Сент-Мартин', 'northAmerica', null, '{}'::text[]),
  ('MG', 'Мадагаскар', 'Madagascar', 'Мадагаскар', 'africa', null, '{}'::text[]),
  ('MH', 'Маршалловы о-ва', 'Marshall Islands', 'Маршалл аралдары', 'oceania', null, '{}'::text[]),
  ('MK', 'Северная Македония', 'North Macedonia', 'Түндүк Македония', 'europe', null, '{}'::text[]),
  ('ML', 'Мали', 'Mali', 'Мали', 'africa', null, '{}'::text[]),
  ('MM', 'Мьянма', 'Myanmar (Burma)', 'Мьянма (Бирма)', 'asia', null, '{}'::text[]),
  ('MN', 'Монголия', 'Mongolia', 'Монголия', 'asia', null, '{}'::text[]),
  ('MO', 'Макао', 'Macao', 'Макао', 'asia', null, '{}'::text[]),
  ('MP', 'Северные Марианские о-ва', 'Northern Mariana Islands', 'Түндүк Мариана аралдары', 'oceania', null, '{}'::text[]),
  ('MQ', 'Мартиника', 'Martinique', 'Мартиника', 'northAmerica', null, '{}'::text[]),
  ('MR', 'Мавритания', 'Mauritania', 'Мавритания', 'africa', null, '{}'::text[]),
  ('MS', 'Монтсеррат', 'Montserrat', 'Монтсеррат', 'northAmerica', null, '{}'::text[]),
  ('MT', 'Мальта', 'Malta', 'Мальта', 'europe', null, '{}'::text[]),
  ('MU', 'Маврикий', 'Mauritius', 'Маврикий', 'africa', null, '{}'::text[]),
  ('MV', 'Мальдивы', 'Maldives', 'Мальдив', 'asia', 15, '{}'::text[]),
  ('MW', 'Малави', 'Malawi', 'Малави', 'africa', null, '{}'::text[]),
  ('MX', 'Мексика', 'Mexico', 'Мексика', 'northAmerica', null, '{}'::text[]),
  ('MY', 'Малайзия', 'Malaysia', 'Малайзия', 'asia', 11, '{}'::text[]),
  ('MZ', 'Мозамбик', 'Mozambique', 'Мозамбик', 'africa', null, '{}'::text[]),
  ('NA', 'Намибия', 'Namibia', 'Намибия', 'africa', null, '{}'::text[]),
  ('NC', 'Новая Каледония', 'New Caledonia', 'Жаңы Каледония', 'oceania', null, '{}'::text[]),
  ('NE', 'Нигер', 'Niger', 'Нигер', 'africa', null, '{}'::text[]),
  ('NF', 'о-в Норфолк', 'Norfolk Island', 'Норфолк аралы', 'oceania', null, '{}'::text[]),
  ('NG', 'Нигерия', 'Nigeria', 'Нигерия', 'africa', null, '{}'::text[]),
  ('NI', 'Никарагуа', 'Nicaragua', 'Никарагуа', 'northAmerica', null, '{}'::text[]),
  ('NL', 'Нидерланды', 'Netherlands', 'Нидерланд', 'europe', null, array['Holland', 'Голландия']),
  ('NO', 'Норвегия', 'Norway', 'Норвегия', 'europe', null, '{}'::text[]),
  ('NP', 'Непал', 'Nepal', 'Непал', 'asia', null, '{}'::text[]),
  ('NR', 'Науру', 'Nauru', 'Науру', 'oceania', null, '{}'::text[]),
  ('NU', 'Ниуэ', 'Niue', 'Ниуэ', 'oceania', null, '{}'::text[]),
  ('NZ', 'Новая Зеландия', 'New Zealand', 'Жаңы Зеландия', 'oceania', null, '{}'::text[]),
  ('OM', 'Оман', 'Oman', 'Оман', 'asia', null, '{}'::text[]),
  ('PA', 'Панама', 'Panama', 'Панама', 'northAmerica', null, '{}'::text[]),
  ('PE', 'Перу', 'Peru', 'Перу', 'southAmerica', null, '{}'::text[]),
  ('PF', 'Французская Полинезия', 'French Polynesia', 'Полинезия (франциялык)', 'oceania', null, '{}'::text[]),
  ('PG', 'Папуа — Новая Гвинея', 'Papua New Guinea', 'Папуа-Жаңы Гвинея', 'oceania', null, '{}'::text[]),
  ('PH', 'Филиппины', 'Philippines', 'Филиппин', 'asia', null, '{}'::text[]),
  ('PK', 'Пакистан', 'Pakistan', 'Пакистан', 'asia', null, '{}'::text[]),
  ('PL', 'Польша', 'Poland', 'Польша', 'europe', null, '{}'::text[]),
  ('PM', 'Сен-Пьер и Микелон', 'St. Pierre & Miquelon', 'Сен-Пьер жана Микелон', 'northAmerica', null, '{}'::text[]),
  ('PN', 'о-ва Питкэрн', 'Pitcairn Islands', 'Питкэрн аралдары', 'oceania', null, '{}'::text[]),
  ('PR', 'Пуэрто-Рико', 'Puerto Rico', 'Пуэрто-Рико', 'northAmerica', null, '{}'::text[]),
  ('PS', 'Палестина', 'Palestine', 'Палестина аймактары', 'asia', null, '{}'::text[]),
  ('PT', 'Португалия', 'Portugal', 'Португалия', 'europe', null, '{}'::text[]),
  ('PW', 'Палау', 'Palau', 'Палау', 'oceania', null, '{}'::text[]),
  ('PY', 'Парагвай', 'Paraguay', 'Парагвай', 'southAmerica', null, '{}'::text[]),
  ('QA', 'Катар', 'Qatar', 'Катар', 'asia', null, '{}'::text[]),
  ('RE', 'Реюньон', 'Réunion', 'Реюньон', 'africa', null, '{}'::text[]),
  ('RO', 'Румыния', 'Romania', 'Румыния', 'europe', null, '{}'::text[]),
  ('RS', 'Сербия', 'Serbia', 'Сербия', 'europe', null, '{}'::text[]),
  ('RU', 'Россия', 'Russia', 'Россия', 'europe', 14, '{}'::text[]),
  ('RW', 'Руанда', 'Rwanda', 'Руанда', 'africa', null, '{}'::text[]),
  ('SA', 'Саудовская Аравия', 'Saudi Arabia', 'Сауд Арабиясы', 'asia', 6, array['Saudi', 'Сауд']),
  ('SB', 'Соломоновы о-ва', 'Solomon Islands', 'Соломон аралдары', 'oceania', null, '{}'::text[]),
  ('SC', 'Сейшельские о-ва', 'Seychelles', 'Сейшел аралдары', 'africa', null, '{}'::text[]),
  ('SD', 'Судан', 'Sudan', 'Судан', 'africa', null, '{}'::text[]),
  ('SE', 'Швеция', 'Sweden', 'Швеция', 'europe', null, '{}'::text[]),
  ('SG', 'Сингапур', 'Singapore', 'Сингапур', 'asia', null, '{}'::text[]),
  ('SH', 'о-в Св. Елены', 'St. Helena', 'Ыйык Елена', 'africa', null, '{}'::text[]),
  ('SI', 'Словения', 'Slovenia', 'Словения', 'europe', null, '{}'::text[]),
  ('SJ', 'Шпицберген и Ян-Майен', 'Svalbard & Jan Mayen', 'Шпицберген жана Ян-Майен', 'europe', null, '{}'::text[]),
  ('SK', 'Словакия', 'Slovakia', 'Словакия', 'europe', null, '{}'::text[]),
  ('SL', 'Сьерра-Леоне', 'Sierra Leone', 'Сьерра-Леоне', 'africa', null, '{}'::text[]),
  ('SM', 'Сан-Марино', 'San Marino', 'Сан Марино', 'europe', null, '{}'::text[]),
  ('SN', 'Сенегал', 'Senegal', 'Сенегал', 'africa', null, '{}'::text[]),
  ('SO', 'Сомали', 'Somalia', 'Сомали', 'africa', null, '{}'::text[]),
  ('SR', 'Суринам', 'Suriname', 'Суринам', 'southAmerica', null, '{}'::text[]),
  ('SS', 'Южный Судан', 'South Sudan', 'Түштүк Судан', 'africa', null, '{}'::text[]),
  ('ST', 'Сан-Томе и Принсипи', 'São Tomé & Príncipe', 'Сан-Томе жана Принсипи', 'africa', null, '{}'::text[]),
  ('SV', 'Сальвадор', 'El Salvador', 'Эль-Сальвадор', 'northAmerica', null, '{}'::text[]),
  ('SX', 'Синт-Мартен', 'Sint Maarten', 'Синт-Мартен', 'northAmerica', null, '{}'::text[]),
  ('SY', 'Сирия', 'Syria', 'Сирия', 'asia', null, '{}'::text[]),
  ('SZ', 'Эсватини', 'Eswatini', 'Свазиленд', 'africa', null, '{}'::text[]),
  ('TC', 'Тёркс и Кайкос', 'Turks & Caicos Islands', 'Түркс жана Кайкос аралдары', 'northAmerica', null, '{}'::text[]),
  ('TD', 'Чад', 'Chad', 'Чад', 'africa', null, '{}'::text[]),
  ('TG', 'Того', 'Togo', 'Того', 'africa', null, '{}'::text[]),
  ('TH', 'Таиланд', 'Thailand', 'Тайланд', 'asia', 3, '{}'::text[]),
  ('TJ', 'Таджикистан', 'Tajikistan', 'Тажикстан', 'asia', null, '{}'::text[]),
  ('TK', 'Токелау', 'Tokelau', 'Токелау', 'oceania', null, '{}'::text[]),
  ('TL', 'Восточный Тимор', 'Timor-Leste', 'Тимор-Лесте', 'asia', null, '{}'::text[]),
  ('TM', 'Туркменистан', 'Turkmenistan', 'Түркмөнстан', 'asia', null, '{}'::text[]),
  ('TN', 'Тунис', 'Tunisia', 'Тунис', 'africa', null, '{}'::text[]),
  ('TO', 'Тонга', 'Tonga', 'Тонга', 'oceania', null, '{}'::text[]),
  ('TR', 'Турция', 'Türkiye', 'Түркия', 'asia', 1, array['Turkey', 'Турция', 'Түркия']),
  ('TT', 'Тринидад и Тобаго', 'Trinidad & Tobago', 'Тринидад жана Тобаго', 'northAmerica', null, '{}'::text[]),
  ('TV', 'Тувалу', 'Tuvalu', 'Тувалу', 'oceania', null, '{}'::text[]),
  ('TW', 'Тайвань', 'Taiwan', 'Тайвань', 'asia', null, '{}'::text[]),
  ('TZ', 'Танзания', 'Tanzania', 'Танзания', 'africa', null, '{}'::text[]),
  ('UA', 'Украина', 'Ukraine', 'Украина', 'europe', null, '{}'::text[]),
  ('UG', 'Уганда', 'Uganda', 'Уганда', 'africa', null, '{}'::text[]),
  ('UM', 'Внешние малые острова США', 'U.S. Outlying Islands', 'АКШнын сырткы аралдары', 'northAmerica', null, '{}'::text[]),
  ('US', 'США', 'United States', 'АКШ', 'northAmerica', null, array['USA', 'Америка', 'Соединенные Штаты']),
  ('UY', 'Уругвай', 'Uruguay', 'Уругвай', 'southAmerica', null, '{}'::text[]),
  ('UZ', 'Узбекистан', 'Uzbekistan', 'Өзбекстан', 'asia', 8, '{}'::text[]),
  ('VA', 'Ватикан', 'Vatican City', 'Ватикан', 'europe', null, '{}'::text[]),
  ('VC', 'Сент-Винсент и Гренадины', 'St. Vincent & Grenadines', 'Сент-Винсент жана Гренадиндер', 'northAmerica', null, '{}'::text[]),
  ('VE', 'Венесуэла', 'Venezuela', 'Венесуэла', 'southAmerica', null, '{}'::text[]),
  ('VG', 'Виргинские острова (Великобритания)', 'British Virgin Islands', 'Виргин аралдары (Британия)', 'northAmerica', null, '{}'::text[]),
  ('VI', 'Виргинские острова (США)', 'U.S. Virgin Islands', 'Виргин аралдары (АКШ)', 'northAmerica', null, '{}'::text[]),
  ('VN', 'Вьетнам', 'Vietnam', 'Вьетнам', 'asia', 12, '{}'::text[]),
  ('VU', 'Вануату', 'Vanuatu', 'Вануату', 'oceania', null, '{}'::text[]),
  ('WF', 'Уоллис и Футуна', 'Wallis & Futuna', 'Уоллис жана Футуна', 'oceania', null, '{}'::text[]),
  ('WS', 'Самоа', 'Samoa', 'Самоа', 'oceania', null, '{}'::text[]),
  ('XK', 'Косово', 'Kosovo', 'Косово', 'europe', null, '{}'::text[]),
  ('YE', 'Йемен', 'Yemen', 'Йемен', 'asia', null, '{}'::text[]),
  ('YT', 'Майотта', 'Mayotte', 'Майотта', 'africa', null, '{}'::text[]),
  ('ZA', 'Южно-Африканская Республика', 'South Africa', 'Түштүк-Африка Республикасы', 'africa', null, '{}'::text[]),
  ('ZM', 'Замбия', 'Zambia', 'Замбия', 'africa', null, '{}'::text[]),
  ('ZW', 'Зимбабве', 'Zimbabwe', 'Зимбабве', 'africa', null, '{}'::text[])
) as v(code, name_ru, name_en, name_ky, continent, popular, synonyms)
on conflict (code) do nothing;

insert into public.world_cities (country_code, slug, name_ru, name_en, names, popular, synonyms)
select v.country_code, v.slug, v.name_ru, v.name_en, jsonb_build_object('ky', v.name_ky), v.popular, v.synonyms
from (values
  ('TR', 'istanbul', 'Стамбул', 'Istanbul', 'Стамбул', 1, array['Istanbul', 'Стамбуль']),
  ('TR', 'antalya', 'Анталья', 'Antalya', 'Анталья', 2, array['Antalya']),
  ('TR', 'alanya', 'Аланья', 'Alanya', 'Аланья', 3, '{}'::text[]),
  ('TR', 'kemer', 'Кемер', 'Kemer', 'Кемер', 4, '{}'::text[]),
  ('TR', 'belek', 'Белек', 'Belek', 'Белек', null, '{}'::text[]),
  ('TR', 'side', 'Сиде', 'Side', 'Сиде', null, '{}'::text[]),
  ('TR', 'bodrum', 'Бодрум', 'Bodrum', 'Бодрум', null, '{}'::text[]),
  ('TR', 'marmaris', 'Мармарис', 'Marmaris', 'Мармарис', null, '{}'::text[]),
  ('TR', 'fethiye', 'Фетхие', 'Fethiye', 'Фетхие', null, '{}'::text[]),
  ('TR', 'cappadocia', 'Каппадокия', 'Cappadocia', 'Каппадокия', 5, array['Гёреме', 'Goreme']),
  ('TR', 'pamukkale', 'Памуккале', 'Pamukkale', 'Памуккале', null, '{}'::text[]),
  ('TR', 'ankara', 'Анкара', 'Ankara', 'Анкара', null, '{}'::text[]),
  ('TR', 'izmir', 'Измир', 'Izmir', 'Измир', null, '{}'::text[]),
  ('TR', 'trabzon', 'Трабзон', 'Trabzon', 'Трабзон', null, '{}'::text[]),
  ('AE', 'dubai', 'Дубай', 'Dubai', 'Дубай', 1, array['Dubai']),
  ('AE', 'abu-dhabi', 'Абу-Даби', 'Abu Dhabi', 'Абу-Даби', 2, array['Абу Даби']),
  ('AE', 'sharjah', 'Шарджа', 'Sharjah', 'Шарджа', 3, '{}'::text[]),
  ('AE', 'ras-al-khaimah', 'Рас-эль-Хайма', 'Ras Al Khaimah', 'Рас-эль-Хайма', null, '{}'::text[]),
  ('AE', 'fujairah', 'Фуджейра', 'Fujairah', 'Фуджейра', null, '{}'::text[]),
  ('TH', 'bangkok', 'Бангкок', 'Bangkok', 'Бангкок', 1, '{}'::text[]),
  ('TH', 'phuket', 'Пхукет', 'Phuket', 'Пхукет', 2, '{}'::text[]),
  ('TH', 'pattaya', 'Паттайя', 'Pattaya', 'Паттайя', 3, array['Паттайа']),
  ('TH', 'koh-samui', 'Самуи', 'Koh Samui', 'Самуи', null, array['Ко Самуи']),
  ('TH', 'krabi', 'Краби', 'Krabi', 'Краби', null, '{}'::text[]),
  ('TH', 'chiang-mai', 'Чиангмай', 'Chiang Mai', 'Чиангмай', null, array['Чианг Май']),
  ('CN', 'beijing', 'Пекин', 'Beijing', 'Бээжин', 1, '{}'::text[]),
  ('CN', 'shanghai', 'Шанхай', 'Shanghai', 'Шанхай', 2, '{}'::text[]),
  ('CN', 'urumqi', 'Урумчи', 'Urumqi', 'Үрүмчү', 3, '{}'::text[]),
  ('CN', 'kashgar', 'Кашгар', 'Kashgar', 'Кашкар', null, '{}'::text[]),
  ('CN', 'guangzhou', 'Гуанчжоу', 'Guangzhou', 'Гуанчжоу', null, array['Кантон']),
  ('CN', 'sanya', 'Санья', 'Sanya', 'Санья', null, array['Хайнань', 'Hainan']),
  ('CN', 'xian', 'Сиань', 'Xi''an', 'Сиань', null, '{}'::text[]),
  ('CN', 'chengdu', 'Чэнду', 'Chengdu', 'Чэнду', null, '{}'::text[]),
  ('CN', 'yiwu', 'Иу', 'Yiwu', 'Иу', null, '{}'::text[]),
  ('CN', 'shenzhen', 'Шэньчжэнь', 'Shenzhen', 'Шэньчжэнь', null, '{}'::text[]),
  ('EG', 'sharm-el-sheikh', 'Шарм-эль-Шейх', 'Sharm El Sheikh', 'Шарм-эль-Шейх', 1, array['Шарм']),
  ('EG', 'hurghada', 'Хургада', 'Hurghada', 'Хургада', 2, '{}'::text[]),
  ('EG', 'cairo', 'Каир', 'Cairo', 'Каир', 3, '{}'::text[]),
  ('EG', 'luxor', 'Луксор', 'Luxor', 'Луксор', null, '{}'::text[]),
  ('EG', 'marsa-alam', 'Марса-Алам', 'Marsa Alam', 'Марса-Алам', null, '{}'::text[]),
  ('SA', 'mecca', 'Мекка', 'Mecca', 'Мекке', 1, array['Makkah', 'Макка']),
  ('SA', 'medina', 'Медина', 'Medina', 'Мадина', 2, array['Madinah']),
  ('SA', 'jeddah', 'Джидда', 'Jeddah', 'Джидда', null, array['Джедда']),
  ('SA', 'riyadh', 'Эр-Рияд', 'Riyadh', 'Эр-Рияд', null, array['Рияд']),
  ('KZ', 'almaty', 'Алматы', 'Almaty', 'Алматы', 1, array['Алма-Ата']),
  ('KZ', 'astana', 'Астана', 'Astana', 'Астана', 2, '{}'::text[]),
  ('KZ', 'shymkent', 'Шымкент', 'Shymkent', 'Шымкент', null, '{}'::text[]),
  ('KZ', 'turkestan', 'Туркестан', 'Turkestan', 'Түркстан', null, '{}'::text[]),
  ('KZ', 'burabay', 'Боровое', 'Burabay', 'Бурабай', null, array['Бурабай']),
  ('KZ', 'aktau', 'Актау', 'Aktau', 'Актау', null, '{}'::text[]),
  ('UZ', 'tashkent', 'Ташкент', 'Tashkent', 'Ташкен', 1, '{}'::text[]),
  ('UZ', 'samarkand', 'Самарканд', 'Samarkand', 'Самарканд', 2, '{}'::text[]),
  ('UZ', 'bukhara', 'Бухара', 'Bukhara', 'Бухара', 3, '{}'::text[]),
  ('UZ', 'khiva', 'Хива', 'Khiva', 'Хива', null, '{}'::text[]),
  ('UZ', 'fergana', 'Фергана', 'Fergana', 'Фергана', null, '{}'::text[]),
  ('GE', 'tbilisi', 'Тбилиси', 'Tbilisi', 'Тбилиси', 1, '{}'::text[]),
  ('GE', 'batumi', 'Батуми', 'Batumi', 'Батуми', 2, '{}'::text[]),
  ('GE', 'kutaisi', 'Кутаиси', 'Kutaisi', 'Кутаиси', null, '{}'::text[]),
  ('GE', 'sighnaghi', 'Сигнахи', 'Sighnaghi', 'Сигнахи', null, '{}'::text[]),
  ('GE', 'kazbegi', 'Казбеги', 'Kazbegi', 'Казбеги', null, array['Степанцминда', 'Stepantsminda']),
  ('GE', 'borjomi', 'Боржоми', 'Borjomi', 'Боржоми', null, '{}'::text[]),
  ('KR', 'seoul', 'Сеул', 'Seoul', 'Сеул', 1, '{}'::text[]),
  ('KR', 'busan', 'Пусан', 'Busan', 'Пусан', null, array['Пусан', 'Бусан']),
  ('KR', 'jeju', 'Чеджу', 'Jeju', 'Чеджу', 2, array['Чечжу']),
  ('KR', 'incheon', 'Инчхон', 'Incheon', 'Инчхон', null, '{}'::text[]),
  ('MY', 'kuala-lumpur', 'Куала-Лумпур', 'Kuala Lumpur', 'Куала-Лумпур', 1, '{}'::text[]),
  ('MY', 'langkawi', 'Лангкави', 'Langkawi', 'Лангкави', null, '{}'::text[]),
  ('MY', 'penang', 'Пенанг', 'Penang', 'Пенанг', null, '{}'::text[]),
  ('VN', 'nha-trang', 'Нячанг', 'Nha Trang', 'Нячанг', 1, '{}'::text[]),
  ('VN', 'phu-quoc', 'Фукуок', 'Phu Quoc', 'Фукуок', 2, '{}'::text[]),
  ('VN', 'hanoi', 'Ханой', 'Hanoi', 'Ханой', null, '{}'::text[]),
  ('VN', 'ho-chi-minh-city', 'Хошимин', 'Ho Chi Minh City', 'Хошимин', null, array['Сайгон', 'Saigon']),
  ('VN', 'da-nang', 'Дананг', 'Da Nang', 'Дананг', null, '{}'::text[]),
  ('ID', 'bali', 'Бали', 'Bali', 'Бали', 1, '{}'::text[]),
  ('ID', 'jakarta', 'Джакарта', 'Jakarta', 'Джакарта', null, '{}'::text[]),
  ('RU', 'moscow', 'Москва', 'Moscow', 'Москва', 1, '{}'::text[]),
  ('RU', 'saint-petersburg', 'Санкт-Петербург', 'Saint Petersburg', 'Санкт-Петербург', 2, array['Питер', 'Петербург']),
  ('RU', 'kazan', 'Казань', 'Kazan', 'Казань', null, '{}'::text[]),
  ('RU', 'sochi', 'Сочи', 'Sochi', 'Сочи', null, '{}'::text[]),
  ('RU', 'novosibirsk', 'Новосибирск', 'Novosibirsk', 'Новосибирск', null, '{}'::text[]),
  ('MV', 'male', 'Мале', 'Malé', 'Мале', 1, array['Мальдивы']),
  ('JP', 'tokyo', 'Токио', 'Tokyo', 'Токио', 1, '{}'::text[]),
  ('JP', 'kyoto', 'Киото', 'Kyoto', 'Киото', null, '{}'::text[]),
  ('JP', 'osaka', 'Осака', 'Osaka', 'Осака', null, '{}'::text[]),
  ('AZ', 'baku', 'Баку', 'Baku', 'Баку', 1, '{}'::text[]),
  ('AZ', 'gabala', 'Габала', 'Gabala', 'Габала', null, '{}'::text[]),
  ('AM', 'yerevan', 'Ереван', 'Yerevan', 'Ереван', 1, '{}'::text[]),
  ('IT', 'rome', 'Рим', 'Rome', 'Рим', 1, '{}'::text[]),
  ('IT', 'milan', 'Милан', 'Milan', 'Милан', null, '{}'::text[]),
  ('IT', 'venice', 'Венеция', 'Venice', 'Венеция', null, '{}'::text[]),
  ('IT', 'florence', 'Флоренция', 'Florence', 'Флоренция', null, '{}'::text[]),
  ('FR', 'paris', 'Париж', 'Paris', 'Париж', 1, '{}'::text[]),
  ('FR', 'nice', 'Ницца', 'Nice', 'Ницца', null, '{}'::text[]),
  ('ES', 'barcelona', 'Барселона', 'Barcelona', 'Барселона', 1, '{}'::text[]),
  ('ES', 'madrid', 'Мадрид', 'Madrid', 'Мадрид', null, '{}'::text[]),
  ('DE', 'berlin', 'Берлин', 'Berlin', 'Берлин', 1, '{}'::text[]),
  ('DE', 'munich', 'Мюнхен', 'Munich', 'Мюнхен', null, '{}'::text[]),
  ('CZ', 'prague', 'Прага', 'Prague', 'Прага', 1, '{}'::text[]),
  ('AT', 'vienna', 'Вена', 'Vienna', 'Вена', 1, '{}'::text[]),
  ('GB', 'london', 'Лондон', 'London', 'Лондон', 1, '{}'::text[]),
  ('NL', 'amsterdam', 'Амстердам', 'Amsterdam', 'Амстердам', 1, '{}'::text[]),
  ('HU', 'budapest', 'Будапешт', 'Budapest', 'Будапешт', 1, '{}'::text[]),
  ('CH', 'zurich', 'Цюрих', 'Zurich', 'Цюрих', null, '{}'::text[]),
  ('GR', 'athens', 'Афины', 'Athens', 'Афины', 1, '{}'::text[]),
  ('GR', 'crete', 'Крит', 'Crete', 'Крит', null, '{}'::text[]),
  ('CY', 'larnaca', 'Ларнака', 'Larnaca', 'Ларнака', null, '{}'::text[]),
  ('CY', 'paphos', 'Пафос', 'Paphos', 'Пафос', null, '{}'::text[]),
  ('ME', 'budva', 'Будва', 'Budva', 'Будва', null, '{}'::text[]),
  ('US', 'new-york', 'Нью-Йорк', 'New York', 'Нью-Йорк', 1, '{}'::text[]),
  ('US', 'los-angeles', 'Лос-Анджелес', 'Los Angeles', 'Лос-Анджелес', null, '{}'::text[]),
  ('US', 'miami', 'Майами', 'Miami', 'Майами', null, '{}'::text[]),
  ('CA', 'toronto', 'Торонто', 'Toronto', 'Торонто', null, '{}'::text[]),
  ('MX', 'cancun', 'Канкун', 'Cancún', 'Канкун', null, '{}'::text[]),
  ('BR', 'rio-de-janeiro', 'Рио-де-Жанейро', 'Rio de Janeiro', 'Рио-де-Жанейро', null, '{}'::text[]),
  ('IN', 'delhi', 'Дели', 'Delhi', 'Дели', 1, array['Нью-Дели']),
  ('IN', 'goa', 'Гоа', 'Goa', 'Гоа', 2, '{}'::text[]),
  ('IN', 'agra', 'Агра', 'Agra', 'Агра', null, array['Тадж-Махал']),
  ('LK', 'colombo', 'Коломбо', 'Colombo', 'Коломбо', null, array['Шри-Ланка']),
  ('SG', 'singapore', 'Сингапур', 'Singapore', 'Сингапур', 1, '{}'::text[]),
  ('HK', 'hong-kong', 'Гонконг', 'Hong Kong', 'Гонконг', 1, '{}'::text[]),
  ('QA', 'doha', 'Доха', 'Doha', 'Доха', 1, '{}'::text[]),
  ('OM', 'muscat', 'Маскат', 'Muscat', 'Маскат', null, '{}'::text[]),
  ('JO', 'amman', 'Амман', 'Amman', 'Амман', null, '{}'::text[]),
  ('JO', 'petra', 'Петра', 'Petra', 'Петра', null, '{}'::text[]),
  ('IL', 'jerusalem', 'Иерусалим', 'Jerusalem', 'Иерусалим', null, '{}'::text[]),
  ('MN', 'ulaanbaatar', 'Улан-Батор', 'Ulaanbaatar', 'Улан-Батор', null, '{}'::text[]),
  ('TJ', 'dushanbe', 'Душанбе', 'Dushanbe', 'Душанбе', 1, '{}'::text[]),
  ('TJ', 'khujand', 'Худжанд', 'Khujand', 'Кожент', null, '{}'::text[]),
  ('TM', 'ashgabat', 'Ашхабад', 'Ashgabat', 'Ашгабат', null, '{}'::text[]),
  ('NP', 'kathmandu', 'Катманду', 'Kathmandu', 'Катманду', null, '{}'::text[]),
  ('PH', 'manila', 'Манила', 'Manila', 'Манила', null, '{}'::text[]),
  ('PH', 'boracay', 'Боракай', 'Boracay', 'Боракай', null, '{}'::text[]),
  ('TZ', 'zanzibar', 'Занзибар', 'Zanzibar', 'Занзибар', null, '{}'::text[]),
  ('KE', 'nairobi', 'Найроби', 'Nairobi', 'Найроби', null, '{}'::text[]),
  ('MA', 'marrakesh', 'Марракеш', 'Marrakesh', 'Марракеш', null, '{}'::text[]),
  ('TN', 'hammamet', 'Хаммамет', 'Hammamet', 'Хаммамет', null, '{}'::text[]),
  ('AU', 'sydney', 'Сидней', 'Sydney', 'Сидней', null, '{}'::text[])
) as v(country_code, slug, name_ru, name_en, name_ky, popular, synonyms)
on conflict (slug) do nothing;

insert into public.travel_activities (slug, icon, name_ru, name_en, names, synonyms, sort_order)
select v.slug, v.icon, v.name_ru, v.name_en, jsonb_build_object('ky', v.name_ky), v.synonyms, v.sort_order
from (values
  ('beach', 'beach', 'Пляж и море', 'Beach & sea', 'Пляж жана деңиз', array['пляж', 'море', 'beach', 'sea'], 10),
  ('sightseeing', 'sightseeing', 'Экскурсии', 'Sightseeing', 'Экскурсиялар', array['экскурсия', 'достопримечательности', 'tour'], 20),
  ('shopping', 'shopping', 'Шопинг', 'Shopping', 'Шопинг', array['шоппинг', 'покупки', 'рынок', 'market'], 30),
  ('food', 'food', 'Гастрономия', 'Food & drink', 'Гастрономия', array['еда', 'кухня', 'рестораны', 'gastronomy'], 40),
  ('ski', 'ski', 'Горнолыжный отдых', 'Skiing', 'Тоо лыжа эс алуусу', array['лыжи', 'сноуборд', 'горнолыжка', 'snowboard'], 50),
  ('diving', 'diving', 'Дайвинг и снорклинг', 'Diving & snorkelling', 'Дайвинг жана снорклинг', array['дайвинг', 'снорклинг', 'подводное плавание', 'snorkeling'], 60),
  ('safari', 'safari', 'Сафари', 'Safari', 'Сафари', array['джип-сафари', 'пустыня', 'desert'], 70),
  ('cruise', 'cruise', 'Круиз', 'Cruise', 'Круиз', array['лайнер', 'теплоход', 'яхта'], 80),
  ('theme-parks', 'theme-parks', 'Парки развлечений', 'Theme parks', 'Оюн-зоок парктары', array['диснейленд', 'аквапарк', 'disneyland', 'waterpark'], 90),
  ('kids', 'kids', 'С детьми', 'With kids', 'Балдар менен', array['дети', 'семья', 'семейный', 'family'], 100),
  ('honeymoon', 'honeymoon', 'Медовый месяц', 'Honeymoon', 'Бал айы', array['свадебное путешествие', 'романтика', 'romantic'], 110),
  ('wellness', 'wellness', 'Лечение и SPA', 'Wellness & spa', 'Дарылануу жана SPA', array['спа', 'санаторий', 'медицинский туризм', 'spa'], 120),
  ('pilgrimage', 'pilgrimage', 'Умра и хадж', 'Umrah & Hajj', 'Умра жана ажылык', array['умра', 'хадж', 'паломничество', 'зыярат', 'umrah', 'hajj'], 130),
  ('study', 'study', 'Учёба и языки', 'Study & languages', 'Окуу жана тилдер', array['языковые курсы', 'учеба', 'стажировка', 'language course'], 140),
  ('business', 'business', 'Выставки и бизнес', 'Trade fairs & business', 'Көргөзмөлөр жана бизнес', array['выставка', 'бизнес-тур', 'кантонская ярмарка', 'canton fair'], 150),
  ('festivals', 'festivals', 'Фестивали и концерты', 'Festivals & concerts', 'Фестивалдар жана концерттер', array['фестиваль', 'концерт', 'festival', 'concert'], 160),
  ('nature', 'nature', 'Природа и треккинг', 'Nature & trekking', 'Жаратылыш жана треккинг', array['треккинг', 'поход', 'горы', 'hiking'], 170),
  ('sports', 'sports', 'Спортивные события', 'Sports events', 'Спорттук иш-чаралар', array['футбол', 'матч', 'чемпионат', 'football'], 180)
) as v(slug, icon, name_ru, name_en, name_ky, synonyms, sort_order)
on conflict (slug) do nothing;


-- ============ данные тура за границей ============

-- Маршрут, активности и пакет тура на языке _lang — для карточки и страницы
-- тура. null — у тура ничего этого нет.
create or replace function public.world_tour_json(_tour_id uuid, _lang text)
returns jsonb
language sql
stable
set search_path = public
as $$
  with lang as (
    select public.i18n_lang(_lang) as code
  ),
  t as (
    select * from public.tours where id = _tour_id
  ),
  stops as (
    select jsonb_agg(jsonb_build_object(
        'country', s.country_code,
        'country_name', public.i18n_ref_name(wc.name_ru, wc.name_en, wc.names, lang.code),
        'continent', wc.continent,
        'city', ci.slug,
        'city_name', coalesce(public.i18n_ref_name(ci.name_ru, ci.name_en, ci.names, lang.code), s.custom_city),
        'nights', s.nights)
      order by s.position) as list
    from public.tour_stops s
    join public.world_countries wc on wc.code = s.country_code
    left join public.world_cities ci on ci.id = s.city_id
    cross join lang
    where s.tour_id = _tour_id
  ),
  acts as (
    select jsonb_agg(x.item order by x.ord) as list
    from (
      select jsonb_build_object('slug', a.slug, 'icon', a.icon,
          'name', public.i18n_ref_name(a.name_ru, a.name_en, a.names, lang.code)) as item,
        a.sort_order::bigint as ord
      from public.tour_activities ta
      join public.travel_activities a on a.id = ta.activity_id and a.is_active
      cross join lang
      where ta.tour_id = _tour_id
      union all
      -- Свои активности оператора — как он их вписал, после справочных.
      select jsonb_build_object('slug', null, 'icon', null, 'name', c.name), 1000000 + c.n
      from t
      cross join lateral unnest(t.custom_activities) with ordinality as c(name, n)
    ) x
  )
  select case
    when s.list is null and a.list is null
      and not t.includes_flight and not t.includes_transfer and not t.includes_insurance
      and t.hotel_stars is null and t.meal_plan is null then null
    else jsonb_build_object(
      'stops', coalesce(s.list, '[]'::jsonb),
      'activities', coalesce(a.list, '[]'::jsonb),
      'flight', t.includes_flight,
      'hotel_stars', t.hotel_stars,
      'meals', t.meal_plan,
      'transfer', t.includes_transfer,
      'insurance', t.includes_insurance)
  end
  from t
  cross join stops s
  cross join acts a
$$;
revoke all on function public.world_tour_json(uuid, text) from public, anon, authenticated;

-- Ключ `world` из save_tour(): маршрут, активности и пакет тура целиком
-- заменяются. Без ключа (или null) ничего не меняется. Вызывается только
-- из save_tour (тур уже проверен: свой, не удалён).
--   world: {
--     stops: [{country: "TR", city_id: uuid | null, city: "свой город" | null, nights: 3 | null}],
--     activities: ["beach", …], custom_activities: ["…"],
--     flight, transfer, insurance: boolean, hotel_stars: 1–5 | null,
--     meals: "ro" | "bb" | "hb" | "fb" | "ai" | "uai" | null
--   }
create or replace function public.save_tour_world(_tour_id uuid, _data jsonb)
returns void
language plpgsql
set search_path = public
as $$
declare
  _w jsonb := _data -> 'world';
  _stop jsonb;
  _n integer := 0;
  _country text;
  _city uuid;
  _custom text;
  _nights integer;
  _act uuid;
  _acts text[];
  _custom_acts text[] := '{}';
  _stars integer;
  _meals text;
begin
  if _w is null or jsonb_typeof(_w) = 'null' then
    return;
  end if;
  if jsonb_typeof(_w) <> 'object'
    or jsonb_typeof(coalesce(_w -> 'stops', '[]'::jsonb)) not in ('array', 'null')
    or jsonb_typeof(coalesce(_w -> 'activities', '[]'::jsonb)) not in ('array', 'null')
    or jsonb_array_length(coalesce(nullif(_w -> 'stops', 'null'::jsonb), '[]'::jsonb)) > 30 then
    raise exception 'tour_invalid_world: Проверьте маршрут тура' using errcode = '22023', hint = 'invalid_world';
  end if;

  delete from public.tour_stops where tour_id = _tour_id;
  for _stop in
    select * from jsonb_array_elements(coalesce(nullif(_w -> 'stops', 'null'::jsonb), '[]'::jsonb))
  loop
    if jsonb_typeof(_stop) <> 'object' then
      raise exception 'tour_invalid_world: Проверьте маршрут тура' using errcode = '22023', hint = 'invalid_world';
    end if;
    _country := upper(btrim(coalesce(_stop ->> 'country', '')));
    if not exists (select 1 from public.world_countries c where c.code = _country) then
      raise exception 'tour_invalid_world: Проверьте страны маршрута' using errcode = '22023', hint = 'invalid_world';
    end if;
    begin
      _city := nullif(btrim(coalesce(_stop ->> 'city_id', '')), '')::uuid;
      _nights := nullif(btrim(coalesce(_stop ->> 'nights', '')), '')::integer;
    exception when others then
      raise exception 'tour_invalid_world: Проверьте маршрут тура' using errcode = '22023', hint = 'invalid_world';
    end;
    if _city is not null
      and not exists (select 1 from public.world_cities c where c.id = _city and c.country_code = _country) then
      raise exception 'tour_invalid_world: Город не из этой страны' using errcode = '22023', hint = 'invalid_world';
    end if;
    if _nights is not null and (_nights < 0 or _nights > 90) then
      raise exception 'tour_invalid_world: Ночей в городе — от 0 до 90' using errcode = '22023', hint = 'invalid_world';
    end if;
    _custom := null;
    if _city is null then
      _custom := nullif(btrim(regexp_replace(coalesce(_stop ->> 'city', ''), '\s+', ' ', 'g')), '');
      if char_length(coalesce(_custom, '')) > 80 then
        raise exception 'tour_invalid_world: Название города — до 80 символов' using errcode = '22023', hint = 'invalid_world';
      end if;
      -- Вписанный город, который есть в справочнике этой страны, — он и есть.
      if _custom is not null then
        select c.id into _city
        from public.world_cities c
        where c.country_code = _country
          and lower(_custom) in (lower(c.name_ru), lower(c.name_en), lower(coalesce(c.names ->> 'ky', '')))
        order by c.popular nulls last, c.name_ru
        limit 1;
        if _city is not null then
          _custom := null;
        end if;
      end if;
    end if;
    _n := _n + 1;
    insert into public.tour_stops (tour_id, position, country_code, city_id, custom_city, nights)
    values (_tour_id, _n, _country, _city, _custom, _nights);
  end loop;

  delete from public.tour_activities where tour_id = _tour_id;
  _acts := public.jsonb_text_list(_w -> 'activities', 40, 40, 'activities');
  insert into public.tour_activities (tour_id, activity_id)
  select distinct _tour_id, a.id
  from public.travel_activities a
  where a.is_active and a.slug = any (_acts);

  foreach _custom in array public.jsonb_text_list(_w -> 'custom_activities', 10, 40, 'custom_activities') loop
    _custom := regexp_replace(_custom, '\s+', ' ', 'g');
    -- Вписанная активность, которая есть в справочнике, — она и есть.
    select a.id into _act
    from public.travel_activities a
    where a.is_active
      and lower(_custom) in (lower(a.name_ru), lower(a.name_en), lower(coalesce(a.names ->> 'ky', '')))
    limit 1;
    if _act is not null then
      insert into public.tour_activities (tour_id, activity_id) values (_tour_id, _act)
      on conflict do nothing;
    elsif not exists (select 1 from unnest(_custom_acts) u where lower(u) = lower(_custom)) then
      _custom_acts := _custom_acts || _custom;
    end if;
  end loop;

  begin
    _stars := nullif(btrim(coalesce(_w ->> 'hotel_stars', '')), '')::integer;
  exception when others then
    raise exception 'tour_invalid_world: Проверьте звёзды отеля' using errcode = '22023', hint = 'invalid_world';
  end;
  if _stars is not null and (_stars < 1 or _stars > 5) then
    raise exception 'tour_invalid_world: Звёзд у отеля — от 1 до 5' using errcode = '22023', hint = 'invalid_world';
  end if;
  _meals := nullif(lower(btrim(coalesce(_w ->> 'meals', ''))), '');
  if _meals is not null and _meals not in ('ro', 'bb', 'hb', 'fb', 'ai', 'uai') then
    raise exception 'tour_invalid_world: Проверьте питание' using errcode = '22023', hint = 'invalid_world';
  end if;

  update public.tours set
    custom_activities = _custom_acts,
    includes_flight = coalesce(_w -> 'flight' = 'true'::jsonb, false),
    includes_transfer = coalesce(_w -> 'transfer' = 'true'::jsonb, false),
    includes_insurance = coalesce(_w -> 'insurance' = 'true'::jsonb, false),
    hotel_stars = _stars,
    meal_plan = _meals
  where id = _tour_id;
end
$$;
revoke all on function public.save_tour_world(uuid, jsonb) from public, anon, authenticated;

-- ============ «Копировать тур» ============
-- Черновик со всем, что есть в туре: тексты, программа, фото (те же файлы),
-- виды, места, маршрут, активности, пакет и переводы. К названию — «(копия)»
-- на языке тура. Отзывы, рейтинг, продвижение и отметки не копируются.
create or replace function public.duplicate_tour(_tour_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _org uuid := public.my_organizer_id();
  _src public.tours%rowtype;
  _id uuid;
  _title text;
  _suffix text;
begin
  if _uid is null or _org is null then
    raise exception 'organizer_required: Нужен профиль организатора' using errcode = '42501';
  end if;
  select * into _src from public.tours
  where id = _tour_id and organizer_id = _org and deleted_at is null;
  if not found then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002';
  end if;

  _suffix := case _src.original_language when 'en' then ' (copy)' when 'ky' then ' (көчүрмө)' else ' (копия)' end;
  _title := btrim(left(_src.title, 120 - char_length(_suffix))) || _suffix;

  insert into public.tours (
    organizer_id, slug, title, short_description, description, format, start_point, end_point,
    duration_hours, min_participants, max_participants, price_kgs, difficulty, min_age,
    included, not_included, what_to_bring, requirements, status, original_language,
    custom_activities, includes_flight, hotel_stars, meal_plan, includes_transfer, includes_insurance)
  values (
    _org, public.unique_tour_slug(_title), _title, _src.short_description, _src.description,
    _src.format, _src.start_point, _src.end_point, _src.duration_hours, _src.min_participants,
    _src.max_participants, _src.price_kgs, _src.difficulty, _src.min_age, _src.included,
    _src.not_included, _src.what_to_bring, _src.requirements, 'draft', _src.original_language,
    _src.custom_activities, _src.includes_flight, _src.hotel_stars, _src.meal_plan,
    _src.includes_transfer, _src.includes_insurance)
  returning id into _id;

  insert into public.tour_days (tour_id, day_number, title, description)
  select _id, d.day_number, d.title, d.description
  from public.tour_days d where d.tour_id = _tour_id;

  insert into public.tour_media (tour_id, url, is_cover, sort_order)
  select _id, m.url, m.is_cover, m.sort_order
  from public.tour_media m where m.tour_id = _tour_id;

  insert into public.tour_categories (tour_id, category_id)
  select _id, tc.category_id
  from public.tour_categories tc
  join public.categories c on c.id = tc.category_id and c.is_active
  where tc.tour_id = _tour_id;

  insert into public.tour_locations (tour_id, location_id)
  select _id, tl.location_id from public.tour_locations tl where tl.tour_id = _tour_id;

  insert into public.tour_stops (tour_id, position, country_code, city_id, custom_city, nights)
  select _id, s.position, s.country_code, s.city_id, s.custom_city, s.nights
  from public.tour_stops s where s.tour_id = _tour_id;

  insert into public.tour_activities (tour_id, activity_id)
  select _id, ta.activity_id from public.tour_activities ta where ta.tour_id = _tour_id;

  insert into public.tour_translations (tour_id, lang, title, short_description, description,
    included, not_included, what_to_bring, requirements)
  select _id, tt.lang,
    btrim(left(tt.title, 190)) || case tt.lang when 'en' then ' (copy)' when 'ky' then ' (көчүрмө)' else ' (копия)' end,
    tt.short_description, tt.description, tt.included, tt.not_included, tt.what_to_bring, tt.requirements
  from public.tour_translations tt where tt.tour_id = _tour_id;

  insert into public.tour_day_translations (tour_day_id, lang, title, description)
  select nd.id, dt.lang, dt.title, dt.description
  from public.tour_days od
  join public.tour_day_translations dt on dt.tour_day_id = od.id
  join public.tour_days nd on nd.tour_id = _id and nd.day_number = od.day_number
  where od.tour_id = _tour_id;

  return _id;
end
$$;
revoke all on function public.duplicate_tour(uuid) from public, anon;
grant execute on function public.duplicate_tour(uuid) to authenticated;

-- ============ справочник для формы тура и админки ============
-- Страны (все), города справочника и действующие активности на языке p_lang.
create or replace function public.get_world_reference(p_lang text default 'ru')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with lang as (
    select public.i18n_lang(p_lang) as code
  )
  select jsonb_build_object(
    'countries', coalesce((
      select jsonb_agg(jsonb_build_object(
          'code', c.code,
          'name', public.i18n_ref_name(c.name_ru, c.name_en, c.names, lang.code),
          'name_en', c.name_en,
          'continent', c.continent,
          'popular', c.popular,
          'synonyms', to_jsonb(c.synonyms))
        order by public.i18n_ref_name(c.name_ru, c.name_en, c.names, lang.code))
      from public.world_countries c
    ), '[]'::jsonb),
    'cities', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', ci.id,
          'slug', ci.slug,
          'country', ci.country_code,
          'name', public.i18n_ref_name(ci.name_ru, ci.name_en, ci.names, lang.code),
          'name_en', ci.name_en,
          'popular', ci.popular,
          'synonyms', to_jsonb(ci.synonyms))
        order by ci.country_code, ci.popular nulls last,
          public.i18n_ref_name(ci.name_ru, ci.name_en, ci.names, lang.code))
      from public.world_cities ci
    ), '[]'::jsonb),
    'activities', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', a.id,
          'slug', a.slug,
          'icon', a.icon,
          'name', public.i18n_ref_name(a.name_ru, a.name_en, a.names, lang.code))
        order by a.sort_order, a.name_ru)
      from public.travel_activities a
      where a.is_active
    ), '[]'::jsonb)
  )
  from lang
$$;
revoke all on function public.get_world_reference(text) from public;
grant execute on function public.get_world_reference(text) to anon, authenticated, service_role;

-- ============ подборки ============

-- Опубликованные туры «Вокруг света», которые подходят под правило подборки
-- (как фильтры каталога: страна — любая из списка, часть света — любая,
-- активность — любая; «с перелётом», «всё включено» — обязательно).
create or replace function public.collection_tour_ids(
  _countries text[], _continents text[], _activities text[], _flight boolean, _all_inclusive boolean
)
returns setof uuid
language sql
stable
set search_path = public
as $$
  select t.id
  from public.tours t
  where t.status = 'published'
    and t.deleted_at is null
    and public.is_active_organizer(t.organizer_id)
    and exists (
      select 1 from public.tour_categories tc
      join public.categories c on c.id = tc.category_id
      where tc.tour_id = t.id and c.slug = 'type-agencies')
    and (cardinality(_countries) = 0 or exists (
      select 1 from public.tour_stops s where s.tour_id = t.id and s.country_code = any (_countries)))
    and (cardinality(_continents) = 0 or exists (
      select 1 from public.tour_stops s
      join public.world_countries wc on wc.code = s.country_code
      where s.tour_id = t.id and wc.continent = any (_continents)))
    and (cardinality(_activities) = 0 or exists (
      select 1 from public.tour_activities ta
      join public.travel_activities a on a.id = ta.activity_id and a.is_active
      where ta.tour_id = t.id and a.slug = any (_activities)))
    and (not _flight or t.includes_flight)
    and (not _all_inclusive or t.meal_plan in ('ai', 'uai'))
$$;
revoke all on function public.collection_tour_ids(text[], text[], text[], boolean, boolean)
  from public, anon, authenticated;

-- Подборки для главной: действующие и с турами, по порядку. cover_url — фото
-- лучшего по отзывам тура подборки; category_id — вид «Вокруг света» (ссылка
-- в каталог).
create or replace function public.get_world_collections(p_lang text default 'ru')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with lang as (
    select public.i18n_lang(p_lang) as code
  ),
  list as (
    select c.*,
      array(select public.collection_tour_ids(c.countries, c.continents, c.activities, c.flight, c.all_inclusive)) as ids
    from public.tour_collections c
    where c.is_active
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', l.id,
      'category_id', (select c.id from public.categories c where c.slug = 'type-agencies'),
      'name', public.i18n_ref_name(l.name_ru, l.name_en, l.names, lang.code),
      'emoji', l.emoji,
      'countries', to_jsonb(l.countries),
      'continents', to_jsonb(l.continents),
      'activities', to_jsonb(l.activities),
      'flight', l.flight,
      'all_inclusive', l.all_inclusive,
      'tours_count', cardinality(l.ids),
      'cover_url', (
        select m.url
        from public.tours t
        join public.tour_media m on m.tour_id = t.id
        where t.id = any (l.ids)
        order by t.average_rating desc, t.total_reviews desc, t.published_at desc nulls last,
          m.is_cover desc, m.sort_order, m.id
        limit 1))
    order by l.sort_order, l.created_at), '[]'::jsonb)
  from list l
  cross join lang
  where cardinality(l.ids) > 0
$$;
revoke all on function public.get_world_collections(text) from public;
grant execute on function public.get_world_collections(text) to anon, authenticated, service_role;

-- ============ /admin/world: модератор и администратор ============

-- Всё для страницы: подборки (и пустые), активности (и выключенные), города
-- справочника, свои города и активности операторов — с числом туров
-- (не удалённых, любого статуса).
create or replace function public.staff_world()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_moderator();
  return jsonb_build_object(
    'collections', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', c.id, 'name_ru', c.name_ru, 'name_en', c.name_en, 'name_ky', c.names ->> 'ky',
          'emoji', c.emoji, 'countries', to_jsonb(c.countries), 'continents', to_jsonb(c.continents),
          'activities', to_jsonb(c.activities), 'flight', c.flight, 'all_inclusive', c.all_inclusive,
          'sort_order', c.sort_order, 'is_active', c.is_active,
          'tours_count', (select count(*) from public.collection_tour_ids(
            c.countries, c.continents, c.activities, c.flight, c.all_inclusive)))
        order by c.sort_order, c.created_at)
      from public.tour_collections c
    ), '[]'::jsonb),
    'activities', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', a.id, 'slug', a.slug, 'icon', a.icon, 'name_ru', a.name_ru, 'name_en', a.name_en,
          'name_ky', a.names ->> 'ky', 'sort_order', a.sort_order, 'is_active', a.is_active,
          'tours_count', (select count(*) from public.tour_activities ta
            join public.tours t on t.id = ta.tour_id and t.deleted_at is null
            where ta.activity_id = a.id))
        order by a.sort_order, a.name_ru)
      from public.travel_activities a
    ), '[]'::jsonb),
    'cities', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', ci.id, 'slug', ci.slug, 'country', ci.country_code, 'country_name', wc.name_ru,
          'name_ru', ci.name_ru, 'name_en', ci.name_en, 'name_ky', ci.names ->> 'ky',
          'popular', ci.popular,
          'tours_count', (select count(distinct s.tour_id) from public.tour_stops s
            join public.tours t on t.id = s.tour_id and t.deleted_at is null
            where s.city_id = ci.id))
        order by wc.name_ru, ci.popular nulls last, ci.name_ru)
      from public.world_cities ci
      join public.world_countries wc on wc.code = ci.country_code
    ), '[]'::jsonb),
    'custom_cities', coalesce((
      select jsonb_agg(x.item order by x.tours desc, x.name)
      from (
        select jsonb_build_object('country', s.country_code, 'country_name', wc.name_ru,
            'name', min(s.custom_city), 'tours_count', count(distinct s.tour_id)) as item,
          count(distinct s.tour_id) as tours, lower(min(s.custom_city)) as name
        from public.tour_stops s
        join public.tours t on t.id = s.tour_id and t.deleted_at is null
        join public.world_countries wc on wc.code = s.country_code
        where s.custom_city is not null
        group by s.country_code, wc.name_ru, lower(s.custom_city)
      ) x
    ), '[]'::jsonb),
    'custom_activities', coalesce((
      select jsonb_agg(x.item order by x.tours desc, x.name)
      from (
        select jsonb_build_object('name', min(c.name), 'tours_count', count(distinct t.id)) as item,
          count(distinct t.id) as tours, lower(min(c.name)) as name
        from public.tours t
        cross join lateral unnest(t.custom_activities) as c(name)
        where t.deleted_at is null
        group by lower(c.name)
      ) x
    ), '[]'::jsonb)
  );
end
$$;
revoke all on function public.staff_world() from public, anon;
grant execute on function public.staff_world() to authenticated;

-- Название на трёх языках из p_data: name_ru обязательно, name_en и name_ky
-- можно не давать (тогда на сайте — русское).
create or replace function public.world_names_check(_data jsonb, _min integer, _max integer)
returns void
language plpgsql
immutable
set search_path = public
as $$
begin
  if char_length(btrim(coalesce(_data ->> 'name_ru', ''))) not between _min and _max
    or char_length(btrim(coalesce(_data ->> 'name_en', ''))) > _max
    or char_length(btrim(coalesce(_data ->> 'name_ky', ''))) > _max then
    raise exception 'world_invalid_name: Название — от % до % символов', _min, _max
      using errcode = '22023', hint = 'invalid_name';
  end if;
end
$$;
revoke all on function public.world_names_check(jsonb, integer, integer) from public, anon, authenticated;

-- Подборка: без id — новая, с id — правка. Журнал: world.collection.
create or replace function public.staff_save_collection(p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _id uuid;
  _old public.tour_collections%rowtype;
  _countries text[];
  _continents text[];
  _activities text[];
  _emoji text := nullif(btrim(coalesce(p_data ->> 'emoji', '')), '');
  _sort integer;
begin
  perform public.assert_moderator();
  perform public.world_names_check(p_data, 2, 60);
  begin
    _id := nullif(p_data ->> 'id', '')::uuid;
    _sort := coalesce(nullif(p_data ->> 'sort_order', '')::integer, 0);
  exception when others then
    raise exception 'world_invalid: Проверьте поля подборки' using errcode = '22023', hint = 'invalid';
  end;
  _countries := array(select distinct upper(x) from unnest(public.jsonb_text_list(p_data -> 'countries', 60, 2, 'countries')) x);
  _continents := array(select distinct x from unnest(public.jsonb_text_list(p_data -> 'continents', 6, 20, 'continents')) x);
  _activities := array(select distinct x from unnest(public.jsonb_text_list(p_data -> 'activities', 40, 40, 'activities')) x);
  if exists (select 1 from unnest(_countries) x where not exists (select 1 from public.world_countries c where c.code = x))
    or exists (select 1 from unnest(_continents) x where x not in ('asia', 'europe', 'africa', 'northAmerica', 'southAmerica', 'oceania'))
    or exists (select 1 from unnest(_activities) x where not exists (select 1 from public.travel_activities a where a.slug = x)) then
    raise exception 'world_invalid: Проверьте страны, части света и активности' using errcode = '22023', hint = 'invalid';
  end if;
  if char_length(coalesce(_emoji, '')) > 8 then
    raise exception 'world_invalid: Значок — один эмодзи' using errcode = '22023', hint = 'invalid';
  end if;

  if _id is null then
    insert into public.tour_collections (name_ru, name_en, names, emoji, countries, continents,
      activities, flight, all_inclusive, sort_order, is_active)
    values (btrim(p_data ->> 'name_ru'), btrim(coalesce(p_data ->> 'name_en', '')),
      jsonb_strip_nulls(jsonb_build_object('ky', nullif(btrim(coalesce(p_data ->> 'name_ky', '')), ''))),
      _emoji, _countries, _continents, _activities,
      coalesce(p_data -> 'flight' = 'true'::jsonb, false),
      coalesce(p_data -> 'all_inclusive' = 'true'::jsonb, false),
      _sort, coalesce(p_data -> 'is_active' <> 'false'::jsonb, true))
    returning id into _id;
    perform public.log_admin_action('world.collection', 'tour_collection', _id, null, p_data);
  else
    select * into _old from public.tour_collections where id = _id for update;
    if not found then
      raise exception 'world_not_found: Подборка не найдена' using errcode = 'P0002', hint = 'not_found';
    end if;
    update public.tour_collections set
      name_ru = btrim(p_data ->> 'name_ru'),
      name_en = btrim(coalesce(p_data ->> 'name_en', '')),
      names = jsonb_strip_nulls(jsonb_build_object('ky', nullif(btrim(coalesce(p_data ->> 'name_ky', '')), ''))),
      emoji = _emoji,
      countries = _countries,
      continents = _continents,
      activities = _activities,
      flight = coalesce(p_data -> 'flight' = 'true'::jsonb, false),
      all_inclusive = coalesce(p_data -> 'all_inclusive' = 'true'::jsonb, false),
      sort_order = _sort,
      is_active = coalesce(p_data -> 'is_active' <> 'false'::jsonb, true)
    where id = _id;
    perform public.log_admin_action('world.collection', 'tour_collection', _id, to_jsonb(_old), p_data);
  end if;
  return _id;
end
$$;
revoke all on function public.staff_save_collection(jsonb) from public, anon;
grant execute on function public.staff_save_collection(jsonb) to authenticated;

create or replace function public.staff_delete_collection(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _old public.tour_collections%rowtype;
begin
  perform public.assert_moderator();
  delete from public.tour_collections where id = p_id returning * into _old;
  if not found then
    raise exception 'world_not_found: Подборка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform public.log_admin_action('world.collection.delete', 'tour_collection', p_id, to_jsonb(_old), null);
end
$$;
revoke all on function public.staff_delete_collection(uuid) from public, anon;
grant execute on function public.staff_delete_collection(uuid) to authenticated;

-- Активность: без id — новая (slug из английского или русского названия),
-- с id — правка названий, иконки, порядка, «включена». Журнал: world.activity.
create or replace function public.staff_save_activity(p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _id uuid;
  _old public.travel_activities%rowtype;
  _icon text := lower(btrim(coalesce(p_data ->> 'icon', '')));
  _sort integer;
  _slug text;
  _base text;
  _n integer := 1;
begin
  perform public.assert_moderator();
  perform public.world_names_check(p_data, 1, 60);
  begin
    _id := nullif(p_data ->> 'id', '')::uuid;
    _sort := nullif(p_data ->> 'sort_order', '')::integer;
  exception when others then
    raise exception 'world_invalid: Проверьте поля активности' using errcode = '22023', hint = 'invalid';
  end;
  if _icon !~ '^[a-z0-9-]{1,30}$' then
    raise exception 'world_invalid: Выберите иконку' using errcode = '22023', hint = 'invalid';
  end if;

  if _id is null then
    _base := coalesce(nullif(public.slugify(coalesce(nullif(btrim(p_data ->> 'name_en'), ''), p_data ->> 'name_ru')), ''), 'activity');
    _slug := _base;
    while exists (select 1 from public.travel_activities a where a.slug = _slug) loop
      _n := _n + 1;
      _slug := _base || '-' || _n;
    end loop;
    insert into public.travel_activities (slug, icon, name_ru, name_en, names, sort_order, is_active)
    values (_slug, _icon, btrim(p_data ->> 'name_ru'),
      coalesce(nullif(btrim(p_data ->> 'name_en'), ''), btrim(p_data ->> 'name_ru')),
      jsonb_strip_nulls(jsonb_build_object('ky', nullif(btrim(coalesce(p_data ->> 'name_ky', '')), ''))),
      coalesce(_sort, (select coalesce(max(sort_order), 0) + 10 from public.travel_activities)),
      coalesce(p_data -> 'is_active' <> 'false'::jsonb, true))
    returning id into _id;
    perform public.log_admin_action('world.activity', 'travel_activity', _id, null, p_data);
  else
    select * into _old from public.travel_activities where id = _id for update;
    if not found then
      raise exception 'world_not_found: Активность не найдена' using errcode = 'P0002', hint = 'not_found';
    end if;
    update public.travel_activities set
      icon = _icon,
      name_ru = btrim(p_data ->> 'name_ru'),
      name_en = coalesce(nullif(btrim(p_data ->> 'name_en'), ''), btrim(p_data ->> 'name_ru')),
      names = jsonb_strip_nulls(jsonb_build_object('ky', nullif(btrim(coalesce(p_data ->> 'name_ky', '')), ''))),
      sort_order = coalesce(_sort, sort_order),
      is_active = coalesce(p_data -> 'is_active' <> 'false'::jsonb, true)
    where id = _id;
    perform public.log_admin_action('world.activity', 'travel_activity', _id, to_jsonb(_old), p_data);
  end if;
  return _id;
end
$$;
revoke all on function public.staff_save_activity(jsonb) from public, anon;
grant execute on function public.staff_save_activity(jsonb) to authenticated;

-- Город справочника: без id — новый, с id — правка. from_custom — свой город
-- операторов (как в staff_world().custom_cities): его места в маршрутах
-- этой страны становятся новым городом. Журнал: world.city.
create or replace function public.staff_save_city(p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _id uuid;
  _old public.world_cities%rowtype;
  _country text := upper(btrim(coalesce(p_data ->> 'country', '')));
  _from text := nullif(btrim(coalesce(p_data ->> 'from_custom', '')), '');
  _popular integer;
  _slug text;
  _base text;
  _n integer := 1;
  _moved integer := 0;
begin
  perform public.assert_moderator();
  perform public.world_names_check(p_data, 1, 80);
  begin
    _id := nullif(p_data ->> 'id', '')::uuid;
    _popular := nullif(p_data ->> 'popular', '')::integer;
  exception when others then
    raise exception 'world_invalid: Проверьте поля города' using errcode = '22023', hint = 'invalid';
  end;
  if _popular is not null and (_popular < 1 or _popular > 99) then
    raise exception 'world_invalid: Место в подсказках — от 1 до 99' using errcode = '22023', hint = 'invalid';
  end if;

  if _id is null then
    if not exists (select 1 from public.world_countries c where c.code = _country) then
      raise exception 'world_invalid: Выберите страну' using errcode = '22023', hint = 'invalid';
    end if;
    if exists (select 1 from public.world_cities c
               where c.country_code = _country and lower(c.name_ru) = lower(btrim(p_data ->> 'name_ru'))) then
      raise exception 'world_city_exists: Такой город уже есть в справочнике' using errcode = '23505', hint = 'exists';
    end if;
    _base := coalesce(nullif(public.slugify(coalesce(nullif(btrim(p_data ->> 'name_en'), ''), p_data ->> 'name_ru')), ''), 'city');
    _slug := _base;
    while exists (select 1 from public.world_cities c where c.slug = _slug) loop
      _n := _n + 1;
      _slug := _base || '-' || _n;
    end loop;
    insert into public.world_cities (country_code, slug, name_ru, name_en, names, popular)
    values (_country, _slug, btrim(p_data ->> 'name_ru'),
      coalesce(nullif(btrim(p_data ->> 'name_en'), ''), btrim(p_data ->> 'name_ru')),
      jsonb_strip_nulls(jsonb_build_object('ky', nullif(btrim(coalesce(p_data ->> 'name_ky', '')), ''))),
      _popular)
    returning id into _id;
  else
    select * into _old from public.world_cities where id = _id for update;
    if not found then
      raise exception 'world_not_found: Город не найден' using errcode = 'P0002', hint = 'not_found';
    end if;
    _country := _old.country_code;
    update public.world_cities set
      name_ru = btrim(p_data ->> 'name_ru'),
      name_en = coalesce(nullif(btrim(p_data ->> 'name_en'), ''), btrim(p_data ->> 'name_ru')),
      names = jsonb_strip_nulls(jsonb_build_object('ky', nullif(btrim(coalesce(p_data ->> 'name_ky', '')), ''))),
      popular = _popular
    where id = _id;
  end if;

  if _from is not null then
    update public.tour_stops s set city_id = _id, custom_city = null
    where s.country_code = _country and lower(s.custom_city) = lower(_from);
    get diagnostics _moved = row_count;
  end if;
  perform public.log_admin_action('world.city', 'world_city', _id,
    case when _old.id is null then null else to_jsonb(_old) end,
    p_data || jsonb_build_object('moved_stops', _moved));
  return _id;
end
$$;
revoke all on function public.staff_save_city(jsonb) from public, anon;
grant execute on function public.staff_save_city(jsonb) to authenticated;

-- Свой город операторов — это город справочника той же страны. Журнал: world.city.merge.
create or replace function public.staff_merge_custom_city(p_country text, p_name text, p_city_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _moved integer;
begin
  perform public.assert_moderator();
  if not exists (select 1 from public.world_cities c where c.id = p_city_id and c.country_code = upper(p_country)) then
    raise exception 'world_invalid: Город не из этой страны' using errcode = '22023', hint = 'invalid';
  end if;
  update public.tour_stops s set city_id = p_city_id, custom_city = null
  where s.country_code = upper(p_country) and lower(s.custom_city) = lower(btrim(p_name));
  get diagnostics _moved = row_count;
  perform public.log_admin_action('world.city.merge', 'world_city', p_city_id,
    jsonb_build_object('country', upper(p_country), 'custom_city', btrim(p_name)),
    jsonb_build_object('moved_stops', _moved));
  return _moved;
end
$$;
revoke all on function public.staff_merge_custom_city(text, text, uuid) from public, anon;
grant execute on function public.staff_merge_custom_city(text, text, uuid) to authenticated;

-- Своя активность операторов — это активность справочника: у туров она
-- заменяется на неё. Журнал: world.activity.merge.
create or replace function public.staff_merge_custom_activity(p_name text, p_activity_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _name text := lower(btrim(coalesce(p_name, '')));
  _moved integer;
begin
  perform public.assert_moderator();
  if not exists (select 1 from public.travel_activities a where a.id = p_activity_id) then
    raise exception 'world_not_found: Активность не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  insert into public.tour_activities (tour_id, activity_id)
  select t.id, p_activity_id
  from public.tours t
  where exists (select 1 from unnest(t.custom_activities) c where lower(c) = _name)
  on conflict do nothing;
  update public.tours t
  set custom_activities = array(select c from unnest(t.custom_activities) c where lower(c) <> _name)
  where exists (select 1 from unnest(t.custom_activities) c where lower(c) = _name);
  get diagnostics _moved = row_count;
  perform public.log_admin_action('world.activity.merge', 'travel_activity', p_activity_id,
    jsonb_build_object('custom_activity', btrim(p_name)), jsonb_build_object('tours', _moved));
  return _moved;
end
$$;
revoke all on function public.staff_merge_custom_activity(text, uuid) from public, anon;
grant execute on function public.staff_merge_custom_activity(text, uuid) to authenticated;


-- ============ карточка, страница тура, поиск ============

-- tour_card.world: маршрут, активности и пакет (world_tour_json); null — тур
-- без них. Атрибут добавляется в конец, поэтому search_tours,
-- get_similar_tours и все, кто берёт c.* из get_tour_cards, получают его сами.
do $$
begin
  if not exists (
    select 1 from pg_attribute a
    where a.attrelid = 'public.tour_card'::regclass and a.attname = 'world' and not a.attisdropped
  ) then
    alter type public.tour_card add attribute world jsonb;
  end if;
end
$$;

-- get_tour_cards — из drizzle/migrations/0001_cc_i18n.sql: + world; у тура
-- за границей region_name — его страны (карточки главной показывают его).

CREATE OR REPLACE FUNCTION public.get_tour_cards(p_ids uuid[] DEFAULT NULL::uuid[], p_lang text DEFAULT 'ru'::text)
 RETURNS SETOF tour_card
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with lang as (
    select public.i18n_lang(p_lang) as code
  ),
  visible as materialized (
    select
      t.id, t.slug,
      coalesce(tt.title, t.title) as title,
      t.duration_hours, t.max_participants, t.format, t.price_kgs,
      t.average_rating, t.total_reviews,
      coalesce(nullif(btrim(tt.short_description), ''), t.short_description) as short_description,
      t.published_at, t.organizer_id,
      -- A promotion counts only while promoted_until is ahead.
      (t.is_promoted and coalesce(t.promoted_until > now(), false)) as is_promoted,
      o.display_name as organizer_display_name,
      o.slug as organizer_slug,
      o.logo_url as organizer_logo_url,
      o.average_rating as organizer_average_rating,
      tt.id is not null as is_translated,
      t.original_language
    from public.tours t
    join public.organizer_profiles o on o.id = t.organizer_id
    join public.profiles p on p.id = o.user_id
    cross join lang
    left join public.tour_translations tt
      on tt.tour_id = t.id and tt.lang = lang.code and lang.code <> t.original_language
    where t.status = 'published'
      and t.deleted_at is null
      and p.status = 'active'
      and (p_ids is null or t.id = any (p_ids))
  ),
  media as (
    -- Cover first, then by sort_order; at most 5.
    select
      m.tour_id,
      (array_agg(m.url order by m.is_cover desc, m.sort_order, m.created_at, m.id))[1:5] as photos
    from public.tour_media m
    where m.tour_id in (select id from visible)
    group by m.tour_id
  ),
  places as (
    select
      tl.tour_id,
      array_agg(distinct l.region_id) as region_ids,
      array_agg(public.i18n_ref_name(l.name_ru, l.name_en, l.names, lang.code)
        order by public.i18n_ref_name(l.name_ru, l.name_en, l.names, lang.code)) as location_names
    from public.tour_locations tl
    join public.locations l on l.id = tl.location_id
    cross join lang
    where tl.tour_id in (select id from visible)
    group by tl.tour_id
  ),
  main_region as (
    -- The region most of the tour's locations are in (ties: alphabetical).
    select distinct on (tl.tour_id)
      tl.tour_id,
      public.i18n_ref_name(r.name_ru, r.name_en, r.names, lang.code) as region_name
    from public.tour_locations tl
    join public.locations l on l.id = tl.location_id
    join public.regions r on r.id = l.region_id
    cross join lang
    where tl.tour_id in (select id from visible)
    group by tl.tour_id, r.id, r.name_ru, r.name_en, r.names, lang.code
    order by tl.tour_id, count(*) desc, public.i18n_ref_name(r.name_ru, r.name_en, r.names, lang.code)
  ),
  tour_cats as (
    select tc.tour_id, array_agg(tc.category_id order by tc.category_id) as category_ids
    from public.tour_categories tc
    where tc.tour_id in (select id from visible)
    group by tc.tour_id
  ),
  world_place as (
    -- A trip abroad: its countries in the route's order («Турция, Грузия»).
    select s.tour_id,
      string_agg(public.i18n_ref_name(wc.name_ru, wc.name_en, wc.names, lang.code), ', '
        order by s.first_position) as place
    from (
      select st.tour_id, st.country_code, min(st.position) as first_position
      from public.tour_stops st
      where st.tour_id in (select id from visible)
      group by st.tour_id, st.country_code
    ) s
    join public.world_countries wc on wc.code = s.country_code
    cross join lang
    group by s.tour_id
  )
  select
    v.id,
    v.slug,
    v.title,
    coalesce(wp.place, mr.region_name),
    v.duration_hours,
    v.max_participants,
    v.format,
    v.price_kgs,
    v.average_rating,
    v.total_reviews,
    v.is_promoted,
    v.organizer_display_name,
    v.organizer_slug,
    v.organizer_logo_url,
    v.organizer_average_rating,
    coalesce(m.photos, '{}'),
    v.short_description,
    v.published_at,
    v.organizer_id,
    coalesce(pl.region_ids, '{}'),
    coalesce(pl.location_names, '{}'),
    coalesce(c.category_ids, '{}'),
    v.is_translated,
    v.original_language,
    public.world_tour_json(v.id, lang.code)
  from visible v
  cross join lang
  left join media m on m.tour_id = v.id
  left join places pl on pl.tour_id = v.id
  left join main_region mr on mr.tour_id = v.id
  left join tour_cats c on c.tour_id = v.id
  left join world_place wp on wp.tour_id = v.id
$function$;

revoke all on function public.get_tour_cards(uuid[], text) from public;
grant execute on function public.get_tour_cards(uuid[], text) to anon, authenticated;


-- get_tour_page — из drizzle/migrations/0033_cc_moderators.sql: + world.

CREATE OR REPLACE FUNCTION public.get_tour_page(p_slug text, p_lang text DEFAULT 'ru'::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with lang as (
    select public.i18n_lang(p_lang) as code
  ),
  tour as (
    select t.*,
      (t.status = 'published' and public.is_active_organizer(t.organizer_id)) as is_public
    from public.tours t
    where t.slug = p_slug
      and t.deleted_at is null
      and (
        (t.status = 'published' and public.is_active_organizer(t.organizer_id))
        or t.organizer_id = public.my_organizer_id()
        or public.is_moderator()
      )
  ),
  tr as (
    select tt.*
    from public.tour_translations tt, tour t, lang
    where tt.tour_id = t.id and tt.lang = lang.code and lang.code <> t.original_language
  ),
  org as (
    select o.*, ot.id as tr_id, ot.description as tr_description,
      public.i18n_ref_name(r.name_ru, r.name_en, r.names, lang.code) as region_name
    from tour t
    cross join lang
    join public.organizer_profiles o on o.id = t.organizer_id
    left join public.regions r on r.id = o.region_id
    left join public.organizer_translations ot
      on ot.organizer_id = o.id and ot.lang = lang.code and lang.code <> o.original_language
  )
  select jsonb_build_object(
    'lang', lang.code,
    'tour', jsonb_build_object(
      'id', t.id,
      'slug', t.slug,
      'status', t.status,
      'is_public', t.is_public,
      'title', coalesce(tr.title, t.title),
      'short_description', coalesce(nullif(btrim(tr.short_description), ''), t.short_description),
      'description', coalesce(nullif(btrim(tr.description), ''), t.description),
      'included', to_jsonb(case when cardinality(tr.included) > 0 then tr.included else t.included end),
      'not_included', to_jsonb(case when cardinality(tr.not_included) > 0 then tr.not_included else t.not_included end),
      'what_to_bring', to_jsonb(case when cardinality(tr.what_to_bring) > 0 then tr.what_to_bring else t.what_to_bring end),
      'requirements', coalesce(nullif(btrim(tr.requirements), ''), t.requirements),
      'price_kgs', t.price_kgs,
      'duration_hours', t.duration_hours,
      'min_participants', t.min_participants,
      'max_participants', t.max_participants,
      'format', t.format,
      'difficulty', t.difficulty,
      'min_age', t.min_age,
      'start_point', t.start_point,
      'end_point', t.end_point,
      'published_at', t.published_at,
      'is_promoted', t.is_promoted and coalesce(t.promoted_until > now(), false),
      'is_translated', tr.id is not null,
      'translation_source', tr.source,
      'original_language', t.original_language,
      'content_language', case when tr.id is not null then lang.code else t.original_language end,
      'available_languages', (
        select jsonb_agg(x.l order by x.l)
        from (
          select t.original_language as l
          union
          select tt.lang from public.tour_translations tt where tt.tour_id = t.id
        ) x)
    ),
    'days', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', d.id,
          'day_number', d.day_number,
          'title', coalesce(nullif(btrim(dt.title), ''), d.title),
          'description', coalesce(nullif(btrim(dt.description), ''), d.description),
          'is_translated', dt.id is not null)
        order by d.day_number)
      from public.tour_days d
      left join public.tour_day_translations dt
        on dt.tour_day_id = d.id and dt.lang = lang.code and lang.code <> t.original_language
      where d.tour_id = t.id
    ), '[]'::jsonb),
    'photos', coalesce((
      select jsonb_agg(m.url order by m.is_cover desc, m.sort_order, m.created_at, m.id)
      from public.tour_media m where m.tour_id = t.id
    ), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', c.id, 'slug', c.slug, 'icon', c.icon,
          'name', public.i18n_ref_name(c.name_ru, c.name_en, c.names, lang.code))
        order by c.sort_order, public.i18n_ref_name(c.name_ru, c.name_en, c.names, lang.code))
      from public.tour_categories tc
      join public.categories c on c.id = tc.category_id
      where tc.tour_id = t.id
    ), '[]'::jsonb),
    'locations', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', l.id, 'slug', l.slug,
          'name', public.i18n_ref_name(l.name_ru, l.name_en, l.names, lang.code),
          'region_id', r.id,
          'region_name', public.i18n_ref_name(r.name_ru, r.name_en, r.names, lang.code))
        order by public.i18n_ref_name(l.name_ru, l.name_en, l.names, lang.code))
      from public.tour_locations tl
      join public.locations l on l.id = tl.location_id
      join public.regions r on r.id = l.region_id
      where tl.tour_id = t.id
    ), '[]'::jsonb),
    -- A trip abroad: route, activities, package (docs/world-tours.md); null otherwise.
    'world', public.world_tour_json(t.id, lang.code),
    'organizer', (
      select jsonb_build_object(
        'id', o.id,
        'slug', o.slug,
        'display_name', o.display_name,
        'type', o.type,
        'logo_url', o.logo_url,
        'city', o.city,
        'region_name', o.region_name,
        'description', coalesce(nullif(btrim(o.tr_description), ''), o.description),
        'is_translated', o.tr_id is not null,
        'original_language', o.original_language,
        'average_rating', o.average_rating,
        'total_reviews', o.total_reviews)
      from org o
    ),
    'rating', jsonb_build_object(
      'average', t.average_rating,
      'total', t.total_reviews,
      'distribution', jsonb_build_object('1', t.rating_1, '2', t.rating_2, '3', t.rating_3,
        '4', t.rating_4, '5', t.rating_5))
  )
  from tour t
  cross join lang
  left join tr on true
$function$;

revoke all on function public.get_tour_page(text, text) from public;
grant execute on function public.get_tour_page(text, text) to anon, authenticated;


-- search_tours — из drizzle/migrations/0001_cc_i18n.sql: + страны, города и
-- активности тура за границей.

CREATE OR REPLACE FUNCTION public.search_tours(p_query text DEFAULT NULL::text, p_lang text DEFAULT 'ru'::text, p_limit integer DEFAULT 50)
 RETURNS SETOF tour_card
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
  with lang as (
    select public.i18n_lang(p_lang) as code,
      case public.i18n_lang(p_lang) when 'en' then 'english' when 'ru' then 'russian' else 'simple' end::regconfig as cfg
  ),
  words as (
    select distinct w
    from regexp_split_to_table(lower(coalesce(p_query, '')), '[^[:alnum:]]+') as w
    where char_length(w) >= 2
  ),
  terms as (
    -- The stemmed form for each search configuration; stop words are left out
    -- (a Cyrillic word is checked against Russian, any other against English).
    select
      w,
      ts_lexize('english_stem', w) as en_lex,
      ts_lexize('russian_stem', w) as ru_lex
    from words
  ),
  required as (
    select
      w,
      (quote_literal(coalesce(en_lex[1], w)) || ':*')::tsquery as en_q,
      (quote_literal(coalesce(ru_lex[1], w)) || ':*')::tsquery as ru_q,
      (quote_literal(w) || ':*')::tsquery as simple_q
    from terms
    where case when w ~ '[а-яёөүң]' then ru_lex is distinct from '{}' else en_lex is distinct from '{}' end
  ),
  has_q as (
    select exists (select 1 from required) as yes
  ),
  any_q as (
    -- All required words, any of them: for ranking (null when there are none).
    select
      string_agg(en_q::text, ' | ')::tsquery as en_q,
      string_agg(ru_q::text, ' | ')::tsquery as ru_q,
      string_agg(simple_q::text, ' | ')::tsquery as simple_q
    from required
  ),
  visible as materialized (
    select t.*
    from public.tours t
    join public.organizer_profiles o on o.id = t.organizer_id
    join public.profiles p on p.id = o.user_id
    where t.status = 'published'
      and t.deleted_at is null
      and p.status = 'active'
  ),
  names as (
    -- Places, regions and categories in Russian, English and as synonyms;
    -- a trip abroad: its countries, cities and activities (docs/world-tours.md).
    select x.id, string_agg(x.ru, ' ') as ru, string_agg(x.other, ' ') as other
    from (
      select
        v.id,
        concat_ws(' ', l.name_ru, r.name_ru) as ru,
        concat_ws(' ', l.name_en, r.name_en, array_to_string(l.synonyms, ' '),
          array_to_string(r.synonyms, ' '), l.names ->> (select code from lang),
          r.names ->> (select code from lang)) as other
      from visible v
      join public.tour_locations tl on tl.tour_id = v.id
      join public.locations l on l.id = tl.location_id
      join public.regions r on r.id = l.region_id
      union all
      select
        v.id,
        concat_ws(' ', wc.name_ru, ci.name_ru, s.custom_city),
        concat_ws(' ', wc.name_en, ci.name_en, array_to_string(wc.synonyms, ' '),
          array_to_string(ci.synonyms, ' '), wc.names ->> (select code from lang),
          ci.names ->> (select code from lang), s.custom_city)
      from visible v
      join public.tour_stops s on s.tour_id = v.id
      join public.world_countries wc on wc.code = s.country_code
      left join public.world_cities ci on ci.id = s.city_id
      union all
      select
        v.id,
        a.name_ru,
        concat_ws(' ', a.name_en, array_to_string(a.synonyms, ' '), a.names ->> (select code from lang))
      from visible v
      join public.tour_activities ta on ta.tour_id = v.id
      join public.travel_activities a on a.id = ta.activity_id and a.is_active
      union all
      select v.id, array_to_string(v.custom_activities, ' '), array_to_string(v.custom_activities, ' ')
      from visible v
      where cardinality(v.custom_activities) > 0
    ) x
    group by x.id
  ),
  cats as (
    select
      v.id,
      string_agg(c.name_ru, ' ') as ru,
      string_agg(concat_ws(' ', c.name_en, array_to_string(c.synonyms, ' '),
        c.names ->> (select code from lang)), ' ') as other
    from visible v
    join public.tour_categories tc on tc.tour_id = v.id
    join public.categories c on c.id = tc.category_id
    group by v.id
  ),
  docs as materialized (
    select
      v.id, v.average_rating, v.total_reviews, v.published_at,
      -- Russian original, title first.
      setweight(to_tsvector('russian', v.title), 'A')
        || setweight(to_tsvector('russian', concat_ws(' ', n.ru, c.ru)), 'B')
        || setweight(to_tsvector('russian', coalesce(v.short_description, '')), 'C')
        || setweight(to_tsvector('russian', concat_ws(' ', v.description, v.requirements,
             array_to_string(v.included, ' '), array_to_string(v.what_to_bring, ' '),
             (select string_agg(concat_ws(' ', d.title, d.description), ' ')
                from public.tour_days d where d.tour_id = v.id))), 'D') as ru_vec,
      -- The translation into p_lang (English or Kyrgyz) and English names.
      setweight(to_tsvector(lang.cfg, coalesce(tt.title, '')), 'A')
        || setweight(to_tsvector('english', concat_ws(' ', n.other, c.other,
             -- Day trips can be found as such.
             case when v.duration_hours <= 24 then 'one day trip one-day day-trip' end)), 'B')
        || setweight(to_tsvector(lang.cfg, coalesce(tt.short_description, '')), 'C')
        || setweight(to_tsvector(lang.cfg, concat_ws(' ', tt.description, tt.requirements,
             array_to_string(tt.included, ' '), array_to_string(tt.what_to_bring, ' '),
             (select string_agg(concat_ws(' ', dt.title, dt.description), ' ')
                from public.tour_days d
                join public.tour_day_translations dt on dt.tour_day_id = d.id and dt.lang = lang.code
               where d.tour_id = v.id))), 'D') as tr_vec,
      -- Names and synonyms as written, for prefixes and near spellings.
      lower(concat_ws(' ', v.title, tt.title, n.ru, n.other, c.ru, c.other)) as names_text
    from visible v
    cross join lang
    left join names n on n.id = v.id
    left join cats c on c.id = v.id
    left join public.tour_translations tt
      on tt.tour_id = v.id and tt.lang = lang.code and lang.code <> v.original_language
         and lang.code <> 'ru'
  ),
  matched as (
    select
      d.id, d.average_rating, d.total_reviews, d.published_at,
      case when h.yes then
        ts_rank(d.tr_vec, q.en_q) + ts_rank(d.tr_vec, q.simple_q) + ts_rank(d.ru_vec, q.ru_q)
          + coalesce((select max(word_similarity(r.w, d.names_text)) from required r), 0) * 0.1
      end as rank
    from docs d
    cross join any_q q
    cross join has_q h
    where not exists (
      select 1 from required r
      where not (
        d.tr_vec @@ r.en_q
        or d.tr_vec @@ r.simple_q
        or d.ru_vec @@ r.ru_q
        or to_tsvector('simple', d.names_text) @@ r.simple_q
        or (char_length(r.w) >= 5 and word_similarity(r.w, d.names_text) >= 0.4)
      )
    )
  ),
  top as (
    select m.* from matched m
    order by m.rank desc nulls last,
      case when (select yes from has_q) then m.average_rating end desc nulls last,
      m.published_at desc nulls last, m.id
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
  )
  select c.*
  from top
  join public.get_tour_cards(array(select id from top), p_lang) c on c.id = top.id
  order by top.rank desc nulls last,
    case when (select yes from has_q) then top.average_rating end desc nulls last,
    top.published_at desc nulls last, top.id
$function$;

revoke all on function public.search_tours(text, text, integer) from public;
grant execute on function public.search_tours(text, text, integer) to anon, authenticated;


-- ============ сохранение, модерация, публикация ============

-- save_tour — из drizzle/migrations/0004_cc_i18n_error_codes.sql: + ключ world.

CREATE OR REPLACE FUNCTION public.save_tour(_tour_id uuid, _data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _uid uuid := auth.uid();
  _org uuid := public.my_organizer_id();
  _tour public.tours%rowtype;
  _id uuid;
  _title text := btrim(coalesce(_data ->> 'title', ''));
  _short text := nullif(btrim(coalesce(_data ->> 'short_description', '')), '');
  _descr text := nullif(btrim(coalesce(_data ->> 'description', '')), '');
  _format text := coalesce(nullif(_data ->> 'format', ''), 'group');
  _difficulty text := coalesce(nullif(_data ->> 'difficulty', ''), 'easy');
  _start text := nullif(btrim(coalesce(_data ->> 'start_point', '')), '');
  _end text := nullif(btrim(coalesce(_data ->> 'end_point', '')), '');
  _req text := nullif(btrim(coalesce(_data ->> 'requirements', '')), '');
  _orig_lang text := nullif(lower(btrim(coalesce(_data ->> 'original_language', ''))), '');
  _duration integer;
  _min integer;
  _max integer;
  _price integer;
  _age integer;
  _included text[];
  _not_included text[];
  _bring text[];
  _photos text[];
  _photo_prefix text;
  _day jsonb;
  _n integer := 0;
  _cat uuid;
  _loc uuid;
  _i integer;
begin
  if _uid is null or _org is null then
    raise exception 'organizer_required: Нужен профиль организатора' using errcode = '42501';
  end if;

  begin
    _duration := nullif(_data ->> 'duration_hours', '')::integer;
    _min := nullif(_data ->> 'min_participants', '')::integer;
    _max := nullif(_data ->> 'max_participants', '')::integer;
    _price := nullif(_data ->> 'price_kgs', '')::integer;
    _age := nullif(_data ->> 'min_age', '')::integer;
  exception when others then
    raise exception 'tour_invalid_number: Проверьте числовые поля' using errcode = '22023', hint = 'invalid_number';
  end;

  if char_length(_title) < 3 or char_length(_title) > 120 then
    raise exception 'tour_invalid_title: Название — от 3 до 120 символов' using errcode = '22023', hint = 'invalid_title';
  end if;
  if _short is not null and char_length(_short) > 300 then
    raise exception 'tour_invalid_short_description: Краткое описание — не больше 300 символов' using errcode = '22023', hint = 'invalid_short_description';
  end if;
  if _descr is not null and char_length(_descr) > 5000 then
    raise exception 'tour_invalid_description: Описание — не больше 5000 символов' using errcode = '22023', hint = 'invalid_description';
  end if;
  if _format not in ('individual', 'group') or _difficulty not in ('easy', 'medium', 'hard') then
    raise exception 'tour_invalid_format: Проверьте формат и сложность' using errcode = '22023', hint = 'invalid_format';
  end if;
  if _price is null or _price < 0 or _price > 10000000 then
    raise exception 'tour_invalid_price: Проверьте цену' using errcode = '22023', hint = 'invalid_price';
  end if;
  if _duration is not null and (_duration < 1 or _duration > 24 * 60) then
    raise exception 'tour_invalid_duration: Проверьте длительность' using errcode = '22023', hint = 'invalid_duration';
  end if;
  if (_min is not null and (_min < 1 or _min > 500)) or (_max is not null and (_max < 1 or _max > 500))
    or (_min is not null and _max is not null and _max < _min) then
    raise exception 'tour_invalid_participants: Проверьте количество участников' using errcode = '22023', hint = 'invalid_participants';
  end if;
  if _age is not null and (_age < 0 or _age > 99) then
    raise exception 'tour_invalid_min_age: Проверьте минимальный возраст' using errcode = '22023', hint = 'invalid_min_age';
  end if;
  if char_length(coalesce(_start, '')) > 200 or char_length(coalesce(_end, '')) > 200
    or char_length(coalesce(_req, '')) > 2000 then
    raise exception 'tour_text_too_long: Слишком длинный текст в одном из полей' using errcode = '22023', hint = 'invalid_text';
  end if;

  _included := public.jsonb_text_list(_data -> 'included', 30, 200, 'included');
  _not_included := public.jsonb_text_list(_data -> 'not_included', 30, 200, 'not_included');
  _bring := public.jsonb_text_list(_data -> 'what_to_bring', 30, 200, 'what_to_bring');
  _photos := public.jsonb_text_list(_data -> 'photos', 10, 1000, 'photos');

  -- Photos must be the caller's own uploads in the tour-media bucket.
  _photo_prefix := '/storage/v1/object/public/tour-media/' || _uid::text || '/';
  for _i in 1 .. coalesce(array_length(_photos, 1), 0) loop
    if position(_photo_prefix in _photos[_i]) = 0 then
      raise exception 'tour_invalid_photos: Фото должны быть загружены вами' using errcode = '22023', hint = 'invalid_photos';
    end if;
  end loop;

  if _data -> 'days' is not null and jsonb_typeof(_data -> 'days') not in ('array', 'null') then
    raise exception 'tour_invalid_days: Программа по дням должна быть списком' using errcode = '22023', hint = 'invalid_days';
  end if;
  if _orig_lang is not null and _orig_lang not in ('ru', 'en', 'ky') then
    raise exception 'tour_invalid_language: Неизвестный язык тура' using errcode = '22023', hint = 'invalid_language';
  end if;
  if jsonb_array_length(coalesce(nullif(_data -> 'days', 'null'::jsonb), '[]'::jsonb)) > 30 then
    raise exception 'tour_too_many_days: Слишком много дней в программе' using errcode = '22023', hint = 'invalid_days';
  end if;

  if _tour_id is null then
    insert into public.tours (organizer_id, slug, title, price_kgs, status)
    values (_org, public.unique_tour_slug(_title), _title, _price, 'draft')
    returning * into _tour;
  else
    select * into _tour from public.tours
    where id = _tour_id and organizer_id = _org and deleted_at is null
    for update;
    if not found then
      raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002';
    end if;
  end if;
  _id := _tour.id;

  update public.tours set
    title = _title,
    short_description = _short,
    description = _descr,
    format = _format,
    start_point = _start,
    end_point = _end,
    duration_hours = _duration,
    min_participants = _min,
    max_participants = _max,
    price_kgs = _price,
    difficulty = _difficulty,
    min_age = _age,
    included = _included,
    not_included = _not_included,
    what_to_bring = _bring,
    requirements = _req,
    original_language = coalesce(_orig_lang, original_language),
    -- A moderated tour that is edited goes back to moderation.
    status = case when _tour.status in ('published', 'hidden') then 'pending_review' else _tour.status end,
    edited_after_review = case
      when _tour.status in ('published', 'hidden') then true
      else _tour.edited_after_review end
  where id = _id;

  -- Days are updated in place by number, so their ids — and translations —
  -- stay; only days past the new last one are removed.
  for _day in select * from jsonb_array_elements(coalesce(nullif(_data -> 'days', 'null'::jsonb), '[]'::jsonb)) loop
    if nullif(btrim(coalesce(_day ->> 'title', '')), '') is null
      and nullif(btrim(coalesce(_day ->> 'description', '')), '') is null then
      continue;
    end if;
    if char_length(coalesce(_day ->> 'title', '')) > 200
      or char_length(coalesce(_day ->> 'description', '')) > 3000 then
      raise exception 'tour_day_text_too_long: Слишком длинный текст в программе по дням' using errcode = '22023', hint = 'invalid_days';
    end if;
    _n := _n + 1;
    insert into public.tour_days (tour_id, day_number, title, description)
    values (_id, _n,
      nullif(btrim(coalesce(_day ->> 'title', '')), ''),
      nullif(btrim(coalesce(_day ->> 'description', '')), ''))
    on conflict (tour_id, day_number) do update set
      title = excluded.title, description = excluded.description;
  end loop;
  delete from public.tour_days where tour_id = _id and day_number > _n;

  delete from public.tour_media where tour_id = _id;
  for _i in 1 .. coalesce(array_length(_photos, 1), 0) loop
    insert into public.tour_media (tour_id, url, is_cover, sort_order)
    values (_id, _photos[_i], _i = 1, _i - 1);
  end loop;

  delete from public.tour_categories where tour_id = _id;
  for _cat in
    select distinct c.id
    from jsonb_array_elements_text(coalesce(nullif(_data -> 'category_ids', 'null'::jsonb), '[]'::jsonb)) as x(v)
    join public.categories c on c.id::text = x.v and c.is_active
  loop
    insert into public.tour_categories (tour_id, category_id) values (_id, _cat);
  end loop;

  delete from public.tour_locations where tour_id = _id;
  for _loc in
    select distinct l.id
    from jsonb_array_elements_text(coalesce(nullif(_data -> 'location_ids', 'null'::jsonb), '[]'::jsonb)) as x(v)
    join public.locations l on l.id::text = x.v
  loop
    insert into public.tour_locations (tour_id, location_id) values (_id, _loc);
  end loop;

  -- Маршрут, активности и пакет тура за границей (ключ world).
  perform public.save_tour_world(_id, _data);

  return _id;
end
$function$;


-- submit_tour_for_review — из drizzle/migrations/0027_cc_telegram.sql: место в
-- Кыргызстане или страна маршрута.

CREATE OR REPLACE FUNCTION public.submit_tour_for_review(_tour_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _tour public.tours%rowtype;
begin
  select * into _tour from public.tours
  where id = _tour_id and organizer_id = public.my_organizer_id() and deleted_at is null
  for update;
  if not found then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002';
  end if;
  if _tour.status not in ('draft', 'rejected') then
    raise exception 'tour_submit_not_allowed: Тур нельзя отправить на модерацию из статуса %', _tour.status
      using errcode = '42501', hint = 'transition_not_allowed';
  end if;
  if _tour.short_description is null or _tour.description is null
    or _tour.duration_hours is null or _tour.max_participants is null then
    raise exception 'tour_incomplete: Заполните обязательные поля тура' using errcode = '22023', hint = 'incomplete';
  end if;
  if not exists (select 1 from public.tour_media m where m.tour_id = _tour.id) then
    raise exception 'tour_no_photos: Добавьте хотя бы одно фото' using errcode = '22023', hint = 'no_photos';
  end if;
  -- Место в Кыргызстане или страна маршрута (тур «Вокруг света»).
  if not exists (select 1 from public.tour_locations l where l.tour_id = _tour.id)
    and not exists (select 1 from public.tour_stops s where s.tour_id = _tour.id) then
    raise exception 'tour_no_locations: Укажите хотя бы одно место или страну' using errcode = '22023', hint = 'no_locations';
  end if;
  -- Requests arrive in Telegram: without the bot the organizer would miss them.
  if public.telegram_required_for_organizers() and not public.telegram_connected(auth.uid()) then
    raise exception 'telegram_not_connected: Подключите Telegram, чтобы получать заявки' using errcode = '42501', hint = 'telegram_not_connected';
  end if;

  update public.tours set status = 'pending_review', rejection_reason = null where id = _tour.id;
end
$function$;


-- admin_publish_tour — из drizzle/migrations/0033_cc_moderators.sql: место в
-- Кыргызстане или страна маршрута.

CREATE OR REPLACE FUNCTION public.admin_publish_tour(_tour_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _tour public.tours%rowtype;
begin
  perform public.assert_moderator();

  select * into _tour from public.tours t
  where t.id = _tour_id and t.deleted_at is null
  for update;
  if not found then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _tour.status <> 'pending_review' then
    raise exception 'tour_not_pending: Тур не ждёт модерации'
      using errcode = '42501', hint = 'transition_not_allowed';
  end if;
  if _tour.short_description is null or _tour.description is null
    or _tour.duration_hours is null or _tour.max_participants is null then
    raise exception 'tour_incomplete: Заполните обязательные поля тура' using errcode = '22023', hint = 'incomplete';
  end if;
  if not exists (select 1 from public.tour_media m where m.tour_id = _tour.id) then
    raise exception 'tour_no_photos: Добавьте хотя бы одно фото' using errcode = '22023', hint = 'no_photos';
  end if;
  -- Место в Кыргызстане или страна маршрута (тур «Вокруг света»).
  if not exists (select 1 from public.tour_locations l where l.tour_id = _tour.id)
    and not exists (select 1 from public.tour_stops s where s.tour_id = _tour.id) then
    raise exception 'tour_no_locations: Укажите хотя бы одно место или страну' using errcode = '22023', hint = 'no_locations';
  end if;

  update public.tours t set
    status = 'published',
    published_at = coalesce(t.published_at, now()),
    rejection_reason = null,
    admin_hidden_reason = null,
    edited_after_review = false
  where t.id = _tour.id;

  perform public.log_admin_action('tour.publish', 'tour', _tour.id,
    jsonb_build_object('status', _tour.status, 'edited_after_review', _tour.edited_after_review),
    jsonb_build_object('status', 'published'));
end
$function$;


-- ============ данные ============
-- Тур «Бангкок…» вида «Вокруг света», у которого ещё нет маршрута: Таиланд, Бангкок.
insert into public.tour_stops (tour_id, position, country_code, city_id)
select t.id, 1, 'TH', (select c.id from public.world_cities c where c.slug = 'bangkok')
from public.tours t
where t.deleted_at is null
  and t.title ilike '%бангкок%'
  and exists (
    select 1 from public.tour_categories tc
    join public.categories c on c.id = tc.category_id
    where tc.tour_id = t.id and c.slug = 'type-agencies')
  and not exists (select 1 from public.tour_stops s where s.tour_id = t.id);
