# eSIM setup

- [x] Apply the eSIM migration: tables — 0020 + 0021; functions — 0022_cc_esim_functions.sql (identical to the original, which is removed). Supabase types updated.
- [x] No schedule: do not create the `esim-orders` cron job. The site starts the worker (admin page, buyers' pages) through esim_worker_ping(), at most once every 10 seconds.
- [x] Redeploy esim-orders (runs started by signed-in visitors, with CORS). esim-installation is unchanged.
- [x] Create ESIM_DATA_KEY using the secure generator; preserve it permanently. TRANSITPAY_API_KEY is present.
- [ ] Apply supabase/migrations/20261027150000_cc_esim_video.sql (install_video_url and three functions: esim_destinations, admin_esim_overview, admin_esim_save_settings). No function redeploy is needed; afterwards update the Supabase types.
- [ ] Optional: in /admin/esim → «Видео «Как установить eSIM»», upload an MP4 (up to 15 MB) or paste a YouTube link. Until then /esim shows a place for it.
- [ ] In /admin/esim: press «Возобновить»; within seconds the balance, the catalogue and «Фоновая работа: последний запуск …» appear. Then fill in «Как оплатить», the bank QR, and open sales.
- [ ] The first real order — only with the owner's permission: the cheapest package, once, up to «Выдана»; balance operations show Reserve, then Capture.
