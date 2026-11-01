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
- [ ] After the deploy: `curl -sI https://tourricon.app/tours` shows `content-security-policy: frame-ancestors 'none'` and `x-frame-options: DENY`; a Lovable preview shows `frame-ancestors 'self' https://lovable.dev …` and still opens in the editor.

# Booking emails and analytics

- [x] Apply `supabase/migrations/20261101160000_cc_booking_emails.sql` verbatim as 0026; copy verified byte-identical. Generated types include `booking_emails_ping`; outbox empty, settings and trigger verified. No website code changes.
- [x] Deploy the existing function `booking-emails` without source changes; `RESEND_API_KEY` and `EMAIL_FROM` confirmed configured. Authenticated cron invocation remains unverified: no secret-safe database-to-request handoff is available.
- [ ] Check with a test tour: a request → the organizer's email; accept it → the tourist's email with the contacts. `select kind, to_email, status, last_error from public.booking_emails order by created_at desc`.
- [ ] Analytics: create a PostHog project (EU), set `VITE_POSTHOG_KEY` (and `VITE_POSTHOG_HOST` if not `https://eu.i.posthog.com`) in the Lovable environment, redeploy; events from `src/lib/analytics.ts` and page views start arriving. Add a line about analytics to the privacy policy.

# Telegram (docs/telegram.md)

- [ ] BotFather: the bot, its name and avatar; Bot Settings → Login Widget: Allowed URLs `https://tourricon.app` and `https://kjerylrrcryvcqzlcpac.supabase.co/functions/v1/telegram-auth/callback`; copy the Client ID and Client Secret; RS256 stays.
- [ ] Secrets in Lovable Cloud: `TELEGRAM_CLIENT_ID`, `TELEGRAM_CLIENT_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (random, 32+), `SITE_URL=https://tourricon.app`, `TELEGRAM_ALLOWED_RETURN_ORIGINS=https://tourricon.app,*.lovable.app`.
- [ ] Apply `supabase/migrations/20261101180000_cc_telegram.sql` verbatim; regenerate types, deploy the three existing Telegram functions unchanged, check six secret names and report settings and account count.
- [ ] Deploy `telegram-auth`, `telegram-webhook`, `telegram-notify` (`verify_jwt = false` in `supabase/config.toml`).
- [ ] Once: `curl -X POST …/functions/v1/telegram-webhook/setup -H "Authorization: Bearer <service role key>"` → `{"bot":…,"webhook":true,"commands":true}`.
- [ ] Check on tourricon.app: sign in with Telegram → the completion screen → the cabinet; «Подключить бота» → Start; a booking → the organizer's message with buttons → «Подтвердить» → the tourist's message. Queue: `select kind, status, last_error from public.telegram_notifications order by created_at desc limit 20`.
