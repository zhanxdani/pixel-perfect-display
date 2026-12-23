# Social rollout

- [x] Prerequisite `20261105210000_cc_tour_likes.sql` already applied.
- [x] Apply `20261106120000_cc_social.sql` verbatim (commit 96478b3) in three consecutive parts: 0035_cc_social_part1 + 0036_cc_social_part2 + 0037_cc_social_part3; their concatenation is byte-identical to the original (SHA-256 match). Types regenerated.
- [x] Redeploy telegram-notify, booking-emails, telegram-webhook.
- [x] Pressed the admin bot setup button once («Настроить заново»): `{"bot":"TourriconBot","webhook":true,"commands":true}`.

# eSIM setup

- [x] Apply the eSIM migration: tables — 0020 + 0021; functions — 0022_cc_esim_functions.sql (identical to the original, which is removed). Supabase types updated.
- [x] No schedule: do not create the `esim-orders` cron job. The site starts the worker (admin page, buyers' pages) through esim_worker_ping(), at most once every 10 seconds.
- [x] Redeploy esim-orders (runs started by signed-in visitors, with CORS). esim-installation is unchanged.
- [x] Create ESIM_DATA_KEY using the secure generator; preserve it permanently. TRANSITPAY_API_KEY is present.
- [x] Apply the install video migration — 0023_cc_esim_video.sql (identical to the original, which is removed). Supabase types updated; no function redeploy.
- [ ] Optional: in /admin/esim → «Видео «Как установить eSIM»», upload an MP4 (up to 15 MB) or paste a YouTube link. Until then /esim shows a place for it.
- [ ] In /admin/esim: press «Возобновить»; within seconds the balance, the catalogue and «Фоновая работа: последний запуск …» appear. Then fill in «Как оплатить», the bank QR, and open sales.
- [ ] The first real order — only with the owner's permission: the cheapest package, once, up to «Выдана»; balance operations show Reserve, then Capture.

# Launch hardening

- [x] Apply `supabase/migrations/20261101140000_cc_launch_hardening.sql` verbatim as 0025; copy verified byte-identical. Storage insert policies verified; generated types refreshed. No website code changes.
- [x] ~~After the deploy: `curl -sI https://tourricon.app/tours` shows `content-security-policy: frame-ancestors …`~~ — now checked after every deploy by the smoke test (`scripts/smoke.mjs`: `frame-ancestors`, `nosniff`, HSTS on `/` of tourricon.com; docs/deploy.md, «Smoke-тест и откат»). The rule itself has changed since: `frame-ancestors https://web.telegram.org` on the site, `'none'` and `DENY` only on `/admin` (docs/seo.md).

# Booking emails and analytics

- [x] Apply `supabase/migrations/20261101160000_cc_booking_emails.sql` verbatim as 0026; copy verified byte-identical. Generated types include `booking_emails_ping`; outbox empty, settings and trigger verified. No website code changes.
- [x] Deploy the existing function `booking-emails` without source changes; `RESEND_API_KEY` and `EMAIL_FROM` confirmed configured. Authenticated cron invocation remains unverified: no secret-safe database-to-request handoff is available.
- [ ] Check with a test tour: a request → the organizer's email; accept it → the tourist's email with the contacts. The queue: `/admin/health` → card «Письма о заявках» (docs/health.md).
- [ ] Analytics: create a PostHog project (EU), set `VITE_POSTHOG_KEY` (and `VITE_POSTHOG_HOST` if not `https://eu.i.posthog.com`) in the repository `.env` (docs/deploy.md, «Переменные»), push to `main` (autodeploy, docs/deploy.md, «Сборка и деплой»); events from `src/lib/analytics.ts` and page views start arriving. Add a line about analytics to the privacy policy.

# Telegram (docs/telegram.md)

- [ ] BotFather: the bot, its name and avatar; Bot Settings → Web Login → Redirect URIs (exact match): `https://tourricon.com/auth/telegram/callback`, and `https://tourricon.app/auth/telegram/callback` while that domain still redirects; copy the Client ID and Client Secret; RS256 stays.
- [x] All six Telegram secret names confirmed configured; values not accessed or displayed.
- [x] Apply `supabase/migrations/20261101180000_cc_telegram.sql` verbatim as `0027_cc_telegram.sql`; copy verified byte-identical and types regenerated. Settings: bot_username null, site_url https://tourricon.app; telegram_accounts count 0.
- [x] Deploy `telegram-auth`, `telegram-webhook`, `telegram-notify` unchanged; deployment tool confirmed all three succeeded. No setup invocation or sign-in flow test requested.
- [ ] Once: `/admin` → «Telegram-бот» → «Настроить бота» (or `curl -X POST …/functions/v1/telegram-webhook/setup -H "Authorization: Bearer <service role key>"`) → `{"bot":…,"webhook":true,"commands":true}`.
- [ ] Check on tourricon.com: sign in with Telegram → the completion screen → the cabinet; «Подключить бота» → Start; a booking → the organizer's message with buttons → «Подтвердить» → the tourist's message. Queue: `/admin/health` → card «Telegram: заявки» (docs/health.md).

# About page (docs/about.md)

- [x] Apply `supabase/migrations/20261101220000_cc_about.sql` verbatim as `0028_cc_about.sql`; SHA-256 matches the original, types regenerated automatically, build OK. Verified one settings row, seven done items, four hidden drafts and no team members; no function deploys.
- [x] Publish requested for https://tourricon.app; deployment completion is not yet verified.
- [ ] Apply `supabase/migrations/20261102100000_cc_about_texts.sql` verbatim (the mockup's hero and roadmap texts for the untouched seed rows); merge to `main` (autodeploy, docs/deploy.md).
- [ ] `/admin/about` → «Команда»: the founder with a photo; «Тексты и фото»: pick the founder, write the quote and the story; add the team.
- [ ] «Roadmap»: review the four hidden planned items' dates and show them — from then on they are public promises.
- [ ] Decide on «Инвесторам»: turn the block on, write the text, add metrics, upload the deck (PDF) if wanted.

# Hero: still category rows, the most viewed first (docs/living-home.md)

- [ ] Apply `supabase/migrations/20261107180000_cc_hero_rows_views.sql` verbatim (get_hero_data: `views_30d` per category and the order by it); merge to `main` (autodeploy, docs/deploy.md). Until it is applied the rows keep the admin's order and `views_30d` is missing from the response — the page does not need it.

# WhatsApp message login

- [x] Apply 20261106090000_cc_whatsapp_message_login.sql unchanged as 0040; copy byte-identical, generated types refreshed.
- [x] Redeploy whatsapp-auth and telegram-notify without source changes.
- [ ] Store WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN and WHATSAPP_BUSINESS_NUMBER through the secure form; waiting for owner-provided values.

# Migration marks before deploy (docs/deploy.md, «Сверка миграций»)

- [x] Apply `supabase/migrations/20261129223000_cc_migration_marks.sql` verbatim (any record name, e.g. the next `00NN_cc_migration_marks`); check `select public.cc_migration_marks()` returns `{20261129223000_cc_migration_marks}`.
- [x] Then add the repository secret `SUPABASE_SERVICE_ROLE_KEY` (Supabase → Project Settings → API Keys → secret key; GitHub → Settings → Secrets and variables → Actions). Set on 2026-12-06: since then Deploy checks the marks and stops when one is missing.
- [x] Re-run Actions → Deploy → Run workflow: the step «Migrations applied in production» is green and the summary says every marked migration is applied.
- [ ] From now on: apply a PR's migration before merging it (or re-run Deploy after applying); each new migration ends with its own mark.

# Dependabot (docs/deploy.md, «Обновления зависимостей»)

- [ ] After the merge: GitHub → Insights → Dependency graph → Dependabot lists four entries (bun `/`, npm `/e2e`, npm `/scripts/gen-types`, github-actions `/`) with no configuration error.
- [ ] Merge a Dependabot pull request only when «Checks» is green; the build chain (`@tanstack/react-router`, `@tanstack/react-start`, `@tanstack/router-plugin`, `vite`, `nitro`, `rolldown`) is updated by hand, together.

# Background workers on a schedule (docs/deploy.md, «Функции Supabase», «Расписание»)

- [x] Apply `supabase/migrations/20261129180000_cc_worker_schedule.sql` verbatim in the SQL editor (needs `pg_cron` and `pg_net`, both installed). It fixes `function_url` (the old project `kjerylrrcryvcqzlcpac` → `uetrlqujkjnmpfklrlwm`, only where the old address is; an empty `telegram_settings.function_url` gets `telegram-notify`), adds `booking_emails_kick()`, `telegram_notify_kick()`, `esim_worker_kick()`, three pg_cron jobs and `contest_email_settings.last_run_at`.
- [x] Check the jobs: `/admin/health` → «Задания pg_cron» lists `booking-emails-kick`, `telegram-notify-kick`, `esim-worker-kick` at `* * * * *` next to `contest-emails`, `contests-advance-stages`, `telegram-trip-reminders`, `trash-daily` (docs/health.md).
- [x] Check the addresses: `select 'contest' t, function_url from contest_email_settings union all select 'esim', function_url from esim_settings union all select 'booking', function_url from booking_email_settings union all select 'telegram', function_url from telegram_settings;` — every one starts with `https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/`.
- [x] After a few minutes: `/admin/health` → «Задания pg_cron» — the new jobs' last run is `succeeded`. With nothing queued they send nothing; `select public.booking_emails_kick();` answers `idle`.
- [ ] Optional end-to-end check with the site closed: a test booking queues an email; within 1–2 minutes `/admin/health` → card «Письма о заявках» shows nothing waiting and «Воркер запускался: только что».
- [ ] The edge functions deploy themselves on merge (`contest-emails` now marks `last_run_at`; until the migration is applied it skips the mark).

# Business funnel /admin/funnel (docs/funnel.md)

- [ ] Apply `supabase/migrations/20261129200000_cc_admin_funnel.sql` verbatim (one function `admin_funnel`, reads only); merge to `main` (autodeploy, docs/deploy.md). Until it is applied the «Воронка» page shows «Не удалось загрузить данные.»; the rest of the admin panel works.
- [ ] Check as an admin: `/admin/funnel` → 12 weeks → the numbers are there; `select * from admin_funnel(current_date - 27, current_date, 'total')` in the SQL editor answers `admin_only` (the editor is not an admin) — that is expected.

# System health dashboard /admin/health (docs/health.md)

- [x] Apply `supabase/migrations/20261130140000_cc_admin_health.sql` verbatim **after** `20261130120000_cc_ops_alerts.sql` (R3: it adds `failed_at` to the queues, which `admin_health` reads). One function `admin_health`, reads only; it ends with its mark `20261130140000_cc_admin_health`, so Deploy waits for it (docs/deploy.md, «Сверка миграций»). Until it is applied the page says «Пульт ещё не подключён к базе»; the rest of the admin panel works.
- [ ] Check as an admin: `/admin/health` — the cards of the seven queues and four workers are coloured, «Задания pg_cron» lists the jobs (production has pg_cron, `ops-check` among them), «Оповещения» lists the rows of `ops_alert_state`, «Версия сайта» shows the same commit for the tab and the server. `select public.admin_health()` in the SQL editor answers `admin_only` (the editor is not an admin) — that is expected.
- [ ] `telegram-notify` deploys itself on merge: the alerts' button is now «Открыть пульт» → `/admin/health`.

# Error log (docs/errors.md)

- [x] Apply `supabase/migrations/20261129210000_cc_app_errors.sql` verbatim (table `app_errors`, `report_client_error`, `report_server_error`, `app_errors_purge`, pg_cron job `app-errors-purge`). Check: `select jobname, schedule from cron.job where jobname = 'app-errors-purge';`. Until it is applied the browser's reports fail silently and nothing else changes.
- [ ] Cloudflare → Workers → `tourricon` → Settings → Variables and Secrets: add the secret `SUPABASE_SERVICE_ROLE_KEY` (Supabase → Project Settings → API keys, the secret key). Without it server-side (SSR) errors are not written; browser errors are.
- [ ] Check in the SQL editor: `select public.report_client_error('check', 'Error: check', null, '/check?token=x', 'manual', 'ru', null); select path, release from app_errors where fingerprint = 'check';` gives `/check`, `manual`; then `delete from app_errors where fingerprint = 'check';`. After the next deploy new rows carry the commit's first 7 characters in `release`.

# Reminders about unanswered requests (docs/booking-emails.md, «Напоминания»)

- [x] Apply `supabase/migrations/20261129220000_cc_booking_nudges.sql` verbatim. It creates the pg_cron job `booking-nudges` (every hour at :05 UTC) where pg_cron is installed: check with `select jobname, schedule from cron.job where jobname = 'booking-nudges'`.
- [ ] Redeploy `telegram-notify` and `booking-emails` (both render `booking_reminder` now). Either order is safe: the new functions fall back to the old claim on a database without the migration, and an older function never takes the reminders, which wait in the queues.
- [x] Apply after `20261129180000_cc_worker_schedule.sql` (R1): its every-minute jobs `telegram-notify-kick` and `booking-emails-kick` send the queued reminders.
- [ ] Check after an hour: `select rule, count(*) from public.booking_nudge_log group by 1`; `select kind, status, last_error from public.telegram_notifications where kind = 'booking_reminder' order by created_at desc limit 20`.

# Smoke test and rollback after a deploy (docs/deploy.md, «Smoke-тест и откат»)

- [ ] After the merge: GitHub → Actions → Deploy, the run of the merge commit — the «Smoke test» step is green and its Summary lists the checks, `/api/health` with the commit's release; `curl -s https://tourricon.com/api/health` → `{"release":"<7 characters of the commit>",…,"db":"ok"}`.
- [ ] Optional, once: check the rollback on purpose — not on the live site; locally, `node scripts/smoke.mjs` against a build with a broken page fails (docs/deploy.md). The «Roll back» step uses the same `CLOUDFLARE_API_TOKEN` as the deploy (Workers Scripts: Edit is enough); if the first real rollback fails for lack of rights, roll back by hand (docs/deploy.md) and widen the token.

# Nightly WebKit (docs/deploy.md, «WebKit по ночам»)

- [ ] After the merge: GitHub → Actions → «Nightly WebKit» → Run workflow on `main` once; both parts «WebKit (1/2)» and «WebKit (2/2)» should be green. The schedule (03:17 Bishkek) runs only from the default branch, so the first nightly run comes after the merge.
- [ ] GitHub → Settings → Notifications → Actions: keep email for failed workflows on, so a red nightly run reaches the owner.

# Alerts to the administrators in Telegram (docs/errors.md, «Оповещения админам»)

- [x] Apply `supabase/migrations/20261130120000_cc_ops_alerts.sql` verbatim, after `20261129180000_cc_worker_schedule.sql` (R1) and `20261129210000_cc_app_errors.sql` (R2). It adds the kind `ops_alert`, `telegram_accounts.notify_ops`, `failed_at` with a trigger on the seven queues, `ops_alert_state`, `ops_check()` and the pg_cron job `ops-check` (\*/5). Check: `select jobname, schedule from cron.job where jobname = 'ops-check';`.
- [ ] `telegram-notify` deploys itself on merge and renders `ops_alert`; until then the alerts wait in the queue (an older function does not claim the kind).
- [ ] Each administrator: link Telegram and connect the bot (profile → «Telegram»); «Сбои сайта в Telegram» is on by default.
- [ ] Check once: `select public.ops_check();` answers `{"items": [], "sent": 0}` on a healthy site. Optional end-to-end: `insert into public.esim_emails (dedupe_key, kind, to_email, created_at) values ('ops-check-test', 'admin_errors', 'nobody@tourricon.com', now() - interval '20 minutes');` then within 5 minutes Telegram brings «Очередь «Письма eSIM» стоит» — delete that row at once (`delete from public.esim_emails where dedupe_key = 'ops-check-test';`, before the eSIM worker sends it), and within 5 more minutes «✅ Tourricon: восстановлено». `select * from ops_alert_state;` shows the rule.

# Staged rollout of features (docs/flags.md)

- [x] Applied `supabase/migrations/20261129221000_cc_flag_rollout.sql` verbatim in the SQL editor (30.11.2026; then still named `20261129200000_…`/`20261129220000_…`, renamed since for a unique timestamp before the migration marks — same text, no mark needed). Checked: 10 rows in `site_flags`; the six new flags `audience = off`; the four switches `audience = all` with their `is_on` as before (shop on, shop_rent, investors_link and agents_credit off).
- [ ] Merge to `main` (autodeploy, docs/deploy.md). From then on every page sets the cookie `tourricon_bucket` (0–99, a year) for a visitor who has none.
- [ ] Check: `/admin` → «Выключатели сайта» → «Новые функции: выкатка по частям» lists six flags, all «Выключена»; `/admin/log` shows a «site.flag» entry after a change. Nothing to switch on yet: each flag waits for its task (G1, G2, O1–O3, M2).

# User risk card (docs/moderators.md, «Карточка пользователя»)

- [x] Apply `supabase/migrations/20261201120000_cc_staff_user_card.sql` verbatim. One read-only function `staff_user_card`; it ends with its mark `20261201120000_cc_staff_user_card`, so Deploy waits for it (docs/deploy.md, «Сверка миграций»). It reuses `_organizer_response_stats()` of `20261129220000_cc_booking_nudges.sql` (A3): apply that one first.
- [ ] Check as a moderator or admin: `/admin/users` → click a row → the side panel «Карточка пользователя»; `/admin/chat` → «Жалобы» → «Карточка» opens the reported person's card. `select public.staff_user_card('<uuid>')` in the SQL editor answers `moderator_only` (the editor is not a moderator) — that is expected.
- [ ] After O1: its migration adds the no-shows (`booking_attendance`) to `staff_user_card`; until then the card has no such line.

# Moderation queue: «взять в работу» (docs/moderators.md, «Кто проверяет тур»)

- [x] Apply `supabase/migrations/20261201130000_cc_tour_review_claims.sql` verbatim. It adds `tours.review_claimed_by` and `review_claimed_at`, `staff_claim_tour_review`, `staff_release_tour_review`, the trigger `tours_zz_review_claim` and recreates `admin_list_tours` with the claim columns. Deploy waits for its mark («Сверка миграций»). Check: `select count(*) from public.tours where review_claimed_by is not null;` → 0.
- [ ] After the deploy: two staff accounts — one opens a tour from `/admin/moderation`, the other sees «Проверяет <имя> · N мин» in the queue and «Тур проверяет …» on the tour; publishing it asks first.

# Comparing versions of a tour (docs/moderators.md, «Что изменилось»)

- [x] Apply `supabase/migrations/20261201140000_cc_tour_review_snapshots.sql` verbatim, after `20261201130000_cc_tour_review_claims.sql`. It adds `tour_review_snapshots`, the triggers `tours_review_snapshot` and `tour_moderation_edits_review_snapshot`, `staff_tour_diff` and writes the first snapshot of every published or hidden tour that waits for no check. Deploy waits for its mark. Check: `select count(*) from public.tour_review_snapshots;` ≈ the number of such tours.
- [ ] Switch on for the staff: `/admin` → «Выключатели сайта» → «Новые функции» → «Сравнение версий тура на модерации» → «Сотрудникам». Then a tour that an organizer edited after publishing shows «Что изменилось» on `/admin/moderation/<id>`. Tours edited before the migration have no snapshot: «Сравнение появится после следующей публикации».

# Reasons a tour is rejected and the organizer's notifications (docs/moderators.md, «Причины отказа»)

- [x] Apply `supabase/migrations/20261201100000_cc_tour_rejection.sql` verbatim (it ends with its mark in `cc_migration_marks`; Deploy waits for it). Check: `select public._tour_rejection_codes()` lists 12 codes; `select tgname from pg_trigger where tgname in ('tours_moderation_notify', 'tours_rejection_codes_clear')` gives both.
- [ ] Redeploy `telegram-notify` and `booking-emails` (both render `tour_published` and `tour_rejected` now). Either order is safe: the new functions fall back to the old claims on a database without the migration, and an older function never takes the new kinds, which wait in the queues.
- [ ] Check after the next moderation: `select kind, status, last_error from public.telegram_notifications where kind in ('tour_published', 'tour_rejected') order by created_at desc limit 20` and the same in `booking_emails`.
- [ ] Have a native speaker proofread the Kyrgyz texts: `tourEditor.rejection` in `src/i18n/ky.ts`, the `ky` titles in `supabase/functions/_shared/tour-rejection.ts`, the `ky` texts of `tour_published` / `tour_rejected` in `supabase/functions/telegram-notify/templates.ts` and `supabase/functions/booking-emails/templates.ts`, the two new codes in `KY_DB_ERRORS` (`src/i18n/errors.ts`).

# Reply templates in the booking chat (docs/booking-chat.md, «Шаблоны ответов»; plan O3)

- [ ] Apply `supabase/migrations/20261201180000_cc_reply_templates.sql` verbatim before merging (it ends with its mark; Deploy waits for it). It only adds: `organizer_reply_templates`, `organizer_reply_template_starts`, `my_reply_templates`, `start_reply_templates`, `save_reply_template`, `delete_reply_template`, `reorder_reply_templates`. Check: `select count(*) from public.organizer_reply_templates;` → 0.
- [ ] Merge to `main` (autodeploy). The flag `reply_templates` stays off: nothing changes for anyone.
- [ ] Switch on for the staff: `/admin` → «Выключатели сайта» → «Новые функции» → «Шаблоны быстрых ответов» → «Сотрудникам». Check with a staff account that is also an organizer: a booking's chat → «Шаблоны» → a template goes into the input with the traveller's name; `/organizer/templates` saves a change. Then «Всем» (organizers only see it: the button is in their chat).
- [ ] Have a native speaker proofread the Kyrgyz starter set: `replyTemplates.starter` in `src/i18n/ky.ts`.

# Health audit 2026-12-01: HA-0041 … HA-0047 (docs/errors.md, «Лимиты»; docs/deploy.md, «Сверка миграций»)

- [ ] Apply, in this order and verbatim, before merging the pull request (each ends with its mark):
  1. `supabase/migrations/20261201160000_cc_app_errors_limits.sql` — `app_errors.sender`, `_app_error_sender`, the new `_app_error_write` and `app_errors_purge`. Check: `select public._app_error_sender();` → `unknown` in the SQL editor.
  2. `supabase/migrations/20261201161000_cc_ops_noise.sql` — `_telegram_recipient_gone`, the new `ops_check` and `admin_health`. Check: `select public.ops_check();` answers as before on a healthy site.
  3. `supabase/migrations/20261201162000_cc_shop_restore_owner.sql` — `staff_delete_shop`, `trash_restore`; notes `blocked_off` and `had_owner` on the shops already in the trash.
  4. `supabase/migrations/20261201163000_cc_booking_nudges_active.sql` — `_booking_remind`, `booking_nudges`.
- [ ] Check once after the first guest error in production that Cloudflare's address reaches the database: `select count(*) filter (where sender = 'unknown') as unknown, count(*) as guests from public.app_errors where source = 'client' and user_id is null and sender is not null;` — `unknown` should be 0. If it is not, the header has another name there: tell the developers (the per-address limit then counts all guests as one sender; the limits of the server and of signed-in users do not depend on it).
- [ ] Owner's decision (HA-0043): what Deploy does if the secret `SUPABASE_SERVICE_ROLE_KEY` is ever removed — `MIGRATIONS_WITHOUT_KEY: skip` (set now: a warning, the site goes out unchecked) or `stop` (the site stays on its previous version until the secret is back). The secret is there and the check works («Migration marks before deploy» above), so today the choice changes nothing.

# Tour statistics for organizers (docs/funnel.md, «Аналитика тура для организатора»)

- [ ] Apply `supabase/migrations/20261201170000_cc_organizer_analytics.sql` verbatim. Read-only functions `my_tour_stats`, `my_tour_stats_daily` and the helper `_tour_stats_from`; it reuses `_organizer_response_stats()` of `20261129220000_cc_booking_nudges.sql` (A3) — apply that one first. Deploy waits for its mark `20261201170000_cc_organizer_analytics` («Сверка миграций»). Check: `select proname from pg_proc where proname in ('my_tour_stats', 'my_tour_stats_daily');` gives both.
- [ ] Switch on for the staff: `/admin` → «Выключатели сайта» → «Новые функции» → «Аналитика тура для организатора» → «Сотрудникам», and look at an organizer's cabinet as a staff member who is an organizer too (the card «Просмотры и заявки за 30 дней» on `/organizer`, «Статистика» in «Мои туры»). Then «Части посетителей» 10 % → «Всем».
- [ ] Have a native speaker proofread the Kyrgyz text of the new error code `stats_invalid_period` in `KY_DB_ERRORS` (`src/i18n/errors.ts`).

# Participants of a departure (docs/departures.md, «Участники выезда»)

- [x] Applied in production as `20261201170000_cc_departure_participants.sql` (2026-12-01).
- [x] Renamed to `20261201180000_cc_departure_participants.sql` (O2, #243, merged first with `20261201170000`) and applied again under that name (2026-12-01).
- [x] Renamed once more, to `supabase/migrations/20261201190000_cc_departure_participants.sql`: O3 (#246) merged with `20261201180000_cc_reply_templates.sql`, and «Checks» wants a new migration named after the last merged one. Deploy now waits for the mark `20261201190000_cc_departure_participants`. Apply this file once more, verbatim, before merging — safe to apply again (`create table if not exists`, `create or replace`, the mark `on conflict do nothing`), it changes nothing else. Check: `select name from public.cc_migration_marks where name like '%cc_departure_participants';` gives three names (the older ones are harmless: Deploy looks only for missing marks). Applied under this name (2026-12-01); merged in #244.
- [x] Switch on `/admin` → «Выключатели сайта» → «Новые функции» → «Список участников выезда»: organizers are not staff, so start with «Части посетителей» (e.g. 10 %), then «Всем». Check with an organizer's account: «Мои туры» → «Выезды» → «Участники».
- [ ] Have a native speaker proofread the three new Kyrgyz error texts `attendance_*` in `KY_DB_ERRORS` (`src/i18n/errors.ts`).

# Weather and season on the tour page (docs/weather.md; plan G1)

- [ ] Apply `supabase/migrations/20261202100000_cc_weather_season.sql` verbatim before merging (it ends with its mark `20261202100000_cc_weather_season`; Deploy waits for it). It adds `locations.lat`, `lng`, `altitude` with the range check, `tours.season_months`, the functions `admin_set_location_point` and `set_tour_season`, and fills the coordinates of the places whose slug matches the ram's seven points. Check: `select slug, lat, lng, altitude from public.locations where lat is not null order by slug;` — Сон-Куль, Иссык-Куль, Ала-Арча, Каракол, Арсланбоб, Таш-Рабат, Бишкек if they are in the catalogue under the usual slugs.
- [ ] `/admin/references` → «Локации» → tick «Без координат»: give the places tours go to their coordinates (a right click in Google Maps copies «41.83, 75.13»; paste it into «Широта»). A place the migration missed because of another slug is in this list too.
- [ ] Merge to `main` (autodeploy). The flag `weather_widget` stays off: nothing changes for visitors.
- [ ] Switch on for the staff: `/admin` → «Выключатели сайта» → «Новые функции» → «Погода и сезон на странице тура» → «Сотрудникам». Open a tour whose place has coordinates (and one whose places do not: the season only) — on the site and inside Telegram. Then «Части посетителей» 10 % → «Всем».
- [ ] Have a native speaker proofread the Kyrgyz texts: `tourPage.weather` and `tourEditor.season` in `src/i18n/ky.ts`, `tourEditor.errors.invalid_season`, and `tour_invalid_season` in `KY_DB_ERRORS` (`src/i18n/errors.ts`).

# Browser notifications, part 1: database and push-notify (docs/push.md, G2)

- [ ] Apply `supabase/migrations/20261202110000_cc_web_push.sql` verbatim before merging (it ends with its mark `20261202110000_cc_web_push`). It adds `profiles.push_*`, the tables `push_settings`, `push_subscriptions`, `push_notifications`, the functions and triggers, and the pg_cron jobs `push-notify-kick` and `push-trip-reminders`. Check: `select jobname from cron.job where jobname like 'push-%';` gives both.
- [ ] Create the VAPID keys once (docs/push.md, «Ключи»): `npx web-push generate-vapid-keys`. Supabase → Edge Functions → Secrets: `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`; `VAPID_SUBJECT` is optional (default `mailto:support@tourricon.com`). The public key also goes to `.env` as `VITE_VAPID_PUBLIC_KEY` (needed by part 2, the interface). Never commit the private key.
- [ ] After the merge the function `push-notify` is deployed by «Deploy functions» (all functions). Check: `curl -X POST https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/push-notify -H "x-cron-secret: <select cron_secret from push_settings>"` → `{"sent":0,…}` (or `{"skipped":"no VAPID keys"}` before the secrets).
- [ ] Owner's decision: add a line about browser notifications to the privacy policy (what is kept: the push service's address of the browser, its keys, the browser's name; removed with the account or when switched off).
- [ ] The flag `web_push` stays «Никому» until part 2 (the service worker and the settings) is merged.
- [ ] Have a native speaker proofread the Kyrgyz texts: `ky` in `supabase/functions/push-notify/templates.ts` and the three `push_*` errors in `KY_DB_ERRORS` (`src/i18n/errors.ts`).

# Browser notifications, part 2: service worker and interface (docs/push.md, «Интерфейс», «Включение»)

- [ ] Part 1 is merged and its migration applied; `VITE_VAPID_PUBLIC_KEY` is in `.env` (the same public key as the function secret `VAPID_PUBLIC_KEY`). Without it the site says «Этот браузер не умеет показывать уведомления сайтов».
- [ ] Before merging: run «Nightly WebKit» on the branch (GitHub → Actions → Nightly WebKit → Run workflow): `push-subscribe.spec.ts` is in `e2e/webkit-specs.txt`.
- [ ] After the deploy, switch on `/admin` → «Выключатели сайта» → «Новые функции» → «Push-уведомления» → «Сотрудникам» and check on your own devices: Android Chrome, a computer, an iPhone with the site added to the home screen («Профиль» → «Настройки» → «Уведомления на этом устройстве» → on → «Проверить»; then a test booking and its acceptance). Then «Части посетителей» 10 % → «Всем».
- [ ] Have a native speaker proofread the Kyrgyz texts: `push` in `src/i18n/ky.ts`.
- [ ] Later, a separate task: notifications in the Android app (notification delegation in the TWA, `enableNotifications`, docs/android-app.md).

# iOS app, step 2: the native «В походе» tab (docs/ios-native-plan.md, «Раздел „В походе“»)

- [x] Builds in Xcode 26.6 for the iPhone 17 simulator and the unit tests pass there (272 tests in 22 suites, three of them the suites of `ios/TourriconTests/Hike/`). A build pointed at the Supabase test project (`tourricon-ios-test`, two sample articles) starts in the simulator; the tab itself was not looked at.
- [ ] In the simulator: one launch online, then airplane mode — the tab, an article, the saved tours and the nearest trip open; a meeting time entered for a confirmed booking leaves a pending `hike:<booking>:2h` reminder.
- [ ] On an iPhone: the reminder rings without a network; VoiceOver and the largest text size on the tab and in an article; the call button of the emergency block (the simulator cannot call).
- [ ] Owner: confirm the rescue number and the words of the emergency block (`emergency.…` in `ios/Tourricon/{ru,en,ky}.lproj/Hike.strings`, now `112`).
- [ ] Owner: publish the first articles in `/admin/hike-guides`; until then the tab says «Статьи скоро появятся».
- [ ] Have a native speaker proofread `ios/Tourricon/ky.lproj/Hike.strings`.
- [ ] Separate small pull request to `App/` and `ios/Config/Info.plist`: background refresh, and wiping the tab's personal data at sign-out even when the tab was not opened in that launch.
- [ ] Separate server work, the owner's decision: a meeting time on a tour or a departure, so that the time comes from the organizer and not from the traveller's own note.

# iOS app, step 1: the native Tours section (docs/ios-native-plan.md, «Раздел «Туры»»)

- [x] Builds in Xcode 26.6 for the iPhone 17 simulator and the unit tests pass there (50 tests in 7 suites, four of them the Tours suites of `ios/TourriconTests/ToursTests.swift`). The catalogue was seen in the simulator as a guest on a separate Supabase test project (`tourricon-ios-test`), the first screen only.
- [ ] In the simulator, by hand: the catalogue as a guest (search, chips, filters, paging, pull to refresh), a tour's page, «Сохранить» and the saved tour in airplane mode, a booking request against the local backend (never production), «Мои заявки» with cancel.
- [ ] On an iPhone: the same, plus a `https://tourricon.com/tours/<slug>` link opening the native page.
- [x] Owner's decision: «Сохранить» and 👍 stay separate — saving only keeps the tour on the phone and needs no sign-in; 👍 is its own button on the tour page.
- [ ] Have a native speaker proofread the app's own Kyrgyz texts: the `app.…` keys in `ios/Tourricon/ky.lproj/Tours.strings`.
- [ ] A small separate pull request to `App/Routes.swift` and «Профиль»: a route for the «Мои заявки» list (now it opens from the ticket icon in the catalogue; «Профиль» still opens the site's page).
- [ ] Not in the app yet: weather on the tour page (needs the site-flags logic in `Core/`), the filters of trips abroad, the order «Сначала популярные», analytics events (the skeleton has no hook), the booking chat as a native screen.

# iOS app, step 3: chats and notifications (docs/ios-app.md «Раздел „Чаты“»)

Three stacked pull requests: the server part (migration `20261218140000_cc_app_chats`), the shared pieces in `App/` and `Core/`, the section in `Features/Chats`.

- [x] The server part: SQL tests, generated types, lint, format and build pass.
- [ ] Apply the migration to production before the server pull request is merged.
- [x] Builds in Xcode 26.6 for the iPhone 17 simulator; the unit tests pass (46 tests in 7 suites). Nine Swift 6 warnings remain in the section: a `.shared` default argument of a main-actor function.
- [ ] In the simulator against a local or test backend: two accounts chat; a message written offline arrives once after the network returns; a refused message can be retried or deleted; the feed opens the right screens; the settings switches survive a restart; Dynamic Type and VoiceOver.
- [ ] Owner: the APNs key and Team ID (docs/push.md), then on a real iPhone: the permission card after the first message, a notification arrives, a tap opens its chat, the badge, the trip reminders.
- [ ] Have a native speaker proofread `ios/Tourricon/ky.lproj/Chats.strings`.
- [ ] Later: photos in friend chats; «Собрать поездку» from a friend chat; a reminder two hours before the meeting (the database keeps no meeting time).

# iOS app, step 4: the native «Батл» tab (docs/ios-battle.md)

- [x] Builds in Xcode 26.6 for the iPhone 17 Pro simulator without warnings in our code; the unit tests pass there (48 tests, 29 of them new: the claim form and the offline claim queue).
- [x] In the simulator as a guest (read-only against production, with the owner's consent): the battle home, the contest list and a contest page open and show live data; the dark title and the pale primary button seen there are fixed.
- [ ] In the simulator, signed in: the battle home, XP, joining, contests (gallery scroll, entry, like, comment, report, submit from the gallery), «Мои отметки»; a claim with the simulator's sample photo in airplane mode and its delivery after reconnecting — against the local backend the skeleton documents, never production.
- [ ] On a real iPhone: the camera, GPS with accuracy and altitude, the denied-permission paths, Dynamic Type and VoiceOver.
- [ ] Separate small pull request: `NSLocationWhenInUseUsageDescription` in `ios/Config/Info.plist` and the three `InfoPlist.strings`. Until then a hike is checked in without coordinates.
- [ ] Separate small pull request to `App/`: the status bar stays dark over the tab's dark screens (the app's colour scheme is set there).
- [ ] Separate small pull request to `App/`: register the claim queue at app start (`ClaimQueue.register(in:)`), so saved claims are sent after a relaunch without opening the tab.
- [ ] Proposal, separate migrations: fields for the capture accuracy and a «captured in app» mark on a claim photo (now packed into `exif.camera`); a function with one's own XP ledger.
- [ ] Have a native speaker proofread the Kyrgyz texts written for the app in `ky.lproj/Battle.strings`.

# iOS app, step 0: the native skeleton (docs/ios-native-plan.md, docs/ios-app.md «Версия 1.1.0»)

- [x] Builds in Xcode 26.6 for the iPhone 17 simulator; the unit tests pass (19 tests: outbox queue, route parser, navigator); the app starts with five tabs on the glass tab bar and the catalog in «Туры».
- [ ] In the simulator, by hand: the other four tabs; «Профиль» as a guest and signed in; an iOS 17 or 18 simulator (the look without Liquid Glass).
- [x] The site's side: `bun run build`, `bun run lint`, `bun run format:check` pass; `e2e/ios-app.spec.ts` (9 tests) and the neighbouring specs (`app-shell`, `app-mode`, `auth-bar`, `profile-hub`, `telegram-miniapp`, 48 tests) pass in Chromium.
- [ ] Before merging into `main`: run «Nightly WebKit» on the branch (GitHub → Actions → Nightly WebKit → Run workflow) — the WebKit run is the only site check still missing.
- [ ] After the site's side is deployed: sign in in the app (email, Google, Telegram, WhatsApp) and see the same account on the pages; «Выйти» in «Профиль» and in the site's «Настройки» signs out both. Until the deploy the app and its pages sign in separately.
- [ ] On a real iPhone: all of the above (needs the Team ID, see the stage below).
- [ ] Then the sections 1–5 of the plan can start in parallel («Как добавить экран» in docs/ios-native-plan.md).

# iOS app, step 5: the organizer's cabinet (docs/ios-organizer.md)

- [ ] Part 1 (overview, bookings, my tours, departures, participants) builds and its unit tests pass on the Mac (Xcode 26.6, iPhone 17 simulator: 57 tests in 5 suites). No screen was opened in the simulator or on an iPhone: sign in as an organizer of the test backend and walk the five checks of docs/ios-organizer.md, «Как проверить на Mac».
- [ ] Have a native speaker proofread `ios/Tourricon/ky.lproj/Organizer.strings`.
- [ ] Core: a route for a booking's chat in `App/Routes.swift` (a separate small pull request); until then «Написать» opens `/organizer/bookings?chat=<id>` as a page of the site.
- [ ] Owner's decision: «Написать всем» to the participants of a departure — the server has no such function (a new migration).
- [ ] Part 2 (the tour editor: six steps, the wizard and the tabs, autosave, photos through the outbox, templates and «Копия», the pre-moderation checklist) is written with unit tests for step validation and the autosave state machine; it builds on the Mac and the tests pass (114 tests in 7 suites). Not opened in the simulator or on an iPhone yet: walk checks 6–9 of docs/ios-organizer.md against the test backend. Four Swift 6 warnings (a main-actor singleton as a default argument) are to be removed before the project moves to the Swift 6 language mode.
- [ ] Tour editor, left on the site: a trip abroad («Вокруг света», `WorldFields.tsx`), a moderator's edit, the tour's translations, the ram's tips, the preview card. A camera button needs `NSCameraUsageDescription` in the app's settings (outside the section's folder: a separate small pull request).
- [ ] Core: register the outbox handler `organizer.tour.photo` at app start (now it is registered when the cabinet opens, so a photo that waited through a restart goes only after the organizer opens the cabinet).
- [ ] `ios/Tourricon/Features/Organizer/TourTemplatesData.swift` is generated from `src/lib/tourTemplates.ts`: bring it up to date when the site's templates change.
- [ ] Part 3 (reviews with replies, reply templates, the organizer's profile with its translations and logo, tour statistics with charts) is written with unit tests for its rules; it builds on the Mac and the tests pass (146 tests in 8 suites). Not opened in the simulator or on an iPhone yet: walk checks 10–13 of docs/ios-organizer.md against the test backend. Its English and Kyrgyz texts for the reviews, templates and statistics pages are new translations (the site has these pages in Russian only): have them proofread.
- [ ] Part 3, left on the site: the Telegram and WhatsApp notification blocks of the profile page, inserting a template into a booking's chat, the organizer's messages. The logo is not cropped by hand as on the site.
- [ ] Owner's decision: a database function for saving the organizer's profile — the site and the app update the `organizer_profiles` row under the row rules, there is no function to call.

# iOS app, stage 1: the shell (docs/ios-app.md)

- [ ] The app builds and runs in the simulator (Xcode 26.6, iPhone 17): the home page, `/login`, «Нет соединения». Still to check by hand, in the simulator or on an iPhone (docs/ios-app.md, «Сборка на Mac»): the keyboard, the back swipe, an outside link in Safari, sign-in with Telegram and WhatsApp, a photo upload.
- [ ] Owner: write the Team ID into `public/.well-known/apple-app-site-association` (the word `TEAMID`, twice) and into `ios/Config/Local.xcconfig` on the Mac (not in the repository). Until the file with the real Team ID is on tourricon.com, sign-in with Google and links into the app do not work in the app.
- [ ] After that deploy: `https://app-site-association.cdn-apple.com/a/v1/tourricon.com` shows the file (Apple keeps its copy for up to a day), then on an iPhone: «Войти через Google» in the app, and a `https://tourricon.com/tours` link from Notes opens the app.
- [ ] Before merging: run «Nightly WebKit» on the branch (`ios-app.spec.ts` is in `e2e/webkit-specs.txt`) once GitHub Actions run again.
- [ ] After «Проверки по стоимости» (pull request 278) is merged: add the rule for `ios/**` to `e2e/impact.json` and its test to `e2e/support/impact.test.mjs` — neither file is in `main` yet.
- [ ] Next stages, in this order (docs/ios-app.md, «Следующие этапы»): «Вход через Apple»; notifications through APNs (a new migration); the App Store listing; the owner's decision about eSIM in the iOS app.

# Sign in with Apple, server side (docs/apple-sign-in.md; iOS plan, work «С3»)

Owner's decision (2026-12-18): the button is in the iOS app only; the site gets none for now.

- [ ] Apply `supabase/migrations/20261218120000_cc_apple_sign_in.sql` verbatim before merging (it ends with its mark `20261218120000_cc_apple_sign_in`; Deploy waits for it). It adds `set_my_name_once()`, the tables `apple_settings`, `apple_tokens`, `apple_token_revocations` (service role only), the trigger `apple_tokens_forget` and the pg_cron job `apple-revoke-kick` (every 5 minutes).
- [ ] Before merging: run «Nightly WebKit» on the branch (GitHub → Actions → Nightly WebKit → Run workflow): `apple.spec.ts` is in `e2e/webkit-specs.txt` and has run in Chromium only.
- [ ] Apple, docs/apple-sign-in.md, steps 1–2: tick «Sign in with Apple» for the App ID `com.tourricon.app`; create a key with «Sign in with Apple» and keep the `.p8` file, its Key ID and the Team ID out of the repository and the chat.
- [ ] Supabase, step 4: Authentication → Sign In / Providers → Apple → enable, «Client IDs» `com.tourricon.app`, the secret key empty; Edge Functions → Secrets: `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`. Set the secrets before the app is released: an account that signed in earlier has no token to revoke until its next sign-in.
- [ ] After the merge «Deploy functions» deploys `apple-auth`. Check: `POST …/functions/v1/apple-auth/revoke` with `x-cron-secret` from `apple_settings` → `{"revoked":0,"failed":0,"skipped":null}`.
- [ ] Apple, step 5: register the sender of Tourricon's emails (the domain and the address of `EMAIL_FROM`, and Supabase Auth's sender if it differs) in «Sign in with Apple for Email Communication» — without it nothing reaches a hidden address.
- [ ] The iOS skeleton (`ios/Tourricon/Core/Backend`) adds the button and follows docs/apple-sign-in.md, «Как работает вход в приложении»: `signInWithIdToken`, `set_my_name_once`, `apple-auth/store`.
- [ ] Not verified without the owner's Apple account — check on an iPhone, step 6: a real sign-in, the token in `apple_tokens`, the revocation after deleting the account, a booking email through a hidden address.
- [ ] Owner's decision before the App Store submission: the line about Apple in the privacy policy (a draft is in docs/apple-sign-in.md, step 7).
- [ ] Have a native speaker proofread the Kyrgyz texts: `emailRelayHint` and the line about sign-in methods in `deleteAccount.deleted` (`src/i18n/ky.ts`).
- [ ] Later, if wanted: the button on the site (docs/apple-sign-in.md, «Если позже понадобится кнопка на сайте») — a Services ID, a secret renewed every six months, a site switch.

# Hike guide articles for the iOS app (docs/hike-guides.md; docs/ios-native-plan.md, work «С1»)

- [ ] Before merging: pull `main`; if another migration was merged meanwhile, rename `20261217120000_cc_hike_guides.sql` after it (and its mark in the last line, and the name in `supabase/tests/cc_hike_guides_test.sql`, `cc_grants_test.sql`, docs/hike-guides.md), copy any new key into its `site_flags_key_check` list, and generate the types again with `scripts/gen-types.sh`.
- [ ] Apply `supabase/migrations/20261217120000_cc_hike_guides.sql` verbatim before merging (it ends with its mark `20261217120000_cc_hike_guides`; Deploy waits for it). It adds the table `hike_guides` with four hidden drafts, `get_hike_guides` for everyone, the `admin_…hike_guide…` functions, the flag `hike_guides` (off), and one more branch in `site_media_in_use`.
- [ ] Merge to `main` (autodeploy). Nothing changes for visitors: the drafts are hidden and `/guides` is closed by its flag.
- [ ] Write the articles in `/admin` → «Контент сайта» → «Статьи „В походе“»: replace the four drafts (their titles start with «ЧЕРНОВИК:») and add the rest — clothing, gear, what to do when lost, altitude sickness, first aid, tips.
- [ ] Have a mountain guide, a rescuer or a doctor check every «Безопасность» and «Здоровье» article; put their name into «Кто проверил текст» — without it such an article cannot be published.
- [ ] Translate the articles into English and Kyrgyz (the language switch above the blocks → «Скопировать блоки с русского»), or leave them Russian: the app and the site then show the Russian text.
- [ ] Publish the checked articles (the switch «Опубликована»). From then on the app can download them.
- [ ] Optional, the site page: `/admin` → «Система» → «Выключатели и функции» → «Страница „В походе“ на сайте (/guides)» → «Сотрудникам», look at `/guides`, then «Всем».
- [ ] Have a native speaker proofread the Kyrgyz texts: `guides` and `seo.pages.guides` in `src/i18n/ky.ts`.

# iOS app: notifications through APNs, server side (docs/push.md, «Приложение iOS (APNs)»; docs/ios-native-plan.md, work «С2»)

- [x] Renamed twice after migrations merged first (`20261217120000_cc_hike_guides.sql`, then `20261218120000_cc_apple_sign_in.sql`): the file is now `supabase/migrations/20261218130000_cc_push_devices.sql`; types generated again.
- [ ] The owner applied the file on 2026-12-18 under its first name, so production has the mark `20261207223200_cc_push_devices`, not the new one. Add the new mark: apply the renamed file once more (running it again changes nothing), or run `insert into public.cc_migration_marks(name) values ('20261218130000_cc_push_devices') on conflict do nothing;`. Without it Deploy reports the migration as not applied (docs/deploy.md, «Сверка миграций»).
- [x] The file replaces six functions of the browser notifications (`_push_enqueue`, `send_test_push`, `push_notifications_claim`, `_bookings_push`, `_booking_messages_push`, `_social_notifications_push`); for the browsers they do what they did.
- [ ] After the merge «Deploy functions» deploys `push-notify`. Check: `curl -X POST https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/push-notify -H "x-cron-secret: <select cron_secret from push_settings>"` → `{"sent":0,…,"apns":"not configured"}` before the secrets, `"apns":"ok"` after.
- [ ] Owner: create the APNs key in the Apple Developer account (docs/push.md, «Ключ APNs»): developer.apple.com/account → Certificates, IDs & Profiles → Keys → «+» → tick «Apple Push Notifications service (APNs)» → Configure: Sandbox & Production, Team Scoped → Register → Download the `.p8` (once) and copy the Key ID.
- [ ] Owner: Supabase → Edge Functions → Secrets: `APNS_KEY_P8` (the whole text of the `.p8` file), `APNS_KEY_ID`, `APNS_TEAM_ID`. Never in the repository or a chat. No redeploy needed after setting them.
- [ ] `/admin/health` → card «Уведомления iPhone (APNs)»: grey «Не настроено» until the secrets are set and the function has run once with them.
- [ ] Not verified: real delivery to an iPhone. Check when the app registers its device (work 3 of the plan): sign in, allow notifications, «Проверить» in the app's settings; then a test booking and its acceptance, a chat message.
- [ ] New for organizers in the browser too: «Новая заявка» (`booking_new`) now goes to an organizer's subscribed browsers, under the category «Заявки».
- [ ] Owner's decision: the database has the date of a trip but no meeting time. The reminder «two hours before» needs a time field for a tour or a departure and its line in the tour wizard (docs/push.md, «Время встречи для напоминаний»).
- [ ] Owner's decision: contests and new tours have a switch (off by default) but no server event yet — say which events should notify (a contest opens, voting starts, results; a new tour of which organizers or regions).
- [ ] Owner's decision: add a line about the app's notifications to the privacy policy (what is kept: the device's APNs token, the app's version and language; removed with the account, on sign-out, or when Apple reports the app deleted).
- [ ] Have a native speaker proofread the Kyrgyz text of «Новая заявка»: `booking_new` in `ky` of `supabase/functions/push-notify/templates.ts`.

## iOS step 6 — Wallet ticket and tour-day Live Activity (docs/ios-wallet.md)

- [x] Migration `20261218150000_cc_wallet_tickets`: `tour_meeting` (meeting hour, time zone, coordinates), `get_tour_meeting`, `set_tour_meeting`, `my_tour_tickets`; SQL tests pass on a clean database.
- [x] Edge function `wallet-pass`: signs an event-ticket `.pkpass` for the signed-in owner of an accepted booking, answers `not_configured` without the secrets; node test with a throwaway certificate (`e2e/support/wallet-pass.test.mjs`), no call to Apple.
- [x] App code: `Features/Wallet` (ticket screen, add to Wallet, «Уже в Wallet», re-issue when the booking changed, Live Activity and its switch), route `.ticket(bookingID:)`, extension target `TourriconWidgets`.
- [x] Built in Xcode 26.6 for the iPhone 17 simulator with the extension embedded; 240 unit tests pass; the sample Live Activity was started in the simulator and seen in the Dynamic Island (compact).
- [ ] Not verified: the Live Activity on the lock screen and its expanded view (docs/ios-wallet.md, «Проверка в симуляторе»).
- [ ] Owner: apply the migration in Supabase → SQL Editor before merging.
- [ ] Owner: create the Pass Type ID `pass.com.tourricon.booking` and its certificate, set the secrets `WALLET_PASS_CERT` and `WALLET_PASS_KEY` (docs/ios-wallet.md, steps 2–5). Never in the repository or a chat.
- [ ] Check `https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/wallet-pass/status` → `{"configured":true,…}`.
- [ ] Not verified: a real pass added to Wallet on an iPhone; the Dynamic Island on a real iPhone; a device build with the Wallet entitlement.
- [ ] Renew the Pass Type ID certificate every year (docs/ios-wallet.md, step 7).
- [ ] Later work: meeting hour and coordinates fields in the organizer's cabinet (site and app); until then `set_tour_meeting` is called by hand. The same hour can feed the «two hours before» reminder.
- [ ] Later work: the ticket card on «В походе» when that tab becomes native (one line: `WalletBookingCard`).
- [ ] Later work, if wanted: Apple's pass web service for updates without opening the app.
- [ ] Have a native speaker proofread the Kyrgyz texts of the pass (`PASS_STRINGS` in `supabase/functions/_shared/pkpass.ts`) and of `ky.lproj/Wallet.strings`.
