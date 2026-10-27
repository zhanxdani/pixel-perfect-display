# eSIM setup

- [ ] Complete the eSIM migration: accidentally submitted only the first portion as 0020_cc_esim.sql. Five tables and six helper functions exist; the remaining functions and function grants are missing. The completion attempt was rejected for cron internals/HTTP scheduling. Original source is unchanged; 0020 is NOT a complete copy. The accidentally altered esim_alert body was restored to the original in 0021_cc_esim_alert_restore.sql.
- [ ] Create the schedule after completing the migration: the requested `select cron.schedule('esim-orders', '* * * * *', 'select public.esim_kick()');` was submitted once but not executed (sub-hourly scheduling review). Do not retry while esim_kick is missing.
- [x] Deploy esim-orders and esim-installation; redeploy after configuring ESIM_DATA_KEY.
- [x] Create ESIM_DATA_KEY using the secure generator; preserve it permanently. TRANSITPAY_API_KEY is present. Encrypted issuance has not been verified because the migration remains blocked.
- [x] Redeploy esim-orders and esim-installation from d7ab104, including the updated key handling; endpoints respond with expected 405 and 401 to unauthenticated checks. ESIM_DATA_KEY was not accessed or changed.
