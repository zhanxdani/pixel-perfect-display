# Сводка по плану улучшений — 30.11.2026

Что сделано по задачам из `docs/improvement-plan.md`, что не слито и что осталось владельцу. Состояние на 30.11.2026, 23:00 UTC: `main` = `3085e57`, последний Deploy зелёный, `https://tourricon.com/api/health` отвечает `{"release":"3085e57", …, "db":"ok"}`.

## 1. Сделано и слито в `main`

Код выложен (последний Deploy на `main` — зелёный). **Применены ли миграции в боевой базе — неизвестно:** их применяет владелец руками. Проверка — раздел 4.

| Задача | PR                     | Что сделано                                                                                                                                                                                     | Что владельцу руками                                                                                                                                                                              |
| ------ | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1     | #212                   | pg_cron каждую минуту: `booking-emails-kick`, `telegram-notify-kick`, `esim-worker-kick`; функции `*_kick()` зовут воркер только при работе. Исправлены `function_url` старого проекта Lovable. | Применить `20261129180000_cc_worker_schedule.sql`; проверить `cron.job` и адреса функций.                                                                                                         |
| R2     | #220                   | Таблица `app_errors`, `report_client_error()`, отчёты из браузера и SSR (в т. ч. ошибки страниц через `PageError`), задание `app-errors-purge` (30 дней).                                       | Применить `20261129210000_cc_app_errors.sql`. Cloudflare → воркер `tourricon` → секрет `SUPABASE_SERVICE_ROLE_KEY` (без него не пишутся ошибки сервера). Вычитать ky-строку на `/delete-account`. |
| R3     | #224                   | `ops_check()` каждые 5 минут → `ops_alert` админам в Telegram: очередь стоит, отказы, воркер молчит, eSIM на паузе, всплеск и новые ошибки, «восстановлено». Переключатель `notify_ops`.        | Применить `20261130120000_cc_ops_alerts.sql` (после R1 и R2). Каждому админу привязать Telegram. Вычитать ky-тексты переключателя.                                                                |
| R4     | #211                   | `/api/health`, `scripts/smoke.mjs`, шаг smoke в Deploy и автоматический `wrangler rollback` при провале.                                                                                        | Убедиться, что `CLOUDFLARE_API_TOKEN` может делать rollback (права Workers Scripts: Edit).                                                                                                        |
| R5     | #210, исправление #223 | `cc_migration_marks`, сторож `scripts/migration-marks-guard.mjs` в Checks, сверка миграций в Deploy. #223 убрал `setup-node 20`, из-за которого упал один Deploy (`7d24adb`).                   | Применить `20261129223000_cc_migration_marks.sql`, **затем** секрет репозитория `SUPABASE_SERVICE_ROLE_KEY` (GitHub → Settings → Secrets → Actions), затем перезапустить Deploy.                  |
| R6     | #222                   | Проект `webkit` в Playwright, `.github/workflows/nightly-webkit.yml` (21:17 UTC ежедневно).                                                                                                     | Первый ручной запуск идёт (30.11 21:39 UTC) — посмотреть итог.                                                                                                                                    |
| R7     | #209                   | `.github/dependabot.yml`: bun, npm (`e2e/`, `scripts/gen-types/`), github-actions; сборочные пакеты (`@tanstack/*`, `vite`, `nitro`, `rolldown`) исключены.                                     | Сливать PR Dependabot только с зелёными Checks.                                                                                                                                                   |
| A2     | #213                   | `/admin/funnel`, `admin_funnel()` (+ группа `total`), общий компонент графика на Recharts 2.                                                                                                    | Применить `20261129200000_cc_admin_funnel.sql`; открыть `/admin/funnel`.                                                                                                                          |
| A3     | #217                   | `booking_nudges()` раз в час: напоминания организатору через 12 и 36 ч (Telegram и почта), фильтр `/admin/bookings?unanswered=48`, время ответа в кабинете.                                     | Применить `20261129220000_cc_booking_nudges.sql` (после R1); через час проверить `booking_nudge_log`.                                                                                             |
| A1     | #225                   | Пульт `/admin/health`: очереди, воркеры, задания pg_cron, оповещения, коммит вкладки и сервера (`admin_health()`, `docs/health.md`).                                                            | Применить `20261130140000_cc_admin_health.sql` (после R3); открыть `/admin/health` админом.                                                                                                       |
| A4     | #221                   | Флаги: выкатка по частям — сотрудники, доля посетителей, языки (`docs/flags.md`).                                                                                                               | Миграция `20261129221000_cc_flag_rollout.sql` применена 30.11; проверить `site_flags` (раздел 4).                                                                                                 |

## 2. Не слито

Сливает и закрывает владелец. Порядок — сверху вниз.

| PR   | Что                                                               | Состояние                | Что сделать                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---- | ----------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #208 | План и сводка                                                     | зелёный                  | Слить. Обновление этой сводки и таблицы «Статус» — отдельный PR поверх него.                                                                                                                                                                                                                                                                                                                                                                                                         |
| #226 | Главная: один выбор вкладки — одно `home_tab_select`              | зелёный                  | Слить. Чинит причину красного #218.                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| #218 | 45 обновлений minor/patch (Radix и др.)                           | красный: e2e             | После #226 — комментарий `@dependabot rebase`, дождаться зелёных Checks, слить. Причина: `@radix-ui/react-tabs` 1.2 ставит фокус на вкладку в `mousedown`, и `onValueChange` приходит дважды за одно событие; `HomeTabs` слал событие оба раза.                                                                                                                                                                                                                                      |
| #228 | Мастер тура: сохранённый тур не возвращается черновиком в браузер | Checks идут              | Слить, когда зелёные. Первая причина красного #216 — ошибка сайта: запись в `localStorage`, ждавшая свои 0,4 с, срабатывала после стирания копии.                                                                                                                                                                                                                                                                                                                                    |
| #229 | Барашек: пустой угол таблицы «Сравнить» — `<td>`                  | Checks идут              | Слить, когда зелёные. Вторая причина красного #216: пустой `<th>` в шапке — заголовок колонки (так его видят и экранные чтецы), Playwright 1.65 считает роли как браузер.                                                                                                                                                                                                                                                                                                            |
| #216 | `@playwright/test` 1.56 → 1.65 в `e2e/`                           | красный: e2e             | После #228 и #229 — `@dependabot rebase`, зелёные Checks, слить. Заодно уходит падение WebKit `app-shell` (раздел 3), и #227 становится не нужен.                                                                                                                                                                                                                                                                                                                                    |
| #227 | `@playwright/test` 1.56.1 → 1.57.0 (WebKit `app-shell`)           | в работе у другой сессии | Самый маленький шаг, в котором нет ошибки WebKit. Либо он, либо #216 (1.65 включает то же исправление): если сливается #216, этот закрыть. На ветке «Nightly WebKit» пока красный в другом месте — `living-motion.spec.ts:417` (лента, вкладка «Фото конкурсов»); `app-shell` проходит.                                                                                                                                                                                              |
| #230 | Dependabot: мажорные версии Recharts — только руками              | Checks идут              | Слить, затем закрыть #219. Решение владельца от 30.11: графики на Recharts 3 сейчас не переводим.                                                                                                                                                                                                                                                                                                                                                                                    |
| #219 | Recharts 2.15 → 3.11                                              | красный: сборка          | Закрыть после #230.                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| #214 | `actions/upload-artifact` 4 → 7                                   | зелёный                  | **Можно сливать.** Входы `name`, `path`, `if-no-files-found`, `retention-days` в v7 те же. «Android» запускается и на pull request, который меняет `android.yml`: на ветке #214 сборка дважды прошла с v7 и выгрузила `.aab` и `.apk`. В «Checks» и «Nightly WebKit» шаг срабатывает только при упавших e2e.                                                                                                                                                                         |
| #215 | `supabase/setup-cli` 1 → 3                                        | зелёный                  | **Можно сливать**, проверить запуск «Deploy functions» сразу после. Вход `version` остался; `3.4.0` — опубликованная версия CLI (сейчас `latest` в npm). v3 ставит CLI из npm через Bun, а не из релиза GitHub: нужен Node 20+ с npm, на `ubuntu-latest` он есть. Слияние меняет `deploy-functions.yml`, поэтому «Deploy functions» запустится сам и выложит все функции — это и есть проверка. Если шаг установки упадёт, функции останутся прежними: вернуть `@v1` одним коммитом. |
| #91  | Контакты и компания                                               | октябрь, устарел         | Закрыть. Почта, ОсОО «Хайленд Хэйвен», ИНН, адрес уже есть в `main` (О нас, соглашение, политика, JSON-LD). Единственное, чего в `main` нет, — телефон `+996 505 900 800` на «О нас» и в политике: если он нужен на сайте, это одна строка отдельным PR.                                                                                                                                                                                                                             |
| #58  | Партнёры                                                          | октябрь, устарел         | Закрыть. Всё есть в `main` и ушло дальше: бегущая строка, `/partners`, `/partners/{slug}`, `/admin/partners`, заявки партнёров (`docs/partners.md`).                                                                                                                                                                                                                                                                                                                                 |
| #55  | Вертикальное видео Hero для телефонов                             | октябрь, не слит         | Решить, нужно ли. В `main` этого **нет**: колонки `site_hero_media.mobile_video_mp4_url`, слота «Видео для телефона» в админке и `scripts/hero-video.sh` (сборка зацикленного ролика 1920×1080 и 1080×1920). В `main` на телефоне — фото (`mobile_image_url`). Ветка от 26.10 и на `main` не ляжет: миграцию и форму надо переносить заново отдельной задачей.                                                                                                                       |

## 3. Открытые хвосты

- **WebKit `app-shell`, «Page crashed» — причина найдена (#227).** Падает не сайт и не спек, а сборка WebKit 2215 из Playwright 1.56.1: после `history.back()` на запись, сделанную через `pushState`, следующий переход роняет процесс страницы (`Assertion 'this->_M_is_engaged()' failed` в `libWPEWebKit`; воспроизводится на пустой статической странице). В сборках из Playwright 1.57–1.65 ошибки нет. Ночной запуск на `main` (`26237da`, 21:59 UTC): 40 прошли, 2 упали — оба `app-shell` с `page.goto: Page crashed` (`/organizer/onboarding`, `/organizer/tours/new`). Лечится обновлением Playwright: #216 или #227.
- **Секрета репозитория `SUPABASE_SERVICE_ROLE_KEY` нет.** В логе Deploy `3085e57`: «применены ли миграции, не проверено, деплой идёт дальше». Сверка миграций (R5) не работает, пока секрет не задан.
- **Проверка боевой базы (раздел 4) пройдена 30.11, 23:30 UTC** (запросы выполнил владелец). Применены миграции R1, R2, R3, R5, A1, A3, A4: три отметки `cc_migration_marks` на месте, все десять заданий pg_cron активны, последние 30 запусков — `succeeded`, четыре адреса функций — на `uetrlqujkjnmpfklrlwm`, в `booking_nudge_log` есть `reminder36` и `unanswered48`. Не подтверждена только A2 (открыть `/admin/funnel`). Шесть флагов выкатки администратор перевёл с `off` на `staff` 30.11 в 22:51 UTC (журнал `site.flag`): функции под ними сотрудники увидят сразу после выкладки.
- **Три письма о заявках в статусе `failed`** (`booking_emails`: 3 `sent`, 3 `failed`) и одна ошибка сайта в `app_errors` за сутки — причины не разобраны: посмотреть `last_error` и карточку «Письма о заявках» на `/admin/health`.
- **Кыргызские тексты на вычитку:** R2 (`/delete-account`), R3 (`opsHeading`, `notifyOps`, `opsHint` в `src/i18n/ky.ts`), A2 (тексты двух ошибок).
- **R3:** если стоит сама `telegram-notify`, оповещение о сбое тоже не дойдёт (`docs/errors.md`, «Ограничение»).
- **`roadmap.md`:** открытые ручные пункты, часть из них — шаги этих задач.

## 4. Проверка вместе с владельцем

Fable не применяет миграции и не меняет боевую базу. Если у сессии есть доступ к Supabase — только `select` и только с согласия владельца; иначе владелец выполняет запросы в Supabase → SQL Editor и присылает результат.

**Какие миграции применены** (после R5) — в ответе должны быть все файлы с отметкой, включая `20261130140000_cc_admin_health`:

```sql
select public.cc_migration_marks();
```

**Расписания** — должны быть `booking-emails-kick`, `telegram-notify-kick`, `esim-worker-kick` (`* * * * *`), `booking-nudges` (раз в час), `ops-check` (`*/5 * * * *`), `app-errors-purge`, плюс прежние `contest-emails`, `contests-advance-stages`, `telegram-trip-reminders`, `trash-daily`:

```sql
select jobname, schedule, active from cron.job order by jobname;
```

**Запуски за последние минуты** — у новых заданий `succeeded`:

```sql
select j.jobname, d.status, d.return_message, d.start_time
from cron.job_run_details d join cron.job j using (jobid)
order by d.start_time desc limit 30;
```

**Адреса функций** — все с `https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/`:

```sql
select 'contest' t, function_url from contest_email_settings
union all select 'esim', function_url from esim_settings
union all select 'booking', function_url from booking_email_settings
union all select 'telegram', function_url from telegram_settings;
```

**Очереди и ошибки:**

```sql
select 'booking_emails' q, status, count(*) from booking_emails group by 2
union all select 'telegram_notifications', status, count(*) from telegram_notifications group by 2
union all select 'telegram_chat_notifications', status, count(*) from telegram_chat_notifications group by 2;
select count(*) from app_errors where created_at > now() - interval '24 hours';
select rule, count(*) from booking_nudge_log group by 1;
select key, is_on, audience, percent from site_flags order by key;
```

**Сайт:**

```bash
curl -s https://tourricon.com/api/health
```

Ожидается `{"release":"<7 символов последнего коммита main>", … ,"db":"ok"}`.

**Секреты** (проверяет владелец, значения никому не показывать): `SUPABASE_SERVICE_ROLE_KEY` в Cloudflare (воркер `tourricon`) и в секретах репозитория GitHub.

Итог проверки — таблица «пункт → ок / не ок / что сделать» в ответе владельцу, а сделанные пункты отметить в `roadmap.md`.

## 5. Что дальше

1. Владелец: запросы раздела 4, секрет `SUPABASE_SERVICE_ROLE_KEY` в GitHub, слияния по таблице раздела 2.
2. Следующие задачи плана — этап 3 (M1–M4), по одной на сессию, как в «Общих правилах» `docs/improvement-plan.md`.
