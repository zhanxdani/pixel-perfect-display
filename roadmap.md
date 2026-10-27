# eSIM setup

- [ ] Complete the eSIM migration: 0020 + 0021 hold part 1 (tables and six helpers) — that is now the whole of supabase/migrations/20261027100000_cc_esim.sql, rewritten to be safely re-runnable. Apply part 2 as one whole file: supabase/migrations/20261027130000_cc_esim_functions.sql (all remaining functions and grants). It makes no HTTP calls from SQL, does not touch pg_cron and creates no job. Then update the Supabase types.
- [x] No schedule: do not create the `esim-orders` cron job. The site starts the worker (admin page, buyers' pages) through esim_worker_ping(), at most once every 10 seconds.
- [ ] Redeploy esim-orders: it now accepts runs started by signed-in visitors (with CORS). esim-installation is unchanged.
- [x] Create ESIM_DATA_KEY using the secure generator; preserve it permanently. TRANSITPAY_API_KEY is present.
