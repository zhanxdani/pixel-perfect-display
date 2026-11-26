-- Tests for the dual-mode model: 20260929215259_9fb03889-….sql (cc_dual_mode),
-- 20260930151634_45c37b82-….sql (cc_dual_mode_cleanup) and
-- 20260930151647_31de9a77-….sql (cc_dual_mode_audit_fixes).
--
-- Plain SQL, no pgTAP needed: run it with psql against a database where all
-- migrations are applied (local or a staging copy — not production):
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_dual_mode_test.sql
--
-- Everything runs in one transaction that is rolled back at the end. Each
-- check prints «PASS …»; the first failing check aborts with an error.
-- Users are simulated with `set local role authenticated` and the JWT
-- subject setting that auth.uid() reads.

begin;

-- ---------- helpers ----------
create function pg_temp.act_as(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', 'authenticated')::text end, true);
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

-- ---------- fixtures (as the migration owner) ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('d0000000-0000-0000-0000-000000000001', 'new-user@test.kg', '{"name": "Новый Пользователь"}', now()),
  ('d0000000-0000-0000-0000-000000000002', 'other-org@test.kg', '{"initial_mode": "organizer", "name": "Другой"}', now()),
  ('d0000000-0000-0000-0000-000000000003', 'admin@test.kg', '{"name": "Админ"}', now()),
  ('d0000000-0000-0000-0000-000000000004', 'blocked@test.kg', '{"initial_mode": "hacker"}', now()),
  ('d0000000-0000-0000-0000-000000000005', 'legacy-org@test.kg', '{"role": "organizer", "name": "Старый ключ"}', now()),
  ('d0000000-0000-0000-0000-000000000006', 'tourist@test.kg', '{"initial_mode": "tourist", "name": "Турист"}', now());

update public.profiles set is_admin = true where id = 'd0000000-0000-0000-0000-000000000003';
update public.profiles set status = 'blocked' where id = 'd0000000-0000-0000-0000-000000000004';

insert into public.regions (id, name_ru, name_en, slug)
values ('d1000000-0000-0000-0000-000000000001', 'Тестовая область', 'Test', 'test-region-dm');
insert into public.locations (id, region_id, name_ru, name_en, slug)
values ('d2000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 'Тест', 'Test', 'test-location-dm');

-- Another organizer with a published tour.
insert into public.organizer_profiles (id, user_id, display_name)
values ('d3000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000002', 'Другой организатор');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status, published_at, max_participants)
values ('d4000000-0000-0000-0000-000000000002', 'd3000000-0000-0000-0000-000000000002',
  'dm-other-tour', 'Чужой тур', 5000, 'published', now(), 10);
insert into public.tours (id, organizer_id, slug, title, price_kgs, status)
values ('d4000000-0000-0000-0000-000000000003', 'd3000000-0000-0000-0000-000000000002',
  'dm-other-draft', 'Чужой черновик', 5000, 'draft');

-- ---------- sign-up trigger ----------
select pg_temp.check(
  (select active_mode = 'tourist' and not is_admin
   from public.profiles where id = 'd0000000-0000-0000-0000-000000000001'),
  'sign-up without initial_mode → tourist, not admin');
select pg_temp.check(
  (select active_mode = 'organizer' from public.profiles where id = 'd0000000-0000-0000-0000-000000000002'),
  'sign-up with initial_mode = organizer → active_mode organizer');
select pg_temp.check(
  (select active_mode = 'tourist' from public.profiles where id = 'd0000000-0000-0000-0000-000000000004'),
  'sign-up with an unknown initial_mode → tourist');
select pg_temp.check(
  (select active_mode = 'tourist' from public.profiles where id = 'd0000000-0000-0000-0000-000000000005'),
  'the legacy metadata key «role» is ignored → tourist');
select pg_temp.check(
  not exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'role'),
  'profiles.role is dropped');
select pg_temp.check(
  not exists (select 1 from pg_proc where proname = 'admin_set_user_role'),
  'admin_set_user_role is dropped');
select pg_temp.check(
  not exists (select 1 from public.organizer_profiles
    where user_id in ('d0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000005')),
  'sign-up does not create an organizer profile');

-- ---------- 1) a new user is a tourist ----------
select pg_temp.act_as('d0000000-0000-0000-0000-000000000001');
select pg_temp.check(public.is_organizer() = false, '1) new user: is_organizer() = false');
select pg_temp.check(public.current_organizer_id() is null, '1) new user: current_organizer_id() is null');
select pg_temp.check(public.is_admin() = false, '1) new user: is_admin() = false');

-- ---------- 5) organizer mode needs an organizer profile ----------
select pg_temp.check_error($$select public.set_active_mode('organizer')$$,
  'после создания профиля организатора', '5) set_active_mode(organizer) without a profile fails');
select pg_temp.check_error($$select public.set_active_mode('guide')$$,
  'Неизвестный режим', 'set_active_mode rejects an unknown mode');
select public.set_active_mode('tourist');
select pg_temp.check(true, 'set_active_mode(tourist) works for everyone');

-- ---------- 2) become_organizer, then create a tour ----------
select pg_temp.check_error($$select public.become_organizer(display_name => ' ')$$,
  'от 2 до 120', 'become_organizer requires a name');
select pg_temp.check(
  public.become_organizer(display_name => 'Другой организатор', type => 'company',
    region_id => 'd1000000-0000-0000-0000-000000000001', city => 'Каракол',
    phone => '+996 555 000 111') is not null,
  '2) become_organizer returns the new profile id');
select pg_temp.check(public.is_organizer(), '2) is_organizer() = true after become_organizer');
select pg_temp.check(
  (select active_mode = 'organizer' from public.profiles where id = 'd0000000-0000-0000-0000-000000000001'),
  '2) become_organizer switches active_mode to organizer');
select pg_temp.check(
  (select slug = 'drugoi-organizator-2' from public.organizer_profiles
   where user_id = 'd0000000-0000-0000-0000-000000000001'),
  '2) slug is transliterated and gets -2 when taken');
select pg_temp.check_error($$select public.become_organizer(display_name => 'Ещё раз')$$,
  'уже создан', '2) a second organizer profile is refused');

select pg_temp.check(
  public.save_tour(null, jsonb_build_object('title', 'Мой тур', 'price_kgs', 7000)) is not null,
  '2) the new organizer can create a tour (save_tour)');
select public.set_active_mode('tourist');
select pg_temp.check(
  public.save_tour(null, jsonb_build_object('title', 'Тур в режиме туриста', 'price_kgs', 1)) is not null,
  'rights do not depend on active_mode: save_tour works in tourist mode too');
select public.set_active_mode('organizer');
select pg_temp.check(
  (select count(*) = 2 from public.tours t where t.organizer_id = public.current_organizer_id()),
  'the organizer sees their own tours');

-- ---------- 3) booking someone else's tour ----------
select pg_temp.check(
  public.create_booking('d4000000-0000-0000-0000-000000000002', 'Новый', '+996 555 123 456',
    null, current_date + 5, 2, null) is not null,
  '3) an organizer can book another organizer''s tour');

-- ---------- 4) no booking or review on one's own tour ----------
select pg_temp.act_as_system();
update public.tours set status = 'published', published_at = now(), max_participants = 5
where organizer_id = (select id from public.organizer_profiles
  where user_id = 'd0000000-0000-0000-0000-000000000001') and title = 'Мой тур';
-- A booking that could only exist through a bug or old data.
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at)
select 'd5000000-0000-0000-0000-000000000001', t.id, 'd0000000-0000-0000-0000-000000000001',
  'Сам себе', '+996 555 000 000', current_date - 3, 'completed', now()
from public.tours t where t.title = 'Мой тур';
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at)
select 'd5000000-0000-0000-0000-000000000002', t.id, 'd0000000-0000-0000-0000-000000000001',
  'Сам себе', '+996 555 000 000', current_date + 3, 'new', now()
from public.tours t where t.title = 'Мой тур';

select pg_temp.act_as('d0000000-0000-0000-0000-000000000001');
select pg_temp.check_error(
  $$select public.create_booking((select id from public.tours where title = 'Мой тур'),
    'Я', '+996 555 123 456', null, current_date + 5, 1, null)$$,
  'Нельзя оставить заявку на собственный тур', '4) no booking on one''s own tour');
select pg_temp.check_error(
  $$select public.create_review('d5000000-0000-0000-0000-000000000001', 5, 'Прекрасный тур, всем советую, было здорово!')$$,
  'Нельзя оставить отзыв на собственный тур', '4) no review on one''s own tour, even with a booking');
select pg_temp.check_error(
  $$select public.change_booking_status('d5000000-0000-0000-0000-000000000002', 'accepted')$$,
  'одновременно туристом и организатором', '4) one person cannot act as both sides of a booking');

-- ---------- change_booking_status: each side only its own actions ----------
select pg_temp.act_as('d0000000-0000-0000-0000-000000000002');
select pg_temp.check_error(
  $$select public.change_booking_status(
    (select id from public.bookings where tourist_id = 'd0000000-0000-0000-0000-000000000001'
       and tour_id = 'd4000000-0000-0000-0000-000000000002'), 'cancelled', 'не хочу')$$,
  'booking_transition_not_allowed', 'the tour owner cannot use the tourist''s «cancel new booking»');
select public.change_booking_status(
  (select id from public.bookings where tourist_id = 'd0000000-0000-0000-0000-000000000001'
     and tour_id = 'd4000000-0000-0000-0000-000000000002'), 'accepted');
select pg_temp.check(true, 'the tour owner accepts the booking');
select pg_temp.act_as('d0000000-0000-0000-0000-000000000001');
select pg_temp.check_error(
  $$select public.change_booking_status(
    (select id from public.bookings where tour_id = 'd4000000-0000-0000-0000-000000000002'
       and tourist_id = 'd0000000-0000-0000-0000-000000000001'), 'rejected', 'x')$$,
  'booking_transition_not_allowed', 'the tourist cannot use the organizer''s «reject»');

-- ---------- 6) admin_* functions are admins only ----------
select pg_temp.check_error($$select * from public.admin_overview_stats()$$, 'admin_only',
  '6) a regular user cannot call admin_overview_stats');
select pg_temp.check_error($$select public.admin_set_admin('d0000000-0000-0000-0000-000000000001', true)$$,
  'admin_only', '6) a regular user cannot grant themselves admin');
-- admin_list_users is open to moderators too (docs/moderators.md): a regular user gets moderator_only.
select pg_temp.check_error($$select * from public.admin_list_users()$$, 'moderator_only',
  '6) a regular user cannot list users');
select pg_temp.check_error($$update public.profiles set is_admin = true where id = auth.uid()$$,
  'permission denied', '6) is_admin is not writable directly');
select pg_temp.check_error($$update public.profiles set active_mode = 'organizer' where id = auth.uid()$$,
  'permission denied', 'active_mode is not writable directly');

select pg_temp.act_as('d0000000-0000-0000-0000-000000000003');
select pg_temp.check(public.is_admin(), 'the admin: is_admin() = true');
select pg_temp.check((select tourists >= 0 from public.admin_overview_stats()), 'the admin can call admin_overview_stats');
select pg_temp.check_error($$select public.admin_set_admin('d0000000-0000-0000-0000-000000000003', false)$$,
  'самого себя', 'an admin cannot remove their own admin flag');
select public.admin_set_admin('d0000000-0000-0000-0000-000000000002', true);
-- Admins read other profiles only through admin_list_users; check as system.
select pg_temp.act_as_system();
select pg_temp.check(
  (select is_admin from public.profiles where id = 'd0000000-0000-0000-0000-000000000002'),
  'admin_set_admin grants the flag');
select pg_temp.check(
  exists (select 1 from public.admin_audit_log where action = 'user.admin'
    and entity_id = 'd0000000-0000-0000-0000-000000000002'),
  'admin_set_admin writes admin_audit_log');
select pg_temp.act_as('d0000000-0000-0000-0000-000000000003');
select public.admin_set_admin('d0000000-0000-0000-0000-000000000002', false);
select pg_temp.act_as_system();
select pg_temp.check(
  (select not is_admin from public.profiles where id = 'd0000000-0000-0000-0000-000000000002'),
  'admin_set_admin revokes the flag');
select pg_temp.act_as('d0000000-0000-0000-0000-000000000003');
select pg_temp.check(
  (select role = 'organizer' from public.admin_list_users(_search => 'other-org@test.kg')),
  'admin_list_users derives the user type from the new model');

-- ---------- audit: nothing depends on active_mode ----------
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from pg_policies
    where coalesce(qual, '') || coalesce(with_check, '') ~* 'active_mode'),
  'audit: no RLS policy reads active_mode');
select pg_temp.check(
  (select coalesce(array_agg(p.proname::text order by p.proname), '{}')
   from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ~* 'active_mode')
  = array['become_organizer', 'handle_new_user', 'set_active_mode'],
  'audit: only the functions that set active_mode mention it (no permission check reads it)');

-- ---------- audit: a tourist without an organizer profile ----------
select pg_temp.act_as('d0000000-0000-0000-0000-000000000006');
select pg_temp.check_error($$select public.save_tour(null, jsonb_build_object('title', 'Хочу тур', 'price_kgs', 1))$$,
  'organizer_required', 'audit: a tourist cannot create a tour');
select pg_temp.check_error(
  $$select public.save_tour('d4000000-0000-0000-0000-000000000002', jsonb_build_object('title', 'Взлом'))$$,
  'organizer_required', 'audit: a tourist cannot change someone else''s tour through save_tour');
select pg_temp.check_error(
  $$update public.tours set title = 'Взлом' where id = 'd4000000-0000-0000-0000-000000000002'$$,
  'permission denied', 'audit: tours are not writable directly');
select pg_temp.check_error(
  $$insert into public.organizer_profiles (user_id, display_name) values (auth.uid(), 'В обход')$$,
  'permission denied', 'audit: organizer profiles are created only through become_organizer');
select pg_temp.check(
  not exists (select 1 from public.tours where id = 'd4000000-0000-0000-0000-000000000003'),
  'audit: a tourist does not see someone else''s draft');
select pg_temp.check(
  exists (select 1 from public.tours where id = 'd4000000-0000-0000-0000-000000000002'),
  'audit: a tourist sees published tours');
select pg_temp.check(
  not exists (select 1 from public.bookings),
  'audit: a tourist does not see other people''s bookings (and their contacts)');
select pg_temp.check_error($$select phone from public.organizer_profiles$$,
  'permission denied', 'audit: organizer contacts are not readable from the table');

-- ---------- audit: organizer contacts only for accepted / completed bookings ----------
select pg_temp.check(
  public.create_booking('d4000000-0000-0000-0000-000000000002', 'Турист', '+996 555 222 333',
    null, current_date + 7, 1, null) is not null,
  'audit: a tourist books a published tour');
select pg_temp.check(
  (select count(*) = 1 from public.bookings), 'audit: the tourist sees only their own booking');
select pg_temp.check(
  not exists (select 1 from public.my_booking_organizer_contacts()),
  'audit: no organizer contacts while the booking is new');
select pg_temp.act_as('d0000000-0000-0000-0000-000000000002');
select public.change_booking_status(
  (select id from public.bookings where tourist_id = 'd0000000-0000-0000-0000-000000000006'), 'accepted');
select pg_temp.act_as('d0000000-0000-0000-0000-000000000006');
select pg_temp.check(
  (select count(*) = 1 from public.my_booking_organizer_contacts()
   where booking_id = (select id from public.bookings where tourist_id = auth.uid())),
  'audit: organizer contacts appear once the booking is accepted — for this booking only');
select pg_temp.act_as('d0000000-0000-0000-0000-000000000002');
select public.change_booking_status(
  (select id from public.bookings where tourist_id = 'd0000000-0000-0000-0000-000000000006'), 'cancelled', 'Нет мест');
select pg_temp.act_as('d0000000-0000-0000-0000-000000000006');
select pg_temp.check(
  not exists (select 1 from public.my_booking_organizer_contacts()),
  'audit: contacts disappear when the booking is cancelled');

-- ---------- audit: tour photos cannot be listed across organizers ----------
select pg_temp.act_as_system();
insert into storage.objects (bucket_id, name) values
  ('tour-media', 'd0000000-0000-0000-0000-000000000002/draft-photo.jpg'),
  ('avatars', 'd0000000-0000-0000-0000-000000000006/avatar.jpg');
select pg_temp.act_as('d0000000-0000-0000-0000-000000000006');
select pg_temp.check(
  not exists (select 1 from storage.objects where bucket_id = 'tour-media'),
  'audit: other organizers'' tour photos are not listable');
select pg_temp.act_as('d0000000-0000-0000-0000-000000000002');
select pg_temp.check(
  (select count(*) = 1 from storage.objects where bucket_id = 'tour-media'),
  'audit: an organizer lists their own tour photos');

-- ---------- audit: admin_* only with is_admin() (or is_moderator(), docs/moderators.md) ----------
select pg_temp.act_as('d0000000-0000-0000-0000-000000000006');
do $$
declare
  _f record;
  _n integer := 0;
  _c integer;
begin
  for _f in
    select p.oid::regprocedure as sig, p.proname, p.pronargs, p.proretset
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%'
  loop
    -- The panel's badges (eSIM, drizzle 0022; the shop, cc_shop): anyone but
    -- an admin gets 0, no error.
    if _f.proname in ('admin_esim_waiting', 'admin_shop_new_count') then
      execute format('select public.%I()', _f.proname) into _c;
      if _c <> 0 then
        raise exception 'FAIL: % counted for a regular user', _f.sig;
      end if;
      _n := _n + 1;
      continue;
    end if;
    begin
      execute format('select %s %s.%I(%s)',
        case when _f.proretset then '* from' else '' end, 'public', _f.proname,
        (select coalesce(string_agg('null', ', '), '') from generate_series(1, _f.pronargs)));
      raise exception 'FAIL: % ran for a regular user', _f.sig;
    exception when others then
      if sqlerrm not in ('admin_only: Только для администратора',
                         'moderator_only: Только для модератора или администратора') then
        raise exception 'FAIL: % — unexpected error for a regular user: %', _f.sig, sqlerrm;
      end if;
    end;
    _n := _n + 1;
  end loop;
  raise notice 'PASS audit: all % admin_* functions refuse a regular user (admin or moderator only)', _n;
end $$;
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname like 'admin\_%' and has_function_privilege('anon', p.oid, 'execute')),
  'audit: guests cannot execute admin_* functions');
-- Later features add their own public readers (eSIM, partners, the shop, …),
-- each tested with its feature: here the dual-mode helpers are still there for
-- guests, and nothing of the staff's is. The exact list of what guests run is
-- in cc_guest_functions_test.sql.
select pg_temp.check(
  array['about_public_settings', 'contest_is_admin', 'contest_is_visible', 'contest_news_unsubscribe', 'get_active_contest_banner',
      'get_contest_entries', 'get_contest_entry', 'get_contest_page', 'get_contests', 'get_entry_comments',
      'get_hero_data', 'get_home_feed', 'get_live_feed', 'get_organizer_page', 'get_similar_tours', 'get_tour_cards', 'get_tour_page',
      'is_active_organizer', 'is_active_user', 'search_tours', 'tour_reviews', 'tour_reviews_by_slug']
  <@ (select array_agg(p.proname::text) from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef
     and has_function_privilege('anon', p.oid, 'execute')),
  'audit: guests execute the public read helpers (about, carousels, i18n, contests, living home)');
select pg_temp.check(
  not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
    and (p.proname like 'admin\_%' or p.proname like 'staff\_%' or p.proname like 'moderator\_%'
         or p.proname like 'assert\_%')
    and has_function_privilege('anon', p.oid, 'execute')),
  'audit: guests execute no admin_, staff_, moderator_ or assert_ function');

-- ---------- blocked accounts can do nothing ----------
select pg_temp.act_as('d0000000-0000-0000-0000-000000000004');
select pg_temp.check_error($$select public.become_organizer(display_name => 'Заблокированный')$$,
  'заблокирован', 'a blocked user cannot become an organizer');
select pg_temp.check_error($$select public.set_active_mode('tourist')$$, 'заблокирован',
  'a blocked user cannot switch modes');
select pg_temp.check_error(
  $$select public.create_booking('d4000000-0000-0000-0000-000000000002', 'Я', '+996 555 123 456',
    null, current_date + 5, 1, null)$$,
  'заблокирован', 'a blocked user cannot book');
update public.profiles set name = 'новое имя' where id = auth.uid();
select pg_temp.act_as_system();
select pg_temp.check(
  (select name is distinct from 'новое имя' from public.profiles
   where id = 'd0000000-0000-0000-0000-000000000004'),
  'a blocked user cannot edit their profile');
update public.profiles set status = 'blocked' where id = 'd0000000-0000-0000-0000-000000000001';
select pg_temp.act_as('d0000000-0000-0000-0000-000000000001');
select pg_temp.check_error($$select public.save_tour(null, jsonb_build_object('title', 'Ещё тур', 'price_kgs', 1))$$,
  'organizer_required', 'a blocked organizer cannot save tours');
select pg_temp.check(public.is_admin() = false, 'a blocked admin-less user is not admin');
select pg_temp.act_as_system();
update public.profiles set status = 'blocked' where id = 'd0000000-0000-0000-0000-000000000003';
select pg_temp.act_as('d0000000-0000-0000-0000-000000000003');
select pg_temp.check(public.is_admin() = false, 'a blocked admin loses admin rights');
select pg_temp.act_as_system();
update public.profiles set status = 'active'
where id in ('d0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000003');

-- A blocked organizer: no bookings on their tours, so no tourists' contacts.
select pg_temp.act_as('d0000000-0000-0000-0000-000000000002');
select pg_temp.check(
  exists (select 1 from public.bookings where tour_id = 'd4000000-0000-0000-0000-000000000002'),
  'an active organizer sees the bookings on their tours');
select pg_temp.act_as_system();
update public.profiles set status = 'blocked' where id = 'd0000000-0000-0000-0000-000000000002';
select pg_temp.act_as('d0000000-0000-0000-0000-000000000002');
select pg_temp.check(
  not exists (select 1 from public.bookings where tour_id = 'd4000000-0000-0000-0000-000000000002'),
  'a blocked organizer no longer sees the bookings (tourists'' contacts)');
select pg_temp.check_error(
  $$select public.change_booking_status(
    (select id from public.bookings where tourist_id = 'd0000000-0000-0000-0000-000000000001'
       and tour_id = 'd4000000-0000-0000-0000-000000000002'), 'completed')$$,
  'заблокирован', 'a blocked organizer cannot change bookings');
select pg_temp.check_error(
  $$select public.set_tour_hidden('d4000000-0000-0000-0000-000000000002', true)$$,
  'tour_not_found', 'a blocked organizer cannot hide tours');
select pg_temp.act_as_system();
update public.profiles set status = 'active' where id = 'd0000000-0000-0000-0000-000000000002';

-- A blocked tourist: no organizers' contacts, no reviews, no reports, no file changes.
select pg_temp.act_as('d0000000-0000-0000-0000-000000000001');
select pg_temp.check(
  exists (select 1 from public.my_booking_organizer_contacts()),
  'an active tourist sees the organizer''s contacts for an accepted booking');
select pg_temp.act_as_system();
update public.profiles set status = 'blocked' where id in
  ('d0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000006');
select pg_temp.act_as('d0000000-0000-0000-0000-000000000001');
select pg_temp.check(
  not exists (select 1 from public.my_booking_organizer_contacts()),
  'a blocked tourist no longer gets organizers'' contacts');
select pg_temp.check_error(
  $$select public.report_review(gen_random_uuid(), 'spam', null)$$,
  'заблокирован', 'a blocked user cannot report reviews');
select pg_temp.check_error($$select public.delete_own_account()$$,
  'заблокирован', 'a blocked user cannot delete the account to dodge the block');
select pg_temp.act_as('d0000000-0000-0000-0000-000000000006');
delete from storage.objects where bucket_id = 'avatars';
select pg_temp.act_as_system();
select pg_temp.check(
  exists (select 1 from storage.objects where name = 'd0000000-0000-0000-0000-000000000006/avatar.jpg'),
  'a blocked user cannot delete files');
update public.profiles set status = 'active' where id in
  ('d0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000006');

rollback;
