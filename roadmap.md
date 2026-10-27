# eSIM setup

- [ ] Apply the eSIM migration: was blocked by esim_orders foreign keys to auth.users. Fixed: user_id now references public.profiles, paid_by and refunded_by are plain UUIDs; the starting markup is 40 %. Apply supabase/migrations/20261027100000_cc_esim.sql again.
- [x] Deploy esim-orders and esim-installation; deployed endpoints return expected 405 and 401 for unauthenticated checks.
- [ ] Configure ESIM_DATA_KEY: was blocked because the secure generator makes alphanumeric strings. Fixed: ESIM_DATA_KEY is now any random string of at least 32 characters (the AES key is its SHA-256). Generate one with the secure generator and redeploy esim-orders and esim-installation. TRANSITPAY_API_KEY is present.