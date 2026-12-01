# Сводка по плану улучшений — 30.11.2026

Что сделано по задачам из `docs/improvement-plan.md`, что не слито и почему падает. Документ для сессии Fable, которая доводит всё до конца и проверяет вместе с владельцем. Состояние на 30.11.2026, 22:00 UTC: `main` = `26237da`.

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

## 2. Не слито

| PR            | Что                                         | Состояние               | Почему / что сделать                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------- | ------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #208          | План и эта сводка                           | зелёный                 | Слить первым: после него в `main` есть план, и статус ведётся в нём.                                                                                                                                                                                                                                                                                                                                                                                        |
| #221 (A4)     | Флаги: выкатка по частям                    | **конфликт с `main`**   | После него слиты R3 и другие. Слить `main` в ветку, разрешить конфликты, прогнать Checks. **Миграция `20261129221000_cc_flag_rollout.sql` уже применена в боевой базе 30.11** — её текст менять нельзя (только то, что вне миграции).                                                                                                                                                                                                                       |
| #215          | `supabase/setup-cli` 1 → 3                  | зелёный                 | Checks не запускают `deploy-functions.yml` (он только на `main`). Сверить входы action v3 с нашим использованием (`version: 3.4.0`) по его changelog; если совместимо — можно сливать, затем проверить ближайший «Deploy functions».                                                                                                                                                                                                                        |
| #214          | `actions/upload-artifact` 4 → 7             | зелёный                 | Используется в `checks.yml` и `nightly-webkit.yml` (артефакты упавших e2e) и в `android.yml` (сборка приложения для Google Play — её Checks не запускают). Сверить входы (`name`, `path`, `retention-days`) с changelog v5–v7; при совместимости — сливать и проверить ближайший запуск «Android».                                                                                                                                                          |
| #219          | Recharts 2.15 → 3.11                        | **красный: сборка**     | Мажорная версия: `tsc` падает в `src/components/ui/chart.tsx` — у `Tooltip` и `Legend` в типах v3 нет `payload` и `label`, параметры без типов. Это компонент графиков A2 (`/admin/funnel`) и будущего O2. Решение: перевести `chart.tsx` на API Recharts 3 (у shadcn есть версия chart для v3) и проверить `/admin/funnel` — **или** закрыть PR и добавить в `dependabot.yml` `ignore` мажорных версий recharts. Отдельной задачей, не вместе с остальным. |
| #218          | 45 обновлений minor/patch (Radix и др.)     | **красный: e2e**        | Событие аналитики `home_tab_select` уходит **дважды** на одно переключение вкладки: `carousels-ui.spec.ts:79` (блок `tours`), `living-motion.spec.ts:414` на десктопе и iPhone (блок `life`). Похоже, новая версия `@radix-ui/react-tabs` (или соседнего пакета) вызывает `onValueChange` иначе. Найти, какой пакет меняет поведение; исправить отправку (слать событие только при реальной смене вкладки), не ослабляя тесты.                              |
| #216          | `@playwright/test` 1.56 → 1.65 в `e2e/`     | **красный: e2e**        | `tour-wizard.spec.ts:128`: после очистки черновика не появляется заголовок «Как начнём?». `kochkor-helper.spec.ts:439`: в таблице «Сравнить» 4 колонки вместо 3. Причина не найдена: изменение поведения Playwright (контекст, хранилище, порядок или распределение тестов по частям — тогда спек зависит от данных другого спека, что `e2e/README.md` запрещает). Найти и исправить причину, не ослабляя проверки.                                         |
| #91, #58, #55 | Контакты; партнёры; вертикальное видео Hero | октябрь, не обновлялись | Скорее всего устарели: партнёры и «О нас» уже есть в `main` (`docs/partners.md`, `docs/about.md`). Сравнить с `main` и **сообщить владельцу**, есть ли в них что-то ценное. Закрывает владелец.                                                                                                                                                                                                                                                             |

## 3. Открытые хвосты из PR

- **WebKit: `app-shell` падает** («Page crashed», 3 из 3 прогонов) — тест путешественника на `goto("/organizer/onboarding")` и тест организатора (#222, раздел «Расхождения»). Причина не найдена.
- **Кыргызские тексты на вычитку:** R2 (`/delete-account`), R3 (`opsHeading`, `notifyOps`, `opsHint` в `src/i18n/ky.ts`), A2 (тексты двух ошибок).
- **R3 → A1:** кнопка в оповещении ведёт на `/admin`, пока нет пульта A1.
- **R3:** если стоит сама `telegram-notify`, оповещение о сбое тоже не дойдёт (`docs/errors.md`, «Ограничение»).
- **`roadmap.md`:** 43 открытых ручных пункта, часть из них — шаги этих задач.

## 4. Проверка вместе с владельцем

Fable не применяет миграции и не меняет боевую базу. Если у сессии есть доступ к Supabase — только `select` и только с согласия владельца; иначе владелец выполняет запросы в Supabase → SQL Editor и присылает результат.

**Какие миграции применены** (после R5):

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

## 5. Порядок работы для Fable

Одна задача — один PR, как в общих правилах `docs/improvement-plan.md`.

1. **Проверка (раздел 4)** вместе с владельцем — до изменений в коде, чтобы знать, что применено.
2. **#221 (A4):** слить `main`, разрешить конфликты, Checks зелёные.
3. **#218:** найти пакет, из-за которого `home_tab_select` уходит дважды, исправить в коде сайта (в ветке Dependabot или отдельным PR поверх неё).
4. **#216:** найти причину двух падений с Playwright 1.65, исправить спеки или код.
5. **#215, #214:** сверить совместимость входов; написать владельцу, можно ли сливать.
6. **#219:** спросить владельца — переводить графики на Recharts 3 сейчас или закрыть PR и запретить мажорные версии в `dependabot.yml`.
7. **#91, #58, #55:** короткий отчёт владельцу — что в них есть, чего нет в `main`.
8. **WebKit `app-shell`:** по итогам ночного запуска — найти причину падения страницы или описать, что известно.
9. Обновить таблицу «Статус» в `docs/improvement-plan.md` и этот документ.
