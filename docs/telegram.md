# Telegram: вход, бот и уведомления

Вход и регистрация через Telegram рядом с Google и email; один бот (тот же, что в окне входа), привязанный к аккаунту, присылает уведомления о заявках и даёт организатору подтвердить или отклонить заявку прямо в чате. Email остаётся вторым каналом (`docs/booking-emails.md`): Telegram добавлен, а не заменяет его.

| Что                | Где                                                                                                                                                 |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Миграция           | `drizzle/migrations/0027_cc_telegram.sql` (копия Lovable, применена)                                                                                |
| SQL-тест           | `supabase/tests/cc_telegram_test.sql` (72 проверки)                                                                                                 |
| Вход               | `supabase/functions/telegram-auth/` (OIDC), `supabase/functions/_shared/oidc.ts` (PKCE, проверка ID token)                                          |
| Бот                | `supabase/functions/telegram-webhook/` (`index.ts`, `texts.ts`), `supabase/functions/_shared/telegram-api.ts`                                       |
| Уведомления        | `supabase/functions/telegram-notify/` (`index.ts`, `templates.ts`)                                                                                  |
| Сайт               | `src/lib/telegram.ts`, `src/components/auth/TelegramButton.tsx`, `src/components/auth/pages/TelegramReturnPage.tsx`                                 |
| Профиль            | `src/components/account/TelegramSection.tsx`, `src/components/telegram/TelegramConnect.tsx`, `TelegramConnectCard.tsx`, `TelegramConnectDialog.tsx` |
| Заполнение профиля | `src/components/account/pages/ProfileCompletePage.tsx`, маршруты `account.complete.tsx` (+ `en.`, `ky.`)                                            |
| Маршруты возврата  | `src/routes/auth.telegram.tsx`, `en.auth.telegram.tsx`, `ky.auth.telegram.tsx`                                                                      |
| Тексты             | `auth.telegram`, `cabinet.account.profile.complete`, `booking.completeProfile` в `src/i18n/ru.ts`, `en.ts`, `ky.ts`                                 |
| E2E                | `e2e/telegram.spec.ts`, заглушка Telegram в `e2e/support/transitpay-mock.mjs`                                                                       |

## Что проверили до начала (фаза 0)

Discovery-документ `https://oauth.telegram.org/.well-known/openid-configuration` (снят 1 ноября 2026) и страница `https://core.telegram.org/bots/telegram-login`:

- Адреса: авторизация `https://oauth.telegram.org/auth`, токен `https://oauth.telegram.org/token`, ключи `https://oauth.telegram.org/.well-known/jwks.json`, issuer `https://oauth.telegram.org`. UserInfo нет: все данные в ID token.
- Поток: только `response_type=code`, `grant_type=authorization_code`, PKCE `S256` (и `plain`). Токен-эндпоинт принимает `client_secret_basic` и `client_secret_post`; документация показывает Basic.
- Подписи: `RS256` (по умолчанию), `ES256`, `EdDSA`, `ES256K`. Оставляем RS256: EdDSA и ES256K ограничены scope `openid` и отвергают `profile` и `phone`. В JWKS сейчас ключи RS256 (`kid: oidc-1`) и ES256; функция проверяет оба типа.
- Scope: `openid` (обязателен; `sub`, `iss`, `iat`, `exp`), `profile` (`id`, `name`, `given_name`, `family_name`, `preferred_username`, `picture`), `phone` (`phone_number`, нужно согласие), `telegram:bot_access` — разрешение боту писать пользователю. JS-библиотека называет его `write`, но authorize-эндпоинт принимает именно `telegram:bot_access` (так в discovery `scopes_supported`). `aud` = Client ID бота. **`sub` — не Telegram id**, а отдельный 19-значный идентификатор субъекта OIDC (не помещается в bigint); настоящий Telegram id приходит в claim `id` (число или строка) со scope `profile`, и именно его хранит `telegram_accounts.telegram_id`, потому что его же видит Bot API.
- Выдан ли `telegram:bot_access`, в claims не видно. Поэтому `bot_can_message` ставится только после того, как бот реально может писать: пользователь открыл чат (`/start`, кнопка на сайте) или ответил. После входа через Telegram сайт показывает «Подключить бота», пока чат не открыт.
- Lovable Cloud не давал добавить свой OIDC-провайдер в Supabase Auth (Google шёл через брокер Lovable). Поэтому OIDC делает наша Edge Function, а сессию выдаёт `generate_link` типа `magiclink` без письма: сайт обменивает `token_hash` на сессию через `verifyOtp`. Перенос в Supabase Auth упростил бы `telegram-auth`, но дизайн ниже работает без него.

## Как это устроено

### Вход через Telegram

1. Кнопка «Войти через Telegram» (`TelegramButton`) зовёт `POST /functions/v1/telegram-auth/start` с `{ mode: "login" | "link", intent: { mode, redirect, lang, origin } }`. Функция делает `state`, `nonce`, PKCE-верификатор, пишет их в `telegram_auth_requests` (15 минут, одноразово) и отдаёт адрес `https://oauth.telegram.org/auth?…`. Браузер уходит туда целиком, не в popup: так работает на телефонах и в превью (`*.workers.dev`).
2. Telegram возвращает на `<SITE_URL>/auth/telegram/callback?code&state` (`https://tourricon.com/…`) (серверный маршрут сайта `src/routes/auth.telegram.callback.ts`: он только пересылает запрос на `…/functions/v1/telegram-auth/callback`, зато в окне согласия Telegram виден домен сайта, а не хост Supabase; другой адрес — секрет `TELEGRAM_REDIRECT_URI`). Функция помечает запрос использованным, меняет код на токены (Basic с Client ID и Secret, PKCE), проверяет ID token по JWKS (подпись, `iss`, `aud`, `exp`, `nonce`).
3. Аккаунт: по `telegram_accounts.telegram_id`; в режиме `link` — пользователь сессии (чужой Telegram не присоединяется, ошибка `other_account`); иначе новый пользователь через Admin API с адресом `tg<id>@users.tourricon.app` (домен наш, писем на него нет), `email_confirm: true`, `user_metadata: { provider: "telegram", name, initial_mode }` — триггер `handle_new_user` делает профиль в выбранном режиме, как для Google.
4. `telegram_sign_in()` записывает или обновляет строку `telegram_accounts`; при первом входе заполняет профиль: никнейм из `preferred_username`, если свободен и подходит, имя и фамилию, телефон. Фото скачивается и кладётся в бакет `avatars` по той же схеме, что `ProfilePage` (`<uid>/<ts>.jpg`), ссылки Telegram временные.
5. `generate_link` типа `magiclink` для email аккаунта → `hashed_token` → 302 на `<origin><язык>/auth/telegram#token_hash=…&role=…&next=…&first=1`. Фрагмент не попадает в логи серверов. Origin берётся из `intent.origin`, если он в `TELEGRAM_ALLOWED_RETURN_ORIGINS` (поддерживается маска вида `*.workers.dev`), иначе `SITE_URL`.
6. Страница `/auth/telegram` (`TelegramReturnPage`) читает фрагмент, стирает его, зовёт `supabase.auth.verifyOtp({ type: "magiclink", token_hash })` и ведёт дальше: незаполненный профиль → `/account/complete?next=…`; новый организатор → `/organizer/onboarding`; иначе `next` или кабинет. Ошибки (`expired`, `cancelled`, `other_account`, `token`, `not_configured`) — страница с «Попробовать ещё раз».
7. Привязка из профиля: тот же поток с `mode: "link"`, сессия уходит с запросом (`supabase.functions.invoke`), возврат с `#linked=1` на страницу профиля. «Отвязать» — `unlink_telegram()`; аккаунту, у которого Telegram единственный вход (синтетический email и не привязан WhatsApp, `docs/whatsapp.md`), отказ `telegram_only_login`.

Защита: `state` и `nonce` одноразовые, PKCE S256, `code_verifier` только в базе, сравнение `nonce` постоянного времени, лимит 20 стартов в минуту с одного IP (в памяти изолята), `next` только относительные пути, ничего из данных человека не пишется в логи.

### Подсказка перед входом

Вход уводит с сайта на страницу Telegram и в мессенджер. Кто видит это впервые, останавливается на полпути: не нажимает кнопку на странице Telegram или не возвращается во вкладку. Поэтому «Войти через Telegram» на `/login` и `/register` сначала открывает окно `TelegramSignInDialog`:

- **Три шага с рисунками:** «Нажмите „Continue with Telegram“» → «Подтвердите вход в Telegram» → «Вернитесь на эту вкладку». Рисунки — SVG в самом компоненте, а не снимки экрана: не устаревают, ничего не весят, одинаковы на трёх языках.
- **Вход по QR-коду** — подсказка для компьютера без Telegram.
- **Бот:** имя из `telegram_bot_username()` (функция открыта гостям) и его кнопка «Tourricon» — сайт внутри Telegram, где входить не нужно (`docs/telegram-mini-app.md`). Если имя бота не задано, абзаца нет.
- **«Продолжить в Telegram»** запускает вход (пункт 1 выше). На телефоне кнопка закреплена внизу окна, шаги прокручиваются над ней.

Окна нет внутри Mini App (вход там не уходит из Telegram) и при привязке из профиля. Тексты — `auth.telegram.signIn` в словарях.

![Окно с шагами на компьютере](images/telegram-sign-in-guide.png)

![Окно с шагами на телефоне](images/telegram-sign-in-guide-phone.png)

### Профиль: имя, фамилия, никнейм, фото

- `profiles.username` (уникален без учёта регистра, `^[a-z0-9_]{5,32}$` — правила Telegram в нижнем регистре), `first_name`, `last_name` (до 60), `bio` (до 500), `profile_completed_at`, `notify_email`. `name` остаётся отображаемым именем, которое читает всё остальное: `save_my_profile()` держит его как «Имя Фамилия». У существующих пользователей имя разделено на два поля только там, где оно из двух слов.
- `save_my_profile(first_name, last_name, username, bio, phone)` проверяет и нормализует (нижний регистр, без `@`), ошибки с кодами `username_taken`, `username_invalid`, `profile_invalid_first_name`, `profile_invalid_last_name`, `profile_invalid_bio`, `profile_invalid_phone`. `profile_is_complete()` — имя, фамилия, никнейм и фото. `username_available()` — живая проверка в форме.
- Экран `/account/complete` (три языка) показывается после первого входа через Telegram, перед заявкой на тур (`BookingSheet`) и перед созданием тура (`/organizer/tours/new`) всем, у кого профиль неполный, включая Google и email. Просмотр сайта ничего не требует. После сохранения — возврат в `next`.
- `@никнейм` виден в меню шапки и в профиле. Публично на турах и в отзывах он пока не показывается (решение ниже).

### Бот

- `telegram_accounts`: `telegram_id`, `telegram_username`, имена, `photo_url`, `phone`, `chat_id`, `bot_can_message`, `bot_blocked_at`, `notify_bookings`. Владелец читает свою строку; пишут только функции под service role.
- Подключение чата: сайт зовёт `create_telegram_link_token()` (64 hex-символа, 30 минут, один раз) и открывает `https://t.me/<бот>?start=<token>`; бот получает `/start <token>` и через `telegram_link_chat()` привязывает чат (`bot_can_message = true`). Пока человек не нажал Start, сайт опрашивает `my_telegram_status()` раз в 4 секунды.
- `/start` без токена: знакомому — приветствие и статус уведомлений, чужому — что это и кнопка «Войти на сайт через Telegram» (`/login?telegram=1`: страница входа сама начинает вход через Telegram). `/stop` выключает уведомления, `/help` — справка. Язык ответа: `profiles.preferred_language`, иначе `language_code` Telegram, иначе русский.
- Блокировка бота (`my_chat_member` со статусом `kicked`) ставит `bot_blocked_at`; разблокировка и `/start` снимают.
- Кнопки под «Новая заявка»: «✅ Подтвердить» (`callback_data` `b:a:<uuid>`) зовёт `telegram_change_booking_status(…, 'accepted')`, отвечает на callback и правит сообщение (статус внизу, кнопок больше нет). «❌ Отклонить» (`b:r:<uuid>`) записывает ожидание в `telegram_pending_actions` (30 минут) и спрашивает причину через `force_reply`; следующий текст — причина. Устаревшая кнопка (заявка уже изменилась) отвечает текущим статусом.
- `telegram_change_booking_status()` — только service role: находит человека по Telegram id, проверяет, что аккаунт активен, выставляет `auth.uid()` на него на время транзакции и зовёт `_change_booking_status()` с теми же правилами, что на сайте. История статусов и уведомления видят того же действующего, что при действии на сайте. `change_booking_status()` стал тонкой обёрткой над `_change_booking_status()`.

### Уведомления

- `telegram_notifications` — близнец `booking_emails`: `dedupe_key`, те же шесть видов плюс `test` и `tour_edited` («Модератор поправил тур», docs/moderators.md; `claim` отдаёт его только с `p_tour_edits`), `chat_id`, `lang`, `data`, статусы `pending | sending | sent | failed`, 5 попыток, зависшие в `sending` 15 минут уходят на повтор. `telegram_notifications_claim()` / `telegram_notifications_mark()` как у писем; `p_final` — больше не пытаться (человек заблокировал бота).
- Триггер на `bookings` строит данные один раз и зовёт `booking_notify()`: письмо — если есть адрес и у человека не выключены письма (`profiles.notify_email`); сообщение в Telegram — если есть `chat_id`, `bot_can_message`, `notify_bookings` и нет `bot_blocked_at`. Кто что получает — как у писем. Демо-заявки ничего не шлют. `booking_email_of()` возвращает `null` для адреса `@users.tourricon.app`: аккаунту из Telegram писем нет, но email из формы заявки по-прежнему главнее. Поэтому форма заявки этот служебный адрес не подставляет (`isServiceEmail()` в `src/lib/auth.tsx`): человек может вписать свою почту сам.
- `telegram-notify` шлёт `sendMessage` (HTML, всё от людей экранировано), не чаще сообщения в секунду в один чат и 25 в секунду всего; 403 — чат помечается заблокированным, сообщение `failed`; 429 — пауза `retry_after`. Тексты в `templates.ts` на трёх языках, та же суть, что в письмах, с кнопкой на нужную страницу.
- **Друзья и поездки вместе** (docs/social.md) — своя очередь `telegram_social_notifications` с теми же столбцами и правилами (5 попыток, зависшие 15 минут на повтор): `telegram_social_claim()` / `telegram_social_mark()`. Виды: `friend_request`, `trip_invite`, `trip_join_request`, `trip_member_joined`, `trip_status`; тексты на трёх языках в `supabase/functions/telegram-notify/social.ts`, кнопка «Открыть друзей» или «Открыть поездку». Общую очередь, её список видов и `telegram_notifications_claim()` соцсеть не трогает: старая версия `telegram-notify` эти сообщения не увидит. `telegram-notify` берёт обе очереди за один проход; ошибка очереди соцсети (кроме 404 без миграции) не мешает заявкам. Условие: есть `chat_id`, `bot_can_message`, нет `bot_blocked_at` и включён `telegram_accounts.notify_social` (переключатель «Друзья и поездки в Telegram» в профиле туриста, по умолчанию включён); `notify_bookings` для них не нужен — заявки и соцсеть выключаются отдельно. `trip_status` — `accepted` (тем, кого везёт принятая заявка или дополнение), `rejected`, `cancelled`, `completed` (тем, кто был в туре), `approved` (взяли в поездку) и `dropped` («Место не подтверждено»: отклонили или отменили дополнение, а поездка идёт). `/stop` выключает оба вида (`telegram_set_notify()`) — так бот и отвечает, и в `/help` и описании команды; включают их обратно переключатели в профиле на сайте, раздел «Telegram».
- **«Магазин для туристов»** (docs/shop.md) — ещё одна своя очередь, `telegram_shop_notifications`, по тем же правилам: `telegram_shop_claim()` / `telegram_shop_mark()`. Виды: `shop_request_new` (магазину и администраторам), `shop_request_status` (туристу, на языке заявки), `shop_application_result` (результат заявки «Стать продавцом», заявителю), `shop_item_reviewed` (результат модерации товара, аккаунту магазина) и `shop_review_new` (новый отзыв, магазину). Функция передаёт в `telegram_shop_claim` список видов, которые умеет писать (`p_kinds`), и получает только их. Тексты на трёх языках в `supabase/functions/telegram-notify/shop.ts`. `telegram-notify` берёт три очереди за один проход. Условие для человека то же, что у заявок на туры (`notify_bookings`). Магазину сообщение уходит в его чат `shop_sellers.telegram_chat_id` или в Telegram его аккаунта.
- Организатору в «Новой заявке» поездки вместе — строка «Группа друзей: Айгерим, Айбек +1 без аккаунта» (данные `group` из `booking_emails_queue()`, контактов участников нет).
- **«⏰ Завтра поездка»** (`trip_reminder`, docs/kochkor-helper.md, «В Telegram»): `telegram_trip_reminders_enqueue()` ставит напоминания на завтрашние подтверждённые заявки; задание pg_cron `telegram-trip-reminders` (13:00 UTC) зовёт её и сразу `telegram-notify` с `x-cron-secret`. `claim` отдаёт этот вид только с `p_trip_reminders`. «Заявка подтверждена» и напоминание несут «🎒 Что взять» из тура и кнопку-ссылку на список барашка (`/tours/<тур>?pack=1`).
- Запуск без расписания, как у писем: `kickNotifications()` в `src/lib/booking.ts` дёргает `booking-emails` и `telegram-notify` после заявки или смены статуса (туристом, организатором, админом); `telegram_notifications_ping()` разрешает запуск раз в 10 секунд. Вебхук дёргает `telegram-notify` сам после действия в чате. Внешний планировщик — `POST …/functions/v1/telegram-notify` с `x-cron-secret` из `select cron_secret from public.telegram_settings`.

### Организатор

- Без работающего чата с ботом тур нельзя отправить на модерацию: `submit_tour_for_review()` отказывает с `telegram_not_connected` (константа `telegram_required_for_organizers()` возвращает `true`), черновики сохраняются. Публикация админом не затронута.
- Карточка «Подключите Telegram, чтобы получать заявки» (`TelegramConnectCard`) — только в онбординге.
- В кабинете (главная `/organizer` и «Мои туры») — тихая строка «Заявки — сразу в Telegram · Подключить» (`TelegramNudge` в `TelegramConnectDialog.tsx`): открывает окно с теми же шагами. Пока статус грузится или бот уже подключён, строки нет.
- В редакторе тура про Telegram ничего нет, пока тур заполняется. «Опубликовать» без бота сохраняет черновик и открывает окно «Подключите Telegram» (`TelegramConnectDialog`); когда бот подключён, в окне появляется «Опубликовать тур» — отправка продолжается. Новый тур сначала сохраняется и открывается на своей странице редактирования с `?telegram=connect`; туда же возвращает привязка аккаунта через Telegram, и окно открывается снова на следующем шаге. Кнопка «На модерацию» в списке «Мои туры» без бота открывает то же окно. Если человек вошёл через Telegram и открыл чат, окна нет: тур сразу уходит на модерацию.
- Публичный контакт `organizer_profiles.telegram` подставляется из `@telegram_username`, если пуст.
- Блок «Уведомления» (`TelegramSection`) есть в профиле туриста и в профиле организатора: Telegram вкл/выкл, email вкл/выкл, «Отправить тестовое сообщение», «Отвязать». У туриста ещё «Друзья и поездки в Telegram» (`set_telegram_social_notifications()`, docs/social.md).
- «Как это работает» (`TelegramGuideDialog`) под кнопками подключения: три преимущества и три шага, текущий шаг подсвечен по статусу человека (не привязан → привязан, бот молчит → готово). На странице «Организаторам» третье преимущество — заявки в Telegram.

## Что сделать вручную

1. **BotFather.** Создать бота (например `@TourriconBot`), название «Tourricon», аватар с логотипом, `/setdescription`, `/setabouttext`. В мини-приложении BotFather: бот → **Bot Settings → Web Login**, блок **Redirect URIs** (в документации Telegram — «Allowed URLs»): добавить `https://tourricon.com/auth/telegram/callback`, то есть `SITE_URL` + `/auth/telegram/callback`; там же взять **Client ID** и **Client Secret**. Адрес сверяется буква в букву: с другого адреса Telegram отвечает «redirect_uri required». Строки добавлять кнопкой «Add a Redirect URI», старые не стирать: пока `tourricon.app` перенаправляет Lovable, в списке остаётся и `https://tourricon.app/auth/telegram/callback`. Для превью (`*.workers.dev`) нужен его полный адрес возврата, иначе вход там не заработает. Блоки «Trusted Origins» и «Native Login» не нужны. Алгоритм подписи оставить RS256 (Advanced). Проверка без входа: `GET https://oauth.telegram.org/auth?client_id=…&redirect_uri=…&response_type=code&scope=openid` открывает страницу «Log in with Telegram», а не ошибку.
2. **Секреты Edge-функций** (Supabase → Edge Functions → Secrets, `docs/deploy.md`, «Переменные»): `TELEGRAM_CLIENT_ID`, `TELEGRAM_CLIENT_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (случайная строка 32+ символа), `SITE_URL` = `https://tourricon.com`, `TELEGRAM_ALLOWED_RETURN_ORIGINS` = `https://tourricon.app,*.workers.dev` (через запятую). Ни один не попадает в клиентский код.
3. **Миграция** применена: `drizzle/migrations/0027_cc_telegram.sql` (после `…cc_launch_hardening` и `…cc_booking_emails`). Типы Supabase перегенерировать: в `src/integrations/supabase/types.ts` появятся новые колонки `profiles` и функции (черновик этих типов уже в репозитории).
4. **Функции** задеплоить в проект Supabase (`docs/deploy.md`): `telegram-auth`, `telegram-webhook`, `telegram-notify` (все с `verify_jwt = false`, `supabase/config.toml`).
5. **Вебхук и имя бота** — один раз: в админке `/admin`, карточка «Telegram-бот», кнопка «Настроить бота» (под сессией администратора; service role key не нужен). То же делает `POST …/functions/v1/telegram-webhook/setup` с `Authorization: Bearer <service role key>`. Ответ `{"bot":"TourriconBot","webhook":true,"commands":true,"menu_button":true}` (`menu_button` — кнопка меню чата, открывает Mini App, docs/telegram-mini-app.md): записан `telegram_settings.bot_username` (сайт строит из него ссылку `t.me/…`), зарегистрирован вебхук с `secret_token` и `allowed_updates: message, callback_query, my_chat_member`, поставлен список команд на трёх языках. Повторное нажатие безопасно, например после смены токена.

6. **Проверка на сайте** (вход через Telegram с адреса, которого нет в Redirect URIs, не работает): «Войти через Telegram» на `/login` → согласие → `/auth/telegram` → кабинет (экран «Расскажите о себе» — только если Telegram не дал ника или фото). В профиле «Подключить бота» → Start в Telegram → карточка зелёная. Заявка на тестовый тур → организатору сообщение с кнопками → «Подтвердить» → туристу сообщение с контактами.
7. **Очередь:** `select kind, status, last_error, created_at from public.telegram_notifications order by created_at desc limit 20;` и `select telegram_username, bot_can_message, bot_blocked_at, notify_bookings from public.telegram_accounts;`.

## Ограничения и решения

- **Mini App** сделан: `docs/telegram-mini-app.md`. Тот же бот, личность по `telegram_accounts.telegram_id`, сессию выдаёт `telegram-auth/miniapp` после проверки `initData`; кнопка меню и кнопки уведомлений открывают сайт внутри Telegram.
- **Фото обязательно для всех**, включая туристов (значение по умолчанию: да; `profile_is_complete()` требует `avatar_url`). Снять требование — одна строка в функции и в `isProfileComplete()`.
- **Никнейм публично не показывается** (на турах, в отзывах): только в профиле и меню. Включить — решение продукта.
- **Telegram обязателен для организаторов** при отправке на модерацию (`telegram_required_for_organizers()` = true). Чтобы снять, заменить на `false` новой миграцией.
- Лимиты Telegram: 1 сообщение/с в чат, ~30/с всего (функция держит 25), `callback_data` ≤ 64 байт, `/start` payload ≤ 64 символа — токен 64 hex символа ровно укладывается.
- В памяти изолята живёт только лимит стартов входа; всё остальное в базе, функции без состояния.

## Тесты

- `supabase/tests/cc_telegram_test.sql`: правила никнейма и `save_my_profile`, закрытые таблицы, привязка по токену (одноразовость, чужой Telegram), первый вход и повторный, синтетический адрес без писем, оба канала для каждого события, выключенные письма и заблокированный бот, действия из бота с правилами сайта и историей, `claim`/`mark`/ping, отправка на модерацию без Telegram.
- `e2e/telegram.spec.ts` (заглушки Telegram в `e2e/support/transitpay-mock.mjs`): вход через Telegram с локально подписанным ID token (имя, ник и фото из Telegram — профиль сразу полный, без «Расскажите о себе»), второй вход в тот же аккаунт, привязка `/start <token>`, заявка → сообщение организатору с кнопками → «Подтвердить» через callback → сообщение туристу.
- Окно с шагами перед входом — первый сценарий `e2e/telegram.spec.ts`: три шага, QR, ссылка на бота, «Отмена» оставляет на `/login`.
- Экран «Расскажите о себе» на пути: перед заявкой — `e2e/mvp.spec.ts`, перед первым туром нового аккаунта — `e2e/dual-mode.spec.ts` (фото через окно обрезки, фамилия, ник).
- Функции прогоняются в Node (стенд e2e исполняет их без Deno), без `npm:`-зависимостей.
