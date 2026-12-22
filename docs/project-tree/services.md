# Сервисы вокруг поездки

«Снаряжение», жильё, eSIM, партнёры, видеоуроки и статьи. Раздел жилья «Дом кочевника» заменят «Отели»: [план](../hotels-plan.md).

Часть [дерева проекта](../project-tree.md). Проверено по коду 22 декабря 2026.

## Прокат и продажа вещей

### «Снаряжение»

Витрина местных магазинов и прокатов: турист находит палатку или спальник и оставляет заявку, магазин подтверждает её и выдаёт вещь. Склада у Tourricon нет, деньги через сайт не идут: турист платит в магазине. В коде раздел ещё называется «Всё для туристов».

- Раздел виден, когда в сборке `VITE_SHOP`="on" (это записано в .env) и выключатель shop в таблице `site_flags` включён. Значение выключателя на рабочем сайте по репозиторию не видно.
- Входы: ссылка «Снаряжение» в шапке, строка в меню гостя, строка в «Профиле» путешественника, подвал, плитка в ряду видов туров на главной, блок под отзывами на главной, ссылка после видов туров в каталоге.
- На сайте видна только вещь со статусом published и `is_active` у активного магазина в активной категории.
- Город магазина — свободный текст, а не регион из справочника. Категорий двенадцать, они лежат в таблице `shop_categories`, их меняет команда; «Разное» (адрес other) всегда последняя.
- WhatsApp магазина открыт всем. Телефон магазина и чат Telegram видит только команда.
- Пробные магазины узнают по адресу demo-… и столбцу `is_sample`: пометка «Пример», заявку не принимает и база (`shop_sample`), страницы закрыты от поиска.
- Страница вещи на английском и кыргызском закрыта от поиска, если у вещи нет перевода названия. Просмотры, заявки и нажатия WhatsApp считает `track_shop` в `shop_daily_stats`.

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
- **Приложения:** На iPhone заявки в магазины открываются строкой «Остальные заявки» внизу родных «Моих заявок»: это страница сайта. На Android отдельной строки нет, адрес открывается как страница сайта.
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
- **Код:** `src/routes/shop-cabinet.tsx`, `src/components/shop/ShopCabinetPage.tsx`, `src/lib/shopCabinet.ts`, `src/components/admin/shop/ShopDialogs.tsx`, `src/components/account/ProfileHub.tsx`, `supabase/migrations/20261120100000_cc_shop_sellers.sql`, `supabase/migrations/20261120100100_cc_shop_sellers_storage.sql`, `supabase/migrations/20261127160000_cc_trash.sql`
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
- Команда скрывает или возвращает отзыв либо отклоняет жалобу. Скрытие и показ закрывают новые жалобы на этот отзыв.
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

### «Дом кочевника»

Раздел жилья: юрты, юрточные лагеря, гостевые и сельские дома, домики. Гость выбирает даты и оставляет заявку, платит хозяину на месте. Владелец решил убрать это название и сделать на месте раздела отели; в коде раздел пока прежний.

- Раздел закрыт флагом `nomad_homes`, в миграции он стоит в off. Значение на рабочем сайте по репозиторию не видно.
- Цена — за ночь за всё жильё, до `max_guests` гостей. Отдельных номеров, мест и нескольких одинаковых единиц в базе нет.
- Вид — один из пяти: yurt, `yurt_camp`, `guest_house`, `village_house`, cabin. Гостиницы и места под палатку среди них нет.
- Фильтры списка: регион, гости, цена, вид. Фильтра по датам нет: занятость видна только на странице дома.
- Точный адрес и WhatsApp хозяина гость видит только после принятой заявки. На странице — регион, место и точка из справочника.
- Главная показывает полосу до 12 домов, плитка в ряду видов туров ведёт в раздел, в каталоге туров есть ссылка. В шапке на компьютере ссылки на раздел нет, есть в меню гостя на телефоне и в подвале.
- Шесть домов-примеров (`is_sample`, адрес demo-…) стоят последними и заявок не принимают. Они появляются, только если есть демо-организаторы и область связана с регионом.

- **Адреса:** `/nomad-homes`, `/nomad-homes/$slug`, `/en/nomad-homes…`, `/ky/nomad-homes…`, `/sitemap-nomad-homes.xml`
- **Код:** `src/lib/nomadHomes.ts`, `src/lib/homes.ts`, `src/lib/homesSeo.ts`, `src/lib/homesCategory.ts`, `src/components/homes/NomadHomesPage.tsx`, `src/components/homes/NomadHomePage.tsx`, `src/components/home/HomeNomadHomesSection.tsx`, `supabase/migrations/20261207223000_cc_nomad_homes.sql`
- **Таблицы:** `nomad_homes`, `nomad_home_busy`
- **Функции базы:** `get_nomad_homes`, `get_nomad_home`, `_homes_on`, `_home_visible`, `_home_card`
- **Флаг:** nomad_homes
- **Приложения:** Родных экранов нет ни на iOS, ни на Android. Страница сайта может открыться внутри приложения по ссылке.
- **Подробно:** `docs/nomad-homes.md`, `docs/flags.md`
- **Тесты:** `e2e/nomad-homes-guest.spec.ts`, `supabase/tests/cc_nomad_homes_test.sql`, `supabase/tests/cc_nomad_homes_demo_test.sql`

### Заявка на проживание

Гость с подтверждённой почтой выбирает ночи в календаре и отправляет заявку. Хозяин принимает её или отказывает с причиной. После принятия гость получает адрес и контакты.

- Статусы: new → accepted или rejected; отмена — cancelled, поле `cancelled_by` хранит host или guest.
- Заезд от завтра до года вперёд, 1–30 ночей и не меньше минимума дома, все ночи в месяцах сезона, гостей не больше предела дома.
- Ночи занимают только отметки хозяина и принятые заявки. Новые заявки на одни даты могут прийти от разных людей.
- При принятии база проверяет ночи ещё раз и отвечает `homes_dates_busy`, если дом уже занят.
- Гость отменяет новую заявку или принятую до дня заезда. Хозяин отменяет принятую с причиной, пока гость не выехал.
- Одна новая заявка на дом от человека, до 10 заявок в сутки. На свой дом и на пример заявку не оставить.
- О заявке в Telegram узнаёт только хозяин, администраторам она не приходит. Писем и push нет.

- **Адреса:** `/nomad-homes/$slug`, `/account/bookings?tab=homes`, `/organizer/bookings?tab=homes`
- **Код:** `src/components/homes/HomeRequestForm.tsx`, `src/components/homes/MyHomeRequests.tsx`, `src/components/homes/host/HostHomeRequests.tsx`, `src/lib/nomadHomes.ts`, `supabase/functions/telegram-notify/homes.ts`, `supabase/migrations/20261207223000_cc_nomad_homes.sql`
- **Таблицы:** `nomad_home_requests`, `nomad_home_busy`, `telegram_shop_notifications`
- **Функции базы:** `submit_home_request`, `my_home_requests`, `cancel_home_request`, `host_home_requests`, `host_answer_home_request`, `_home_dates_free`
- **Edge-функции:** `telegram-notify`
- **Флаг:** nomad_homes
- **Приложения:** На iPhone — строка «Остальные заявки» в «Моих заявках», она открывает страницу сайта. На Android отдельной строки нет.
- **Подробно:** `docs/nomad-homes.md`, `docs/account-deletion.md`
- **Тесты:** `e2e/nomad-homes-guest.spec.ts`, `e2e/nomad-homes-host.spec.ts`, `supabase/tests/cc_nomad_homes_test.sql`

### Стать хозяином

Хозяином может стать только организатор, чью заявку одобрила команда. Вместо документа он прикладывает фото места.

- Заявка: регион, место 2–120 символов, рассказ 20–1000 символов, WhatsApp, 1–5 фото.
- Без профиля организатора база отвечает `homes_organizer_only`.
- Одна открытая заявка на аккаунт, не больше трёх за сутки. После отказа можно подать снова.
- Хозяин — это организатор, у которого есть одобренная заявка (`_home_host_org`). Отдельной роли или записи хозяина нет.
- Отозвать одобрение нечем: рассмотреть можно только новую заявку.
- О новой заявке в Telegram узнают администраторы и модераторы, о решении — заявитель.

- **Адреса:** `/organizer/homes/apply`
- **Код:** `src/components/homes/host/HostApplicationPage.tsx`, `src/components/homes/host/HostHomesGate.tsx`, `src/lib/homes.ts`, `src/routes/organizer._cabinet.homes.apply.tsx`, `supabase/migrations/20261207223000_cc_nomad_homes.sql`
- **Таблицы:** `nomad_home_applications`
- **Функции базы:** `submit_home_host_application`, `my_home_host_application`, `staff_home_host_applications`, `staff_review_home_host_application`
- **Edge-функции:** `telegram-notify`
- **Флаг:** nomad_homes
- **Приложения:** Родного экрана нет.
- **Подробно:** `docs/nomad-homes.md`
- **Тесты:** `e2e/nomad-homes-host.spec.ts`, `supabase/tests/cc_nomad_homes_test.sql`

### Кабинет хозяина

Часть кабинета организатора: список домов, форма дома, календарь занятых ночей, вкладки «Дома» в «Заявках» и «Отзывах». Всё только на русском.

- Статусы дома: draft → pending → published или rejected. Показ `is_active` хозяин меняет только у опубликованного дома.
- На проверку дом уходит с 3 фото, описанием от 50 символов и подключённым Telegram. До 12 фото у дома и до 20 домов у организатора.
- Правки текстов, фото, вида, места и правил опубликованного дома сайт показывает сразу, а дом получает метку `edited_after_review`. Отказ в правках снимает весь дом с сайта.
- Цена, гости, комнаты, удобства, адрес, WhatsApp, время и сезон меняются без проверки.
- Удалить можно только дом, на который не было ни одной заявки. Корзины нет, дом с заявками скрывают.
- Название и описание есть на трёх языках. Место, адрес и правила — в одном поле без переводов.
- При выключенном флаге все страницы и функции хозяина закрыты, в том числе ответы на старые заявки.

- **Адреса:** `/organizer/homes`, `/organizer/homes/new`, `/organizer/homes/$homeId/edit`, `/organizer/homes/$homeId/calendar`, `/organizer/bookings?tab=homes`, `/organizer/reviews?tab=homes`
- **Код:** `src/components/homes/host/HostHomesPage.tsx`, `src/components/homes/host/HomeForm.tsx`, `src/components/homes/host/HomePhotosField.tsx`, `src/components/homes/host/HomeCalendar.tsx`, `src/components/homes/host/CabinetHomesTabs.tsx`, `src/routes/organizer._cabinet.tsx`, `src/lib/homes.ts`, `supabase/migrations/20261207223000_cc_nomad_homes.sql`
- **Таблицы:** `nomad_homes`, `nomad_home_busy`, `nomad_home_requests`
- **Функции базы:** `host_homes`, `host_home`, `host_save_home`, `host_submit_home`, `host_set_home_active`, `host_delete_home`, `host_set_home_busy`
- **Edge-функции:** `telegram-notify`
- **Флаг:** nomad_homes
- **Приложения:** Родной кабинет организатора в приложениях домов не показывает.
- **Подробно:** `docs/nomad-homes.md`
- **Тесты:** `e2e/nomad-homes-host.spec.ts`, `supabase/tests/cc_nomad_homes_test.sql`

### Отзывы о домах

Гость оценивает дом по принятой заявке после дня выезда. Отзыв появляется сразу. Рейтинг есть у дома, а не у хозяина.

- Один отзыв на заявку, 60 дней после выезда, оценка 1–5. Текст не обязателен, иначе 20–2000 символов.
- Отметки «гость приехал» нет: достаточно принятой заявки и наступившего дня выезда.
- Автор правит отзыв 7 дней, хозяин отвечает один раз до 1000 символов.
- Жалобы устроены как у магазина: четыре причины, одна жалоба от человека на отзыв.
- Страница дома получает до 50 последних отзывов и показывает по пять.
- Отзывы лежат в своих таблицах. Общего кода базы с отзывами магазина и туров нет.

- **Адреса:** `/nomad-homes/$slug`, `/account/bookings?tab=homes`, `/organizer/reviews?tab=homes`
- **Код:** `src/components/homes/HomeReviews.tsx`, `src/components/homes/host/HostHomeReviews.tsx`, `src/lib/nomadHomes.ts`, `src/components/admin/homes/HomesModeration.tsx`, `supabase/migrations/20261207223000_cc_nomad_homes.sql`
- **Таблицы:** `nomad_home_reviews`, `nomad_home_review_reports`
- **Функции базы:** `submit_home_review`, `update_home_review`, `report_home_review`, `host_home_reviews`, `host_reply_home_review`, `staff_home_review_reports`, `staff_set_home_review_hidden`, `staff_dismiss_home_review_report`
- **Edge-функции:** `telegram-notify`
- **Флаг:** nomad_homes
- **Приложения:** Родного экрана нет.
- **Подробно:** `docs/nomad-homes.md`
- **Тесты:** `e2e/nomad-homes-guest.spec.ts`, `supabase/tests/cc_nomad_homes_test.sql`

### Модерация домов

Страница для администраторов и модераторов: заявки хозяев, дома на проверке, заявки гостей и жалобы на отзывы. Модерация работает и при выключенном флаге.

- Четыре вкладки: applications, homes, requests, reviews.
- Пункт меню виден, пока флаг не off или что-то ждёт решения. Счётчик — `staff_home_counts`.
- Заявки гостей команда только смотрит, ответить за хозяина она не может.
- Команда не может создать или изменить дом и удалить его. Для этого функций нет.
- База умеет снять опубликованный дом с сайта (`staff_review_home` с отказом), но кнопка есть только у домов на проверке и с непроверенными правками.
- Хозяин изменил дом во время проверки — база отвечает `homes_home_changed`.
- О новом доме на проверке команде в Telegram не сообщают, виден только счётчик.

- **Адреса:** `/admin/homes`
- **Код:** `src/routes/admin.homes.tsx`, `src/components/admin/homes/HomesModeration.tsx`, `src/components/admin/shop/ShopModeration.tsx`, `src/lib/homesStaff.ts`, `src/components/admin/AdminNav.tsx`, `src/lib/staff.ts`
- **Таблицы:** `nomad_home_applications`, `nomad_homes`, `nomad_home_requests`, `nomad_home_review_reports`
- **Функции базы:** `staff_homes`, `staff_review_home`, `staff_home_requests`, `staff_home_counts`, `staff_review_home_host_application`
- **Edge-функции:** `telegram-notify`
- **Флаг:** nomad_homes
- **Приложения:** Родного экрана нет.
- **Подробно:** `docs/nomad-homes.md`
- **Тесты:** `e2e/nomad-homes-guest.spec.ts`, `supabase/tests/cc_nomad_homes_test.sql`

### Магазин и дома рядом

Два раздела похожи: заявка на участие, проверка командой, заявки без оплаты, отзывы, Telegram. Правила у них разные, и при переходе к отелям по каждому нужно решение.

- Кто может: магазин — любой вошедший с документом, есть отдельная запись магазина. Дом — только организатор с одобренной заявкой, записи хозяина нет.
- Правки опубликованного: у товара ждут проверки отдельно и не видны гостям. У дома видны сразу, отказ снимает весь дом.
- Команда: в магазине она заводит магазины и товары, отвечает на заявки и удаляет магазин в корзину. У домов она одобряет, отклоняет и смотрит заявки.
- Количество: у вещи есть количество, но занятость не проверяется. Дом — одна единица, и одна принятая заявка закрывает его целиком на эти ночи.
- Конец заявки: у магазина статус done («Выдано») открывает отзыв. У домов такого статуса нет, отзыв открывает день выезда.
- Контакты: WhatsApp магазина открыт всем. WhatsApp и адрес дома видны после принятой заявки.
- Выключение: у магазина простой выключатель, кабинет продолжает работать. У домов флаг выкатки, при off закрыт и кабинет хозяина.

- **Код:** `supabase/migrations/20261120100000_cc_shop_sellers.sql`, `supabase/migrations/20261207223000_cc_nomad_homes.sql`, `supabase/migrations/20261129013000_cc_shop_delete.sql`, `src/components/admin/shop/ShopModeration.tsx`, `src/components/admin/homes/HomesModeration.tsx`, `src/lib/shopCabinet.ts`, `src/lib/homes.ts`
- **Таблицы:** `shop_sellers`, `shop_items`, `shop_requests`, `nomad_homes`, `nomad_home_requests`
- **Функции базы:** `shop_account_notify`, `shop_text`, `shop_lang`, `shop_text_list`
- **Edge-функции:** `telegram-notify`
- **Подробно:** `docs/shop.md`, `docs/nomad-homes.md`
- **Тесты:** `supabase/tests/cc_shop_sellers_test.sql`, `supabase/tests/cc_nomad_homes_test.sql`

## eSIM и билеты

### eSIM Travel

Каталог пакетов eSIM от TransitPay на `/esim`. Покупатель оформляет заказ, платит Tourricon переводом или по QR банка и ставит eSIM по QR-коду в «Мои eSIM».

- Продажу открывает администратор (`esim_settings`.`sales_enabled`). До этого страница пишет «Страница в разработке», строки «Купить eSIM» в меню гостя и в «Профиле» скрыты.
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
- Все действия пишутся в журнал как esim.\*.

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
- Если аккаунт удалён, заявка остаётся без пользователя.

- **Адреса:** `/partnership`, `/en/partnership`, `/ky/partnership`, `/admin/partner-requests`
- **Код:** `src/components/partners/PartnershipPage.tsx`, `src/components/partners/BecomePartnerCard.tsx`, `src/lib/partnerRequests.ts`, `src/routes/partnership.tsx`, `src/routes/admin.partner-requests.tsx`, `supabase/migrations/20261112120000_cc_partner_requests.sql`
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
- Уроков про eSIM, магазин и дома нет: план оставляет eSIM и магазин на потом, о домах в нём ничего нет.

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

### Дом: от заявки хозяина до отзыва гостя

1. Флаг `nomad_homes` открыт для этого человека, `_homes_on()` возвращает true.
2. Организатор на `/organizer/homes/apply` отправляет `submit_home_host_application` с фото из бакета nomad-homes.
3. Команда в `/admin/homes` решает через `staff_review_home_host_application`.
4. Хозяин сохраняет дом (`host_save_home`) и отправляет на проверку (`host_submit_home`): 3 фото, 50 символов описания, Telegram.
5. Команда решает через `staff_review_home`. Дом получает status published и `is_active` true.
6. Гость на `/nomad-homes/$slug` отправляет `submit_home_request`, хозяин получает Telegram.
7. Хозяин отвечает `host_answer_home_request`. При принятии ночи проверяет `_home_dates_free`, гость получает адрес и WhatsApp.
8. После дня выезда гость 60 дней может оставить `submit_home_review`, хозяин отвечает `host_reply_home_review`.

### Правка опубликованного: товар и дом

1. Товар: `seller_save_shop_item` сразу пишет цены и количество, а тексты, фото и категорию кладёт в `pending_edit`.
2. Товар: сайт показывает прежнюю версию, команда видит «было / стало» и решает. Отказ оставляет товар на сайте.
3. Дом: `host_save_home` пишет все поля сразу и ставит `edited_after_review`, если изменились тексты, фото, вид, место или правила.
4. Дом: сайт сразу показывает новую версию, команда видит дом в очереди pending.
5. Дом: отказ в `staff_review_home` ставит status rejected и `is_active` false, дом пропадает с сайта.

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

### Где менять код, чтобы на месте домов сделать отели

1. Решить структуру: сейчас один дом — одна единица с одной ценой. Для номеров, юрт и мест под палатки нужны типы мест с количеством и ценой, и новый расчёт занятости вместо `_home_dates_free` и `_home_busy_days`.
2. Решить, кто хозяин: сейчас это организатор с одобренной заявкой. Отдельная запись отеля, как `shop_sellers`, потребует своих правил блокировки, удаления и прав.
3. Виды и удобства записаны в четырёх местах: проверки таблицы `nomad_homes`, функция `_home_parse`, `HOME_KINDS` и `HOME_AMENITIES` в `src/lib/homes.ts`, словари ru, en, ky.
4. Название и адрес: homes и `hostHomes` в `src/i18n/ru.ts`, homes в `en.ts` и `ky.ts`, admin.`nomadHomes` и seo.pages.`nomadHomes`, маршруты nomad-homes на трёх языках, `src/lib/homesSeo.ts`, `src/lib/sitemap.ts`.
5. Тексты в базе: ошибки homes\_\* и сообщения Telegram в `supabase/functions/telegram-notify/homes.ts` и `shop.ts`.
6. Входы: `SiteHeader.tsx` (на компьютере ссылки ещё нет), `SiteFooter.tsx`, `ProfileHub.tsx`, `HomeNomadHomesSection.tsx`, `HeroCategoryStrip.tsx`, `CatalogFilters.tsx`, `BookingsPage.tsx`, organizer.\_cabinet.tsx, `AdminNav.tsx`, `src/lib/staff.ts`.
7. Категория type-nomad-home: триггер `tour_categories_not_home`, `src/lib/homesCategory.ts`, `src/lib/tours.ts`, `src/lib/quiz.ts`, `src/lib/season.ts` и две строки в коде iOS (`Quiz.swift`, `TourDraft.swift`).
8. Старые адреса `/nomad-homes` стоят в отправленных сообщениях Telegram: нужны перенаправления. Перед удалением таблиц проверить на рабочей базе, есть ли настоящие дома и заявки.
9. Изменить `delete_own_account()`, тесты `cc_nomad_homes_test.sql`, `cc_nomad_homes_demo_test.sql`, `cc_grants_test.sql`, `cc_guest_functions_test.sql`, `cc_account_deletion_test.sql`, обе спеки e2e и `e2e/webkit-specs.txt`.

## На чём легко ошибиться

- Флаг `nomad_homes` в состоянии percent или только для части языков для базы означает «открыто всем»: `_homes_on()` не знает доли и языка. Страница по прямому адресу откроется любому, раздел попадёт в sitemap. Проверено: `supabase/migrations/20261207223000_cc_nomad_homes.sql`, `src/lib/sitemap.ts`, `src/components/homes/NomadHomesPage.tsx`.
- Выключить флаг `nomad_homes` при открытых заявках опасно: хозяин теряет кабинет и не может ответить или отменить (`_home_host_org` проверяет флаг), а гость отменить может. Удалить аккаунт хозяин тоже не сможет, пока заявки открыты. Проверено: `20261207223000_cc_nomad_homes.sql`, `20261207223100_cc_nomad_homes_account.sql`.
- Один дом занят целиком одной принятой заявкой. Для гостиницы с номерами или лагеря с местами под палатки эта проверка не подходит. Проверено: `_home_dates_free` в `supabase/migrations/20261207223000_cc_nomad_homes.sql`.
- Новый вид жилья или удобство нужно добавить в проверку таблицы, в `_home_parse`, в `src/lib/homes.ts` и в словари трёх языков. Пропуск любого места даёт отказ базы или пустую подпись. Проверено: `20261207223000_cc_nomad_homes.sql`, `src/lib/homes.ts`.
- Правка текстов и фото опубликованного дома видна гостям до проверки, а отказ снимает весь дом. У товара магазина наоборот: правка ждёт отдельно. Проверено: `host_save_home` и `staff_review_home` в `20261207223000_cc_nomad_homes.sql`, `seller_save_shop_item` в `20261120100000_cc_shop_sellers.sql`.
- В админке нет кнопки, чтобы снять с сайта опубликованный дом без новых правок, хотя база это умеет. Кнопки рисуются только при условии waiting. Проверено: `src/components/admin/homes/HomesModeration.tsx`.
- Отозвать одобренного хозяина нельзя: функция решения принимает только заявку со статусом new. Остаётся блокировка аккаунта. Проверено: `staff_review_home_host_application` в `20261207223000_cc_nomad_homes.sql`.
- Политика удаления файлов бакета nomad-homes не проверяет `is_active_user`: заблокированный аккаунт может удалить свои фото, которые не стоят ни на доме, ни в заявке. У бакетов магазина эту проверку уже добавили. Проверено: `20261207223000_cc_nomad_homes.sql`, `20261126200000_cc_shop_blocked_account.sql`.
- Удаление аккаунта хозяина каскадом стирает его дома вместе с закрытыми заявками и отзывами гостей. У магазина заявки туристов остаются с названием. Проверено: `20261207223100_cc_nomad_homes_account.sql`, `20261129013000_cc_shop_delete.sql`.
- Сообщения домов идут через очередь магазина `telegram_shop_notifications`. Новый вид сообщения нужно добавить в проверку kind (полный список — в последней миграции, `20261207223100_cc_nomad_homes_account.sql`), в `HOME_KINDS` и в шаблон. Иначе вставка упадёт или сообщение останется в очереди. Проверено: `supabase/functions/telegram-notify/homes.ts`, `supabase/functions/telegram-notify/shop.ts`.
- Сообщение магазину или хозяину не создаётся совсем, если Telegram не подключён или человек выключил уведомления о заявках (`notify_bookings`). Другого канала, письма или push, у этих заявок нет. Проверено: `shop_chat_of` и `shop_account_notify` в `20261119180000_cc_shop.sql` и `20261120100000_cc_shop_sellers.sql`.
- Новый флаг требует заново записать весь список `site_flags_key_check` из последней миграции, сейчас это `20261217120000_cc_hike_guides.sql`. Старый список сотрёт чужие ключи. Проверено: `docs/flags.md`, `20261217120000_cc_hike_guides.sql`.
- `site_media_in_use()` переписывают целиком при каждом новом виде файлов в site-media. Последняя версия — в `20261217120000_cc_hike_guides.sql`. Если потерять ветку, админка сможет удалить нужный файл партнёра или урока.
- `delete_own_account()` переписывают целиком при каждом новом виде заявок. Последняя версия — в `20261207223100_cc_nomad_homes_account.sql`.
- Адрес на demo- закреплён за примерами магазинов, это держит триггер. У домов такого запрета нет: пример узнают только по столбцу `is_sample`. Проверено: `20261126230000_cc_shop_closed_rules.sql`, `src/lib/homesSeo.ts`.
- Функции магазина переопределялись в нескольких миграциях. Менять нужно последнюю версию: `trash_restore` и `staff_delete_shop` — в `20261201162000_cc_shop_restore_owner.sql`, `shop_request_json` — в `20261129013000_cc_shop_delete.sql`, `seller_delete_shop_item` — в `20261127160000_cc_trash.sql`, `shop_my_seller` — в `20261127130000_cc_shop_applications_open.sql`.
- Вещь с выключенным прокатом хранит цену в `rent_price_saved`, а `rent_price_day` пуст. Код, который читает только `rent_price_day`, примет её за вещь без проката. Любой новый текст со словом «прокат» нужен и в варианте без него. Проверено: `20261121100000_cc_shop_staff_only.sql`, `docs/shop.md`.
- Заявка на прокат не проверяет остаток и пересечение дат: магазин следит за этим сам. Проверено: `submit_shop_request` в `20261119180000_cc_shop.sql`.
- Решение модератора по дому сравнивает `updated_at` точно, до микросекунд. Если пропустить время через Date в браузере, база ответит `homes_home_changed`. Проверено: `staff_review_home` в `20261207223000_cc_nomad_homes.sql`, `docs/nomad-homes.md`.
- Все три языка страницы дома открыты для поиска, даже если перевода нет: на английской странице будет русский текст. У вещи магазина непереведённая страница закрыта от поиска. Проверено: `src/lib/homesSeo.ts`, `src/lib/sitemap.ts`, `src/lib/shopSeo.ts`.
- Порядок домов в списке задаёт `sort_order`, но ни функции, ни кнопки для его изменения нет: только SQL. Проверено: `20261207223000_cc_nomad_homes.sql`, `src/components/admin/homes/HomesModeration.tsx`.
- `ESIM_DATA_KEY` нельзя менять или терять после первой выданной eSIM: старые QR-коды не откроются. Проверено: `supabase/functions/_shared/esim-crypto.ts`, `docs/extra.md`.
- `client_request_id` заказа eSIM нельзя менять: его защищает триггер `esim_orders_guard`. Новый идентификатор при повторе мог бы купить вторую eSIM. Проверено: `drizzle/migrations/0020_cc_esim.sql`.
- Бакет partner-requests миграция не создаёт. Без него заявка уходит, а файлы не загружаются. Проверено: `supabase/migrations/20261112120000_cc_partner_requests.sql`, `docs/partners.md`.
- Приложение должно пропускать блок статьи с незнакомым type, а не падать. Иначе новый вид блока сломает старые версии. Проверено: `ios/Tourricon/Features/Hike/HikeGuides.swift`, `docs/hike-guides.md`.
