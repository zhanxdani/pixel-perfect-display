# eSIM setup

- [ ] Apply the eSIM migration: was blocked by esim_orders foreign keys to auth.users. Fixed: user_id now references public.profiles, paid_by and refunded_by are plain UUIDs; the starting markup is 40 %. Apply supabase/migrations/20261027100000_cc_esim.sql again (the version from this merge, not the earlier one).
- [x] Deploy esim-orders and esim-installation; redeploy after configuring ESIM_DATA_KEY.
- [x] Create ESIM_DATA_KEY using the secure generator; preserve it permanently. TRANSITPAY_API_KEY is present. Encrypted issuance has not been verified because the migration remains blocked.
- [ ] Redeploy esim-orders and esim-installation once more: the deployed code expects ESIM_DATA_KEY as 32 bytes in base64; this merge accepts any random string of at least 32 characters (the AES key is its SHA-256), as the secure generator makes.
