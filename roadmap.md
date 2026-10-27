# eSIM setup

- [ ] Apply the eSIM migration: was rejected for its HTTP cron job. Fixed: the migration no longer creates any cron job. Apply supabase/migrations/20261027100000_cc_esim.sql again.
- [ ] After the migration, create the schedule once, as a separate statement (not a migration): `select cron.schedule('esim-orders', '* * * * *', 'select public.esim_kick()');`. /admin/esim warns while it is missing.
- [x] Deploy esim-orders and esim-installation; redeploy after configuring ESIM_DATA_KEY.
- [x] Create ESIM_DATA_KEY using the secure generator; preserve it permanently. TRANSITPAY_API_KEY is present. Encrypted issuance has not been verified because the migration remains blocked.
- [x] Redeploy esim-orders and esim-installation from d7ab104, including the updated key handling; endpoints respond with expected 405 and 401 to unauthenticated checks. ESIM_DATA_KEY was not accessed or changed.
