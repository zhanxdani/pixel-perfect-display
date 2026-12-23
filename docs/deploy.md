# Сборка и деплой

Сайт работает без Lovable: код в GitHub, сайт — воркер Cloudflare, база и всё серверное — свой проект Supabase.

## Где что работает

| Часть                | Где                                    | Откуда берётся                                                               |
| -------------------- | -------------------------------------- | ---------------------------------------------------------------------------- |
| Сайт (SSR и статика) | Cloudflare Workers, воркер `tourricon` | сборка из ветки `main`                                                       |
| База, вход, файлы    | проект Supabase                        | миграции из `supabase/migrations`                                            |
| Edge-функции         | тот же проект Supabase                 | `supabase/functions`, настройки `supabase/config.toml`; автодеплой из `main` |
| Письма               | Resend                                 | ключ в секретах функций                                                      |

## Локально

Нужны [bun](https://bun.sh) и Node.js 20+.

```sh
bun install
bun run dev      # http://localhost:8080, работает с базой из .env
bun run build    # .output/ — воркер и статика
bun run lint
```

Тесты в браузере на локальной копии базы — `e2e/README.md`.

## Сборка и деплой

- **Сборка** — `bun run build` (`vite.config.ts`). Плагины: tailwindcss, tsconfig paths, TanStack Start, nitro (пресет `cloudflare-module`), React. Серверная точка входа — `src/server.ts`.
- **Результат** — `.output/server` (воркер, `nodejs_compat`) и `.output/public` (статика). nitro сам пишет `.output/server/wrangler.json`, добавляя к нему `wrangler.jsonc` из корня (имя воркера, `keep_vars`, логи).
- **Автодеплой:** каждый push в `main` собирает и выкладывает сайт: GitHub Actions, `.github/workflows/deploy.yml` (сверка миграций, `bun run build`, затем `npx wrangler deploy`, затем smoke-тест — см. «Smoke-тест и откат» ниже). Ход и ошибки — GitHub → Actions → Deploy. Токен Cloudflare лежит в секретах репозитория: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`.
- **Сначала база, потом сайт.** Если в боевой базе нет миграции, которую принёс `main`, деплой останавливается до сборки и сайт остаётся на прошлой версии («Сверка миграций» ниже). Порядок для PR с миграцией: применить миграцию («База») → слить PR. Слили раньше — запуск Deploy красный с текстом «Сначала примените миграцию …»: применить её и перезапустить деплой (Actions → Deploy → Run workflow).
- **Версия сборки:** запуск передаёт сборке `VITE_RELEASE` — первые 7 символов коммита (`src/lib/release.ts`); локальная сборка и dev-сервер — `dev`. Ею подписаны записи журнала ошибок, её отдаёт `/api/health` и сверяет smoke-тест.
- **Вручную:** `bun run build && npx wrangler deploy` с `CLOUDFLARE_API_TOKEN` и `CLOUDFLARE_ACCOUNT_ID` в окружении.
- **Превью:** адрес `*.workers.dev`. На нём сайт отдаёт `X-Robots-Tag: noindex` и в поиск не попадает (`docs/seo.md`, «Один адрес»).
- **Домены:** `tourricon.com` — основной. `www.tourricon.com`, `tourricon.app` и `www.tourricon.app` привязаны к тому же воркеру, приложение отвечает на них 301 (`DUPLICATE_HOSTS` в `src/lib/site.ts`).
- **Логи:** Cloudflare → Workers → `tourricon` → Logs. Ошибки рендеринга пишет `src/server.ts`.
- **Журнал ошибок:** ошибки браузеров и сервера — в таблице `app_errors` (`docs/errors.md`). Сборка подписана `VITE_RELEASE` — первые 7 знаков коммита, их ставит `deploy.yml`.

### Smoke-тест и откат

Сразу после `wrangler deploy` запуск Deploy проверяет `https://tourricon.com` снаружи, как посетитель: `node scripts/smoke.mjs https://tourricon.com` с `EXPECTED_RELEASE` — версией этого коммита.

- **Что проверяется.** `/`, `/tours`, `/en`, `/ky` и страница первого тура из `/sitemap-tours.xml`: ответ 200, HTML, не страница ошибки (`renderErrorPage` из `src/lib/error-page.ts`, экран «Страница не загрузилась» из `src/routes/__root.tsx`). Заголовки `/`: `content-security-policy` с `frame-ancestors`, `x-content-type-options: nosniff`, на `tourricon.com` ещё `strict-transport-security`. `/api/health`: 200, `db: "ok"`, `release` совпадает с ожидаемым, `cache-control: no-store`. `/api/rates`: ответ JSON; 502 `no rates` (Нацбанк не отвечает) — не провал: это сбой банка, а не сборки.
- **Сначала ждёт новую версию.** После `wrangler deploy` адрес ещё какое-то время отвечает прежней версией. Скрипт заглядывает в `/api/health` раз в 3 секунды и ждёт, пока ожидаемый `release` придёт 5 раз подряд (`SMOKE_RELEASE_STABLE`, около 12 секунд), — до 90 секунд (`SMOKE_RELEASE_WAIT_MS`). Раньше срока ожидание кончает только такая серия. Пока Cloudflare переключает версии, ответы чередуются: прежний `release`, новый, нет ответа, ответ не JSON (или JSON без `release`) и снова прежний, поэтому любой ответ, кроме нужной версии, начинает счёт заново. Каждую смену ответа скрипт пишет в лог. Если за 90 секунд версия не пришла, решают проверки: прежняя версия — провал, обслуживание — «пропущен», страница ошибки или молчание — провал. Цена — сайт, который после выкладки лежит, откатывается на 90 секунд позже. Без ожидания Deploy `dc065fe` 01.12.2026 откатил исправную выкладку: прежняя версия отвечала 19 секунд, а обе попытки укладывались в 15. Ожидание, которое кончалось на первом ответе без JSON, сделало то же с `993068d` (запуск 46754340628, первая попытка): через 8 секунд после «still reports release "24d8887"» начались попытки, обе увидели прежнюю версию, и сайт откатился. Ожидание до первого ответа новой версии — с `4f32d79` (запуск 46760617704): новая версия ответила один раз через 8 секунд после выкладки, а обе попытки ещё через 6 и 23 секунды снова получили прежнюю.
- **Две попытки** с паузой 10 секунд — для всего остального (страница не открылась, база не ответила). Решает вторая.
- **`/api/health`** (`src/routes/api.health.ts`) — `{ release, time, db }`, `db` — вызов `get_site_flags` мимо серверного кэша за 3 секунды; при `db: "fail"` статус 503. Никогда не кэшируется.
- **Режим обслуживания.** При `MAINTENANCE=on` главная отдаёт 503 со страницей «Обновляем сайт»: проверять нечего, тест пишет «пропущен» и запуск остаётся зелёным. Перед снятием флага сайт проверяют на `*.workers.dev` (можно тем же скриптом).
- **Откат.** Если smoke-тест не прошёл, следующий шаг выполняет `npx wrangler rollback --name tourricon --message "smoke failed <sha>" --yes`: без id версии wrangler возвращает воркер к версии, выложенной до текущей, то есть до этого запуска. Запуск красный, итог проверок и отката — в его Summary. Тот же токен `CLOUDFLARE_API_TOKEN`, что и для деплоя.
- **Откатить руками:** в папке проекта с `CLOUDFLARE_API_TOKEN` и `CLOUDFLARE_ACCOUNT_ID` в окружении — `npx wrangler rollback --name tourricon` (к прошлой версии) или `npx wrangler rollback <id версии> --name tourricon`; список версий — `npx wrangler deployments list --name tourricon`. Или Cloudflare → Workers → `tourricon` → Deployments → Rollback.
- **Выложить заново** после исправления — push в `main` или GitHub → Actions → Deploy → Run workflow (выкладывает текущий `main`).
- **Проверить вручную** любой адрес: `node scripts/smoke.mjs <адрес>` (Node 20+, без зависимостей), например `node scripts/smoke.mjs http://127.0.0.1:5188` на поднятом e2e-окружении. `EXPECTED_RELEASE` — ожидаемая версия (без него любая), `SMOKE_RELEASE_WAIT_MS` — сколько ждать эту версию, `SMOKE_RELEASE_STABLE` — сколько ответов подряд с ней нужно, `SMOKE_ATTEMPTS`, `SMOKE_PAUSE_MS` и `SMOKE_TIMEOUT_MS` — число попыток, пауза между ними и время на один запрос. Код выхода: 0 — прошёл или сайт на обслуживании, 1 — не прошёл, 2 — неверные аргументы. Выключенный сервер: «The site does not answer at …».

### Старая вкладка после выкладки

Каждая выкладка заменяет файлы сайта: файлы прошлой версии отвечают 404 (проверено на `tourricon.com`). Вкладке, открытой до выкладки, это почти не мешает: роутер заранее подгружает код страниц, на которые есть ссылки, а если код страницы всё же не загрузился, TanStack Router сам перезагружает страницу один раз (`lazyRouteComponent`). Остальное — пропавшие стили и другие модули с подгрузкой через Vite (событие `vite:preloadError`) — перезагружает `src/lib/staleBuild.ts`, тоже один раз. Vite шлёт это событие и на неудачную фоновую предзагрузку, и на обрыв сети, поэтому вкладка перезагружается, только когда всё сходится: ошибка — это слова браузера о пропавшем модуле (`isStaleBuildError`), устройство в сети и на странице нет набранного текста (`hasUnsavedInput`: непустое многострочное поле или поле, в котором стоит курсор). Иначе вкладка остаётся как есть: набранное сообщение и правки тура не теряются, а переход, который действительно не удался, заканчивается экраном «Что-то пошло не так» (аудит HA-0033). Проверяет это `e2e/stale-build.spec.ts`. Вторая такая ошибка за 30 секунд (нет сети, настоящая поломка) показывает «Что-то пошло не так»; кнопка «Обновить» там при ошибке загрузки кода перезагружает страницу целиком, а не просит тот же пропавший файл снова.

## Функции Supabase

- **Автодеплой:** push в `main`, который меняет `supabase/functions`, `supabase/config.toml` или сам `.github/workflows/deploy-functions.yml`, выкладывает функции в проект Supabase через GitHub Actions. Команда — `supabase functions deploy <имя> --remote=uetrlqujkjnmpfklrlwm --yes`; `verify_jwt` берётся из `supabase/config.toml`; без `--yes` CLI просит подтверждения и без терминала ничего не выкладывает.
  - Выкладываются **все** функции, а не только изменённые: после зелёного запуска на сервере то же, что в `main`, даже если прошлый запуск упал или не запустился. Это около минуты. Раньше выкладывались только функции, изменённые этим push, и упавший запуск никто не повторял (аудит HA-0013: после слияния #174 `telegram-notify` осталась старой, пока её не выложили вручную).
  - Токен Supabase получают только шаги, которые выкладывают функции.
  - Ход и ошибки — GitHub → Actions → Deploy functions; список выложенных — в итоге запуска. Красный запуск — повод запустить «Run workflow» с `all` или дождаться следующего push с функциями.
- **Токен:** секрет репозитория `SUPABASE_ACCESS_TOKEN`. Один раз:
  1. Supabase → аватар справа вверху → Account preferences → **Access Tokens** → Generate new token, имя `github-deploy`. Скопировать (показывается один раз).
  2. GitHub → репозиторий → Settings → Secrets and variables → **Actions** → New repository secret: имя `SUPABASE_ACCESS_TOKEN`, значение — токен.
  - Без токена запуск красный с сообщением «Нет секрета SUPABASE_ACCESS_TOKEN», функции не выкладываются.
- **Вручную из GitHub:** Actions → Deploy functions → Run workflow → в поле «Функции» имена через пробел (`telegram-notify telegram-auth`) или `all`. Так выкладывается то, что поменялось до появления автодеплоя, и повторяется запуск после ошибки.
- **С компьютера:** в папке проекта `npx supabase login`, затем `npx supabase functions deploy <имя> --project-ref uetrlqujkjnmpfklrlwm`.
- Секреты функций (`TELEGRAM_*`, `RESEND_API_KEY` и т. д.) деплой не трогает: они живут в Supabase → Edge Functions → Secrets («Переменные» ниже). `all` выкладывает и функции, которые ещё не включены (например, `whatsapp-auth`): без своих секретов они отвечают `not_configured` и ничего не делают.
- **Миграции** этот запуск не применяет: их по-прежнему применяют вручную («База» ниже).

### Расписание

Фоновые функции запускает pg_cron. Задание зовёт функцию базы, та при необходимости делает `POST` на функцию через pg_net с заголовком `x-cron-secret`. Адрес и секрет берутся из таблицы настроек.

| Задание pg_cron           | Когда (UTC)     | Функция базы                                                                 | Edge-функция                     | Таблица настроек                     |
| ------------------------- | --------------- | ---------------------------------------------------------------------------- | -------------------------------- | ------------------------------------ |
| `booking-emails-kick`     | каждую минуту   | `booking_emails_kick()`                                                      | `booking-emails`                 | `booking_email_settings`             |
| `telegram-notify-kick`    | каждую минуту   | `telegram_notify_kick()`                                                     | `telegram-notify`                | `telegram_settings`                  |
| `esim-worker-kick`        | каждую минуту   | `esim_worker_kick()`                                                         | `esim-orders`                    | `esim_settings`                      |
| `contest-emails`          | каждую минуту   | `contest_emails_kick()`                                                      | `contest-emails`                 | `contest_email_settings`             |
| `contests-advance-stages` | каждые 5 минут  | `contest_advance_stages()`                                                   | —                                | —                                    |
| `telegram-trip-reminders` | 13:00 ежедневно | `telegram_trip_reminders_kick()`                                             | `telegram-notify`                | `telegram_settings`                  |
| `trash-daily`             | 04:20 ежедневно | `trash_daily()`                                                              | `telegram-notify`                | `telegram_settings`                  |
| `push-notify-kick`        | каждую минуту   | `push_notify_kick()`                                                         | `push-notify`                    | `push_settings`                      |
| `push-trip-reminders`     | 13:00 ежедневно | `push_trip_reminders_enqueue()`                                              | `push-notify`                    | `push_settings`                      |
| `xp-events-deliver`       | каждые 5 минут  | `xp_events_deliver()`, затем `push_notify_kick()` и `telegram_notify_kick()` | `push-notify`, `telegram-notify` | `push_settings`, `telegram_settings` |

- `apple-revoke-kick` — раз в 5 минут `apple_revoke_kick()` зовёт `apple-auth/revoke`, пока в очереди `apple_token_revocations` есть токены удалённых аккаунтов; настройки — `apple_settings` (`docs/apple-sign-in.md`, «Удаление аккаунта»).
- `hotels-expire` — раз в час с 8 до 24 по Бишкеку, на второй минуте, `hotels_expire()` закрывает заявки на жильё, на которые не ответили до дня заезда (по Бишкеку), миграция `20261223040000_cc_hotels.sql` (`docs/hotels.md`).
- `hotels-remind` — раз в час с 8 до 24 по Бишкеку, на 32-й минуте, `hotels_remind()` напоминает владельцу или команде о заявке на жильё, на которую не ответили сутки, миграция `20261224100000_cc_hotels_answers.sql` (`docs/hotels.md`).
- `xp-events-deliver` — события опыта в колокольчик, Telegram и браузер, миграция `20261207190000_cc_xp_invites_notify.sql` (`docs/xp.md`, «Уведомления»).
- `push-notify-kick` и `push-trip-reminders` — уведомления в браузере, миграция `20261202110000_cc_web_push.sql` (`docs/push.md`); устроены так же, как задания `*-kick` ниже.
- Три задания `*-kick` (миграция `20261129180000_cc_worker_schedule.sql`) — страховка: письма о заявках, сообщения в Telegram и заказы eSIM сайт по-прежнему запускает сразу после действия (`kick*` в `src/lib/`), а задание подбирает то, что осталось, когда на сайте никого нет. Запрос уходит, только если в очереди есть работа (функция отвечает `'sent'`); пустая очередь — `'idle'`, нет адреса или pg_net — `'not_configured'`. Поэтому `last_run_at` в настройках меняется, только когда было что делать (и при запусках с сайта).
- Задания создаются миграцией, если в базе есть `pg_cron` и `pg_net`; повторное применение пересоздаёт их. В тестовых базах расширений нет — миграция пишет notice и пропускает расписание.
- **Проверить**, что задания есть и работают: пульт `/admin/health`, блок «Задания pg_cron» — последний запуск, итог и отказы каждого задания (`docs/health.md`). То же в SQL-редакторе:

  ```sql
  select jobname, schedule, active from cron.job order by jobname;
  select j.jobname, d.status, d.return_message, d.start_time
  from cron.job_run_details d join cron.job j using (jobid)
  order by d.start_time desc limit 20;
  ```

  Что функция вернула — `select public.booking_emails_kick();` (то же для `telegram_notify_kick`, `esim_worker_kick`, `push_notify_kick`) в SQL-редакторе; если в очереди есть работа, этот вызов и запустит функцию, как задание. Ответы функций на запросы pg_net — `select status_code, content::text, created from net._http_response order by created desc limit 20;`.

- **Адреса функций** (`function_url`) указывают на текущий проект: `https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/<функция>`. В миграциях времён Lovable был засеян адрес старого проекта `kjerylrrcryvcqzlcpac`; `20261129180000_cc_worker_schedule.sql` заменила его в строках, где он был, и заполнила пустой `telegram_settings.function_url`. Адрес, поставленный руками, она не трогает.

## Проверки перед слиянием

На каждый pull request GitHub сам запускает «Checks» (`.github/workflows/checks.yml`):

| Задача             | Что делает                                                                                                                                                                                                                                                                                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, types, build | `bun install --frozen-lockfile`, `bun run lint`, `bun run format:check`, `tsc --noEmit`, `bun run build`                                                                                                                                                                                                                                                   |
| SQL tests          | `scripts/migration-marks-guard.mjs` и его тесты: каждая новая миграция заканчивается своей отметкой («Сверка миграций»); `scripts/sql-tests.sh`: чистая база из `e2e/db/bootstrap.sql` и всех миграций в порядке применения, затем каждый `supabase/tests/*_test.sql`; затем `scripts/gen-types.sh --check`: `types.ts` совпадает с тем, что дают миграции |
| What changed       | изменил ли pull request что-то, кроме документации (`docs/` и файлов `*.md`); если только её — части «E2E» не запускаются                                                                                                                                                                                                                                  |
| E2E (1/8 … 8/8)    | все спеки `e2e/` в Chromium восемью частями примерно равной длительности (`e2e/support/shards.mjs`), у каждой своя база из миграций, заглушка Supabase и сайт под `vite dev` (`e2e/README.md`, «В Checks»)                                                                                                                                                 |
| E2E                | итог частей: зелёная, если прошли все восемь или если pull request меняет только документацию и части пропущены                                                                                                                                                                                                                                            |

Красная проверка видна в pull request до слияния. Сама она слияние не запрещает: чтобы запрещала, включите в GitHub → Settings → Branches правило для `main` с обязательными проверками «Lint, types, build», «SQL tests» и «E2E» — итоговой, а не отдельными частями: части пропускаются у pull request с одной документацией, а их число может меняться.

«Lint, types, build» ещё проверяет, что в `bun.lock` нет адресов пакетов: все пакеты берутся из реестра по умолчанию (registry.npmjs.org), а не из чужого хранилища, которое могут закрыть. Раньше 151 пакет скачивался из хранилища Lovable.

Тесты в браузере (`e2e/`) идут в «Checks» только в Chromium; то, что работает внутри Telegram и на iPhone, ещё и каждую ночь в WebKit («WebKit по ночам» ниже). При падении «E2E» к запуску приложены трассы, снимки экрана и логи (артефакт `e2e-N`, хранится 7 дней).

Те же SQL-тесты локально:

```sh
PG_ADMIN_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres scripts/sql-tests.sh
```

Скрипт пересоздаёт базу `tourricon_sqltest`; на рабочую базу его не направляют. Без начальных данных `e2e/db/seed.sql`: тесты приносят свои строки, а после прогона e2e в базе остаются строки, на которых часть SQL-тестов падает.

Тесты проверяют базу такой, какая она после всех миграций. Перед ними `scripts/sql-tests-guard.mjs` смотрит, не применяет ли тест заново (`\ir ../migrations/…`) миграцию, функции, политики, триггеры, представления или именованные ограничения (`alter table … add constraint`) которой заменила более поздняя. Ограничения добавлены после аудита HA-0037: список видов сообщений очереди хранится в ограничении, и старая миграция, применённая заново, сужала его обратно. Повторное применение такой миграции возвращает старый текст функции внутри теста, и тест проверяет уже не то, что работает на сайте (аудит HA-0007). Тест может применить заново только свою миграцию, пока она последняя для того, что меняет. Разовые шаги с данными старых миграций тесты больше не повторяют.

### WebKit по ночам

Telegram Mini App на iPhone и все браузеры iPhone работают на WebKit. Спеки того, что работает внутри Telegram и на iPhone (список — `e2e/webkit-specs.txt`), каждую ночь гоняет в WebKit workflow «Nightly WebKit» (`.github/workflows/nightly-webkit.yml`): в 03:17 по Бишкеку, двумя частями «WebKit (1/2)» и «WebKit (2/2)», в том же окружении, что «E2E» в «Checks», с одной повторной попыткой упавшего теста. Pull request он не проверяет и слияние не останавливает: красный ночной запуск значит, что что-то сломалось в WebKit с прошлой ночи, — смотрите, какие pull request слиты за день.

- **Запустить вручную:** GitHub → Actions → «Nightly WebKit» → Run workflow (ветка — любая; по умолчанию `main`). Кнопка появляется, когда workflow уже есть в `main`. Так проверяют ветку с изменением для Telegram или iPhone до слияния.
- **Упал:** в запуске лежит артефакт `webkit-N` (хранится 7 дней) — трасса и снимок экрана каждого упавшего теста и логи сайта и заглушек. О красном запуске по расписанию GitHub пишет тому, кто создал workflow или последним менял его расписание.
- **Локально:** `./run.sh --project=webkit …` (`e2e/README.md`, «WebKit»).

### Типы базы

`src/integrations/supabase/types.ts` — описание таблиц и функций схемы `public` для TypeScript. Файл создаётся из миграций, руками его не правят (аудит HA-0009: с 19 ноября по 28 ноября его не пересоздавали, и магазин, выезды, переписка и корзина работали с базой без проверки типов).

```sh
npm ci --prefix scripts/gen-types   # один раз: генератор Supabase, @supabase/postgres-meta
PG_ADMIN_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres scripts/gen-types.sh
```

Скрипт собирает чистую базу `tourricon_types` так же, как SQL-тесты (заглушки входа и хранилища из `e2e/db/bootstrap.sql`, затем все миграции по порядку), и пишет типы генератором Supabase той версии, что закреплена в `scripts/gen-types/package.json`. Рабочую базу он не трогает. С `--check` файл не меняется: скрипт сравнивает и падает, если файл отстал. Так его запускает «Checks», поэтому PR с миграцией несёт и пересозданный `types.ts`.

- **Версия генератора** меняется только вместе с файлом: новая версия пишет те же типы немного иначе, и `--check` покажет разницу во всём файле.
- **`PostgrestVersion`** в начале файла задаёт `POSTGREST_VERSION` в скрипте.
- **Вызовы функций** идут через `rpc` из `src/lib/rpc.ts`: имя функции и аргументы сверяются с `types.ts` при сборке. Функция, которой больше нет, или переименованный аргумент — ошибка `tsc`, а не страницы. Ответ большинства функций — `jsonb`, поэтому его форму по-прежнему описывает вызывающий код.
- Обращения к таблицам и функциям мимо `rpc` (`untypedSupabase.from(…)`, `untypedSupabase.rpc(…)` в `src/lib`) пока не типизированы.

`supabase/tests/cc_update_where_test.sql` читает текст всех функций `public` и находит `UPDATE` и `DELETE` без `WHERE` (аудит HA-0011). Рабочая база отказывает в них (pg-safeupdate), а в тестовой базе и в CI этой библиотеки нет, поэтому без теста такой запрос проходил все проверки и падал только на сайте (#166). Запрос по всем строкам намеренно — `where true`.

`supabase/tests/cc_guest_functions_test.sql` держит точный список функций `security definer`, которые может вызвать гость (`anon`), с аргументами (аудит HA-0008). Supabase открывает новую функцию всем. Если миграция забыла `revoke all on function … from public, anon`, тест назовёт функцию. Если гость действительно должен её вызывать, её дописывают в список.

## Сверка миграций

Сайт выкладывается сам, а миграции применяют руками. Чтобы код не ушёл в прод раньше базы, которая ему нужна, деплой сверяет отметки.

- **Почему отметки.** В боевой базе миграции записаны под другими именами (`0025_…`, `0035_cc_social_part1` — `roadmap.md`), поэтому `supabase migration list` и `supabase db push` с файлами не сравнить. Вместо этого миграция сама пишет своё имя в таблицу `cc_migration_marks` (`20261129223000_cc_migration_marks.sql`). Миграциям до неё отметки задним числом не ставили: они перечислены в `scripts/migration-marks-unmarked.txt` — 83 файла, включая `20261129221000_cc_flag_rollout.sql`, слитую уже после начала отметок под более ранней датой. Список закрыт, в него ничего не добавляют.
- **В Checks** (`SQL tests`): `scripts/migration-marks-guard.mjs` проверяет, что каждая миграция, которой нет в этом списке, заканчивается отметкой со своим именем (не чужим, скопированным из прошлого файла, и последней строкой) — какая бы дата ни стояла в имени файла. Раньше правило было «по имени, не раньше миграции отметок», и новый файл с более ранней датой проходил без отметки (аудит HA-0044). В pull request сторож ещё сверяет порядок (`--base origin/<ветка назначения>`): новая миграция должна называться позже последней уже слитой — тесты собирают базу по именам, а боевая получает миграции в порядке слияния. Если другой PR с миграцией слили раньше, файл переименовывают (и имя в отметке тоже). Тесты сторожа и сверки — `scripts/migration-marks.test.mjs` (`node --test`). Общий код обоих скриптов — `scripts/migration-marks.mjs`.
- **В Deploy**, до сборки и `wrangler deploy`: `scripts/migrations-applied.mjs` вызывает `cc_migration_marks()` по REST (`SUPABASE_URL` из `wrangler.jsonc`) сервисным ключом и сравнивает со списком файлов.
  - Все отметки на месте — шаг зелёный, в итоге запуска «Все N миграций с отметкой применены».
  - Нет хотя бы одной — запуск красный: «Сначала примените миграцию `<имя>` …» и список недостающих. Сайт остаётся на прошлой версии. Применить («База») → Actions → Deploy → Run workflow.
  - Нет функции `cc_migration_marks` (сама миграция отметок не применена) — то же самое, с её именем.
  - Ключ не подходит (401/403) или база не ответила за три попытки — запуск красный с этим текстом; сайт остаётся на прошлой версии.
  - Нет секрета — сверять нечем. Что тогда делать, говорит `MIGRATIONS_WITHOUT_KEY` в `deploy.yml`: `skip` — предупреждение «Миграции не сверены» в итоге запуска с числом непроверенных миграций, деплой идёт дальше; `stop` — запуск красный, сайт остаётся на прошлой версии. **Секрет задан, и сверка работает** с 6 декабря 2026 (аудит HA-0043): первый же запуск с ним остановил выкладку, пока не применили `20261201162000_cc_shop_restore_owner`. Стоит `skip`, но сегодня он ни на что не влияет: он сработает, только если секрет когда-нибудь уберут. Оставить `skip` или поставить `stop` на этот случай — решение владельца (`roadmap.md`).
- **Функция** `cc_migration_marks()` доступна только `service_role` (`supabase/tests/cc_migration_marks_test.sql`); таблицу гость и вошедший не видят.
- **Секрет** `SUPABASE_SERVICE_ROLE_KEY` уже задан. Если его придётся задать заново:
  1. Supabase → Project Settings → **API Keys** → секретный ключ (`sb_secret_…`; или старый `service_role` на вкладке Legacy API keys). Ключ даёт полный доступ к базе: только в секреты, не в код и не в чат.
  2. GitHub → репозиторий → Settings → Secrets and variables → **Actions** → New repository secret: имя `SUPABASE_SERVICE_ROLE_KEY`, значение — ключ.
  - Сначала применить `20261129223000_cc_migration_marks.sql`, потом задать секрет: с секретом и без миграции деплой остановится.
- **Проверить сверку без деплоя:**

```sh
SUPABASE_SERVICE_ROLE_KEY=… node scripts/migrations-applied.mjs
```

## Обновления зависимостей

Dependabot (`.github/dependabot.yml`) раз в неделю, в понедельник утром по Бишкеку, проверяет пакеты сайта (`bun.lock` в корне), Playwright в `e2e/`, генератор типов в `scripts/gen-types/` и actions в `.github/workflows/`. Все minor- и patch-обновления одного места приходят одним pull request, каждое мажорное — отдельным. Открытых pull request от него не больше пяти на весь репозиторий: два для сайта и по одному для остальных. Следующие он откроет, когда эти сольют или закроют. Версию, вышедшую меньше трёх дней назад, он не предлагает: `bunfig.toml` не ставит пакеты моложе суток. Не предлагает он и то, что двигают только руками: сборочную цепочку (`@tanstack/*`, `vite`, `nitro`, `rolldown`) и мажорные версии Recharts — под новую мажорную версию переписывают `src/components/ui/chart.tsx` (в 3.x у `Tooltip` и `Legend` нет `payload` и `label`, которые он читает) и проверяют `/admin/funnel`; minor и patch Recharts приходят как обычно.

**Pull request от Dependabot сливают, только когда «Checks» зелёные.** Красный разбирают как любой другой: чинят код в той же ветке или закрывают pull request. Мажорное обновление ещё читают по списку изменений пакета. Если обновился генератор в `scripts/gen-types/` и «SQL tests» показывает разницу в `types.ts`, в ветке запускают `scripts/gen-types.sh` и коммитят новый файл (раздел «Типы базы»).

Не обновляются автоматически пакеты сборки, закреплённые намеренно: `@tanstack/react-router`, `@tanstack/react-start`, `@tanstack/router-plugin` (точные версии), `vite`, `nitro` и `rolldown` (в `overrides`). Они работают только в согласованных версиях, поэтому их поднимают руками, все вместе, и проверяют сборку и e2e. `@tanstack/react-query` закреплён по `^` и обновляется как остальные.

Проверить, что GitHub принял файл: Insights → Dependency graph → Dependabot. Там видна каждая запись и время последней проверки, ошибка файла — тоже там.

## Режим обслуживания

Переменная воркера `MAINTENANCE=on` закрывает сайт: любой запрос получает 503, заголовок `Retry-After` и страницу «Обновляем сайт» на языке адреса (`src/server.ts`, `renderMaintenancePage`). До приложения и базы запросы не доходят. Поисковики воспринимают 503 как «зайдите позже» и страницы из выдачи не убирают.

- Адрес `*.workers.dev` остаётся открытым: на нём сайт проверяют перед тем, как снять флаг.
- Включить и выключить можно без деплоя: Cloudflare → воркер → Settings → Variables and Secrets → `MAINTENANCE` (или секрет с тем же именем через API). Действует через несколько секунд; деплой из GitHub значение не сбрасывает.
- Готовые файлы (`robots.txt`, скрипты, стили) отдаются и при включённом флаге: их раздаёт Cloudflare, минуя код сайта.
- Другие имена сайта (`www`, `tourricon.app`) сначала получают 301 на `tourricon.com`, как обычно.

## Переменные

### Сборка (`.env` в репозитории)

Попадают в код сайта при сборке, значения не секретные.

| Имя                                                         | Что                                                                       |
| ----------------------------------------------------------- | ------------------------------------------------------------------------- |
| `VITE_SUPABASE_URL`, `SUPABASE_URL`                         | адрес проекта Supabase                                                    |
| `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_PUBLISHABLE_KEY` | публичный ключ                                                            |
| `VITE_SUPABASE_PROJECT_ID`, `SUPABASE_PROJECT_ID`           | id проекта                                                                |
| `VITE_SITE_URL`                                             | адрес сайта, если не `https://tourricon.com`                              |
| `VITE_WHATSAPP_LOGIN`                                       | `on` включает вход через WhatsApp (`docs/whatsapp.md`)                    |
| `VITE_SHOP`                                                 | `on` открывает раздел «Магазин для туристов» (`docs/shop.md`)             |
| `VITE_GOOGLE_CLIENT_ID`                                     | Client ID Google: включает прямой вход («Вход через Google»)              |
| `VITE_GOOGLE_DIRECT_ORIGINS`                                | адреса для прямого входа, если не только `https://tourricon.com`          |
| `VITE_GOOGLE_SITE_VERIFICATION`, `VITE_YANDEX_VERIFICATION` | коды подтверждения поисковиков (`docs/seo.md`)                            |
| `VITE_POSTHOG_KEY`, `VITE_POSTHOG_HOST`                     | аналитика PostHog (`docs/carousels.md`, «Аналитика»)                      |
| `VITE_SUPABASE_IMAGE_TRANSFORMS`                            | `true` включает уменьшенные картинки из Storage (`docs/seo.md`)           |
| `VITE_RELEASE`                                              | сборка в журнале ошибок и `/api/health`; ставит `deploy.yml`, иначе `dev` |
| `VITE_VAPID_PUBLIC_KEY`                                     | публичный ключ VAPID для уведомлений в браузере (`docs/push.md`)          |

### Сервер сайта (Cloudflare → воркер → Settings → Variables and Secrets)

Читаются при каждом запросе через `process.env`. Публичные (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`) записаны в `wrangler.jsonc` и приезжают с деплоем. Остальные задаются в Cloudflare; деплой их не стирает (`keep_vars`).

| Имя                                   | Обязательна | Что                                                                                       |
| ------------------------------------- | ----------- | ----------------------------------------------------------------------------------------- |
| `SUPABASE_URL`                        | да          | адрес проекта Supabase                                                                    |
| `SUPABASE_PUBLISHABLE_KEY`            | да          | публичный ключ                                                                            |
| `SITE_URL`                            | нет         | адрес сайта для ссылок, если не `https://tourricon.com`                                   |
| `INDEXNOW_KEY`                        | нет         | ключ IndexNow, сайт отдаёт файл `/<ключ>.txt` (`docs/seo.md`)                             |
| `SERVER_CACHE`                        | нет         | `off` выключает кэш чтений на сервере                                                     |
| `MAINTENANCE`                         | нет         | `on` закрывает сайт на обслуживание (см. «Режим обслуживания»)                            |
| `SUPABASE_SERVICE_ROLE_KEY`           | нет         | секрет: без него ошибки сервера не пишутся в журнал (`docs/errors.md`)                    |
| `CRON_SECRET`, `CRON_SECRET_PREVIOUS` | нет         | секрет для серверных маршрутов по расписанию (`cron-auth.ts`); сейчас таких маршрутов нет |

### Edge-функции (Supabase → Edge Functions → Secrets)

`SUPABASE_URL`, `SUPABASE_ANON_KEY` и `SUPABASE_SERVICE_ROLE_KEY` Supabase подставляет сам.

| Имя                                                                                                                           | Обязательна | Что                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------- |
| `SITE_URL`                                                                                                                    | да          | `https://tourricon.com`: ссылки в письмах, возврат после входа                                                          |
| `RESEND_API_KEY`                                                                                                              | да          | ключ Resend                                                                                                             |
| `EMAIL_FROM`                                                                                                                  | да          | отправитель писем, домен подтверждён в Resend                                                                           |
| `TELEGRAM_BOT_TOKEN`                                                                                                          | да          | токен бота (BotFather)                                                                                                  |
| `TELEGRAM_CLIENT_ID`, `TELEGRAM_CLIENT_SECRET`                                                                                | да          | вход через Telegram (`docs/telegram.md`)                                                                                |
| `TELEGRAM_WEBHOOK_SECRET`                                                                                                     | да          | случайная строка, та же в `setWebhook`                                                                                  |
| `TRANSITPAY_API_KEY`                                                                                                          | да          | eSIM (`docs/extra.md`)                                                                                                  |
| `ESIM_DATA_KEY`                                                                                                               | да          | ключ шифрования данных установки eSIM. **Менять нельзя:** выданные eSIM перестанут открываться                          |
| `WHATSAPP_*`                                                                                                                  | нет         | вход через WhatsApp (`docs/whatsapp.md`)                                                                                |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`                                                                                       | нет         | уведомления в браузере (`docs/push.md`, «Ключи»); без них `push-notify` ничего не шлёт                                  |
| `APNS_KEY_P8`, `APNS_KEY_ID`, `APNS_TEAM_ID`                                                                                  | нет         | уведомления приложения iOS (`docs/push.md`, «Ключ APNs»); без них `push-notify` телефоны пропускает                     |
| `FCM_SERVICE_ACCOUNT`                                                                                                         | нет         | уведомления приложения Android (`docs/push.md`, «Ключ Firebase»); без него `push-notify` телефоны Android пропускает    |
| `VAPID_SUBJECT`                                                                                                               | нет         | адрес для push-сервисов, по умолчанию `mailto:support@tourricon.com`                                                    |
| `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`                                                                          | нет         | «Вход через Apple»: отзыв токена при удалении аккаунта (`docs/apple-sign-in.md`); без них `apple-auth` ничего не делает |
| `TELEGRAM_REDIRECT_URI`, `TELEGRAM_ALLOWED_RETURN_ORIGINS`, `TELEGRAM_API_URL`, `TELEGRAM_OAUTH_URL`, `TELEGRAM_OAUTH_ISSUER` | нет         | по умолчанию — боевые адреса Telegram и `SITE_URL`                                                                      |
| `RESEND_API_URL`, `RESEND_RPS`, `TRANSITPAY_BASE_URL`, `TRANSITPAY_TIMEOUT_MS`, `*_TIME_BUDGET_MS`                            | нет         | есть значения по умолчанию                                                                                              |

Секрет заданий pg_cron (`x-cron-secret`) и адрес функции лежат не здесь, а в таблицах настроек: `contest_email_settings`, `booking_email_settings`, `esim_settings`, `telegram_settings`, `push_settings`, `apple_settings`.

## База

- Новые миграции кладутся в `supabase/migrations/` с именем `<время>_cc_<что>.sql`. Применённые файлы и `drizzle/migrations/` (копии времён Lovable) не меняются.
- **Отметка.** Каждая миграция, начиная с `20261129223000_cc_migration_marks.sql`, заканчивается строкой
  `insert into public.cc_migration_marks(name) values ('<имя файла без .sql>') on conflict do nothing;` — по ней деплой узнаёт, что миграция применена («Сверка миграций»).
- **Применяют вручную**, текст файла целиком (SQL-редактор Supabase или `apply_migration`; имя записи в истории Supabase может быть любым — `0025_…`, как в `roadmap.md`, сверка на него не смотрит). Файл выполняется одной транзакцией, отметка стоит последней: упавшая на середине миграция отметки не оставляет. Если миграцию приходится применять частями, отметка уходит с последней частью.
- После применения: перезапустить деплой, если он остановился (Actions → Deploy → Run workflow), или слить PR.
- Порядок всех миграций с нуля — `node e2e/support/migrations.mjs .` (обе папки, без повторов).
- Бакеты Storage: `avatars`, `organizer-logos`, `tour-media`, `contest-entries`, `site-media`, `shop-media` (файлы открываются по публичной ссылке), `partner-requests` и `shop-documents` (приватные, 10 МБ на файл). Старые бакеты миграциями не создаются. `shop-media` и `shop-documents` создаёт миграция `20261120100100_cc_shop_sellers_storage.sql`, если в базе есть `storage.buckets` (docs/shop.md, «Хранилище»). Политики на файлы — в миграциях.
- Расширения: `pg_cron`, `pg_net`, `pg_trgm` (в схеме `extensions`). Задания pg_cron и как их проверить — «Функции Supabase», «Расписание».

## Вход через Google

Свой OAuth-клиент в Google Cloud (`src/lib/oauth.ts`, `docs/dual-mode.md`). На `tourricon.com` сайт идёт в Google сам и принимает ответ на `/auth/google` — на экране Google стоит `tourricon.com`. На превью и localhost вход ведёт Supabase Auth, и Google показывает адрес проекта `…supabase.co`.

1. Google Cloud → APIs & Services → Credentials → OAuth client ID, тип «Web application».
2. **Authorized redirect URIs:** `https://<id проекта>.supabase.co/auth/v1/callback` и `https://tourricon.com/auth/google` (совпадение точное, без косой черты в конце).
3. **Authorized JavaScript origins:** `https://tourricon.com` и превью-адрес.
4. Supabase → Authentication → Sign In / Providers → Google: Client ID и Client Secret.
   - Тот же Client ID — в `VITE_GOOGLE_CLIENT_ID` в `.env` репозитория (значение публичное). **Сначала адрес из пункта 2, потом переменная:** без адреса Google ответит `redirect_uri_mismatch`, и вход через Google на сайте перестанет работать. Пока переменной нет, вход идёт через Supabase Auth.
   - Проверка без входа: `https://accounts.google.com/o/oauth2/v2/auth?client_id=<Client ID>&redirect_uri=https%3A%2F%2Ftourricon.com%2Fauth%2Fgoogle&response_type=id_token&scope=openid&nonce=x` открывает выбор аккаунта, а не ошибку 400.
5. Supabase → Authentication → URL Configuration: Site URL `https://tourricon.com`; в Redirect URLs — `https://tourricon.com/**` и превью-адрес.
