# eSIM setup

- [ ] Apply the eSIM migration: submitted unchanged from main at d7ab104; the migration tool rejected the HTTP cron job. Database checks confirm the eSIM tables remain absent; no Drizzle copy was created. Requires a version separating HTTP scheduling from the SQL migration.
- [x] Deploy esim-orders and esim-installation; redeploy after configuring ESIM_DATA_KEY.
- [x] Create ESIM_DATA_KEY using the secure generator; preserve it permanently. TRANSITPAY_API_KEY is present. Encrypted issuance has not been verified because the migration remains blocked.
- [x] Redeploy esim-orders and esim-installation from d7ab104, including the updated key handling; endpoints respond with expected 405 and 401 to unauthenticated checks. ESIM_DATA_KEY was not accessed or changed.
