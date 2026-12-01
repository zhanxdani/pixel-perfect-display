# Журнал ошибок сайта

Ошибки из браузеров посетителей и ошибки рендеринга на сервере пишутся в таблицу `app_errors` своей базы Supabase. Во внешние сервисы (Sentry и т. п.) ничего не уходит: код проприетарный (`AGENTS.md`). О всплеске и о новых ошибках админы узнают в Telegram — раздел «Оповещения админам» ниже.

Миграция — `supabase/migrations/20261129210000_cc_app_errors.sql`, браузер — `src/lib/errorReport.ts`, сервер — `src/lib/errorReport.server.ts`.

## Что пишется

Одна строка — одна ошибка:

| Поле          | Что                                                                                                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `created_at`  | когда                                                                                                                                                                         |
| `source`      | `client` — браузер, `ssr` — сервер сайта, `edge` — зарезервировано для функций Supabase (пока не пишется)                                                                     |
| `fingerprint` | хеш: источник + имя ошибки + первая строка сообщения + первый кадр стека без номера колонки. Одинаковые ошибки — один хеш                                                     |
| `message`     | `Имя: сообщение`, до 500 знаков                                                                                                                                               |
| `stack`       | стек, до 4000 знаков; на сервере — вся цепочка `cause`                                                                                                                        |
| `path`        | путь страницы **без query-строки и `#`**                                                                                                                                      |
| `release`     | сборка: первые 7 знаков коммита (`VITE_RELEASE` из `GITHUB_SHA` в `deploy.yml`), локально и в e2e — `dev`                                                                     |
| `user_id`     | вошедший пользователь (`auth.uid()`); у гостя и у ошибок сервера — пусто. Ошибки удалённого аккаунта удаляются вместе с ним (`on delete cascade`, `docs/account-deletion.md`) |
| `user_agent`  | браузер, до 300 знаков                                                                                                                                                        |
| `lang`        | язык страницы (`ru`, `en`, `ky`)                                                                                                                                              |

### Откуда

- **Браузер.** Страница ошибки `PageError` (`src/components/PageError.tsx`) — и для корня, и для каждой страницы (`defaultErrorComponent` в `src/router.tsx`). Плюс глобальные `error` и `unhandledrejection` окна (`startErrorReports` в `src/routes/__root.tsx`, рядом с `startPwa`). Отправка — `report_client_error` через `rpc` (`src/lib/rpc.ts`), гость тоже может.
- **Сервер.** Три места, все через `report_server_error` и сервисный клиент (`client.server.ts`):
  1. `catch` в `src/server.ts` и ответ, который h3 превратил в JSON 500;
  2. `errorMiddleware` в `src/start.ts` (ошибки серверных маршрутов и функций);
  3. страница, нарисованная с `PageError` на сервере (упал loader или компонент): такие ошибки до `catch` не доходят, поэтому `PageError` передаёт их хуку, который ставит `src/server.ts`, а тот через `AsyncLocalStorage` знает, какой запрос рисуется.

  Ответ посетителю запись не ждёт: она идёт под `waitUntil` воркера (nitro кладёт его на сам `Request`), локально — просто не ожидается. **Без секрета `SUPABASE_SERVICE_ROLE_KEY` у воркера ошибки сервера не пишутся** (`docs/deploy.md`, «Сервер сайта»).

## Что не пишется

- Вкладка от прошлой сборки (`isStaleBuildError`): она перезагружается сама (`docs/deploy.md`, «Старая вкладка после выкладки»).
- Ошибки, пока устройство без сети (`navigator.onLine === false`).
- Отменённые запросы (`AbortError`).
- Ошибки расширений браузера и чужих скриптов: в стеке есть `chrome-extension://` и т. п. или нет ни одного кадра с адресом сайта; `Script error.` без стека.
- Больше **10 отчётов с одной вкладки** (счётчик в `sessionStorage`, переживает перезагрузку) и тот же объект ошибки дважды.
- В базе: больше **20 строк одного `fingerprint` за 10 минут** и больше **300 строк всего за 10 минут** — лишнее молча отбрасывается (`_app_error_write`).
- Ошибка, которую сервер уже показал страницей, в браузере после гидрации второй раз не пишется: её стек — серверный, без адреса сайта (проверено на dev-сервере).

## Приватность

- Из `path` убирается query-строка целиком и `#…`: ни токенов из ссылок, ни поисковых запросов.
- Из сообщения и стека всё, похожее на секрет, заменяется на `[token]`: JWT (`eyJ…`), ключи Supabase (`sb_…`), hex-строки от 32 знаков, base64/base64url-строки от 40 знаков с буквами и цифрами. Чистит браузер (`scrubSecrets`) и ещё раз база (`_app_error_scrub`), правила одинаковые.
- Записи старше **30 дней** удаляет `app_errors_purge()`: задание pg_cron `app-errors-purge`, раз в сутки в 10:40 по Бишкеку. `trash_daily()` защищён и не менялся.
- Ни гость, ни вошедший пользователь таблицу не читают и не пишут напрямую: только через функцию (`supabase/tests/cc_grants_test.sql`, `cc_app_errors_test.sql`).

## Как смотреть

Сводка за сутки — пульт `/admin/health`, блок «Ошибки сайта»: график по часам и топ-10 `fingerprint` с пометкой «новая» (`docs/health.md`). Ошибка целиком — Supabase → SQL Editor.

Что ломается за сутки, самое частое сверху:

```sql
select fingerprint, count(*), max(created_at), min(message)
from app_errors
where created_at > now() - interval '24 hours'
group by 1
order by 2 desc;
```

Одна ошибка целиком (подставить `fingerprint`):

```sql
select created_at, source, path, release, lang, user_agent, message, stack
from app_errors
where fingerprint = '…'
order by created_at desc
limit 20;
```

Что принесла последняя выкладка:

```sql
select release, source, count(*), count(distinct fingerprint)
from app_errors
where created_at > now() - interval '7 days'
group by 1, 2
order by max(created_at) desc;
```

Задание чистки: `select jobname, schedule from cron.job where jobname = 'app-errors-purge';` Вручную — `select app_errors_purge();` (от `service_role` или владельца).

## Оповещения админам

Чтобы о сбое админ узнавал из Telegram, а не от пользователя. Миграция — `supabase/migrations/20261130120000_cc_ops_alerts.sql`, текст сообщения — `supabase/functions/telegram-notify/chat.ts` (`renderOpsAlert`).

**Как работает.** Задание pg_cron `ops-check` раз в 5 минут зовёт `ops_check()` (только `service_role`). Она проверяет правила ниже и, если какое-то начало срабатывать, кончилось или напоминает о себе, ставит одно сообщение вида `ops_alert` в очередь `telegram_chat_notifications` каждому получателю и сразу зовёт `telegram_notify_kick()`. Все изменения одной проверки идут одним сообщением: «🚨 Tourricon: сбой» со списком, или «✅ Tourricon: восстановлено», и кнопка «Открыть пульт» — `/admin/health`, пульт «Здоровье системы» (`docs/health.md`; константа `OPS_ADMIN_PATH`).

**Кому.** Активным администраторам (`profiles.is_admin`, `status = 'active'`) с привязанным Telegram, которому бот может писать (`chat_id`, `bot_can_message`, нет `bot_blocked_at`), и с включённым `telegram_accounts.notify_ops` (по умолчанию включён). Модераторы не получают. Переключатель «Сбои сайта в Telegram» — в профиле, блок «Telegram», только у администраторов; `/stop` в боте выключает и его.

**Правила и пороги.**

| Правило                  | Срабатывает                                                                            | В сообщении                                                                      |
| ------------------------ | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `queue_stuck:<очередь>`  | в очереди есть `pending` старше **15 минут**                                           | сколько ждут, возраст самой старой                                               |
| `queue_failed:<очередь>` | за последний **час** строки стали `failed`                                             | сколько, последний `last_error` (200 символов)                                   |
| `worker_silent:<воркер>` | работа ждёт дольше **5 минут**, а `last_run_at` воркера старше **10 минут** (или пуст) | сколько ждёт работа, когда был последний запуск                                  |
| `esim_paused`            | `esim_settings.paused_at` выставлен                                                    | причина паузы; **один раз на паузу**, без напоминаний                            |
| `errors_spike`           | больше **30** строк `app_errors` за **10 минут**                                       | сколько                                                                          |
| `errors_new`             | `fingerprint`, которого не было **7 дней**                                             | сколько новых, до **3** самых частых: первая строка сообщения, путь, сколько раз |

Очереди: `booking_emails`, `telegram_notifications`, `telegram_social_notifications`, `telegram_shop_notifications`, `telegram_chat_notifications`, `esim_emails`, `contest_emails`. Воркеры: `booking-emails`, `telegram-notify` (четыре Telegram-очереди), `esim-orders` (`esim_emails` и заказы `paid`/`sent`, кроме паузы), `contest-emails`. Сами сообщения `ops_alert` ни одно правило не считает: оповещение о застрявших оповещениях всё равно не дошло бы.

Когда строка стала `failed`, видно по новому столбцу `failed_at` в этих семи очередях: его ставит триггер `_queue_failed_at` при переходе в `failed` (функции `*_mark` время не пишут).

**Не чаще раза в час.** Состояние правил — `ops_alert_state` (`rule`, `active`, `announced`, `since`, `last_sent_at`, `last_value`; доступ только у `service_role`). Правило пишет не чаще раза в час: пока сбой длится, раз в час приходит «Всё ещё: …» (кроме `esim_paused`). Когда правило перестало срабатывать — «✅ …», но только если о сбое уже написали. Сбой, который начался и кончился в течение часа после прошлого сообщения того же правила, не пишется вовсе. Новые `fingerprint` копятся, пока не пройдёт час с прошлого сообщения `errors_new`, и приходят вместе.

**Безопасность текста.** Сообщения ошибок и `last_error` могут нести то, что прислал кто угодно (`report_client_error` открыта гостям): ссылки, почта и `@имя` в них заменяются на `[ссылка]`, всё экранируется — как в переписке.

**Ограничение.** Если стоит сам `telegram-notify` или очередь `telegram_chat_notifications`, сообщение не дойдёт: оповещения идут тем же путём. Правило «Воркер молчит» про `telegram-notify` останется в `ops_alert_state` — его видно в SQL-редакторе (и на пульте A1).

**Как смотреть.**

```sql
select rule, active, announced, since, last_sent_at, last_value from ops_alert_state order by updated_at desc;
select created_at, status, last_error, data from telegram_chat_notifications where kind = 'ops_alert' order by created_at desc limit 10;
select jobname, schedule from cron.job where jobname = 'ops-check';
```

Проверка вручную — `select public.ops_check();` (от владельца в SQL-редакторе): ответ — что сработало (`items`) и скольким ушло (`sent`).

## Проверки

- SQL: `supabase/tests/cc_app_errors_test.sql` — права, лимиты, чистка полей, удаление через 30 дней, удалённый аккаунт; `cc_account_deletion_test.sql` — ошибки уходят вместе с аккаунтом.
- e2e: `e2e/error-report.spec.ts` — ошибка и необработанный reject в браузере дают строку `source='client'` с путём без query и без токена; расширение, чужой стек, `AbortError` и офлайн не пишутся; не больше 10 отчётов с вкладки.
- Ошибки сервера на e2e-стенде не пишутся: у приложения там нет сервисного ключа. Проверено вручную на стенде с ключом и временным `throw` в loader и в серверном маршруте.
- Оповещения: `supabase/tests/cc_ops_alerts_test.sql` — каждое правило при подстроенных данных, без повтора в течение часа, напоминание через час, «восстановлено», `failed_at`, получатели (не модератор, не выключивший, не заблокированный), переключатель и `/stop`; `e2e/ops-alerts.spec.ts` — застрявшая очередь даёт одно сообщение админу через `telegram-notify` (текст, кнопка), потом «восстановлено»; переключатель в профиле у админа и его нет у туриста.
