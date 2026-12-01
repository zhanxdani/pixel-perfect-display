# Сводка по плану улучшений — 01.12.2026

Что сделано по задачам из `docs/improvement-plan.md`, что не слито и что осталось владельцу. Состояние на 01.12.2026, 01:30 UTC: в `main` слиты все исправления этой сводки, `https://tourricon.com/api/health` отвечает `"db":"ok"`.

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

## 2. Слито 30.11–01.12 сверх задач плана

| PR   | Что                                                                                     | Причина                                                                                                                                                                                                                                                                |
| ---- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #226 | Главная: один выбор вкладки — одно `home_tab_select`                                    | `@radix-ui/react-tabs` 1.2 ставит фокус на вкладку в `mousedown`, и `onValueChange` приходит дважды за одно событие (красный #218).                                                                                                                                    |
| #228 | Мастер тура: сохранённый тур не возвращается черновиком в браузер                       | Запись в `localStorage`, ждавшая свои 0,4 с, срабатывала после стирания копии (красный #216).                                                                                                                                                                          |
| #227 | `@playwright/test` 1.56.1 → 1.57.0; угол таблицы «Сравнить» — `<td>`; `living-motion` 5 | WebKit 2215 из Playwright 1.56.1 падал после «Назад» (`app-shell`, «Page crashed»). Угол таблицы — вторая причина красного #216; мой #229 с тем же исправлением закрыт как лишний.                                                                                     |
| #232 | Кабинет организатора и анкета не гоняют по кругу                                        | Ошибка из `app_errors`: `history.replaceState() more than 100 times per 10 seconds` на `/organizer` (iPhone). Кабинет и анкета читают организатора разными запросами; когда один не дошёл, каждая страница отправляла на другую. Тест — `e2e/organizer-guard.spec.ts`. |
| #230 | Dependabot: мажорные версии Recharts — только руками                                    | Решение владельца: графики на Recharts 3 сейчас не переводим. #219 Dependabot закрыл сам.                                                                                                                                                                              |
| #214 | `actions/upload-artifact` 4 → 7                                                         | Входы те же; «Android» на ветке PR прошёл с v7.                                                                                                                                                                                                                        |
| #215 | `supabase/setup-cli` 1 → 3                                                              | Вход `version: 3.4.0` подходит; слияние само запускает «Deploy functions».                                                                                                                                                                                             |
| #208 | План улучшений и эта сводка                                                             | —                                                                                                                                                                                                                                                                      |

## 2а. Не слито

| PR   | Что                                     | Состояние                                                     | Что сделать                                                                                                                                                                                 |
| ---- | --------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #216 | `@playwright/test` 1.57 → 1.65 в `e2e/` | ветка обновлена до `main` с обоими исправлениями, Checks идут | Слить, когда Checks зелёные.                                                                                                                                                                |
| #218 | 45 обновлений minor/patch (Radix и др.) | Dependabot закрыл сам 01.12 после смены `dependabot.yml`      | Ничего: в понедельник он откроет новый общий PR. Причина прежнего красного (#226) уже в `main`.                                                                                             |
| #91  | Контакты и компания                     | октябрь, устарел                                              | Закрыть. В `main` нет только телефона `+996 505 900 800` на «О нас» и в политике: если нужен — одна строка отдельным PR.                                                                    |
| #58  | Партнёры                                | октябрь, устарел                                              | Закрыть: всё есть в `main` (`docs/partners.md`).                                                                                                                                            |
| #55  | Вертикальное видео Hero для телефонов   | октябрь, не слит                                              | Решить, нужно ли. В `main` нет `site_hero_media.mobile_video_mp4_url`, слота «Видео для телефона» и `scripts/hero-video.sh`. Ветка на `main` не ляжет: переносить заново отдельной задачей. |

## 3. Открытые хвосты

- **Smoke после Deploy ждёт слишком мало.** Deploy `dc065fe` (#232) упал и откатил сайт, хотя выкладка прошла: `/api/health` ещё 19 секунд отдавал прежний релиз, а `scripts/smoke.mjs` делает два круга с паузой 10 с. Следующие два Deploy прошли только со второго круга. Следующий Deploy выложил всё заново. Нужно дать новой версии больше времени (больше кругов для проверки релиза) — отдельным PR.
- **Секрета репозитория `SUPABASE_SERVICE_ROLE_KEY` нет.** В логе Deploy: «применены ли миграции, не проверено, деплой идёт дальше». Сверка миграций (R5) не работает, пока секрет не задан.
- **Проверка боевой базы (раздел 4) пройдена 30.11, 23:30 UTC** (запросы выполнил владелец). Применены миграции R1, R2, R3, R5, A1, A3, A4: три отметки `cc_migration_marks` на месте, все десять заданий pg_cron активны, последние 30 запусков — `succeeded`, четыре адреса функций — на `uetrlqujkjnmpfklrlwm`, в `booking_nudge_log` есть `reminder36` и `unanswered48`. Не подтверждена только A2 (открыть `/admin/funnel`). Шесть флагов выкатки администратор перевёл с `off` на `staff` 30.11 в 22:51 UTC (журнал `site.flag`): функции под ними сотрудники увидят сразу после выкладки.
- **Письма о заявках:** три `failed` от 1 и 11 ноября — `401 API key is invalid` у почтового сервиса; с 24.11 письма уходят. Повторно те три не отправлялись.
- **WebKit:** `living-motion.spec.ts:417` (лента «Фото конкурсов» на десктопе) падал на ветках и проходил на `main`; в #227 тест поправлен — посмотреть ближайший ночной запуск. `fetchProfile` не отличает «не организатор» от «запрос не дошёл» (#232, «Что не вошло»).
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

1. Владелец: запросы раздела 4, секрет `SUPABASE_SERVICE_ROLE_KEY` в GitHub, закрыть #91 и #58, решить по #55, слить #216 после зелёных Checks.
2. Следующие задачи плана — этап 3 (M1–M4), по одной на сессию, как в «Общих правилах» `docs/improvement-plan.md`.
