-- Tests for the letters and the phone notifications of «Отели» —
-- supabase/migrations/20261224100000_cc_hotels_answers.sql (docs/hotels-plan.md, О6).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_hotels_answers_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».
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

create function pg_temp.check_error(_sql text, _code text, _name text) returns void language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    if position(_code in sqlerrm) = 0 then
      raise exception 'FAIL: % — unexpected error: %', _name, sqlerrm;
    end if;
    raise notice 'PASS % (%)', _name, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % — no error, expected «%»', _name, _code;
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

-- …1 the team (Telegram), …2 a host with an address only, …3 a host with
-- letters off and no Telegram, …4 a guest with a phone, …5 a guest with letters
-- and booking notifications off, …6 a guest who came by Telegram (no address),
-- …7 a host with both, …8 a guest who leaves.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7e000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;
create function pg_temp.id(_name text) returns uuid language sql stable as $$ select id from ids where name = _name $$;
create function pg_temp.keep(_name text, _id uuid) returns void language sql as $$ insert into ids values (_name, _id) $$;

delete from public.telegram_shop_notifications;
delete from public.booking_emails;
delete from public.push_notifications;
update public.site_flags set audience = 'all' where key = 'hotels';

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), case when n = 6 then 'tg79000006@users.tourricon.app' else 'ha-' || n || '@test.kg' end,
  jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 8) n;
select pg_temp.check(public.booking_email_of(pg_temp.u(6)) is null, '0) an account made by Telegram has no address');
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set notify_email = false where id in (pg_temp.u(3), pg_temp.u(5));
update public.profiles set push_bookings = false where id = pg_temp.u(5);
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
select pg_temp.u(n), 790000 + n, 790000 + n, true from unnest(array[1, 6, 7]) n;
insert into public.push_devices (user_id, token, lang)
select pg_temp.u(n), repeat(n::text, 64), 'en' from unnest(array[4, 5]) n;

insert into public.regions (id, name_ru, name_en, slug, names)
values ('7e100000-0000-4000-8000-000000000001', 'Нарын (тест)', 'Naryn (test)', 'ha-test-naryn', '{}');
-- A host, one property of theirs and one kind of place there: ten rooms, 3000 a night.
create function pg_temp.property(_n integer) returns void language plpgsql as $$
declare
  _host uuid;
  _hotel uuid;
  _unit uuid;
begin
  insert into public.hotel_hosts (user_id, name, whatsapp) values (pg_temp.u(_n), 'Владелец ' || _n, '99655500000' || _n)
  returning id into _host;
  insert into public.hotels (host_id, slug, kind, title, title_en, region_id, place, address, photos, status, is_active)
  values (_host, 'ha-dom-' || _n, 'guest_house', 'Дом ' || _n, 'House ' || _n, '7e100000-0000-4000-8000-000000000001',
    'Кочкор', 'Улица Мира, ' || _n, array['https://test.supabase.co/a.jpg'], 'published', true)
  returning id into _hotel;
  insert into public.hotel_units (hotel_id, kind, title, title_en, quantity, max_guests, price)
  values (_hotel, 'room', 'Номер', 'Room', 10, 2, 3000) returning id into _unit;
  perform pg_temp.keep('host' || _n, _host);
  perform pg_temp.keep('unit' || _n, _unit);
end $$;
select pg_temp.property(n) from unnest(array[2, 3, 7]) n;

-- A guest asks a host for two nights, _in days from today.
create function pg_temp.ask(_name text, _guest integer, _host integer, _in integer default 10, _lang text default 'ru')
returns void language plpgsql as $$
declare
  _day date := public._hotel_today() + _in;
begin
  perform pg_temp.act_as(pg_temp.u(_guest));
  perform pg_temp.keep(_name, public.submit_hotel_request(pg_temp.id('unit' || _host), _day, _day + 2,
    1, 2, 6000, 'Гость ' || _guest, '0555 111 00' || _guest, 'Приедем поздно', _lang));
  perform pg_temp.owner();
end $$;
create function pg_temp.answer(_name text, _host integer, _status text, _message text default null) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(pg_temp.u(_host));
  perform public.host_answer_hotel_request(pg_temp.id(_name), _status, _message);
  perform pg_temp.owner();
end $$;
-- The letters about a request: «kind → address (language)».
create function pg_temp.letters(_name text) returns text language sql stable as $$
  select string_agg(e.kind || coalesce(':' || (e.data ->> 'status'), '') || ' → ' || split_part(e.to_email, '@', 1) || ' (' || e.lang || ')', ', '
    order by e.kind, e.dedupe_key)
  from public.booking_emails e where e.hotel_request_id = pg_temp.id(_name) $$;
create function pg_temp.pushes(_name text) returns text language sql stable as $$
  select string_agg(n.kind || ':' || (n.data ->> 'status'), ', ' order by n.dedupe_key)
  from public.push_notifications n where n.data ->> 'request_id' = pg_temp.id(_name)::text $$;
create function pg_temp.bot(_name text) returns text language sql stable as $$
  select string_agg(n.kind || ' → ' || right(n.user_id::text, 1) || case when (n.data ->> 'for_staff')::boolean then ' (staff)' else '' end, ', '
    order by n.kind, n.user_id)
  from public.telegram_shop_notifications n where n.data ->> 'request_id' = pg_temp.id(_name)::text $$;

-- ====================================================================
-- 1) A new request: to the owner by letter, to the team when there is nowhere to write
-- ====================================================================
select pg_temp.ask('a', 4, 2, 10, 'en');
select pg_temp.eq(pg_temp.letters('a'), 'hotel_request_new → ha-2 (ru)', '1) a host without Telegram gets a letter');
select pg_temp.eq(pg_temp.bot('a'), null, '1) … and the team is not asked to answer for them');
select pg_temp.eq((select row(e.data ->> 'hotel_title', e.data ->> 'unit_title', e.data ->> 'name', e.data ->> 'phone', e.data ->> 'comment',
    e.data ->> 'nights', e.data ->> 'total')::text from public.booking_emails e where e.hotel_request_id = pg_temp.id('a')),
  '("Дом 2",Номер,"Гость 4","0555 111 004","Приедем поздно",2,6000)', '1) … with all they need to answer');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.eq((select (r #>> '{host,needs_staff}') from jsonb_array_elements(public.staff_hotel_requests('new')) r
  where (r ->> 'id')::uuid = pg_temp.id('a')), 'false', '1) … the admin page says the same');
select pg_temp.owner();

select pg_temp.ask('b', 4, 3);
select pg_temp.eq(pg_temp.letters('b'), null, '1) letters are off: none');
select pg_temp.eq(pg_temp.bot('b'), 'hotel_request_new → 1 (staff)', '1) … the team answers');

select pg_temp.ask('c', 4, 7);
select pg_temp.eq(pg_temp.letters('c') || ' | ' || pg_temp.bot('c'), 'hotel_request_new → ha-7 (ru) | hotel_request_new → 7',
  '1) a host with both gets both');

-- An address nobody has confirmed may be a stranger's: the guest's name and phone do not go there.
update auth.users set email_confirmed_at = null where id = pg_temp.u(2);
select pg_temp.ask('unconfirmed', 8, 2, 30);
select pg_temp.eq(pg_temp.letters('unconfirmed'), null, '1) the host''s address is not confirmed: no letter');
select pg_temp.eq(pg_temp.bot('unconfirmed'), 'hotel_request_new → 1 (staff)', '1) … the team answers');
update auth.users set email_confirmed_at = now() where id = pg_temp.u(2);
delete from public.telegram_shop_notifications where data ->> 'request_id' = pg_temp.id('unconfirmed')::text;
delete from public.hotel_requests where id = pg_temp.id('unconfirmed');

-- ====================================================================
-- 2) The answer reaches the guest without Telegram
-- ====================================================================
select pg_temp.answer('a', 2, 'accepted', 'Ждём вас');
select pg_temp.eq(pg_temp.letters('a'), 'hotel_request_new → ha-2 (ru), hotel_request_status:accepted → ha-4 (en)',
  '2) accepted: a letter in the language of the request');
select pg_temp.eq((select row(e.data ->> 'hotel_title', e.data ->> 'unit_title', e.data ->> 'address', e.data ->> 'whatsapp', e.data ->> 'message')::text
  from public.booking_emails e where e.hotel_request_id = pg_temp.id('a') and e.kind = 'hotel_request_status'),
  '("House 2",Room,"Улица Мира, 2",996555000002,"Ждём вас")', '2) … with the address and the WhatsApp');
select pg_temp.eq(pg_temp.pushes('a'), 'hotel_request_status:accepted', '2) … and a notification on the phone');
select pg_temp.eq((select n.data - 'request_id' from public.push_notifications n where n.data ->> 'request_id' = pg_temp.id('a')::text),
  jsonb_build_object('status', 'accepted', 'hotel', '{"ru": "Дом 2", "en": "House 2", "ky": null}'::jsonb,
    'date', public._hotel_today() + 10, 'path', '/account/bookings?tab=hotels', 'localized', true),
  '2) … that says which place, when and opens «Мои заявки»; no address in it');

select pg_temp.answer('b', 3, 'rejected', 'Ремонт');
select pg_temp.eq(pg_temp.letters('b') || ' | ' || pg_temp.pushes('b'),
  'hotel_request_status:rejected → ha-4 (ru) | hotel_request_status:rejected', '2) rejected');
select pg_temp.eq((select row(e.data ->> 'message', e.data ? 'address', e.data ? 'whatsapp')::text from public.booking_emails e
  where e.hotel_request_id = pg_temp.id('b')), '(Ремонт,f,f)', '2) … with the reason, without the address');
select pg_temp.answer('a', 2, 'cancelled', 'Прорвало трубу');
select pg_temp.eq(pg_temp.pushes('a'), 'hotel_request_status:accepted, hotel_request_status:cancelled', '2) cancelled by the host');
select pg_temp.check(pg_temp.letters('a') like '%hotel_request_status:cancelled → ha-4 (en)%', '2) … by letter, too');

-- Nobody answered until the day of arrival.
update public.hotel_requests set check_in = public._hotel_today(), check_out = public._hotel_today() + 2 where id = pg_temp.id('c');
select pg_temp.eq(public.hotels_expire(), 1, '2) the day has come');
select pg_temp.check(pg_temp.letters('c') like '%hotel_request_status:expired → ha-4 (ru)%'
  and pg_temp.pushes('c') = 'hotel_request_status:expired', '2) expired: the guest hears of it');
select pg_temp.eq(public.hotels_expire(), 0, '2) … once');

-- What the guest has switched off stays off.
select pg_temp.ask('d', 5, 2);
select pg_temp.answer('d', 2, 'accepted');
select pg_temp.eq(pg_temp.letters('d'), 'hotel_request_new → ha-2 (ru)', '2) letters off: none');
select pg_temp.eq(pg_temp.pushes('d'), null, '2) notifications about bookings off: none');
select pg_temp.ask('e', 6, 2);
select pg_temp.answer('e', 2, 'accepted');
select pg_temp.eq(pg_temp.letters('e') || ' | ' || pg_temp.bot('e'), 'hotel_request_new → ha-2 (ru) | hotel_request_status → 6',
  '2) no address: the bot alone');

-- The guest does not come: the host without Telegram learns it, too.
select pg_temp.act_as(pg_temp.u(6));
select public.cancel_hotel_request(pg_temp.id('e'));
select pg_temp.owner();
select pg_temp.eq((select e.to_email || ' ' || (e.data ->> 'was') from public.booking_emails e
  where e.hotel_request_id = pg_temp.id('e') and e.kind = 'hotel_request_cancelled'), 'ha-2@test.kg accepted', '2) the guest cancelled: a letter to the host');

-- ====================================================================
-- 3) A day without an answer: one reminder
-- ====================================================================
create function pg_temp.age(_name text, _hours integer) returns void language sql as $$
  update public.hotel_requests set created_at = now() - make_interval(hours => _hours) where id = pg_temp.id(_name) $$;
select pg_temp.ask('r1', 4, 2);
select pg_temp.ask('r2', 4, 3);
select pg_temp.ask('r3', 4, 7);
select pg_temp.age(n, 23) from unnest(array['r1', 'r2', 'r3']) n;
select pg_temp.eq(public.hotels_remind(), 0, '3) less than a day: nothing yet');
select pg_temp.age(n, 25) from unnest(array['r1', 'r2']) n;
select pg_temp.eq(public.hotels_remind(), 2, '3) a day has passed');
select pg_temp.eq(pg_temp.letters('r1'), 'hotel_request_new → ha-2 (ru), hotel_request_reminder → ha-2 (ru)', '3) the host is reminded by letter');
select pg_temp.eq((select e.data ->> 'name' || ', ' || (e.data ->> 'phone') from public.booking_emails e
  where e.hotel_request_id = pg_temp.id('r1') and e.kind = 'hotel_request_reminder'), 'Гость 4, 0555 111 004', '3) … with the guest''s number');
select pg_temp.eq(pg_temp.bot('r2'), 'hotel_request_new → 1 (staff), hotel_request_reminder → 1 (staff)', '3) nowhere to write: the team is reminded');
select pg_temp.eq(public.hotels_remind(), 0, '3) once');
select pg_temp.age('r3', 25);
select pg_temp.answer('r3', 7, 'accepted');
select pg_temp.eq(public.hotels_remind(), 0, '3) an answered request reminds nobody');
select pg_temp.ask('r4', 5, 7);
select pg_temp.age('r4', 25);
update public.hotel_requests set check_in = public._hotel_today(), check_out = public._hotel_today() + 2 where id = pg_temp.id('r4');
select pg_temp.eq(public.hotels_remind(), 0, '3) the day of arrival: too late to answer');

-- A blocked host hears nothing: neither by letter nor from the bot.
select public.hotels_expire();
select pg_temp.ask('r5', 5, 7);
update public.profiles set status = 'blocked' where id = pg_temp.u(7);
select pg_temp.age('r5', 25);
select pg_temp.eq(public.hotels_remind(), 1, '3) a blocked host …');
select pg_temp.eq(pg_temp.letters('r5') || ' | ' || pg_temp.bot('r5'),
  'hotel_request_new → ha-7 (ru) | hotel_request_new → 7, hotel_request_reminder → 1 (staff)', '3) … the team instead');
update public.profiles set status = 'active' where id = pg_temp.u(7);

-- ====================================================================
-- 4) The queues: a sender gets only what it can write
-- ====================================================================
select pg_temp.check_error(format($$insert into public.booking_emails (dedupe_key, kind, to_email) values ('x', %L, 'x@test.kg')$$, k),
  'booking_emails_subject_check', '4) a letter without its request: ' || k)
from unnest(array['hotel_request_new', 'hotel_request_status', 'booking_new']) k;
select pg_temp.check_error(format($$insert into public.booking_emails (dedupe_key, kind, to_email, hotel_request_id)
  values ('x', 'tour_published', 'x@test.kg', %L)$$, pg_temp.id('r1')), 'booking_emails_subject_check', '4) a letter about a tour is not about a stay');

create function pg_temp.kinds(_jobs jsonb) returns text language sql stable as $$
  select string_agg(distinct j ->> 'kind', ', ' order by j ->> 'kind') from jsonb_array_elements(_jobs) j $$;
select pg_temp.eq(pg_temp.kinds(public.booking_emails_claim(100, true, true, true)), null, '4) the former booking-emails takes none of these');
select pg_temp.eq(pg_temp.kinds(public.booking_emails_claim(100, true, true, true, true)),
  'hotel_request_cancelled, hotel_request_new, hotel_request_reminder, hotel_request_status', '4) the new one takes them all');
select pg_temp.eq(pg_temp.kinds(public.push_notifications_claim(100)), null, '4) the former push-notify takes none');
create temp table pushed as select public.push_notifications_claim(100, true) as jobs;
select pg_temp.eq((select pg_temp.kinds(jobs) from pushed), 'hotel_request_status', '4) the new one does');
select pg_temp.eq((select jobs #>> '{0,devices,0,lang}' from pushed), 'en', '4) … with the phones');

-- ====================================================================
-- 5) An account leaves: its letters go
-- ====================================================================
select pg_temp.ask('g', 8, 7);
select pg_temp.age('g', 25);
select public.hotels_remind();
select pg_temp.answer('g', 7, 'rejected', 'Занято');
select pg_temp.check(pg_temp.letters('g') like 'hotel_request_new → ha-7 (ru), hotel_request_reminder → ha-7 (ru), hotel_request_status:rejected → ha-8%',
  '5) three letters about a guest');
select pg_temp.act_as(pg_temp.u(8));
select public.delete_own_account();
select pg_temp.owner();
select pg_temp.eq(pg_temp.letters('g'), null, '5) the guest leaves: no letters about them, to anybody');
select pg_temp.eq((select string_agg(distinct concat_ws('|', n.data ->> 'name', n.data ->> 'phone', n.data ->> 'comment'), ', ')
  from public.telegram_shop_notifications n where n.data ->> 'request_id' = pg_temp.id('g')::text and n.kind <> 'hotel_request_status'),
  'Аккаунт удалён', '5) … and the reminder in the bot does not name them');

select pg_temp.answer('r1', 2, 'rejected', 'Уезжаю');
select pg_temp.check((select e.data ?& array['address', 'whatsapp'] from public.booking_emails e where e.hotel_request_id = pg_temp.id('d')
  and e.kind = 'hotel_request_status') is null and pg_temp.letters('a') like '%accepted%', '5) before the host leaves the guest''s letter is there');
update public.hotel_requests set check_in = public._hotel_today() - 5, check_out = public._hotel_today() - 3 where id = pg_temp.id('d');
select pg_temp.act_as(pg_temp.u(2));
select public.delete_own_account();
select pg_temp.owner();
select pg_temp.eq(pg_temp.letters('a'), 'hotel_request_status:accepted → ha-4 (en), hotel_request_status:cancelled → ha-4 (en)',
  '5) the host leaves: no letters to them');
select pg_temp.check(not exists (select 1 from public.booking_emails e where e.hotel_request_id = pg_temp.id('a')
  and e.data ?| array['address', 'whatsapp']), '5) … and the guest''s letters have neither their address nor their number');

-- ====================================================================
-- 5a) The host cancels while the guest is there (health audit HA-0094)
-- ====================================================================
-- The guest cannot cancel after the arrival, the host can. The guest has stayed:
-- the address and the review are theirs as with a request nobody cancelled.
create function pg_temp.stay(_name text, _from integer, _to integer) returns void language sql as $$
  update public.hotel_requests set check_in = public._hotel_today() + _from, check_out = public._hotel_today() + _to
  where id = pg_temp.id(_name) $$;
-- Days pass after an answer.
create function pg_temp.pass(_name text, _days integer) returns void language sql as $$
  update public.hotel_requests set check_in = check_in - _days, check_out = check_out - _days,
    status_at = status_at - make_interval(days => _days) where id = pg_temp.id(_name) $$;
create function pg_temp.mine(_guest integer, _name text) returns jsonb language plpgsql as $$
declare _r jsonb;
begin
  perform pg_temp.act_as(pg_temp.u(_guest));
  select x into _r from jsonb_array_elements(public.my_hotel_requests()) x where (x ->> 'id')::uuid = pg_temp.id(_name);
  perform pg_temp.owner();
  return _r;
end $$;
create function pg_temp.review(_guest integer, _name text) returns text language plpgsql as $$
declare _said text := 'ok';
begin
  perform pg_temp.act_as(pg_temp.u(_guest));
  begin
    perform public.submit_hotel_review(pg_temp.id(_name), 2, null);
  exception when others then
    _said := split_part(sqlerrm, ':', 1);
  end;
  perform pg_temp.owner();
  return _said;
end $$;
select pg_temp.ask('during', 4, 7, 40);
select pg_temp.answer('during', 7, 'accepted');
select pg_temp.stay('during', -1, 1);
select pg_temp.answer('during', 7, 'cancelled', 'Освободите номер');
select pg_temp.eq(pg_temp.mine(4, 'during') #>> '{contacts,address}', 'Улица Мира, 7', '5a) cancelled during the stay: the guest keeps the address');
select pg_temp.eq(pg_temp.mine(4, 'during') ->> 'can_review', 'false', '5a) … no review before the day of leaving');
select pg_temp.eq(pg_temp.review(4, 'during'), 'hotels_review_not_yet', '5a) … the base says the same');
select pg_temp.pass('during', 1);
select pg_temp.eq(pg_temp.mine(4, 'during') ->> 'can_review', 'true', '5a) from the day of leaving there is a review');
select pg_temp.pass('during', 60);
select pg_temp.eq(pg_temp.review(4, 'during'), 'hotels_review_too_late', '5a) … for 60 days');
select pg_temp.pass('during', -60);
select pg_temp.eq(pg_temp.review(4, 'during'), 'ok', '5a) … the base takes it');
select pg_temp.eq(pg_temp.mine(4, 'during') ->> 'can_review', 'false', '5a) … once');
-- «Изменить» on the site is shown by the same rule as update_hotel_review keeps.
select pg_temp.eq(pg_temp.mine(4, 'during') #>> '{review,can_edit}', 'true', '5a) a fresh review can be edited');
update public.hotel_reviews set created_at = now() - interval '7 days 1 minute' where request_id = pg_temp.id('during');
select pg_temp.eq(pg_temp.mine(4, 'during') #>> '{review,can_edit}', 'false', '5a) … for seven days');

select pg_temp.ask('first_day', 4, 7, 45);
select pg_temp.answer('first_day', 7, 'accepted');
select pg_temp.stay('first_day', 0, 2);
select pg_temp.answer('first_day', 7, 'cancelled', 'Номер занят');
select pg_temp.pass('first_day', 2);
select pg_temp.eq(pg_temp.review(4, 'first_day'), 'ok', '5a) cancelled on the day of arrival: a review, too');
select pg_temp.eq(public._hotel_guest_stayed(jsonb_populate_record(null::public.hotel_requests, '{"status": "cancelled"}'))::text,
  'false', '5a) cancelled, by whom and when is not written: not a stay');

select pg_temp.ask('before', 4, 7, 50);
select pg_temp.answer('before', 7, 'accepted');
select pg_temp.answer('before', 7, 'cancelled', 'Ремонт');
select pg_temp.eq(pg_temp.mine(4, 'before') -> 'contacts', 'null'::jsonb, '5a) cancelled before the arrival: no address');
select pg_temp.pass('before', 60);
select pg_temp.eq(pg_temp.mine(4, 'before') ->> 'can_review' || ' ' || pg_temp.review(4, 'before'), 'false hotels_review_not_yet',
  '5a) … and no review: nobody stayed');

select pg_temp.ask('guest_off', 6, 7, 55);
select pg_temp.answer('guest_off', 7, 'accepted');
select pg_temp.act_as(pg_temp.u(6));
select public.cancel_hotel_request(pg_temp.id('guest_off'));
select pg_temp.owner();
select pg_temp.stay('guest_off', -2, 0);
select pg_temp.eq(pg_temp.review(6, 'guest_off'), 'hotels_review_not_yet', '5a) a guest who cancelled does not rate the place');

-- ====================================================================
-- 6) Rights
-- ====================================================================
select pg_temp.check(not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute'), '6) closed: ' || f)
from unnest(array['public._hotel_email_of(uuid)', 'public._hotel_email(uuid, text, text, text, jsonb)', 'public.hotels_remind()',
  'public._hotel_guest_notify(public.hotel_requests, text, jsonb)', 'public._hotel_host_reachable(public.hotel_hosts)',
  'public._hotel_host_notify(uuid, text, text, jsonb)', 'public._hotel_guest_stayed(public.hotel_requests)', 'public.hotels_expire()', 'public._profiles_forget_hotel_messages()',
  'public.booking_emails_claim(integer, boolean, boolean, boolean, boolean)', 'public.push_notifications_claim(integer, boolean)']) f;
select pg_temp.check(has_function_privilege('service_role', f, 'execute'), '6) for the senders: ' || f)
from unnest(array['public.booking_emails_claim(integer, boolean, boolean, boolean, boolean)', 'public.push_notifications_claim(integer, boolean)',
  'public.hotels_remind()']) f;

-- ====================================================================
-- 7) The team deletes the owner's account (health audit HA-0112, HA-0103)
-- ====================================================================
-- The owner cannot leave with such requests; the team can delete the account
-- by hand. A guest with a stay ahead is told, one who has left is not.
select pg_temp.ask('ahead', 4, 7, 60, 'en');
select pg_temp.answer('ahead', 7, 'accepted');
select pg_temp.ask('living', 6, 7, 62);
select pg_temp.answer('living', 7, 'accepted');
select pg_temp.stay('living', -1, 1);
select pg_temp.ask('asked', 6, 7, 65);
select pg_temp.ask('left', 4, 7, 70);
select pg_temp.answer('left', 7, 'accepted');
select pg_temp.stay('left', -5, -3);
-- The team corrected the owner's card and the property: the journal keeps what was there.
insert into ids select 'hotel7', h.id from public.hotels h where h.host_id = pg_temp.id('host7');
select pg_temp.act_as(pg_temp.u(1));
select public.staff_save_hotel_host(jsonb_build_object('id', pg_temp.id('host7'), 'name', 'Владелец Семёнов', 'whatsapp', '996555707070',
  'region_id', '7e100000-0000-4000-8000-000000000001'));
select public.host_save_hotel(pg_temp.id('hotel7'),
  '{"kind": "guest_house", "title": "Дом 7", "region_id": "7e100000-0000-4000-8000-000000000001", "place": "Кочкор",
    "photos": ["https://test.supabase.co/a.jpg"],
    "address": "Улица Тайная, 77", "lat": 41.4321, "lng": 75.9876, "whatsapp": "996555717171"}');
select pg_temp.owner();
create function pg_temp.journal() returns text language sql stable as $$
  select string_agg(coalesce(l.old_value::text, '') || coalesce(l.new_value::text, ''), ' ')
  from public.admin_audit_log l where l.action like 'hotels.%' $$;
select pg_temp.check(bool_and(position(w in pg_temp.journal()) > 0), '7) before: the journal has the owner''s contacts')
from unnest(array['Владелец Семёнов', '996555707070', 'Улица Тайная, 77', '41.4321', '75.9876', '996555717171']) w;

delete from auth.users where id = pg_temp.u(7);
select pg_temp.eq((select r.status || ':' || coalesce(r.cancelled_by, '-') from public.hotel_requests r where r.id = pg_temp.id('ahead')),
  'cancelled:host', '7) the accepted stay ahead is cancelled');
select pg_temp.eq((select r.status from public.hotel_requests r where r.id = pg_temp.id('living')), 'cancelled', '7) … and the one that is under way');
select pg_temp.eq((select r.status from public.hotel_requests r where r.id = pg_temp.id('asked')), 'rejected', '7) a request without an answer is declined');
select pg_temp.eq((select r.status from public.hotel_requests r where r.id = pg_temp.id('left')), 'accepted', '7) a stay that is over stays as it was');
select pg_temp.eq((select r.host_message from public.hotel_requests r where r.id = pg_temp.id('ahead')),
  'The owner no longer hosts guests on Tourricon.', '7) the reason is in the language of the request');
select pg_temp.eq((select e.data ->> 'message' || ' ' || (e.data ? 'address')::text || ' ' || (e.data ? 'whatsapp')::text from public.booking_emails e
    where e.hotel_request_id = pg_temp.id('ahead') and e.data ->> 'status' = 'cancelled'),
  'The owner no longer hosts guests on Tourricon. false false', '7) the guest gets a letter with it, without the owner''s contacts');
select pg_temp.check(pg_temp.pushes('ahead') like '%hotel_request_status:cancelled%', '7) … and a notice on the phone');
select pg_temp.check(exists (select 1 from public.telegram_shop_notifications n where n.user_id = pg_temp.u(6)
    and n.data ->> 'request_id' = pg_temp.id('asked')::text and n.data ->> 'status' = 'rejected'), '7) … a guest from Telegram: a message of the bot');
select pg_temp.check(pg_temp.letters('left') not like '%cancelled%', '7) nothing about the stay that is over');
select pg_temp.eq((select string_agg(w, ', ') from unnest(array['Владелец', '99655570', '996555717171', 'Улица Мира, 7', 'Улица Тайная', '41.4321', '75.9876']) w
    where position(w in (select coalesce(string_agg(coalesce(l.old_value::text, '') || coalesce(l.new_value::text, ''), ' '), '')
      from public.admin_audit_log l where l.entity_id in (pg_temp.id('host7'), pg_temp.id('hotel7'))))> 0),
  null, '7) the journal keeps what the team did, without the owner''s name, WhatsApp, address and point');
select pg_temp.check((select count(*) >= 2 from public.admin_audit_log l where l.action in ('hotels.host.update', 'hotels.hotel.update')
    and l.entity_id in (pg_temp.id('host7'), pg_temp.id('hotel7'))),
  '7) … the entries themselves stay');

rollback;
