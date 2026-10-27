# eSIM setup

- [ ] Apply the eSIM migration: blocked by esim_orders foreign keys to auth.users; these application references must use plain UUIDs or public.profiles. No migration or Drizzle copy applied.
- [x] Deploy esim-orders and esim-installation; deployed endpoints return expected 405 and 401 for unauthenticated checks.
- [ ] Configure ESIM_DATA_KEY: blocked because the secure generator supports alphanumeric strings, not 32 random bytes encoded as base64. TRANSITPAY_API_KEY is present; ESIM_DATA_KEY remains unset.