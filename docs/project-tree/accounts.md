# Аккаунты, роли, вход и админка

Один аккаунт для всех ролей. Права проверяет база, страница только прячет лишнее.

Часть [дерева проекта](../project-tree.md). Проверено по коду 22 декабря 2026.

## Роли и права

### Кто что может

Таблица прав: гость, турист, организатор, продавец снаряжения, владелец жилья, модератор, администратор. Права считает база по данным аккаунта, интерфейс только прячет лишнее.

- Гость: читает каталог, страницы туров, организаторов, конкурсы, магазин и открытые профили. Ему доступны 53 функции security definer, точный список — в `supabase/tests/cc_guest_functions_test.sql`. Заявку, отзыв, лайк или сообщение гость отправить не может: `create_booking` и `book_departure` закрыты для anon и начинаются с `assert_active_user()`.
- Турист: любой активный аккаунт. Проверка — `assert_active_user()` (вошёл и profiles.status = 'active'). Заявки, отзывы, друзья, чаты, конкурсы, eSIM, заявки в магазины. Для заявки на тур и в магазин нужна подтверждённая почта (`email_not_confirmed`); на свой тур заявку оставить нельзя.
- Организатор: аккаунт со строкой в `organizer_profiles`, её создаёт только `become_organizer()`. Проверка — `my_organizer_id()`: возвращает null у заблокированного. Свои туры, выезды, ответы на заявки, ответы на отзывы, скидки, статистика. Отправка тура на проверку требует подключённого Telegram-бота (`telegram_required_for_organizers()`).
- Продавец снаряжения: аккаунт, к которому привязана строка `shop_sellers` (после одобрения анкеты командой). Проверка — `shop_my_seller()`; для записи магазин должен быть включён (`shop_seller_inactive`). Профиль организатора для этого не нужен.
- Владелец жилья: аккаунт, к которому привязана строка `hotel_hosts` (после одобрения анкеты командой). Проверка — `_hotel_host_of()`; для записи кабинет должен быть включён (`hotels_host_inactive`), а раздел — открыт этому человеку. Профиль организатора не нужен.
- Модератор: `profiles.is_moderator`, проверка `assert_moderator()`. 14 разделов админки, все функции staff_… и 27 из 112 функций admin_…. Правка тура — только с отдельным правом `can_edit_tours` (`is_tour_editor()`). Блокирует только обычных людей и всегда с причиной.
- Администратор: `profiles.is_admin`, проверка `assert_admin()`; он всегда и модератор. Все 32 раздела. Права другим даёт через `admin_set_admin()`, `admin_set_moderator()`, `admin_set_tour_editor()`; с самого себя права снять не может и свой аккаунт удалить не может.

- **Код:** `src/lib/staff.ts`, `src/components/auth/RequireRole.tsx`, `src/lib/auth.tsx`, `supabase/migrations/20261102160000_cc_moderators.sql`, `supabase/migrations/20261106200000_cc_grants_hardening.sql`, `drizzle/migrations/0004_cc_i18n_error_codes.sql`
- **Таблицы:** `profiles`, `organizer_profiles`, `shop_sellers`
- **Функции базы:** `assert_active_user`, `my_organizer_id`, `shop_my_seller`, `assert_moderator`, `assert_admin`, `is_tour_editor`
- **Приложения:** Те же права: приложения вызывают те же функции базы.
- **Подробно:** `docs/dual-mode.md`, `docs/moderators.md`
- **Тесты:** `supabase/tests/cc_guest_functions_test.sql`, `supabase/tests/cc_grants_test.sql`, `supabase/tests/cc_moderators_test.sql`, `supabase/tests/cc_dual_mode_test.sql`

### Гость

Смотрит сайт без входа. При попытке записаться на тур, лайкнуть или написать получает предложение войти и возвращается на ту же страницу.

- На странице тура кнопка записи открывает у гостя окно «Войти» / «Зарегистрироваться» с адресом возврата (`src/components/booking/BookingCard.tsx`).
- Функции `create_booking` и `book_departure` выданы только роли authenticated. Заявка без аккаунта в базе появляется лишь тогда, когда аккаунт туриста удалён.
- Что гость может записать: просмотр и клик тура (`track_tour`), просмотр вещи магазина (`track_shop`), пожелание барашку-помощнику (`submit_tour_request`), отчёт об ошибке (`report_client_error`), отписку от новостей конкурсов.
- Доля посетителей для флагов считается по браузеру: число 0–99 в cookie `tourricon_bucket`, аккаунт для этого не нужен.

- **Адреса:** `/login`, `/register`
- **Код:** `src/components/booking/BookingCard.tsx`, `src/components/booking/BookingSheet.tsx`, `src/lib/bucket.ts`, `src/routes/tours.$slug.tsx`
- **Функции базы:** `track_tour`, `submit_tour_request`, `report_client_error`, `get_site_flags`
- **Приложения:** iOS и Android: гость смотрит всё, вход спрашивают в момент действия (SignInGate).
- **Подробно:** `docs/dual-mode.md`, `docs/flags.md`
- **Тесты:** `supabase/tests/cc_guest_functions_test.sql`

### Турист

Каждый новый аккаунт — турист. Заявки, отзывы, друзья, чаты, конкурсы, опыт, eSIM доступны всем активным аккаунтам, в том числе организаторам и сотрудникам.

- Роль при регистрации не спрашивают. Ссылка `/register?role=organizer` меняет только стартовый режим и открывает после входа настройку организатора.
- Кабинет — `/account`, на трёх языках. Меню: главная, друзья, уведомления, сообщения, заявки, поездки, отзывы, конкурсы, опыт (флаг battle), заявки на походы (флаг `xp_claims`), eSIM, профиль.
- Отзыв о туре: только завершённая заявка, не позже 60 дней, от 20 до 2000 символов, не на свой тур, один на поездку.
- Заявку турист может отменить: новую и подтверждённую. Завершить может любая сторона, но не раньше даты поездки.
- Клиент сам меняет в profiles только name, `avatar_url`, phone и `preferred_language`; остальное — через функции.

- **Адреса:** `/account`, `/account/bookings`, `/account/settings`
- **Код:** `src/routes/account.tsx`, `src/components/account/pages/AccountLayout.tsx`, `src/components/account/ProfileHub.tsx`, `src/routes/account.bookings.tsx`
- **Таблицы:** `profiles`, `bookings`, `reviews`
- **Функции базы:** `create_booking`, `book_departure`, `create_review`, `change_booking_status`, `save_my_profile`
- **Приложения:** iOS: свои экраны профиля, заявок и настроек. Android: вкладка «Профиль» своя, личные данные, отзывы, друзья и настройки — страницы сайта внутри приложения.
- **Подробно:** `docs/dual-mode.md`
- **Тесты:** `supabase/tests/cc_dual_mode_test.sql`, `e2e/dual-mode.spec.ts`, `e2e/profile-hub.spec.ts`

### Организатор

Тот же аккаунт с профилем организатора. Ведёт туры, выезды и заявки в кабинете `/organizer`.

- Профиль создаёт только `become_organizer()`: название от 2 до 120 символов, тип individual или company. Заявки и одобрения для этого не нужно.
- Кабинет `/organizer` охраняет RequireRole need="organizer": без профиля человека уводит на `/organizer/onboarding`.
- Без подключённого Telegram-бота тур нельзя отправить на проверку (`telegram_not_connected`), черновик при этом сохраняется.
- Если аккаунт заблокирован, `my_organizer_id()` возвращает null, а его туры не видны на сайте.
- Удалить аккаунт с открытыми заявками на свои туры нельзя.

- **Адреса:** `/organizer`, `/organizer/onboarding`
- **Код:** `src/routes/organizer.onboarding.tsx`, `src/routes/organizer._cabinet.tsx`, `src/components/organizer/OrganizerProfileForm.tsx`, `src/lib/mode.ts`, `src/routes/organizers.$slug.tsx`
- **Таблицы:** `organizer_profiles`
- **Функции базы:** `become_organizer`, `my_organizer_id`, `current_organizer_id`, `submit_tour_for_review`
- **Приложения:** iOS: свой раздел организатора. Android: страницы кабинета сайта.
- **Подробно:** `docs/dual-mode.md`, `docs/telegram.md`
- **Тесты:** `supabase/tests/cc_dual_mode_test.sql`, `e2e/organizer-guard.spec.ts`, `e2e/dual-mode.spec.ts`

### Продавец снаряжения

Аккаунт с магазином или прокатом. Подаёт анкету с документом, команда одобряет, затем ведёт товары и заявки в `/shop-cabinet`.

- Анкета `submit_shop_seller_application()`: название, вид, город, адрес, часы, WhatsApp, рассказ, согласие, документ JPG, PNG или PDF до 10 МБ. Не больше трёх анкет в сутки.
- Одобрение `staff_review_shop_application()` создаёт строку `shop_sellers` и сразу включает магазин. Отказ — только с причиной.
- Новые товары проходят проверку модератора.
- Блокировка аккаунта выключает магазин, разблокировка включает его снова (`_profiles_shop_follows_block`).

- **Адреса:** `/shop/sell`, `/shop-cabinet`
- **Код:** `src/routes/shop.sell.tsx`, `src/routes/shop-cabinet.tsx`, `src/lib/shopCabinet.ts`, `src/lib/shop.ts`
- **Таблицы:** `shop_sellers`, `shop_seller_applications`
- **Функции базы:** `submit_shop_seller_application`, `staff_review_shop_application`, `shop_my_seller`, `shop_is_seller`
- **Флаг:** shop
- **Приложения:** Своего экрана нет, открывается страница сайта.
- **Подробно:** `docs/shop.md`
- **Тесты:** `supabase/tests/cc_shop_sellers_test.sql`, `supabase/tests/cc_shop_blocked_account_test.sql`, `e2e/shop-cabinet.spec.ts`

### Владелец жилья

Аккаунт, который сдаёт номера, юрты, дом или места под палатки. Подаёт анкету с фото, команда одобряет, затем ведёт объекты, календарь и заявки в `/hotel-cabinet`. Раздел пока закрыт флагом `hotels`.

- Анкета `submit_hotel_application()`: имя, вид жилья, область, место, рассказ, WhatsApp, 1–5 фото. Документа нет.
- Одобрение в `/admin/hotels` (`staff_review_hotel_application()`) создаёт строку `hotel_hosts`. Команда может завести владельца и сама, даже без аккаунта. Отказ — только с причиной, анкету можно исправить и отправить снова.
- Каждый новый объект проверяет модератор; правки текста и фото он смотрит, пока объект остаётся на сайте.
- Выключенный командой владелец видит кабинет, но меняет только заявки: отказывает и отменяет.

- **Адреса:** `/hotel-business`, `/hotel-cabinet`
- **Код:** `src/routes/hotel-business.tsx`, `src/routes/hotel-cabinet.tsx`, `src/lib/hotelCabinet.ts`
- **Таблицы:** `hotel_hosts`, `hotel_applications`
- **Функции базы:** `submit_hotel_application`, `staff_review_hotel_application`, `my_hotel_state`, `_hotel_host_of`
- **Флаг:** hotels
- **Приложения:** Своего экрана нет.
- **Подробно:** `docs/hotels.md`
- **Тесты:** `e2e/hotels-host.spec.ts`, `e2e/hotels-admin.spec.ts`, `supabase/tests/cc_hotels_test.sql`

### Модератор

Разбирает очереди: туры, отзывы, конкурсы, переписку, магазин, заявки партнёров и походов. Роль выдаёт администратор в `/admin/users`.

- Поле `profiles.is_moderator` меняет только `admin_set_moderator()`. Снятие действует со следующего запроса.
- Править чужой тур новый модератор не может, пока администратор не дал право `can_edit_tours`. Право уходит вместе с ролью. Цену тура модератор не меняет никогда.
- Не может: удалять туры, закреплять работы и вести этапы конкурса, менять роли, блокировать сотрудников, видеть все заявки на туры, журнал действий, воронку, здоровье системы, выключатели.
- Опыт: до 500 за раз и до 2000 в сутки, не себе и не сотрудникам; свою заявку на поход не решает.
- Войти в аккаунт сообщением WhatsApp модератор и администратор не могут (`privileged_account`).
- На закрытом для него адресе модератора уводит на `/admin/moderation` с подсказкой.

- **Адреса:** `/admin`, `/admin/moderation`
- **Код:** `src/lib/staff.ts`, `src/routes/admin.users.tsx`, `src/lib/admin.ts`
- **Таблицы:** `profiles`
- **Функции базы:** `is_moderator`, `assert_moderator`, `admin_set_moderator`, `admin_set_tour_editor`, `moderator_queue_counts`
- **Приложения:** Своих экранов модератора нет.
- **Подробно:** `docs/moderators.md`
- **Тесты:** `supabase/tests/cc_moderators_test.sql`, `supabase/tests/cc_moderator_tour_edit_right_test.sql`, `e2e/moderators.spec.ts`

### Администратор

Управляет сайтом, ролями, флагами, eSIM, справочниками и следит за сбоями. Всегда имеет и права модератора.

- Поле `profiles.is_admin` меняет только `admin_set_admin()`; снять права с себя нельзя. Заблокированный администратор теряет права сразу.
- Статус любой заявки может сменить функцией `admin_change_booking_status()` с обязательным комментарием.
- Насовсем стирает из корзины: `trash_purge_now()`. Тур, на который были заявки, не стирается.
- Получает в Telegram сообщения о сбоях сайта, если подключил бота и не выключил переключатель.
- Удалить свой аккаунт не может (`admin_account_delete`), пока другой администратор не снимет права.
- Тёмная тема есть только в админке и только у администратора.

- **Адреса:** `/admin`
- **Код:** `src/routes/admin.tsx`, `src/routes/admin.index.tsx`, `src/routes/admin.users.tsx`
- **Таблицы:** `profiles`, `admin_audit_log`
- **Функции базы:** `is_admin`, `assert_admin`, `admin_set_admin`, `admin_change_booking_status`, `trash_purge_now`
- **Приложения:** Своих экранов администратора нет.
- **Подробно:** `docs/dual-mode.md`, `docs/moderators.md`
- **Тесты:** `supabase/tests/cc_dual_mode_test.sql`, `supabase/tests/cc_moderators_test.sql`

### Режим аккаунта

Переключатель кабинета. Это только вид интерфейса: ни одна проверка прав режим не читает.

- Поле `profiles.active_mode` пишут только `handle_new_user()`, `set_active_mode()` и `become_organizer()`.
- На компьютере режим меняют значком вверху кабинета (ModeBadge), на телефоне — двумя карточками в «Профиле» (ProfileHub).
- Режим организатора без профиля организатора не включается (`mode_not_organizer`).

- **Адреса:** `/account`, `/organizer`
- **Код:** `src/lib/mode.ts`, `src/components/auth/ModeBadge.tsx`, `src/components/account/ProfileHub.tsx`, `src/lib/auth.tsx`
- **Таблицы:** `profiles`
- **Функции базы:** `set_active_mode`
- **Приложения:** Приложения iOS и Android функцию `set_active_mode` не вызывают.
- **Подробно:** `docs/dual-mode.md`
- **Тесты:** `supabase/tests/cc_dual_mode_test.sql`, `e2e/dual-mode.spec.ts`

## Вход и профиль

### Вход и регистрация

Аккаунт один, способов входа несколько. На сайте работают почта с паролем, Google и Telegram; WhatsApp написан, но в боевой сборке показан как «Скоро»; для Apple готов только сервер.

- Страницы: `/login`, `/register`, `/forgot-password`, `/reset-password` на трёх языках. Возврат после входа — параметр redirect, принимаются только пути своего сайта (`safeRedirect`).
- Почта: пароль от 8 символов, согласие с условиями, письмо подтверждения. Без подтверждения заявку на тур отправить нельзя.
- Сессия хранится в браузере. Сервер не знает, кто вошёл, поэтому охрана страниц (RequireRole) работает после загрузки страницы в браузере.
- Профиль создаёт триггер `handle_new_user()`; права администратора при регистрации не выдаются никогда.
- Аккаунты Telegram и WhatsApp без почты получают служебный адрес @users.tourricon.app: письма на него не уходят и в формы он не подставляется.
- Последний способ входа отвязать нельзя: `telegram_only_login` и `whatsapp_only_login`.

- **Адреса:** `/login`, `/register`, `/forgot-password`, `/reset-password`
- **Код:** `src/components/auth/pages/LoginPage.tsx`, `src/components/auth/pages/RegisterPage.tsx`, `src/components/auth/AuthForm.tsx`, `src/lib/auth.tsx`, `src/routes/login.tsx`, `src/routes/register.tsx`
- **Таблицы:** `profiles`
- **Функции базы:** `handle_new_user`, `unlink_telegram`, `unlink_whatsapp`
- **Edge-функции:** `telegram-auth`, `whatsapp-auth`, `apple-auth`
- **Приложения:** iOS и Android: почта и Google на своём экране; Telegram, WhatsApp, регистрация и сброс пароля — страницы сайта внутри приложения. Кнопки Apple нет ни на одном.
- **Подробно:** `docs/dual-mode.md`, `docs/telegram.md`, `docs/whatsapp.md`, `docs/apple-sign-in.md`
- **Тесты:** `e2e/dual-mode.spec.ts`, `e2e/auth-bar.spec.ts`

### Вход через Google

На tourricon.com браузер идёт прямо в Google и возвращается на `/auth/google`. На превью и локально вход идёт через Supabase Auth.

- Google отдаёт ID token во фрагменте адреса, страница меняет его на сессию через `signInWithIdToken`. nonce и state лежат в `localStorage` 15 минут.
- Прямой путь работает только на адресах из `VITE_GOOGLE_DIRECT_ORIGINS`, по умолчанию это боевой адрес.
- Новый аккаунт начинает туристом, даже если регистрация была для организатора; после входа такого человека ведут на настройку организатора.
- Внутри Telegram Mini App кнопки Google нет.

- **Адреса:** `/auth/google`
- **Код:** `src/lib/oauth.ts`, `src/components/auth/GoogleButton.tsx`, `src/components/auth/OAuthReturn.tsx`, `src/components/auth/pages/GoogleReturnPage.tsx`, `src/routes/auth.google.tsx`
- **Приложения:** iOS: своё окно, но возврат не сработает, пока в apple-app-site-association стоит слово TEAMID вместо номера команды. Android: защищённая вкладка браузера.
- **Подробно:** `docs/dual-mode.md`, `docs/deploy.md`, `docs/ios-app.md`
- **Тесты:** `e2e/google.spec.ts`

### Вход через Telegram

Вход и регистрация через Telegram. Обмен с Telegram делает функция telegram-auth, сайт получает одноразовый токен и открывает сессию.

- Перед уходом с сайта показывается окно с тремя шагами и QR (TelegramSignInDialog).
- Запрос живёт 15 минут и срабатывает один раз (`telegram_auth_requests`), защита — PKCE, state и nonce.
- При первом входе профиль заполняется из Telegram: ник, имя, телефон, фото. Незаполненный профиль ведёт на `/account/complete`.
- Аккаунт ищется по `telegram_accounts.telegram_id`. Telegram, привязанный к другому аккаунту, не присоединяется (`other_account`).
- Внутри Telegram вход идёт через `/miniapp` по подписи `initData`, без окна согласия.
- Без секретов `TELEGRAM_CLIENT_ID` и `TELEGRAM_CLIENT_SECRET` функция отвечает `not_configured`.

- **Адреса:** `/auth/telegram`, `/auth/telegram/callback`
- **Код:** `supabase/functions/telegram-auth/index.ts`, `supabase/functions/_shared/oidc.ts`, `supabase/functions/_shared/telegram-webapp.ts`, `src/lib/telegram.ts`, `src/lib/tma.ts`, `src/components/auth/pages/TelegramReturnPage.tsx`, `src/routes/auth.telegram.callback.ts`
- **Таблицы:** `telegram_accounts`, `telegram_auth_requests`, `telegram_link_tokens`
- **Функции базы:** `telegram_sign_in`, `unlink_telegram`, `my_telegram_status`, `telegram_bot_username`
- **Edge-функции:** `telegram-auth`
- **Приложения:** iOS и Android открывают `/login?telegram=1` внутри приложения.
- **Подробно:** `docs/telegram.md`, `docs/telegram-mini-app.md`
- **Тесты:** `supabase/tests/cc_telegram_test.sql`, `e2e/telegram.spec.ts`, `e2e/telegram-miniapp.spec.ts`

### Вход через WhatsApp

Готовый, но закрытый вход: человек отправляет нам код сообщением, сайт его впускает. Запасной путь — платный код по номеру.

- Открывается только сборкой с `VITE_WHATSAPP_LOGIN`=on (`WHATSAPP_LOGIN_ENABLED`). В .env репозитория и в `deploy.yml` этой переменной нет, поэтому кнопка только говорит, что вход в разработке.
- Код вида TR-XXXX-XXXX живёт 10 минут и срабатывает один раз. Сайт не отвечает на сообщение: ответы бизнеса платные.
- Подпись Meta X-Hub-Signature-256 проверяется до разбора запроса; в базе хранятся только хеши кодов.
- Лимиты: 20 запросов в час с одного IP, 5000 в сутки на сайт; для платного кода 500 в сутки.
- Администратор и модератор не могут войти сообщением (`privileged_account`). У входа платным кодом такой проверки нет: `/verify` в `supabase/functions/whatsapp-auth/index.ts` смотрит только, не заблокирован ли аккаунт.
- Шаги настройки и состояние секретов — `/admin/whatsapp`.
- Перед включением входа надо решить, пускать ли платным кодом администратора и модератора: сейчас эта проверка есть только у входа сообщением.

- **Адреса:** `/login`, `/admin/whatsapp`
- **Код:** `supabase/functions/whatsapp-auth/index.ts`, `supabase/functions/whatsapp-auth/message.ts`, `supabase/functions/whatsapp-auth/code.ts`, `supabase/functions/whatsapp-auth/common.ts`, `src/lib/whatsapp.ts`, `src/components/auth/WhatsAppSignIn.tsx`, `src/components/admin/WhatsAppSetup.tsx`
- **Таблицы:** `whatsapp_accounts`, `whatsapp_login_requests`, `whatsapp_auth_codes`
- **Функции базы:** `whatsapp_request_issue`, `whatsapp_request_confirm`, `whatsapp_request_poll`, `whatsapp_sign_in_identity`, `my_whatsapp_status`, `unlink_whatsapp`
- **Edge-функции:** `whatsapp-auth`
- **Флаг:** VITE_WHATSAPP_LOGIN (переменная сборки)
- **Приложения:** Кнопка в приложениях есть, она открывает `/login`, где вход выключен.
- **Подробно:** `docs/whatsapp.md`
- **Тесты:** `supabase/tests/cc_whatsapp_test.sql`, `supabase/tests/cc_whatsapp_message_test.sql`, `e2e/whatsapp-message.spec.ts`, `e2e/whatsapp.spec.ts`

### Вход через Apple

По решению владельца кнопка есть только в приложении iOS. Код готов с обеих сторон, но вход ждёт аккаунта Apple Developer, провайдера в Supabase и секретов.

- Функция apple-auth: `/store` меняет код Apple на токен и хранит его, `/revoke` отзывает токены удалённых аккаунтов.
- При удалении аккаунта триггер переносит токен в очередь `apple_token_revocations` без связи с человеком; задание apple-revoke-kick проверяет её раз в 5 минут, до 8 попыток.
- Имя Apple отдаёт один раз; `set_my_name_once()` пишет его только в пустой профиль.
- Скрытый адрес @privaterelay.appleid.com сайт не подставляет в формы (`contactEmail()`).
- Нужны секреты `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`; без них `/store` отвечает 503.

- **Код:** `supabase/functions/apple-auth/index.ts`, `supabase/migrations/20261218120000_cc_apple_sign_in.sql`, `src/lib/auth.tsx`, `ios/Tourricon/Core/Backend/AppleSignIn.swift`, `ios/Tourricon/Core/Backend/SignInGate.swift`
- **Таблицы:** `apple_tokens`, `apple_token_revocations`, `apple_settings`
- **Функции базы:** `set_my_name_once`, `apple_token_save`, `apple_revocations_claim`, `apple_revocations_mark`, `apple_revoke_kick`
- **Edge-функции:** `apple-auth`
- **Приложения:** iOS: кнопка на экране входа, её требует правило App Store 4.8. Android: не планируется.
- **Подробно:** `docs/apple-sign-in.md`, `docs/ios-app-store.md`
- **Тесты:** `supabase/tests/cc_apple_sign_in_test.sql`, `e2e/apple.spec.ts`

### Расскажите о себе

Экран, который просит заполнить профиль перед первой заявкой и первым туром, а также после первого входа через Telegram или WhatsApp.

- Полный профиль — имя, фамилия, никнейм и фото (`isProfileComplete` в коде, `profile_is_complete()` в базе).
- Проверку делает только интерфейс: функции заявки и тура в базе полноту профиля не проверяют.
- Ник: 5–32 символа, латиница, цифры, подчёркивание, уникален без учёта регистра.
- `save_my_profile()` стирает «О себе» и телефон, если форма их не прислала; город и обложка без значения остаются прежними.

- **Адреса:** `/account/complete`
- **Код:** `src/components/account/pages/ProfileCompletePage.tsx`, `src/routes/account.complete.tsx`, `src/lib/auth.tsx`, `src/components/booking/BookingSheet.tsx`
- **Таблицы:** `profiles`
- **Функции базы:** `save_my_profile`, `username_available`, `profile_is_complete`
- **Приложения:** iOS: свой экран «Личные данные». Android: страница сайта.
- **Подробно:** `docs/telegram.md`
- **Тесты:** `supabase/tests/cc_telegram_test.sql`, `e2e/mvp.spec.ts`, `e2e/dual-mode.spec.ts`

### Удаление аккаунта

Человек удаляет аккаунт в настройках. Пока есть открытые заявки, удаление запрещено; закрытые заявки и отзывы остаются без имени и контактов.

- Мешают: новые и подтверждённые заявки на туры и в магазинах, новые и ещё не закончившиеся принятые заявки на жильё (с обеих сторон), права администратора. Про жильё страница говорит, когда открыт флаг `hotels`.
- Закрытые заявки получают имя «Аккаунт удалён», телефон и комментарий стираются. Отзывы остаются без автора, рейтинги не меняются.
- Фото профиля удаляет база: триггер `profiles_forget_avatars` ставит файлы папки в очередь вместе с удалением профиля. Отказали — фото на месте. Страница и приложение iPhone только вызывают функцию.
- Магазин удалённого аккаунта выключается; туры организатора и закрытые заявки на них удаляются.
- Личное стирают триггеры `profiles_forget…`, поэтому то же происходит, когда аккаунт удаляет команда («delete from auth.users»). Открытые заявки туриста и гостя и заявки в его магазин база тогда закрывает сама и пишет второй стороне; организатора с открытыми заявками не удаляет.
- Друзья, которых человек звал в свою поездку, узнают, что она отменена; телефон, WhatsApp и адрес его магазина стираются.
- Жильё удалённого владельца выключается, гости с заездом впереди получают отказ или отмену с пояснением, контакты и адрес стираются и в журнале команды.
- Имя, телефон, почту и комментарий в очередях сообщений организатору, магазину, команде и друзьям стирает триггер `profiles_forget_queues`. Новую очередь добавляют в него.
- Заявки «Стать партнёром» стираются целиком, с файлами; в журнале команды остаётся только смена статуса.
- Фото профиля, файлы документов продавца, заявок на партнёрство и фото заявок на походы ставятся в очередь `storage_purge`, их стирает telegram-notify.
- Каждая новая таблица со ссылкой на profiles или auth.users требует решения и строки в тесте.

- **Адреса:** `/delete-account`, `/account/profile`
- **Код:** `src/components/account/pages/ProfilePage.tsx`, `src/components/pages/DeleteAccountPage.tsx`, `src/routes/delete-account.tsx`, `supabase/migrations/20270101120000_cc_account_erasure.sql`, `supabase/migrations/20261223040000_cc_hotels.sql`, `supabase/migrations/20261222120000_cc_avatar_purge.sql`, `supabase/migrations/20261224120000_cc_health_fixes.sql`, `supabase/migrations/20261224140000_cc_health_rest.sql`, `supabase/migrations/20270102120000_cc_health_small.sql`
- **Таблицы:** `profiles`, `bookings`, `storage_purge`, `apple_token_revocations`
- **Функции базы:** `delete_own_account`, `_profiles_forget`, `_profiles_forget_avatars`, `_profiles_forget_requests`, `_profiles_forget_queues`, `_profiles_forget_partner_requests`
- **Edge-функции:** `telegram-notify`, `apple-auth`
- **Приложения:** iOS: свой экран. Android: страница сайта.
- **Подробно:** `docs/account-deletion.md`
- **Тесты:** `supabase/tests/cc_account_deletion_test.sql`, `supabase/tests/cc_health_fixes_test.sql`, `supabase/tests/cc_avatar_purge_test.sql`, `e2e/account-profile.spec.ts`

## Модерация и админ-панель

### Админ-панель: каркас

Общая оболочка `/admin` для администраторов и модераторов: стартовый экран «Пульт», восемь групп разделов и вкладки внутри группы.

- Список разделов, их группа и уровень доступа — один массив `ADMIN_SECTIONS` в `src/lib/staff.ts`. По нему строятся плитки, меню, вкладки и охрана адресов.
- Незнакомый адрес под `/admin` требует администратора. Настройки конкурса (`/admin/contests/new` и …`/edit`) — тоже только он.
- «Пульт» показывает список «Ждут решения» и плитки групп; цифры сайта видит только администратор.
- Функции, закрытые модератору, у модератора не вызываются (`useAdminNav`).
- Админка только на русском, без шапки и подвала сайта; таблицы на телефоне превращаются в карточки (`useTableCards`).
- На боевом сайте админку нельзя открыть во фрейме (X-Frame-Options: DENY).

- **Адреса:** `/admin`
- **Код:** `src/lib/staff.ts`, `src/routes/admin.tsx`, `src/routes/admin.index.tsx`, `src/components/admin/AdminNav.tsx`, `src/components/admin/AdminUi.tsx`, `src/server.ts`
- **Функции базы:** `admin_overview_stats`, `moderator_queue_counts`
- **Приложения:** Своих экранов нет. В меню приложений ссылки на админку нет, адрес `/admin` открывается страницей сайта.
- **Подробно:** `docs/admin-redesign/README.md`, `docs/moderators.md`
- **Тесты:** `e2e/admin-mobile.spec.ts`, `e2e/moderators.spec.ts`

### Разделы админки

Полный список разделов по группам. «М» — модератор и администратор, «А» — только администратор.

- Пульт: `/admin` (М). Модерация: Туры на проверке `/admin/moderation` (М), Отзывы и жалобы `/admin/reviews` (М), Конкурсы `/admin/contests` (М), Заявки на походы `/admin/xp/claims` (М, виден при флаге `xp_claims` или ждущих заявках), Корзина `/admin/trash` (М).
- Туры и каталог: Все туры `/admin/tours` (М), Выделение `/admin/featured` (М), Направления `/admin/world` (М), Справочники `/admin/references` (А).
- Заявки и общение: Заявки на туры `/admin/bookings` (А), Переписка `/admin/chat` (М), Воронка `/admin/funnel` (А).
- Люди и опыт: Пользователи `/admin/users` (М), Опыт: сводка `/admin/xp` (А), Журнал опыта `/admin/xp/ledger` (М), Сезоны батла `/admin/xp/seasons` (А), Настройки опыта `/admin/xp/settings` (А).
- Магазин и партнёры: Снаряжение `/admin/shop` (М), Отели `/admin/hotels` (М), eSIM `/admin/esim` (А), Заявки партнёров `/admin/partner-requests` (М), Партнёры `/admin/partners` (А).
- Контент сайта: Главная страница `/admin/home` (А), Заголовок главной `/admin/hero` (А), Превью ссылки `/admin/share` (А), О нас `/admin/about` (А), Видеоуроки `/admin/tutorials` (А), Статьи «В походе» `/admin/hike-guides` (А).
- Система: Здоровье системы `/admin/health` (А), Выключатели и функции `/admin/switches` (А), Журнал действий `/admin/log` (А), WhatsApp и Telegram `/admin/whatsapp` (А).

- **Адреса:** `/admin`
- **Код:** `src/lib/staff.ts`, `src/components/admin/AdminNav.tsx`, `src/i18n/staffTexts.ts`
- **Приложения:** Только на сайте.
- **Подробно:** `docs/admin-redesign/README.md`, `docs/moderators.md`
- **Тесты:** `supabase/tests/cc_moderators_test.sql`, `e2e/admin-mobile.spec.ts`

### Модерация

Очереди, которые разбирают модераторы и администраторы, и решения по ним. Решения пишутся в журнал действий. Исключения: решения по жалобам на переписку и сигналам фильтра хранятся в самой жалобе или сигнале (в журнал попадает только блокировка).

- Тур из очереди закрепляется за открывшим его человеком на 30 минут (`staff_claim_tour_review`); публиковать чужой база разрешает, спрашивает сайт.
- Отказ по туру — причины из списка (12 кодов, `admin_reject_tour_v2`), организатор видит их в форме и получает сообщение и письмо.
- Повторная проверка показывает только изменения организатора, если включён флаг `review_diff`; снимки копятся и без него.
- Правка тура модератором (`admin_save_tour`) не меняет статус и цену; организатор видит, что изменено.
- Блокировка пользователя закрывает все действия, скрывает туры, выключает магазин и запрещает вход (`banned_until`).
- Жалобы: на отзывы — `/admin/reviews`, на переписку — `/admin/chat`, на профили — блок в `/admin/users`.

- **Адреса:** `/admin/moderation`, `/admin/reviews`, `/admin/users`
- **Код:** `src/components/admin/AdminTourScreen.tsx`, `src/components/admin/TourDialogs.tsx`, `src/components/admin/TourDiff.tsx`, `src/lib/admin.ts`, `src/lib/tourRejection.ts`, `src/lib/tourDiff.ts`, `src/routes/admin.moderation.index.tsx`, `src/routes/admin.reviews.tsx`
- **Таблицы:** `tours`, `tour_review_snapshots`, `tour_moderation_edits`, `review_reports`, `profile_reports`, `chat_reports`
- **Функции базы:** `admin_publish_tour`, `admin_reject_tour_v2`, `admin_save_tour`, `staff_claim_tour_review`, `staff_tour_diff`, `admin_set_user_status`, `admin_set_review_hidden`
- **Edge-функции:** `telegram-notify`, `booking-emails`
- **Флаг:** review_diff
- **Приложения:** Только на сайте.
- **Подробно:** `docs/moderators.md`, `docs/chat-safety.md`
- **Тесты:** `supabase/tests/cc_moderators_test.sql`, `supabase/tests/cc_tour_review_claims_test.sql`, `supabase/tests/cc_tour_rejection_test.sql`, `supabase/tests/cc_tour_review_snapshots_test.sql`, `supabase/tests/cc_moderator_edits_test.sql`, `e2e/moderation-claims.spec.ts`, `e2e/tour-rejection.spec.ts`, `e2e/tour-diff.spec.ts`

### Карточка пользователя

Боковая панель в `/admin/users`: аккаунт, заявки, туры, жалобы, журнал и опыт человека. Для модераторов и администраторов.

- Открывается кликом по строке или адресом `/admin/users?card=<id>`.
- Подсказки: 3 и больше жалоб за 30 дней, аккаунту меньше 7 дней, отклонено 3 и больше туров, сам отменил больше половины заявок (если их не меньше двух).
- Текста переписки в карточке нет, только жалоба и решение.
- Неявки не показываются: `staff_user_card` отдаёт `no_shows` = null, хотя таблица `booking_attendance` уже есть.

- **Адреса:** `/admin/users`
- **Код:** `src/components/admin/UserCardSheet.tsx`, `src/lib/userCard.ts`, `src/routes/admin.users.tsx`
- **Таблицы:** `admin_audit_log`, `chat_reports`, `profile_reports`, `chat_restrictions`
- **Функции базы:** `staff_user_card`, `admin_list_users`, `staff_xp_user`
- **Приложения:** Только на сайте.
- **Подробно:** `docs/moderators.md`
- **Тесты:** `supabase/tests/cc_staff_user_card_test.sql`, `e2e/user-card.spec.ts`

### Журнал действий

Записи о действиях администраторов и модераторов: что было, что стало, причина. Весь журнал читает только администратор; модератор видит последние 20 записей о человеке в его карточке (`staff_user_card`).

- Пишет функция `log_admin_action()` внутри самих функций действий; клиент писать в журнал не может.
- Названия действий и групп для страницы — admin.log в `src/i18n/staffTexts.ts`. Новому действию нужна подпись там.
- Смена флага тоже попадает в журнал (site.flag). Изменение без человека, например миграцией, не пишется.
- Захват тура на проверку в журнал не пишется.

- **Адреса:** `/admin/log`
- **Код:** `src/routes/admin.log.tsx`, `src/lib/admin.ts`, `src/i18n/staffTexts.ts`
- **Таблицы:** `admin_audit_log`
- **Функции базы:** `log_admin_action`, `admin_list_audit_log`, `admin_audit_admins`
- **Приложения:** Только на сайте.
- **Подробно:** `docs/moderators.md`, `docs/flags.md`
- **Тесты:** `supabase/tests/cc_moderators_test.sql`

### Выключатели и флаги

Новую функцию выпускают выключенной и включают по частям без выкладки сайта: сотрудникам, доле посетителей, всем. Старые разделы можно скрыть одним переключателем.

- Выключатели «да/нет»: shop, `agents_credit` (в `/admin/switches`), `investors_link` (в `/admin/about`), `shop_rent` (в `/admin/shop`, доступен и модератору).
- Флаги: `weather_widget`, `web_push`, `organizer_analytics`, `participants_list`, `reply_templates`, `review_diff`, battle, `battle_nav`, `xp_claims`, `league_discounts`, `hotels`, `hike_guides`, `android_app`. При создании все выключены; что включено сейчас, видно только в `/admin/switches`.
- Аудитории: off, staff, percent, all; можно ограничить языками страницы. Сотрудники входят в любую долю.
- Пока ответа базы нет, флаг считается выключенным, а выключатель — включённым.
- Флаг, который проверяет ещё и база, долю посетителей не знает: percent для неё значит «всем».
- База сама проверяет только battle, `xp_claims`, `web_push` и `league_discounts`. Участники выезда, статистика тура, шаблоны ответов, сравнение версий и статьи закрыты лишь на странице: их функции отвечают на прямой вызов.

- **Адреса:** `/admin/switches`
- **Код:** `src/lib/siteFlags.ts`, `src/lib/bucket.ts`, `src/start.ts`, `src/routes/admin.switches.tsx`, `src/components/admin/SiteSwitches.tsx`, `src/components/FlagsProbe.tsx`, `supabase/migrations/20261129221000_cc_flag_rollout.sql`
- **Таблицы:** `site_flags`
- **Функции базы:** `get_site_flags`, `admin_set_site_flag`, `admin_set_site_flag_rollout`, `admin_set_investors_link`, `staff_set_shop_rent`
- **Приложения:** iPhone читает `get_site_flags` для своих экранов батла и организатора. Android флаги не читает: они действуют только на страницах сайта внутри приложения.
- **Подробно:** `docs/flags.md`
- **Тесты:** `supabase/tests/cc_flag_rollout_test.sql`, `supabase/tests/cc_site_switches_test.sql`, `e2e/flag-rollout.spec.ts`, `e2e/site-switches.spec.ts`

## Работа системы

### Здоровье системы

Страница администратора: идут ли письма и сообщения, работают ли фоновые задания, сколько ошибок, какая версия сайта на сервере.

- Данные даёт `admin_health()` и `/api/health`, обновление раз в 30 секунд, пока вкладка видна.
- Восемь очередей: `booking_emails`, четыре `telegram_*_notifications`, `esim_emails`, `contest_emails`, `push_notifications`. Уведомления, для которых нет ключа, показаны отдельно: «Ждут ключей». Отдельные карточки: события опыта, уведомления iPhone и Android.
- Цвета: красный — сработало правило оповещения или стоит очередь, жёлтый — внимание, серый — нет данных или не настроено.
- «Запустить сейчас» есть у очередей, кроме писем конкурсов; не чаще раза в 10 секунд.
- `/api/health` открыт всем и отвечает 503, если база не ответила за 3 секунды.

- **Адреса:** `/admin/health`, `/api/health`
- **Код:** `src/routes/admin.health.tsx`, `src/lib/health.ts`, `src/routes/api.health.ts`, `src/lib/release.ts`, `supabase/migrations/20270102120000_cc_health_small.sql`
- **Таблицы:** `cc_migration_marks`, `app_errors`, `ops_alert_state`
- **Функции базы:** `admin_health`, `admin_xp_events_health`, `admin_push_devices_health`
- **Edge-функции:** `booking-emails`, `telegram-notify`, `esim-orders`, `contest-emails`, `push-notify`
- **Приложения:** Только на сайте.
- **Подробно:** `docs/health.md`
- **Тесты:** `supabase/tests/cc_admin_health_test.sql`, `e2e/admin-health.spec.ts`

### Журнал ошибок сайта

Ошибки браузеров и сервера пишутся в свою базу. Наружу ничего не уходит.

- Браузер отправляет `report_client_error` (и гость тоже), сервер — `report_server_error` с сервисным ключом.
- Из пути убирается строка запроса, из текста — всё, похожее на ключ или токен; чистит и браузер, и база.
- Хранение 30 дней, строки гостей — 7 дней. Не больше 10 отчётов с одной вкладки.
- У сервера, вошедших и гостей отдельные лимиты; гость считается по хешу адреса.
- Без секрета `SUPABASE_SERVICE_ROLE_KEY` у воркера ошибки сервера не пишутся.

- **Код:** `src/lib/errorReport.ts`, `src/lib/errorReport.server.ts`, `src/server.ts`, `src/start.ts`, `src/components/PageError.tsx`, `supabase/migrations/20261201160000_cc_app_errors_limits.sql`
- **Таблицы:** `app_errors`
- **Функции базы:** `report_client_error`, `report_server_error`, `app_errors_purge`
- **Приложения:** Нативные экраны в этот журнал не пишут, страницы сайта внутри приложения пишут.
- **Подробно:** `docs/errors.md`
- **Тесты:** `supabase/tests/cc_app_errors_test.sql`, `e2e/error-report.spec.ts`

### Оповещения о сбоях

Раз в 5 минут база проверяет очереди, воркеры и ошибки и пишет администраторам в Telegram о сбое и о восстановлении.

- Правила: очередь стоит 15 минут, отказы за час, воркер молчит 10 минут при работе, eSIM на паузе, больше 30 ошибок за 10 минут, новая ошибка.
- Одно правило пишет не чаще раза в час. Модераторы сообщений не получают.
- Раз в сутки — отдельно от сбоев — сколько заявок на туры ждут ответа организатора больше 48 часов, если появилась новая.
- Строки гостей и заблокированный бот сбоем не считаются.
- Сообщения идут через telegram-notify: если стоит он сам, оповещение не дойдёт, смотреть надо `/admin/health`.
- Команда `/stop` в боте выключает сразу заявки, друзей и сообщения о сбоях (`notify_ops`): администратор, который её отправил, перестаёт получать оповещения.

- **Адреса:** `/admin/health`
- **Код:** `supabase/migrations/20261224140000_cc_health_rest.sql`, `supabase/functions/telegram-notify/chat.ts`, `src/components/account/TelegramSection.tsx`
- **Таблицы:** `ops_alert_state`, `telegram_chat_notifications`
- **Функции базы:** `ops_check`, `set_telegram_ops_notifications`
- **Edge-функции:** `telegram-notify`
- **Приложения:** Сообщение приходит в Telegram.
- **Подробно:** `docs/errors.md`
- **Тесты:** `supabase/tests/cc_ops_alerts_test.sql`, `e2e/ops-alerts.spec.ts`

### Воронка

Страница администратора: сколько людей посмотрели туры, оставили заявки, получили подтверждение и съездили.

- Периоды 4, 12 и 26 недель, сравнение с прошлым таким же периодом; группировка по неделям, видам, организаторам, регионам.
- Просмотр считается один раз в сутки на человека и тур; визиты самого организатора не считаются.
- Демо-туры и демо-заявки не входят.
- Заявки на снаряжение и eSIM в воронку не входят: функция читает только bookings и `tour_daily_stats`.

- **Адреса:** `/admin/funnel`
- **Код:** `src/routes/admin.funnel.tsx`, `src/lib/funnel.ts`, `src/components/charts/TrendChart.tsx`, `supabase/migrations/20261129200000_cc_admin_funnel.sql`
- **Таблицы:** `tour_daily_stats`, `bookings`, `booking_status_history`
- **Функции базы:** `admin_funnel`, `track_tour`
- **Приложения:** Только на сайте.
- **Подробно:** `docs/funnel.md`
- **Тесты:** `supabase/tests/cc_admin_funnel_test.sql`, `e2e/admin-funnel.spec.ts`

### Аудит репозитория

Проверка последних слитых PR вместе: ищет ошибки на стыке изменений. Запускается фразой «проверь здоровье репозитория».

- Аудит только сообщает, код не меняет.
- Результаты лежат в отдельной ветке health-audit, в main она не вливается.
- У каждой находки постоянный номер HA-0001; следующий аудит обязан сказать о каждой открытой.

- **Код:** `.claude/skills/health-audit/SKILL.md`, `.claude/skills/health-audit/checklists.md`, `scripts/health-audit/save.mjs`
- **Подробно:** `docs/health-audit.md`

## По шагам

### Вход через Telegram на сайте

1. TelegramButton открывает TelegramSignInDialog, «Продолжить» вызывает `startTelegramSignIn()` в `src/lib/telegram.ts`.
2. telegram-auth/start пишет строку `telegram_auth_requests` (15 минут, один раз) и отдаёт адрес Telegram; браузер уходит туда целиком.
3. Telegram возвращает на `/auth/telegram/callback`, серверный маршрут пересылает запрос в telegram-auth/callback.
4. Функция меняет код на ID token, проверяет подпись и nonce, находит аккаунт по `telegram_accounts.telegram_id` или создаёт `tg<id>`@users.tourricon.app.
5. `telegram_sign_in()` пишет привязку и при первом входе заполняет профиль; `generate_link` даёт `token_hash`.
6. `/auth/telegram` стирает фрагмент, вызывает `verifyOtp` и ведёт дальше: на `/account/complete`, на `/organizer/onboarding`, на next или в кабинет.

### Проверка тура модератором

1. Организатор вызывает `submit_tour_for_review()`: нужны фото, место, обязательные поля и подключённый бот; статус становится `pending_review`.
2. Тур виден в `/admin/moderation`; открытие из очереди вызывает `staff_claim_tour_review()` на 30 минут, экран продлевает захват каждые 10 минут.
3. Модератор публикует (`admin_publish_tour`) или отклоняет с причинами (`admin_reject_tour_v2`).
4. Триггеры снимают захват, пишут снимок `tour_review_snapshots` и ставят сообщение и письмо организатору.
5. Решение попадает в `admin_audit_log`.
6. При отказе организатор видит причины в форме, исправляет и отправляет снова; при включённом `review_diff` модератор видит только изменения.

### Блокировка пользователя

1. В `/admin/users` сотрудник выбирает «Заблокировать»; модератор обязан указать причину и не может выбрать администратора или модератора.
2. `admin_set_user_status()` ставит profiles.status = 'blocked' и `banned_until` в auth.users.
3. `assert_active_user()` отказывает во всех действиях; `my_organizer_id()` возвращает null.
4. Туры пропадают с сайта, триггер `_profiles_shop_follows_block` выключает магазин.
5. При открытой странице кабинета RequireRole показывает экран блокировки.
6. Разблокировка возвращает магазин, если он был выключен блокировкой. Оба действия — в журнале.

### Удаление аккаунта

1. Человек открывает «Настройки» → «Личные данные и фото» → «Удалить аккаунт».
2. `ProfilePage.tsx` вызывает `delete_own_account()`: файлы фото страница не трогает.
3. Функция проверяет открытые заявки по шести правилам и права администратора; отказ ничего не меняет.
4. Строка auth.users удаляется. Триггеры `profiles_forget…` обезличивают заявки и выключают магазин, остальное уходит каскадом. С этого шага всё начинается, когда аккаунт удаляет команда.
5. Триггеры ставят файлы, и фото профиля тоже, в `storage_purge` и токен Apple в `apple_token_revocations`; их разбирают telegram-notify и apple-auth.

### Добавить раздел админки

1. Добавить ключ и строку в `ADMIN_SECTIONS` (`src/lib/staff.ts`): адрес, access, group.
2. Добавить значок в `sectionIcons` (`src/components/admin/AdminNav.tsx`) — без него не соберутся типы — и подпись в admin.nav (`src/i18n/staffTexts.ts`).
3. Создать `src/routes/admin.<имя>.tsx`; если раздел за флагом, добавить условие видимости в `useAdminNav`.
4. Счётчик раздела добавить в counts и строку в список «Ждут решения» там же.
5. Функции базы: первая строка `assert_moderator()` или `assert_admin()`, revoke для public и anon, запись `log_admin_action()`.
6. Если админская функция открыта модератору — внести её в список _allowed в `supabase/tests/cc_moderators_test.sql`; добавить адрес в `e2e/admin-mobile.spec.ts`.

### Выпустить функцию под флагом

1. Новая миграция задаёт `site_flags_key_check` заново со всеми прежними ключами и новым, вставляет строку с audience 'off' и ставит отметку в `cc_migration_marks`.
2. Ключ добавляют в `ROLLOUT_FLAGS` (`src/lib/siteFlags.ts`) и название в admin.overview.switches.rollout.names (`src/i18n/staffTexts.ts`).
3. В интерфейсе — `useFlag`(ключ); если правило нужно в базе, функция спрашивает `_flag_on`(ключ).
4. После слияния администратор включает флаг в `/admin/switches`: сотрудникам, доле, всем.
5. При сбое — «Никому», выкладка не нужна.

### Сбой доходит до администратора

1. `pg_cron` запускает `ops_check()` раз в 5 минут.
2. Функция проверяет восемь очередей, пять воркеров, паузу eSIM, `app_errors` и файлы, которые долго ждут удаления, состояние держит в `ops_alert_state`.
3. При изменении ставит одно сообщение `ops_alert` каждому администратору с включённым `notify_ops`.
4. telegram-notify отправляет его, кнопка ведёт на `/admin/health`.
5. После исправления приходит «восстановлено».

## На чём легко ошибиться

- Права проверяет только база. Скрытая кнопка или RequireRole ничего не защищают: сессия живёт в браузере, сервер не знает, кто вошёл (`src/components/auth/RequireRole.tsx`).
- `profiles.active_mode` — только вид интерфейса. Нельзя строить на нём права; роль организатора — это строка в `organizer_profiles` (`docs/dual-mode.md`, `supabase/tests/cc_dual_mode_test.sql`).
- Supabase по умолчанию даёт anon и authenticated все права на новую таблицу и функцию. После create table нужен revoke all и точные grant, иначе данные открыты (`supabase/migrations/20261106200000_cc_grants_hardening.sql`, `supabase/tests/cc_grants_test.sql`).
- Новая функция security definer, открытая гостю, роняет `supabase/tests/cc_guest_functions_test.sql`, пока её не внесли в список.
- Новая функция `admin_*` по умолчанию должна отвечать модератору `admin_only`. Если она открыта модератору, её вносят в список _allowed в `supabase/tests/cc_moderators_test.sql`.
- Новая таблица со ссылкой на profiles или auth.users роняет `supabase/tests/cc_account_deletion_test.sql`, пока не решено, что с ней делать при удалении аккаунта. Файлы в хранилище ссылкой не связаны: для них нужен свой триггер в `storage_purge`.
- `delete_own_account()` переопределяют целиком. Брать надо последнее тело из `supabase/migrations/20270101120000_cc_account_erasure.sql`, иначе пропадут проверки магазинов и отелей. Личные поля чистят не в ней, а в `_profiles_forget_requests()` и соседних триггерах: команда эту функцию не вызывает.
- `site_flags_key_check` перечисляет все ключи. Миграция нового флага обязана повторить весь список из последней миграции (сейчас `supabase/migrations/20261222130000_cc_hotels_replace_homes.sql`), иначе она сломает чужой флаг.
- Для базы флаг percent значит «всем»: `battle_on()` и похожие функции долю посетителей не проверяют (`docs/flags.md`).
- Полноту профиля проверяет только сайт. `create_booking` и `save_tour` её не требуют, поэтому приложение или прямой вызов её обойдёт (`src/components/booking/BookingSheet.tsx`).
- `save_my_profile()` сохраняет непереданные город и обложку, но не bio и phone: форма, которая их не прислала, их сотрёт (`src/lib/auth.tsx`, `supabase/migrations/20261106120000_cc_social.sql`).
- Вход через WhatsApp в боевой сборке выключен: переменной `VITE_WHATSAPP_LOGIN` нет в .env и в `.github/workflows/deploy.yml`. Кнопка WhatsApp в приложениях iOS и Android ведёт на страницу, где он тоже выключен (`src/lib/whatsapp.ts`, `ios/Tourricon/Core/Backend/SignInGate.swift`).
- Вход через Apple написан в приложении и на сервере, но не включён: нужны провайдер в Supabase и секреты apple-auth. Без него App Store не примет приложение, где есть вход через Google (`docs/apple-sign-in.md`).
- Маска адресов возврата Telegram принимается только под своим доменом. Маска `*.workers.dev` или `*.lovable.app` отдала бы токен входа чужому сайту, поэтому функция её отбрасывает и пишет об этом в лог; своя маска вида `*``.<аккаунт>.workers.dev` принимается (`supabase/functions/telegram-auth/index.ts`).
- Администратор и модератор не могут войти сообщением WhatsApp (`privileged_account`) — это защита, а не ошибка (`supabase/migrations/20261106090000_cc_whatsapp_message_login.sql`).
- Очередь `apple_token_revocations` не входит в `ops_check()` и `admin_health()`: о неотозванных токенах Apple сообщения не будет. Остальные очереди в обеих функциях одни и те же: правило, как считать очередь, меняют сразу в двух местах (`supabase/migrations/20270102120000_cc_health_small.sql`).
- Оповещения о сбоях идут через telegram-notify. Если стоит он сам, администратор ничего не получит (`docs/errors.md`).
- До применения миграции сайт должен работать: код читает 42703 и PGRST202 как «ещё нет» (`src/lib/auth.tsx`, `src/lib/rpc.ts`). Это поведение нельзя убирать.
- Раздел, которого нет в `ADMIN_SECTIONS`, модератору не откроется: незнакомый адрес под `/admin` требует администратора (`sectionAccess` в `src/lib/staff.ts`).
- Повторная правка Telegram-правила «бот заблокирован» нужна сразу в двух местах: `_telegram_recipient_gone` в базе и `supabase/functions/telegram-notify/index.ts` (`docs/errors.md`).
