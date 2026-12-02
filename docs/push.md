# Уведомления в браузере (Web Push)

Уведомления на телефоне и компьютере для тех, кто не подключил Telegram (задача G2, `docs/improvement-plan.md`). Приходят, даже когда сайт закрыт: браузер держит подписку, сервер шлёт сообщение через push-сервис браузера (Google, Mozilla, Apple, Microsoft).

Всё за флагом `web_push` (`docs/flags.md`). Пока он выключен, подписаться нельзя и в очередь ничего не ставится.

| Что      | Где                                                                                  |
| -------- | ------------------------------------------------------------------------------------ |
| Миграция | `supabase/migrations/20261202110000_cc_web_push.sql`                                 |
| Отправка | Edge-функция `supabase/functions/push-notify/` (`index.ts`, тексты — `templates.ts`) |
| SQL-тест | `supabase/tests/cc_web_push_test.sql`                                                |
| e2e      | `e2e/push-notify.spec.ts`, заглушка push-сервиса `e2e/support/push-service-mock.mjs` |

## О чём уведомляем

| Событие                                 | `kind`              | Категория | Откуда                                                         | Страница                                                    |
| --------------------------------------- | ------------------- | --------- | -------------------------------------------------------------- | ----------------------------------------------------------- |
| Заявка подтверждена                     | `booking_accepted`  | заявки    | триггер `bookings_push` на смену статуса                       | `/account/bookings`                                         |
| Заявка отклонена                        | `booking_rejected`  | заявки    | то же                                                          | `/account/bookings`                                         |
| Поездку отменил организатор или команда | `booking_cancelled` | заявки    | то же; отмену самим туристом не шлём                           | `/account/bookings`                                         |
| Новое сообщение в чате заявки           | `chat_message`      | чат       | триггер `booking_messages_push`                                | `/account/bookings?chat=…` или `/organizer/bookings?chat=…` |
| Завтра поездка                          | `trip_reminder`     | поездки   | `push_trip_reminders_enqueue()`, каждый день в 19:00 Бишкека   | `/account/bookings`                                         |
| Освободилось место (лист ожидания)      | `seat_free`         | поездки   | триггер `social_notifications_push` на колокольчик `seat_free` | `/tours/<slug>?departure=…`                                 |
| Проверка с настроек                     | `test`              | —         | `send_test_push()`                                             | `/account/settings`                                         |

- События те же, что у Telegram-уведомлений туристу (`docs/telegram.md`), но ставятся своими триггерами: защищённые функции, которые ставят Telegram-очередь, не менялись.
- **Чат:** уведомление получает другая сторона — турист или организатор. Пока получатель не прочитал прошлое, новые сообщения в течение 15 минут не добавляют уведомлений: одно на пачку, как в Telegram. Текста сообщения в уведомлении нет — только кто написал и по какому туру: уведомление видно на заблокированном экране.
- **Отмена из Telegram-бота** приходит в базу без аккаунта (`auth.uid()` пуст), поэтому push об отмене из бота не уходит. Турист с ботом узнаёт о ней в Telegram.
- Демо-заявки, демо-туры и демо-организаторы ничего не шлют.

## Кто получает

`_push_enqueue()` ставит уведомление, только если всё сразу:

1. флаг `web_push` пускает получателя: `off` — никого, `staff` — администраторов и модераторов, `percent` и `all` — всех (долю посетителей решает страница, база её не знает);
2. аккаунт активен (`is_active_user`);
3. категория включена: `profiles.push_bookings`, `push_chat`, `push_trips` (по умолчанию все три включены);
4. у аккаунта есть хотя бы один браузер с подпиской.

Одинаковое событие не встанет дважды: у строки очереди уникальный `dedupe_key`.

## База

**`push_subscriptions`** — одна строка на браузер: `endpoint` (уникальный адрес push-сервиса), ключи `p256dh` и `auth`, `lang` (язык текстов на этом устройстве), `user_agent` (до 300 знаков), `created_at`, `last_ok_at`, `failures` (неудачи подряд).

- `save_push_subscription(p_endpoint, p_p256dh, p_auth, p_lang, p_user_agent)` — сохранить подписку этого браузера. Тот же браузер под другим аккаунтом переходит к нему: устройство уведомляет того, кто им пользуется сейчас. Не больше 10 браузеров на аккаунт, лишний — самый старый. Ошибки: `push_unavailable` (флаг не пускает), `push_invalid_subscription`.
- **Адрес подписки проверяется:** только `https` и только хосты push-сервисов из `push_settings.allowed_hosts` (`googleapis.com`, `push.services.mozilla.com`, `push.apple.com`, `notify.windows.com` и их поддомены). Иначе функция отправляла бы запросы на любой адрес, который ей подсунули. Новый push-сервис добавляется в этот список.
- `delete_push_subscription(p_endpoint)` — убрать подписку этого браузера (выключение и выход из аккаунта). Чужую не трогает.
- `my_push_status(p_endpoint)` — `{available, bookings, chat, trips, devices, this_device}` для настроек.
- `set_push_prefs(p_bookings, p_chat, p_trips)` — категории; `null` оставляет как было.
- `send_test_push()` — проверочное уведомление на все браузеры аккаунта, не чаще раза в минуту; без браузеров — `push_no_devices`.

**`push_notifications`** — очередь, как у остальных воркеров: `kind`, `data`, `dedupe_key`, `status` (`pending` → `sending` → `sent` / `failed`), `attempts`, `last_error`, `locked_at`, `sent_at`. В `data` — то, что нужно тексту: название тура на трёх языках, имя, дата, путь страницы без языка и `localized` (кабинет организатора только на русском, к его путям язык не добавляется). Строки старше 30 дней (`sent` и `failed`) удаляет ежедневный запуск напоминаний.

**`push_settings`** — одна строка: `function_url`, `cron_secret`, `allowed_hosts`, `last_run_at`.

Таблицы закрыты для API (`cc_grants_test.sql`), работа только через функции.

## Отправка: `push-notify`

1. Забирает пачку (`push_notifications_claim`) вместе с браузерами получателя.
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

Без ключей функция отвечает `{"skipped": "no VAPID keys"}` и ничего не отправляет; очередь ждёт.

## Ограничения

- **iPhone и iPad:** Web Push работает с iOS 16.4 и только у сайта, установленного на экран «Домой». В Safari без установки подписаться нельзя.
- **Telegram Mini App:** внутри Telegram подписки нет — там уведомления приходят от бота.
- **Android-приложение (TWA):** пока `enableNotifications: false` (`docs/android-app.md`); делегирование уведомлений в приложение — отдельная задача.
- Браузер без `PushManager` или с запретом уведомлений подписаться не может.

## Как проверить

- **Очередь:** `select kind, status, attempts, last_error, created_at from public.push_notifications order by created_at desc limit 20;`
- **Подписки:** `select user_id, split_part(endpoint, '/', 3) as service, lang, failures, last_ok_at from public.push_subscriptions order by created_at desc limit 20;`
- **Расписание:** `select jobname, schedule, active from cron.job where jobname like 'push-%';` и `select public.push_notify_kick();` (`docs/deploy.md`, «Расписание»).
- **Запуск вручную:** `curl -X POST https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/push-notify -H "x-cron-secret: <push_settings.cron_secret>"` — ответ `{"sent", "failed", "browsers", "removed"}`.
- **Тесты:** `PG_ADMIN_URL=… scripts/sql-tests.sh supabase/tests/cc_web_push_test.sql`; `cd e2e && ./run.sh push-notify.spec.ts` — функция шлёт в заглушку push-сервиса, та расшифровывает сообщение и проверяет подпись (`e2e/README.md`).
