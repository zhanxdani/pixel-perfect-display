# Уведомления в браузере (Web Push) и в приложениях iOS (APNs) и Android (Firebase)

Уведомления на телефоне и компьютере для тех, кто не подключил Telegram (задача G2, `docs/improvement-plan.md`). Приходят, даже когда сайт закрыт: браузер держит подписку, сервер шлёт сообщение через push-сервис браузера (Google, Mozilla, Apple, Microsoft).

Всё, что про браузеры, — за флагом `web_push` (`docs/flags.md`). Пока он выключен, подписаться нельзя и в очередь для браузеров ничего не ставится. Приложение iOS получает те же события через Apple — раздел «Приложение iOS (APNs)», приложение Android через Google — «Приложение Android (Firebase)».

| Что           | Где                                                                                                                                           |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Миграция      | `supabase/migrations/20261202110000_cc_web_push.sql`                                                                                          |
| Отправка      | Edge-функция `supabase/functions/push-notify/` (`index.ts`, тексты — `templates.ts`)                                                          |
| SQL-тест      | `supabase/tests/cc_web_push_test.sql`                                                                                                         |
| Сервис-воркер | `public/sw.js`: обработчики `push` и `notificationclick`                                                                                      |
| Клиент        | `src/lib/push.ts`: подписка этого браузера, категории, «Проверить», запуск `push-notify`                                                      |
| Интерфейс     | `src/components/account/PushSection.tsx` (профиль), строка в «Настройках», `src/components/booking/PushOffer.tsx`                             |
| e2e           | `e2e/push-notify.spec.ts`, `e2e/push-subscribe.spec.ts`, `e2e/push-worker.spec.ts`, заглушка push-сервиса `e2e/support/push-service-mock.mjs` |

## О чём уведомляем

| Событие                                 | `kind`                 | Категория | Откуда                                                                                             | Страница                                                    |
| --------------------------------------- | ---------------------- | --------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Новая заявка — организатору             | `booking_new`          | заявки    | триггер `bookings_push_new` на новую заявку                                                        | `/organizer/bookings`                                       |
| Заявка подтверждена                     | `booking_accepted`     | заявки    | триггер `bookings_push` на смену статуса                                                           | `/account/bookings`                                         |
| Заявка отклонена                        | `booking_rejected`     | заявки    | то же                                                                                              | `/account/bookings`                                         |
| Поездку отменил организатор или команда | `booking_cancelled`    | заявки    | то же; отмену самим туристом не шлём                                                               | `/account/bookings`                                         |
| Ответ на заявку на жильё — гостю        | `hotel_request_status` | заявки    | `_hotel_guest_notify()`: приняли, отказали, отменили, не ответили вовремя ([hotels.md](hotels.md)) | `/account/bookings?tab=hotels`                              |
| Новое сообщение в чате заявки           | `chat_message`         | чат       | триггер `booking_messages_push`                                                                    | `/account/bookings?chat=…` или `/organizer/bookings?chat=…` |
| Завтра поездка                          | `trip_reminder`        | поездки   | `push_trip_reminders_enqueue()`, каждый день в 19:00 Бишкека                                       | `/account/bookings`                                         |
| Освободилось место (лист ожидания)      | `seat_free`            | поездки   | триггер `social_notifications_push` на колокольчик `seat_free`                                     | `/tours/<slug>?departure=…`                                 |
| Проверка с настроек                     | `test`                 | —         | `send_test_push()`                                                                                 | `/account/settings`                                         |
| События опыта и батла                   | `xp`                   | `xp`      | `xp_events_deliver()` раз в 5 минут (`docs/xp.md`)                                                 | `/account/xp` или `/battle`                                 |

- События те же, что у Telegram-уведомлений туристу (`docs/telegram.md`), но ставятся своими триггерами: защищённые функции, которые ставят Telegram-очередь, не менялись.
- **Чат:** уведомление получает другая сторона — турист или организатор. Пока получатель не прочитал прошлое, новые сообщения в течение 15 минут не добавляют уведомлений: одно на пачку, как в Telegram. Текста сообщения в уведомлении нет — только кто написал и по какому туру: уведомление видно на заблокированном экране.
- **Отмена из Telegram-бота** приходит в базу без аккаунта (`auth.uid()` пуст), поэтому push об отмене из бота не уходит. Турист с ботом узнаёт о ней в Telegram.
- **Жильё:** ответ на каждую заявку — своё уведомление (`thread` — `stay:<id заявки>`): на Android новое с тем же `thread` встаёт на место прежнего.
- Демо-заявки, демо-туры и демо-организаторы ничего не шлют.

## Кто получает

`_push_enqueue()` ставит уведомление, только если всё сразу:

1. флаг `web_push` пускает получателя: `off` — никого, `staff` — администраторов и модераторов, `percent` и `all` — всех (долю посетителей решает страница, база её не знает);
2. аккаунт активен (`is_active_user`);
3. категория включена: `profiles.push_bookings`, `push_chat`, `push_trips` (по умолчанию все три включены); у категории `xp` своей колонки нет — её переключатель «Батл и опыт» (`profiles.notify_xp`) проверяет `xp_events_deliver()` до постановки (`docs/xp.md`, «Уведомления»);
4. у аккаунта есть хотя бы один браузер с подпиской.

Это правила канала «браузер». У приложений свои каналы со своими правилами (раздел «Приложение iOS (APNs)»): флаг `web_push` на них не действует. Куда пойдёт строка очереди, решается при постановке и записано в `push_notifications.targets` (`web`, `ios`, `android` — всё, что подходит).

Одинаковое событие не встанет дважды: у строки очереди уникальный `dedupe_key`.

## База

**`push_subscriptions`** — одна строка на браузер: `endpoint` (уникальный адрес push-сервиса), ключи `p256dh` и `auth`, `lang` (язык текстов на этом устройстве), `user_agent` (до 300 знаков), `created_at`, `last_ok_at`, `failures` (неудачи подряд).

- `save_push_subscription(p_endpoint, p_p256dh, p_auth, p_lang, p_user_agent)` — сохранить подписку этого браузера. Тот же браузер под другим аккаунтом переходит к нему: устройство уведомляет того, кто им пользуется сейчас. Не больше 10 браузеров на аккаунт, лишний — самый старый. Ошибки: `push_unavailable` (флаг не пускает), `push_invalid_subscription`.
- **Адрес подписки проверяется:** только `https` и только хосты push-сервисов из `push_settings.allowed_hosts` (`googleapis.com`, `push.services.mozilla.com`, `push.apple.com`, `notify.windows.com` и их поддомены). Иначе функция отправляла бы запросы на любой адрес, который ей подсунули. Новый push-сервис добавляется в этот список.
- `delete_push_subscription(p_endpoint)` — убрать подписку этого браузера (выключение и выход из аккаунта). Чужую не трогает.
- `my_push_status(p_endpoint)` — `{available, bookings, chat, trips, devices, this_device}` для настроек.
- `set_push_prefs(p_bookings, p_chat, p_trips)` — категории; `null` оставляет как было.
- `send_test_push()` — проверочное уведомление на все браузеры и телефоны аккаунта, не чаще раза в минуту; без браузеров и телефонов — `push_no_devices`.

**`push_notifications`** — очередь, как у остальных воркеров: `kind`, `data`, `dedupe_key`, `status` (`pending` → `sending` → `sent` / `failed`), `attempts`, `last_error`, `locked_at`, `sent_at`. В `data` — то, что нужно тексту: название тура на трёх языках, имя, дата, путь страницы без языка и `localized` (кабинет организатора только на русском, к его путям язык не добавляется). Строки старше 30 дней (`sent` и `failed`) удаляет ежедневный запуск напоминаний.

**`push_settings`** — одна строка: `function_url`, `cron_secret`, `allowed_hosts`, `last_run_at`.

Таблицы закрыты для API (`cc_grants_test.sql`), работа только через функции.

## Отправка: `push-notify`

1. Забирает пачку (`push_notifications_claim`) вместе с браузерами получателя (и его телефонами — «Приложение iOS (APNs)», «Приложение Android (Firebase)»).
2. Каждому браузеру — запрос по протоколу Web Push (RFC 8030): текст на языке подписки, шифрование `aes128gcm` (RFC 8291), подпись VAPID (RFC 8292). Тело всегда 4096 байт: по длине нельзя угадать текст.
3. Ответ push-сервиса — в `push_subscription_report`:
   - 2xx — доставлено, `failures = 0`, `last_ok_at`;
   - **404 или 410** — подписки больше нет (человек отписался, удалил браузер): строка удаляется;
   - всё остальное (429, 5xx, нет ответа) — `failures + 1`; **5 неудач подряд** — строка удаляется.
4. Уведомление `sent`, если дошло хотя бы до одного браузера. Если браузеров не осталось — `failed` сразу. Иначе — снова в очередь, но не раньше чем через `attempts²` минут (1, 4, 9, 16); после пятой попытки — `failed`.

**Что внутри уведомления:** `{title, body, path, tag}`. `path` — единственное, что сервис-воркер кладёт в данные уведомления: по нажатию он открывает эту страницу. `tag` у чата один на заявку: новое уведомление заменяет прошлое, а не копится.

**Время жизни** у push-сервиса (`TTL`), если устройство не в сети: заявки — сутки, напоминание — 12 часов, чат и «место освободилось» — 6 часов, проверка — 10 минут. Заявки и чат идут с `Urgency: high`.

**Кто запускает:**

- pg_cron каждую минуту, если в очереди есть работа: задание `push-notify-kick` → `push_notify_kick()` → `POST` с `x-cron-secret` из `push_settings` (как в R1, `docs/deploy.md`, «Расписание»);
- напоминания: задание `push-trip-reminders` в 13:00 UTC (19:00 Бишкека) ставит их и сразу зовёт `push_notify_kick()`;
- сайт после события — с сессией посетителя; `push_notifications_ping()` пускает один запуск в 10 секунд и ни одного, пока флаг выключен.

### Библиотека

Шифрование и подпись — [`@block65/webcrypto-web-push`](https://github.com/block65/webcrypto-web-push), версия закреплена: `npm:@block65/webcrypto-web-push@2.0.0` в `push-notify/index.ts` и `"2.0.0"` в `devDependencies` `package.json` (для e2e-стенда). Почему она:

- только Web Crypto: одинаково работает в Deno (Supabase Edge Functions) и в Node (e2e-стенд запускает функцию в Node);
- `aes128gcm` и схема `vapid` из RFC 8292 — то, что принимают все нынешние push-сервисы, включая Apple; устаревший `aesgcm` не поддерживает;
- MIT, одна маленькая зависимость (`uint8array-extras`), около 1,8 млн загрузок в месяц;
- ключи в том же формате, что печатает `npx web-push generate-vapid-keys`.

Популярный `web-push` не подошёл: он на `node:crypto` и `https`, в Deno работает через совместимость, а не напрямую. Обновлять библиотеку — менять версию в обоих местах: e2e-стенд откажется запускаться, если версии разошлись (`e2e/support/npm-specifiers.mjs`).

## Ключи

Пара ключей VAPID — подпись сервера для push-сервисов. Создаётся **один раз**, в репозиторий кладётся только публичный.

1. Создать пару на своём компьютере:

   ```sh
   npx web-push generate-vapid-keys
   ```

   Команда печатает `Public Key` и `Private Key` (base64url).

2. **Публичный** ключ:
   - в `.env` репозитория: `VITE_VAPID_PUBLIC_KEY=<Public Key>` (попадает в код сайта, им браузер подписывается);
   - в Supabase → Edge Functions → Secrets: `VAPID_PUBLIC_KEY` — то же значение (функция передаёт его push-сервису вместе с подписью).
3. **Приватный** ключ — только в Supabase → Edge Functions → Secrets: `VAPID_PRIVATE_KEY`. Никуда больше, в чаты и в репозиторий — нет.
4. `VAPID_SUBJECT` — по желанию; по умолчанию `mailto:support@tourricon.com`. На этот адрес push-сервисы пишут, если с рассылкой что-то не так, поэтому ящик должен читаться.

**Менять ключи нельзя без причины.** Подписки браузеров привязаны к публичному ключу: после смены push-сервисы отвечают отказом, и каждая подписка удаляется после пяти неудач. Людям придётся включить уведомления заново.

Без ключей VAPID, APNs и Firebase функция отвечает `{"skipped": "no VAPID keys"}` и ничего не отправляет; очередь ждёт.

## Приложение iOS (APNs)

Родное приложение iOS (`docs/ios-native-plan.md`, работа «С2») получает те же события через Apple Push Notification service: в окне приложения (WKWebView) Web Push нет. Очередь, события и тексты общие с браузерами; приложение — второй получатель той же строки очереди.

| Что              | Где                                                                                                 |
| ---------------- | --------------------------------------------------------------------------------------------------- |
| Миграция         | `supabase/migrations/20261218130000_cc_push_devices.sql`                                            |
| Отправка в Apple | `supabase/functions/_shared/apns.ts` (ключ, запрос, разбор ответа), вызывает `push-notify/index.ts` |
| SQL-тест         | `supabase/tests/cc_push_devices_test.sql`                                                           |
| Тест запроса     | `e2e/support/apns.test.mjs` — с ключом, созданным в тесте; в Apple ничего не уходит                 |
| e2e              | `e2e/push-notify.spec.ts` (тест 6: без ключа телефон пропускается), `e2e/admin-health.spec.ts`      |
| Пульт            | `/admin/health`, карточка «Уведомления iPhone (APNs)» (`docs/health.md`)                            |

**Не проверено:** настоящая доставка на iPhone. Здесь нет ни ключа Apple, ни устройства. Проверены сборка запроса, подпись, разбор ответов Apple и работа базы; первый запрос в Apple произойдёт, когда владелец задаст секреты и приложение зарегистрирует устройство.

### Что включено сразу

Решение владельца:

| Вид в приложении | Ключ        | По умолчанию | Какие события                                                                             | Где хранится                  |
| ---------------- | ----------- | ------------ | ----------------------------------------------------------------------------------------- | ----------------------------- |
| Заявки           | `bookings`  | включено     | `booking_new` (организатору), `booking_accepted`, `booking_rejected`, `booking_cancelled` | `profiles.push_bookings`      |
| Чат              | `chat`      | включено     | `chat_message`                                                                            | `profiles.push_chat`          |
| Поездки          | `trips`     | включено     | `seat_free`; напоминания о туре приложение ставит само (ниже)                             | `profiles.push_trips`         |
| Опыт (XP)        | `xp`        | выключено    | `xp`, кроме событий батла                                                                 | `profiles.app_push_xp`        |
| Батл             | `battle`    | выключено    | `xp` с событием `battle_…` или `season_result`                                            | `profiles.app_push_battle`    |
| Конкурсы         | `contests`  | выключено    | **событий на сервере пока нет**                                                           | `profiles.app_push_contests`  |
| Новые туры       | `new_tours` | выключено    | **событий на сервере пока нет**                                                           | `profiles.app_push_new_tours` |

- **Заявки, чат и поездки — те же переключатели, что у браузеров** (`set_push_prefs`): один аккаунт — один ответ на всех устройствах. Выключил «Чат» в приложении — выключил и в браузере.
- **Опыт и батл в приложении выключены, пока человек не включит**, хотя в браузере и Telegram они включены. Кроме своего переключателя им нужен общий «Батл и опыт» (`profiles.notify_xp`, `set_xp_notify`): он проверяется до любого канала. Его состояние приходит в `xp_master`.
- **Конкурсы и новые туры:** переключатель хранится, но событий, которые сервер ставил бы в очередь, ещё нет. Поле `sending` в ответе `my_app_push_status` перечисляет виды, по которым сервер сегодня что-то шлёт; экран настроек показывает только их.
- **Флаг `web_push` на приложение не действует.** Воротами служит само приложение: без зарегистрированного устройства в очередь для `ios` ничего не встаёт.
- **«Завтра поездка» (`trip_reminder`) в приложение не идёт.** Приложение само ставит напоминания на телефоне за день и за два часа до встречи.

### Время встречи для напоминаний

Серверного расписания «за два часа» нет и не строилось. Приложение берёт дату из заявки (`bookings.desired_date`, у выезда — `tour_departures.starts_on`) и место сбора из тура (`tours.start_point`) функцией `my_trip_reminders(p_lang)` ([booking-chat.md](booking-chat.md), «Приложение iOS»).

**Времени встречи в базе нет** — только дата. Напоминание «за день» можно поставить по дате; для «за два часа» нужно поле времени у тура или выезда и строка для него в мастере тура. Это отдельная работа и решение владельца; до неё приложение может ставить второе напоминание на утро дня поездки.

### Договор с приложением

Все функции — для вошедшего человека (`authenticated`), вызываются через `rpc`, как остальные функции сайта.

**`register_push_device(p_token, p_environment, p_app_version, p_lang, p_platform)`** — приложение вызывает при каждом запуске после входа и когда iOS выдал новый токен.

- `p_token` — токен устройства APNs в hex (64 знака; регистр и пробелы по краям не важны);
- `p_environment` — `sandbox` для сборки из Xcode, `production` для TestFlight и App Store (по умолчанию `production`). От него зависит, на какой сервер Apple уйдёт запрос; неверное значение Apple отвергает как `BadDeviceToken`, и устройство удаляется;
- `p_app_version` — версия приложения, до 32 знаков; `p_lang` — `ru`, `en` или `ky` (язык текстов на этом телефоне); `p_platform` — `ios` (по умолчанию) или `android` («Приложение Android»).
- Тот же токен под другим аккаунтом переходит к нему: телефон уведомляет того, кто в нём сейчас. Не больше 10 устройств на аккаунт, лишнее — то, что дольше всех не запускалось.
- Ошибки: `push_invalid_device` (токен, окружение или платформа), `auth_required`.

**`unregister_push_device(p_token)`** — при выходе из аккаунта и когда человек выключил уведомления в приложении. Чужой токен не трогает.

**`my_app_push_status(p_token)`** — для экрана настроек. Ответ (его же возвращают три остальные функции):

```json
{
  "prefs": {
    "bookings": true,
    "chat": true,
    "trips": true,
    "xp": false,
    "battle": false,
    "contests": false,
    "new_tours": false
  },
  "xp_master": true,
  "sending": ["bookings", "chat", "trips", "xp", "battle"],
  "devices": 1,
  "this_device": true,
  "android_ready": false
}
```

`android_ready` — ключ Firebase задан, и Google принял последнее отправленное (`push_fcm_report`). Пока это не так, приложение Android спрашивает новости само («Приложение Android»); iPhone это поле не читает.

**`set_app_push_prefs(p_bookings, p_chat, p_trips, p_xp, p_battle, p_contests, p_new_tours)`** — переключатели; `null` (или пропущенный аргумент) оставляет как было.

**`send_test_push()`** — «Проверить»: уведомление на все телефоны и браузеры аккаунта, не чаще раза в минуту.

**Сайт внутри приложения** раздел «Уведомления на этом устройстве» не показывает (значение `"ios-app"` у `pushSupport()`, `docs/ios-app.md`): у приложения свой экран настроек на этих функциях.

### Что приходит на телефон

Запрос в Apple: `POST https://api.push.apple.com/3/device/<токен>` (для `sandbox` — `api.sandbox.push.apple.com`), HTTP/2, заголовки `apns-topic: com.tourricon.app`, `apns-push-type: alert`, `apns-priority: 10` для заявок и чата и `5` для остального, `apns-expiration` — то же время жизни, что у браузеров. У чата ещё `apns-collapse-id: chat:<id заявки>`: новое сообщение заменяет прошлое, как `tag` в браузере.

Тело:

```json
{
  "aps": {
    "alert": { "title": "Новое сообщение по заявке", "body": "Айжан · «Озеро Ала-Куль»" },
    "sound": "default",
    "thread-id": "chat:7e100000-0000-4000-8000-000000000001"
  },
  "id": "<id строки очереди>",
  "kind": "chat_message",
  "route": {
    "name": "chat",
    "booking_id": "7e100000-0000-4000-8000-000000000001",
    "role": "tourist"
  },
  "path": "/account/bookings?chat=7e100000-0000-4000-8000-000000000001"
}
```

- Тексты — те же, что в браузере (`push-notify/templates.ts`, опыт — `_shared/xp-texts.ts`), на языке устройства. Текста сообщения чата в уведомлении нет.
- **`route`** — экран приложения (`App/Routes.swift`):

  | `kind`                                                      | `route`                                                                                       |
  | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
  | `booking_new`                                               | `{"name": "organizer_booking", "booking_id"}`                                                 |
  | `booking_accepted`, `booking_rejected`, `booking_cancelled` | `{"name": "booking", "booking_id"}`                                                           |
  | `chat_message`                                              | `{"name": "chat", "booking_id", "role"}` — `role`: чья это сторона, `tourist` или `organizer` |
  | `seat_free`                                                 | `{"name": "tour", "slug", "departure_id"?}`                                                   |
  | `xp`                                                        | `{"name": "xp"}` или `{"name": "battle"}`                                                     |
  | `test`                                                      | `{"name": "settings"}`                                                                        |
  | `hotel_request_status`                                      | `{"name": "web"}` — своего экрана у жилья нет                                                 |
  | остальное, и строки без нужных данных                       | `{"name": "web"}`                                                                             |

- **`path`** — страница сайта на языке устройства, всегда есть. Для `{"name": "web"}` и для экрана, которого в приложении ещё нет, приложение открывает её в `WebScreen`. Неизвестное имя маршрута приложение обрабатывает так же: новые имена будут добавляться.
- **`thread-id`** — группа в центре уведомлений: `chat:<id заявки>`, `booking:<id заявки>`, `tour:<slug>`, `xp`, `battle`, `settings`.
- **Счётчика на значке (`badge`) сервер не шлёт.** Непрочитанное считается в трёх чатах и колокольчике разными функциями; приложение ставит значок само по своим данным (`setBadgeCount`).

### Ответ Apple

`push_device_report` по каждому устройству:

- 200 — доставлено Apple, `failures = 0`, `last_ok_at`;
- **410** (`Unregistered`: приложение удалено или токен заменён) и **400 `BadDeviceToken` / `DeviceTokenNotForTopic`** — устройство удаляется; приложение зарегистрируется заново при следующем запуске;
- 429, 5xx, нет ответа — `failures + 1`, устройство остаётся, уведомление уйдёт со следующей попытки. По числу неудач устройство не удаляется: сбой Apple — не вина телефона;
- **403 и отказы про ключ, команду или bundle id** (`InvalidProviderToken`, `ExpiredProviderToken`, `TopicDisallowed`, `BadTopic` и подобные) — виноват не телефон. Запуск больше не обращается к Apple, устройства не трогает, пишет отказ в `push_settings.apns_last_error` (`push_apns_report`), и карточка пульта краснеет.

Уведомление `sent`, если дошло хотя бы до одного браузера или телефона.

### Ключ APNs

Три секрета функций (Supabase → Edge Functions → Secrets). **В репозиторий и в чат они не попадают.**

| Секрет         | Что это                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `APNS_KEY_P8`  | весь текст файла `AuthKey_XXXXXXXXXX.p8`, вместе со строками `-----BEGIN PRIVATE KEY-----` и `-----END PRIVATE KEY-----` |
| `APNS_KEY_ID`  | Key ID ключа, 10 знаков                                                                                                  |
| `APNS_TEAM_ID` | Team ID, 10 знаков                                                                                                       |
| `APNS_TOPIC`   | по желанию: bundle id, по умолчанию `com.tourricon.app`                                                                  |

**Создать ключ (один раз):**

1. https://developer.apple.com/account → «Certificates, IDs & Profiles» → слева «Keys» → синий «+».
2. «Key Name» — например, `Tourricon APNs`. Поставьте галочку «Apple Push Notifications service (APNs)» → «Configure»: «Environment» — «Sandbox & Production», «Key Restriction» — «Team Scoped (All Topics)» → «Save».
3. «Continue» → «Register» → «Download». Файл `AuthKey_XXXXXXXXXX.p8` скачивается **один раз**: сохраните его в надёжном месте (менеджер паролей). На этой же странице — «Key ID».
4. Team ID: https://developer.apple.com/account → «Membership details» → «Team ID».
5. У приложения должна быть включена возможность уведомлений: «Identifiers» → `com.tourricon.app` → галочка «Push Notifications» (Xcode ставит её сам, когда в проект добавлена «Push Notifications»).

**Задать секреты:**

1. https://supabase.com/dashboard/project/uetrlqujkjnmpfklrlwm/functions/secrets (Supabase → проект → Edge Functions → Secrets).
2. «Add new secret»: имя `APNS_KEY_P8`. Откройте файл `.p8` в текстовом редакторе (Mac: правой кнопкой → «Открыть в программе» → TextEdit; Windows: правой кнопкой → «Открыть с помощью» → «Блокнот»), выделите всё, скопируйте и вставьте в «Value».
3. Так же `APNS_KEY_ID` и `APNS_TEAM_ID` → «Save».
4. Функцию заново выкладывать не нужно: секреты она читает при следующем запуске.

**Без секретов** функция телефоны тихо пропускает: строки очереди только для приложения сразу получают `failed` с причиной `apns not configured` (не копятся и не повторяются), браузеры получают своё как раньше, в ответе функции — `"apns": "not configured"`, на пульте — серая карточка «Не настроено».

**Сменить ключ** можно в любой момент: создайте новый, замените три секрета, старый отзовите в Apple Developer («Keys» → ключ → «Revoke»). Устройства к ключу не привязаны, людям ничего делать не нужно.

### Как проверить

- **Устройства:** `select user_id, environment, app_version, lang, failures, last_seen_at, last_ok_at from public.push_devices order by last_seen_at desc limit 20;`
- **Очередь для приложения:** `select kind, targets, status, attempts, last_error, created_at from public.push_notifications where 'ios' = any (targets) order by created_at desc limit 20;`
- **Ключ глазами функции:** `select apns_configured, apns_checked_at, apns_last_ok_at, apns_last_error, apns_last_error_at from public.push_settings;` — или карточка на `/admin/health`.
- **Тесты:** `PG_ADMIN_URL=… scripts/sql-tests.sh supabase/tests/cc_push_devices_test.sql`; `node --test e2e/support/apns.test.mjs` (Node 22); `cd e2e && ./run.sh push-notify.spec.ts admin-health.spec.ts`.
- **На своём iPhone** (когда в приложении появится регистрация устройства, работа 3 плана): войти, разрешить уведомления, «Проверить» в настройках приложения — придёт «Уведомления включены». Затем тестовая заявка и её подтверждение.

## Приложение Android (Firebase)

Родное приложение Android (`docs/android-native-plan.md`, шаг 4) получает те же события через Firebase Cloud Messaging. Виды, переключатели, тексты, `route` и `path`, функции для приложения — те же, что у iPhone (раздел выше); здесь только отличия.

| Что               | Где                                                                                                             |
| ----------------- | --------------------------------------------------------------------------------------------------------------- |
| Миграция          | `supabase/migrations/20261222100000_cc_push_android.sql`                                                        |
| Отправка в Google | `supabase/functions/_shared/fcm.ts` (ключ, запрос, разбор ответа), вызывает `push-notify/index.ts`              |
| SQL-тест          | `supabase/tests/cc_push_android_test.sql`                                                                       |
| Тест запроса      | `e2e/support/fcm.test.mjs` — с ключом, созданным в тесте; в Google ничего не уходит                             |
| Тест очереди      | `e2e/support/push-notify.test.mjs` — вся функция с подставным Google: сбой, отказ ключа, следующий запуск       |
| e2e               | `e2e/push-notify.spec.ts` (тест 7: телефон регистрируется, без ключа пропускается), `e2e/admin-health.spec.ts`  |
| Приложение        | `android/app/src/main/java/com/tourricon/app/features/chats/` ([android-app.md](android-app.md), «Уведомления») |
| Пульт             | `/admin/health`, карточка «Уведомления Android (Firebase)» (`docs/health.md`)                                   |

**Не проверено:** настоящая доставка на телефон — для неё нужны проект Firebase владельца и телефон.

**Регистрация.** `register_push_device(p_token, p_platform => 'android', p_app_version, p_lang)`: `p_token` — идентификатор установки Firebase (FID, 22 знака base64url). Прежние токены регистрации Google объявил устаревшими. Регистр букв в нём важен, в отличие от токена iPhone. `p_environment` для Android ничего не значит.

**Что уходит.** `POST https://fcm.googleapis.com/v1/projects/<проект>/messages:send`, только `data`, все значения — строки:

```json
{
  "message": {
    "fid": "<идентификатор установки>",
    "data": {
      "id": "<id строки очереди>",
      "kind": "chat_message",
      "title": "Новое сообщение по заявке",
      "body": "Айжан · «Озеро Ала-Куль»",
      "thread": "chat:7e100000-0000-4000-8000-000000000001",
      "route": "{\"name\":\"chat\",\"booking_id\":\"7e10…\",\"role\":\"tourist\"}",
      "path": "/account/bookings?chat=7e100000-0000-4000-8000-000000000001"
    },
    "android": { "priority": "HIGH", "ttl": "21600s" }
  }
}
```

- Уведомление рисует само приложение: только так оно знает, что этот чат сейчас открыт и показывать нечего, и кладёт каждое в свой канал («Заявки», «Чат» и остальные — их видно в настройках телефона).
- `priority`: `HIGH` для заявок и чата — будит телефон, который лежит без движения; `NORMAL` для остального.
- `thread` — то же, что `thread-id` у iPhone: новое уведомление с тем же `thread` заменяет прошлое. `collapse_key` не шлём: у выключенного телефона Google хранит не больше четырёх таких ключей и остальные чаты потерялись бы.
- «Завтра поездка» (`trip_reminder`) сюда не идёт: приложение напоминает само.

**Телефон без сервисов Google** (например, новый Huawei) у Firebase не регистрируется. Приложение на нём само спрашивает о новом раз в 15–30 минут ([android-app.md](android-app.md), «Уведомления»); в `push_devices` его нет.

**Ответ Google** (`push_device_report`; причина — `errorCode` из ответа):

- 200 — принято, `failures = 0`, `last_ok_at`;
- **`UNREGISTERED`** (404: приложение удалено или идентификатор сменился) и **`SENDER_ID_MISMATCH`** (403: телефон зарегистрирован в другом проекте Firebase) — устройство удаляется; приложение зарегистрируется заново при следующем запуске. Второе ещё и показывает карточка пульта: если таких много, приложение собрано с одним проектом, а ключ — от другого;
- **401 и 403** с другой причиной, и когда Google отказал ключу (токен не выдан с ответом 400, 401 или 403, секрет — не ключ) — виноват не телефон: запуск больше не обращается к Google, отказ в `push_settings.fcm_last_error` (`push_fcm_report`), карточка краснеет. Повтор ничего не изменит, уведомление завершается с ошибкой;
- **токен не выдан из-за сбоя у Google** (нет ответа, 408, 429, 5xx) — запуск больше не обращается к Google, а уведомления, которые не дошли больше никуда, остаются в очереди и уйдут следующими запусками (до пяти попыток, как у остальных). Если то же уведомление уже принял браузер или iPhone человека, оно считается доставленным и на Android не повторяется, как и при сбое одного телефона. Телефоны и ключ ни при чём: `failures` не растёт, карточка не краснеет, причина — в `last_error` уведомления;
- остальное (429, 5xx, нет ответа) — `failures + 1`, следующая попытка.

### Ключ Firebase

Нужны две вещи из одного проекта Firebase (бесплатный тариф Spark, карта не нужна): **ключ отправки** — секрет для сервера, и **файл `google-services.json`** — адрес проекта для приложения.

**Проект и приложения (один раз):**

1. https://console.firebase.google.com → «Create a project» («Создать проект»). Имя — `Tourricon`; Google Analytics можно выключить, уведомлениям она не нужна.
2. На странице проекта «Add app» → значок Android. «Android package name»: `com.tourricon.app` → «Register app» → «Download google-services.json». Остальные шаги мастера пропустите («Next» до конца): код уже есть.
3. Ещё раз «Add app» → Android: `com.tourricon.app.preview` (пробная сборка). Скачайте `google-services.json` снова: в новом файле уже оба приложения, нужен только он.

**Ключ отправки → Supabase:**

1. Firebase → шестерёнка → «Project settings» → «Service accounts» → «Generate new private key» → «Generate key». Скачается файл `.json`. Это секрет: **в репозиторий и в чат он не попадает.**
2. https://supabase.com/dashboard/project/uetrlqujkjnmpfklrlwm/functions/secrets → «Add new secret»: имя `FCM_SERVICE_ACCOUNT`, значение — весь текст файла → «Save». Функцию заново выкладывать не нужно.

**`google-services.json` → GitHub:** репозиторий → «Settings» → «Secrets and variables» → «Actions» → «New repository secret»: имя `ANDROID_GOOGLE_SERVICES`, значение — весь текст файла. Его берёт сборка «Android» ([android-app.md](android-app.md)). Без него приложение собирается, но у Firebase не регистрируется и спрашивает о новом само.

**Без секрета `FCM_SERVICE_ACCOUNT`** телефоны Android тихо пропускаются, как iPhone без ключа Apple: `failed` с причиной `fcm not configured`, в ответе функции `"fcm": "not configured"`, на пульте серая карточка.

**Сменить ключ:** создайте новый там же, замените секрет, старый удалите в Google Cloud («IAM & Admin» → «Service Accounts» → аккаунт → «Keys»). Людям ничего делать не нужно. Сменить **проект** Firebase нельзя незаметно: телефоны начнут получать уведомления, только когда поставят версию приложения с новым `google-services.json`.

### Как проверить

- **Устройства и очередь** — запросы из раздела iOS, с `platform = 'android'` и `'android' = any (targets)`.
- **Ключ глазами функции:** `select fcm_configured, fcm_checked_at, fcm_last_ok_at, fcm_last_error, fcm_last_error_at from public.push_settings;`
- **Тесты:** `PG_ADMIN_URL=… scripts/sql-tests.sh supabase/tests/cc_push_android_test.sql`; `node --test e2e/support/fcm.test.mjs e2e/support/push-notify.test.mjs` (Node 22).
- **На своём телефоне:** войти, разрешить уведомления, «Проверить» в «Профиль» → «Уведомления»: придёт «Уведомления включены».

## Интерфейс

**«Уведомления на этом устройстве»** — раздел на странице профиля (`/account/profile#push`, на компьютере и телефоне); в «Настройках» на телефоне (`/account/settings`, группа «Связь») — строка с «Включены» / «Выключены», ведёт в этот раздел.

- **«Получать на этом устройстве»** — переключатель этого браузера. Включение: разрешение браузера (`Notification.requestPermission`), подписка `pushManager.subscribe` с ключом `VITE_VAPID_PUBLIC_KEY`, `save_push_subscription`. Выключение: `delete_push_subscription`, затем `unsubscribe` в браузере.
- **«О чём сообщать»** — три категории (заявки, сообщения в чате заявки, поездки). Они общие для всех устройств аккаунта (`set_push_prefs`).
- **«Проверить»** — `send_test_push()` и сразу запуск `push-notify`: уведомление «Уведомления включены» приходит на все браузеры аккаунта.
- Вместо переключателя:
  - браузер без Push API, сервис-воркера или без ключа в сборке — «Этот браузер не умеет показывать уведомления сайтов»;
  - разрешение запрещено в браузере — как его вернуть;
  - **iPhone и iPad не с экрана «Домой»** — что уведомления приходят только у установленного сайта, и три шага «Поделиться» → «На экран „Домой“» → «Добавить» (те же, что в карточке установки, `docs/app-shell.md`).
- **Внутри Telegram Mini App** раздела и строки нет: там пишет бот.

**Предложение после заявки** (`PushOffer`) — на экране «Заявка отправлена»: «Сообщить, когда организатор ответит?» и кнопки «Включить уведомления» / «Не сейчас».

- **Один раз на браузер** (`localStorage` `tourricon:push-offered`): после первой заявки, отправленной из этого браузера с тех пор, как работает флаг. При входе на сайт не показывается никогда.
- Не показывается, если этот браузер уже подписан, разрешение запрещено, браузер не умеет, внутри Telegram.
- На iPhone не с экрана «Домой» — вместо кнопки подсказка, как добавить сайт на экран «Домой».

**Выход из аккаунта** убирает подписку этого браузера (`forgetPushOnSignOut` в `signOut`, не дольше 1,5 с): устройство перестаёт уведомлять ушедший аккаунт. Тот же браузер под другим аккаунтом переходит к нему при включении.

**Запуск с сайта.** После смены статуса заявки и после сообщения в чате заявки страница зовёт `push-notify` (`kickPushNotifications`, вместе с письмами и Telegram). Остальное подбирает pg_cron в течение минуты.

## Сервис-воркер

`public/sw.js`, версия поднята (`REVISION = 2`): у кеша оболочки новое имя, браузеры обновляют воркер.

- **`push`** — показывает уведомление: заголовок и текст из сообщения, значок `/icons/icon-192.png`, `tag` (новое сообщение того же чата заменяет прошлое и снова звенит). В `data` уведомления — только `{path}`. Путь не с одного `/` (чужой адрес, `//…`) заменяется главной страницей.
- **`notificationclick`** — закрывает уведомление и открывает страницу:
  1. вкладка с этим адресом уже открыта — она выходит вперёд;
  2. открыта другая вкладка сайта — она переходит на страницу;
  3. иначе — новое окно.

## Ограничения

- **iPhone и iPad:** Web Push работает с iOS 16.4 и только у сайта, установленного на экран «Домой». В Safari без установки подписаться нельзя.
- **Telegram Mini App:** внутри Telegram подписки нет — там уведомления приходят от бота.
- **Android-приложение:** уведомления придут шагом 4 плана (`docs/android-native-plan.md`), через Firebase; web push внутри приложения нет.
- Браузер без `PushManager` или с запретом уведомлений подписаться не может.

## Как проверить

- **Очередь:** `select kind, status, attempts, last_error, created_at from public.push_notifications order by created_at desc limit 20;`
- **Подписки:** `select user_id, split_part(endpoint, '/', 3) as service, lang, failures, last_ok_at from public.push_subscriptions order by created_at desc limit 20;`
- **Расписание:** `select jobname, schedule, active from cron.job where jobname like 'push-%';` и `select public.push_notify_kick();` (`docs/deploy.md`, «Расписание»).
- **Запуск вручную:** `curl -X POST https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/push-notify -H "x-cron-secret: <push_settings.cron_secret>"` — ответ `{"sent", "failed", "browsers", "devices", "removed", "apns"}`.
- **Тесты:** `PG_ADMIN_URL=… scripts/sql-tests.sh supabase/tests/cc_web_push_test.sql`; `cd e2e && ./run.sh push-notify.spec.ts push-subscribe.spec.ts` — функция шлёт в заглушку push-сервиса, та расшифровывает сообщение и проверяет подпись; интерфейс подписывает браузер, сервис-воркер показывает уведомление и открывает его страницу (`e2e/README.md`). Подсказка для iPhone идёт и в WebKit («Nightly WebKit», `e2e/webkit-specs.txt`).
- **На своём телефоне:** включить флаг `web_push` «Сотрудникам», войти сотрудником, «Профиль» → «Настройки» → «Уведомления на этом устройстве» → включить → «Проверить». На iPhone — сначала добавить сайт на экран «Домой» и открыть его оттуда.

## Включение

1. Ключи заданы (`VAPID_*` в Supabase, `VITE_VAPID_PUBLIC_KEY` в `.env`), миграция применена, сайт и функции выложены.
2. `/admin` → «Выключатели сайта» → «Новые функции» → «Push-уведомления» → «Сотрудникам». Проверить на своих устройствах: Android (Chrome), компьютер, iPhone с экрана «Домой».
3. «Части посетителей», 10 %, — смотреть очередь (`push_notifications`: нет ли `failed`) и подписки.
4. «Всем». Выключить в любой момент — «Никому»: подписаться нельзя, в очередь ничего не встаёт, сайт не запускает функцию.
