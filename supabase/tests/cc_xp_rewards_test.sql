-- Tests for the rewards of the leagues — supabase/migrations/20261207150000_cc_xp_rewards.sql
-- (docs/xp.md, «Награды»): the eSIM discount of the league and the organizers'
-- discounts with their snapshot in the booking.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_xp_rewards_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …»; the
-- first failing check aborts.

begin;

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

create function pg_temp.anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- The error's code (the text before «:»), or null when there is none.
create function pg_temp.error_of(_sql text) returns text language plpgsql as $$
begin
  execute _sql;
  return null;
exception when others then
  return split_part(sqlerrm, ':', 1);
end $$;

-- …01 Gold, …02 Silver, …03 Bronze, …04 organizer A, …05 organizer B,
-- …06 admin, …07 Legend, …08–…11 Gold too (one open booking per tour each).
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7e000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
-- Organizer profiles (oA of …04, oB of …05) and tours (A, B of oA; C of oB).
create function pg_temp.org(_n integer) returns uuid language sql immutable as $$
  select ('7e100000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.t(_c text) returns uuid language sql immutable as $$
  select ('7e200000-0000-4000-8000-00000000000' || case _c when 'A' then '1' when 'B' then '2' else '3' end)::uuid $$;
create function pg_temp.pkg() returns uuid language sql immutable as $$
  select '7e300000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.today() returns date language sql stable as $$
  select (now() at time zone 'Asia/Bishkek')::date $$;
-- Read as the owner: esim_orders and bookings are closed to the test's roles.
create function pg_temp.order_of(_id uuid) returns public.esim_orders language sql security definer as $$
  select * from public.esim_orders where id = _id $$;
create function pg_temp.snap(_id uuid) returns jsonb language sql security definer as $$
  select league_discount from public.bookings where id = _id $$;

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated, anon;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'rw-' || n || '@test.kg',
  jsonb_build_object('name', 'Человек ' || n) || case when n in (4, 5) then '{"initial_mode": "organizer"}'::jsonb else '{}' end,
  now()
from generate_series(1, 11) n;
update public.profiles set username = 'rw_user_' || right(id::text, 2) where id in (select pg_temp.u(n) from generate_series(1, 11) n);
update public.profiles set is_admin = true where id = pg_temp.u(6);
insert into public.traveller_xp (user_id, total, league_code) values
  (pg_temp.u(1), 1200, 'gold'), (pg_temp.u(2), 400, 'silver'), (pg_temp.u(3), 50, 'bronze'),
  (pg_temp.u(7), 12000, 'legend'), (pg_temp.u(8), 1500, 'gold'),
  (pg_temp.u(9), 1100, 'gold'), (pg_temp.u(10), 1100, 'gold'), (pg_temp.u(11), 1100, 'gold');
insert into public.organizer_profiles (id, user_id, display_name) values
  (pg_temp.org(4), pg_temp.u(4), 'Организатор А'), (pg_temp.org(5), pg_temp.u(5), 'Организатор Б');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status, published_at, max_participants) values
  (pg_temp.t('A'), pg_temp.org(4), 'rw-tour-a', 'Тур А', 10000, 'published', now(), 12),
  (pg_temp.t('B'), pg_temp.org(4), 'rw-tour-b', 'Тур Б', 10000, 'published', now(), 12),
  (pg_temp.t('C'), pg_temp.org(5), 'rw-tour-c', 'Тур В', 10000, 'published', now(), 12);
-- The organizer A reads Telegram: the message about a booking is queued too.
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
values (pg_temp.u(4), 7700004, 7700004, true);

-- Experience and the battle are open: the leagues give their discounts.
update public.site_flags set audience = 'all' where key = 'battle';
-- The eSIM shop: open, markup 100 % — a package that costs us $5 sells for $10.
update public.esim_settings set sales_enabled = true, markup_percent = 100 where id;
insert into public.esim_packages (id, code, name, destination_code, data_allowance_type, cost_usd, currency, is_available)
values (pg_temp.pkg(), 'RW_1GB', 'Test 1 GB', 'GE', 'Fixed', 5, 'USD', true);

-- ====================================================================
-- 0) The migration
-- ====================================================================
select pg_temp.check(exists (select 1 from public.cc_migration_marks where name = '20261207150000_cc_xp_rewards'),
  '0) the migration left its mark');
select pg_temp.check((select league_discount_enabled from public.esim_settings where id),
  '0) the eSIM discount of the league is on to start with');
select pg_temp.check(to_regclass('public.organizer_league_discounts') is not null
  and not has_table_privilege('authenticated', 'public.organizer_league_discounts', 'select')
  and not has_table_privilege('anon', 'public.organizer_league_discounts', 'select'),
  '0) organizer_league_discounts is closed: functions only');
select pg_temp.check(exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'bookings' and column_name = 'league_discount' and data_type = 'jsonb'),
  '0) bookings.league_discount (jsonb)');
select pg_temp.check(not has_function_privilege('authenticated', 'public._league_discount_build(jsonb, integer, integer, uuid[])', 'execute'),
  '0) the internal helpers are not open to the site');

-- ====================================================================
-- 1) eSIM: the percent of the league is fixed in the order
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((public.my_esim_league_discount() ->> 'league') = 'gold'
    and (public.my_esim_league_discount() ->> 'percent')::int = 5,
  '1) the checkout sees «−5% · Gold» before the order');
select pg_temp.check(public.my_esim_league_discount(pg_temp.pkg()) @> '{"price_usd": 9.50, "price_list_usd": 10.00}',
  '1) …and the package''s price as the order will have it');
insert into ids select 'e_gold', public.esim_create_order(pg_temp.pkg());
select pg_temp.owner();
select pg_temp.check((select price_usd = 9.50 and league_code = 'gold' and league_percent = 5 and price_list_usd = 10.00
    from pg_temp.order_of((select id from ids where name = 'e_gold'))),
  '1) Gold, eSIM $10 → order $9.50 with the league and its percent');
select pg_temp.check((select (data ->> 'price_usd')::numeric = 9.50 from public.esim_emails
    where order_id = (select id from ids where name = 'e_gold') and kind = 'admin_new_order' limit 1),
  '1) the team''s email about the order has the price with the discount');

select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(public.my_esim_league_discount() is null, '1) Bronze: no discount at the checkout');
insert into ids select 'e_bronze', public.esim_create_order(pg_temp.pkg());
select pg_temp.owner();
select pg_temp.check((select price_usd = 10.00 and league_code is null and league_percent is null
    from pg_temp.order_of((select id from ids where name = 'e_bronze'))),
  '1) Bronze → $10');

-- An account without any experience yet (no row in traveller_xp) pays the full price.
select pg_temp.act_as(pg_temp.u(6));
insert into ids select 'e_none', public.esim_create_order(pg_temp.pkg());
select pg_temp.owner();
select pg_temp.check((select price_usd = 10.00 and league_code is null from pg_temp.order_of((select id from ids where name = 'e_none'))),
  '1) no experience yet → $10');

-- Another promotion that already gave a bigger discount is kept: they do not add up.
insert into public.esim_orders (id, client_request_id, user_id, package_id, package, price_usd, cost_usd)
values ('7e400000-0000-4000-8000-000000000001', 'tr-7e400000-0000-4000-8000-000000000001', pg_temp.u(8),
  pg_temp.pkg(), '{}', 9.00, 5);
select pg_temp.check((select price_usd = 9.00 and league_code is null
    from pg_temp.order_of('7e400000-0000-4000-8000-000000000001')),
  '1) a bigger promotion wins, the league''s is not added');
insert into public.esim_orders (id, client_request_id, user_id, package_id, package, price_usd, cost_usd)
values ('7e400000-0000-4000-8000-000000000002', 'tr-7e400000-0000-4000-8000-000000000002', pg_temp.u(8),
  pg_temp.pkg(), '{}', 9.80, 5);
select pg_temp.check((select price_usd = 9.50 and league_percent = 5 and price_list_usd = 10.00
    from pg_temp.order_of('7e400000-0000-4000-8000-000000000002')),
  '1) a smaller promotion gives way to the league''s');

-- Never below what TransitPay charges us: the price_up hold would stop the order.
update public.esim_settings set markup_percent = 5 where id;
select pg_temp.act_as(pg_temp.u(7));
insert into ids select 'e_legend', public.esim_create_order(pg_temp.pkg());
select pg_temp.owner();
select pg_temp.check((select price_usd = 5.00 and price_usd >= cost_usd and league_code = 'legend'
    from pg_temp.order_of((select id from ids where name = 'e_legend'))),
  '1) the discount stops at our cost ($5.25 − 12% would be below $5)');
select pg_temp.check((select league_percent = 5 from pg_temp.order_of((select id from ids where name = 'e_legend'))),
  '1) …and the order says the percent it really got: 5%, not 12%');
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check(public.my_esim_league_discount(pg_temp.pkg()) @> '{"percent": 5, "price_usd": 5.00, "price_list_usd": 5.25}',
  '1) the checkout says the same 5%');
select pg_temp.owner();
update public.esim_settings set markup_percent = 100 where id;

-- A bad esim_percent in the league's perks never breaks the orders.
update public.xp_leagues set perks = perks || '{"esim_percent": 7.5}' where code = 'gold';
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check(public.my_esim_league_discount() is null and (public.my_league_rewards() ->> 'esim_percent')::int = 0,
  '1) esim_percent 7.5: no discount, no error');
insert into ids select 'e_bad', public.esim_create_order(pg_temp.pkg());
select pg_temp.owner();
select pg_temp.check((select price_usd = 10.00 and league_code is null from pg_temp.order_of((select id from ids where name = 'e_bad'))),
  '1) …and the order is made at $10');
update public.xp_leagues set perks = perks || '{"esim_percent": 150}' where code = 'gold';
select pg_temp.check(public._esim_perk_percent((select perks from public.xp_leagues where code = 'gold')) = 99,
  '1) esim_percent 150 counts as 99');
update public.xp_leagues set perks = perks || '{"esim_percent": 5}' where code = 'gold';

-- The admin panel: the switch and the orders' discounts.
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of('select public.admin_esim_set_league_discount(false)') is not null,
  '1) only an admin turns the discount off');
select pg_temp.check(pg_temp.error_of(format('select public.admin_esim_order_discounts(array[%L]::uuid[])',
    (select id from ids where name = 'e_gold'))) is not null,
  '1) only an admin reads the orders'' discounts');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check((public.admin_esim_league_discount() ->> 'enabled')::boolean, '1) the admin sees the switch on');
select pg_temp.check(public.admin_esim_order_discounts(array[(select id from ids where name = 'e_gold'),
      (select id from ids where name = 'e_bronze')])
    -> ((select id from ids where name = 'e_gold')::text) @> '{"league": "gold", "percent": 5, "price_list_usd": 10.00}'
  and not (public.admin_esim_order_discounts(array[(select id from ids where name = 'e_bronze')])
    ? ((select id from ids where name = 'e_bronze')::text)),
  '1) the admin panel shows «−5% · Gold» on the order, nothing on Bronze''s');
select public.admin_esim_set_league_discount(false);
select pg_temp.check(not (public.admin_esim_league_discount() ->> 'enabled')::boolean, '1) the switch is off');
select pg_temp.owner();
select pg_temp.check(exists (select 1 from public.admin_audit_log where action = 'esim.league_discount'
    and admin_id = pg_temp.u(6)), '1) the switch is in the admin log');
update public.esim_orders set status = 'cancelled' where id = (select id from ids where name = 'e_gold');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.my_esim_league_discount() is null, '1) switch off: no discount at the checkout');
insert into ids select 'e_off', public.esim_create_order(pg_temp.pkg());
select pg_temp.owner();
select pg_temp.check((select price_usd = 10.00 and league_code is null from pg_temp.order_of((select id from ids where name = 'e_off'))),
  '1) switch off → $10');
select pg_temp.act_as(pg_temp.u(6));
select public.admin_esim_set_league_discount(true);
select pg_temp.owner();

-- ====================================================================
-- 2) The organizer's discounts: what may be saved
-- ====================================================================
-- The flag is off: nothing to save, nothing on the tour page.
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.error_of(format('select public.organizer_save_league_discount(null, %L, 7)', 'gold'))
    = 'league_discounts_off', '2) the flag league_discounts is off: saving is refused');
select pg_temp.owner();
update public.site_flags set audience = 'all' where key = 'league_discounts';
select pg_temp.act_as(pg_temp.u(4));

select pg_temp.check(pg_temp.error_of(format('select public.organizer_save_league_discount(null, %L, 31)', 'gold'))
    = 'league_discount_invalid_percent', '2) 31% is refused');
select pg_temp.check(pg_temp.error_of(format('select public.organizer_save_league_discount(null, %L, 0)', 'gold'))
    = 'league_discount_invalid_percent', '2) 0% is refused');
select pg_temp.check(pg_temp.error_of(format('select public.organizer_save_league_discount(null, %L, 7)', 'silver'))
    = 'league_discount_invalid_league', '2) Silver does not open organizers'' discounts (the spec: «from Gold»)');
select pg_temp.check(pg_temp.error_of(format('select public.organizer_save_league_discount(null, %L, 7)', 'nope'))
    = 'league_discount_invalid_league', '2) an unknown league is refused');
select pg_temp.check(pg_temp.error_of(format('select public.organizer_save_league_discount(%L, %L, 7)', pg_temp.t('C'), 'gold'))
    = 'tour_not_found', '2) not on another organizer''s tour');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of(format('select public.organizer_save_league_discount(null, %L, 7)', 'gold'))
    = 'organizer_required', '2) a traveller has no discounts to save');

select pg_temp.act_as(pg_temp.u(4));
insert into ids select 'd_all', public.organizer_save_league_discount(null, 'gold', 7);
select pg_temp.check(public.organizer_save_league_discount(null, 'platinum', 8) = (select id from ids where name = 'd_all'),
  '2) one discount «for every tour»: saving again keeps it');
select pg_temp.check(public.organizer_my_league_discounts() -> 0 @> '{"min_league": "platinum", "percent": 8}',
  '2) …and changes it');
select public.organizer_save_league_discount(null, 'gold', 7);
select pg_temp.check(jsonb_array_length(public.organizer_my_league_discounts()) = 1
    and public.organizer_my_league_discounts() -> 0 @> '{"tour_id": null, "min_league": "gold", "percent": 7}',
  '2) the organizer sees the discount');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(public.organizer_my_league_discounts() = '[]'::jsonb, '2) another organizer does not');
select pg_temp.check(pg_temp.error_of(format('select public.organizer_delete_league_discount(%L)', (select id from ids where name = 'd_all')))
    = 'league_discount_not_found', '2) nor deletes it');

-- ====================================================================
-- 3) The tour page: «−7% for Gold and above», the own price
-- ====================================================================
select pg_temp.anon();
select pg_temp.check(public.get_tour_league_discount(pg_temp.t('A'))
    @> '{"min_league": "gold", "percent": 7, "price_kgs": 10000, "discounted_kgs": 9300}'
  and public.get_tour_league_discount(pg_temp.t('A')) -> 'my' = 'null'::jsonb,
  '3) a guest sees «−7% for Gold and above» and the price with it');
select pg_temp.check(public.get_tour_league_discount(pg_temp.t('C')) is null, '3) no discount on tour C');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.get_tour_league_discount(pg_temp.t('A')) -> 'my'
    @> '{"league": "gold", "eligible": true, "price_kgs": 9300}', '3) Gold sees the own price 9 300');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.get_tour_league_discount(pg_temp.t('A')) -> 'my'
    @> '{"league": "silver", "eligible": false, "price_kgs": 10000}', '3) Silver sees the full price');
select pg_temp.owner();
update public.tours set status = 'draft' where id = pg_temp.t('B');
select pg_temp.anon();
select pg_temp.check(public.get_tour_league_discount(pg_temp.t('B')) is null, '3) nothing about a tour that is not published');
select pg_temp.owner();
update public.tours set status = 'published' where id = pg_temp.t('B');

-- «My rewards»: the eSIM discount and the tours with a discount for my league.
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.my_league_rewards() @> '{"league": "gold", "esim_percent": 5}'
    and (select count(*) from jsonb_array_elements(public.my_league_rewards() -> 'tours') x
         where x ->> 'id' in (pg_temp.t('A')::text, pg_temp.t('B')::text) and (x ->> 'percent')::int = 7) = 2,
  '3) «My rewards» of Gold: eSIM −5% and the tours A and B with −7%');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.my_league_rewards() @> '{"league": "silver", "esim_percent": 3, "tours": []}',
  '3) «My rewards» of Silver: eSIM −3%, no tours');

-- ====================================================================
-- 4) The snapshot in the booking
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
insert into ids select 'b_silver', public.create_booking(pg_temp.t('A'), 'Серебро', '+996 700 000 002', null,
  pg_temp.today() + 20, 1, null);
select pg_temp.act_as(pg_temp.u(1));
insert into ids select 'b_gold', public.create_booking(pg_temp.t('A'), 'Золото', '+996 700 000 001', null,
  pg_temp.today() + 20, 1, null);
select pg_temp.owner();
select pg_temp.check(pg_temp.snap((select id from ids where name = 'b_silver')) is null,
  '4) a booking of Silver: the snapshot is empty');
select pg_temp.check(pg_temp.snap((select id from ids where name = 'b_gold'))
    @> '{"min_league": "gold", "percent": 7, "price_kgs": 10000, "total_kgs": 10000, "total_discounted_kgs": 9300}'
  and pg_temp.snap((select id from ids where name = 'b_gold')) -> 'lines'
    = jsonb_build_array(jsonb_build_object('user_id', pg_temp.u(1), 'league', 'gold', 'percent', 7,
        'price_kgs', 10000, 'discounted_kgs', 9300)),
  '4) a booking of Gold: 9 300 of 10 000, its line with the league');

-- The organizer is told: the email and the Telegram message carry it.
select pg_temp.check((select data -> 'league_discount' ->> 'total_discounted_kgs' = '9300' from public.booking_emails
    where booking_id = (select id from ids where name = 'b_gold') and kind = 'booking_new'),
  '4) the email to the organizer has the discount');
select pg_temp.check((select data -> 'league_discount' ->> 'total_discounted_kgs' = '9300' from public.telegram_notifications
    where booking_id = (select id from ids where name = 'b_gold') and kind = 'booking_new'),
  '4) the Telegram message to the organizer has it too');
select pg_temp.check((select not (data ? 'league_discount') from public.booking_emails
    where booking_id = (select id from ids where name = 'b_silver') and kind = 'booking_new'),
  '4) no discount line for Silver''s booking');

-- The organizer reads it in the booking; the traveller in his own.
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check((select (league_discount ->> 'total_discounted_kgs')::int from public.bookings
    where id = (select id from ids where name = 'b_gold')) = 9300, '4) the organizer sees the snapshot in the booking');

-- The staff see it too (complaints about a refused discount); a traveller cannot ask.
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(public.staff_booking_league_discounts(array[(select id from ids where name = 'b_gold'),
      (select id from ids where name = 'b_silver')])
    -> ((select id from ids where name = 'b_gold')::text) ->> 'total_discounted_kgs' = '9300'
  and not (public.staff_booking_league_discounts(array[(select id from ids where name = 'b_silver')])
    ? ((select id from ids where name = 'b_silver')::text)),
  '4) the admin sees the snapshot of the booking');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of(format('select public.staff_booking_league_discounts(array[%L]::uuid[])',
    (select id from ids where name = 'b_gold'))) = 'moderator_only', '4) a traveller does not');

-- Several people in one booking (not a group trip): only the one with the account has a league.
select pg_temp.act_as(pg_temp.u(8));
insert into ids select 'b_three', public.create_booking(pg_temp.t('A'), 'Золото 2', '+996 700 000 008', null,
  pg_temp.today() + 20, 3, null);
select pg_temp.owner();
select pg_temp.check(pg_temp.snap((select id from ids where name = 'b_three'))
    @> '{"participants": 3, "total_kgs": 30000, "total_discounted_kgs": 29300}'
  and jsonb_array_length(pg_temp.snap((select id from ids where name = 'b_three')) -> 'lines') = 1,
  '4) Gold books for 3: −7% for himself only — 29 300 of 30 000');

-- The tour's own discount beats «for every tour».
select pg_temp.act_as(pg_temp.u(4));
insert into ids select 'd_b', public.organizer_save_league_discount(pg_temp.t('B'), 'gold', 10);
select pg_temp.act_as(pg_temp.u(1));
insert into ids select 'b_tour', public.create_booking(pg_temp.t('B'), 'Золото', '+996 700 000 001', null,
  pg_temp.today() + 21, 1, null);
select pg_temp.owner();
select pg_temp.check(pg_temp.snap((select id from ids where name = 'b_tour')) @> '{"percent": 10, "total_discounted_kgs": 9000}',
  '4) the tour''s −10% beats −7% for every tour');
select pg_temp.act_as(pg_temp.u(4));
select public.organizer_save_league_discount(pg_temp.t('B'), 'diamond', 15);
select pg_temp.act_as(pg_temp.u(8));
insert into ids select 'b_tour2', public.create_booking(pg_temp.t('B'), 'Золото', '+996 700 000 008', null,
  pg_temp.today() + 22, 1, null);
select pg_temp.owner();
select pg_temp.check(pg_temp.snap((select id from ids where name = 'b_tour2')) is null
  and pg_temp.snap((select id from ids where name = 'b_tour')) @> '{"percent": 10, "total_discounted_kgs": 9000}',
  '4) the tour''s discount from Diamond: Gold gets none (not the 7% for every tour); the earlier booking keeps its 10%');

-- A group trip: one booking, a line for each person by his league.
insert into public.group_trips (id, code, tour_id, host_id, desired_date, seats)
values ('7e500000-0000-4000-8000-000000000001', 'aaaaaaaaaaaaaaaaaaa1', pg_temp.t('A'), pg_temp.u(9), pg_temp.today() + 30, 6);
insert into public.group_trip_members (trip_id, user_id, status, seats) values
  ('7e500000-0000-4000-8000-000000000001', pg_temp.u(9), 'joined', 1),
  ('7e500000-0000-4000-8000-000000000001', pg_temp.u(3), 'joined', 1);
select pg_temp.act_as(pg_temp.u(9));
insert into ids select 'b_group', (public.send_trip_booking('7e500000-0000-4000-8000-000000000001',
  'Золото', '+996 700 000 009') ->> 'booking_id')::uuid;
select pg_temp.owner();
select pg_temp.check(pg_temp.snap((select id from ids where name = 'b_group'))
    @> '{"participants": 2, "total_kgs": 20000, "total_discounted_kgs": 19300}'
  and (select count(*) from jsonb_array_elements(pg_temp.snap((select id from ids where name = 'b_group')) -> 'lines') l
       where (l ->> 'user_id' = pg_temp.u(9)::text and l ->> 'league' = 'gold' and (l ->> 'discounted_kgs')::int = 9300)
          or (l ->> 'user_id' = pg_temp.u(3)::text and l ->> 'league' = 'bronze' and (l ->> 'discounted_kgs')::int = 10000)) = 2,
  '4) a group of Gold and Bronze, 2 places of 10 000 → 19 300');

-- The discount changes after the booking: the snapshot stays.
select pg_temp.act_as(pg_temp.u(4));
select public.organizer_save_league_discount(null, 'gold', 20);
select pg_temp.owner();
select pg_temp.check(pg_temp.snap((select id from ids where name = 'b_gold')) @> '{"percent": 7, "total_discounted_kgs": 9300}',
  '4) the discount changed to 20%: the booking keeps its 7%');
select pg_temp.act_as(pg_temp.u(10));
insert into ids select 'b_new', public.create_booking(pg_temp.t('A'), 'Золото', '+996 700 000 010', null,
  pg_temp.today() + 23, 1, null);
select pg_temp.owner();
select pg_temp.check(pg_temp.snap((select id from ids where name = 'b_new')) @> '{"percent": 20, "total_discounted_kgs": 8000}',
  '4) …a new booking gets 20%');

-- The group grows before the organizer answers («Обновить заявку»): the
-- snapshot of the booking stays as it was made (plan: «снимок не меняется
-- после создания»).
insert into public.group_trip_members (trip_id, user_id, status, seats)
values ('7e500000-0000-4000-8000-000000000001', pg_temp.u(7), 'joined', 1);
select pg_temp.act_as(pg_temp.u(9));
select public.send_trip_booking('7e500000-0000-4000-8000-000000000001', 'Золото', '+996 700 000 009');
select pg_temp.owner();
select pg_temp.check(pg_temp.snap((select id from ids where name = 'b_group'))
    @> '{"percent": 7, "participants": 2, "total_kgs": 20000, "total_discounted_kgs": 19300}'
  and jsonb_array_length(pg_temp.snap((select id from ids where name = 'b_group')) -> 'lines') = 2
  and (select participants_count from public.bookings where id = (select id from ids where name = 'b_group')) = 3,
  '4) the group grew to 3: the snapshot stays 19 300 of 20 000, as made');

-- Nothing writes the snapshot but the database's own triggers; after the
-- organizer answers it does not change.
update public.bookings set league_discount = null where id = (select id from ids where name = 'b_gold');
select pg_temp.check(pg_temp.snap((select id from ids where name = 'b_gold')) is not null,
  '4) the snapshot cannot be overwritten');
select pg_temp.act_as(pg_temp.u(4));
select public.change_booking_status((select id from ids where name = 'b_group'), 'accepted');
select pg_temp.owner();
update public.group_trip_members set status = 'left', covered_by = null
where trip_id = '7e500000-0000-4000-8000-000000000001' and user_id = pg_temp.u(7);
select pg_temp.check(jsonb_array_length(pg_temp.snap((select id from ids where name = 'b_group')) -> 'lines') = 2,
  '4) after «accepted» the snapshot is fixed');

-- The flag off: new bookings get no discount, the tour page shows none.
update public.site_flags set audience = 'off' where key = 'league_discounts';
select pg_temp.act_as(pg_temp.u(11));
insert into ids select 'b_off', public.create_booking(pg_temp.t('A'), 'Золото', '+996 700 000 011', null,
  pg_temp.today() + 24, 1, null);
select pg_temp.check(public.get_tour_league_discount(pg_temp.t('A')) is null
    and public.my_league_rewards() -> 'tours' = '[]'::jsonb, '4) the flag off: no discount on the tour page or in «My rewards»');
select pg_temp.owner();
select pg_temp.check(pg_temp.snap((select id from ids where name = 'b_off')) is null, '4) the flag off: the booking has no snapshot');
-- With the flag off the organizer may still delete a discount, not save one.
select pg_temp.act_as(pg_temp.u(4));
select public.organizer_delete_league_discount((select id from ids where name = 'd_b'));
select pg_temp.owner();
select pg_temp.check(not exists (select 1 from public.organizer_league_discounts where id = (select id from ids where name = 'd_b')),
  '4) the flag off: the tour''s discount is deleted all the same');
update public.site_flags set audience = 'all' where key = 'league_discounts';
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(jsonb_array_length(public.organizer_my_league_discounts()) = 1, '4) one discount left: for every tour');
select pg_temp.owner();

-- A free tour has no discount to give.
update public.tours set price_kgs = 0 where id = pg_temp.t('B');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.error_of(format('select public.organizer_save_league_discount(%L, %L, 7)', pg_temp.t('B'), 'gold'))
    = 'league_discount_free_tour', '2) no discount for a free tour');
select pg_temp.owner();
update public.tours set price_kgs = 10000 where id = pg_temp.t('B');

-- «My rewards» lists the tours of others, not the organizer's own.
insert into public.traveller_xp (user_id, total, league_code) values (pg_temp.u(4), 1200, 'gold');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(exists (select 1 from jsonb_array_elements(public.my_league_rewards() -> 'tours') x
    where x ->> 'id' = pg_temp.t('A')::text), '5) Gold sees tour A in «My rewards»');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.my_league_rewards() -> 'tours') x
    where x ->> 'id' in (pg_temp.t('A')::text, pg_temp.t('B')::text)), '5) its organizer, Gold too, does not see his own');
select pg_temp.owner();

-- ====================================================================
-- 6) The eSIM discount belongs to the experience: no battle, no discount (health audit HA-0062)
-- ====================================================================
update public.site_flags set audience = 'off' where key = 'battle';
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.my_esim_league_discount() is null and (public.my_league_rewards() ->> 'esim_percent')::int = 0,
  '6) the flag «battle» off: leagues are not shown and give no discount');
insert into ids select 'e_closed', public.esim_create_order(pg_temp.pkg());
select pg_temp.owner();
select pg_temp.check((select price_usd = 10.00 and league_percent is null
    from pg_temp.order_of((select id from ids where name = 'e_closed'))), '6) …the order is at the full price');
update public.site_flags set audience = 'staff' where key = 'battle';
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.my_esim_league_discount() is null, '6) at the staff stage a traveller has none');
select pg_temp.owner();
insert into public.traveller_xp (user_id, total, league_code) values (pg_temp.u(6), 1200, 'gold')
on conflict (user_id) do update set total = 1200, league_code = 'gold';
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check((public.my_esim_league_discount() ->> 'percent')::int = 5, '6) …the team does');
select pg_temp.owner();

rollback;
