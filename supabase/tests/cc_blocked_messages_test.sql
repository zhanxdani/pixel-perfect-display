-- Tests for messages to blocked accounts —
-- supabase/migrations/20261224120000_cc_health_fixes.sql (docs/dual-mode.md; health audit HA-0081).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_blocked_messages_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».
--
-- A blocked account sees nobody's contacts on the site; neither does it get
-- them by the bot or by a letter.
begin;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if _ok is distinct from true then
    raise exception 'FAIL: %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.eq(_got anyelement, _want anyelement, _name text) returns void language plpgsql as $$
begin
  if _got is distinct from _want then
    raise exception 'FAIL: % — got «%», expected «%»', _name, _got, _want;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.act_as(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', _uid::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
end $$;

create function pg_temp.owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('b10c0000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.day(_n integer) returns date language sql stable as $$
  select (now() at time zone 'Asia/Bishkek')::date + _n $$;
-- What waits for a person: «queue kind», by their Telegram or their address.
create function pg_temp.mail(_n integer) returns text[] language sql stable as $$
  select array(
    select 'telegram ' || n.kind from public.telegram_notifications n where n.chat_id = 880000 + _n
    union all select 'telegram ' || n.kind from public.telegram_shop_notifications n where n.chat_id = 880000 + _n
    union all select 'letter ' || e.kind from public.booking_emails e where e.to_email = 'blk-' || _n || '@test.kg'
    order by 1) $$;
create function pg_temp.forget() returns void language sql as $$
  delete from public.telegram_notifications where id is not null;
  delete from public.telegram_shop_notifications where id is not null;
  delete from public.booking_emails where id is not null $$;
create function pg_temp.block(_n integer, _yes boolean) returns void language sql as $$
  update public.profiles set status = case when _yes then 'blocked' else 'active' end where id = pg_temp.u(_n) $$;

-- …1 a traveller, …2 an organizer, …3 a shop, …4 a host; all have the bot and letters on.
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'blk-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now() from generate_series(1, 4) n;
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message, notify_bookings)
select pg_temp.u(n), 880000 + n, 880000 + n, true, true from generate_series(1, 4) n;
insert into public.organizer_profiles (id, user_id, display_name, type, phone, whatsapp)
values (pg_temp.u(20), pg_temp.u(2), 'Тоо Жол', 'company', '+996 555 000 222', '+996 555 000 222');
insert into public.tours (id, organizer_id, slug, title, price_kgs, duration_hours, format, status, published_at)
values (pg_temp.u(21), pg_temp.u(20), 'blocked-test', 'Поход к водопаду', 3000, 8, 'group', 'published', now());
insert into public.shop_sellers (id, slug, name, kind, city, user_id, is_active, sort_order, whatsapp, address)
values (pg_temp.u(30), 'blocked-test', 'Прокат «Перевал»', 'both', 'Бишкек', pg_temp.u(3), true, 1, '996555000333', 'Чуй, 1');
insert into public.regions (id, name_ru, name_en, slug, names) values (pg_temp.u(40), 'Нарын (тест)', 'Naryn (test)', 'blk-naryn', '{}');
insert into public.hotel_hosts (id, user_id, name, whatsapp) values (pg_temp.u(41), pg_temp.u(4), 'Хозяин', '996555000444');
insert into public.hotels (id, host_id, slug, kind, title, region_id, place, address, photos, status, is_active)
values (pg_temp.u(42), pg_temp.u(41), 'blk-dom', 'guest_house', 'Дом', pg_temp.u(40), 'Кочкор', 'Улица Мира, 4',
  array['https://test.supabase.co/a.jpg'], 'published', true);
insert into public.hotel_units (id, hotel_id, kind, title, quantity, max_guests, price)
values (pg_temp.u(43), pg_temp.u(42), 'room', 'Номер', 10, 2, 3000);

update public.site_flags set audience = 'all' where key = 'hotels';

-- The traveller's requests, one for each place, and the answers to them.
create function pg_temp.requests(_n integer) returns void language plpgsql as $$
begin
  insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, contact_email, desired_date, status)
  values (pg_temp.u(_n + 1), pg_temp.u(21), pg_temp.u(1), 'Айжан', '+996 700 000 111', 'blk-1@test.kg', pg_temp.day(1), 'new');
  insert into public.shop_requests (id, seller_id, user_id, item_title, mode, price, quantity, total, name, phone, status)
  values (pg_temp.u(_n + 2), pg_temp.u(30), pg_temp.u(1), 'Палатка', 'buy', 5000, 1, 5000, 'Айжан', '+996 700 000 111', 'new');
  insert into public.hotel_requests (id, hotel_id, unit_id, user_id, hotel_title, unit_title, price_basis, meals, check_in, check_out,
    nights, quantity, guests, night_prices, total, name, phone)
  values (pg_temp.u(_n + 3), pg_temp.u(42), pg_temp.u(43), pg_temp.u(1), 'Дом', 'Номер', 'unit', 'none', pg_temp.day(10), pg_temp.day(11),
    1, 1, 2, array[3000], 3000, 'Айжан', '996700000111');
end $$;
create function pg_temp.answers(_n integer) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(pg_temp.u(2));
  perform public.change_booking_status(pg_temp.u(_n + 1), 'accepted');
  perform pg_temp.act_as(pg_temp.u(3));
  perform public.seller_set_shop_request_status(pg_temp.u(_n + 2), 'accepted', null);
  perform pg_temp.act_as(pg_temp.u(4));
  perform public.host_answer_hotel_request(pg_temp.u(_n + 3), 'accepted');
  perform pg_temp.owner();
  perform public.telegram_trip_reminders_enqueue();
end $$;

-- ---------- 1) a blocked traveller ----------
select pg_temp.requests(100);
select pg_temp.forget();
select pg_temp.answers(100);
select pg_temp.eq(pg_temp.mail(1), array['letter booking_accepted', 'letter hotel_request_status', 'telegram booking_accepted',
  'telegram hotel_request_status', 'telegram shop_request_status', 'telegram trip_reminder'],
  '1) an account that works gets the answers, with the contacts');
select pg_temp.requests(200);
select pg_temp.block(1, true);
select pg_temp.forget();
select pg_temp.answers(200);
select pg_temp.eq(pg_temp.mail(1), '{}'::text[], '1) a blocked one gets none: no phone of the organizer, no address');

-- A guest without an account still has the letter.
insert into public.bookings (id, tour_id, contact_name, contact_phone, contact_email, desired_date, status)
values (pg_temp.u(301), pg_temp.u(21), 'Гость', '+996 700 000 999', 'guest-blk@test.kg', pg_temp.day(5), 'new');
select pg_temp.act_as(pg_temp.u(2));
select public.change_booking_status(pg_temp.u(301), 'accepted');
select pg_temp.owner();
select pg_temp.eq((select array_agg(e.kind) from public.booking_emails e where e.to_email = 'guest-blk@test.kg'),
  array['booking_accepted'], '1) a guest without an account still gets the letter');

-- ---------- 2) a blocked organizer ----------
select pg_temp.block(1, false);
select pg_temp.block(2, true);
select pg_temp.forget();
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, contact_email, desired_date, status)
values (pg_temp.u(401), pg_temp.u(21), pg_temp.u(1), 'Айжан', '+996 700 000 111', 'blk-1@test.kg', pg_temp.day(7), 'new');
update public.bookings set status = 'cancelled' where id = pg_temp.u(401);
select pg_temp.eq(pg_temp.mail(2), '{}'::text[], '2) a blocked organizer gets nobody''s phone and email');
select pg_temp.check(cardinality(pg_temp.mail(1)) > 0, '2) …and the traveller is still told');

-- ---------- 3) the bot of a blocked account is not a way to reach it ----------
select pg_temp.check(public.shop_chat_of(pg_temp.u(3)) = 880003, '3) the chat of an account that works');
select pg_temp.block(3, true);
select pg_temp.check(public.shop_chat_of(pg_temp.u(3)) is null, '3) a blocked account has no chat');

-- ---------- 4) a new writer of a queue asks whether the account works ----------
-- The same mistake twice (HA-0047, HA-0081). A function that puts a message into
-- a queue checks the account itself, or is here with the reason.
select pg_temp.eq((
    select string_agg(p.proname, ', ' order by p.proname) from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.prosrc ~ 'insert into public\.(telegram_[a-z_]*notifications|booking_emails|push_notifications)'
      and p.prosrc !~ 'assert_active_user|is_active_user|status = ''active''|shop_chat_of'
      and p.proname <> all (array[
        '_hotel_email',            -- the address comes from _hotel_email_of, which checks
        'admin_send_legal_notice', -- the list comes from _legal_notice_recipients
        'whatsapp_request_confirm', -- the code of a login the person asked for
        -- Nobody's contacts in these: about the person's own tour, experience, chat.
        '_chat_notice', '_team_message_notify', '_tour_moderation_notify', '_xp_event_send', 'admin_save_tour'])),
  null, '4) every function that writes to people checks that the account is not blocked');

rollback;
