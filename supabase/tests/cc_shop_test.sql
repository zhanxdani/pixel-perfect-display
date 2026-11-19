-- Tests for «Всё для туристов» —
-- supabase/migrations/20261119180000_cc_shop.sql (docs/shop.md), as it is
-- after the shop mode (20261120100000_cc_shop_sellers.sql: the staff are
-- administrators and moderators, one account has one shop). The shop mode
-- itself is tested by cc_shop_sellers_test.sql.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_shop_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

\ir ../migrations/20261119180000_cc_shop.sql
\ir ../migrations/20261119180000_cc_shop.sql
\ir ../migrations/20261120100000_cc_shop_sellers.sql
\ir ../migrations/20261120100100_cc_shop_sellers_storage.sql

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if not coalesce(_ok, false) then
    raise exception 'FAIL %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.act_as(_uid uuid, _role text default 'authenticated') returns void language plpgsql as $$
begin
  perform set_config('role', _role, true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', _role)::text end, true);
end $$;

-- Runs a statement and tells whether it failed with this code at the start of the message.
create function pg_temp.fails(_sql text, _code text) returns boolean language plpgsql as $$
begin
  execute _sql;
  return false;
exception when others then
  return sqlerrm like _code || ':%' or sqlstate = _code;
end $$;

create function pg_temp.owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
end $$;

delete from public.telegram_shop_notifications;
delete from public.shop_requests;
delete from public.shop_items;
delete from public.shop_sellers;

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-00000000a001', 'shop-admin@test.kg', now()),
  ('00000000-0000-4000-8000-00000000a002', 'shop-tourist@test.kg', now()),
  ('00000000-0000-4000-8000-00000000a003', 'shop-other@test.kg', now()),
  ('00000000-0000-4000-8000-00000000a004', 'shop-owner@test.kg', now()),
  ('00000000-0000-4000-8000-00000000a005', 'shop-unconfirmed@test.kg', null);
update public.profiles set is_admin = true where id = '00000000-0000-4000-8000-00000000a001';
update public.profiles set preferred_language = 'en' where id = '00000000-0000-4000-8000-00000000a002';
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
  ('00000000-0000-4000-8000-00000000a001', 770001, 770001, true),
  ('00000000-0000-4000-8000-00000000a002', 770002, 770002, true),
  ('00000000-0000-4000-8000-00000000a004', 770004, 770004, true);

insert into public.shop_sellers (id, slug, name, kind, city, address, phone, whatsapp, telegram_chat_id, hours,
  description_ru, description_en, user_id, is_active, sort_order) values
  ('00000000-0000-4000-8000-00000000b001', 'pereval', 'Перевал', 'rental', 'Бишкек', 'ул. Киевская, 77',
    '+996 312 000 001', '996555000001', null, '10:00–19:00', 'Прокат снаряжения.', 'Gear rental.',
    '00000000-0000-4000-8000-00000000a004', true, 1),
  ('00000000-0000-4000-8000-00000000b002', 'hidden-shop', 'Скрытый', 'shop', 'Ош', null,
    '+996 312 000 002', null, -100500, null, null, null, null, false, 2);
insert into public.shop_items (id, seller_id, category_id, slug, title_ru, title_en, photos, rent_price_day,
  rent_deposit, rent_min_days, sale_price, sizes, pack_items, match_words, is_active, sort_order) values
  ('00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-8000-00000000b001',
    (select id from public.shop_categories where slug = 'sleeping'), 'sleeping-bag', 'Спальник −10°',
    'Sleeping bag −10°', '{}', 300, 5000, 2, null, '{}', '{sleeping}', '{спальник,sleeping bag}', true, 1),
  ('00000000-0000-4000-8000-00000000c002', '00000000-0000-4000-8000-00000000b001',
    (select id from public.shop_categories where slug = 'footwear'), 'boots', 'Ботинки треккинговые',
    null, '{}', 400, 3000, 1, 9500, '{41,42,43}', '{boots}', '{ботинки}', true, 2),
  ('00000000-0000-4000-8000-00000000c003', '00000000-0000-4000-8000-00000000b001',
    (select id from public.shop_categories where slug = 'electronics'), 'lamp', 'Фонарь налобный',
    null, '{}', null, null, 1, 1200, '{}', '{torch}', '{фонарь}', false, 3),
  ('00000000-0000-4000-8000-00000000c004', '00000000-0000-4000-8000-00000000b002',
    (select id from public.shop_categories where slug = 'tents'), 'tent', 'Палатка скрытого магазина',
    null, '{}', 800, null, 1, null, '{}', '{}', '{}', true, 1);

create temp table shop_test_ids (name text primary key, id uuid);
grant all on shop_test_ids to authenticated, anon;
insert into shop_test_ids select 'cat-' || slug, id from public.shop_categories;

-- ---------- a guest ----------
select pg_temp.act_as(null, 'anon');
select set_config('request.headers', '{"cf-connecting-ip": "203.0.113.20", "user-agent": "test"}', true);

do $$
declare
  _t text;
begin
  foreach _t in array array['shop_sellers', 'shop_categories', 'shop_items', 'shop_requests',
    'shop_daily_stats', 'shop_stat_hits', 'telegram_shop_notifications'] loop
    begin
      execute format('select 1 from public.%I limit 1', _t);
      raise exception 'no error';
    exception when insufficient_privilege then
      perform pg_temp.check(true, 'a guest cannot read ' || _t);
    end;
  end loop;
end $$;

select pg_temp.check(
  (select (h ->> 'total')::int = 2
      and jsonb_array_length(h -> 'sellers') = 1
      and h -> 'cities' = '["Бишкек"]'::jsonb
      and (select (c ->> 'items')::int from jsonb_array_elements(h -> 'categories') c where c ->> 'slug' = 'sleeping') = 1
      and (select (c ->> 'items')::int from jsonb_array_elements(h -> 'categories') c where c ->> 'slug' = 'tents') = 0
    from public.get_shop_home('ru') h),
  'the home: only shown things of shown shops are counted');
select pg_temp.check(
  (select h::text not like '%312 000%' and h::text not like '%telegram_chat_id%' and h::text not like '%100500%'
      and h::text not like '%user_id%'
    from public.get_shop_home('ru') h),
  'the home: no phone, no chat id, no account');
select pg_temp.check(
  (select (r ->> 'total')::int = 2 and r -> 'items' -> 0 ->> 'slug' = 'sleeping-bag'
    from public.search_shop_items('ru') r),
  'search: everything shown, in order');
select pg_temp.check(
  (select (r ->> 'total')::int = 1 and r -> 'items' -> 0 ->> 'slug' = 'boots'
    from public.search_shop_items('ru', null, 'buy') r),
  'search: «buy» — only things with a sale price');
select pg_temp.check(
  (select (r ->> 'total')::int = 1 and r -> 'items' -> 0 ->> 'title' = 'Sleeping bag −10°'
    from public.search_shop_items('en', 'sleeping', 'rent', 'Бишкек', 'SLEEPING') r),
  'search: category, mode, city and a word, the title in English');
select pg_temp.check(
  (select (r ->> 'total')::int = 1 from public.search_shop_items('ru', null, null, null, 'ботин') r)
    and (select (r ->> 'total')::int = 0 from public.search_shop_items('ru', null, null, null, '%') r)
    and (select (r ->> 'total')::int = 0 from public.search_shop_items('ru', null, null, 'Ош') r),
  'search: a part of a word; % is a letter; a hidden shop''s city finds nothing');
select pg_temp.check(
  (select i ->> 'title' = 'Спальник −10°' and (i ->> 'rent_price_day')::int = 300
      and i -> 'seller' ->> 'whatsapp' = '996555000001' and i -> 'langs' = '["ru", "en"]'::jsonb
      and i::text not like '%312 000%' and not (i ->> 'hidden')::boolean
    from public.get_shop_item('pereval', 'sleeping-bag', 'ru') i),
  'a thing''s page: prices, the shop''s WhatsApp, its languages, no phone');
select pg_temp.check(public.get_shop_item('pereval', 'lamp', 'ru') is null, 'a hidden thing: no page for a guest');
select pg_temp.check(public.get_shop_item('hidden-shop', 'tent', 'ru') is null, 'a hidden shop''s thing: no page');
select pg_temp.check(public.get_shop_seller('hidden-shop', 'ru') is null, 'a hidden shop: no page');
select pg_temp.check(
  (select jsonb_array_length(s -> 'items') = 2 and s ->> 'description' = 'Gear rental.'
      and s::text not like '%312 000%'
    from public.get_shop_seller('pereval', 'en') s),
  'a shop''s page: its shown things, the description in English, no phone');
select pg_temp.check(
  (select jsonb_array_length(m) = 3 and m::text like '%/shop/pereval/boots%' and m::text not like '%lamp%'
      and m::text not like '%hidden-shop%'
    from public.shop_sitemap() m),
  'the sitemap: the shown shop and its two shown things');

-- The counter: one visitor once a day per thing and kind.
select public.track_shop('00000000-0000-4000-8000-00000000c001', 'view');
select public.track_shop('00000000-0000-4000-8000-00000000c001', 'view');
select public.track_shop('00000000-0000-4000-8000-00000000c001', 'whatsapp');
select public.track_shop('00000000-0000-4000-8000-00000000c003', 'view');
select public.track_shop('00000000-0000-4000-8000-00000000c001', 'request');
select set_config('request.headers', '{"cf-connecting-ip": "203.0.113.21", "user-agent": "test"}', true);
select public.track_shop('00000000-0000-4000-8000-00000000c001', 'view');
select pg_temp.owner();
select pg_temp.check(
  (select views = 2 and whatsapp = 1 and requests = 0 from public.shop_daily_stats
    where item_id = '00000000-0000-4000-8000-00000000c001'),
  'the counter: two visitors, one WhatsApp click; an unknown kind is not counted');
select pg_temp.check(
  not exists (select 1 from public.shop_daily_stats where item_id = '00000000-0000-4000-8000-00000000c003'),
  'the counter: a hidden thing is not counted');

select pg_temp.act_as(null, 'anon');
do $$
begin
  perform public.submit_shop_request('00000000-0000-4000-8000-00000000c001', 'rent');
  raise exception 'no error';
exception when insufficient_privilege then
  perform pg_temp.check(true, 'a guest cannot send a request');
end $$;
do $$
begin
  perform public.admin_shop_overview();
  raise exception 'no error';
exception when insufficient_privilege then
  perform pg_temp.check(true, 'a guest cannot call the admin functions');
end $$;

-- ---------- a traveller ----------
select pg_temp.act_as('00000000-0000-4000-8000-00000000a005');
select pg_temp.check(pg_temp.fails($$select public.submit_shop_request('00000000-0000-4000-8000-00000000c001',
  'rent', current_date + 5, current_date + 7, 1, null, 'Нет', '+996555111222')$$, 'email_not_confirmed'),
  'an unconfirmed email: refused');

select pg_temp.act_as('00000000-0000-4000-8000-00000000a002');
select pg_temp.check(pg_temp.fails($$select public.submit_shop_request('00000000-0000-4000-8000-00000000c003',
  'buy', null, null, 1, null, 'Айгуль', '+996555111222')$$, 'shop_item_unavailable'), 'a hidden thing: refused');
select pg_temp.check(pg_temp.fails($$select public.submit_shop_request('00000000-0000-4000-8000-00000000c004',
  'rent', current_date + 5, current_date + 7, 1, null, 'Айгуль', '+996555111222')$$, 'shop_item_unavailable'),
  'a hidden shop''s thing: refused');
select pg_temp.check(pg_temp.fails($$select public.submit_shop_request('00000000-0000-4000-8000-00000000c001',
  'buy', null, null, 1, null, 'Айгуль', '+996555111222')$$, 'shop_invalid_mode'), 'a rent-only thing cannot be bought');
select pg_temp.check(pg_temp.fails($$select public.submit_shop_request('00000000-0000-4000-8000-00000000c001',
  'rent', current_date, current_date + 3, 1, null, 'Айгуль', '+996555111222')$$, 'shop_invalid_dates'),
  'rent from today: refused');
select pg_temp.check(pg_temp.fails($$select public.submit_shop_request('00000000-0000-4000-8000-00000000c001',
  'rent', current_date + 5, current_date + 4, 1, null, 'Айгуль', '+996555111222')$$, 'shop_invalid_dates'),
  'the end before the start: refused');
select pg_temp.check(pg_temp.fails($$select public.submit_shop_request('00000000-0000-4000-8000-00000000c001',
  'rent', current_date + 5, current_date + 5, 1, null, 'Айгуль', '+996555111222')$$, 'shop_rent_too_short'),
  'shorter than the thing''s minimum: refused');
select pg_temp.check(pg_temp.fails($$select public.submit_shop_request('00000000-0000-4000-8000-00000000c001',
  'rent', current_date + 5, current_date + 70, 1, null, 'Айгуль', '+996555111222')$$, 'shop_rent_too_long'),
  'longer than 60 days: refused');
select pg_temp.check(pg_temp.fails($$select public.submit_shop_request('00000000-0000-4000-8000-00000000c001',
  'rent', current_date + 5, current_date + 7, 11, null, 'Айгуль', '+996555111222')$$, 'shop_invalid_quantity'),
  'eleven pieces: refused');
select pg_temp.check(pg_temp.fails($$select public.submit_shop_request('00000000-0000-4000-8000-00000000c002',
  'rent', current_date + 5, current_date + 7, 1, '45', 'Айгуль', '+996555111222')$$, 'shop_invalid_size'),
  'a size the thing does not have: refused');
select pg_temp.check(pg_temp.fails($$select public.submit_shop_request('00000000-0000-4000-8000-00000000c001',
  'rent', current_date + 5, current_date + 7, 1, null, '', '+996555111222')$$, 'shop_invalid_name'), 'no name: refused');
select pg_temp.check(pg_temp.fails($$select public.submit_shop_request('00000000-0000-4000-8000-00000000c001',
  'rent', current_date + 5, current_date + 7, 1, null, 'Айгуль', '12')$$, 'shop_invalid_phone'), 'a short phone: refused');

insert into shop_test_ids values ('rent', public.submit_shop_request('00000000-0000-4000-8000-00000000c001',
  'rent', current_date + 5, current_date + 7, 2, null, ' Айгуль ', '+996 555 111 222', 'Заберу утром', 'no-such-tour', 'en'));
select pg_temp.owner();
select pg_temp.check(
  (select r.price = 300 and r.total = 300 * 3 * 2 and r.deposit = 10000 and r.name = 'Айгуль' and r.lang = 'en'
      and r.status = 'new' and r.tour_id is null and r.item_title = 'Спальник −10°'
    from public.shop_requests r where r.id = (select id from shop_test_ids where name = 'rent')),
  'a rent request: three days × two pieces, the deposit for both, the language kept');
-- Everything here happens in one transaction (one now()): the first request is made older.
update public.shop_requests set created_at = now() - interval '2 hours'
where id = (select id from shop_test_ids where name = 'rent');
select pg_temp.check(
  (select requests = 1 from public.shop_daily_stats where item_id = '00000000-0000-4000-8000-00000000c001'),
  'the request is counted');
select pg_temp.check(
  (select count(*) = 2
      and count(*) filter (where chat_id = 770004 and data ->> 'to' = 'seller' and data ->> 'phone' = '+996 555 111 222') = 1
      and count(*) filter (where chat_id = 770001 and data ->> 'to' = 'admin') = 1
    from public.telegram_shop_notifications where kind = 'shop_request_new'),
  '«Новая заявка» is queued for the shop''s account and the admin');

select pg_temp.act_as('00000000-0000-4000-8000-00000000a002');
select pg_temp.check(pg_temp.fails($$select public.submit_shop_request('00000000-0000-4000-8000-00000000c001',
  'rent', current_date + 9, current_date + 11, 1, null, 'Айгуль', '+996555111222')$$, 'shop_request_duplicate'),
  'a second open request for the same thing: refused');
insert into shop_test_ids values ('buy', public.submit_shop_request('00000000-0000-4000-8000-00000000c002',
  'buy', current_date + 5, current_date + 7, 1, '42', 'Айгуль', '+996555111222'));
select pg_temp.check(
  (select jsonb_array_length(m) = 2 and m -> 0 ->> 'mode' = 'buy' and m -> 0 ->> 'date_from' is null
      and (m -> 0 ->> 'total')::int = 9500 and m -> 0 ->> 'size' = '42'
      and m -> 1 -> 'item' ->> 'title' = 'Sleeping bag −10°' and m -> 1 -> 'seller' ->> 'whatsapp' = '996555000001'
      and m::text not like '%312 000%' and m::text not like '%"phone"%'
    from public.my_shop_requests('en') m),
  'my requests: the newest first, a purchase has no dates, no shop phone');

-- Another traveller sees and cancels only their own.
select pg_temp.act_as('00000000-0000-4000-8000-00000000a003');
select pg_temp.check(public.my_shop_requests('ru') = '[]'::jsonb, 'another traveller: no requests of others');
select pg_temp.check(pg_temp.fails(format('select public.cancel_shop_request(%L)',
  (select id from shop_test_ids where name = 'rent')), 'shop_request_not_found'), 'another traveller cannot cancel it');
select pg_temp.check(pg_temp.fails($$select public.admin_shop_requests()$$, 'moderator_only'), 'a traveller is not the staff');
select pg_temp.check(pg_temp.fails($$select public.admin_save_shop_seller(null, '{"name": "X"}')$$, 'moderator_only'),
  'a traveller cannot add a shop');
select pg_temp.check(public.admin_shop_new_count() = 0, 'a traveller gets no count');

-- Ten a day, the eleventh is refused.
select pg_temp.owner();
insert into public.shop_requests (item_id, seller_id, user_id, item_title, mode, quantity, name, phone, price, total, status)
select null, '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000a003', 'Старая вещь', 'buy',
  1, 'Тест', '+996555000000', 100, 100, 'done'
from generate_series(1, 9);
select pg_temp.act_as('00000000-0000-4000-8000-00000000a003');
insert into shop_test_ids values ('tenth', public.submit_shop_request('00000000-0000-4000-8000-00000000c002',
  'rent', current_date + 2, current_date + 2, 1, '41', 'Другой', '+996555333444'));
select pg_temp.check(pg_temp.fails($$select public.submit_shop_request('00000000-0000-4000-8000-00000000c001',
  'rent', current_date + 5, current_date + 7, 1, null, 'Другой', '+996555333444')$$, 'shop_rate_limited'),
  'the eleventh request in a day: refused');
select public.cancel_shop_request((select id from shop_test_ids where name = 'tenth'));
select pg_temp.check(pg_temp.fails(format('select public.cancel_shop_request(%L)',
  (select id from shop_test_ids where name = 'tenth')), 'shop_request_transition'), 'a cancelled request cannot be cancelled again');

-- ---------- the admin ----------
select pg_temp.act_as('00000000-0000-4000-8000-00000000a001');
select pg_temp.check(public.admin_shop_new_count() = 2, 'the admin: two requests wait');
select pg_temp.check(
  (select jsonb_array_length(o -> 'sellers') = 2 and jsonb_array_length(o -> 'items') = 4
      and (o ->> 'new_requests')::int = 2
      and (select s ->> 'phone' from jsonb_array_elements(o -> 'sellers') s where s ->> 'slug' = 'pereval') = '+996 312 000 001'
      and (select (s ->> 'telegram_ready')::boolean from jsonb_array_elements(o -> 'sellers') s where s ->> 'slug' = 'pereval')
    from public.admin_shop_overview() o),
  'the admin sees everything, hidden too, with the phones');
select pg_temp.check(
  (select jsonb_array_length(r) = 2 and r -> 0 ->> 'name' = 'Айгуль' and r -> 0 ->> 'phone' = '+996555111222'
    from public.admin_shop_requests('new') r),
  'the admin: new requests with the traveller''s name and phone');
select pg_temp.check(pg_temp.fails(format('select public.admin_set_shop_request_status(%L, %L)',
  (select id from shop_test_ids where name = 'rent'), 'done'), 'shop_request_transition'), 'new → done: refused');
select public.admin_set_shop_request_status((select id from shop_test_ids where name = 'rent'), 'accepted', 'Заберите до 18:00');
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 1 from public.telegram_shop_notifications
    where kind = 'shop_request_status' and chat_id = 770002 and lang = 'en'
      and data ->> 'status' = 'accepted' and data ->> 'note' = 'Заберите до 18:00'
      and data ->> 'address' = 'ул. Киевская, 77'),
  '«Статус заявки» is queued for the traveller in their language');
select pg_temp.check(
  (select count(*) = 1 from public.admin_audit_log where action = 'shop.request.accepted'),
  'the change is in the admin log');
select pg_temp.act_as('00000000-0000-4000-8000-00000000a002');
select pg_temp.check(
  (select m -> 1 ->> 'status' = 'accepted' and m -> 1 ->> 'seller_note' = 'Заберите до 18:00'
    from public.my_shop_requests('ru') m),
  'the traveller sees «accepted» and the note');
select pg_temp.check(pg_temp.fails(format('select public.cancel_shop_request(%L)',
  (select id from shop_test_ids where name = 'rent')), 'shop_request_transition'), 'an accepted request: write to the shop');

-- Saving: a shop, a category, a thing.
select pg_temp.act_as('00000000-0000-4000-8000-00000000a001');
insert into shop_test_ids values ('seller', public.admin_save_shop_seller(null, jsonb_build_object(
  'name', 'Тундук Аренда', 'kind', 'rental', 'city', 'Каракол', 'whatsapp', '0555 123 456',
  'account', 'SHOP-OTHER@test.kg', 'telegram_chat_id', '-1001234')));
select pg_temp.owner();
select pg_temp.check(
  (select slug = 'tunduk-arenda' and whatsapp = '996555123456' and telegram_chat_id = -1001234
      and user_id = '00000000-0000-4000-8000-00000000a003' and is_active
    from public.shop_sellers where id = (select id from shop_test_ids where name = 'seller')),
  'a new shop: the slug from the name, WhatsApp as digits, the account found by email');
select pg_temp.act_as('00000000-0000-4000-8000-00000000a001');
select pg_temp.check(pg_temp.fails($$select public.admin_save_shop_seller(null, '{"name": "Y", "account": "shop-owner@test.kg"}')$$,
  'shop_account_taken'), 'an account that has a shop cannot get a second one');
select pg_temp.check(pg_temp.fails($$select public.admin_save_shop_seller(null, '{"name": "Y", "slug": "sellers"}')$$,
  'shop_invalid_slug'), 'the slug «sellers» is taken by the address of the shops');
select pg_temp.check(pg_temp.fails($$select public.admin_save_shop_seller(null, '{"name": "Y", "whatsapp": "12"}')$$,
  'shop_invalid_whatsapp'), 'a wrong WhatsApp number: refused');
select pg_temp.check(pg_temp.fails($$select public.admin_save_shop_seller(null, '{"name": "Y", "account": "nobody@test.kg"}')$$,
  'shop_account_not_found'), 'an unknown account: refused');
select pg_temp.check(pg_temp.fails(format('select public.admin_save_shop_item(null, %L)', jsonb_build_object(
  'seller_id', (select id from shop_test_ids where name = 'seller'),
  'category_id', (select id from shop_test_ids where name = 'cat-tents'),
  'title_ru', 'Палатка')), 'shop_price_required'), 'a thing without a price: refused');
select pg_temp.check(pg_temp.fails(format('select public.admin_save_shop_item(null, %L)', jsonb_build_object(
  'seller_id', (select id from shop_test_ids where name = 'seller'),
  'category_id', (select id from shop_test_ids where name = 'cat-tents'),
  'title_ru', 'Палатка', 'rent_price_day', '8оо')), 'shop_invalid_number'), 'a price with letters: refused');
select pg_temp.check(pg_temp.fails(format('select public.admin_save_shop_item(null, %L)', jsonb_build_object(
  'seller_id', (select id from shop_test_ids where name = 'seller'),
  'category_id', (select id from shop_test_ids where name = 'cat-tents'),
  'title_ru', 'Палатка', 'rent_price_day', 800, 'pack_items', jsonb_build_array('tent'))), 'shop_invalid_pack'),
  'an unknown packing key: refused');
insert into shop_test_ids values ('item', public.admin_save_shop_item(null, jsonb_build_object(
  'seller_id', (select id from shop_test_ids where name = 'seller'),
  'category_id', (select id from shop_test_ids where name = 'cat-tents'),
  'title_ru', 'Палатка двухместная', 'title_en', 'Two-person tent', 'rent_price_day', '800',
  'rent_deposit', '', 'sale_price', '', 'sizes', jsonb_build_array(),
  'pack_items', jsonb_build_array(), 'match_words', jsonb_build_array(' Палатка ', 'палатка', 'tent'))));
select pg_temp.owner();
select pg_temp.check(
  (select slug = 'two-person-tent' and rent_price_day = 800 and rent_deposit is null and sale_price is null
      and match_words = '{палатка,tent}' and sort_order = 1
    from public.shop_items where id = (select id from shop_test_ids where name = 'item')),
  'a new thing: the slug from the English title, empty prices are none, the words tidy');
select pg_temp.act_as('00000000-0000-4000-8000-00000000a001');
insert into shop_test_ids values ('category', public.admin_save_shop_category(null,
  '{"name_ru": "Велосипеды", "name_en": "Bikes", "icon": "bike"}'));
select pg_temp.check(
  (select (c ->> 'slug') = 'velosipedy' from jsonb_array_elements(public.admin_shop_overview() -> 'categories') c
    where c ->> 'id' = (select id::text from shop_test_ids where name = 'category')),
  'a new category: the slug from the Russian name');
select pg_temp.check(
  public.admin_delete_shop_item('00000000-0000-4000-8000-00000000c001') = '{}'::text[],
  'the admin deletes a thing');
select pg_temp.act_as('00000000-0000-4000-8000-00000000a002');
select pg_temp.check(
  (select m -> 1 -> 'item' ->> 'title' = 'Спальник −10°' and m -> 1 -> 'item' ->> 'slug' is null
    from public.my_shop_requests('en') m),
  'a deleted thing: its request stays with the title it had');

-- ---------- the queue ----------
select pg_temp.act_as(null, 'service_role');
select pg_temp.check(
  (select jsonb_array_length(b) = 7
      and (select bool_and((j ->> 'shop')::boolean) from jsonb_array_elements(b) j)
      and (select count(*) from jsonb_array_elements(b) j where j ->> 'kind' = 'shop_request_new') = 6
    from public.telegram_shop_claim(20) b),
  'telegram-notify takes the messages (two per new request, one status), each marked as the shop''s');
select public.telegram_shop_mark((select id from public.telegram_shop_notifications order by created_at, id limit 1), true, null, 42);
select pg_temp.check(
  (select count(*) filter (where status = 'sent' and telegram_message_id = 42) = 1
      and count(*) filter (where status = 'sending') = 6
    from public.telegram_shop_notifications),
  'a sent message is marked');
select pg_temp.act_as('00000000-0000-4000-8000-00000000a002');
select pg_temp.check(pg_temp.fails($$select public.telegram_shop_claim(20)$$, '42501'), 'a traveller cannot take the queue');

rollback;
