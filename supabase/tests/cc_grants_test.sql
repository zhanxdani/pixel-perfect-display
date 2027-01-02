-- Tests for 20261106200000_cc_grants_hardening.sql: anon and authenticated
-- get exactly the rights the migrations meant, on a database that — like
-- Supabase (Lovable Cloud) — grants every new table, function and sequence in
-- public to them in full (e2e/db/bootstrap.sql does the same).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_grants_test.sql
--
-- Run it on a database built from the migrations the way e2e/run.sh builds one
-- (bootstrap first), or on a staging copy — not on production. One
-- transaction, rolled back at the end. Each check prints «PASS …»; the first
-- failing check aborts.
--
-- A migration that adds a table in public, or changes what anon or
-- authenticated may do with one, updates the list in section 5.

begin;

-- ---------- helpers ----------
create function pg_temp.act_as(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', 'authenticated')::text end, true);
end $$;

create function pg_temp.act_as_anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.act_as_system() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if _ok is distinct from true then
    raise exception 'FAIL: %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

-- Runs _sql and requires it to fail with a message containing _expected.
create function pg_temp.check_error(_sql text, _expected text, _name text) returns void
language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    if position(lower(_expected) in lower(sqlerrm)) = 0 then
      raise exception 'FAIL: % — unexpected error: %', _name, sqlerrm;
    end if;
    raise notice 'PASS % (%)', _name, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % — no error, expected «%»', _name, _expected;
end $$;

-- The columns of public._table the current role may update, by name.
-- «update … set c = default where false» is checked for rights like any
-- update, reads no column and touches no row.
create function pg_temp.updatable(_table text) returns text[] language plpgsql as $$
declare
  _col name;
  _ok text[] := '{}';
begin
  for _col in
    select attname from pg_attribute
    where attrelid = ('public.' || _table)::regclass and attnum > 0 and not attisdropped
    order by attname
  loop
    begin
      execute format('update public.%I set %I = default where false', _table, _col);
      _ok := _ok || _col::text;
    exception when insufficient_privilege then
      null;
    end;
  end loop;
  return _ok;
end $$;

-- The columns of public._table the current role may read, by name.
create function pg_temp.readable(_table text) returns text[] language plpgsql as $$
declare
  _col name;
  _ok text[] := '{}';
begin
  for _col in
    select attname from pg_attribute
    where attrelid = ('public.' || _table)::regclass and attnum > 0 and not attisdropped
    order by attname
  loop
    begin
      execute format('select %I from public.%I where false', _col, _table);
      _ok := _ok || _col::text;
    exception when insufficient_privilege then
      null;
    end;
  end loop;
  return _ok;
end $$;

-- …01 a traveller, …02 an organizer, …03 another organizer.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('9a000000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;
-- The organizer profile of user _n.
create function pg_temp.org(_n integer) returns uuid language sql immutable as $$
  select ('9a100000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;

-- ---------- fixtures (as the migration owner) ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'grants-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 3) n;

insert into public.regions (id, name_ru, name_en, slug)
values ('9a200000-0000-0000-0000-000000000001', 'Тестовая область', 'Test region', 'test-region-grants');

insert into public.organizer_profiles
  (id, user_id, display_name, phone, whatsapp, telegram, average_rating, total_reviews, rating_4)
values
  (pg_temp.org(2), pg_temp.u(2), 'Организатор', '+996700000002', '+996700000002', 'org_two', 4.0, 1, 1),
  (pg_temp.org(3), pg_temp.u(3), 'Другой организатор', '+996700000003', null, 'org_three', 0, 0, 0);

insert into public.tours (id, organizer_id, slug, title, price_kgs, status, published_at, max_participants)
values ('9a300000-0000-0000-0000-000000000001', pg_temp.org(2), 'grants-tour', 'Тур', 5000,
  'published', now(), 10);

-- ---------- 0) the database grants new objects in public like Supabase ----------
-- Without it every check below passes even when a migration forgot a revoke.
select pg_temp.check(
  (select count(distinct d.defaclobjtype) = 3
   from pg_default_acl d, aclexplode(d.defaclacl) x
   where d.defaclnamespace = 'public'::regnamespace
     and d.defaclrole = (select relowner from pg_class where oid = 'public.profiles'::regclass)
     and x.grantee = 'anon'::regrole
     and (d.defaclobjtype, x.privilege_type) in (('r', 'UPDATE'), ('f', 'EXECUTE'), ('S', 'USAGE'))),
  '0) new tables, functions and sequences in public are granted to anon by default, as on Supabase');

-- ---------- 1) profiles: a user edits their name, photo, phone and language only ----------
select pg_temp.act_as(pg_temp.u(1));
update public.profiles
set name = 'Новое имя', avatar_url = 'https://example.com/a.jpg', phone = '+996700000001',
    preferred_language = 'en'
where id = auth.uid();
select pg_temp.check(
  (select name = 'Новое имя' and avatar_url = 'https://example.com/a.jpg' and phone = '+996700000001'
     and preferred_language = 'en'
   from public.profiles where id = auth.uid()),
  '1) a user edits their name, photo, phone and language (ProfilePage)');
select pg_temp.check_error($$update public.profiles set is_admin = true where id = auth.uid()$$,
  'permission denied', '1) a user cannot make themselves an admin');
select pg_temp.check_error($$update public.profiles set is_moderator = true where id = auth.uid()$$,
  'permission denied', '1) …nor a moderator');
select pg_temp.check_error($$update public.profiles set contests_banned_until = null where id = auth.uid()$$,
  'permission denied', '1) …nor lift a contest ban');
select pg_temp.check_error($$update public.profiles set username = 'grants_user' where id = auth.uid()$$,
  'permission denied', '1) …nor change the username past its checks');
select pg_temp.check_error($$update public.profiles set status = 'active' where id = auth.uid()$$,
  'permission denied', '1) …nor the status');
select pg_temp.check(
  pg_temp.updatable('profiles') = array['avatar_url', 'name', 'phone', 'preferred_language'],
  '1) these four are the only columns a user can update');
select pg_temp.check_error($$insert into public.profiles (id) values (gen_random_uuid())$$,
  'permission denied', '1) profiles are not inserted directly');
select pg_temp.check_error($$delete from public.profiles where id = auth.uid()$$,
  'permission denied', '1) …nor deleted (delete_own_account() does it)');
select pg_temp.check(not public.is_admin() and not public.is_moderator(),
  '1) the user is still neither an admin nor a moderator');

select pg_temp.act_as_anon();
select pg_temp.check_error($$select id from public.profiles$$, 'permission denied',
  '1) a guest reads no profiles');
select pg_temp.check(pg_temp.updatable('profiles') = '{}', '1) …and updates none');

-- ---------- 2) organizer_profiles: the owner edits the profile form, not the rating or the plan ----------
select pg_temp.act_as(pg_temp.u(2));
-- What OrganizerProfileForm sends (src/lib/organizer.ts, useSaveOrganizerProfile).
update public.organizer_profiles
set display_name = 'Новое название', type = 'company', description = 'Описание',
    logo_url = 'https://example.com/logo.png', region_id = '9a200000-0000-0000-0000-000000000001',
    city = 'Каракол', phone = '+996700000022', whatsapp = '+996700000022', telegram = 'org_two_new'
where id = pg_temp.org(2);
select pg_temp.check_error(
  format('update public.organizer_profiles set average_rating = 5 where id = %L', pg_temp.org(2)),
  'permission denied', '2) an organizer cannot set their own rating');
select pg_temp.check_error(
  format('update public.organizer_profiles set subscription_plan = %L where id = %L', 'pro', pg_temp.org(2)),
  'permission denied', '2) …nor their plan');
select pg_temp.check_error(
  format('update public.organizer_profiles set total_reviews = 100, rating_5 = 100, completed_tours_count = 50 where id = %L',
    pg_temp.org(2)),
  'permission denied', '2) …nor the review and tour counters');
select pg_temp.check_error(
  format('update public.organizer_profiles set slug = %L, is_demo = true where id = %L', 'top', pg_temp.org(2)),
  'permission denied', '2) …nor the slug and the demo flag');
select pg_temp.check(
  pg_temp.updatable('organizer_profiles')
    -- With the links and the «show the WhatsApp button» switch of 20261119120000_cc_whatsapp_links.sql.
    = array['city', 'description', 'display_name', 'facebook', 'instagram', 'logo_url', 'phone', 'region_id',
        'telegram', 'tiktok', 'type', 'website', 'whatsapp', 'whatsapp_public'],
  '2) the profile form fields are the only columns an organizer can update');
select pg_temp.check_error(
  $$insert into public.organizer_profiles (user_id, display_name) values (auth.uid(), 'Второй профиль')$$,
  'permission denied', '2) organizer profiles are created only by become_organizer()');
select pg_temp.check_error($$delete from public.organizer_profiles where user_id = auth.uid()$$,
  'permission denied', '2) …and not deleted directly');

select pg_temp.act_as_system();
select pg_temp.check(
  (select display_name = 'Новое название' and type = 'company' and city = 'Каракол'
     and phone = '+996700000022' and telegram = 'org_two_new'
     and average_rating = 4.0 and total_reviews = 1 and subscription_plan = 'free' and not is_demo
   from public.organizer_profiles where id = pg_temp.org(2)),
  '2) the form was saved; the rating, counters and plan were not touched');

select pg_temp.act_as_anon();
select pg_temp.check(pg_temp.updatable('organizer_profiles') = '{}', '2) a guest updates no organizer profile column');

-- ---------- 3) organizer contacts: not readable through the API ----------
select pg_temp.check_error($$select phone from public.organizer_profiles$$, 'permission denied',
  '3) a guest cannot read organizers'' phones');
select pg_temp.check_error($$select telegram from public.organizer_profiles$$, 'permission denied',
  '3) …nor Telegram');
select pg_temp.check_error($$select whatsapp from public.organizer_profiles$$, 'permission denied',
  '3) …nor WhatsApp');
select pg_temp.check_error($$select * from public.organizer_profiles$$, 'permission denied',
  '3) …nor every column at once (select=* in the API)');
select pg_temp.check(
  pg_temp.readable('organizer_profiles')
    = array['average_rating', 'city', 'completed_tours_count', 'created_at', 'description',
            'display_name', 'facebook', 'id', 'instagram', 'is_demo', 'logo_url', 'public_whatsapp',
            'rating_1', 'rating_2', 'rating_3', 'rating_4', 'rating_5', 'region_id', 'slug',
            'subscription_plan', 'tiktok', 'total_reviews', 'type', 'updated_at', 'user_id',
            'website', 'whatsapp_public'],
  -- With the links and the public WhatsApp of 20261119120000_cc_whatsapp_links.sql
  -- (public_whatsapp is filled only while the organizer shows the button).
  '3) a guest reads exactly the public columns');
-- The tour page and booking form embed the organizer card (src/lib/booking.ts).
select pg_temp.check(
  (select o.display_name = 'Новое название' and o.slug is not null and o.logo_url is not null
   from public.tours t join public.organizer_profiles o on o.id = t.organizer_id
   where t.id = '9a300000-0000-0000-0000-000000000001'),
  '3) a guest still reads the organizer card of a published tour');

select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error($$select phone, whatsapp, telegram from public.organizer_profiles$$,
  'permission denied', '3) a signed-in user cannot read them either');
select pg_temp.check(
  pg_temp.readable('organizer_profiles')
    = array['average_rating', 'city', 'completed_tours_count', 'created_at', 'description',
            'display_name', 'facebook', 'id', 'instagram', 'is_demo', 'logo_url', 'public_whatsapp',
            'rating_1', 'rating_2', 'rating_3', 'rating_4', 'rating_5', 'region_id', 'slug',
            'subscription_plan', 'tiktok', 'total_reviews', 'type', 'updated_at', 'user_id',
            'website', 'whatsapp_public'],
  '3) …and reads the same public columns');

select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select phone = '+996700000022' and telegram = 'org_two_new' from public.get_my_organizer_profile()),
  '3) the owner reads their contacts through get_my_organizer_profile()');

-- ---------- 4) the other tables of the migration: no direct writes ----------
-- «delete … where false» is checked for rights like any delete and removes nothing.
select pg_temp.act_as_anon();
select pg_temp.check_error(format('delete from public.%I where false', t), 'permission denied',
  '4) a guest cannot delete from ' || t)
from unnest(array['admin_audit_log', 'booking_status_history', 'bookings', 'categories',
  'home_hero_settings', 'home_hero_slides', 'locations', 'organizer_translations', 'regions',
  'review_reports', 'reviews', 'site_hero_media', 'site_live_signal', 'tour_categories',
  'tour_day_translations', 'tour_days', 'tour_locations', 'tour_media', 'tour_translations',
  'tours']) t;
select pg_temp.check_error(format('insert into public.%I default values', t), 'permission denied',
  '4) a guest cannot add translations: ' || t)
from unnest(array['organizer_translations', 'tour_translations', 'tour_day_translations']) t;
select pg_temp.check_error($$update public.tours set title = 'Чужой тур' where false$$,
  'permission denied', '4) a guest cannot edit tours');
select pg_temp.check((select count(*) = 1 from public.tours where id = '9a300000-0000-0000-0000-000000000001'),
  '4) a guest still reads a published tour');

select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error(format('delete from public.%I where false', t), 'permission denied',
  '4) a signed-in user cannot delete from ' || t)
from unnest(array['admin_audit_log', 'booking_status_history', 'bookings', 'categories',
  'home_hero_settings', 'home_hero_slides', 'locations', 'regions', 'review_reports', 'reviews',
  'site_hero_media', 'site_live_signal', 'tour_categories', 'tour_days', 'tour_locations',
  'tour_media', 'tours']) t;
select pg_temp.check_error($$insert into public.bookings default values$$, 'permission denied',
  '4) bookings are created only by create_booking()');
select pg_temp.check_error($$insert into public.reviews default values$$, 'permission denied',
  '4) reviews only by create_review()');
select pg_temp.check_error($$update public.bookings set status = 'accepted' where false$$,
  'permission denied', '4) booking status only by change_booking_status()');
select pg_temp.check_error($$insert into public.admin_audit_log default values$$, 'permission denied',
  '4) the audit log is not writable');

-- ---------- 5) every table in public: anon and authenticated have exactly these rights ----------
-- Supabase grants every new table to them in full; each migration revokes
-- that and grants what it means. A new table, or a changed grant, goes here.
select pg_temp.act_as_system();

create temp table grants_allowed (tbl text, role text, priv text, col text);  -- col «*»: the whole table

-- Everyone reads; the policies decide which rows.
insert into grants_allowed
select t, r, 'SELECT', '*'
from unnest(array['about_roadmap_items', 'about_settings', 'about_team_members', 'categories',
  'contest_translations', 'contests', 'home_hero_settings', 'home_hero_slides', 'locations',
  'partners', 'regions', 'reviews', 'share_preview', 'site_hero_media', 'site_live_signal', 'tour_activities',
  'tour_categories', 'tour_days', 'tour_locations', 'tour_media', 'tour_stops', 'tours',
  'travel_activities', 'tutorial_videos', 'world_cities', 'world_countries',
  -- 20261206100000_cc_xp_core.sql: the catalogs of experience.
  'xp_leagues', 'xp_achievements', 'battle_regions']) t,
  unnest(array['anon', 'authenticated']) r;

-- Signed-in users read; the policies give each their own rows.
insert into grants_allowed
select t, 'authenticated', 'SELECT', '*'
from unnest(array['admin_audit_log', 'booking_status_history', 'bookings', 'contest_emails',
  'contest_events', 'contest_reports', 'friendships', 'group_trip_members', 'group_trips',
  'profile_item_visibility', 'profile_privacy', 'profiles', 'review_reports',
  'social_notifications', 'tour_daily_stats', 'tour_likes', 'tour_moderation_edits',
  'user_blocks', 'whatsapp_accounts',
  -- 20261206100000_cc_xp_core.sql: the own total and claim photos (the own
  -- achievements: a column grant below).
  'traveller_xp', 'xp_claim_photos']) t;

-- Translations: guests read, organizers write their own (policies).
insert into grants_allowed
select t, g.r, g.p, '*'
from unnest(array['organizer_translations', 'tour_translations', 'tour_day_translations']) t,
  (values ('anon', 'SELECT'), ('authenticated', 'SELECT'), ('authenticated', 'INSERT'),
          ('authenticated', 'UPDATE'), ('authenticated', 'DELETE')) g(r, p);

-- Column grants.
insert into grants_allowed
select g.tbl, r, g.priv, c
from (values
  ('organizer_profiles', array['anon', 'authenticated'], 'SELECT',
    array['id', 'user_id', 'slug', 'display_name', 'type', 'description', 'logo_url', 'region_id',
          'city', 'subscription_plan', 'average_rating', 'total_reviews', 'rating_1', 'rating_2',
          'rating_3', 'rating_4', 'rating_5', 'completed_tours_count', 'is_demo', 'created_at',
          'updated_at',
          -- 20261119120000_cc_whatsapp_links.sql: the links and the public WhatsApp.
          'instagram', 'tiktok', 'facebook', 'website', 'whatsapp_public', 'public_whatsapp']),
  ('organizer_profiles', array['authenticated'], 'UPDATE',
    array['display_name', 'type', 'description', 'logo_url', 'region_id', 'city', 'phone',
          'whatsapp', 'telegram', 'instagram', 'tiktok', 'facebook', 'website', 'whatsapp_public']),
  -- Not invited_by and notify_xp (20261207190000_cc_xp_invites_notify.sql):
  -- only set_invited_by (once, the first 24 hours) and set_xp_notify write them.
  ('profiles', array['authenticated'], 'UPDATE',
    array['name', 'avatar_url', 'phone', 'preferred_language']),
  -- The own achievements without ledger_id, a row of the ledger
  -- (20261207200000_cc_xp_audit_fixes.sql).
  ('xp_user_achievements', array['authenticated'], 'SELECT', array['user_id', 'code', 'unlocked_at']),
  ('contest_entries', array['anon', 'authenticated'], 'SELECT',
    array['id', 'contest_id', 'user_id', 'photo_path', 'photo_url', 'photo_width', 'photo_height',
          'title', 'story', 'location_id', 'instagram_post_url', 'instagram_handle_snapshot',
          'status', 'rejection_reason', 'approved_at', 'place', 'is_audience_award', 'is_pinned',
          'is_demo', 'created_at']),
  ('contest_comments', array['anon', 'authenticated'], 'SELECT',
    array['id', 'contest_id', 'entry_id', 'user_id', 'text', 'status', 'created_at', 'edited_at',
          'is_demo']),
  ('contest_votes', array['authenticated'], 'SELECT',
    array['id', 'contest_id', 'entry_id', 'user_id', 'created_at', 'is_annulled']),
  -- 20261206100000_cc_xp_core.sql: the own hike claims, without the staff's
  -- fields (staff_comment, claimed_by, claimed_at, decided_by).
  ('xp_claims', array['authenticated'], 'SELECT',
    array['id', 'user_id', 'kind', 'location_id', 'place_text', 'region_code', 'hike_date',
          'altitude', 'days', 'description', 'status', 'decided_at', 'reason_code', 'xp_awarded',
          'created_at',
          -- 20261207140000_cc_xp_claims.sql: the moderator's question and the
          -- traveller's answer (not info_requested_by).
          'info_request', 'info_requested_at', 'info_text', 'info_added_at']),
  ('telegram_accounts', array['authenticated'], 'SELECT',
    array['user_id', 'telegram_id', 'telegram_username', 'first_name', 'last_name', 'photo_url',
          'chat_id', 'bot_can_message', 'bot_blocked_at', 'notify_bookings', 'linked_at',
          'updated_at'])
) g(tbl, roles, priv, cols), unnest(g.roles) r, unnest(g.cols) c;

-- No rights at all: the tables below are on no list above on purpose. Named
-- here so that the table is known to exist and to stay closed (the check
-- after grants_actual): the API reaches it only through its functions.
--   app_errors — 20261129210000_cc_app_errors.sql: written by
--     report_client_error / report_server_error, read in the SQL editor only.
--   ops_alert_state — 20261130120000_cc_ops_alerts.sql: kept by ops_check()
--     (the service role) only.
--   tour_review_snapshots — 20261201140000_cc_tour_review_snapshots.sql:
--     written by triggers, read by staff_tour_diff() only.
--   organizer_reply_templates, organizer_reply_template_starts —
--     20261201180000_cc_reply_templates.sql: my_reply_templates,
--     save_reply_template and the others only.
--   booking_attendance — 20261201190000_cc_departure_participants.sql:
--     written by organizer_mark_attendance(), read by the participants lists.
--   push_settings, push_subscriptions, push_notifications —
--     20261202110000_cc_web_push.sql: save_push_subscription, my_push_status
--     and the others for the site, push-notify (the service role) for the rest.
--   push_devices — 20261218130000_cc_push_devices.sql: the device tokens of
--     the iOS app; register_push_device, unregister_push_device and
--     my_app_push_status for the app, push-notify (the service role) reads them.
--   xp_ledger, xp_rules, xp_place_tags, xp_events, xp_restrictions —
--     20261206100000_cc_xp_core.sql: the ledger is never given to a traveller
--     (staff_xp_ledger for the staff); the rest through get_my_xp,
--     get_xp_catalog and the functions of the later tasks (docs/xp.md).
--   organizer_league_discounts — 20261207150000_cc_xp_rewards.sql:
--     organizer_save_league_discount and the others, get_tour_league_discount.
--   xp_booking_completions, xp_auto_achievements —
--     20261207130000_cc_xp_auto.sql: written by triggers and xp_backfill, the
--     organizer reads his tours' marks through organizer_xp_marks.
--   battle_participants, battle_seasons, battle_season_points,
--     battle_point_rows, battle_season_results, battle_season_members,
--     battle_season_awards —
--     20261207160000_cc_battle.sql: get_battle for everyone, battle_join and
--     the other functions of the battle, admin_battle_* (docs/battle.md).
--   battle_region_places, battle_overtakes —
--     20261207210000_cc_battle_feed.sql: written by the trigger on season
--     points, read by get_battle_feed (docs/battle.md, «Лента и обгоны»).
--   apple_settings, apple_tokens, apple_token_revocations —
--     20261218120000_cc_apple_sign_in.sql: apple-auth (the service role) only
--     (docs/apple-sign-in.md).
--   hike_guides — 20261217120000_cc_hike_guides.sql: get_hike_guides for
--     everyone (published articles only), admin_hike_guides and the other
--     admin_ functions for the panel (docs/hike-guides.md).
--   chat_sends — 20261218140000_cc_app_chats.sql: which of the iOS app's
--     message ids were already answered; send_booking_message_once and the
--     other two «once» functions only (docs/booking-chat.md, «Приложение iOS»).
--   hotel_hosts, hotel_applications, hotels, hotel_units, hotel_unit_prices,
--     hotel_unit_blocks, hotel_requests, hotel_reviews, hotel_review_reports —
--     20261223040000_cc_hotels.sql: get_hotels, get_hotel and hotel_unit_calendar
--     for everyone, the other functions of the section for the signed in
--     (docs/hotels-plan.md).
--   tour_meeting — 20261218150000_cc_wallet_tickets.sql: the hour and the
--     coordinates of a tour's meeting point; set_tour_meeting and
--     get_tour_meeting for the organizer, my_tour_tickets for the traveller
--     (docs/ios-wallet.md).
--   game_runs — 20270103100000_cc_game.sql: the runs of «Галоп по джайлоо» and
--     «Отара»; game_start, game_finish, game_finish_otara and my_game for the one
--     who plays (docs/game.md).
create temp table grants_none (tbl text);
insert into grants_none values ('app_errors'), ('ops_alert_state'), ('tour_review_snapshots'),
  ('organizer_reply_templates'), ('organizer_reply_template_starts'), ('booking_attendance'),
  ('push_settings'), ('push_subscriptions'), ('push_notifications'),
  ('xp_ledger'), ('xp_rules'), ('xp_place_tags'), ('xp_events'), ('xp_restrictions'),
  ('organizer_league_discounts'), ('xp_booking_completions'), ('xp_auto_achievements'),
  ('battle_participants'), ('battle_seasons'), ('battle_season_points'), ('battle_point_rows'),
  ('battle_season_results'), ('battle_season_members'), ('battle_season_awards'),
  ('battle_region_places'), ('battle_overtakes'),
  ('apple_settings'), ('apple_tokens'), ('apple_token_revocations'),
  ('push_devices'), ('hike_guides'), ('chat_sends'), ('tour_meeting'),
  ('hotel_hosts'), ('hotel_applications'), ('hotels'), ('hotel_units'), ('hotel_unit_prices'),
  ('hotel_unit_blocks'), ('hotel_requests'), ('hotel_reviews'), ('hotel_review_reports'),
  ('game_runs');

-- What the roles have: the whole table, or the columns where they lack it.
create temp table grants_actual as
with rels as (
  select c.oid, c.relname::text as tbl
  from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
), roles (role) as (
  values ('anon'), ('authenticated')
), privs (priv) as (
  select unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']
    -- MAINTAIN exists since PostgreSQL 17; the project runs 17.
    || case when current_setting('server_version_num')::int >= 170000
            then array['MAINTAIN'] else '{}'::text[] end)
)
select rels.tbl, roles.role, privs.priv, '*' as col
from rels, roles, privs
where has_table_privilege(roles.role, rels.oid, privs.priv)
union all
select rels.tbl, roles.role, privs.priv, a.attname::text
from rels cross join roles cross join privs
join pg_attribute a on a.attrelid = rels.oid and a.attnum > 0 and not a.attisdropped
where privs.priv in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
  and not has_table_privilege(roles.role, rels.oid, privs.priv)
  and has_column_privilege(roles.role, rels.oid, a.attname, privs.priv);

create function pg_temp.grants_text(_rows text[]) returns text language sql as $$
  select string_agg(r, '; ' order by r) from unnest(_rows) r
$$;

select pg_temp.check(d.list is null,
  '5) anon and authenticated have no rights beyond the list' || coalesce(' — extra: ' || d.list, ''))
from (select pg_temp.grants_text(array_agg(format('%s %s on %s%s', role, priv, tbl,
        case when col = '*' then '' else ' (' || col || ')' end))) as list
      from (select * from grants_actual except select * from grants_allowed) e) d;

-- A column right is there too when the role has it on the whole table (the
-- check above reports that as too wide).
select pg_temp.check(d.list is null,
  '5) …and every right on the list is there (the site uses them)' || coalesce(' — missing: ' || d.list, ''))
from (select pg_temp.grants_text(array_agg(format('%s %s on %s%s', g.role, g.priv, g.tbl,
        case when g.col = '*' then '' else ' (' || g.col || ')' end))) as list
      from grants_allowed g
      where not exists (select 1 from grants_actual a
                        where a.tbl = g.tbl and a.role = g.role and a.priv = g.priv
                          and a.col in (g.col, '*'))) d;

select pg_temp.check(to_regclass('public.' || n.tbl) is not null
    and not exists (select 1 from grants_actual a where a.tbl = n.tbl)
    and not exists (select 1 from grants_allowed g where g.tbl = n.tbl),
  '5) anon and authenticated have no right at all on ' || n.tbl)
from grants_none n;

select pg_temp.check(d.list is null,
  '5) no sequence in public is granted to anon or authenticated' || coalesce(' — granted: ' || d.list, ''))
from (select pg_temp.grants_text(array_agg(format('%s %s on %s', r.role, p.priv, c.relname))) as list
      from pg_class c,
        (values ('anon'), ('authenticated')) r (role),
        (values ('USAGE'), ('SELECT'), ('UPDATE')) p (priv)
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
        and has_sequence_privilege(r.role, c.oid, p.priv)) d;

rollback;
