# База данных и Edge-функции

Postgres в Supabase. Почти всё идёт через функции базы, таблицы закрыты. Здесь названа каждая таблица.

Часть [дерева проекта](../project-tree.md). Проверено по коду 22 декабря 2026.

## Как устроена база

### База данных целиком

Вся бизнес-логика Tourricon живёт в Postgres на Supabase: правила, права и уведомления проверяют функции и триггеры, а сайт и приложения только вызывают их. База одна на сайт, iPhone и Android.

- Точный счёт в схеме public: 161 таблица, 0 представлений, 991 функция. Из функций 85 триггерных, остальные 906 описаны в `types.ts`. Перегруженных имён нет.
- 860 функций объявлены security definer, у каждой задан `search_path`. 282 функции начинаются с «_» и считаются внутренними.
- Триггеров 109. Политик RLS 90 в public и 34 на storage.objects. RLS включён на всех 161 таблице, у 101 из них политик нет: API их не видит, работа идёт только через функции.
- Как считали: в отдельном локальном Postgres 16 собрали базу из `e2e/db/bootstrap.sql` и всех миграций (порядок даёт `e2e/support/migrations.mjs`) и сосчитали объекты по системному каталогу. Имена таблиц и функций совпали с `types.ts`.
- Какие флаги включены и какие миграции применены, знает только рабочая база: таблицы `site_flags` и `cc_migration_marks`.
- Сайт вызывает функции через rpc() из `src/lib/rpc.ts`: имя и аргументы сверяются с `types.ts` при сборке. Часть вызовов идёт мимо него через `untypedSupabase`.
- Напрямую из таблиц сайт читает открытые данные и свои строки: tours, bookings, profiles, categories, locations, partners и другие, всего 28 таблиц.

- **Код:** `src/lib/rpc.ts`, `src/integrations/supabase/types.ts`, `src/integrations/supabase/client.ts`, `e2e/db/bootstrap.sql`, `e2e/support/migrations.mjs`, `supabase/config.toml`
- **Функции базы:** `assert_active_user`, `assert_moderator`, `assert_admin`
- **Приложения:** Оба родных приложения обращаются к той же базе и тем же функциям, что сайт.
- **Подробно:** `docs/deploy.md`, `docs/dual-mode.md`
- **Тесты:** `supabase/tests/cc_grants_test.sql`, `supabase/tests/cc_update_where_test.sql`

### Права доступа в базе

Supabase открывает каждую новую таблицу и функцию всем ролям API. Поэтому миграция сама закрывает доступ, а право на действие проверяет функция внутри базы.

- После create table сразу идёт revoke all … from anon, authenticated, затем только нужные grant. Права по столбцам действуют лишь тогда, когда прав на всю таблицу нет.
- После create function так же: revoke all … from public, anon, затем grant нужной роли. Функции очередей и заданий открыты только `service_role`.
- Личность проверяют три функции: `assert_active_user()` (вошёл и не заблокирован), `assert_moderator()` (модератор или администратор), `assert_admin()`. Функции `admin_*` и `staff_*` вызывают `assert_admin()` или `assert_moderator()`. Исключений четыре: счётчики `admin_esim_waiting`, `admin_shop_new_count` и `staff_shop_counts` отдают чужому нули, `staff_booking_league_discounts` проверяет `xp_is_staff()`.
- Вошедший человек может напрямую менять только profiles (name, `avatar_url`, phone, `preferred_language`), 14 полей своего `organizer_profiles` и три таблицы переводов. Остальное меняют функции.
- Гостю открыты 53 функции security definer. Их точный список проверяет `cc_guest_functions_test.sql`.
- Адреса функций и секреты заданий лежат в таблицах `*_settings`, которые клиенту закрыты.
- До 6 ноября 2026 года забытый revoke позволял любому активному пользователю выставить себе `profiles.is_admin`. Это исправила миграция `20261106200000_cc_grants_hardening.sql`.

- **Код:** `supabase/migrations/20261106200000_cc_grants_hardening.sql`, `drizzle/migrations/0025_cc_launch_hardening.sql`, `drizzle/migrations/0011_cc_security_owner_reads.sql`, `e2e/db/bootstrap.sql`
- **Функции базы:** `assert_active_user`, `assert_moderator`, `assert_admin`, `is_admin`, `is_moderator`, `is_active_user`
- **Подробно:** `docs/dual-mode.md`, `docs/moderators.md`
- **Тесты:** `supabase/tests/cc_grants_test.sql`, `supabase/tests/cc_guest_functions_test.sql`, `supabase/tests/cc_dual_mode_test.sql`, `supabase/tests/cc_launch_hardening_test.sql`

### Миграции и типы базы

Новые миграции кладут в `supabase/migrations` и применяют к рабочей базе руками до слияния pull request. Файл `types.ts` создаётся из миграций скриптом.

- В `supabase/migrations` 127 файлов: 111 с меткой _cc_ в имени и 16 первых с именами Lovable. В `drizzle/migrations` 42 файла, это замороженный архив.
- Всего 169 файлов, но 11 файлов архива слово в слово повторяют файлы из `supabase/migrations`. Для сборки с нуля нужны 158.
- Порядок сборки с нуля печатает `e2e/support/migrations.mjs`: файлы Supabase идут по времени в имени, архив по времени из `drizzle/migrations/meta/_journal.json`.
- 54 миграции записывают своё имя в таблицу `cc_migration_marks`. Остальные 83 перечислены в закрытом списке `scripts/migration-marks-unmarked.txt`.
- Перед выкладкой Deploy проверяет отметки в рабочей базе и без любой из них останавливается: секрет `SUPABASE_SERVICE_ROLE_KEY` в GitHub задан. `MIGRATIONS_WITHOUT_KEY`: skip в `deploy.yml` — только на случай, если секрета не станет.
- В `types.ts` 13 282 строки, 161 таблица и 906 функций. Checks запускает `gen-types.sh` --check и падает, если файл отстал.

- **Код:** `supabase/migrations/20261129223000_cc_migration_marks.sql`, `drizzle/migrations/meta/_journal.json`, `e2e/support/migrations.mjs`, `scripts/migration-marks.mjs`, `scripts/migration-marks-guard.mjs`, `scripts/migrations-applied.mjs`, `scripts/gen-types.sh`, `src/integrations/supabase/types.ts`
- **Таблицы:** `cc_migration_marks`
- **Функции базы:** `cc_migration_marks`
- **Подробно:** `docs/deploy.md`
- **Тесты:** `supabase/tests/cc_migration_marks_test.sql`, `scripts/migration-marks.test.mjs`

### SQL-тесты

Тесты проверяют права, правила и функции прямо в Postgres на чистой базе из всех миграций. Их запускает каждый pull request.

- В `supabase/tests` 111 файлов: 110 с окончанием `_test.sql` и `cc_dual_mode_migration_check.sql` для ручной проверки рабочей базы. Счёт сделан по списку файлов.
- 23 декабря 2026 года все 110 тестов прошли на локальной базе из текущих миграций, прогон занял 38 секунд.
- Каждый тест идёт одной транзакцией с откатом. Начальные данные `e2e/db/seed.sql` не нужны: тест приносит свои строки.
- `scripts/sql-tests-guard.mjs` не даёт тесту применить заново старую миграцию, объекты которой заменила более поздняя.
- `cc_grants_test.sql` держит список прав на таблицы, `cc_guest_functions_test.sql` держит точный список функций security definer, открытых гостю.
- `cc_update_where_test.sql` ищет в функциях UPDATE и DELETE без WHERE: рабочая база их отвергает, локальная нет.

- **Код:** `scripts/sql-tests.sh`, `scripts/sql-tests-guard.mjs`, `e2e/db/bootstrap.sql`, `.github/workflows/checks.yml`
- **Подробно:** `docs/deploy.md`
- **Тесты:** `supabase/tests/cc_grants_test.sql`, `supabase/tests/cc_guest_functions_test.sql`, `supabase/tests/cc_update_where_test.sql`, `supabase/tests/cc_dual_mode_migration_check.sql`

### Задания по расписанию

Фоновую работу запускает `pg_cron` внутри базы. Часть заданий делает всё в базе, часть зовёт Edge-функцию через `pg_net`, если в очереди есть работа.

- Каждую минуту: booking-emails-kick, telegram-notify-kick, esim-worker-kick, push-notify-kick, contest-emails, battle-track-places.
- Каждые 5 минут: contests-advance-stages, ops-check, xp-events-deliver, apple-revoke-kick.
- Каждый час: booking-nudges (05 минут), battle-close-seasons (07 минут), battle-season-ending (17 минут), xp-award-due (23 минуты). С 8 до 24 по Бишкеку раз в час: hotels-expire (02 минуты), hotels-remind (32 минуты).
- Раз в день по UTC: trash-daily 04:20, app-errors-purge 04:40, telegram-trip-reminders 13:00, push-trip-reminders 13:00.
- Как считали: выписали имена из всех вызовов cron.schedule в обеих папках миграций и убрали повторы. Действительный список рабочей базы показывает select `*` from cron.job или страница `/admin/health`.
- Задание создаётся, только если в базе есть `pg_cron`, а для заданий с вызовом функций ещё и `pg_net`. В тестовых базах расширений нет, миграция пишет сообщение и идёт дальше.
- Пять функций `*_kick` отвечают sent, idle (пустая очередь) или `not_configured` (нет адреса или `pg_net`). Шестая, `contest_emails_kick`, ничего не возвращает.

- **Код:** `supabase/migrations/20261129180000_cc_worker_schedule.sql`, `supabase/migrations/20261202110000_cc_web_push.sql`, `supabase/migrations/20261127160000_cc_trash.sql`, `supabase/migrations/20261129220000_cc_booking_nudges.sql`, `supabase/migrations/20261130120000_cc_ops_alerts.sql`, `supabase/migrations/20261207160000_cc_battle.sql`, `supabase/migrations/20261207210000_cc_battle_feed.sql`, `supabase/migrations/20261218120000_cc_apple_sign_in.sql`
- **Функции базы:** `booking_emails_kick`, `telegram_notify_kick`, `push_notify_kick`, `esim_worker_kick`, `contest_emails_kick`, `apple_revoke_kick`, `trash_daily`, `ops_check`
- **Edge-функции:** `booking-emails`, `telegram-notify`, `push-notify`, `esim-orders`, `contest-emails`, `apple-auth`
- **Подробно:** `docs/deploy.md`, `docs/health.md`
- **Тесты:** `supabase/tests/cc_worker_schedule_test.sql`, `supabase/tests/cc_telegram_trip_reminder_test.sql`

### Файлы и корзина

Фото и документы лежат в одиннадцати бакетах Supabase Storage. Удалённые туры, товары и магазины 14 дней ждут в корзине, потом стираются вместе с файлами.

- Бакетов 11: avatars, organizer-logos, tour-media, contest-entries, site-media, shop-media, hotels, partner-requests, shop-documents, xp-claim-photos и app (выпуски приложения для Android). Счёт сделан по условиям `bucket_id` в политиках миграций; у app политик нет, писать туда может только ключ сервера. Пустой nomad-homes от убранного раздела сюда не входит: его владелец удаляет в панели.
- Закрытые бакеты: partner-requests, shop-documents и xp-claim-photos. Остальные открываются по ссылке.
- Миграции создают только shop-media, shop-documents, xp-claim-photos, hotels (до 10 МБ на файл) и app (до 50 МБ). Остальные шесть заводят руками.
- Путь начинается с id владельца, его проверяют политики на storage.objects (их 34). Исключения: contest-entries (сначала id конкурса) и site-media, куда пишет только администратор.
- Удалить файл, который ещё используется, политика не даёт в shop-media, hotels, partner-requests, xp-claim-photos и shop-documents. Документ отклонённой анкеты может удалить команда.
- Тур, на который были заявки, из корзины не стирается никогда. Тур с открытыми заявками удалить нельзя.
- Стирание файлов — двухшаговое: база пишет путь в `storage_purge`, а удаляет файл функция telegram-notify. Не вышло — пробует снова, пока не удалит: через 5 минут, потом реже, но не реже раза в час.

- **Адреса:** `/admin/trash`
- **Код:** `supabase/migrations/20261127160000_cc_trash.sql`, `supabase/migrations/20261128180000_cc_trash_fixes.sql`, `supabase/migrations/20261222130000_cc_trash_retry.sql`, `supabase/migrations/20261120100100_cc_shop_sellers_storage.sql`, `supabase/migrations/20261207140000_cc_xp_claims.sql`, `supabase/functions/telegram-notify/trash.ts`, `src/lib/trash.ts`
- **Таблицы:** `trash`, `storage_purge`
- **Функции базы:** `trash_daily`, `trash_restore`, `trash_purge_now`, `trash_files_claim`, `trash_files_done`, `my_trash`, `staff_trash`, `shop_document_upload_allowed`, `partner_request_file_used`, `home_media_used`
- **Edge-функции:** `telegram-notify`
- **Подробно:** `docs/trash.md`, `docs/deploy.md`, `docs/shop.md`
- **Тесты:** `supabase/tests/cc_trash_test.sql`, `supabase/tests/cc_trash_fixes_test.sql`, `supabase/tests/cc_trash_retry_test.sql`

## Таблицы по областям

### Данные: аккаунты и вход

Один аккаунт на все роли. Строка profiles создаётся вместе с пользователем Supabase Auth и хранит имя, статус, роли и настройки уведомлений; рядом лежат привязки Telegram, WhatsApp и Apple.

- profiles.id равен auth.users.id. Строку создаёт триггер `on_auth_user_created` (`handle_new_user`), новый аккаунт всегда без прав администратора.
- Роли — это признаки `is_admin`, `is_moderator` и `can_edit_tours`. Администратор всегда проходит и проверку модератора.
- `active_mode` (турист или организатор) только настраивает интерфейс: права по нему ни одна функция базы не проверяет.
- Блокировка ставит profiles.status = blocked и `auth.users.banned_until`. Модератор не может менять статус администратора или другого модератора.
- Аккаунт, созданный через Telegram или WhatsApp, получает служебный адрес на домене users.tourricon.app. Письма о заявках и турах на него не ставятся (`booking_email_of()`). В письмах конкурсов и eSIM такой проверки нет: они уходят на служебный адрес.
- `delete_own_account()` отказывает администратору и всем, у кого есть открытые заявки: на туры, в магазине и на жильё. Затем удаляет пользователя; заявки обезличивают триггеры `profiles_forget…`, они срабатывают и когда аккаунт удаляет команда.
- При удалении строки `apple_tokens` токен переходит в очередь `apple_token_revocations`, чтобы его отозвали у Apple.

- **Код:** `drizzle/migrations/0027_cc_telegram.sql`, `supabase/migrations/20261105230000_cc_whatsapp_login.sql`, `supabase/migrations/20261218120000_cc_apple_sign_in.sql`, `supabase/migrations/20261126180000_cc_account_deletion.sql`, `src/lib/auth.tsx`, `src/lib/telegram.ts`, `src/lib/whatsapp.ts`
- **Таблицы:** `profiles`, `telegram_accounts`, `telegram_auth_requests`, `telegram_link_tokens`, `whatsapp_accounts`, `whatsapp_auth_codes`, `whatsapp_login_requests`, `apple_tokens`, `apple_token_revocations`, `apple_settings`
- **Функции базы:** `handle_new_user`, `save_my_profile`, `set_active_mode`, `telegram_sign_in`, `whatsapp_sign_in_identity`, `apple_token_save`, `admin_set_user_status`, `admin_set_admin`, `admin_set_moderator`, `admin_set_tour_editor`, `delete_own_account`
- **Edge-функции:** `telegram-auth`, `telegram-webhook`, `whatsapp-auth`, `apple-auth`
- **Флаг:** VITE_WHATSAPP_LOGIN (признак сборки, в .env не задан)
- **Приложения:** Вход и профиль родные на iPhone и Android; вход через Telegram и WhatsApp открывается страницей сайта.
- **Подробно:** `docs/dual-mode.md`, `docs/telegram.md`, `docs/whatsapp.md`, `docs/apple-sign-in.md`, `docs/account-deletion.md`
- **Тесты:** `supabase/tests/cc_dual_mode_test.sql`, `supabase/tests/cc_telegram_test.sql`, `supabase/tests/cc_whatsapp_test.sql`, `supabase/tests/cc_whatsapp_message_test.sql`, `supabase/tests/cc_apple_sign_in_test.sql`, `supabase/tests/cc_account_deletion_test.sql`

### Данные: организаторы

Профиль организатора — отдельная строка при аккаунте. В ней публичная страница, контакты и рейтинг; рядом шаблоны ответов в чате и скидки для лиг путешественников.

- Профиль создаёт только `become_organizer()`: прямой INSERT закрыт. На аккаунт приходится один профиль.
- Телефон, WhatsApp и Telegram организатора гость не читает: права на `organizer_profiles` выданы по столбцам. Турист получает контакты после подтверждения через `my_booking_organizer_contacts()`.
- Если организатор разрешил показывать номер (`whatsapp_public`), триггер заполняет открытый столбец `public_whatsapp`.
- Рейтинг и счётчики пересчитывает `recalc_ratings()` по триггеру на отзывы, сам организатор их изменить не может.
- Шаблонов ответов до 30 на организатора. Стартовый набор живёт в словаре сайта и пишется в базу при первой правке.
- Скидка задаётся на весь профиль или на один тур, начиная с указанной лиги. Её снимок сохраняется в заявке в момент создания.

- **Код:** `supabase/migrations/20261201180000_cc_reply_templates.sql`, `supabase/migrations/20261207150000_cc_xp_rewards.sql`, `supabase/migrations/20261201170000_cc_organizer_analytics.sql`, `src/lib/organizer.ts`, `src/lib/replyTemplates.ts`, `src/lib/leagueRewards.ts`
- **Таблицы:** `organizer_profiles`, `organizer_translations`, `organizer_reply_templates`, `organizer_reply_template_starts`, `organizer_league_discounts`
- **Функции базы:** `become_organizer`, `my_organizer_id`, `get_my_organizer_profile`, `get_organizer_page`, `my_booking_organizer_contacts`, `save_reply_template`, `organizer_save_league_discount`, `organizer_dashboard_stats`, `organizer_response_stats`
- **Флаг:** reply_templates, organizer_analytics, league_discounts
- **Приложения:** На iPhone кабинет организатора родной, на Android открывается страницами сайта.
- **Подробно:** `docs/dual-mode.md`, `docs/booking-chat.md`, `docs/xp.md`
- **Тесты:** `supabase/tests/cc_reply_templates_test.sql`, `supabase/tests/cc_organizer_analytics_test.sql`, `supabase/tests/cc_xp_rewards_test.sql`

### Данные: туры

Тур собран из строки tours и связанных таблиц: дни программы, фото, вид, места, страны маршрута, переводы. Рядом лежат отметки «Нравится», счётчики просмотров и запросы «не нашёл тур».

- Статусы тура: draft, `pending_review`, published, rejected, hidden. На сайте виден только published у активного организатора и без `deleted_at`.
- Тур пишет `save_tour()`. Правка опубликованного или скрытого тура возвращает его на проверку и ставит `edited_after_review`.
- `submit_tour_for_review()` требует описание, длительность, число людей, хотя бы одно фото, место или страну, не больше одного вида и подключённый Telegram организатора.
- У тура может быть только один вид. Триггеры не дают выбрать виды type-gear («Снаряжение») и type-hotels («Отели»): это отдельные разделы.
- Просмотры, нажатия и WhatsApp считает `track_tour()`. Посетитель хранится как хеш с солью дня, старые хеши удаляются, посещения самого организатора не считаются.
- `tour_requests` хранит анонимные запросы «не нашёл тур» от помощника: без имени и контактов, не больше 5 в день с одного посетителя.
- Удаление мягкое: тур получает `deleted_at` и строку в корзине.

- **Код:** `drizzle/migrations/0000_cc_carousels_data_layer.sql`, `supabase/migrations/20261104200000_cc_world_tours.sql`, `supabase/migrations/20261104160000_cc_top_picks.sql`, `supabase/migrations/20261105150000_cc_one_category.sql`, `supabase/migrations/20261118150000_cc_tour_requests.sql`, `src/lib/tours.ts`, `src/lib/tourStats.ts`, `src/lib/likes.ts`
- **Таблицы:** `tours`, `tour_days`, `tour_media`, `tour_categories`, `tour_locations`, `tour_stops`, `tour_activities`, `tour_translations`, `tour_day_translations`, `tour_collections`, `tour_likes`, `tour_daily_stats`, `tour_stat_hits`, `tour_stat_salts`, `tour_requests`, `tour_request_hits`
- **Функции базы:** `save_tour`, `submit_tour_for_review`, `admin_publish_tour`, `admin_reject_tour_v2`, `admin_save_tour`, `get_tour_page`, `get_tour_cards`, `search_tours`, `soft_delete_tour`, `track_tour`, `set_tour_like`, `submit_tour_request`
- **Флаг:** weather_widget (погода и сезон на странице тура)
- **Приложения:** Каталог, страница тура и сохранённые туры родные на iPhone и Android.
- **Подробно:** `docs/catalog.md`, `docs/world-tours.md`, `docs/top-picks.md`, `docs/i18n.md`, `docs/kochkor-helper.md`
- **Тесты:** `supabase/tests/cc_top_picks_test.sql`, `supabase/tests/cc_world_tours_test.sql`, `supabase/tests/cc_tour_likes_test.sql`, `supabase/tests/cc_one_category_test.sql`, `supabase/tests/cc_tour_requests_test.sql`, `supabase/tests/cc_tour_rejection_test.sql`

### Данные: справочники

Общие списки, из которых собираются туры и фильтры: виды туров, регионы и места Кыргызстана, страны, города и активности зарубежных туров.

- Справочники читают все, меняют функции: categories, regions и locations — администратор, города и активности зарубежных туров — команда. Список стран меняет только миграция.
- Главных видов 13. Миграции создают семь (адреса type-…), ещё шесть — Пешие, Горы, Вода, Экскурсии, Лошади, Авто — заведены в рабочей базе, в базе из миграций их нет. Среди семи type-gear и type-hotels — это разделы, а не виды тура; type-hotels выключен.
- По миграциям заведены 242 страны, 137 городов и 18 активностей. Регионы и места миграции не создают, они заведены в рабочей базе.
- У места есть координаты и высота (lat, lng, altitude): по ним работают погода и опыт за высоту.
- Регион сайта связан с областью батла через `battle_regions.region_id`. Без связи штамп места остаётся, но область у него не определяется, и опыт за новую область не начисляется.
- Смена категорий обновляет строку `site_live_signal`, и открытые страницы перечитывают данные.

- **Код:** `supabase/migrations/20261026220000_cc_category_order.sql`, `supabase/migrations/20261026230000_cc_category_types.sql`, `supabase/migrations/20261102120000_cc_categories_main_only.sql`, `supabase/migrations/20261127100000_cc_gear_category.sql`, `supabase/migrations/20261202100000_cc_weather_season.sql`, `src/lib/world.ts`, `src/lib/worldAdmin.ts`
- **Таблицы:** `categories`, `regions`, `locations`, `travel_activities`, `world_countries`, `world_cities`
- **Функции базы:** `admin_save_category`, `admin_save_region`, `admin_save_location`, `admin_set_location_point`, `staff_save_city`, `staff_save_activity`, `apply_category_order`, `get_world_reference`
- **Приложения:** Приложения читают те же справочники для фильтров каталога.
- **Подробно:** `docs/catalog.md`, `docs/world-tours.md`, `docs/weather.md`, `docs/i18n.md`
- **Тесты:** `supabase/tests/cc_category_order_test.sql`, `supabase/tests/cc_category_types_test.sql`, `supabase/tests/cc_gear_category_test.sql`, `supabase/tests/cc_weather_season_test.sql`

### Данные: выезды и заявки

Турист оставляет заявку на выезд с местами или на свою дату, организатор подтверждает или отклоняет. База сама считает места, пишет историю статусов и ставит уведомления.

- Статусы заявки: new → accepted или rejected; accepted → completed или cancelled; new → cancelled туристом. Переходы проверяет `_change_booking_status()`.
- Заявку может оставить только вошедший человек с подтверждённой почтой. На один тур допускается одна новая заявка от человека, свой тур бронировать нельзя.
- Места считает триггер на bookings: заняты заявки new, accepted и completed. Строка выезда блокируется, поэтому последнее место не достаётся двоим.
- Заявка «другая дата» на день существующего выезда группового тура становится записью на этот выезд. Организатор может выключить другие даты (`allow_custom_date`).
- Завершить заявку можно не раньше даты поездки, это делает любая сторона. Для отказа и отмены нужна причина.
- Когда место освобождается, лист ожидания получает уведомление `seat_free` в колокольчик, Telegram и push, не чаще раза в 6 часов на человека.
- `booking_nudges()` раз в час напоминает организатору о заявке без ответа через 12 и 36 часов. После 48 часов заявку показывает фильтр «Без ответа» администратора.

- **Код:** `supabase/migrations/20261126100000_cc_tour_departures.sql`, `supabase/migrations/20261126140000_cc_departure_seats.sql`, `supabase/migrations/20261126220000_cc_departure_custom_date.sql`, `supabase/migrations/20261129220000_cc_booking_nudges.sql`, `supabase/migrations/20261201190000_cc_departure_participants.sql`, `src/lib/booking.ts`, `src/lib/departures.ts`, `src/lib/participants.ts`
- **Таблицы:** `bookings`, `booking_status_history`, `booking_attendance`, `booking_nudge_log`, `tour_departures`, `departure_waitlist`
- **Функции базы:** `create_booking`, `book_departure`, `change_booking_status`, `_change_booking_status`, `admin_change_booking_status`, `organizer_add_departures`, `set_departure_waitlist`, `get_tour_departures`, `organizer_mark_attendance`, `booking_nudges`
- **Edge-функции:** `booking-emails`, `telegram-notify`, `push-notify`, `telegram-webhook`
- **Флаг:** participants_list
- **Приложения:** Заявка и «Мои заявки» родные на iPhone и Android.
- **Подробно:** `docs/departures.md`, `docs/booking-emails.md`, `docs/dual-mode.md`
- **Тесты:** `supabase/tests/cc_tour_departures_test.sql`, `supabase/tests/cc_departure_seats_test.sql`, `supabase/tests/cc_departure_custom_date_test.sql`, `supabase/tests/cc_booking_nudges_test.sql`, `supabase/tests/cc_departure_participants_test.sql`, `e2e/departures.spec.ts`

### Данные: переписка

Три переписки: по заявке, между друзьями и с командой Tourricon. Вокруг первых двух работают фильтр запрещённых слов, жалобы и ограничения на отправку.

- В чате заявки пишут только турист и организатор. Он открыт, пока заявка new или accepted, и ещё 30 дней после даты завершённой поездки.
- Лимит — 30 сообщений за 10 минут, длина сообщения в чате заявки до 2000 знаков.
- `send_*_once` принимает номер, созданный телефоном: повтор с тем же номером возвращает первый ответ и не создаёт второе сообщение. Номера живут 30 дней в `chat_sends`.
- `_chat_screen()` не пропускает запрещённые слова. Три попытки за сутки закрывают отправку, один текст пятому собеседнику за сутки считается рассылкой.
- Три жалобы от разных людей за 7 дней приостанавливают отправку до решения модератора. Жалоба хранит копию последних 50 сообщений.
- Решение по жалобе закрывает все открытые жалобы на этого человека. Решённые жалобы хранятся 3 года.
- Команда не видит переписку по заявкам и друзей. Она видит только текст, приложенный к жалобе.

- **Код:** `supabase/migrations/20261127200000_cc_booking_chat.sql`, `supabase/migrations/20261127230000_cc_friend_chat.sql`, `supabase/migrations/20261128160000_cc_team_chat.sql`, `supabase/migrations/20261128000000_cc_chat_reports.sql`, `supabase/migrations/20261128100000_cc_chat_filter.sql`, `supabase/migrations/20261218140000_cc_app_chats.sql`, `src/lib/bookingChat.ts`, `src/lib/chatReports.ts`
- **Таблицы:** `booking_messages`, `booking_chat_reads`, `friend_chats`, `friend_messages`, `friend_chat_reads`, `team_chats`, `team_messages`, `chat_sends`, `chat_reports`, `chat_restrictions`, `chat_signals`, `chat_filter_terms`, `chat_filter_hits`
- **Функции базы:** `booking_chat`, `send_booking_message`, `send_booking_message_once`, `friend_chat`, `send_friend_message`, `my_team_chat`, `send_team_message`, `staff_send_team_message`, `report_chat`, `staff_resolve_chat_report`, `staff_resolve_chat_signal`, `_chat_screen`
- **Edge-функции:** `telegram-notify`, `push-notify`
- **Приложения:** Все три переписки родные на iPhone и Android.
- **Подробно:** `docs/booking-chat.md`, `docs/friend-chat.md`, `docs/team-chat.md`, `docs/chat-safety.md`
- **Тесты:** `supabase/tests/cc_booking_chat_test.sql`, `supabase/tests/cc_friend_chat_test.sql`, `supabase/tests/cc_team_chat_test.sql`, `supabase/tests/cc_chat_reports_test.sql`, `supabase/tests/cc_chat_filter_test.sql`, `supabase/tests/cc_app_chats_test.sql`

### Данные: отзывы о турах

Отзыв оставляет тот, кто был в завершённой поездке. Организатор отвечает один раз, модератор может скрыть отзыв.

- Отзыв можно оставить только по заявке completed и не позже 60 дней после завершения. Править можно 7 дней.
- Участник поездки с друзьями пишет отзыв к главной заявке этой поездки.
- Текст отзыва от 20 до 2000 знаков, оценка от 1 до 5, один отзыв на человека и поездку.
- Отзыв публикуется сразу, без предварительной проверки. Модератор скрывает его через `admin_set_review_hidden()`, и открытые жалобы закрываются.
- Рейтинг тура и организатора пересчитывает триггер по опубликованным отзывам.
- Отзывы магазинов лежат в своей таблице `shop_reviews`.

- **Код:** `src/lib/reviews.ts`, `drizzle/migrations/0025_cc_launch_hardening.sql`, `supabase/migrations/20261106120000_cc_social.sql`
- **Таблицы:** `reviews`, `review_reports`
- **Функции базы:** `create_review`, `update_review`, `reply_to_review`, `report_review`, `tour_reviews`, `recalc_ratings`, `admin_set_review_hidden`, `admin_list_review_reports`
- **Приложения:** На iPhone свои экраны для отзывов, на Android отзыв пишут на странице сайта.
- **Подробно:** `docs/moderators.md`, `docs/social.md`
- **Тесты:** `supabase/tests/cc_launch_hardening_test.sql`, `supabase/tests/cc_moderators_test.sql`

### Данные: фотоконкурсы

Администратор создаёт конкурс, участники загружают фото, остальные голосуют и комментируют. Стадии переключает задание по расписанию, итоги публикует администратор.

- Стадии: draft, announced, accepting, voting, judging, finished, cancelled. `contest_advance_stages()` переводит конкурс по датам каждые 5 минут, но не публикует итоги.
- Баллы = лайки × `like_weight` + засчитанные комментарии × `comment_weight` + оценка жюри × `jury_weight`. По умолчанию вес лайка 1, комментария 0.
- По умолчанию работа ждёт одобрения, призовых мест 3, голосовать можно аккаунтом старше 3 дней с подтверждённой почтой.
- За свою работу голосовать нельзя. Не больше 20 лайков в минуту от человека.
- Голоса заблокированных людей не считаются: при смене статуса профиля работы пересчитываются.
- Анонс, итоги и письмо победителю рождаются из `contest_events`. Одобрение и отказ работе ставит триггер `contest_entries_emails`, начало голосования `contest_emails_enqueue()` находит сама. Письма есть на английском и русском; тем, кто выбрал кыргызский, приходит русское.

- **Код:** `drizzle/migrations/0007_cc_contests.sql`, `drizzle/migrations/0008_cc_contests_admin_emails.sql`, `drizzle/migrations/0010_cc_contest_photos_only.sql`, `src/lib/contests.ts`, `src/lib/contestsAdmin.ts`
- **Таблицы:** `contests`, `contest_translations`, `contest_entries`, `contest_votes`, `contest_comments`, `contest_reports`, `contest_events`, `contest_news_tokens`
- **Функции базы:** `admin_upsert_contest`, `admin_set_contest_status`, `contest_advance_stages`, `submit_contest_entry`, `toggle_contest_like`, `add_contest_comment`, `admin_moderate_entry`, `admin_publish_results`, `get_contest_page`, `contest_news_unsubscribe`
- **Edge-функции:** `contest-emails`
- **Приложения:** На iPhone конкурсы родные (раздел «Батл») и на Android.
- **Подробно:** `docs/contests.md`
- **Тесты:** `supabase/tests/cc_contests_test.sql`, `supabase/tests/cc_contests_admin_emails_test.sql`, `e2e/contests-admin.spec.ts`

### Данные: снаряжение

Витрина местных магазинов и прокатов. Продавца одобряет команда, товары проходят проверку, турист оставляет заявку, деньги через сайт не идут.

- Продавцом становятся через заявку `shop_seller_applications`. Одобрение создаёт строку `shop_sellers`, на аккаунт приходится один магазин.
- Товар: draft → pending → published или rejected. Правка опубликованного товара ждёт проверки в `pending_edit`, а прежняя версия остаётся на сайте. Цена меняется сразу.
- Заявка: new → accepted или rejected → done, либо cancelled. Прокат от завтра, до 60 дней; не больше 10 заявок за сутки от человека.
- Выключатель shop закрывает новые заявки, выключатель `shop_rent` скрывает прокат. Модератор проходит и при закрытом магазине.
- Магазины-примеры отмечены `is_sample` и заявок не принимают.
- Удалённый товар или магазин 14 дней лежит в корзине. Магазин удаляет и возвращает только команда.
- Уведомления магазина идут только в Telegram через `shop_account_notify()`. Без подключённого бота человек ничего не получит.

- **Код:** `supabase/migrations/20261119180000_cc_shop.sql`, `supabase/migrations/20261120100000_cc_shop_sellers.sql`, `supabase/migrations/20261120140000_cc_shop_reviews.sql`, `supabase/migrations/20261129013000_cc_shop_delete.sql`, `src/lib/shop.ts`, `src/lib/shopCabinet.ts`, `supabase/functions/telegram-notify/shop.ts`
- **Таблицы:** `shop_sellers`, `shop_items`, `shop_categories`, `shop_requests`, `shop_reviews`, `shop_review_reports`, `shop_seller_applications`, `shop_daily_stats`, `shop_stat_hits`
- **Функции базы:** `get_shop_home`, `get_shop_item`, `search_shop_items`, `submit_shop_request`, `seller_set_shop_request_status`, `seller_save_shop_item`, `seller_submit_shop_item`, `submit_shop_seller_application`, `staff_review_shop_application`, `staff_review_shop_item`, `staff_delete_shop`, `shop_account_notify`
- **Edge-функции:** `telegram-notify`
- **Флаг:** shop, shop_rent (выключатели сайта); VITE_SHOP=on в .env
- **Приложения:** Родных экранов магазина в приложениях нет: iPhone и Android прячут плитку «Снаряжение» среди видов туров.
- **Подробно:** `docs/shop.md`, `docs/trash.md`
- **Тесты:** `supabase/tests/cc_shop_test.sql`, `supabase/tests/cc_shop_sellers_test.sql`, `supabase/tests/cc_shop_reviews_test.sql`, `supabase/tests/cc_shop_delete_test.sql`

### Данные: отели

База раздела «Отели»: владелец, его объекты, номера и места в них, цены и занятость по дням, заявки гостей и отзывы. Что уже работает и что дальше — [карточка «Отели»](services.md#отели), кабинет владельца — [«Отельный бизнес»](services.md#отельный-бизнес).

- Все девять таблиц закрыты: ни сайт, ни приложения их не читают, работа идёт только через функции. Гостю без входа открыты три: `get_hotels`, `get_hotel`, `hotel_unit_calendar`.
- `hotel_units` — это вид мест, а не одно место: «двухместный, 10 штук». Цена — за место или с человека, на отдельные даты её меняет `hotel_unit_prices`.
- Занятость считает `_hotel_unit_days`: количество минус `hotel_unit_blocks` минус принятые заявки. Ночь выезда не занята.
- Кому нужны несколько строк, тот блокирует их в одном порядке: объект, вид мест, заявка, отзыв. Другой порядок приведёт к взаимной блокировке.
- `_hotel_unit_booked`, `_hotel_unit_days` и `_hotel_unit_stay` нарочно без security definer и `search_path`: только такие планировщик подставляет в запрос. С ними поиск по датам в 7–20 раз быстрее.
- Сумма, цена и питание записываются в заявку при отправке. Поменяли цену — старые заявки не меняются.
- Владелец без аккаунта (`user_id` пуст) — обычное дело: его ведёт команда. Заявки, на которые владелец не ответит сам, находит `_hotel_needs_staff`: нет ни Telegram, ни писем, аккаунт заблокирован или кабинет выключен. О них пишут команде.
- Личное удалённого аккаунта стирают триггеры `_profiles_forget_hotels` и `_profiles_forget_hotel_messages` (письма и уведомления), а не `delete_own_account()`: он срабатывает и когда аккаунт удаляет команда.
- Адрес и отзыв даёт `_hotel_guest_stayed`: заявка принята, или владелец отменил её в день заезда и позже — гость уже жил.
- Виды жилья и удобства — списки в функциях `_hotel_kinds`, `_hotel_unit_kinds`, `_hotel_amenities`, `_hotel_unit_amenities`, а не таблицы.

- **Код:** `supabase/migrations/20261223040000_cc_hotels.sql`, `supabase/migrations/20261224100000_cc_hotels_answers.sql`, `supabase/migrations/20261224110000_cc_hotels_samples.sql`, `supabase/migrations/20261224120000_cc_health_fixes.sql`
- **Таблицы:** `hotel_hosts`, `hotel_applications`, `hotels`, `hotel_units`, `hotel_unit_prices`, `hotel_unit_blocks`, `hotel_requests`, `hotel_reviews`, `hotel_review_reports`
- **Функции базы:** `_hotels_on`, `_hotel_today`, `_hotel_host_of`, `_hotel_access`, `_hotel_unit_days`, `_hotel_unit_stay`, `_hotel_total`, `_hotel_unit_lock`, `_hotel_parse`, `_hotel_host_notify`, `_hotel_guest_notify`, `_hotel_staff_notify`, `_hotel_host_reachable`, `_hotel_needs_staff`, `_hotel_guest_stayed`, `_hotel_assert_ready`, `_hotel_recalc`, `_profiles_forget_hotels`, `_profiles_forget_hotel_messages`, `hotel_media_used`, `hotel_media_upload_allowed`, `hotels_expire`, `hotels_remind`
- **Флаг:** hotels
- **Приложения:** Родных экранов нет.
- **Подробно:** `docs/hotels.md`, `docs/account-deletion.md`
- **Тесты:** `supabase/tests/cc_hotels_test.sql`, `supabase/tests/cc_hotels_race_test.sql`, `supabase/tests/cc_hotels_answers_test.sql`, `supabase/tests/cc_hotels_samples_test.sql`

### Данные: eSIM

Продажа пакетов eSIM от TransitPay. Человек создаёт заказ, администратор отмечает оплату, фоновая функция покупает пакет, а данные установки хранятся зашифрованными.

- Статусы заказа: `awaiting_payment` → paid → sent → issued; ещё `on_hold`, failed, refunded, cancelled.
- Оплату подтверждает администратор руками через `admin_esim_mark_paid()`: платёжного сервиса нет.
- Не больше трёх неоплаченных заказов у человека. `client_request_id` заказа не меняется, чтобы повтор запроса не купил пакет дважды.
- По миграциям продажа выключена (`sales_enabled` = false), наценка 40 %, цена округляется вверх до цента.
- `esim_installations` хранит только шифротекст. Ключ `ESIM_DATA_KEY` живёт в секретах функций; если его сменить, выданные eSIM не откроются.
- Отказ TransitPay 401 или 403 ставит `esim_settings.paused_reason`, и заказы останавливаются до `admin_esim_resume()`.
- Скидка лиги на eSIM считается триггером при создании заказа.

- **Код:** `drizzle/migrations/0020_cc_esim.sql`, `drizzle/migrations/0021_cc_esim_alert_restore.sql`, `drizzle/migrations/0022_cc_esim_functions.sql`, `drizzle/migrations/0023_cc_esim_video.sql`, `supabase/migrations/20261207150000_cc_xp_rewards.sql`, `src/lib/esim.ts`
- **Таблицы:** `esim_orders`, `esim_packages`, `esim_installations`, `esim_settings`
- **Функции базы:** `esim_destinations`, `esim_packages_for`, `esim_create_order`, `admin_esim_mark_paid`, `esim_claim_orders`, `esim_order_event`, `esim_save_packages`, `my_esim_orders`, `my_esim_installation`, `esim_worker_kick`, `esim_worker_ping`, `admin_esim_save_settings`
- **Edge-функции:** `esim-orders`, `esim-installation`
- **Флаг:** esim_settings.sales_enabled
- **Приложения:** Родных экранов eSIM нет ни на iPhone, ни на Android.
- **Подробно:** `docs/extra.md`
- **Тесты:** `supabase/tests/cc_esim_test.sql`, `e2e/esim.spec.ts`, `e2e/esim-worker.spec.ts`

### Данные: партнёры

Партнёры с логотипом и страницей показываются на главной. Компания может отправить заявку на партнёрство с файлами.

- Карточки партнёров ведёт администратор, включённых читают все.
- Заявку отправляет только вошедший активный человек, до 3 в сутки и до 5 файлов.
- Виды заявки: placement, ad, tours, services, other. Статусы: new, `in_progress`, accepted, declined, spam.
- Файлы лежат в закрытом бакете partner-requests: их видят владелец и команда.
- `partner_requests` закрыта для API полностью. Смена статуса пишется в журнал действий.
- Одобрение заявки не создаёт карточку партнёра само: её заводит администратор.
- Удалён аккаунт — заявка и её файлы стираются с ним (триггер `profiles_forget_partner_requests`).

- **Код:** `drizzle/migrations/0016_cc_partners.sql`, `drizzle/migrations/0030_cc_partner_highlight.sql`, `supabase/migrations/20261112120000_cc_partner_requests.sql`, `supabase/migrations/20270102120000_cc_health_small.sql`, `src/lib/partners.ts`, `src/lib/partnerRequests.ts`
- **Таблицы:** `partners`, `partner_requests`
- **Функции базы:** `admin_save_partner`, `admin_reorder_partners`, `admin_delete_partner`, `submit_partner_request`, `my_partner_requests`, `staff_partner_requests`, `staff_set_partner_request`
- **Приложения:** Родных экранов нет.
- **Подробно:** `docs/partners.md`
- **Тесты:** `supabase/tests/cc_partners_test.sql`, `supabase/tests/cc_partner_highlight_test.sql`, `supabase/tests/cc_partner_requests_test.sql`

### Данные: друзья и поездки

Взаимная дружба, видимость профиля, блокировки, поездка компанией с одной общей заявкой и лента событий друзей.

- Дружба — одна строка на пару (`user_low` < `user_high`) со статусом pending или accepted. Заявка в друзья живёт 60 дней, встречная заявка сразу принимает.
- Для дружбы нужен никнейм. Лимиты: 50 ожидающих заявок и 30 новых за сутки.
- Видимость разделов профиля проверяет `can_see()`: everyone, friends или только владелец. Блокировка прячет людей друг от друга.
- Поездка: gathering → requested → accepted, rejected, completed или cancelled. Статус следует за общей заявкой через триггер на bookings.
- Участника, который пришёл позже, может везти дополнительная заявка («Дополнение к группе»). Её закрытие освобождает место.
- Лента друзей показывает события за 90 дней: поездка, отзыв, желание, дружба.
- Колокольчик — таблица `social_notifications`, она описана в разделе уведомлений.

- **Код:** `supabase/migrations/20261106120000_cc_social.sql`, `drizzle/migrations/0035_cc_social_part1.sql`, `drizzle/migrations/0036_cc_social_part2.sql`, `drizzle/migrations/0037_cc_social_part3.sql`, `src/lib/social.ts`
- **Таблицы:** `friendships`, `user_blocks`, `profile_privacy`, `profile_item_visibility`, `profile_reports`, `group_trips`, `group_trip_members`, `wish_intents`, `wish_match_log`, `social_events`, `social_rate_log`
- **Функции базы:** `send_friend_request`, `respond_friend_request`, `block_user`, `get_traveller_profile`, `can_see`, `save_profile_privacy`, `friends_feed`, `create_group_trip`, `invite_to_trip`, `send_trip_booking`, `get_group_trip`, `report_profile`
- **Edge-функции:** `telegram-notify`
- **Приложения:** На iPhone раздел «Друзья» родной, на Android друзья открываются страницей сайта, а их чат родной.
- **Подробно:** `docs/social.md`
- **Тесты:** `supabase/tests/cc_social_test.sql`

### Данные: опыт и батл

Опыт начисляется за поездки, отзывы, конкурсы, приглашения и подтверждённые походы. Участники «Батла областей» приносят этим опытом очки своей области.

- Весь опыт проходит через `xp_award()` и `_xp_apply()`: строка в `xp_ledger`, новый итог в `traveller_xp`, событие в `xp_events`. Журнал видят только модераторы и администраторы.
- Шесть лиг по общему опыту: Бронза 0, Серебро 300, Золото 1000, Платина 2500, Алмаз 5000, «Легенда Тянь-Шаня» 10 000. Правил 27, достижений 24.
- Отметка организатора даёт опыт сразу. Отметка самого туриста — через 7 дней, если организатор её не оспорил (`xp_award_due` раз в час).
- Заявка на поход (`xp_claims`) с фото проверяется модератором: до 3 ждущих и до 5 за 7 дней, аккаунт старше 7 дней.
- Областей батла 9. Очки области — сумма 50 лучших участников, область можно сменить раз в сезон.
- Опыт превращает в очки батла триггер на `xp_ledger`. Сезоны закрывает `battle_close_seasons()` раз в час, обгоны ищет `battle_track_places()` раз в минуту.
- Модератор меняет опыт до 500 за раз и 2000 в сутки, не себе. У администратора предела нет.
- Забеги игр «Галоп по джайлоо» и «Отара» лежат в `game_runs`. Опыт за них идёт с одним пределом дня и не идёт в батл: это условие триггера на журнале.

- **Код:** `supabase/migrations/20261206100000_cc_xp_core.sql`, `supabase/migrations/20261207130000_cc_xp_auto.sql`, `supabase/migrations/20261207140000_cc_xp_claims.sql`, `supabase/migrations/20261207160000_cc_battle.sql`, `supabase/migrations/20261207210000_cc_battle_feed.sql`, `supabase/migrations/20261207190000_cc_xp_invites_notify.sql`, `src/lib/xp.ts`, `src/lib/battle.ts`
- **Таблицы:** `traveller_xp`, `xp_ledger`, `xp_rules`, `xp_leagues`, `xp_achievements`, `xp_user_achievements`, `xp_auto_achievements`, `xp_booking_completions`, `xp_claims`, `xp_claim_photos`, `xp_events`, `xp_place_tags`, `xp_restrictions`, `battle_regions`, `battle_participants`, `battle_seasons`, `battle_season_points`, `battle_point_rows`, `battle_season_members`, `battle_season_results`, `battle_season_awards`, `battle_region_places`, `battle_overtakes`, `game_runs`
- **Функции базы:** `xp_award`, `xp_reverse`, `xp_award_due`, `xp_events_deliver`, `submit_xp_claim`, `staff_decide_xp_claim`, `staff_undo_xp_claim`, `staff_xp_adjust`, `get_my_xp`, `get_battle`, `battle_join`, `battle_change_region`, `battle_close_seasons`, `battle_track_places`, `battle_season_ending`, `my_game`, `game_start`, `game_finish`, `game_finish_otara`
- **Edge-функции:** `telegram-notify`, `push-notify`
- **Флаг:** battle, battle_nav, xp_claims, league_discounts
- **Приложения:** Батл, опыт и заявки на походы родные на iPhone и Android.
- **Подробно:** `docs/xp.md`, `docs/xp-claims.md`, `docs/battle.md`, `docs/game.md`
- **Тесты:** `supabase/tests/cc_xp_core_test.sql`, `supabase/tests/cc_xp_auto_test.sql`, `supabase/tests/cc_xp_claims_test.sql`, `supabase/tests/cc_battle_test.sql`, `supabase/tests/cc_battle_feed_test.sql`, `supabase/tests/cc_xp_invites_notify_test.sql`

### Данные: билет и паспорт

Билет подтверждённой поездки и паспорт со штампами мест собираются из уже имеющихся данных. Своя таблица одна — время и точка сбора.

- `tour_meeting` хранит время сбора, часовой пояс и координаты точки. Без строки в билете есть только дата и текст места.
- Пишет и читает её организатор тура или администратор: `set_tour_meeting()` и `get_tour_meeting()`.
- `my_tour_tickets()` отдаёт билеты только своих заявок accepted, начиная со вчерашнего дня, не больше 20.
- `my_passport()` ничего не хранит: штамп даёт место завершённого тура или одобренная заявка на поход.
- `my_trip_reminders()` отдаёт предстоящие поездки, напоминания телефон ставит сам.
- Файл билета для Apple Wallet собирает Edge-функция wallet-pass.

- **Код:** `supabase/migrations/20261218150000_cc_wallet_tickets.sql`, `supabase/migrations/20261221100000_cc_passport.sql`, `supabase/migrations/20261218140000_cc_app_chats.sql`, `supabase/functions/wallet-pass/handler.ts`, `ios/Tourricon/Features/Wallet/WalletPass.swift`, `ios/Tourricon/Features/Passport/PassportModel.swift`
- **Таблицы:** `tour_meeting`
- **Функции базы:** `my_tour_tickets`, `set_tour_meeting`, `get_tour_meeting`, `my_passport`, `my_trip_reminders`
- **Edge-функции:** `wallet-pass`
- **Приложения:** На iPhone билет, Apple Wallet и паспорт родные; на Android родные билет с QR-кодом и паспорт.
- **Подробно:** `docs/ios-wallet.md`, `docs/ios-passport.md`
- **Тесты:** `supabase/tests/cc_wallet_tickets_test.sql`, `supabase/tests/cc_passport_test.sql`

### Данные: уведомления

Письма, сообщения Telegram и push сначала ложатся строкой в очередь базы, потом их забирает Edge-функция. Колокольчик на сайте — отдельная таблица без отправки.

- Очередей восемь: `booking_emails`, `contest_emails`, `esim_emails`, четыре `telegram_*_notifications` и `push_notifications`.
- Строка проходит pending → sending → sent или failed. Попыток пять, строка, застрявшая в sending на 15 минут, возвращается. `dedupe_key` не даёт поставить событие дважды.
- `booking_notify()` ставит письмо и Telegram одним вызовом и учитывает выключатели человека: `profiles.notify_email` и `telegram_accounts.notify_bookings`.
- Заблокированному аккаунту о заявках, поездках и магазине не пишут: `booking_notify`, `shop_chat_of` и `telegram_trip_reminders_enqueue` проверяют `is_active_user`. `cc_blocked_messages_test.sql` падает, если новая функция ставит в очередь без проверки.
- Push выбирает адресатов в `_push_enqueue()`: web при включённом флаге `web_push`, ios и android при зарегистрированном телефоне. Флаг `web_push` на приложения не действует.
- Telegram разделён на очереди: заявки, друзья, магазин, переписка с оповещениями о сбоях.
- Опыт, батл и напоминание о поездке приходят не всем каналам одинаково: опыт в приложении выключен по умолчанию, напоминание телефон ставит сам.
- Таблицы `*_settings` хранят адрес функции, секрет задания и время последнего запуска.

- **Код:** `drizzle/migrations/0026_cc_booking_emails.sql`, `drizzle/migrations/0027_cc_telegram.sql`, `supabase/migrations/20261202110000_cc_web_push.sql`, `supabase/migrations/20261218130000_cc_push_devices.sql`, `supabase/migrations/20261222100000_cc_push_android.sql`, `supabase/migrations/20261129180000_cc_worker_schedule.sql`, `src/lib/booking.ts`, `src/lib/push.ts`
- **Таблицы:** `booking_emails`, `booking_email_settings`, `contest_emails`, `contest_email_settings`, `esim_emails`, `telegram_notifications`, `telegram_social_notifications`, `telegram_shop_notifications`, `telegram_chat_notifications`, `telegram_settings`, `telegram_pending_actions`, `push_notifications`, `push_settings`, `push_subscriptions`, `push_devices`, `social_notifications`
- **Функции базы:** `booking_notify`, `booking_emails_claim`, `booking_emails_mark`, `booking_emails_kick`, `telegram_notifications_claim`, `telegram_notify_kick`, `_push_enqueue`, `push_notifications_claim`, `push_notify_kick`, `register_push_device`, `save_push_subscription`, `contest_emails_enqueue`, `my_notifications`
- **Edge-функции:** `booking-emails`, `contest-emails`, `esim-orders`, `telegram-notify`, `telegram-webhook`, `push-notify`
- **Флаг:** web_push (только браузеры)
- **Приложения:** Уведомления и их настройки родные на iPhone и Android; доставка через Apple и Google на настоящих телефонах по `docs/push.md` не проверена.
- **Подробно:** `docs/booking-emails.md`, `docs/telegram.md`, `docs/push.md`, `docs/contests.md`
- **Тесты:** `supabase/tests/cc_booking_emails_test.sql`, `supabase/tests/cc_blocked_messages_test.sql`, `supabase/tests/cc_telegram_test.sql`, `supabase/tests/cc_web_push_test.sql`, `supabase/tests/cc_push_devices_test.sql`, `supabase/tests/cc_push_android_test.sql`, `supabase/tests/cc_worker_schedule_test.sql`

### Данные: настройки сайта

То, чем команда управляет без выкладки: выключатели и флаги новых функций, фон и тексты главной, превью ссылки, страница «О нас», видеоуроки и статьи «В походе».

- В `site_flags` 18 ключей: 4 выключателя сайта (shop, `shop_rent`, `investors_link`, `agents_credit`) и 14 флагов выкатки.
- Выключатель читают по `is_on`. Флаг выкатки — по audience: off, staff, percent, all, и по языкам. По миграциям все 14 флагов выключены.
- Долю посетителей решает страница. Функция базы при percent пропускает всех, при staff проверяет роль.
- `site_flag`(ключ) годится только для четырёх выключателей: для незнакомого ключа она отвечает true.
- Не прочитались — это не «выключено»: сайт держит последние известные и спрашивает снова (`src/lib/siteFlags.ts`).
- Изменение флага человеком пишется в журнал действий, изменение миграцией — нет.
- `home_hero_slides` — слайды прежней главной, на сайте не показываются. Фон хранит `site_hero_media`.
- Открытая главная обновляется сама: триггеры меняют `site_live_signal`, а страница слушает эту строку через Realtime.

- **Код:** `supabase/migrations/20261129221000_cc_flag_rollout.sql`, `supabase/migrations/20261121180000_cc_site_switches.sql`, `drizzle/migrations/0012_cc_living_home.sql`, `drizzle/migrations/0013_cc_living_signal.sql`, `src/lib/siteFlags.ts`, `src/lib/livingHome.ts`, `src/lib/about.ts`, `src/components/admin/SiteSwitches.tsx`
- **Таблицы:** `site_flags`, `home_hero_settings`, `home_hero_slides`, `site_hero_media`, `site_live_signal`, `share_preview`, `about_settings`, `about_team_members`, `about_roadmap_items`, `tutorial_videos`, `hike_guides`
- **Функции базы:** `get_site_flags`, `site_flag`, `admin_set_site_flag`, `admin_set_site_flag_rollout`, `staff_set_shop_rent`, `admin_save_home_hero`, `admin_upsert_hero_media`, `admin_save_share_preview`, `admin_save_about_settings`, `about_public_settings`, `admin_save_tutorial`, `admin_save_hike_guide`, `get_hike_guides`
- **Флаг:** hike_guides (страница /guides)
- **Приложения:** Статьи «В походе» родные на iPhone и Android, флаг `hike_guides` на приложения не действует.
- **Подробно:** `docs/flags.md`, `docs/living-home.md`, `docs/home-hero.md`, `docs/share-preview.md`, `docs/about.md`, `docs/tutorials.md`, `docs/hike-guides.md`
- **Тесты:** `supabase/tests/cc_flag_rollout_test.sql`, `supabase/tests/cc_site_switches_test.sql`, `supabase/tests/cc_living_home_test.sql`, `supabase/tests/cc_living_signal_test.sql`, `supabase/tests/cc_share_preview_test.sql`, `supabase/tests/cc_about_test.sql`, `supabase/tests/cc_tutorials_test.sql`, `supabase/tests/cc_hike_guides_test.sql`

### Данные: журнал команды

Почти все действия администратора и модератора записываются в журнал. Не пишутся предупреждения и запреты в переписке (только блокировка), ответы в чате команды, правка словаря фильтра и захват тура на проверку. Для проверки туров хранятся правки модератора и снимки одобренной версии.

- `admin_audit_log` хранит, кто, что и с чем сделал, старое и новое значение. Читать журнал может только администратор.
- Запись делает `log_admin_action()`, её вызывают 94 функции базы. Напрямую из API писать в журнал нельзя.
- Имя действия — «предмет.действие», например tour.publish, user.block, shop.item.approve.
- `tour_review_snapshots` хранит тур таким, каким его одобрили. `staff_tour_diff()` сравнивает с ним текущую версию.
- Тур на проверке модератор берёт на 30 минут: `tours.review_claimed_by` и `review_claimed_at`.
- Правку модератора организатор видит в `tour_moderation_edits`. Цену модератор не меняет, право на правку даёт администратор.

- **Адреса:** `/admin/log`, `/admin/moderation`
- **Код:** `supabase/migrations/20261102160000_cc_moderators.sql`, `supabase/migrations/20261105180000_cc_moderator_edits.sql`, `supabase/migrations/20261201130000_cc_tour_review_claims.sql`, `supabase/migrations/20261201140000_cc_tour_review_snapshots.sql`, `supabase/migrations/20261201120000_cc_staff_user_card.sql`, `src/lib/admin.ts`, `src/lib/tourDiff.ts`
- **Таблицы:** `admin_audit_log`, `tour_moderation_edits`, `tour_review_snapshots`
- **Функции базы:** `log_admin_action`, `admin_list_audit_log`, `staff_tour_diff`, `staff_claim_tour_review`, `my_tour_moderation_edits`, `staff_user_card`
- **Флаг:** review_diff
- **Приложения:** Админка в приложениях открывается страницей сайта.
- **Подробно:** `docs/moderators.md`
- **Тесты:** `supabase/tests/cc_moderators_test.sql`, `supabase/tests/cc_moderator_edits_test.sql`, `supabase/tests/cc_tour_review_claims_test.sql`, `supabase/tests/cc_tour_review_snapshots_test.sql`, `supabase/tests/cc_staff_user_card_test.sql`

### Данные: ошибки и здоровье

Ошибки сайта пишутся в свою таблицу, проверка раз в 5 минут ищет сбои и сообщает администраторам в Telegram. Всё видно на странице `/admin/health`.

- `app_errors` принимает ошибки браузера через `report_client_error()` и сервера через `report_server_error()`. Второму нужен секрет `SUPABASE_SERVICE_ROLE_KEY` у воркера.
- Есть отдельные лимиты для сервера, вошедших и гостей. Записи живут 30 дней, гостевые 7.
- `ops_check()` ищет: очередь стоит 15 минут, отказы за час, функция молчит, пауза eSIM, больше 30 ошибок за 10 минут, новые ошибки, файл ждёт удаления больше 2 часов.
- Об одном правиле пишет не чаще раза в час, потом сообщает о восстановлении. Состояние хранит `ops_alert_state`.
- Ошибки гостей и заблокированный бот сбоем не считаются.
- Очередь `push_notifications` проверяется и показана на `/admin/health` с остальными. Уведомления, для которых нет ключа, ожиданием не считаются.
- Раз в сутки `ops_check()` пишет, сколько заявок на туры ждут ответа больше 48 часов, если появилась новая.

- **Адреса:** `/admin/health`
- **Код:** `supabase/migrations/20261129210000_cc_app_errors.sql`, `supabase/migrations/20261201160000_cc_app_errors_limits.sql`, `supabase/migrations/20261130120000_cc_ops_alerts.sql`, `supabase/migrations/20261201161000_cc_ops_noise.sql`, `supabase/migrations/20261222130000_cc_trash_retry.sql`, `supabase/migrations/20261224140000_cc_health_rest.sql`, `supabase/migrations/20261130140000_cc_admin_health.sql`, `supabase/migrations/20270102120000_cc_health_small.sql`, `src/lib/errorReport.ts`, `src/lib/errorReport.server.ts`, `src/lib/health.ts`
- **Таблицы:** `app_errors`, `ops_alert_state`
- **Функции базы:** `report_client_error`, `report_server_error`, `app_errors_purge`, `ops_check`, `admin_health`, `admin_push_devices_health`, `admin_xp_events_health`
- **Edge-функции:** `telegram-notify`
- **Приложения:** Родных экранов нет.
- **Подробно:** `docs/errors.md`, `docs/health.md`
- **Тесты:** `supabase/tests/cc_app_errors_test.sql`, `supabase/tests/cc_ops_alerts_test.sql`, `supabase/tests/cc_admin_health_test.sql`, `e2e/admin-health.spec.ts`, `e2e/ops-alerts.spec.ts`

## Edge-функции

### Edge-функции Supabase

Серверный код вне сайта: вход через мессенджеры, отправка писем, Telegram и push, покупка eSIM, билет Apple Wallet. Всё, что требует секретного ключа, живёт здесь.

- Функций 11, счёт по папкам `supabase/functions` без _shared. Общих модулей в _shared 13.
- У всех в `supabase/config.toml` стоит `verify_jwt` = false: каждая функция проверяет вызов сама.
- Функции очередей пускают трёх: сервисный ключ, заголовок x-cron-secret из таблицы настроек или сессию человека через `*_ping` (не чаще раза в 10 секунд). contest-emails сессию не принимает.
- Любое изменение в `supabase/functions` или config.toml в main выкладывает все функции разом.
- Без своих секретов функция ничего не отправляет и отвечает «не настроено», очередь ждёт. Исключение — push: если ключи есть хотя бы у одного канала, строка только для телефонов без своего ключа сразу получает failed. Без всех ключей очередь тоже ждёт.
- Правила решает база: функции лишь забирают задания, говорят с внешним сервисом и сообщают итог.

- **Код:** `supabase/config.toml`, `.github/workflows/deploy-functions.yml`, `supabase/functions/_shared/telegram-api.ts`, `supabase/functions/_shared/oidc.ts`, `supabase/functions/_shared/transitpay.ts`
- **Edge-функции:** `apple-auth`, `booking-emails`, `contest-emails`, `esim-installation`, `esim-orders`, `push-notify`, `telegram-auth`, `telegram-notify`, `telegram-webhook`, `wallet-pass`, `whatsapp-auth`
- **Подробно:** `docs/deploy.md`
- **Тесты:** `e2e/support/apns.test.mjs`, `e2e/support/fcm.test.mjs`, `e2e/support/push-notify.test.mjs`, `e2e/support/wallet-pass.test.mjs`

### Функция booking-emails

Отправляет письма из очереди `booking_emails` через Resend: о заявках на туры и на жильё, напоминания, ответ модерации тура, спор об отметке поездки.

- Запускают страница после действия и задание booking-emails-kick раз в минуту, если есть работа.
- Видов писем 14, тексты на трёх языках: туры — в `templates.ts`, жильё — в `hotels.ts`. Письма о жилье функция просит сама (`p_hotels`).
- Один запуск идёт до 50 секунд, по умолчанию 2 письма в секунду (`RESEND_RPS`).
- Idempotency-Key равен `dedupe_key`: повтор после сбоя не доставит письмо дважды.
- Между попытками паузы нет: неудавшееся письмо забирается снова в том же запуске, и пять попыток могут кончиться за секунды.
- Секреты: `RESEND_API_KEY` и `EMAIL_FROM`.

- **Код:** `supabase/functions/booking-emails/index.ts`, `supabase/functions/booking-emails/templates.ts`, `supabase/functions/booking-emails/hotels.ts`, `supabase/functions/_shared/stay-texts.ts`, `supabase/functions/_shared/message-format.ts`, `supabase/functions/_shared/tour-rejection.ts`, `supabase/functions/_shared/league-discount.ts`
- **Функции базы:** `booking_emails_claim`, `booking_emails_mark`, `booking_emails_mark_run`, `booking_emails_ping`
- **Edge-функции:** `booking-emails`
- **Подробно:** `docs/booking-emails.md`
- **Тесты:** `supabase/tests/cc_booking_emails_test.sql`, `supabase/tests/cc_hotels_answers_test.sql`, `e2e/booking-emails.spec.ts`, `e2e/booking-nudges.spec.ts`, `e2e/hotels-answers.spec.ts`

### Функция contest-emails

Отправляет письма конкурсов: одобрение и отказ работе, начало голосования, итоги, победа, анонс. Обрабатывает отписку от новостей.

- Запускает только задание contest-emails раз в минуту или сервисный ключ. Запуска со страницы нет.
- `contest_emails_enqueue()` превращает события `contest_events` в письма прямо перед отправкой.
- Письмо пропускается, если человек заблокирован, у него нет подтверждённой почты или статус работы уже другой. Отписка отменяет только анонсы новых конкурсов.
- GET ?`unsubscribe=<токен>` ведёт на страницу отписки, POST отписывает сразу, без входа.
- Без `RESEND_API_KEY` отвечает ошибкой 500, очередь ждёт.

- **Код:** `supabase/functions/contest-emails/index.ts`, `supabase/functions/contest-emails/templates.ts`, `drizzle/migrations/0008_cc_contests_admin_emails.sql`
- **Функции базы:** `contest_emails_claim`, `contest_emails_mark`, `contest_emails_kick`, `contest_emails_mark_run`, `contest_news_unsubscribe`
- **Edge-функции:** `contest-emails`
- **Подробно:** `docs/contests.md`
- **Тесты:** `supabase/tests/cc_contests_admin_emails_test.sql`, `e2e/contests-admin.spec.ts`

### Функция telegram-notify

Отправляет сообщения из четырёх очередей Telegram и удаляет файлы, которые корзина решила стереть.

- Запускают страница после действия, telegram-webhook после кнопки в чате и задание telegram-notify-kick раз в минуту.
- За проход берёт очереди по порядку: заявки, друзья, магазин, переписка.
- Не чаще одного сообщения в секунду в один чат и 25 в секунду всего.
- Ответ 403 или «chat not found» помечает чат заблокированным, повторов больше нет.
- Удаление файлов из `storage_purge` идёт первым и работает даже без токена бота.
- В очередях заявок, магазина и переписки функция запрашивает только те виды сообщений, которые умеет писать, новые ждут новой версии. Очередь друзей (`telegram_social_claim`) отдаёт все виды: там новую версию функции выкладывают раньше, чем база начнёт ставить новый вид.
- Секрет: `TELEGRAM_BOT_TOKEN`.

- **Код:** `supabase/functions/telegram-notify/index.ts`, `supabase/functions/telegram-notify/templates.ts`, `supabase/functions/telegram-notify/social.ts`, `supabase/functions/telegram-notify/shop.ts`, `supabase/functions/telegram-notify/chat.ts`, `supabase/functions/telegram-notify/trash.ts`
- **Функции базы:** `telegram_notifications_claim`, `telegram_social_claim`, `telegram_shop_claim`, `telegram_chat_claim`, `telegram_notifications_mark`, `telegram_mark_run`, `telegram_notifications_ping`, `trash_files_claim`, `trash_files_done`
- **Edge-функции:** `telegram-notify`
- **Подробно:** `docs/telegram.md`, `docs/trash.md`
- **Тесты:** `supabase/tests/cc_telegram_test.sql`, `e2e/telegram.spec.ts`, `e2e/kochkor-telegram.spec.ts`, `e2e/ops-alerts.spec.ts`

### Функция telegram-webhook

Принимает всё, что люди пишут боту и нажимают под сообщениями. Организатор подтверждает или отклоняет заявку прямо в чате.

- Вызов проверяется по заголовку X-Telegram-Bot-Api-Secret-Token.
- `/start` с одноразовым токеном привязывает чат к аккаунту, `/stop` выключает уведомления, `/help` показывает справку.
- «Отклонить» просит причину и ждёт её 30 минут в `telegram_pending_actions`.
- Статус меняет `telegram_change_booking_status()` по тем же правилам, что на сайте.
- POST `/setup` настраивает бота: имя, вебхук, команды, кнопку меню. Его вызывает администратор кнопкой в админке.
- При ошибке отвечает 200, чтобы Telegram не повторял одно обновление бесконечно.

- **Код:** `supabase/functions/telegram-webhook/index.ts`, `supabase/functions/telegram-webhook/texts.ts`, `supabase/functions/_shared/telegram-api.ts`, `src/components/admin/TelegramSetupCard.tsx`
- **Функции базы:** `telegram_link_chat`, `telegram_chat_user`, `telegram_change_booking_status`, `telegram_booking_brief`, `telegram_chat_state`, `telegram_set_notify`, `telegram_set_bot`
- **Edge-функции:** `telegram-webhook`
- **Подробно:** `docs/telegram.md`, `docs/telegram-mini-app.md`
- **Тесты:** `supabase/tests/cc_telegram_test.sql`, `e2e/telegram.spec.ts`

### Функция telegram-auth

Входит в аккаунт и привязывает Telegram: через страницу согласия Telegram и внутри мини-приложения. Возвращает одноразовый токен, который сайт меняет на обычную сессию Supabase.

- `/start` создаёт запрос входа, `/callback` завершает его, `/miniapp` проверяет подпись данных запуска мини-приложения.
- Запрос живёт 15 минут, одноразовый, с PKCE и nonce. Подпись токена проверяется по ключам Telegram.
- Новый человек получает служебный адрес `tg<id>`@users.tourricon.app и профиль.
- Чужой Telegram привязать нельзя: ответ `other_account`.
- Вернуться можно только на свой адрес. Маска общего домена вроде `*.workers.dev` игнорируется.
- Секреты: `TELEGRAM_CLIENT_ID`, `TELEGRAM_CLIENT_SECRET`, `SITE_URL`, для мини-приложения `TELEGRAM_BOT_TOKEN`.

- **Код:** `supabase/functions/telegram-auth/index.ts`, `supabase/functions/_shared/oidc.ts`, `supabase/functions/_shared/telegram-webapp.ts`, `src/lib/telegram.ts`, `src/routes/auth.telegram.callback.ts`
- **Функции базы:** `telegram_sign_in`, `telegram_set_avatar`, `telegram_chat_state`
- **Edge-функции:** `telegram-auth`
- **Приложения:** Приложения открывают этот вход страницей сайта.
- **Подробно:** `docs/telegram.md`, `docs/telegram-mini-app.md`
- **Тесты:** `supabase/tests/cc_telegram_test.sql`, `e2e/telegram.spec.ts`, `e2e/telegram-miniapp.spec.ts`

### Функция whatsapp-auth

Два способа входа: человек сам пишет нам код из своего WhatsApp (бесплатно) или получает шестизначный код шаблоном Meta (платно). На сайте вход закрыт, пока сборка идёт без `VITE_WHATSAPP_LOGIN`=on.

- Сообщением: `/msg-start` выдаёт код и ссылку, Meta присылает сообщение на `/webhook`, страница опрашивает `/msg-poll`.
- По коду: `/start` отправляет код, `/verify` проверяет его.
- Лимиты кодов: раз в 60 секунд, 5 в час и 10 в сутки на номер, 500 в сутки на весь сайт. Код живёт 10 минут.
- Вебхук проверяет подпись X-Hub-Signature-256.
- Номера и коды не пишутся в логи, код хранится как HMAC.
- `/health` показывает, какой способ настроен.

- **Код:** `supabase/functions/whatsapp-auth/index.ts`, `supabase/functions/whatsapp-auth/message.ts`, `supabase/functions/whatsapp-auth/code.ts`, `supabase/functions/whatsapp-auth/common.ts`, `src/lib/whatsapp.ts`, `src/components/admin/WhatsAppSetup.tsx`
- **Функции базы:** `whatsapp_code_issue`, `whatsapp_code_sent`, `whatsapp_code_check`, `whatsapp_request_issue`, `whatsapp_request_confirm`, `whatsapp_request_poll`, `whatsapp_sign_in_identity`, `whatsapp_user_by_phone`, `whatsapp_user_by_bsuid`
- **Edge-функции:** `whatsapp-auth`
- **Флаг:** VITE_WHATSAPP_LOGIN
- **Приложения:** Приложения открывают этот вход страницей сайта.
- **Подробно:** `docs/whatsapp.md`
- **Тесты:** `supabase/tests/cc_whatsapp_test.sql`, `supabase/tests/cc_whatsapp_message_test.sql`, `e2e/whatsapp.spec.ts`, `e2e/whatsapp-message.spec.ts`

### Функция apple-auth

Хранит токен входа через Apple и отзывает его у Apple, когда человек удаляет аккаунт. Этого требуют правила App Store.

- `/store` меняет код приложения на токен и сохраняет его, если Apple ID принадлежит этому аккаунту.
- `/revoke` раз в 5 минут запускает `apple_revoke_kick()`, пока в очереди есть токены. До 8 попыток с растущей паузой.
- Успешно отозванный токен удаляется из базы.
- Без трёх секретов `APPLE_TEAM_ID`, `APPLE_KEY_ID` и `APPLE_PRIVATE_KEY` очередь ждёт.
- `/store` вызывает приложение iPhone сразу после входа (`ios/Tourricon/Core/Backend/AppleSignIn.swift`). Пока вход через Apple не включён, токенов в базе нет.
- По решению владельца вход через Apple предусмотрен только в приложении iPhone.

- **Код:** `supabase/functions/apple-auth/index.ts`, `supabase/migrations/20261218120000_cc_apple_sign_in.sql`
- **Функции базы:** `apple_token_save`, `apple_revocations_claim`, `apple_revocations_mark`, `apple_revoke_kick`
- **Edge-функции:** `apple-auth`
- **Приложения:** iPhone отправляет код Apple после входа; Android вход через Apple не использует.
- **Подробно:** `docs/apple-sign-in.md`, `docs/account-deletion.md`
- **Тесты:** `supabase/tests/cc_apple_sign_in_test.sql`, `e2e/apple.spec.ts`

### Функция esim-orders

Обновляет каталог и баланс TransitPay, покупает оплаченные пакеты, следит за выдачей и отправляет письма об eSIM.

- Порядок запуска: каталог, если старше 6 часов; баланс, если старше 15 минут; заказы до 50 секунд; письма.
- Запускают страницы вошедших людей и задание esim-worker-kick. Задание срабатывает только при ждущем заказе или письме, поэтому без посетителей каталог и баланс не обновляются.
- После потерянного ответа тот же заказ уходит с тем же `client_request_id`, чтобы не купить дважды.
- Данные установки шифруются здесь же, в базу и логи открытый текст не попадает.
- Ответ 401 или 403 ставит продажу на паузу, администратор получает письмо.
- Секреты: `TRANSITPAY_API_KEY`, `ESIM_DATA_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`.

- **Код:** `supabase/functions/esim-orders/index.ts`, `supabase/functions/esim-orders/templates.ts`, `supabase/functions/_shared/transitpay.ts`, `supabase/functions/_shared/esim-crypto.ts`, `drizzle/migrations/0022_cc_esim_functions.sql`
- **Функции базы:** `esim_worker_state`, `esim_claim_orders`, `esim_order_event`, `esim_save_packages`, `esim_save_balance`, `esim_pause`, `esim_emails_claim`, `esim_emails_mark`, `esim_worker_ping`, `esim_mark_run`
- **Edge-функции:** `esim-orders`
- **Подробно:** `docs/extra.md`
- **Тесты:** `supabase/tests/cc_esim_test.sql`, `e2e/esim-worker.spec.ts`

### Функция esim-installation

Показывает покупателю код установки его выданной eSIM на странице «Мои eSIM».

- Спрашивает базу от имени самого человека через `my_esim_installation()`: чужой или не выданный заказ не вернётся.
- Расшифровывает ответ ключом `ESIM_DATA_KEY` и отдаёт с запретом кэширования.
- В логи попадает только номер заказа.
- Вызывает её `src/lib/esim.ts`.

- **Код:** `supabase/functions/esim-installation/index.ts`, `supabase/functions/_shared/esim-crypto.ts`, `src/lib/esim.ts`
- **Функции базы:** `my_esim_installation`
- **Edge-функции:** `esim-installation`
- **Подробно:** `docs/extra.md`
- **Тесты:** `supabase/tests/cc_esim_test.sql`, `e2e/esim.spec.ts`

### Функция push-notify

Отправляет одну строку очереди на все устройства человека: браузеры по Web Push, iPhone через Apple, Android через Firebase.

- Запускают страница (только при включённом флаге `web_push`) и задание push-notify-kick раз в минуту.
- Уведомление считается отправленным, если дошло хотя бы на одно устройство.
- Повтор идёт через 1, 4, 9 и 16 минут, после пятой попытки строка получает failed.
- Подписка браузера удаляется при ответе 404 или 410 или после пяти неудач. Телефон удаляется, если Apple или Google не знают его токен.
- Отказ из-за нашего ключа телефон не трогает: ошибка видна в `push_settings` и на `/admin/health`.
- Секреты: `VAPID_PUBLIC_KEY` и `VAPID_PRIVATE_KEY`; `APNS_KEY_P8`, `APNS_KEY_ID`, `APNS_TEAM_ID`; `FCM_SERVICE_ACCOUNT`.
- Библиотека webcrypto-web-push закреплена на 2.0.0 здесь и в `package.json`, версии меняют вместе.

- **Код:** `supabase/functions/push-notify/index.ts`, `supabase/functions/push-notify/templates.ts`, `supabase/functions/_shared/apns.ts`, `supabase/functions/_shared/fcm.ts`, `supabase/functions/_shared/xp-texts.ts`, `supabase/functions/_shared/stay-texts.ts`, `src/lib/push.ts`
- **Функции базы:** `push_notifications_claim`, `push_notifications_mark`, `push_subscription_report`, `push_device_report`, `push_apns_report`, `push_fcm_report`, `push_mark_run`, `push_notifications_ping`
- **Edge-функции:** `push-notify`
- **Флаг:** web_push (только браузеры)
- **Приложения:** Приложения регистрируют телефон через `register_push_device()`.
- **Подробно:** `docs/push.md`
- **Тесты:** `supabase/tests/cc_web_push_test.sql`, `supabase/tests/cc_push_devices_test.sql`, `supabase/tests/cc_push_android_test.sql`, `e2e/push-notify.spec.ts`, `e2e/support/apns.test.mjs`, `e2e/support/fcm.test.mjs`, `e2e/support/push-notify.test.mjs`

### Функция wallet-pass

Собирает и подписывает билет подтверждённой заявки для Apple Wallet. Без сертификата отвечает «не настроено», и приложение прячет кнопку.

- GET `/status` доступен всем и говорит, настроена ли функция и до какой даты действует сертификат.
- POST с `booking_id` требует сессию туриста. Чья это заявка, решает база в `my_tour_tickets()`.
- Чужая, неподтверждённая и несуществующая заявка дают один ответ 404.
- Сервисный ключ функция не использует, в Apple ничего не отправляет.
- Секреты: `WALLET_PASS_CERT` и `WALLET_PASS_KEY`. В таблице секретов `docs/deploy.md` их нет, они описаны в `docs/ios-wallet.md`.

- **Код:** `supabase/functions/wallet-pass/index.ts`, `supabase/functions/wallet-pass/handler.ts`, `supabase/functions/_shared/pkpass.ts`, `supabase/functions/_shared/apple-wwdr.ts`, `supabase/functions/_shared/pass-images.ts`, `ios/Tourricon/Features/Wallet/WalletPass.swift`
- **Функции базы:** `my_tour_tickets`
- **Edge-функции:** `wallet-pass`
- **Приложения:** Вызывает только приложение iPhone. На Android билет рисует само приложение.
- **Подробно:** `docs/ios-wallet.md`
- **Тесты:** `supabase/tests/cc_wallet_tickets_test.sql`, `e2e/support/wallet-pass.test.mjs`

## По шагам

### Добавить новую таблицу

1. Создать файл `supabase/migrations/<время>_cc_<что>.sql`. Время должно быть позже последней слитой миграции: порядок проверяет `scripts/migration-marks-guard.mjs`.
2. Написать create table, включить RLS (`alter table … enable row level security`) и сразу `revoke all on public.<таблица> from anon, authenticated`.
3. Выдать только нужные grant. Если таблица открыта для чтения, добавить политику. Если нет, оставить без прав и работать через функции.
4. Решить, что будет со строками при удалении аккаунта: on delete cascade, on delete set null с очисткой личного в триггере `profiles_forget…` или отказ в `delete_own_account()`. Файлы стёртого аккаунта ставить в `storage_purge`.
5. Последней строкой файла записать отметку: `insert into public.cc_migration_marks(name) values ('<имя файла без .sql>') on conflict do nothing;`
6. Внести таблицу и её права в раздел 5 файла `supabase/tests/cc_grants_test.sql` и написать свой тест `supabase/tests/cc_<что>_test.sql`.
7. Запустить `scripts/sql-tests.sh` и `scripts/gen-types.sh` с локальным Postgres, закоммитить новый `src/integrations/supabase/types.ts`.
8. Применить миграцию к рабочей базе, затем слить pull request.

### Добавить новую функцию базы

1. Объявить функцию security definer с set `search_path` = public. Первым действием вызвать `assert_active_user()`, `assert_moderator()` или `assert_admin()`, для раздела под флагом ещё и проверку флага.
2. Ошибки бросать в виде «код: текст» с errcode и hint: по коду сайт показывает перевод (`src/i18n/dbErrors.en.ts`, `src/i18n/dbErrors.ky.ts`).
3. Каждому UPDATE и DELETE дать WHERE. Для всех строк намеренно писать where true.
4. Закрыть функцию: `revoke all on function public.<имя>(<типы>) from public, anon, authenticated`, затем grant execute нужной роли.
5. Если функцию должен вызывать гость, добавить её с аргументами в список `supabase/tests/cc_guest_functions_test.sql`.
6. Действие команды записать через `log_admin_action()`.
7. Если меняется набор аргументов старой функции, сначала drop function, потом create и снова права: create or replace с другим набором аргументов создаст вторую функцию.
8. Пересоздать `types.ts` и вызывать функцию через rpc() из `src/lib/rpc.ts`. На случай ещё не применённой миграции обработать ошибку проверкой `isMissingFunction()`.

### Применить миграцию и выложить изменения

1. Открыть pull request. Checks проверяет отметку и порядок миграций, собирает чистую базу, гоняет SQL-тесты, сверяет `types.ts` и запускает тесты в браузере.
2. Применить текст миграции целиком к рабочей базе руками (SQL-редактор Supabase). Файл выполняется одной транзакцией.
3. Слить pull request в main.
4. Workflow Deploy запускает `scripts/migrations-applied.mjs`. Нет отметки хотя бы одной миграции — запуск красный, сайт остаётся на прошлой версии: применить её и запустить Deploy снова.
5. Deploy собирает сайт, выкладывает воркер и проверяет tourricon.com. При провале проверки возвращает прошлую версию.
6. Если менялись `supabase/functions` или `supabase/config.toml`, workflow Deploy functions отдельно выкладывает все 11 функций.

### Письма о заявках: от события до отправки

1. Заявка создана или сменила статус: триггер `bookings_queue_emails` вызывает `booking_emails_queue()`.
2. `booking_notify()` ставит письмо в `booking_emails`, если есть адрес и письма не выключены, и сообщение в `telegram_notifications`, если бот подключён.
3. О публикации и отказе тура письмо ставит отложенный триггер `tours_moderation_notify`, напоминания — `booking_nudges()` раз в час.
4. Страница сразу зовёт booking-emails (`kickBookingEmails`). Функция проверяет `booking_emails_ping()`: не чаще раза в 10 секунд.
5. Если страница закрыта, задание booking-emails-kick раз в минуту видит pending и зовёт функцию с x-cron-secret.
6. `booking_emails_claim()` переводит до 20 строк в sending и увеличивает attempts.
7. Функция собирает письмо, отправляет в Resend и вызывает `booking_emails_mark()`: sent, снова pending или после пятой попытки failed.

### Сообщения Telegram: четыре очереди

1. База ставит строку в одну из очередей: `telegram_notifications` (заявки и туры), `telegram_social_notifications` (друзья), `telegram_shop_notifications` (магазин), `telegram_chat_notifications` (переписка, жалобы, сбои).
2. Строка появляется, только если у человека есть `chat_id`, `bot_can_message`, нет `bot_blocked_at` и включён нужный выключатель.
3. Запуск дают страница (`kickNotifications`, `kickTelegramNotifications`, `kickChatNotifications`), telegram-webhook после кнопки и задание telegram-notify-kick раз в минуту.
4. telegram-notify сначала удаляет файлы из `storage_purge`, потом забирает все четыре очереди. Виды, которых версия функции не знает, база не отдаёт; исключение — очередь друзей, она отдаёт всё.
5. После отправки вызывает `*_mark`. Ответ 403 помечает чат заблокированным и закрывает строку без повторов.
6. Строка, застрявшая в sending на 15 минут, возвращается в pending при следующем claim.

### Push-уведомления: браузер, iPhone, Android

1. Устройство регистрируется: браузер через `save_push_subscription()`, телефон через `register_push_device()`. До 10 устройств каждого рода на аккаунт.
2. Событие или напоминание о поездке (`push_trip_reminders_enqueue`, задание push-trip-reminders) вызывает `_push_enqueue()` через триггеры `bookings_push_new`, `bookings_push`, `booking_messages_push` и `social_notifications_push` или через `xp_events_deliver()`.
3. Функция проверяет активность аккаунта и категорию, выбирает targets (web, ios, android) и ставит одну строку в `push_notifications`. Если устройств нет, строки нет.
4. Задание push-notify-kick раз в минуту зовёт push-notify. Страница запускает её сразу, только если флаг `web_push` не off.
5. `push_notifications_claim()` отдаёт строку вместе со всеми устройствами. Функция шлёт каждому на языке этого устройства.
6. `push_subscription_report()` и `push_device_report()` удаляют мёртвые устройства. `push_notifications_mark()` закрывает строку или назначает повтор через attempts² минут.

### Письма конкурсов

1. Смена стадии конкурса пишет событие в `contest_events` (триггер `contests_recalc_and_events`), одобрение и отказ работе ставят письмо триггером `contest_entries_emails`.
2. Задание contest-emails раз в минуту вызывает `contest_emails_kick()`. Та сначала разбирает события через `contest_emails_enqueue()`.
3. Если есть pending, база зовёт Edge-функцию contest-emails с x-cron-secret.
4. `contest_emails_claim()` отбрасывает письма заблокированных, анонсы для отписанных и устаревшие письма, остальное отдаёт пачкой.
5. Функция отправляет через Resend и отмечает итог через `contest_emails_mark()`.

### Заказ eSIM от оплаты до установки

1. Человек создаёт заказ `esim_create_order()`: статус `awaiting_payment`, команда получает письмо.
2. Администратор проверяет оплату и нажимает «Оплачен»: `admin_esim_mark_paid()`, статус paid.
3. esim-orders забирает заказ (`esim_claim_orders`, замок на 2 минуты), проверяет цену и наличие пакета и отправляет заказ в TransitPay.
4. Статус sent: функция опрашивает TransitPay с растущей паузой. Значение ответа решает `esim_order_event()`.
5. Issued: данные установки шифруются в `esim_installations`, статус issued, покупателю письмо `order_ready`.
6. Отказ: при failed администратор получает письмо о возврате (`admin_refund_due`), покупатель — письмо об отказе. При `on_hold` администратор получает письмо о задержке (`admin_hold`), и заказ ждёт его решения.
7. Покупатель открывает «Мои eSIM», функция esim-installation расшифровывает его данные.

### Опыт и его уведомления

1. Завершение заявки, отзыв, работа конкурса или приглашение вызывает триггер (`bookings_xp_auto`, `reviews_xp_auto`, `contest_entries_xp_auto`, `xp_ledger_invites`).
2. Опыт пишет `xp_award()`: строка в `xp_ledger`, новый итог в `traveller_xp`. Триггер на `xp_ledger` добавляет очки сезона батла участнику.
3. Отметка самого туриста ждёт 7 дней. `xp_award_due()` раз в час начисляет её, если организатор не оспорил.
4. Новая лига, достижение или решение по походу кладут строку в `xp_events`.
5. `xp_events_deliver()` раз в 5 минут разносит события в колокольчик, Telegram и push. Событие без доставки повторяется до 5 раз, ошибка пишется в `app_errors`.
6. Если батл закрыт для человека или он выключил «Батл и опыт», событие получает отметку skipped.

### Удаление тура, товара или магазина и его файлов

1. Удаление ставит `tours.deleted_at`, для товара и магазина создаёт строку в trash. Тур с открытыми заявками база удалить не даёт.
2. Строка trash получает срок `purge_after` через 14 дней. Вернуть можно через `trash_restore()`.
3. `trash_daily()` в 04:20 UTC предупреждает за 2 дня в Telegram и стирает то, чей срок вышел.
4. Тур, на который были заявки, не стирается и остаётся в корзине скрытым.
5. При стирании пути файлов попадают в `storage_purge`.
6. telegram-notify удаляет файлы через Storage API и вызывает `trash_files_done()`. Не удалился — остаётся в списке и пробуется снова, не реже раза в час; ждёт дольше 2 часов — администраторам приходит оповещение.

### Добавить новый вид сообщения в очередь

1. В миграции пересоздать ограничение `<очередь>_kind_check` со всеми старыми видами и новым. Старый список брать из последней миграции. У `booking_emails` есть второе ограничение, `booking_emails_subject_check`: письмо обязано ссылаться на заявку на тур или на тур. Для письма о другом предмете нужны своя колонка и новое условие.
2. Для `booking_emails` и `telegram_notifications` добавить в claim новый аргумент со значением false: старая версия функции новый вид не получит. Для очередей магазина и переписки виды передаются списком `p_kinds`. У очереди друзей (`telegram_social_claim`) такого списка нет: сначала выложите функцию с новым текстом, потом ставьте в очередь новый вид.
3. Поставить строку в очередь в функции или триггере с уникальным `dedupe_key` и всеми данными текста в data.
4. Добавить текст на трёх языках в шаблон Edge-функции и новый набор аргументов первым в список CLAIMS: на базе без миграции функция получит 404 и возьмёт прежний набор.
5. Для push добавить вид в `push_notifications_kind_check`, в `templates.ts`, TTL и маршрут для приложений.
6. Применить миграцию до слияния: функции из main выкладываются сами.

### Как закрыт доступ к данным

1. Права по умолчанию Supabase открывают новый объект всем, поэтому миграция делает revoke.
2. Таблица либо закрыта полностью (91 таблица без политик), либо открыта на чтение политикой RLS: опубликованные туры, свои заявки, свой профиль.
3. Действие выполняет функция security definer. Она читает auth.uid(), проверяет роль и состояние, а не доверяет данным страницы.
4. Функции очередей и заданий может вызвать только `service_role`. Edge-функции используют сервисный ключ, но чужие данные запрашивают от имени самого человека (esim-installation, wallet-pass).
5. Файлы закрывают политики storage.objects: папка с id владельца, тип файла, активный аккаунт, для закрытых бакетов ещё и команда.
6. Проверяют это `cc_grants_test.sql`, `cc_guest_functions_test.sql` и `cc_dual_mode_test.sql`.

## На чём легко ошибиться

- Supabase открывает каждую новую таблицу и функцию гостю и вошедшему. Забытый revoke превращает закрытое в открытое: так до 06.11.2026 любой мог выставить себе `is_admin` (`supabase/migrations/20261106200000_cc_grants_hardening.sql`).
- Применённые миграции и папку `drizzle/migrations` не правят. Любое изменение — новый файл в `supabase/migrations` (`AGENTS.md`).
- Сверка миграций перед выкладкой держится на секрете `SUPABASE_SERVICE_ROLE_KEY` в GitHub. Уберут его — при `MIGRATIONS_WITHOUT_KEY`: skip Deploy только предупредит, и забытая миграция доведёт код без базы до посетителей (`.github/workflows/deploy.yml`).
- Имя новой миграции должно быть позже последней слитой. Если другой pull request слили раньше, переименовать надо и файл, и имя в отметке (`scripts/migration-marks-guard.mjs`).
- Рабочая база отвергает UPDATE и DELETE без WHERE, а локальная и CI нет. Запрос по всем строкам пишут с where true (`supabase/tests/cc_update_where_test.sql`).
- create or replace function с другим набором аргументов создаёт вторую функцию, а не заменяет первую. Сейчас перегрузок в базе нет ни одной, это надо сохранить (`supabase/tests/cc_guest_functions_test.sql`).
- Неудавшееся письмо или сообщение Telegram возвращается в pending без паузы, и тот же запуск берёт его снова. Короткий сбой Resend или Telegram может исчерпать пять попыток за секунды; пауза есть только у push (`supabase/functions/booking-emails/index.ts`, `supabase/migrations/20261202110000_cc_web_push.sql`).
- `ops_check()` следит за очередью `push_notifications` и функцией push-notify, но молчит, пока ни один ключ (VAPID, APNs, Firebase) ни разу не был задан: уведомления тогда просто ждут (`supabase/migrations/20261224140000_cc_health_rest.sql`).
- Пока флаг `web_push` равен off, страница не запускает push-notify даже для приложений. Уведомления на телефоны ждут задания до минуты (`push_notifications_ping` в `supabase/migrations/20261202110000_cc_web_push.sql`).
- Задание esim-worker-kick срабатывает только при ждущем заказе или письме. Каталог и баланс TransitPay без посетителей не обновляются (`supabase/migrations/20261129180000_cc_worker_schedule.sql`).
- Файлы стёртых туров, товаров и аккаунтов удаляет функция telegram-notify. Если её отключить, Storage будет расти (`supabase/functions/telegram-notify/trash.ts`).
- `ESIM_DATA_KEY` менять нельзя: все выданные eSIM перестанут открываться (`docs/deploy.md`, `supabase/functions/_shared/esim-crypto.ts`).
- `site_flag`(ключ) отвечает true для незнакомого ключа и читает `is_on`. Для новых флагов выкатки её использовать нельзя, проверяют audience (`supabase/migrations/20261129221000_cc_flag_rollout.sql`, `src/lib/siteFlags.ts`).
- При audience = percent база пропускает всех: долю посетителей знает только страница. Скрытая функция с открытым флагом percent доступна прямым вызовом (`docs/flags.md`).
- Новый флаг требует пересоздать `site_flags_key_check` со всеми прежними ключами. Пропущенный ключ сломает чужую функцию (`docs/flags.md`).
- Правка опубликованного тура организатором снимает его с сайта до новой проверки. Правка опубликованного товара с сайта не снимает (`save_tour`, `seller_save_shop_item` в миграциях).
- Уведомления магазина идут только в Telegram: `shop_account_notify()` молча выходит, если бот не подключён. Гость без Telegram узнает об ответе магазина, только открыв свои заявки (`supabase/migrations/20261120100000_cc_shop_sellers.sql`).
- «Отели» держатся на частях магазина: очередь `telegram_shop_notifications`, функции `shop_account_notify`, `shop_lang`, `shop_text`, `shop_text_list`. Меняя их, проверяйте оба раздела (`supabase/migrations/20261120100000_cc_shop_sellers.sql`, `supabase/migrations/20261223040000_cc_hotels.sql`).
- Вид type-hotels нельзя просто включить или удалить: на его slug смотрят триггер `tour_categories_not_hotels`, сайт и оба приложения (`src/lib/hotelsCategory.ts`, `supabase/migrations/20261222130000_cc_hotels_replace_homes.sql`).
- `delete_own_account()` проверяет открытые заявки на туры, в магазине и на жильё по отдельности. Новый раздел с заявками надо добавить туда же, а в триггер на удаление профиля — закрытие таких заявок, иначе люди останутся ждать (`supabase/migrations/20270101120000_cc_account_erasure.sql`).
- Шесть бакетов из одиннадцати миграции не создают. На чистом проекте Supabase avatars, organizer-logos, tour-media, contest-entries, site-media и partner-requests заводят руками (`supabase/migrations/20261120100100_cc_shop_sellers_storage.sql`, `docs/deploy.md`).
- Правило «кто заблокировал бота, не сбой» записано дважды: в функции telegram-notify и в `_telegram_recipient_gone()`. Менять их нужно вместе (`supabase/functions/telegram-notify/index.ts`, `supabase/migrations/20261201161000_cc_ops_noise.sql`).
- После изменения правил в старой миграции тест не должен применять её заново: вернётся старый текст функции. Это ловит `scripts/sql-tests-guard.mjs`.
- `scripts/gen-types.sh` и `scripts/sql-tests.sh` удаляют и создают свои базы. Направлять их на рабочую базу нельзя (`scripts/gen-types.sh`).
