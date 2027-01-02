# Сервисы вокруг поездки

«Снаряжение», жильё, eSIM, партнёры, видеоуроки и статьи. Жильё — раздел «Отели»: готов и закрыт флагом до запуска, [как работает](../hotels.md).

Часть [дерева проекта](../project-tree.md). Проверено по коду 22 декабря 2026.

## Прокат и продажа вещей

### «Снаряжение»

Витрина местных магазинов и прокатов: турист находит палатку или спальник и оставляет заявку, магазин подтверждает её и выдаёт вещь. Склада у Tourricon нет, деньги через сайт не идут: турист платит в магазине. В коде раздел ещё называется «Всё для туристов».

- Раздел виден, когда в сборке `VITE_SHOP`="on" (это записано в .env) и выключатель shop в таблице `site_flags` включён. 22 декабря 2026 на рабочем сайте он включён, прокат тоже.
- Входы: ссылка «Снаряжение» в шапке, строка в меню гостя, строка в «Профиле» путешественника, подвал, плитка в ряду видов туров на главной, блок под отзывами на главной, ссылка после видов туров в каталоге.
- На сайте видна только вещь со статусом published и `is_active` у активного магазина в активной категории.
- Город магазина — свободный текст, по нему идёт отбор на витрине. Область из справочника (`region_id`) команда может указать в админке, но витрина и поиск её не используют. Категорий двенадцать, они лежат в таблице `shop_categories`, их меняет команда; «Разное» (адрес other) всегда последняя.
- WhatsApp магазина открыт всем. Телефон магазина и чат Telegram видит только команда.
- Пробные магазины узнают по адресу demo-… и столбцу `is_sample`: пометка «Пример», заявку не принимает и база (`shop_sample`), страницы закрыты от поиска.
- Страница вещи на английском и кыргызском закрыта от поиска, если у вещи нет перевода названия. Просмотры и нажатия WhatsApp считает `track_shop`, заявки прибавляет `submit_shop_request`; всё лежит в `shop_daily_stats`.

- **Адреса:** `/shop`, `/shop/$seller/$item`, `/shop/sellers/$slug`, `/en/shop…`, `/ky/shop…`, `/sitemap-shop.xml`
- **Код:** `src/lib/shop.ts`, `src/lib/shopSeo.ts`, `src/lib/shopCategory.ts`, `src/components/shop/ShopPage.tsx`, `src/components/shop/ShopItemPage.tsx`, `src/components/shop/ShopSellerPage.tsx`, `src/components/home/HomeGearSection.tsx`, `supabase/migrations/20261119180000_cc_shop.sql`
- **Таблицы:** `shop_sellers`, `shop_categories`, `shop_items`, `shop_daily_stats`, `shop_stat_hits`
- **Функции базы:** `get_shop_home`, `search_shop_items`, `get_shop_item`, `get_shop_seller`, `shop_sitemap`, `track_shop`
- **Флаг:** VITE_SHOP (сборка) и выключатель shop в site_flags
- **Приложения:** Родных экранов нет ни на iOS, ни на Android: по решению владельца магазина в приложениях нет. Страница сайта может открыться внутри приложения по ссылке.
- **Подробно:** `docs/shop.md`
- **Тесты:** `e2e/shop.spec.ts`, `e2e/gear-category.spec.ts`, `supabase/tests/cc_shop_test.sql`, `supabase/tests/cc_shop_sitemap_items_test.sql`, `supabase/tests/cc_shop_other_category_test.sql`

### Заявка в магазин

Турист с подтверждённой почтой оставляет заявку на вещь: прокат на даты или покупка. Магазин отвечает сам, команда может ответить за него. Оплата в магазине при получении.

- Статусы: new → accepted или rejected; accepted → done («Выдано») или rejected; турист отменяет только new (cancelled).
- Прокат: первый день от завтра до года вперёд, срок до 60 дней и не короче минимума вещи. Оба дня входят в срок: с 12 по 14 — три дня.
- Количество от 1 до 10. Остаток вещи и пересечение дат база не проверяет: одну вещь на одни дни могут запросить несколько человек.
- Одна новая заявка на вещь от человека и не больше 10 заявок за сутки.
- В заявке навсегда сохраняются название вещи, цена, залог, сумма и тур, с которого пришёл турист (`tour_id`).
- Новую заявку в Telegram получают магазин и все администраторы. Турист получает каждый ответ в Telegram на языке заявки. Писем и push о заявках в магазин нет.
- Гость видит форму, но отправляет её после входа. Заполненное ждёт в `sessionStorage`.

- **Адреса:** `/shop/$seller/$item`, `/account/bookings?tab=gear`
- **Код:** `src/components/shop/ShopRequestForm.tsx`, `src/components/shop/ShopRequests.tsx`, `src/components/account/pages/BookingsPage.tsx`, `src/lib/shop.ts`, `supabase/functions/telegram-notify/shop.ts`, `supabase/migrations/20261119180000_cc_shop.sql`, `supabase/migrations/20261126230000_cc_shop_closed_rules.sql`
- **Таблицы:** `shop_requests`, `telegram_shop_notifications`
- **Функции базы:** `submit_shop_request`, `my_shop_requests`, `cancel_shop_request`, `seller_set_shop_request_status`, `admin_set_shop_request_status`
- **Edge-функции:** `telegram-notify`
- **Флаг:** выключатель shop
- **Приложения:** Заявки в магазины открываются строкой «Остальные заявки» внизу родных «Моих заявок», на iPhone и Android: это страница сайта.
- **Подробно:** `docs/shop.md`, `docs/account-deletion.md`
- **Тесты:** `e2e/shop.spec.ts`, `supabase/tests/cc_shop_test.sql`, `supabase/tests/cc_shop_closed_rules_test.sql`

### Стать продавцом

Любой вошедший человек с магазином или прокатом заполняет анкету и прикладывает фото документа. Администратор или модератор одобряет её или отклоняет с причиной. Профиль организатора для этого не нужен.

- Анкета: название, вид (shop, rental, both), город, адрес, часы, WhatsApp, рассказ 10–1000 символов, документ JPG, PNG или PDF до 10 МБ, согласие на обработку данных.
- Одна открытая анкета на аккаунт, не больше трёх за сутки, один магазин на аккаунт (индекс `shop_sellers_user_key`).
- Одобрение сразу создаёт включённый магазин без товаров. Отклонённую анкету можно отправить снова.
- Команда может завести магазин и без анкеты: по @никнейму, email или совсем без аккаунта (`admin_save_shop_seller`).
- Документ лежит в закрытом бакете shop-documents. Команда открывает его по временной ссылке, при отказе файл удаляют.
- О новой анкете в Telegram узнают администраторы и модераторы, о решении — заявитель.
- Пока раздел скрыт, анкету и загрузку документа база не принимает (`shop_closed`).

- **Адреса:** `/shop/sell`, `/en/shop/sell`, `/ky/shop/sell`
- **Код:** `src/components/shop/ShopSellPage.tsx`, `src/lib/shopCabinet.ts`, `src/routes/shop.sell.tsx`, `supabase/migrations/20261120100000_cc_shop_sellers.sql`, `supabase/migrations/20261127130000_cc_shop_applications_open.sql`, `supabase/migrations/20261128200000_cc_shop_application_fixes.sql`
- **Таблицы:** `shop_seller_applications`, `shop_sellers`
- **Функции базы:** `submit_shop_seller_application`, `my_shop_state`, `staff_shop_applications`, `staff_review_shop_application`, `shop_document_upload_allowed`
- **Edge-функции:** `telegram-notify`
- **Флаг:** выключатель shop
- **Приложения:** Родного экрана нет.
- **Подробно:** `docs/shop.md`
- **Тесты:** `e2e/shop-cabinet.spec.ts`, `e2e/shop-documents.spec.ts`, `supabase/tests/cc_shop_sellers_test.sql`, `supabase/tests/cc_shop_applications_open_test.sql`

### «Мой магазин»

Кабинет аккаунта, у которого есть магазин: товары, заявки, отзывы, профиль и статистика за 30 дней. Он только на русском.

- Статусы товара: draft → pending → published или rejected.
- Правки названия, текстов, фото, категории и слов опубликованного товара ждут модератора в `pending_edit`, а сайт показывает прежнюю версию.
- Цены, залог, минимум дней, размеры, количество и показ меняются сразу.
- На проверку товар уходит с хотя бы одним фото и подключённым Telegram: у аккаунта или у группового чата магазина.
- В магазине до 300 товаров, у товара до 8 фото. Товар только сдаётся, только продаётся или и то и другое.
- Удалённый магазином товар лежит в корзине 14 дней, заявки на него остаются с прежним названием.
- Выключенный или удалённый командой магазин открывает кабинет только для чтения (`shop_seller_inactive`). Название и адрес страницы меняет только команда.

- **Адреса:** `/shop-cabinet`, `/shop-cabinet?tab=requests`
- **Код:** `src/routes/shop-cabinet.tsx`, `src/components/shop/ShopCabinetPage.tsx`, `src/components/shop/cabinetSearch.ts`, `src/lib/shopCabinet.ts`, `src/components/admin/shop/ShopDialogs.tsx`, `src/components/account/ProfileHub.tsx`, `supabase/migrations/20261120100000_cc_shop_sellers.sql`, `supabase/migrations/20261120100100_cc_shop_sellers_storage.sql`, `supabase/migrations/20261127160000_cc_trash.sql`
- **Таблицы:** `shop_items`, `shop_sellers`, `shop_requests`, `trash`
- **Функции базы:** `seller_shop_overview`, `seller_save_shop_item`, `seller_submit_shop_item`, `seller_set_shop_item_active`, `seller_delete_shop_item`, `seller_save_shop_profile`, `seller_shop_requests`
- **Edge-функции:** `telegram-notify`
- **Приложения:** Родного экрана нет. Адрес `/shop-cabinet` в обоих приложениях записан как страница только на русском.
- **Подробно:** `docs/shop.md`, `docs/trash.md`
- **Тесты:** `e2e/shop-cabinet.spec.ts`, `supabase/tests/cc_shop_sellers_test.sql`

### Отзывы о магазинах

Турист ставит магазину от 1 до 5 звёзд после того, как вещь выдали. Отзыв появляется сразу, без проверки. Рейтинг есть у магазина, а не у вещи.

- Отзыв возможен по заявке со статусом done в течение 60 дней, один на заявку, свой магазин оценить нельзя.
- Текст не обязателен. Если он есть, в нём 20–2000 символов. Автор правит отзыв 7 дней.
- Магазин отвечает один раз, до 1000 символов.
- Любой вошедший жалуется на отзыв один раз: insult, spam, `off_topic` или other с комментарием.
- Команда скрывает или возвращает отзыв либо отклоняет жалобу. Скрытие закрывает новые жалобы на этот отзыв, показ их не трогает.
- Рейтинг `rating_avg` и `rating_count` считает триггер по опубликованным отзывам.

- **Адреса:** `/shop/sellers/$slug`, `/shop-cabinet?tab=reviews`, `/admin/shop?tab=reviews`
- **Код:** `src/components/shop/ShopReviews.tsx`, `src/components/admin/shop/ShopModeration.tsx`, `src/lib/shop.ts`, `supabase/migrations/20261120140000_cc_shop_reviews.sql`
- **Таблицы:** `shop_reviews`, `shop_review_reports`
- **Функции базы:** `submit_shop_review`, `update_shop_review`, `report_shop_review`, `seller_reply_shop_review`, `staff_shop_review_reports`, `staff_set_shop_review_hidden`, `staff_dismiss_shop_review_report`
- **Edge-функции:** `telegram-notify`
- **Приложения:** Родного экрана нет.
- **Подробно:** `docs/shop.md`
- **Тесты:** `e2e/shop-reviews.spec.ts`, `supabase/tests/cc_shop_reviews_test.sql`

### «Снаряжение» в админке

Страница `/admin/shop` для администраторов и модераторов с одинаковыми правами: заявки туристов, анкеты, проверка товаров, жалобы, товары, магазины и категории.

- Семь вкладок: requests, applications, moderation, reviews, items, sellers, categories. Счётчик в меню — `staff_shop_counts`.
- Команда может ответить на заявку вместо магазина и править любой товар. Товар, который завела команда, публикуется сразу.
- Решение по товару передаёт время, которое видел модератор: если магазин успел изменить товар, база отвечает `shop_item_changed`.
- Удалить магазин целиком можно с причиной 3–500 символов (`staff_delete_shop`). Открытые заявки сразу отклоняются, туристы и владелец получают сообщение.
- Удалённый магазин 14 дней лежит в корзине, вернуть его может только команда. Если были заявки, после стирания остаётся одно название.
- Блокировка аккаунта снимает магазин с витрины (`blocked_off`), разблокировка возвращает только такой магазин.

- **Адреса:** `/admin/shop`
- **Код:** `src/routes/admin.shop.tsx`, `src/components/admin/shop/ShopModeration.tsx`, `src/components/admin/shop/ShopDialogs.tsx`, `src/components/admin/shop/ShopRequestCards.tsx`, `supabase/migrations/20261129013000_cc_shop_delete.sql`, `supabase/migrations/20261201162000_cc_shop_restore_owner.sql`, `supabase/migrations/20261126200000_cc_shop_blocked_account.sql`
- **Таблицы:** `shop_sellers`, `shop_items`, `shop_requests`, `trash`, `storage_purge`
- **Функции базы:** `admin_shop_overview`, `admin_save_shop_seller`, `admin_save_shop_item`, `admin_save_shop_category`, `staff_shop_moderation`, `staff_review_shop_item`, `staff_delete_shop`, `trash_restore`
- **Edge-функции:** `telegram-notify`
- **Приложения:** Родного экрана нет.
- **Подробно:** `docs/shop.md`, `docs/trash.md`, `docs/moderators.md`
- **Тесты:** `e2e/shop.spec.ts`, `e2e/shop-delete.spec.ts`, `supabase/tests/cc_shop_delete_test.sql`, `supabase/tests/cc_shop_blocked_account_test.sql`

### Выключатели «Снаряжения»

Администратор прячет весь раздел одной кнопкой без выкладки. Команда отдельно выключает прокат у вещи, у магазина или на всём сайте.

- Раздел скрывает выключатель shop: `/admin/switches` или кнопка вверху `/admin/shop`, только администратор.
- Скрытый раздел показывает «Раздел «Снаряжение» временно закрыт», закрыт от поиска и не принимает заявки и анкеты. Команда видит его с пометкой.
- Кабинет магазина и вкладка «Снаряжение» у туриста при скрытом разделе работают.
- Прокат выключает `staff_set_shop_rent` с областью item, seller или site: администратор и модератор.
- При выключенном прокате цена и залог уходят в `rent_price_saved` и `rent_deposit_saved`, вещь только с прокатом пропадает с витрины и сама возвращается.
- Каждое переключение выключателей сайта пишется в журнал действий как site.flag.

- **Адреса:** `/admin/switches`, `/admin/shop`
- **Код:** `src/components/shop/ShopGate.tsx`, `src/lib/siteFlags.ts`, `src/components/admin/SiteSwitches.tsx`, `supabase/migrations/20261121100000_cc_shop_staff_only.sql`, `supabase/migrations/20261121180000_cc_site_switches.sql`, `supabase/migrations/20261126230000_cc_shop_closed_rules.sql`
- **Таблицы:** `site_flags`
- **Функции базы:** `get_site_flags`, `admin_set_site_flag`, `staff_set_shop_rent`
- **Флаг:** shop, shop_rent
- **Подробно:** `docs/shop.md`, `docs/flags.md`
- **Тесты:** `supabase/tests/cc_shop_staff_only_test.sql`, `supabase/tests/cc_shop_closed_rules_test.sql`, `e2e/shop.spec.ts`

## Жильё

### «Отели»

Жильё от гостиниц до мест под палатку. Гость ищет на свои даты, видит цену за всю поездку и оставляет заявку; платит на месте. Вторая сторона — [кабинет владельца](#отельный-бизнес), третья — [админка](#отели-в-админке) и [сообщения бота](android-telegram.md#telegram-отели). Готово всё, кроме приложений (О7); открыть раздел — [дело владельца](../hotels.md#как-открыть-раздел). Раздел встанет на место прежнего, который людям так и не открывали и который убран 22 декабря 2026. Что делать дальше и в каком порядке — в [плане](../hotels-plan.md).

- Флаг `hotels` выключен: гостю и владельцу функции отвечают `hotels_closed`, а команда работает и так — раздел можно наполнить до запуска. Ссылки, плитку, вкладку и полосу на главной прячет `useHotelsOn()`, сами страницы — `HotelsGate`.
- `/hotels`: даты, гости, вид, область и цена живут в адресе. С датами — только объекты, где хватает мест, и цена за всю поездку, без дат — «от … за ночь». «Показать ещё» открывает до 60 объектов: больше `get_hotels` за раз не отдаёт.
- `/hotels/<адрес>`: места с ценой и «осталось N», отзывы и заявка. Первым выбрано то же место, что предложил список: самое дешёвое из подходящих (`offeredUnit`). Не подходит — сказано почему: мест нет, мало, «минимум 3 ночи» или закрыто в эти месяцы (`stayProblem`). Примерное место — ссылка на карту Google с округлённой точкой: своей карты на сайте нет.
- Заявку заполняют и без входа: место, количество и комментарий ждут сутки в `localStorage` (письмо с подтверждением открывает новую вкладку), даты и гости — в адресе. Без подтверждённой почты вместо кнопки — просьба подтвердить.
- «Мои заявки» → «Отели» работает и при закрытом разделе: статус, отмена до дня заезда, отзыв после выезда и его правка 7 дней.
- На отзыв жалуются вошедший — на странице объекта, владелец — в кабинете (`HotelReviewReport`). Все фото места открываются на весь экран (`Lightbox`, как у тура).
- Владельцем становится любой человек по анкете (`hotel_applications`), профиль организатора не нужен. Владельца без аккаунта заводит команда и работает за него теми же функциями `host_*` с `p_host`; её действия пишутся в журнал.
- Выключенный командой владелец новых гостей не принимает, но заявки видит, отказывает и отменяет. То же — при закрытом разделе: гость не ждёт зря.
- Объект (`hotels`) проходит проверку. Правка текста или фото опубликованного остаётся на сайте и снова попадает модератору; цены, количество и календарь проверки не ждут.
- Свободно на ночь = количество − закрыто владельцем − принятые заявки. Новая заявка ночь не занимает.
- Принять заявку, закрыть места и изменить количество можно, только заблокировав строку `hotel_units`: так последнее место не продаётся дважды.
- Гость присылает сумму, которую видел. Не совпала с расчётом базы — `hotels_price_changed` с новой суммой.
- Адрес, WhatsApp и точную точку гость получает только в принятой заявке.
- Заявку без ответа в день заезда закрывает `hotels_expire()` — раз в час, с 8 утра. День считается по Бишкеку: `_hotel_today()`. Через сутки без ответа владельцу напоминает `hotels_remind()`.
- Ответ гость получает письмом (`booking_emails`), в Telegram и на телефон (`push_notifications`); владелец узнаёт о заявке письмом и в Telegram. Не может узнать — заявка достаётся команде.
- Восемь примеров (`is_sample`) с пометкой «Пример» и без заявок. Их владелец — «Примеры Tourricon»: выключить его — убрать все сразу.
- Категория type-hotels («Отели») есть в ряду видов туров: её плитка на главной ведёт в `/hotels`. Без флага плитки нет; в каталоге, форме тура и обоих приложениях категорию прячут по slug всегда.
- Тур в эту категорию не положить: триггер `tour_categories_not_hotels` отвечает `category_is_hotels`.
- В поиске раздел появляется, только когда флаг открыт всем: до этого noindex и нет карты сайта. Объект без перевода — только на русском (`langs`), примеры и списки с фильтрами не индексируются никогда.
- Код прежнего раздела — в истории: `git show a3498765:src/components/homes/host/HomeForm.tsx`, миграция — `supabase/migrations/20261207223000_cc_nomad_homes.sql`.
- Фото для примеров жилья остались в `public/demo/homes`, на них же смотрят тесты Android и учебные туры для снимков App Store (`ios/store/demo.sql`).
- В хранилище рабочей базы остался пустой бакет nomad-homes: удаляет его владелец в панели Supabase.

- **Адреса:** `/hotels`, `/hotels/$slug`, `/en/hotels…`, `/ky/hotels…`, `/account/bookings?tab=hotels`, `/sitemap-hotels.xml`
- **Код:** `src/lib/hotels.ts`, `src/lib/hotelDates.ts`, `src/lib/hotelsRoutes.ts`, `src/lib/hotelsSeo.ts`, `src/lib/hotelsCategory.ts`, `src/components/hotels/guest/HotelsPage.tsx`, `src/components/hotels/guest/HotelGuestPage.tsx`, `src/components/hotels/guest/HotelRequestForm.tsx`, `src/components/hotels/guest/MyHotelRequests.tsx`, `src/components/hotels/HotelReviewReport.tsx`, `src/components/home/HomeHotelsSection.tsx`, `src/components/home/hero/HeroCategoryStrip.tsx`, `src/routes/hotels.index.tsx`, `src/routes/hotels.$slug.tsx`, `supabase/migrations/20261222130000_cc_hotels_replace_homes.sql`, `supabase/migrations/20261223040000_cc_hotels.sql`, `supabase/migrations/20261223190000_cc_hotels_guest.sql`, `supabase/migrations/20261224100000_cc_hotels_answers.sql`, `supabase/migrations/20261224110000_cc_hotels_samples.sql`, `supabase/functions/_shared/stay-texts.ts`
- **Таблицы:** `hotel_hosts`, `hotel_applications`, `hotels`, `hotel_units`, `hotel_unit_prices`, `hotel_unit_blocks`, `hotel_requests`, `hotel_reviews`, `hotel_review_reports`, `categories`, `site_flags`
- **Функции базы:** `get_hotels`, `get_hotel`, `hotels_sitemap`, `hotel_unit_calendar`, `submit_hotel_request`, `my_hotel_requests`, `cancel_hotel_request`, `submit_hotel_review`, `submit_hotel_application`, `my_hotel_state`, `host_hotels`, `host_save_hotel`, `host_submit_hotel`, `host_save_hotel_unit`, `host_save_unit_price`, `host_unit_calendar`, `host_set_unit_blocks`, `host_hotel_requests`, `host_answer_hotel_request`, `staff_hotels`, `staff_review_hotel`, `staff_hotel_applications`, `staff_review_hotel_application`, `staff_save_hotel_host`, `staff_hotel_counts`, `hotels_expire`, `hotels_remind`, `_tour_categories_not_hotels`, `apply_category_order`
- **Флаг:** hotels
- **Приложения:** Родных экранов нет: `/hotels` открывается страницей сайта, заявки гостя — строкой «Остальные заявки» в «Моих заявках». Вид «Отели» спрятан в списках туров обоих приложений.
- **Подробно:** `docs/hotels.md`, `docs/hotels-plan.md`, `docs/flags.md`
- **Тесты:** `supabase/tests/cc_hotels_test.sql`, `supabase/tests/cc_hotels_race_test.sql`, `supabase/tests/cc_hotels_guest_test.sql`, `supabase/tests/cc_hotels_answers_test.sql`, `supabase/tests/cc_hotels_samples_test.sql`, `supabase/tests/cc_hotels_replace_homes_test.sql`, `e2e/hotels-guest.spec.ts`, `e2e/hotels-answers.spec.ts`, `e2e/hotels-category.spec.ts`

### «Отельный бизнес»

Сторона владельца «Отелей»: страница с анкетой `/hotel-business` на трёх языках и кабинет `/hotel-cabinet` на русском. Спрятано за флагом `hotels`, как и весь раздел.

- Анкета: имя для гостей, вид жилья, область, место, рассказ, WhatsApp и 1–5 фото. Документ не спрашивают, профиль организатора не нужен. После отказа видна причина, а в форме остаётся всё написанное.
- Пять вкладок: «Объекты», «Заявки», «Календарь», «Отзывы», «Профиль». Вкладка, фильтр, объект и шаг формы — в адресе, на них можно дать ссылку.
- Форма объекта — пять шагов: что это → где → места и цены → фото → правила. Новый объект становится черновиком после шага «Где»: места добавляют к уже сохранённому объекту. Уход с несохранёнными правками спрашивает подтверждение.
- Место (номер, кровать, юрта, дом, палатка, место под палатку) сохраняется своей кнопкой, особая цена на даты — сразу.
- Календарь пишет на каждой ночи «7 из 10». В режиме «Закрыть» нажатие закрывает ещё столько мест, сколько выбрано, в режиме «Открыть» — возвращает: каждая бронь по телефону занимает свои места. Места принятых заявок занимаются сами.
- Точка на карте — координаты или длинная ссылка из Google, 2ГИС или Яндекса; короткую ссылку форма не разберёт. Карты с меткой нет: точку проверяют по ссылке.
- Раздел закрыт флагом, а кабинет у человека есть: остаются только заявки, отказать и отменить можно, принять нельзя. Кабинет выключила команда: видно всё, менять можно только заявки.
- База без миграции выглядит как закрытый раздел. Сбой связи форму не закрывает: остаётся прежний ответ `my_hotel_state`, а если его ещё не было — кнопка «Повторить».
- Входы: строка в «Профиле» на телефоне и пункт в меню аккаунта на компьютере, оба со счётчиком новых заявок. Строка «Сдавать жильё» видна только в режиме организатора; путешественника в анкету ведёт блок «Сдаёте жильё?» внизу `/hotels`.
- Анкеты и объекты одобряет команда в [`/admin/hotels`](#отели-в-админке). Она же ведёт владельца без аккаунта: теми же формой и календарём.

- **Адреса:** `/hotel-business`, `/hotel-cabinet`, `/hotel-cabinet?tab=requests`
- **Код:** `src/routes/hotel-business.tsx`, `src/routes/hotel-cabinet.tsx`, `src/lib/hotelCabinet.ts`, `src/components/hotels/HotelBusinessPage.tsx`, `src/components/hotels/HotelsGate.tsx`, `src/components/hotels/cabinet/HotelCabinetPage.tsx`, `src/components/hotels/cabinet/HotelEditor.tsx`, `src/components/hotels/cabinet/HotelForm.tsx`, `src/components/hotels/cabinet/HotelCalendar.tsx`, `src/components/account/ProfileHub.tsx`
- **Таблицы:** `hotel_hosts`, `hotel_applications`, `hotels`, `hotel_units`, `hotel_unit_prices`, `hotel_unit_blocks`, `hotel_requests`, `hotel_reviews`
- **Функции базы:** `my_hotel_state`, `submit_hotel_application`, `host_save_hotel_host`, `host_hotels`, `host_hotel`, `host_save_hotel`, `host_submit_hotel`, `host_set_hotel_active`, `host_delete_hotel`, `host_save_hotel_unit`, `host_delete_hotel_unit`, `host_save_unit_price`, `host_delete_unit_price`, `host_unit_calendar`, `host_set_unit_blocks`, `host_hotel_requests`, `host_answer_hotel_request`, `host_hotel_reviews`, `host_reply_hotel_review`
- **Флаг:** hotels
- **Приложения:** Родных экранов нет, это страницы сайта. Адрес `/hotel-cabinet` в обоих приложениях записан как страница только на русском.
- **Подробно:** `docs/hotels.md`, `docs/i18n.md`
- **Тесты:** `e2e/hotels-host.spec.ts`, `e2e/hotels-cabinet.spec.ts`

### «Отели» в админке

Страница `/admin/hotels` для администраторов и модераторов с одинаковыми правами: анкеты, объекты на проверке, заявки гостей, жалобы на отзывы и владельцы. Работает и при выключенном флаге: раздел наполняют до открытия.

- Пять вкладок: «Анкеты», «Объекты», «Заявки гостей», «Жалобы», «Владельцы». Вкладка и фильтр — в адресе. Счётчик в меню и на вкладках — `staff_hotel_counts`; в нём только то, что ждёт команду.
- Правку опубликованного объекта команда принимает, а объект всё это время на сайте. Отказаться от правки — значит снять объект с сайта с причиной; «Снять с сайта» есть у любого опубликованного объекта.
- Решение по объекту передаёт время, которое видел модератор: если владелец успел изменить объект, база отвечает `hotels_changed`.
- Заявки гостей обычно решает владелец. Если владелец их не увидит (нет Telegram, аккаунт заблокирован, кабинет выключен), карточка говорит «Ответить должна команда», и только такие заявки попадают в счётчик.
- «Добавить владельца» — по @никнейму, почте или без аккаунта. Дальше открывается страница владельца `?host=<id>`: его объекты, форма и календарь из кабинета, но от имени команды (`p_host`). На сайт такой объект попадает тоже через проверку.
- Поле «Аккаунт» отправляют, только если его изменили: у аккаунта без никнейма и почты там показано имя, а по имени база никого не найдёт.
- Каждое решение и каждая правка за владельца — в журнале действий, группа «Отели» (`hotels.*`).

- **Адреса:** `/admin/hotels`, `/admin/hotels?tab=items`, `/admin/hotels?tab=requests`, `/admin/hotels?tab=reports`, `/admin/hotels?tab=hosts`
- **Код:** `src/routes/admin.hotels.tsx`, `src/components/admin/hotels/HotelsAdminPage.tsx`, `src/components/admin/hotels/HotelItemsTab.tsx`, `src/components/admin/hotels/HotelOwnerPage.tsx`, `src/components/admin/hotels/search.ts`, `src/components/admin/ModerationUi.tsx`, `src/lib/hotelsStaff.ts`
- **Таблицы:** `hotel_hosts`, `hotel_applications`, `hotels`, `hotel_requests`, `hotel_reviews`, `hotel_review_reports`, `admin_audit_log`
- **Функции базы:** `staff_hotel_counts`, `staff_hotel_applications`, `staff_review_hotel_application`, `staff_hotels`, `staff_review_hotel`, `staff_hotel_requests`, `host_answer_hotel_request`, `staff_hotel_review_reports`, `staff_set_hotel_review_hidden`, `staff_dismiss_hotel_review_report`, `staff_hotel_hosts`, `staff_save_hotel_host`
- **Edge-функции:** `telegram-notify`
- **Приложения:** Родного экрана нет.
- **Подробно:** `docs/hotels.md`, `docs/moderators.md`
- **Тесты:** `e2e/hotels-admin.spec.ts`, `e2e/admin-mobile.spec.ts`, `supabase/tests/cc_hotels_test.sql`

## eSIM и билеты

### eSIM Travel

Каталог пакетов eSIM от TransitPay на `/esim`. Покупатель оформляет заказ, платит Tourricon переводом или по QR банка и ставит eSIM по QR-коду в «Мои eSIM».

- Продажу открывает администратор (`esim_settings.sales_enabled`). До этого страница пишет «Страница в разработке», строки «Купить eSIM» в меню гостя и в «Профиле» скрыты.
- Пункт «Сервисы» в шапке на компьютере остаётся и при закрытой продаже, в нём одна ссылка на eSIM.
- Цены в долларах: цена TransitPay плюс наценка, вверх до цента. По умолчанию наценка 40 %.
- Заказ — только после входа, не больше трёх неоплаченных на человека. Скидка лиги записывается в заказ при создании.
- Данные установки приходят только покупателю по кнопке и не сохраняются в кеше браузера.
- Страницы `/esim` закрыты от поиска (noindex) и не входят в sitemap.
- Страница тура «Вокруг света» предлагает eSIM для стран маршрута, если они есть в каталоге и продажа открыта.

- **Адреса:** `/esim`, `/en/esim`, `/ky/esim`, `/account/esim`
- **Код:** `src/routes/esim.tsx`, `src/components/pages/ExtraPages.tsx`, `src/components/esim/EsimShop.tsx`, `src/components/esim/EsimGuide.tsx`, `src/components/account/pages/MyEsimsPage.tsx`, `src/lib/esim.ts`, `src/lib/esimContinents.ts`, `src/components/world/WorldDetails.tsx`
- **Таблицы:** `esim_packages`, `esim_orders`, `esim_settings`
- **Функции базы:** `esim_destinations`, `esim_packages_for`, `esim_create_order`, `esim_cancel_order`, `my_esim_orders`, `my_esim_league_discount`
- **Edge-функции:** `esim-orders`, `esim-installation`
- **Флаг:** esim_settings.sales_enabled
- **Приложения:** По плану eSIM в приложениях нет, родных экранов нет. Сайт не скрывает eSIM, когда страница открыта внутри приложения: такой проверки в коде нет.
- **Подробно:** `docs/extra.md`, `docs/xp.md`
- **Тесты:** `e2e/esim.spec.ts`, `e2e/extra.spec.ts`, `supabase/tests/cc_esim_test.sql`

### Выпуск eSIM

Функция esim-orders заказывает оплаченные eSIM в TransitPay, ждёт выпуска, шифрует данные установки и отправляет письма. Что значит каждый ответ, решает база.

- Статусы заказа: `awaiting_payment`, paid, sent, issued, `on_hold`, failed, refunded, cancelled.
- `client_request_id` задаётся при создании заказа и не меняется: повтор запроса не создаёт вторую eSIM.
- Функцию запускают страницы сайта не чаще раза в 10 секунд и `pg_cron` каждую минуту, если есть заказ или письмо.
- Ответ 401 или 403 останавливает все запросы к TransitPay до кнопки «Возобновить».
- Данные установки хранятся только зашифрованными. Ключ `ESIM_DATA_KEY` лежит в секретах функций: без него старые QR-коды не открыть.
- Письма идут через Resend из очереди `esim_emails`, кодов установки в них нет.

- **Код:** `supabase/functions/esim-orders/index.ts`, `supabase/functions/esim-orders/templates.ts`, `supabase/functions/esim-installation/index.ts`, `supabase/functions/_shared/transitpay.ts`, `supabase/functions/_shared/esim-crypto.ts`, `drizzle/migrations/0020_cc_esim.sql`, `drizzle/migrations/0022_cc_esim_functions.sql`, `supabase/migrations/20261129180000_cc_worker_schedule.sql`
- **Таблицы:** `esim_orders`, `esim_installations`, `esim_emails`, `esim_settings`
- **Функции базы:** `esim_claim_orders`, `esim_order_event`, `esim_worker_ping`, `esim_worker_kick`, `my_esim_installation`, `esim_pause`
- **Edge-функции:** `esim-orders`, `esim-installation`
- **Подробно:** `docs/extra.md`, `docs/deploy.md`
- **Тесты:** `e2e/esim-worker.spec.ts`, `supabase/tests/cc_esim_test.sql`, `supabase/tests/cc_worker_schedule_test.sql`

### eSIM в админке

Администратор вручную отмечает оплату и возврат денег, следит за балансом TransitPay и открывает продажу. Модераторам раздел закрыт.

- Кнопка «Оплачено» сразу отправляет заказ в TransitPay.
- Продажу нельзя открыть без текста «Как оплатить».
- Настройки: наценка, порог баланса, адреса для писем, текст оплаты на трёх языках, QR банка, видео установки.
- Видео установки — файл MP4 до 15 МБ или ссылка на YouTube.
- Возврат денег делает человек, сайт только запоминает отметку.
- Все действия пишутся в журнал как `esim.*`.

- **Адреса:** `/admin/esim`
- **Код:** `src/routes/admin.esim.tsx`, `src/components/admin/esim/EsimAdmin.tsx`, `src/lib/esim.ts`, `drizzle/migrations/0022_cc_esim_functions.sql`, `drizzle/migrations/0023_cc_esim_video.sql`
- **Таблицы:** `esim_orders`, `esim_settings`
- **Функции базы:** `admin_esim_overview`, `admin_esim_orders`, `admin_esim_mark_paid`, `admin_esim_resend`, `admin_esim_cancel`, `admin_esim_mark_refunded`, `admin_esim_save_settings`, `admin_esim_resume`
- **Edge-функции:** `esim-orders`
- **Приложения:** Родного экрана нет.
- **Подробно:** `docs/extra.md`
- **Тесты:** `e2e/esim.spec.ts`, `supabase/tests/cc_esim_test.sql`

### Buy Tickets

Покупка билетов не сделана. Есть только страница с заголовком и словами «Страница в разработке».

- Ссылок на страницу на сайте нет, она открывается только по адресу.
- Страница закрыта от поиска (noindex).
- Таблиц и функций базы для билетов нет. Билет с QR-кодом для участника тура — другая вещь, к этой странице он не относится.

- **Адреса:** `/tickets`, `/en/tickets`, `/ky/tickets`
- **Код:** `src/routes/tickets.tsx`, `src/routes/en.tickets.tsx`, `src/routes/ky.tickets.tsx`, `src/components/pages/ExtraPages.tsx`, `src/lib/pageSeo.ts`
- **Приложения:** Отсутствует.
- **Подробно:** `docs/extra.md`
- **Тесты:** `e2e/extra.spec.ts`

## Партнёры, уроки, статьи

### Партнёры

Логотипы партнёров едут лентой на главной под первым экраном. У каждого партнёра есть страница с описанием и ссылками. Списком управляет администратор.

- Партнёр — это запись с логотипом, а не аккаунт: кабинета у партнёра нет.
- Таблицу partners гость читает напрямую, видны только показанные (`is_active`). Пишут только функции администратора.
- Выделение: brand — рамка и подпись «Партнёр Tourricon», gold — подпись «Реклама», платное место.
- Нет партнёров — ленты на главной нет. Последняя карточка ленты — «Стать партнёром».
- Сайт, Instagram и Telegram проверяет сама таблица.
- Шесть вымышленных партнёров с адресами demo-… закрыты от поиска.

- **Адреса:** `/partners`, `/partners/$slug`, `/admin/partners`
- **Код:** `src/lib/partners.ts`, `src/components/partners/PartnersRow.tsx`, `src/components/partners/PartnersPage.tsx`, `src/components/partners/PartnerPage.tsx`, `src/components/partners/PartnerPicture.tsx`, `src/routes/admin.partners.tsx`, `src/components/admin/partners/PartnerDialog.tsx`, `drizzle/migrations/0016_cc_partners.sql`
- **Таблицы:** `partners`
- **Функции базы:** `admin_save_partner`, `admin_delete_partner`, `admin_reorder_partners`
- **Приложения:** Родного экрана нет.
- **Подробно:** `docs/partners.md`
- **Тесты:** `e2e/partners.spec.ts`, `supabase/tests/cc_partners_test.sql`, `supabase/tests/cc_partner_highlight_test.sql`

### «Сотрудничество»

Компания отправляет заявку на партнёрство с файлами. Администраторы и модераторы разбирают заявки в админке и отвечают письмом из своей почты.

- Формат: placement, ad, tours, services, other. Отправка только после входа, до 3 заявок в сутки, до 5 файлов по 10 МБ.
- Статусы: new, `in_progress`, accepted, declined, spam. Отправителю спам виден как «Отклонена».
- Принятая заявка партнёра не создаёт: администратор добавляет его отдельно.
- Файлы лежат в закрытом бакете partner-requests. Этот бакет создают руками, миграция его не создаёт.
- О новой заявке команде не приходит ни письмо, ни Telegram: виден только счётчик в меню.
- Если аккаунт удалён, заявка и её файлы стираются вместе с ним.

- **Адреса:** `/partnership`, `/en/partnership`, `/ky/partnership`, `/admin/partner-requests`
- **Код:** `src/components/partners/PartnershipPage.tsx`, `src/components/partners/BecomePartnerCard.tsx`, `src/lib/partnerRequests.ts`, `src/routes/partnership.tsx`, `src/routes/admin.partner-requests.tsx`, `supabase/migrations/20261112120000_cc_partner_requests.sql`, `supabase/migrations/20270102120000_cc_health_small.sql`
- **Таблицы:** `partner_requests`
- **Функции базы:** `submit_partner_request`, `my_partner_requests`, `staff_partner_requests`, `staff_partner_requests_new`, `staff_set_partner_request`
- **Приложения:** Родного экрана нет.
- **Подробно:** `docs/partners.md`
- **Тесты:** `e2e/partnership.spec.ts`, `supabase/tests/cc_partner_requests_test.sql`

### Видеоуроки

Шестнадцать коротких вертикальных уроков: девять туристам и семь организаторам. Тексты уроков лежат в базе, видео загружает администратор. Урок без видео показан как «Скоро».

- Гость читает `tutorial_videos` напрямую, видны показанные уроки. Пишет только администратор через функции.
- Видео — MP4 до 15 МБ или ссылка на YouTube. Если есть оба, играет файл.
- Ролики снимает скрипт на локальном стенде: `scripts/tutorials/<якорь>.mjs`. На рабочем сайте снимать нельзя.
- Папка с готовыми роликами tutorial-videos/ в репозиторий не входит, файлы загружают в админке руками. Загружены ли они, по репозиторию не видно.
- У каждого урока есть якорь: `/tutorials`#send-request.
- Уроков про eSIM и магазин нет: план оставляет их на потом.

- **Адреса:** `/tutorials`, `/en/tutorials`, `/ky/tutorials`, `/admin/tutorials`
- **Код:** `src/components/tutorials/TutorialsPage.tsx`, `src/lib/tutorials.ts`, `src/routes/tutorials.tsx`, `src/routes/admin.tutorials.tsx`, `src/components/admin/tutorials/TutorialDialog.tsx`, `supabase/migrations/20261202120000_cc_tutorials_v2.sql`, `scripts/tutorials/lib.mjs`, `scripts/tutorials/README.md`
- **Таблицы:** `tutorial_videos`
- **Функции базы:** `admin_save_tutorial`, `admin_delete_tutorial`, `admin_reorder_tutorials`
- **Приложения:** На iPhone — строка в «Настройки» → «На сайте», открывает страницу сайта внутри приложения. На Android такой строки не найдено.
- **Подробно:** `docs/tutorials.md`, `docs/tutorials-videos-plan.md`
- **Тесты:** `e2e/tutorials.spec.ts`, `supabase/tests/cc_tutorials_test.sql`

### Статьи «В походе»

Короткие статьи об одежде, снаряжении, безопасности, здоровье и советы. Администратор пишет их блоками на трёх языках. Приложения показывают их без сети, страница сайта закрыта флагом.

- Разделы: clothing, gear, safety, health, tips.
- Статью о безопасности или здоровье нельзя опубликовать без имени проверившего. Это держит сама таблица.
- Флаг `hike_guides` закрывает только страницу `/guides`. Опубликованные статьи приложения получают и при выключенном флаге.
- Таблица закрыта, все читают через `get_hike_guides`. `p_since` отдаёт только изменения, ids — список всех опубликованных сейчас.
- Текст — JSON из блоков heading, paragraph, steps, list, warning.
- В миграции четыре скрытых образца без советов. Есть ли настоящие статьи, по репозиторию не видно.

- **Адреса:** `/guides`, `/en/guides`, `/ky/guides`, `/admin/hike-guides`
- **Код:** `src/lib/hikeGuides.ts`, `src/lib/hikeGuidesPage.ts`, `src/components/guides/GuidesPage.tsx`, `src/components/guides/GuideBody.tsx`, `src/routes/admin.hike-guides.tsx`, `src/components/admin/hikeGuides/GuideDialog.tsx`, `supabase/migrations/20261217120000_cc_hike_guides.sql`
- **Таблицы:** `hike_guides`
- **Функции базы:** `get_hike_guides`, `admin_hike_guides`, `admin_save_hike_guide`, `admin_publish_hike_guide`, `admin_reorder_hike_guides`, `admin_delete_hike_guide`
- **Флаг:** hike_guides
- **Приложения:** Родной экран на iOS (`ios/Tourricon/Features/Hike/HikeGuides.swift`) и на Android (`HikeArticles.kt`): статьи хранятся в телефоне и читаются без сети.
- **Подробно:** `docs/hike-guides.md`, `docs/ios-native-plan.md`
- **Тесты:** `e2e/hike-guides.spec.ts`, `supabase/tests/cc_hike_guides_test.sql`, `ios/TourriconTests/Hike/HikeGuidesTests.swift`

## По шагам

### Магазин: от анкеты до отзыва

1. Человек входит и открывает `/shop/sell`. ShopSellPage загружает документ в бакет shop-documents и вызывает `submit_shop_seller_application`.
2. Триггер `shop_applications_open` отказывает, если раздел скрыт. Триггер `shop_application_new_notify` ставит сообщение команде в `telegram_shop_notifications`.
3. Команда в `/admin/shop`, вкладка applications, решает через `staff_review_shop_application`. Одобрение создаёт строку в `shop_sellers`.
4. Магазин в `/shop-cabinet` сохраняет товар (`seller_save_shop_item`) и отправляет на проверку (`seller_submit_shop_item`): нужны фото и Telegram.
5. Команда решает через `staff_review_shop_item`, товар становится published и `is_active`.
6. Турист на странице вещи отправляет `submit_shop_request`. Сообщение получают магазин и администраторы.
7. Магазин отвечает через `seller_set_shop_request_status`, общее правило переходов — `shop_request_move`. После «Подтвердить» он ставит «Выдано» (done).
8. Турист 60 дней может оставить отзыв (`submit_shop_review`), триггер `shop_reviews_recalc` пересчитывает рейтинг магазина.

### Правка опубликованного товара

1. Товар: `seller_save_shop_item` сразу пишет цены и количество, а тексты, фото и категорию кладёт в `pending_edit`.
2. Товар: сайт показывает прежнюю версию, команда видит «было / стало» и решает. Отказ оставляет товар на сайте.

### Удаление магазина командой

1. Команда нажимает «Удалить» и пишет причину, вызывается `staff_delete_shop`.
2. В trash появляется строка вида shop, у магазина заполняется `deleted_at`, триггер `shop_sellers_deleted_hidden` выключает показ.
3. Все заявки new и accepted переходят в rejected с готовым текстом, туристы и владелец получают Telegram.
4. 14 дней магазин можно вернуть через `trash_restore`. Функция смотрит, активен ли аккаунт владельца сейчас.
5. `trash_daily` за 2 дня предупреждает владельца, в срок `_trash_purge` стирает товары, отзывы и файлы. Если были заявки, остаётся одно название.

### Покупка eSIM

1. Покупатель на `/esim` выбирает страну и пакет, `esim_create_order` создаёт заказ `awaiting_payment`.
2. Он платит переводом или по QR банка по тексту из настроек.
3. Администратор в `/admin/esim` нажимает «Оплачено» (`admin_esim_mark_paid`) и запускает esim-orders.
4. esim-orders проверяет пакет, отправляет заказ в TransitPay и опрашивает его с растущими паузами. Решение по ответу принимает `esim_order_event`.
5. При Issued данные шифруются и сохраняются в `esim_installations`, покупателю уходит письмо без кодов.
6. Покупатель в «Мои eSIM» нажимает «Показать QR-код», функция esim-installation расшифровывает данные только для него.

### Заявка партнёра

1. Человек открывает `/partnership` из карточки в ленте, со страницы `/partners` или из подвала.
2. После входа файлы загружаются в закрытый бакет partner-requests, `submit_partner_request` проверяет поля и лимит 3 заявки в сутки.
3. Счётчик новых заявок появляется в меню админки.
4. Команда в `/admin/partner-requests` открывает файлы, отвечает из своей почты, меняет статус и заметку (`staff_set_partner_request`).
5. Партнёра в ленту администратор добавляет отдельно в `/admin/partners`.

### Статья «В походе» до телефона

1. Администратор собирает статью из блоков в `/admin/hike-guides`, `admin_save_hike_guide` чистит и проверяет блоки.
2. Публикация требует русский текст, а для безопасности и здоровья — имя проверившего.
3. Приложение вызывает `get_hike_guides` с языком и прошлой версией `p_since`.
4. Приложение записывает изменённые статьи, убирает те, которых нет в ids, и показывает их без сети.
5. Сайт показывает те же статьи на `/guides`, когда открыт флаг `hike_guides`.

## На чём легко ошибиться

- Сообщение магазину не создаётся совсем, если Telegram не подключён или человек выключил уведомления о заявках (`notify_bookings`). Другого канала, письма или push, у этих заявок нет. Проверено: `shop_chat_of` и `shop_account_notify` в `20261119180000_cc_shop.sql` и `20261120100000_cc_shop_sellers.sql`.
- Новый флаг требует заново записать весь список `site_flags_key_check` из последней миграции, сейчас это `20261222130000_cc_hotels_replace_homes.sql`. Старый список сотрёт чужие ключи. Проверено: `docs/flags.md`, `20261222130000_cc_hotels_replace_homes.sql`.
- `site_media_in_use()` переписывают целиком при каждом новом виде файлов в site-media. Последняя версия — в `20261217120000_cc_hike_guides.sql`. Если потерять ветку, админка сможет удалить нужный файл партнёра или урока.
- `delete_own_account()` переписывают целиком при каждом новом виде заявок. Последняя версия — в `20270101120000_cc_account_erasure.sql`; личное из заявок стирает `_profiles_forget_requests()` оттуда же.
- Адрес на demo- закреплён за примерами магазинов, это держит триггер. Проверено: `20261126230000_cc_shop_closed_rules.sql`.
- Функции магазина переопределялись в нескольких миграциях. Менять нужно последнюю версию: `trash_restore` и `staff_delete_shop` — в `20261201162000_cc_shop_restore_owner.sql`, `shop_request_json` — в `20261129013000_cc_shop_delete.sql`, `seller_delete_shop_item` — в `20261127160000_cc_trash.sql`, `shop_my_seller` — в `20261127130000_cc_shop_applications_open.sql`.
- Вещь с выключенным прокатом хранит цену в `rent_price_saved`, а `rent_price_day` пуст. Код, который читает только `rent_price_day`, примет её за вещь без проката. Любой новый текст со словом «прокат» нужен и в варианте без него. Проверено: `20261121100000_cc_shop_staff_only.sql`, `docs/shop.md`.
- Заявка на прокат не проверяет остаток и пересечение дат: магазин следит за этим сам. Проверено: `submit_shop_request` в `20261119180000_cc_shop.sql`.
- `ESIM_DATA_KEY` нельзя менять или терять после первой выданной eSIM: старые QR-коды не откроются. Проверено: `supabase/functions/_shared/esim-crypto.ts`, `docs/extra.md`.
- `client_request_id` заказа eSIM нельзя менять: его защищает триггер `esim_orders_guard`. Новый идентификатор при повторе мог бы купить вторую eSIM. Проверено: `drizzle/migrations/0020_cc_esim.sql`.
- Бакет partner-requests миграция не создаёт. Без него заявка уходит, а файлы не загружаются. Проверено: `supabase/migrations/20261112120000_cc_partner_requests.sql`, `docs/partners.md`.
- Приложение должно пропускать блок статьи с незнакомым type, а не падать. Иначе новый вид блока сломает старые версии. Проверено: `ios/Tourricon/Features/Hike/HikeGuides.swift`, `docs/hike-guides.md`.
