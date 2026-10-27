# eSIM setup

- [ ] Apply the eSIM migration: blocked by esim_orders foreign keys to auth.users; these application references must use plain UUIDs or public.profiles. No migration or Drizzle copy applied.
- [x] Deploy esim-orders and esim-installation; redeploy after configuring ESIM_DATA_KEY.
- [x] Create ESIM_DATA_KEY using the secure generator; preserve it permanently. TRANSITPAY_API_KEY is present. Encrypted issuance has not been verified because the migration remains blocked.