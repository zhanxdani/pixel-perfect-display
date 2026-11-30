# Журнал ошибок сайта

Ошибки из браузеров посетителей и ошибки рендеринга на сервере пишутся в таблицу `app_errors` своей базы Supabase. Во внешние сервисы (Sentry и т. п.) ничего не уходит: код проприетарный (`AGENTS.md`). Оповещения админам о новых ошибках — задача R3 (`docs/improvement-plan.md`).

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

## Проверки

- SQL: `supabase/tests/cc_app_errors_test.sql` — права, лимиты, чистка полей, удаление через 30 дней, удалённый аккаунт; `cc_account_deletion_test.sql` — ошибки уходят вместе с аккаунтом.
- e2e: `e2e/error-report.spec.ts` — ошибка и необработанный reject в браузере дают строку `source='client'` с путём без query и без токена; расширение, чужой стек, `AbortError` и офлайн не пишутся; не больше 10 отчётов с вкладки.
- Ошибки сервера на e2e-стенде не пишутся: у приложения там нет сервисного ключа. Проверено вручную на стенде с ключом и временным `throw` в loader и в серверном маршруте.
