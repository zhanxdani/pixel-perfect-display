-- ============ grants hardening: the API roles get exactly the rights the migrations meant ============
--
-- Supabase (Lovable Cloud) grants anon and authenticated ALL on every new
-- table, function and sequence in public (the project's default privileges,
-- pg_default_acl). The early migrations meant column grants — «grant update
-- (name, avatar_url, phone) on public.profiles», the public column list of
-- organizer_profiles — but never revoked that table-wide default. A column
-- grant adds to a table grant, it does not narrow it. So on the project,
-- found on 06.11.2026:
--
--   * profiles: «profiles own update» + UPDATE on every column. Any active
--     user could PATCH their own row and set is_admin, is_moderator, clear
--     contests_banned_until or change username past its checks. is_admin()
--     reads profiles.is_admin.
--   * organizer_profiles: «organizers own update» + UPDATE on every column.
--     An organizer could rewrite average_rating, total_reviews, rating_1..5,
--     completed_tours_count, subscription_plan, slug, is_demo.
--   * organizer_profiles: «organizers public read» + SELECT on every column.
--     A guest read phone, telegram and whatsapp of every active organizer
--     through the API; the site shows them only after an accepted booking
--     (my_booking_organizer_contacts()).
--
-- The other tables below had more rights than meant too (anon could write the
-- three translation tables as far as the grants go), but their policies let
-- only reads through, or the organizer's own translations, which are meant.
-- home_hero_settings and home_hero_slides kept TRUNCATE, REFERENCES, TRIGGER
-- (and MAINTAIN on PostgreSQL 17) after a revoke of insert, update and delete
-- only; TRUNCATE ignores policies, but the API cannot send it. The next
-- policy should not open any of this by accident. The sequence of eSIM order
-- numbers was granted the same way; only security definer functions use it.
--
-- Every other table in public already revokes its rights explicitly (the cc
-- migrations, 20261106120000_cc_social.sql among them): unchanged. Functions
-- are not touched: their rights already match the migrations. service_role
-- and the owner keep everything; the security definer functions the site
-- writes through (save_tour, become_organizer, set_preferred_language, …) run
-- as the owner and keep working.
--
-- For each object: revoke all from anon and authenticated, then grant what
-- the migrations grant explicitly — what a database built from them without
-- the default privileges has. Revoking a table right revokes the same right on
-- every column, so the column grants are given again. Running this again
-- changes nothing. Checks: supabase/tests/cc_grants_test.sql.

-- ---------- signed-in users read; the policies give each their own rows ----------
revoke all on table public.admin_audit_log from anon, authenticated;
grant select on table public.admin_audit_log to authenticated;

revoke all on table public.booking_status_history from anon, authenticated;
grant select on table public.booking_status_history to authenticated;

revoke all on table public.bookings from anon, authenticated;
grant select on table public.bookings to authenticated;

revoke all on table public.review_reports from anon, authenticated;
grant select on table public.review_reports to authenticated;

-- ---------- everyone reads; the policies decide which rows ----------
revoke all on table public.categories from anon, authenticated;
grant select on table public.categories to anon, authenticated;

revoke all on table public.home_hero_settings from anon, authenticated;
grant select on table public.home_hero_settings to anon, authenticated;

revoke all on table public.home_hero_slides from anon, authenticated;
grant select on table public.home_hero_slides to anon, authenticated;

revoke all on table public.locations from anon, authenticated;
grant select on table public.locations to anon, authenticated;

revoke all on table public.regions from anon, authenticated;
grant select on table public.regions to anon, authenticated;

revoke all on table public.reviews from anon, authenticated;
grant select on table public.reviews to anon, authenticated;

revoke all on table public.site_hero_media from anon, authenticated;
grant select on table public.site_hero_media to anon, authenticated;

revoke all on table public.site_live_signal from anon, authenticated;
grant select on table public.site_live_signal to anon, authenticated;

revoke all on table public.tour_categories from anon, authenticated;
grant select on table public.tour_categories to anon, authenticated;

revoke all on table public.tour_days from anon, authenticated;
grant select on table public.tour_days to anon, authenticated;

revoke all on table public.tour_locations from anon, authenticated;
grant select on table public.tour_locations to anon, authenticated;

revoke all on table public.tour_media from anon, authenticated;
grant select on table public.tour_media to anon, authenticated;

revoke all on table public.tours from anon, authenticated;
grant select on table public.tours to anon, authenticated;

-- ---------- translations: everyone reads, organizers write their own (policies) ----------
revoke all on table public.organizer_translations from anon, authenticated;
grant select on table public.organizer_translations to anon;
grant select, insert, update, delete on table public.organizer_translations to authenticated;

revoke all on table public.tour_translations from anon, authenticated;
grant select on table public.tour_translations to anon;
grant select, insert, update, delete on table public.tour_translations to authenticated;

revoke all on table public.tour_day_translations from anon, authenticated;
grant select on table public.tour_day_translations to anon;
grant select, insert, update, delete on table public.tour_day_translations to authenticated;

-- ---------- organizer_profiles: public columns without contacts; the owner edits the form ----------
-- phone, whatsapp and telegram are not readable: the owner reads them through
-- get_my_organizer_profile(), a tourist through my_booking_organizer_contacts().
-- The rating columns are written by recalc_ratings() (security definer); the
-- plan, counters, slug and is_demo are not the organizer's to change. New
-- profiles: become_organizer().
revoke all on table public.organizer_profiles from anon, authenticated;
grant select (id, user_id, slug, display_name, type, description, logo_url, region_id, city,
  subscription_plan, average_rating, total_reviews, rating_1, rating_2, rating_3, rating_4, rating_5,
  completed_tours_count, is_demo, created_at, updated_at)
  on public.organizer_profiles to anon, authenticated;
grant update (display_name, type, description, logo_url, region_id, city,
  phone, whatsapp, telegram)
  on public.organizer_profiles to authenticated;

-- ---------- profiles: a user reads their own row, edits name, photo, phone, language ----------
-- Everything else (is_admin, is_moderator, status, username, the ban, the
-- social profile) changes only through functions that check it.
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (name, avatar_url, phone, preferred_language) on public.profiles to authenticated;

-- ---------- eSIM order numbers: drawn by the security definer functions only ----------
revoke all on sequence public.esim_orders_number_seq from anon, authenticated;
