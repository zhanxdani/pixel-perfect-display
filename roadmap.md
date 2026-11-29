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
- [ ] After the deploy: `curl -sI https://tourricon.app/tours` shows `content-security-policy: frame-ancestors 'none'` and `x-frame-options: DENY`; a preview address (`*.workers.dev`) shows `frame-ancestors 'self' https://web.telegram.org`.

# Booking emails and analytics

- [x] Apply `supabase/migrations/20261101160000_cc_booking_emails.sql` verbatim as 0026; copy verified byte-identical. Generated types include `booking_emails_ping`; outbox empty, settings and trigger verified. No website code changes.
- [x] Deploy the existing function `booking-emails` without source changes; `RESEND_API_KEY` and `EMAIL_FROM` confirmed configured. Authenticated cron invocation remains unverified: no secret-safe database-to-request handoff is available.
- [ ] Check with a test tour: a request → the organizer's email; accept it → the tourist's email with the contacts. `select kind, to_email, status, last_error from public.booking_emails order by created_at desc`.
- [ ] Analytics: create a PostHog project (EU), set `VITE_POSTHOG_KEY` (and `VITE_POSTHOG_HOST` if not `https://eu.i.posthog.com`) in the repository `.env` (docs/deploy.md, «Переменные»), push to `main` (autodeploy, docs/deploy.md, «Сборка и деплой»); events from `src/lib/analytics.ts` and page views start arriving. Add a line about analytics to the privacy policy.

# Telegram (docs/telegram.md)

- [ ] BotFather: the bot, its name and avatar; Bot Settings → Web Login → Redirect URIs (exact match): `https://tourricon.com/auth/telegram/callback`, and `https://tourricon.app/auth/telegram/callback` while that domain still redirects; copy the Client ID and Client Secret; RS256 stays.
- [x] All six Telegram secret names confirmed configured; values not accessed or displayed.
- [x] Apply `supabase/migrations/20261101180000_cc_telegram.sql` verbatim as `0027_cc_telegram.sql`; copy verified byte-identical and types regenerated. Settings: bot_username null, site_url https://tourricon.app; telegram_accounts count 0.
- [x] Deploy `telegram-auth`, `telegram-webhook`, `telegram-notify` unchanged; deployment tool confirmed all three succeeded. No setup invocation or sign-in flow test requested.
- [ ] Once: `/admin` → «Telegram-бот» → «Настроить бота» (or `curl -X POST …/functions/v1/telegram-webhook/setup -H "Authorization: Bearer <service role key>"`) → `{"bot":…,"webhook":true,"commands":true}`.
- [ ] Check on tourricon.app: sign in with Telegram → the completion screen → the cabinet; «Подключить бота» → Start; a booking → the organizer's message with buttons → «Подтвердить» → the tourist's message. Queue: `select kind, status, last_error from public.telegram_notifications order by created_at desc limit 20`.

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

# Dependabot (docs/deploy.md, «Обновления зависимостей»)

- [ ] After the merge: GitHub → Insights → Dependency graph → Dependabot lists four entries (bun `/`, npm `/e2e`, npm `/scripts/gen-types`, github-actions `/`) with no configuration error.
- [ ] Merge a Dependabot pull request only when «Checks» is green; the build chain (`@tanstack/react-router`, `@tanstack/react-start`, `@tanstack/router-plugin`, `vite`, `nitro`, `rolldown`) is updated by hand, together.

# Reminders about unanswered requests (docs/booking-emails.md, «Напоминания»)

- [ ] Apply `supabase/migrations/20261129200000_cc_booking_nudges.sql` verbatim. It creates the pg_cron job `booking-nudges` (every hour at :05 UTC) where pg_cron is installed: check with `select jobname, schedule from cron.job where jobname = 'booking-nudges'`.
- [ ] Redeploy `telegram-notify` and `booking-emails` (both render `booking_reminder` now). Either order is safe: the new functions fall back to the old claim on a database without the migration, and an older function never takes the reminders, which wait in the queues.
- [ ] The job wakes the workers through `telegram_settings.function_url` and `booking_email_settings.function_url`: both must point to `https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/…` (improvement plan, В-2 / R1). Without them the reminders go out on the next run started by the site.
- [ ] Check after an hour: `select rule, count(*) from public.booking_nudge_log group by 1`; `select kind, status, last_error from public.telegram_notifications where kind = 'booking_reminder' order by created_at desc limit 20`.
