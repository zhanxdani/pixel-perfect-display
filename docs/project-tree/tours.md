# Туры, заявки и кабинет организатора

Главная часть Tourricon: турист находит тур и оставляет заявку, организатор ведёт туры и отвечает.

Часть [дерева проекта](../project-tree.md). Проверено по коду 22 декабря 2026.

## Найти тур

### Каталог туров

Список всех опубликованных туров с поиском, видами туров, схемой областей и фильтрами. Доступен гостю на трёх языках. Весь выбор хранится в адресе страницы, поэтому ссылкой можно поделиться.

- Туры, области и виды загружаются на сервере вместе со страницей (`loadCatalogPage`). Общий ответ живёт в памяти сервера до минуты.
- Каталог приходит целиком одним вызовом `get_tour_cards`. Фильтры, сортировка и числа на кнопках считаются в браузере (`src/lib/catalog.ts`).
- Поиск понимает фразу: место с синонимами и опиской, вид, срок, цену (в сомах или в другой валюте по курсу дня), чужую раскладку (`src/lib/smartSearch.ts`). Тот же разбор у строки на главной и у барашка. Точных туров нет — показывает самые близкие.
- На английском и кыргызском к разбору в браузере добавляется функция `search_tours`: она знает переводы и полные описания.
- Вместо карты нарисована схема из семи областей и двух городов. Несколько областей можно выбрать сразу: `region=<id>,<id>`.
- Если под фильтры подходит три тура или меньше, страница подсказывает, какой фильтр снять или какую соседнюю область добавить.
- В ряду видов стоит одна ссылка, а не фильтр: «Снаряжение» ведёт в магазин и видна, только когда он открыт.
- Рядом с ценой в сомах стоит примерная цена в валюте страны посетителя или в выбранной валюте. Курс Нацбанка сервер хранит 6 часов.
- Поисковики индексируют чистый `/tours` и адрес с одной областью или одним видом. Остальные сочетания закрыты от индексации.

- **Адреса:** `/tours`, `/en/tours`, `/ky/tours`, `/api/rates`
- **Код:** `src/components/tours/CatalogPage.tsx`, `src/components/tours/catalog/CatalogFilters.tsx`, `src/components/tours/catalog/FilterSheet.tsx`, `src/components/tours/catalog/RegionMap.tsx`, `src/components/tours/TourCatalogCard.tsx`, `src/lib/catalog.ts`, `src/lib/catalogPage.ts`, `src/lib/smartSearch.ts`, `src/lib/useSmartSearch.ts`, `src/routes/tours.index.tsx`
- **Таблицы:** `tours`, `tour_categories`, `tour_locations`, `categories`, `regions`, `locations`
- **Функции базы:** `get_tour_cards`, `search_tours`, `get_featured`
- **Приложения:** iOS: свой экран, есть переключатель «Список / Карта». Android: свой экран без карты. На обоих телефонах фильтры считаются на устройстве.
- **Подробно:** `docs/catalog.md`, `docs/search.md`, `docs/i18n.md`, `docs/seo.md`
- **Тесты:** `e2e/catalog.spec.ts`, `e2e/support/smart-search.test.mjs`, `e2e/currency.spec.ts`, `e2e/gear-category.spec.ts`, `supabase/tests/cc_carousels_test.sql`, `supabase/tests/cc_i18n_test.sql`

### Виды туров

Справочник категорий: пешие, горы, вода, снег, лошади, авто, «Вокруг света» и другие. У тура может быть только один вид. По видам работают каталог, главная, сезон по умолчанию, похожие туры и сравнение в статистике тура.

- Правило «один вид» держит база: два вида дают ошибку `tour_one_category` при сохранении, отправке на проверку и публикации.
- Для отправки на проверку обычному туру нужно хотя бы одно место в Кыргызстане, а туру «Вокруг света» — страна маршрута. База проверяет только, что есть место или страна, и не сверяет это с видом.
- Код узнаёт особые виды по slug: type-agencies — «Вокруг света», type-gear — «Снаряжение», type-hotels — «Отели».
- «Снаряжение» и «Отели» видами туров не являются. Триггеры `tour_categories_not_shop` и `tour_categories_not_hotels` не дают положить в них тур, а форма и каталог их не показывают.
- Порядок видов задаёт `categories.sort_order`. Русское и английское название, иконку, порядок и фото правит администратор в «Справочниках». Кыргызское название там не правится: его ставит только SQL (`i18n_apply_reference_dictionary_ky`).

- **Адреса:** `/admin/references`
- **Код:** `src/lib/tours.ts`, `src/lib/hotelsCategory.ts`, `src/lib/shopCategory.ts`, `src/lib/world.ts`, `src/lib/season.ts`, `src/routes/admin.references.tsx`, `supabase/migrations/20261105150000_cc_one_category.sql`
- **Таблицы:** `categories`, `tour_categories`
- **Функции базы:** `save_tour`, `apply_category_order`
- **Приложения:** iOS и Android показывают виды в своём каталоге. Отдельного экрана нет.
- **Подробно:** `docs/catalog.md`, `docs/living-home.md`, `docs/shop.md`
- **Тесты:** `supabase/tests/cc_one_category_test.sql`, `supabase/tests/cc_category_types_test.sql`, `supabase/tests/cc_gear_category_test.sql`, `e2e/tour-editor.spec.ts`

### Топ-выбор, 👍 и Популярное

Три разных способа выделить тур. «Топ-выбор» и золотые виды ставит команда вручную. 👍 ставят вошедшие люди. «Популярное» база считает сама за 14 дней.

- Золотой вид — золотая обводка в каталоге и на главной. Тур «Топ-выбор» — оранжевая метка на карточке. Обе отметки могут иметь срок.
- 👍 ставит только вошедший человек, один раз на тур и не на свой. Видно только общее число. Отметка попадает в «Хочу поехать» профиля.
- Балл популярности: просмотр или клик — 1, новый 👍 — 5, заявка — 10, каждый 👍 за всё время — ещё 1. Каждый прошедший день весит на 10 % меньше.
- В «Популярное» входят туры с баллом от 20 и не меньше чем с двумя 👍, лучшие 12.
- Счётчик `track_tour` считает просмотр, клик по карточке и нажатие WhatsApp. Каждое из этих действий у одного посетителя засчитывается один раз в день на тур. IP-адрес не хранится, только хеш с солью дня.
- Метка «Рекомендуем» (`is_promoted`) — отдельное платное по смыслу продвижение. Её не ставит ни одна страница админки и ни одна функция базы: только прямой SQL.

- **Адреса:** `/admin/featured`, `/tours?sort=popular`
- **Код:** `src/lib/featured.ts`, `src/lib/likes.ts`, `src/components/tours/LikeButton.tsx`, `src/routes/admin.featured.tsx`, `src/components/admin/TopPickButton.tsx`, `supabase/migrations/20261105210000_cc_tour_likes.sql`, `supabase/migrations/20261104160000_cc_top_picks.sql`
- **Таблицы:** `tour_likes`, `tour_daily_stats`, `tour_stat_hits`, `tour_stat_salts`, `categories`, `tours`
- **Функции базы:** `get_featured`, `_tour_popularity`, `set_tour_like`, `tour_like_state`, `track_tour`, `staff_featured`, `staff_set_tour_top_pick`, `staff_set_category_gold`
- **Приложения:** iOS и Android: 👍 на своей странице тура и счётчик просмотров через те же функции.
- **Подробно:** `docs/top-picks.md`, `docs/social.md`
- **Тесты:** `e2e/top-picks.spec.ts`, `e2e/likes.spec.ts`, `supabase/tests/cc_top_picks_test.sql`, `supabase/tests/cc_tour_likes_test.sql`

### «Вокруг света»

Особый вид тура: страны и города маршрута, ночи, занятия и состав пакета. По ним работает каталог, а страница тура предлагает eSIM для стран маршрута.

- Код узнаёт вид по slug type-agencies. Название вида менялось, slug — нет.
- У такого тура нет мест в Кыргызстане: база их стирает при сохранении.
- В форме до 15 стран и 30 городов. Своего города нет в списке — можно вписать, модератор потом перенесёт его в справочник.
- Пакет: перелёт, трансфер, страховка, звёзды отеля от 1 до 5, питание. Это поля тура, а не отдельные отели.
- В каталоге вместо областей — части света, страны, города, занятия, «С перелётом», «Всё включено».
- Подборки для главной собирает команда в «Направлениях». Страна без подборки получает плитку сама.

- **Адреса:** `/tours?category=<id>`, `/admin/world`
- **Код:** `src/lib/world.ts`, `src/components/tours/WorldFields.tsx`, `src/components/world/WorldDetails.tsx`, `src/components/tours/catalog/WorldFilters.tsx`, `src/components/home/WorldCollectionsBlock.tsx`, `src/routes/admin.world.tsx`, `supabase/migrations/20261104200000_cc_world_tours.sql`
- **Таблицы:** `tour_stops`, `tour_activities`, `world_countries`, `world_cities`, `travel_activities`, `tour_collections`, `tours`
- **Функции базы:** `get_world_reference`, `world_tour_json`, `save_tour_world`, `get_world_collections`, `staff_world`, `staff_save_collection`
- **Приложения:** iOS и Android показывают маршрут и ищут по нему. Правка такого тура — на сайте.
- **Подробно:** `docs/world-tours.md`, `docs/extra.md`
- **Тесты:** `e2e/world-tours.spec.ts`, `supabase/tests/cc_world_tours_test.sql`, `supabase/tests/cc_world_country_collections_test.sql`

### Что ищут туристы

Когда барашек не нашёл подходящий тур, турист может оставить запрос. Организаторы и команда видят, какие сочетания спрашивают чаще.

- Запрос хранит вид, длительность, бюджет, формат, месяц и язык. Человека в нём нет: ни аккаунта, ни контактов.
- Не больше пяти запросов в день от одного посетителя.
- Карточка показывает самые частые сочетания за 60 дней: пять на главной кабинета, десять на пульте админки.
- Пока запросов нет, карточки нет.

- **Адреса:** `/organizer`, `/admin`
- **Код:** `src/lib/tourDemand.ts`, `src/components/organizer/TourDemandCard.tsx`, `src/components/kochkor/KochkorHelper.tsx`, `supabase/migrations/20261118150000_cc_tour_requests.sql`
- **Таблицы:** `tour_requests`, `tour_request_hits`
- **Функции базы:** `submit_tour_request`, `tour_demand_summary`
- **Приложения:** В приложениях нет.
- **Подробно:** `docs/kochkor-helper.md`
- **Тесты:** `supabase/tests/cc_tour_requests_test.sql`, `e2e/kochkor-helper.spec.ts`

### Барашек-помощник

Кнопка в углу сайта открывает чат. Барашек подбирает тур, собирает список вещей, отвечает на частые вопросы и подсказывает сезон. Искусственного интеллекта в нём нет.

- Восемь кнопок (в чате на кыргызском — семь, без фраз): подобрать тур, что взять, помощь, популярное, когда ехать, позвать человека, фразы на кыргызском и тест «Какой вы путешественник?».
- Вопрос своими словами ищет туры так же, как каталог (`searchTours`): барашек показывает первые три.
- Подбор идёт теми же фильтрами, что каталог. Если точного тура нет, условия ослабляются по очереди, и барашек об этом говорит.
- У чата свой язык. Он меняется флажком или сам, если человек пишет на другом языке.
- На странице тура «Собрать список» учитывает вид тура, ночёвку и сезон ближайшего выезда.
- Переписка живёт во вкладке браузера и на сервер не уходит. На сервер уходят только текст поискового вопроса и, если человек нажал «Оставить запрос», его ответы без имени и контактов (`submit_tour_request`).
- Барашка нет на входе, в админке, в мастере тура и внутри Telegram.

- **Адреса:** `/tours/$slug?pack=1`
- **Код:** `src/components/kochkor/KochkorHelper.tsx`, `src/components/kochkor/kochkor.ts`, `src/components/kochkor/TourPackCard.tsx`, `src/components/kochkor/CompareTable.tsx`, `src/components/kochkor/open.ts`, `src/components/kochkor/avoid.ts`
- **Функции базы:** `search_tours`, `submit_tour_request`, `telegram_trip_reminders_enqueue`
- **Edge-функции:** `telegram-notify`
- **Приложения:** Своего экрана в приложениях нет.
- **Подробно:** `docs/kochkor-helper.md`, `docs/quiz.md`, `docs/weather.md`
- **Тесты:** `e2e/kochkor-helper.spec.ts`, `e2e/kochkor-telegram.spec.ts`, `supabase/tests/cc_telegram_trip_reminder_test.sql`

## О туре

### Страница тура

Всё о туре на одной странице: фото, факты, программа, что включено, погода, отзывы, похожие туры и карточка с ценой и заявкой. Открыта гостю на трёх языках.

- Русская страница читает таблицы напрямую (`fetchPublicTour`). Английская и кыргызская берут готовый ответ `get_tour_page`.
- Если перевода нет, показывается оригинал с пометкой, на каком он языке. Отзывы не переводятся никогда.
- Неопубликованный тур для гостя отвечает 404. Организатор и команда открывают его в браузере под своим входом.
- Карточка заявки меняется от человека: гость видит вход, владелец — «Редактировать», неподтверждённая почта — просьбу подтвердить, уже отправленная заявка — ссылку на неё.
- На телефоне внизу закреплена полоса с ценой, «Оставить заявку» и значком WhatsApp.
- Внизу страницы — до 8 похожих туров (`get_similar_tours`).

- **Адреса:** `/tours/$slug`, `/en/tours/$slug`, `/ky/tours/$slug`
- **Код:** `src/routes/tours.$slug.tsx`, `src/components/tours/TourPage.tsx`, `src/components/tours/TourView.tsx`, `src/components/tours/TourGallery.tsx`, `src/components/booking/BookingCard.tsx`, `src/lib/booking.ts`
- **Таблицы:** `tours`, `tour_media`, `tour_days`, `tour_locations`, `tour_categories`, `tour_translations`, `tour_day_translations`
- **Функции базы:** `get_tour_page`, `get_similar_tours`, `get_tour_departures`, `tour_reviews_by_slug`, `track_tour`
- **Приложения:** iOS и Android: свой экран. Тур можно сохранить в телефоне и читать без сети. Блока «Погода и сезон», списка вещей от барашка и похожих туров в приложениях нет.
- **Подробно:** `docs/departures.md`, `docs/whatsapp-button.md`, `docs/weather.md`, `docs/i18n.md`, `docs/seo.md`
- **Тесты:** `e2e/smoke.spec.ts`, `e2e/i18n-en.spec.ts`, `e2e/i18n-ky.spec.ts`, `e2e/seo.spec.ts`

### Погода и сезон

Блок на странице тура: прогноз на день ближайшего выезда или погода сейчас и полоска лучших месяцев. Тот же источник погоды отвечает и в барашке.

- Прогноз читает сервер сайта у норвежского метеоинститута и хранит полчаса на точку. Подпись «Погода: MET Norway» обязательна.
- Прогноз на день выезда виден, если выезд открыт и до него не больше 8 дней. Иначе показана погода сейчас.
- Погода берётся по первому месту тура с координатами. Координаты вносит администратор в «Справочники» → «Локации».
- Лучший сезон выбирает организатор в редакторе (`set_tour_season`, без модерации). Если не выбрал, сезон берётся по виду тура из `src/lib/season.ts`.
- У туров «Вокруг света» блока нет: таблица сезонов составлена для Кыргызстана.

- **Адреса:** `/api/weather/$place`, `/api/weather/loc/$locationId`, `/admin/references`
- **Код:** `src/components/tours/TourWeather.tsx`, `src/lib/weather.ts`, `src/lib/weatherServer.ts`, `src/lib/season.ts`, `src/routes/api.weather.loc.$locationId.ts`, `src/routes/api.weather.$place.ts`, `supabase/migrations/20261202100000_cc_weather_season.sql`
- **Таблицы:** `locations`, `tours`
- **Функции базы:** `set_tour_season`, `admin_set_location_point`
- **Флаг:** weather_widget
- **Приложения:** На странице тура в приложениях блока нет. iOS берёт погоду для похода из Apple WeatherKit, Android — из `/api/weather`.
- **Подробно:** `docs/weather.md`, `docs/tour-wizard.md`, `docs/kochkor-helper.md`
- **Тесты:** `e2e/tour-weather.spec.ts`, `supabase/tests/cc_weather_season_test.sql`

### Написать в WhatsApp

Кнопка на странице тура и на странице организатора. Открывает чат с готовым текстом: название тура и ссылка. Сайт сам ничего не отправляет.

- Номер берётся из тура (tours.whatsapp), а если пусто — из профиля, когда организатор включил «показывать всем».
- Личный номер профиля остаётся закрытым. В открытую колонку `public_whatsapp` его кладёт триггер, только пока переключатель включён.
- Номер тура сохраняет отдельная функция `set_tour_whatsapp`. Модерации у него нет.
- Нажатия на странице тура считаются. Организатор видит в «Мои туры»: за 30 дней и всего.
- В профиле хранятся ещё Instagram, TikTok, Facebook и сайт. Формат проверяют одинаково сайт и база.

- **Адреса:** `/tours/$slug`, `/organizers/$slug`, `/organizer/profile`
- **Код:** `src/components/tours/WhatsAppButton.tsx`, `src/lib/contactLinks.ts`, `src/components/organizer/OrganizerPageView.tsx`, `src/components/organizer/OrganizerProfileForm.tsx`, `supabase/migrations/20261119120000_cc_whatsapp_links.sql`
- **Таблицы:** `organizer_profiles`, `tours`, `tour_daily_stats`
- **Функции базы:** `set_tour_whatsapp`, `my_tour_whatsapp_stats`, `track_tour`
- **Приложения:** iOS и Android: кнопка есть на своей странице тура, нажатия считаются.
- **Подробно:** `docs/whatsapp-button.md`
- **Тесты:** `e2e/whatsapp-button.spec.ts`

### Отзывы

Турист пишет отзыв о туре по состоявшейся заявке. Отзыв сразу виден на странице тура и на странице организатора. Организатор отвечает один раз.

- Отзыв можно оставить 60 дней после отметки «Тур состоялся», править — 7 дней.
- Нужны оценка от 1 до 5 и текст от 20 до 2000 знаков. На одну заявку — один отзыв от человека.
- Участник общей поездки пишет отзыв к её главной заявке.
- Рейтинг тура и организатора пересчитывает триггер в базе.
- Вошедший может пожаловаться на отзыв. Скрывает его модератор.
- Отзывы не переводятся: на странице другого языка стоит пометка.

- **Адреса:** `/account/reviews`, `/organizer/reviews`, `/tours/$slug`
- **Код:** `src/lib/reviews.ts`, `src/components/reviews/TourReviews.tsx`, `src/components/reviews/ReviewDialog.tsx`, `src/components/reviews/ReplyForm.tsx`, `src/components/organizer/ReviewCard.tsx`, `src/routes/account.reviews.tsx`, `src/routes/organizer._cabinet.reviews.tsx`
- **Таблицы:** `reviews`, `review_reports`
- **Функции базы:** `create_review`, `update_review`, `reply_to_review`, `report_review`, `tour_reviews`, `organizer_reviews`
- **Приложения:** iOS: свои экраны, приложение само напоминает об отзыве. Android: отзывы видны на странице тура, формы отзыва в коде приложения нет.
- **Подробно:** `docs/dual-mode.md`, `docs/social.md`, `docs/moderators.md`
- **Тесты:** `e2e/social.spec.ts`, `supabase/tests/cc_dual_mode_test.sql`, `supabase/tests/cc_i18n_test.sql`

### Страница организатора

Открытая визитка организатора: описание, рейтинг, его туры, последние отзывы, WhatsApp и ссылки на соцсети.

- Всё приходит одним ответом `get_organizer_page` на языке страницы.
- Телефона, почты и закрытого WhatsApp на странице нет.
- Страница заблокированного организатора для гостя отвечает 404.
- Описание на других языках организатор пишет сам в профиле.

- **Адреса:** `/organizers/$slug`, `/en/organizers/$slug`, `/ky/organizers/$slug`
- **Код:** `src/routes/organizers.$slug.tsx`, `src/components/organizer/OrganizerPageView.tsx`, `src/components/organizer/OrganizerTranslationForm.tsx`, `src/lib/organizer.ts`
- **Таблицы:** `organizer_profiles`, `organizer_translations`
- **Функции базы:** `get_organizer_page`, `upsert_organizer_translation`
- **Приложения:** В приложениях открывается страницей сайта: вызова `get_organizer_page` в их коде нет.
- **Подробно:** `docs/whatsapp-button.md`, `docs/i18n.md`, `docs/seo.md`
- **Тесты:** `e2e/whatsapp-button.spec.ts`, `e2e/seo.spec.ts`

## Заявка

### Заявка на тур

Турист отправляет заявку, организатор отвечает. Оплаты на сайте нет: турист платит организатору напрямую. Записаться можно на выезд, на свою дату или одной заявкой с друзьями.

- Заявку оставляет только вошедший человек с подтверждённой почтой: это проверяет база. Заполненный профиль (имя, фамилия, ник, фото) требуют только формы сайта и приложений. Гостю показывают вход. Функции `create_booking` и `book_departure` гостю закрыты.
- На один тур у человека может быть только одна новая заявка. На свой тур записаться нельзя.
- Нужны имя и телефон. Почта и комментарий до 1000 знаков — по желанию. Людей — от 1 до размера группы, без него до 50.
- Дата — не раньше завтрашнего дня по Бишкеку.
- Проверки лежат в одной функции базы `_create_booking`. Её вызывают все три способа.
- Заявка запоминает язык сайта туриста. На нём ему придут письма и сообщения.
- Цена в заявке не хранится: сумма считается из нынешней цены тура. Исключение — заявка со скидкой лиги: в `league_discount` записаны цена и суммы на момент заявки.
- Форма приходит отдельным файлом после страницы. Не пришла — тур остаётся на экране, а нажатие скажет «Форма заявки не загрузилась».

- **Адреса:** `/tours/$slug`
- **Код:** `src/lib/booking.ts`, `src/lib/departures.ts`, `src/components/booking/BookingCard.tsx`, `src/components/booking/BookingSheet.tsx`, `src/hooks/use-page-part.ts`, `supabase/migrations/20261106120000_cc_social.sql`
- **Таблицы:** `bookings`, `booking_status_history`
- **Функции базы:** `create_booking`, `_create_booking`, `book_departure`, `send_trip_booking`
- **Edge-функции:** `booking-emails`, `telegram-notify`, `push-notify`
- **Приложения:** iOS и Android: своя форма заявки с выездом или своей датой.
- **Подробно:** `docs/departures.md`, `docs/dual-mode.md`, `docs/social.md`
- **Тесты:** `e2e/mvp.spec.ts`, `e2e/booking-sheet.spec.ts`, `e2e/departures.spec.ts`, `supabase/tests/cc_dual_mode_test.sql`, `supabase/tests/cc_social_test.sql`

### Запись на выезд

Групповой тур: турист выбирает дату из списка и видит, сколько мест осталось. Место держится, пока заявка новая или подтверждена.

- На странице видны первые четыре даты, остальные раскрываются. Три места и меньше выделены цветом.
- Занятые места — люди в заявках new, accepted и completed этого выезда.
- Две одновременные записи не займут одно место: строка выезда блокируется до конца транзакции.
- Триггер `bookings_departure_seats` проверяет места при любом росте заявки, а не только при записи.
- Ссылка `/tours/<slug>?departure=<id>` сразу открывает форму с этим выездом.

- **Адреса:** `/tours/$slug`
- **Код:** `src/components/booking/DepartureList.tsx`, `src/components/booking/BookingSheet.tsx`, `src/lib/departures.ts`, `supabase/migrations/20261126100000_cc_tour_departures.sql`, `supabase/migrations/20261126140000_cc_departure_seats.sql`
- **Таблицы:** `tour_departures`, `bookings`
- **Функции базы:** `get_tour_departures`, `book_departure`
- **Приложения:** iOS и Android: свой экран, те же функции.
- **Подробно:** `docs/departures.md`
- **Тесты:** `e2e/departures.spec.ts`, `supabase/tests/cc_tour_departures_test.sql`, `supabase/tests/cc_departure_seats_test.sql`

### «Другая дата»

Турист предлагает свою дату. Способ включён по умолчанию, организатор группового тура может его выключить. У индивидуальных туров это единственный способ без друзей.

- Выключатель — `tours.allow_custom_date`, на странице «Выезды».
- Если выбранный день совпал с днём выезда, база сама превращает заявку в запись на этот выезд и проверяет места.
- В календаре формы дни выездов недоступны: их выбирают в списке выше.
- Когда «Другая дата» выключена и открытых выездов нет, вместо кнопки стоит «Свободных выездов пока нет».

- **Адреса:** `/tours/$slug`
- **Код:** `src/components/booking/BookingSheet.tsx`, `src/lib/departures.ts`, `supabase/migrations/20261126220000_cc_departure_custom_date.sql`
- **Таблицы:** `bookings`, `tours`
- **Функции базы:** `create_booking`, `set_tour_allow_custom_date`
- **Приложения:** iOS и Android: есть в своей форме заявки.
- **Подробно:** `docs/departures.md`
- **Тесты:** `supabase/tests/cc_departure_custom_date_test.sql`, `e2e/departures.spec.ts`

### Поехать с друзьями

Турист собирает друзей на свою дату и отправляет организатору одну заявку на всю группу. Кнопка стоит на странице тура и в «Мои заявки».

- Кнопка скрыта, если у тура выключена «Другая дата» или в группе нет места для двоих.
- До ответа организатора новые люди добавляются в ту же заявку. После подтверждения уходит вторая заявка «Дополнение к группе».
- Если поездка началась с записи на выезд, друзья занимают места того же выезда.
- Организатор видит имена друзей без их контактов.
- Удаление тура закрывает поездки, которые ещё собираются, и сообщает участникам.

- **Адреса:** `/trips/$code`
- **Код:** `src/components/booking/BookingCard.tsx`, `src/components/account/pages/BookingsPage.tsx`, `src/lib/social.ts`, `supabase/migrations/20261106120000_cc_social.sql`
- **Таблицы:** `group_trips`, `group_trip_members`, `bookings`
- **Функции базы:** `send_trip_booking`, `_create_booking`
- **Edge-функции:** `telegram-notify`
- **Приложения:** В обоих приложениях своего экрана сбора нет: вызова `send_trip_booking` в их коде нет.
- **Подробно:** `docs/social.md`, `docs/departures.md`
- **Тесты:** `e2e/social.spec.ts`, `supabase/tests/cc_social_test.sql`

### Лист ожидания

На полный выезд можно встать в очередь. Когда место освободится, придёт сообщение. Место при этом не бронируется.

- Сообщение приходит в колокольчик на сайте и в Telegram, если бот подключён.
- Одному человеку пишут не чаще раза в 6 часов.
- Повод — отказ, отмена, больше мест или снова открытая запись.
- Кто записался на выезд, выходит из листа сам. Отменённый выезд листу ожидания не пишет.
- О свободном месте приходит и push (`_social_notifications_push`), а не только колокольчик и Telegram.

- **Адреса:** `/tours/$slug`
- **Код:** `src/components/booking/DepartureList.tsx`, `src/lib/departures.ts`, `supabase/migrations/20261126100000_cc_tour_departures.sql`, `supabase/functions/telegram-notify/templates.ts`
- **Таблицы:** `departure_waitlist`, `social_notifications`, `telegram_notifications`
- **Функции базы:** `set_departure_waitlist`, `_departure_seat_free`
- **Edge-функции:** `telegram-notify`, `push-notify`
- **Приложения:** iOS и Android: встать в лист можно на своей странице тура.
- **Подробно:** `docs/departures.md`
- **Тесты:** `e2e/departures.spec.ts`, `supabase/tests/cc_tour_departures_test.sql`

### Состояния заявки

Новая, подтверждена, отклонена, тур состоялся, отменена. Турист и организатор меняют состояние только по разрешённым переходам. Администратор может поставить любое состояние, но обязан написать комментарий (`admin_change_booking_status`).

- Новую организатор подтверждает или отклоняет, турист — отменяет.
- Подтверждённую может отменить любая сторона. «Тур состоялся» ставит любая сторона, не раньше даты поездки.
- Отказ и отмена требуют причину до 500 знаков. Её видит другая сторона.
- Все правила держит база: `_change_booking_status`. Сайт и бот Telegram вызывают одно и то же.
- По времени состояние не меняется: просроченная новая и прошедшая подтверждённая заявка остаются как есть, пока их не закроют люди. Исключение — новая заявка «Дополнение к группе»: база отменяет её сама, когда закрыта главная заявка поездки.
- Каждый переход пишется в `booking_status_history`. По ней считается время ответа организатора.
- Контакты организатора открываются туристу после подтверждения.

- **Код:** `src/lib/booking.ts`, `src/components/booking/BookingStatusBadge.tsx`, `src/components/booking/ReasonDialog.tsx`, `drizzle/migrations/0027_cc_telegram.sql`
- **Таблицы:** `bookings`, `booking_status_history`
- **Функции базы:** `change_booking_status`, `_change_booking_status`, `admin_change_booking_status`, `telegram_change_booking_status`, `my_booking_organizer_contacts`
- **Edge-функции:** `telegram-webhook`
- **Приложения:** iOS и Android вызывают ту же функцию `change_booking_status`.
- **Подробно:** `docs/dual-mode.md`, `docs/booking-emails.md`, `docs/xp.md`
- **Тесты:** `supabase/tests/cc_dual_mode_test.sql`, `e2e/dual-mode.spec.ts`, `e2e/telegram.spec.ts`

### Мои заявки

Все заявки туриста: туры, снаряжение и [жильё](services.md#отели) на отдельных вкладках. Отсюда пишут организатору, отменяют заявку, зовут друзей и оставляют отзыв.

- На карточке видны состояние, дата, люди, сумма по нынешней цене и причина отказа.
- После подтверждения показываются телефон, WhatsApp и Telegram организатора.
- «Тур состоялся» появляется с даты поездки. После неё 60 дней можно оставить отзыв.
- Адрес ?`chat=<id>` сразу открывает переписку, ?`id=<id>` — подсвечивает заявку, ?tab=gear — вкладка «Снаряжение», ?tab=hotels — «Отели». Вкладка «Отели» видна с флагом `hotels` или если заявка на жильё уже есть.
- Число на вкладке «Поездки» считается от последнего захода в этом браузере, поэтому на другом устройстве оно своё.

- **Адреса:** `/account/bookings`, `/en/account/bookings`, `/ky/account/bookings`
- **Код:** `src/components/account/pages/BookingsPage.tsx`, `src/components/booking/TouristBookingCard.tsx`, `src/components/booking/StatusFilter.tsx`, `src/routes/account.bookings.tsx`, `src/lib/booking.ts`
- **Таблицы:** `bookings`
- **Функции базы:** `my_booking_organizer_contacts`, `change_booking_status`, `my_chat_unread`
- **Приложения:** iOS и Android: свой экран и билет у подтверждённой заявки. QR-код есть только на билете Android; билет на iPhone (и в Apple Wallet) без кода.
- **Подробно:** `docs/booking-chat.md`, `docs/social.md`, `docs/shop.md`
- **Тесты:** `e2e/mvp.spec.ts`, `e2e/booking-chat.spec.ts`, `e2e/i18n-account.spec.ts`

### Чат по заявке

Двое переписываются внутри заявки. Только текст. Команда читает последние сообщения лишь по жалобе одного из участников.

- Писать можно, пока заявка новая или подтверждена, и ещё 30 дней после состоявшейся поездки. Дальше — только чтение.
- Сообщение — до 2000 знаков, не больше 30 за 10 минут. Показываются последние 200.
- Открытый чат обновляется раз в 5 секунд, счётчик непрочитанного — раз в минуту.
- Если один заблокировал другого, оба только читают. Удаление аккаунта туриста стирает переписку.
- Под сообщением про деньги, карты, коды или ссылки собеседник видит предупреждение, но само сообщение доходит. Не отправляются только слова из списка команды (`chat_filter_terms`: наркотики, секс) и одинаковый текст пятому собеседнику за сутки. С 5 декабря 2026 года на переписку можно пожаловаться: модератор увидит последние 50 сообщений.
- В Telegram уходит одно сообщение на пачку за 15 минут. Очередь своя: `telegram_chat_notifications`.
- Таблицы чата закрыты от клиента, всё идёт через функции.

- **Адреса:** `/account/bookings?chat=<id>`, `/organizer/bookings?chat=<id>`
- **Код:** `src/components/booking/BookingChat.tsx`, `src/components/chat/ChatThread.tsx`, `src/components/chat/ChatReportDialog.tsx`, `src/lib/bookingChat.ts`, `src/lib/chatSafety.ts`, `supabase/migrations/20261128140000_cc_chat_moderation_fixes.sql`, `supabase/functions/telegram-notify/chat.ts`
- **Таблицы:** `booking_messages`, `booking_chat_reads`, `telegram_chat_notifications`, `chat_sends`
- **Функции базы:** `booking_chat`, `send_booking_message`, `booking_chat_read`, `my_chat_unread`, `my_booking_chats`, `send_booking_message_once`
- **Edge-функции:** `telegram-notify`, `push-notify`
- **Приложения:** iOS и Android: своя вкладка «Чаты». Сообщение можно написать без сети, оно уйдёт позже один раз.
- **Подробно:** `docs/booking-chat.md`, `docs/chat-safety.md`
- **Тесты:** `e2e/booking-chat.spec.ts`, `e2e/chat-reports.spec.ts`, `e2e/chat-filter.spec.ts`, `supabase/tests/cc_booking_chat_test.sql`, `supabase/tests/cc_app_chats_test.sql`

### Письма о заявках

О новой заявке письмо получает организатор, об ответе и состоявшейся поездке — турист, об отмене — другая сторона. Если «состоялся» отметил турист, письмо приходит и организатору. Организатору приходят ещё напоминания о заявках без ответа и решение модерации по туру.

- Письмо ставит триггер в базе, а отправляет Edge Function booking-emails. Страница только просит запустить отправку.
- Одно событие кладёт сразу письмо и сообщение Telegram (`booking_notify`). У письма и сообщения разные очереди.
- Если на сайте никого нет, отправку раз в минуту запускает расписание базы booking-emails-kick.
- Напоминания организатору — через 12 и 36 часов. Через 48 часов заявка попадает в список «Без ответа» у администратора.
- Повторно письмо не уйдёт: у каждого свой `dedupe_key`, он же ключ повтора у Resend. После пяти неудач письмо помечается failed.
- Туристу пишут на языке заявки, организатору — на языке профиля. Демо-туры и демо-заявки писем не шлют.
- Без ключа `RESEND_API_KEY` письма копятся в очереди и ждут.

- **Адреса:** `/admin/bookings?unanswered=48`
- **Код:** `supabase/functions/booking-emails/index.ts`, `supabase/functions/booking-emails/templates.ts`, `drizzle/migrations/0026_cc_booking_emails.sql`, `supabase/migrations/20261129220000_cc_booking_nudges.sql`, `supabase/migrations/20261129180000_cc_worker_schedule.sql`, `supabase/functions/_shared/tour-rejection.ts`, `src/lib/booking.ts`
- **Таблицы:** `booking_emails`, `booking_email_settings`, `booking_nudge_log`, `telegram_notifications`
- **Функции базы:** `booking_emails_queue`, `booking_notify`, `booking_emails_claim`, `booking_emails_ping`, `booking_emails_kick`, `booking_nudges`, `organizer_response_stats`
- **Edge-функции:** `booking-emails`, `telegram-notify`
- **Приложения:** Письма от приложений не зависят. Уведомления в телефон идут отдельной очередью `push_notifications`.
- **Подробно:** `docs/booking-emails.md`, `docs/telegram.md`, `docs/push.md`
- **Тесты:** `e2e/booking-emails.spec.ts`, `e2e/booking-nudges.spec.ts`, `supabase/tests/cc_booking_emails_test.sql`, `supabase/tests/cc_booking_nudges_test.sql`, `supabase/tests/cc_worker_schedule_test.sql`

## Работа организатора

### Стать организатором

Любой турист заводит профиль организатора и сразу получает кабинет. Заявка на одобрение не нужна: проверяются туры, а не люди.

- Профиль создаёт только функция `become_organizer`. Прямая вставка в таблицу закрыта. Готовый профиль владелец правит прямым UPDATE по разрешённым колонкам.
- Форма требует название, область и телефон. База требует только название.
- Логотип, описание и ссылки на соцсети — по желанию. Ссылки и кнопка WhatsApp сохраняются вторым запросом.
- Рекламная страница для организаторов — `/for-organizers` на трёх языках.
- Аккаунт туриста при этом сохраняется целиком.

- **Адреса:** `/organizer/onboarding`, `/for-organizers`, `/register?role=organizer`
- **Код:** `src/routes/organizer.onboarding.tsx`, `src/components/organizer/OrganizerProfileForm.tsx`, `src/routes/for-organizers.tsx`, `src/components/pages/ForOrganizersPage.tsx`, `src/lib/organizer.ts`
- **Таблицы:** `organizer_profiles`, `profiles`
- **Функции базы:** `become_organizer`, `current_organizer_id`, `my_organizer_id`
- **Приложения:** iOS и Android: анкета открывается страницей сайта.
- **Подробно:** `docs/dual-mode.md`
- **Тесты:** `e2e/dual-mode.spec.ts`, `supabase/tests/cc_dual_mode_test.sql`

### Кабинет организатора

Рабочее место того, кто проводит туры: заявки, туры, отзывы, сообщения, профиль, тариф. Открыт только аккаунту с профилем организатора.

- На главной кабинета: опубликованные туры, новые заявки, заявки за 30 дней, рейтинг, время ответа, последние отзывы.
- Права даёт владение туром, а не режим интерфейса. Вход в кабинет сам переключает режим на «организатор».
- «Скидки по лигам» в меню видны только с включённым флагом `league_discounts`.
- Число у «Заявок» — новые заявки и непрочитанные сообщения вместе.
- Редактор тура, профиль и первая анкета говорят на трёх языках. Остальной кабинет — только по-русски.

- **Адреса:** `/organizer`, `/organizer/messages`, `/organizer/profile`
- **Код:** `src/routes/organizer.tsx`, `src/routes/organizer._cabinet.tsx`, `src/routes/organizer._cabinet.index.tsx`, `src/components/organizer/ResponseTimeCard.tsx`, `src/lib/organizer.ts`, `src/i18n/cabinet.ts`
- **Таблицы:** `organizer_profiles`, `tours`, `bookings`
- **Функции базы:** `organizer_dashboard_stats`, `organizer_response_stats`, `get_my_organizer_profile`, `set_active_mode`
- **Приложения:** iOS: свой кабинет во вкладке «Профиль». Android: страницы сайта внутри приложения, свой кабинет запланирован шагом 7.
- **Подробно:** `docs/dual-mode.md`, `docs/i18n.md`, `docs/booking-emails.md`
- **Тесты:** `e2e/dual-mode.spec.ts`, `e2e/organizer-guard.spec.ts`, `e2e/i18n-cabinet.spec.ts`

### Мастер создания тура

Новый тур заполняется по шагам: старт, основное, фото, цена, программа, связь. Тур сохраняется сам, главное действие — «Опубликовать».

- До названия и цены тур живёт только в этом браузере (`localStorage`). Потом — в базе со статусом draft.
- Сам сохраняется только черновик (draft): через 2 секунды после правки, при уходе со страницы и при скрытии вкладки, если поля проходят проверку. Тур в любом другом состоянии, даже отклонённый, сохраняют кнопкой.
- Начать можно с нуля, с копии своего тура (`duplicate_tour`) или с одного из шести шаблонов из кода.
- Для проверки нужны краткое и полное описание, длительность, размер группы, хотя бы одно фото, место или страна и подключённый Telegram.
- До 10 фото. Браузер уменьшает их до 1600 px и загружает в хранилище tour-media, в папку аккаунта.
- Барашек в мастере подсказывает по правилам, без ИИ, и ничего не запрещает.
- Тот же компонент TourEditor работает вкладками у тура после модерации и одной страницей у модератора.

- **Адреса:** `/organizer/tours`, `/organizer/tours/new`, `/organizer/tours/$tourId/edit`
- **Код:** `src/components/tours/TourEditor.tsx`, `src/components/tours/TourWizardParts.tsx`, `src/lib/tours.ts`, `src/lib/tourTemplates.ts`, `src/lib/ramTips.ts`, `src/lib/tourQuality.ts`, `src/routes/organizer._cabinet.tours.new.tsx`, `src/routes/organizer._cabinet.tours.$tourId.edit.tsx`
- **Таблицы:** `tours`, `tour_days`, `tour_media`, `tour_categories`, `tour_locations`
- **Функции базы:** `save_tour`, `_tour_data_check`, `_tour_data_write`, `duplicate_tour`, `set_tour_whatsapp`, `set_tour_season`, `submit_tour_for_review`
- **Приложения:** iOS: свой редактор. Туры «Вокруг света», переводы и предпросмотр открываются на сайте. Android: страница сайта.
- **Подробно:** `docs/tour-wizard.md`, `docs/moderators.md`, `docs/i18n.md`
- **Тесты:** `e2e/tour-wizard.spec.ts`, `e2e/tour-wizard-i18n.spec.ts`, `e2e/tour-editor.spec.ts`, `e2e/tour-quality.spec.ts`

### Переводы тура

Организатор сам пишет тексты тура на двух других языках сайта. Цена, фото и места берутся из основной версии.

- Вкладки перевода стоят в форме тура. Под каждым полем виден оригинал.
- Язык нового тура — язык, на котором открыт редактор (`tours.original_language`).
- Правка перевода опубликованного тура не снимает его с сайта, а только помечает для модератора (`edited_after_review`).
- Перевод без названия не сохраняется. Пустой день программы теряет свой перевод.

- **Адреса:** `/organizer/tours/$tourId/edit?tab=translation`
- **Код:** `src/components/tours/TourTranslationEditor.tsx`, `src/lib/translations.ts`, `src/routes/organizer._cabinet.tours.$tourId.edit.tsx`, `drizzle/migrations/0001_cc_i18n.sql`
- **Таблицы:** `tour_translations`, `tour_day_translations`
- **Функции базы:** `upsert_tour_translation`, `delete_tour_translation`
- **Приложения:** iOS и Android: на сайте.
- **Подробно:** `docs/i18n.md`, `docs/tour-wizard.md`
- **Тесты:** `e2e/i18n-cabinet.spec.ts`, `supabase/tests/cc_i18n_test.sql`

### Проверка и публикация

Каждый тур проверяет модератор или администратор: `admin_publish_tour` начинается с `assert_moderator()` и публикует только тур в `pending_review`. После публикации тур появляется в каталоге, об ответе организатор узнаёт письмом и в Telegram.

- Состояния тура: draft, `pending_review`, published, rejected, hidden.
- Правка опубликованного тура организатором снова отправляет его на проверку. На это время тур пропадает из каталога и не принимает заявки.
- Отказ — одна или несколько причин из списка в 12 штук. Форма показывает подсказку и ведёт на нужный шаг.
- Модератор с отдельным правом правит тур сам: статус и цена не меняются, организатор видит, что изменено.
- Тур, открытый из очереди, закрепляется за модератором на 30 минут.
- С флагом `review_diff` видно, что изменилось с прошлой проверки. Снимки прошлых версий копятся и без флага.
- Скрыть свой тур организатор может сам. Показать снова — только если тур проверен и его скрыл не администратор.

- **Адреса:** `/admin/moderation`, `/admin/moderation/$tourId`, `/admin/tours/$tourId/edit`
- **Код:** `src/routes/admin.moderation.index.tsx`, `src/routes/admin.moderation.$tourId.tsx`, `src/components/admin/AdminTourScreen.tsx`, `src/components/admin/TourDialogs.tsx`, `src/components/admin/TourDiff.tsx`, `src/lib/tourRejection.ts`, `src/lib/tourDiff.ts`, `src/components/tours/RejectionNotice.tsx`
- **Таблицы:** `tours`, `tour_moderation_edits`, `tour_review_snapshots`, `admin_audit_log`
- **Функции базы:** `submit_tour_for_review`, `admin_publish_tour`, `admin_reject_tour_v2`, `admin_save_tour`, `staff_claim_tour_review`, `staff_tour_diff`, `set_tour_hidden`, `admin_mark_tour_reviewed`, `my_tour_moderation_edits`
- **Edge-функции:** `booking-emails`, `telegram-notify`
- **Флаг:** review_diff
- **Приложения:** Модерация — только на сайте. iOS показывает организатору состояние и причины отказа в своём редакторе.
- **Подробно:** `docs/moderators.md`, `docs/booking-emails.md`, `docs/tour-wizard.md`
- **Тесты:** `e2e/tour-rejection.spec.ts`, `e2e/moderation-claims.spec.ts`, `e2e/moderator-edits.spec.ts`, `e2e/tour-diff.spec.ts`, `supabase/tests/cc_tour_rejection_test.sql`, `supabase/tests/cc_tour_review_snapshots_test.sql`

### Выезды и места

Организатор заводит даты и число мест: по одной или серией по дням недели. Здесь же закрывают запись, отменяют выезд и включают «Другую дату».

- Выезды бывают только у групповых туров.
- За раз можно добавить до 120 дат, у тура — до 200 будущих. Мест на выезде — от 1 до 500.
- Мест нельзя сделать меньше, чем уже записано людей.
- Отмена выезда с заявками требует причину. Новые заявки отклоняются, подтверждённые отменяются, туристы получают обычные сообщения.
- Дата без единой заявки при отмене просто удаляется.
- Даты и места не проходят модерацию и работают сразу.

- **Адреса:** `/organizer/tours/$tourId/departures`
- **Код:** `src/routes/organizer._cabinet.tours.$tourId.departures.index.tsx`, `src/lib/departures.ts`, `supabase/migrations/20261126100000_cc_tour_departures.sql`, `supabase/migrations/20261126140000_cc_departure_seats.sql`
- **Таблицы:** `tour_departures`, `departure_waitlist`, `bookings`
- **Функции базы:** `organizer_tour_departures`, `organizer_add_departures`, `organizer_update_departure`, `organizer_cancel_departure`, `set_tour_allow_custom_date`
- **Приложения:** iOS: свой экран. Android: страница сайта.
- **Подробно:** `docs/departures.md`
- **Тесты:** `e2e/departures.spec.ts`, `supabase/tests/cc_tour_departures_test.sql`, `supabase/tests/cc_departure_seats_test.sql`

### Участники выезда

Кто едет в этот день, телефоны, сколько людей и кто пришёл. Список можно распечатать, скачать для Excel и открыть без сети; в приложениях и в Telegram на телефоне печати и файла нет.

- Есть у каждого выезда и у даты без выезда: у индивидуального тура адрес кончается датой.
- Отметки «Пришёл» и «Не пришёл» доступны с дня выезда по времени Бишкека.
- Последние 10 списков хранятся в браузере. Без сети показывается копия с временем сохранения, отметки недоступны.
- Новые заявки стоят отдельно и в число едущих не входят.
- Чужой организатор получает ответ «не найдено», как будто выезда нет.

- **Адреса:** `/organizer/tours/$tourId/departures/$departureId`
- **Код:** `src/routes/organizer._cabinet.tours.$tourId.departures.$departureId.tsx`, `src/lib/participants.ts`, `src/lib/csv.ts`, `src/lib/saveFile.ts`, `supabase/migrations/20261201190000_cc_departure_participants.sql`
- **Таблицы:** `booking_attendance`, `bookings`, `tour_departures`
- **Функции базы:** `organizer_departure_participants`, `organizer_date_participants`, `organizer_mark_attendance`
- **Флаг:** participants_list
- **Приложения:** iOS: свой экран, список хранится на телефоне. Android: страница сайта.
- **Подробно:** `docs/departures.md`, `docs/flags.md`
- **Тесты:** `e2e/participants.spec.ts`, `supabase/tests/cc_departure_participants_test.sql`

### Отметка по билету

Код на билете туриста открывает страницу, где гид видит имя и число людей и нажимает «Пришёл». Работает только у организатора этого тура.

- Чужой человек и неверный адрес получают один и тот же ответ «Это билет не вашего тура».
- Гость сначала входит и возвращается на страницу билета.
- Страница пользуется теми же функциями, что список участников. Новых функций базы нет.
- От флага `participants_list` не зависит. Нужна сеть.
- Повторный показ билета виден сразу: на экране время прежней отметки.
- Время и точка сбора тура (`tour_meeting`, `set_tour_meeting`) показываются в билете, но задать их в кабинете негде: экрана для этого нет.

- **Адреса:** `/checkin/$bookingId`
- **Код:** `src/routes/checkin.$bookingId.tsx`, `src/lib/participants.ts`
- **Таблицы:** `bookings`, `booking_attendance`
- **Функции базы:** `organizer_departure_participants`, `organizer_date_participants`, `organizer_mark_attendance`
- **Приложения:** Android: код с этим адресом стоит на билете. Сама страница открывается с сайта в браузере или в приложении.
- **Подробно:** `docs/departures.md`, `docs/android-app.md`
- **Тесты:** `e2e/checkin.spec.ts`

### Заявки на туры

Организатор видит заявки на свои туры, подтверждает или отклоняет их, пишет туристу и отмечает, что тур состоялся. Подтвердить и отклонить можно и кнопкой в Telegram.

- Новые заявки стоят первыми. Есть отбор по туру и по состоянию.
- В панели заявки: дата, люди, сумма, комментарий, телефон, почта, WhatsApp с готовым текстом на языке туриста, история изменений.
- У записи на выезд стоят ссылки на выезды и участников.
- Если тур состоявшимся отметил турист, организатор может оспорить отметку в течение недели: от неё зависит опыт туриста.
- С флагом battle рядом с именем видна лига туриста, с флагом `league_discounts` — его скидка.
- Заблокированный организатор заявок и контактов туристов не видит.

- **Адреса:** `/organizer/bookings`
- **Код:** `src/routes/organizer._cabinet.bookings.tsx`, `src/components/booking/OrganizerBookingSheet.tsx`, `src/components/booking/ReasonDialog.tsx`, `src/lib/booking.ts`, `supabase/functions/telegram-webhook/index.ts`
- **Таблицы:** `bookings`, `booking_status_history`
- **Функции базы:** `change_booking_status`, `telegram_change_booking_status`, `organizer_xp_marks`, `organizer_xp_dispute`
- **Edge-функции:** `telegram-webhook`, `telegram-notify`, `booking-emails`
- **Приложения:** iOS: свой экран. Android: страница сайта, сам чат заявки — свой экран.
- **Подробно:** `docs/booking-chat.md`, `docs/telegram.md`, `docs/xp.md`, `docs/dual-mode.md`
- **Тесты:** `e2e/mvp.spec.ts`, `e2e/telegram.spec.ts`, `e2e/xp-auto.spec.ts`, `e2e/booking-chat.spec.ts`

### Шаблоны ответов

Организатор вставляет готовый ответ в чат заявки. Имя, тур, дата и точка сбора подставляются сами. Сообщение не отправляется: человек проверяет и отправляет.

- Кнопка «Шаблоны» стоит над полем ввода только у организатора.
- До первой правки показываются пять стартовых текстов из словаря. В базе их нет.
- Первая правка сохраняет весь список. Потом список живёт только в базе, стартовый не возвращается.
- Не больше 30 шаблонов. У каждого свой язык, первыми идут шаблоны на языке туриста.
- Если у тура нет точки сбора, подстановка остаётся в тексте как есть.

- **Адреса:** `/organizer/templates`
- **Код:** `src/components/booking/ReplyTemplates.tsx`, `src/routes/organizer._cabinet.templates.tsx`, `src/lib/replyTemplates.ts`, `supabase/migrations/20261201180000_cc_reply_templates.sql`
- **Таблицы:** `organizer_reply_templates`, `organizer_reply_template_starts`
- **Функции базы:** `my_reply_templates`, `start_reply_templates`, `save_reply_template`, `delete_reply_template`, `reorder_reply_templates`
- **Флаг:** reply_templates
- **Приложения:** iOS: свой экран настройки, вставка в чат — на сайте. Android: страница сайта.
- **Подробно:** `docs/booking-chat.md`, `docs/flags.md`
- **Тесты:** `e2e/reply-templates.spec.ts`, `supabase/tests/cc_reply_templates_test.sql`

### Статистика тура

Организатор видит, сколько людей открыли его тур, нажали WhatsApp и оставили заявку, и что стоит улучшить.

- Восемь чисел и два графика по дням. Свои визиты организатора не считаются.
- Рядом стоит медиана похожих туров: того же вида, с 20 просмотрами и больше. Сравнение появляется, когда таких туров не меньше пяти.
- Подсказки «Что улучшить» считает сайт по простым правилам.
- Доступна у тура, который был опубликован хоть раз.

- **Адреса:** `/organizer/tours/$tourId/stats`
- **Код:** `src/routes/organizer._cabinet.tours.$tourId.stats.tsx`, `src/components/organizer/TourStatsCard.tsx`, `src/lib/tourStats.ts`, `supabase/migrations/20261201170000_cc_organizer_analytics.sql`
- **Таблицы:** `tour_daily_stats`, `tour_likes`, `bookings`, `booking_status_history`
- **Функции базы:** `my_tour_stats`, `my_tour_stats_daily`
- **Флаг:** organizer_analytics
- **Приложения:** iOS: свой экран. Android: страница сайта.
- **Подробно:** `docs/funnel.md`, `docs/flags.md`
- **Тесты:** `e2e/organizer-analytics.spec.ts`, `supabase/tests/cc_organizer_analytics_test.sql`

### Скидки по лигам

Организатор даёт скидку от 1 до 30 % туристам нужной лиги: на все туры или на один. Турист видит свою цену на странице тура.

- Скидка одного тура важнее скидки на все туры. Бесплатному туру скидку дать нельзя.
- При создании заявки база записывает в неё снимок: лигу, процент и цену. Потом снимок не меняется.
- В общей поездке скидка считается каждому участнику по его лиге.
- Организатор видит скидку в заявке, письме и Telegram.
- Сайт денег не принимает: скидку делает сам организатор при оплате.

- **Адреса:** `/organizer/discounts`
- **Код:** `src/routes/organizer._cabinet.discounts.tsx`, `src/lib/leagueRewards.ts`, `src/components/xp/TourLeagueDiscount.tsx`, `src/components/xp/LeagueDiscountNote.tsx`, `supabase/functions/_shared/league-discount.ts`, `supabase/migrations/20261207150000_cc_xp_rewards.sql`
- **Таблицы:** `organizer_league_discounts`, `bookings`
- **Функции базы:** `organizer_save_league_discount`, `organizer_delete_league_discount`, `organizer_my_league_discounts`, `get_tour_league_discount`
- **Edge-функции:** `booking-emails`, `telegram-notify`
- **Флаг:** league_discounts
- **Приложения:** В приложениях скидок нет.
- **Подробно:** `docs/xp.md`, `docs/flags.md`
- **Тесты:** `e2e/xp-rewards.spec.ts`, `supabase/tests/cc_xp_rewards_test.sql`

### Тариф

Страница кабинета, которая говорит, что сейчас всё бесплатно и заявки идут без комиссии. Платных тарифов и оплаты в коде нет.

- Весь текст лежит в словаре `organizer.plan` (`src/i18n/staffTexts.ts`). Данных из базы страница не читает.
- В таблице `organizer_profiles` есть колонка `subscription_plan`, но страница её не использует.
- Страница только по-русски.

- **Адреса:** `/organizer/plan`
- **Код:** `src/routes/organizer._cabinet.plan.tsx`, `src/i18n/staffTexts.ts`
- **Таблицы:** `organizer_profiles`
- **Приложения:** Своего экрана в приложениях нет.
- **Подробно:** `docs/i18n.md`

### Корзина

Удалённый тур, товар или магазин 14 дней можно вернуть. Потом он стирается вместе с фото. Тур, на который были заявки, корзина не стирает. Он исчезает, только если организатор удаляет свой аккаунт: тогда уходят и туры, и закрытые заявки на них.

- Тур с новыми или подтверждёнными заявками удалить нельзя ни организатору, ни команде.
- Организатор возвращает только то, что удалил сам. Команда возвращает любое. Стереть сразу может только администратор.
- Вернувшийся тур получает прежнее состояние: опубликованный сразу снова на сайте.
- За 2 дня до стирания владельцу приходит сообщение в Telegram.
- Стирание делает ежедневное задание базы trash-daily в 10:20 по Бишкеку. Файлы удаляет telegram-notify.

- **Адреса:** `/admin/trash`, `/organizer/tours`
- **Код:** `src/components/trash/TrashList.tsx`, `src/lib/trash.ts`, `src/routes/admin.trash.tsx`, `src/routes/organizer._cabinet.tours.index.tsx`, `supabase/migrations/20261127160000_cc_trash.sql`, `supabase/migrations/20261128180000_cc_trash_fixes.sql`, `supabase/functions/telegram-notify/trash.ts`
- **Таблицы:** `trash`, `storage_purge`, `tours`
- **Функции базы:** `soft_delete_tour`, `admin_delete_tour`, `my_trash`, `staff_trash`, `trash_restore`, `trash_purge_now`, `trash_daily`
- **Edge-функции:** `telegram-notify`
- **Приложения:** iOS: удалить тур можно, списка «Удалённые» нет. Android: страница сайта.
- **Подробно:** `docs/trash.md`, `docs/shop.md`, `docs/account-deletion.md`
- **Тесты:** `e2e/trash.spec.ts`, `e2e/trash-rules.spec.ts`, `supabase/tests/cc_trash_test.sql`, `supabase/tests/cc_trash_fixes_test.sql`

## По шагам

### Каталог: от адреса до карточек

1. Маршрут `/tours` разбирает адрес функцией `parseCatalogSearch` (`src/lib/catalog.ts`). Неверные значения отбрасываются.
2. Загрузчик `loadCatalogPage` (`src/lib/catalogPage.ts`) на сервере берёт туры (`get_tour_cards`), области, виды и места. Ответ до минуты живёт в памяти сервера (`serverCached`).
3. CatalogPage считает числа на кнопках (`catalogFacets`) и список (`filterCatalogTours`) в браузере.
4. Текст поиска разбирает `smartSearch` (`src/lib/smartSearch.ts`), на английском и кыргызском вместе с `search_tours`. Фильтры применяются к найденному.
5. Нажатие на фильтр меняет адрес, список пересчитывается без запроса к серверу.
6. Новый фильтр добавляют в CatalogSearch, `parseCatalogSearch`, `FILTER_PARAMS`, `tourMatches`, `clearAll`, в чипы `CatalogFilters.tsx` и в фильтры приложений.

### Запись на выезд

1. BookingCard получает выезды через `get_tour_departures`. Гостя нажатие ведёт на вход с возвратом.
2. BookingSheet вызывает `book_departure`: имя, телефон, почта, люди, комментарий.
3. `book_departure` блокирует строку выезда, проверяет запись и места, кладёт id выезда в настройку транзакции tourricon.departure и вызывает `_create_booking`.
4. `_create_booking` проверяет почту, тур, дату, размер группы и повторную заявку, затем вставляет строку bookings.
5. Перед вставкой срабатывают триггеры: `bookings_departure` ставит выезд, `bookings_departure_seats` проверяет места, `bookings_league_discount_snapshot` пишет скидку.
6. После вставки триггеры ставят письмо и сообщение Telegram организатору (`booking_emails_queue` → `booking_notify`) и уведомление в телефон (`bookings_push_new`).
7. Страница просит отправить очереди сразу: `kickNotifications` вызывает booking-emails, telegram-notify и push-notify. Если страница закрыта, это сделает расписание базы в течение минуты.

### Организатор отвечает на заявку

1. Кабинет вызывает `change_booking_status`. Кнопка в Telegram проходит через telegram-webhook и `telegram_change_booking_status`.
2. Обе дороги приходят в `_change_booking_status`: права, разрешённый переход, причина.
3. Триггер `bookings_log_status` (`log_booking_status`) пишет строку в `booking_status_history`. Первую строку он пишет ещё при создании заявки.
4. Триггеры ставят письмо, Telegram и уведомление в телефон туристу, меняют состояние общей поездки, а при отметке «состоялся» — ещё и опыт.
5. При отказе и отмене `bookings_departure_freed` вызывает `_departure_seat_free`: лист ожидания получает «Освободилось место».
6. После подтверждения `my_booking_organizer_contacts` начинает отдавать туристу контакты организатора.

### Тур от черновика до каталога

1. TourEditor держит новый тур в `localStorage`, пока нет названия и цены.
2. Первое сохранение — `save_tour`: `_tour_data_check` проверяет всё, `_tour_data_write` пишет тур, дни, фото, вид, места и маршрут.
3. Затем отдельно `set_tour_whatsapp` и `set_tour_season`, если они изменились.
4. «Опубликовать» требует подключённого Telegram и вызывает `submit_tour_for_review`: статус становится `pending_review`.
5. Модератор открывает тур из очереди (`staff_claim_tour_review`) и публикует (`admin_publish_tour`) или отклоняет (`admin_reject_tour_v2`).
6. Триггер `tours_moderation_notify` в конце транзакции ставит письмо и Telegram организатору.
7. Опубликованный тур попадает в `get_tour_cards`, `search_tours` и на страницу. Кеш сервера обновится в течение минуты.
8. Любая правка организатором через `save_tour` возвращает тур в `pending_review`.

### Добавить новое поле тура

1. Колонка в tours новой миграцией в `supabase/migrations` с отметкой в `cc_migration_marks`.
2. Проверка и запись — в новых определениях `_tour_data_check` и `_tour_data_write`. Их вызывают `save_tour` и `admin_save_tour`.
3. Сравнение версий и правки модератора — `_tour_snapshot` и `_tour_review_snapshot`, раздел в `src/components/admin/TourDiff.tsx`.
4. Копия тура — `duplicate_tour`: поле, которого там нет, в копию не попадёт.
5. Чтение: `get_tour_page` для английского и кыргызского, список колонок в `fetchPublicTour` для русского, при показе на карточке — тип `tour_card` и `get_tour_cards`.
6. Форма: TourDraft, `useEditableTour` и `draftToPayload` в `src/lib/tours.ts`, шаг в `TourEditor.tsx`, тексты в трёх словарях.
7. Приложения: модели и редактор iOS (`ios/Tourricon/Features/Organizer/TourDraft.swift`), модели Android (features/tours/ToursData.kt).

### Отмена выезда

1. Организатор нажимает «Отменить выезд» и пишет причину, если есть заявки.
2. `organizer_cancel_departure` сначала помечает выезд отменённым, чтобы лист ожидания не получил ложное сообщение.
3. Каждая живая заявка проходит `_change_booking_status`: новая отклоняется, подтверждённая отменяется.
4. Туристы получают обычные письма и сообщения с причиной. Лист ожидания удаляется.
5. Если заявок не было, строка выезда просто удаляется.

### Сообщение в чате заявки

1. ChatThread отправляет текст через `send_booking_message`. Приложения — через `send_booking_message_once` с номером сообщения.
2. База проверяет, кто пишет, открыт ли чат, нет ли блокировки, запрета и лимита, затем проверяет текст по списку запрещённых слов (`chat_filter_terms`) и на массовую рассылку. Признаки мошенничества (деньги, карты, коды) отправку не останавливают, их метка видна получателю.
3. Остановленное сообщение возвращается ответом {blocked}, а не ошибкой.
4. Принятое пишется в `booking_messages`. Ставится Telegram (`telegram_chat_notifications`) и уведомление в телефон, одно на пачку за 15 минут.
5. У собеседника открытый чат сам перечитает сообщения через 5 секунд.

### Удаление тура

1. Организатор — `soft_delete_tour`, администратор — `admin_delete_tour` (модератору она закрыта). Обе ставят `tours.deleted_at`.
2. Триггер `_tours_trash` отказывает, если есть новые или подтверждённые заявки, закрывает собирающиеся поездки и пишет строку в trash.
3. `trash_restore` снимает `deleted_at`: тур возвращается с прежним статусом.
4. `trash_daily` раз в сутки предупреждает за 2 дня и стирает по сроку. Тур с любыми заявками пропускает.
5. Фото встают в `storage_purge`, их удаляет Edge Function telegram-notify.

## На чём легко ошибиться

- Правка опубликованного или скрытого тура через `save_tour` сразу ставит `pending_review`. Тур исчезает из каталога, страница и выезды закрываются, новые заявки не принимаются до публикации. Уже отправленные заявки остаются. — `supabase/migrations/20261105180000_cc_moderator_edits.sql`
- Цена в заявке не хранится. «Мои заявки» и кабинет умножают нынешнюю `tours.price_kgs` на число людей, поэтому после смены цены изменится и сумма старых заявок. Исключение — снимок скидки лиги `league_discount`. — `src/components/booking/TouristBookingCard.tsx`, `src/components/booking/OrganizerBookingSheet.tsx`
- Заявку без входа оставить нельзя: `create_booking` и `book_departure` выданы только authenticated и начинают с `assert_active_user`. Пустой `tourist_id` бывает у заявок удалённых аккаунтов. — `supabase/migrations/20261106120000_cc_social.sql`
- Заявки не закрываются сами. Нет задания, которое переводит прошедшую подтверждённую заявку в «состоялся» или просроченную новую в «отклонена». Новая заявка с прошедшей датой мешает человеку записаться на этот тур снова. — `drizzle/migrations/0027_cc_telegram.sql`
- Новое имя вида уведомления — это четыре места: проверка kind в таблице очереди, флаг в `telegram_notifications_claim` или `booking_emails_claim`, шаблон в Edge Function и передача флага при вызове. Без флага старая версия функции письмо не увидит, и оно останется в очереди. — `supabase/functions/booking-emails/index.ts`, `supabase/migrations/20261207130000_cc_xp_auto.sql`
- Если меняете `telegram_notifications_claim` или `booking_emails_claim`, берите последнее определение: `20261207130000_cc_xp_auto.sql`. Старые миграции содержат версии с меньшим числом аргументов. — `supabase/migrations/20261207130000_cc_xp_auto.sql`
- Функции туров и заявок переопределялись много раз и в двух каталогах. `_create_booking` живёт в `20261106120000_cc_social.sql`, `_change_booking_status` — только в `drizzle/migrations/0027_cc_telegram.sql`, `submit_tour_for_review` — в `20261105150000_cc_one_category.sql`. — `e2e/run.sh` (порядок применения миграций)
- Триггеры `bookings_departure` и `bookings_departure_seats` срабатывают по алфавиту имён. Второй рассчитывает, что первый уже поставил выезд. Переименуешь — сломается проверка мест. — `supabase/migrations/20261126220000_cc_departure_custom_date.sql`
- «Другая дата», совпавшая с днём выезда, становится записью на выезд прямо в базе. Обходить это на клиенте нельзя. — `supabase/migrations/20261126220000_cc_departure_custom_date.sql`
- Копия тура не переносит WhatsApp тура, лучший сезон, выезды и выключатель «Другая дата». — `supabase/migrations/20261104200000_cc_world_tours.sql` (`duplicate_tour`)
- Правка перевода ставит `edited_after_review`. У скрытого тура после этого пропадает кнопка «Показать»: `set_tour_hidden` откажет, пока модератор не отметит тур проверенным. — `drizzle/migrations/0001_cc_i18n.sql` (`i18n_mark_tour_edited`), `drizzle/migrations/0004_cc_i18n_error_codes.sql` (`set_tour_hidden`)
- Русская страница тура читает колонки таблиц напрямую, а английская и кыргызская — через `get_tour_page`. Новое поле нужно добавить в оба места. Миграция должна быть применена до выкладки сайта, иначе русская страница не откроется. — `src/lib/booking.ts` (`fetchPublicTour`, `fetchTourPage`)
- Слова для видов туров («верхом», «лыжи») записаны в коде по slug вида. У нового вида таких слов нет: он находится только по своему названию, пока их не добавят. — `src/lib/smartSearch.ts` (`KIND_WORDS`)
- Подсказки строки поиска на главной — обычный текст, направление компаса у каждой записано отдельно. Меняете подсказку — меняйте и направление. — `src/i18n/ru.ts` (`home.search.hints`), `src/components/home/HomeSearch.tsx` (`HINT_BEARINGS`)
- Каталог отдаёт все туры одним ответом, без страниц. Рост числа туров увеличивает и ответ, и HTML страницы. — `src/lib/tours.ts` (`fetchCatalogTours`)
- Без подключённого Telegram тур нельзя отправить на проверку. Это константа `telegram_required_for_organizers()` в базе, а не настройка. — `drizzle/migrations/0027_cc_telegram.sql`
- Ошибки базы пишутся как «код: русский текст» и hint. Русский сайт показывает текст по hint, другие языки — по коду. Новой ошибке нужны тексты в `src/i18n/dbErrors.en.ts`, `src/i18n/dbErrors.ky.ts` и в словарях. — `src/lib/booking.ts`, `docs/i18n.md`
- Прямой UPDATE таблицы tours и INSERT в `organizer_profiles` закрыты. Таблицы выездов, чата, корзины и шаблонов закрыты целиком. Писать можно только через функции. — `supabase/migrations/20260930151647_31de9a77-a6f7-4844-9286-4ad963c8c99f.sql`
- После create table в public нужно сразу забрать права у anon и authenticated и выдать только нужные: Supabase по умолчанию даёт им всё. Новую таблицу вносят в `cc_grants_test.sql`, функцию для гостя — в `cc_guest_functions_test.sql`. — `docs/dual-mode.md`
- «Сегодня» и «завтра» в заявках, выездах, статистике и отметках — по времени Бишкека. Окно чата «30 дней» считается по `current_date` базы. Сайт сравнивает дату поездки с датой устройства. — `supabase/migrations/20261127200000_cc_booking_chat.sql`, `src/lib/booking.ts` (`todayISO`)
- Флаг audience = staff не показывает функцию организаторам: они не сотрудники. Чтобы проверить кабинет на организаторах, нужен percent или all. — `docs/departures.md`, `src/lib/siteFlags.ts`
- `useFlag` отвечает «выключено», пока ответ не пришёл. Страница за флагом должна различать «ещё не знаем» и «выключено», как это сделано у участников. — `src/routes/organizer._cabinet.tours.$tourId.departures.$departureId.tsx`
- Кабинет переведён только на четырёх адресах из `CABINET_LANG_PAGES`. На остальных `useCabinetT` всегда отдаёт русский, даже если общий компонент переведён. — `src/i18n/cabinet.ts`
- Шаблоны туров и списки сезонов скопированы в iOS вручную. Правка `src/lib/tourTemplates.ts` или `src/lib/season.ts` требует такой же правки в `TourTemplatesData.swift` и `TourDraft.swift`. — `docs/ios-organizer.md`
- Лимиты отзывов (60 и 7 дней), длина чата, 50 человек по умолчанию и 30 шаблонов записаны и в коде сайта, и в базе. Решает база, менять нужно в обоих местах. — `src/lib/reviews.ts`, `src/lib/booking.ts`, `src/lib/replyTemplates.ts`
- Удалить тур с новой или подтверждённой заявкой нельзя (`tour_open_bookings`), а тур с любой заявкой корзина не стирает. Но при удалении аккаунта организатора триггер `profiles_forget_requests` стирает закрытые заявки, и такой тур уходит с аккаунтом. Внешний ключ `bookings.tour_id` стоит с on delete restrict. — `supabase/migrations/20261128180000_cc_trash_fixes.sql`
