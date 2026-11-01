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

- [ ] Apply `supabase/migrations/20261101140000_cc_launch_hardening.sql`: the user buckets (avatars, organizer-logos, tour-media) accept only JPG, PNG and WebP; `delete_own_account()` works for organizers (open requests block it, closed ones go with the tours). No new tables: Supabase types unchanged. Check: `supabase/tests/cc_launch_hardening_test.sql` on a copy of the database.
- [ ] After the deploy: `curl -sI https://tourricon.app/tours` shows `content-security-policy: frame-ancestors 'none'` and `x-frame-options: DENY`; a Lovable preview shows `frame-ancestors 'self' https://lovable.dev …` and still opens in the editor.
