-- Tests for eSIM Travel: supabase/migrations/20261027100000_cc_esim.sql (part 1,
-- applied as drizzle/migrations/0020 + 0021), drizzle/migrations/
-- 0022_cc_esim_functions.sql (part 2) and 0023_cc_esim_video.sql —
-- docs/extra.md. TransitPay's answers
-- are the examples of its documentation.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_esim_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

do $$
begin
  execute 'load ''safeupdate''';
  raise notice 'pg-safeupdate is on';
exception when others then
  raise notice 'pg-safeupdate is not installed: DELETE / UPDATE without WHERE are not caught';
end $$;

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

create function pg_temp.act_as_worker() returns void language plpgsql as $$
begin
  perform set_config('role', 'service_role', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{"role": "service_role"}', true);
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

create function pg_temp.check_error(_sql text, _code text, _name text) returns void
language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    if position(_code in sqlerrm) <> 1 then
      raise exception 'FAIL: % — unexpected error: %', _name, sqlerrm;
    end if;
    raise notice 'PASS % (%)', _name, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % — no error, expected «%»', _name, _code;
end $$;

-- An order's row (as the system).
create function pg_temp.o(_id uuid) returns public.esim_orders language sql as $$
  select * from public.esim_orders where id = _id
$$;
-- TransitPay's order object (short form), as in the documentation.
create function pg_temp.tp(_o uuid, _status text, _extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object(
    'id', coalesce((select tp_order_id from public.esim_orders where id = _o), gen_random_uuid()),
    'clientRequestId', (select client_request_id from public.esim_orders where id = _o),
    'packageName', 'Georgia · 1 GB · 7 days', 'priceAmount', '1.9500', 'currency', 'USD',
    'status', _status, 'refundStatus', 'None', 'createdAtUtc', '2026-10-26T09:15:30.482113Z') || _extra
$$;
-- The installation data as the edge function stores it: base64 only.
create function pg_temp.install() returns jsonb language sql as $$
  select '{"ciphertext": "c2VjcmV0LWNpcGhlcnRleHQtYnl0ZXM=", "iv": "aXYtMTItYnl0ZXM=", "key_version": 1}'::jsonb
$$;
create function pg_temp.emails(_kind text) returns bigint language sql as $$
  select count(*) from public.esim_emails where kind = _kind
$$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('fe000000-0000-0000-0000-000000000001', 'esim-admin@test.kg', '{"name": "Админ"}', now()),
  ('fe000000-0000-0000-0000-000000000002', 'esim-buyer@test.kg', '{"name": "Айгуль"}', now()),
  ('fe000000-0000-0000-0000-000000000003', 'esim-other@test.kg', '{"name": "Другой"}', now());
update public.profiles set is_admin = true where id = 'fe000000-0000-0000-0000-000000000001';
update public.profiles set preferred_language = 'en' where id = 'fe000000-0000-0000-0000-000000000002';
insert into storage.objects (bucket_id, name, owner, metadata) values
  ('site-media', 'esim/qr.png', 'fe000000-0000-0000-0000-000000000001', '{"mimetype": "image/png", "size": 2000}');

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated, anon, service_role;

-- ---------- 0. the migration ----------
select pg_temp.check((select markup_percent from public.esim_settings) = 40, '0) the owner''s markup to start with: 40 %');
select pg_temp.check(not exists (select 1 from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname like 'esim%'
      -- The one exception: the pg_cron safety net starts esim-orders itself
      -- (20261129180000_cc_worker_schedule.sql, supabase/tests/cc_worker_schedule_test.sql).
      and p.proname <> 'esim_worker_kick'
      and (p.prosrc ~ 'net\.http' or p.prosrc ~ 'cron\.')),
  '0) no eSIM function makes HTTP calls or touches pg_cron (but the scheduled kick)');
select pg_temp.check(not exists (select 1 from pg_constraint c
    where c.contype = 'f' and c.confrelid = 'auth.users'::regclass
      and c.conrelid in ('public.esim_settings'::regclass, 'public.esim_packages'::regclass,
        'public.esim_orders'::regclass, 'public.esim_installations'::regclass, 'public.esim_emails'::regclass))
  and exists (select 1 from pg_constraint c where c.contype = 'f'
    and c.conrelid = 'public.esim_orders'::regclass and c.confrelid = 'public.profiles'::regclass),
  '0) no link to auth.users (Lovable refuses them); the buyer is a profile');

-- ---------- 1. rights ----------
select pg_temp.act_as_anon();
select pg_temp.check_error($q$select * from public.esim_orders$q$, 'permission denied',
  '1) a guest cannot read the orders');
select pg_temp.check_error($q$select * from public.esim_packages$q$, 'permission denied',
  '1) a guest cannot read the packages table (our cost is in it)');
select pg_temp.check((select v -> 'enabled' = 'false'::jsonb and v -> 'destinations' = '[]'::jsonb
  from (select public.esim_destinations() as v) x),
  '1) a guest sees that sales are closed');
select pg_temp.check_error($q$select public.esim_create_order(gen_random_uuid())$q$, 'permission denied',
  '1) a guest cannot order');

select pg_temp.act_as('fe000000-0000-0000-0000-000000000002');
select pg_temp.check_error($q$select * from public.esim_installations$q$, 'permission denied',
  '1) a customer cannot read the installations table');
select pg_temp.check_error($q$select * from public.esim_settings$q$, 'permission denied',
  '1) a customer cannot read the settings (cron secret)');
select pg_temp.check_error($q$select public.admin_esim_overview()$q$, 'admin_only',
  '1) a customer cannot open the admin overview');
select pg_temp.check_error($q$select public.admin_esim_mark_paid(gen_random_uuid())$q$, 'admin_only',
  '1) a customer cannot mark an order paid');
select pg_temp.check_error($q$select public.esim_order_event(gen_random_uuid(), 'release')$q$, 'permission denied',
  '1) a customer cannot report TransitPay events');
select pg_temp.check_error($q$select public.esim_save_packages('[]')$q$, 'permission denied',
  '1) a customer cannot write the catalogue');
select pg_temp.check(public.admin_esim_waiting() = 0, '1) the admin counter is 0 for a customer');

-- ---------- 2. catalogue ----------
select pg_temp.act_as_worker();
select pg_temp.check(public.esim_save_packages($j$[
  {"id": "3f2c8a61-5d4e-4b7a-9c1e-2a6b8d0f4e17", "code": "GE_1GB_7D", "name": "Georgia · 1 GB · 7 days",
   "destinationCode": "GE", "coveredCountryCodes": ["GE"], "dataAllowanceType": "Total",
   "dataVolumeBytes": 1073741824, "validityDays": 7, "fupPolicy": null, "priceAmount": "1.9500",
   "currency": "USD", "isAvailable": true, "activationType": "OnFirstConnection", "isRefundable": true,
   "ipLocation": "GE", "networks": [{"countryCode": "GE", "operators": [{"name": "Example Mobile", "networkType": "5G"}]}],
   "networkTypes": "4G/5G", "unusedValidityDays": 180, "receivesSms": false, "somethingNew": 1},
  {"id": "a7d94e02-6b1c-4f38-8e5a-0c2b9d7f1e63", "code": "GE_1GB_DAILY_30D_512K", "name": "Georgia · 1 GB/day · 30 days",
   "destinationCode": "GE", "coveredCountryCodes": ["GE"], "dataAllowanceType": "PerDay",
   "dataVolumeBytes": 1073741824, "validityDays": 30, "fupPolicy": "512Kbps", "priceAmount": "14.3000",
   "currency": "USD", "isAvailable": true, "activationType": "OnInstallation", "isRefundable": false,
   "ipLocation": null, "networks": null, "networkTypes": null, "unusedValidityDays": null, "receivesSms": null},
  {"id": "b1000000-0000-4000-8000-000000000001", "code": "EU_5GB_30D", "name": "Europe · 5 GB · 30 days",
   "destinationCode": "EUROPE", "coveredCountryCodes": ["GE", "FR", "DE"], "dataAllowanceType": "Total",
   "dataVolumeBytes": 5368709120, "validityDays": 30, "priceAmount": "9.0000", "currency": "USD",
   "isAvailable": true, "activationType": "OnInstallation", "isRefundable": true},
  {"id": "b1000000-0000-4000-8000-000000000002", "code": "OLD", "name": "Old", "destinationCode": "TR",
   "priceAmount": "3.0000", "currency": "USD", "isAvailable": true, "dataAllowanceType": "Total"},
  {"id": "not-a-uuid", "name": "Broken", "priceAmount": "1.0000"},
  {"id": "b1000000-0000-4000-8000-000000000003", "name": "Float price", "destinationCode": "AM", "priceAmount": 1.5}
]$j$) = 4, '2) four packages saved; a broken id and a number instead of a decimal string are skipped');
select pg_temp.act_as_system();
select pg_temp.check((select cost_usd = 1.95 and networks is not null and receives_sms = false
  from public.esim_packages where code = 'GE_1GB_7D'), '2) money is a decimal; arrays and unknown fields are fine');
select pg_temp.check((select catalog_synced_at is not null and not catalog_sync_requested
  from public.esim_settings), '2) the sync time is saved');

select pg_temp.act_as_worker();
select public.esim_save_packages($j$[
  {"id": "3f2c8a61-5d4e-4b7a-9c1e-2a6b8d0f4e17", "code": "GE_1GB_7D", "name": "Georgia · 1 GB · 7 days",
   "destinationCode": "GE", "coveredCountryCodes": ["GE"], "dataAllowanceType": "Total", "priceAmount": "1.9500",
   "currency": "USD", "isAvailable": true, "dataVolumeBytes": 1073741824, "validityDays": 7},
  {"id": "a7d94e02-6b1c-4f38-8e5a-0c2b9d7f1e63", "code": "GE_1GB_DAILY_30D_512K", "name": "Georgia · 1 GB/day · 30 days",
   "destinationCode": "GE", "coveredCountryCodes": ["GE"], "dataAllowanceType": "PerDay", "priceAmount": "14.3000",
   "currency": "USD", "isAvailable": true, "dataVolumeBytes": 1073741824, "validityDays": 30},
  {"id": "b1000000-0000-4000-8000-000000000001", "code": "EU_5GB_30D", "name": "Europe · 5 GB · 30 days",
   "destinationCode": "EUROPE", "coveredCountryCodes": ["GE", "FR", "DE"], "dataAllowanceType": "Total",
   "dataVolumeBytes": 5368709120, "validityDays": 30, "priceAmount": "9.0000", "currency": "USD", "isAvailable": true}
]$j$);
select public.esim_save_packages('[]');
select pg_temp.act_as_system();
select pg_temp.check((select not in_catalog from public.esim_packages where code = 'OLD')
  and (select count(*) from public.esim_packages where in_catalog) = 3,
  '2) a package missing from the next catalogue leaves it; an empty catalogue is not trusted');

-- ---------- 3. settings ----------
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select pg_temp.check_error($q$select public.admin_esim_save_settings('{"sales_enabled": true}')$q$,
  'esim_payment_required', '3) sales cannot open without payment instructions');
select pg_temp.check_error($q$select public.admin_esim_save_settings('{"markup_percent": "-1"}')$q$,
  'esim_invalid_markup', '3) a negative markup is refused');
select pg_temp.check_error($q$select public.admin_esim_save_settings('{"alert_emails": ["not an email"]}')$q$,
  'esim_invalid_email', '3) a wrong alert address is refused');
select pg_temp.check_error($q$select public.admin_esim_save_settings('{"payment_qr_url": "https://evil.example/qr.png"}')$q$,
  'site_media_invalid_file', '3) the QR must be a file uploaded to site-media/esim/');
select public.admin_esim_save_settings(jsonb_build_object(
  'sales_enabled', true, 'markup_percent', '20', 'low_balance_usd', '50',
  'alert_emails', jsonb_build_array(' Team@Tourricon.kg ', ''),
  'payment_instructions_ru', 'Переведите сумму на счёт … с номером заказа',
  'payment_qr_url', 'https://example.supabase.co/storage/v1/object/public/site-media/esim/qr.png'));
select pg_temp.act_as_system();
select pg_temp.check((select sales_enabled and markup_percent = 20 and alert_emails = '{team@tourricon.kg}'
  from public.esim_settings), '3) settings saved; addresses trimmed and lower-cased');
select pg_temp.check(exists (select 1 from public.admin_audit_log where action = 'esim.settings'
  and not (new_value ? 'cron_secret')), '3) the change is logged, without the cron secret');

-- ---------- 4. what customers see ----------
select pg_temp.act_as_anon();
select pg_temp.check((select d -> 'from_usd' = '2.34' and (d ->> 'packages')::int = 2
  from jsonb_array_elements(public.esim_destinations() -> 'destinations') d where d ->> 'code' = 'GE'),
  '4) GE from $2.34: 1.95 + 20 %, rounded up to a cent');
select pg_temp.check((select jsonb_agg(p ->> 'name') from jsonb_array_elements(public.esim_packages_for(' ge ')) p)
  = '["Georgia · 1 GB · 7 days", "Georgia · 1 GB/day · 30 days", "Europe · 5 GB · 30 days"]',
  '4) Georgia: its own packages first, then the regional one that covers it');
select pg_temp.check((select p -> 'price_usd' = '17.16' and not (p ? 'cost_usd')
  from jsonb_array_elements(public.esim_packages_for('GE')) p where p ->> 'name' like '%1 GB/day%'),
  '4) the customer gets the price, not our cost');

-- ---------- 5. ordering ----------
select pg_temp.act_as('fe000000-0000-0000-0000-000000000002');
insert into ids values ('a', public.esim_create_order('3f2c8a61-5d4e-4b7a-9c1e-2a6b8d0f4e17'));
select pg_temp.act_as_system();
select pg_temp.check((select status = 'awaiting_payment' and client_request_id = 'tr-' || id::text
    and price_usd = 2.34 and cost_usd = 1.95 and package ->> 'name' = 'Georgia · 1 GB · 7 days'
  from public.esim_orders where id = (select id from ids where name = 'a')),
  '5) the order waits for payment; client_request_id is set before any request');
select pg_temp.check((select to_email from public.esim_emails where kind = 'admin_new_order') = 'team@tourricon.kg',
  '5) the team is told to look for the transfer (alert addresses of the settings)');
select pg_temp.check_error(
  $q$update public.esim_orders set client_request_id = 'tr-other' where id = (select id from ids where name = 'a')$q$,
  'esim_client_request_id_fixed', '5) client_request_id never changes');

select pg_temp.act_as('fe000000-0000-0000-0000-000000000002');
insert into ids values ('b', public.esim_create_order('3f2c8a61-5d4e-4b7a-9c1e-2a6b8d0f4e17'));
insert into ids values ('c', public.esim_create_order('b1000000-0000-4000-8000-000000000001'));
select pg_temp.check_error($q$select public.esim_create_order('3f2c8a61-5d4e-4b7a-9c1e-2a6b8d0f4e17')$q$,
  'esim_too_many_unpaid', '5) a fourth unpaid order is refused');
select pg_temp.check_error($q$select public.esim_create_order('b1000000-0000-4000-8000-000000000002')$q$,
  'esim_package_unavailable', '5) a package out of the catalogue cannot be ordered');
select public.esim_cancel_order((select id from ids where name = 'c'));
select pg_temp.check((select jsonb_agg(o ->> 'stage' order by o ->> 'number') from jsonb_array_elements(public.my_esim_orders() -> 'orders') o)
  = '["awaiting_payment", "awaiting_payment", "cancelled"]', '5) «Мои eSIM» shows the orders and their stage');
select pg_temp.check(public.my_esim_orders() #>> '{payment,qr_url}' like '%/esim/qr.png',
  '5) and how to pay');
select pg_temp.act_as('fe000000-0000-0000-0000-000000000003');
select pg_temp.check_error($q$select public.esim_cancel_order((select id from ids where name = 'b'))$q$,
  'esim_order_not_cancellable', '5) another customer cannot cancel it');
select pg_temp.check(jsonb_array_length(public.my_esim_orders() -> 'orders') = 0, '5) nor see it');

-- ---------- 6. payment and the happy path ----------
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select pg_temp.check(public.admin_esim_waiting() = 2, '6) two orders wait for the admin');
select public.admin_esim_mark_paid((select id from ids where name = 'a'), 'Перевод МБанк 12:40');
select pg_temp.act_as_system();
select pg_temp.check((select status = 'paid' and next_attempt_at <= now() and paid_by is not null
  from pg_temp.o((select id from ids where name = 'a'))), '6) paid: due at once');

select pg_temp.act_as_worker();
select pg_temp.check((select jsonb_array_length(public.esim_claim_orders(10) -> 'jobs')) = 1, '6) the worker takes it');
select pg_temp.check((select jsonb_array_length(public.esim_claim_orders(10) -> 'jobs')) = 0,
  '6) a second run does not take it while the first works on it');
select pg_temp.check(public.esim_order_event((select id from ids where name = 'a'), 'order',
  pg_temp.tp((select id from ids where name = 'a'), 'Accepted')) = 'sent', '6) 202 Accepted → sent');
select pg_temp.act_as_system();
select pg_temp.check((select send_attempts = 1 and tp_order_id is not null and tp_price_usd = 1.95
    and next_attempt_at between now() + interval '4 seconds' and now() + interval '6 seconds'
  from pg_temp.o((select id from ids where name = 'a'))), '6) TransitPay id and price saved; next read in 5 s');

select pg_temp.act_as_worker();
select public.esim_order_event((select id from ids where name = 'a'), 'order', pg_temp.tp((select id from ids where name = 'a'), 'Processing'));
select pg_temp.check(public.esim_order_event((select id from ids where name = 'a'), 'order',
  pg_temp.tp((select id from ids where name = 'a'), 'Issued')) = 'sent',
  '6) Issued without installation data (short form): read the order again');
select pg_temp.check_error($q$select public.esim_order_event((select id from ids where name = 'a'), 'order',
  pg_temp.tp((select id from ids where name = 'b'), 'Issued'))$q$, 'esim_wrong_order',
  '6) an answer about another order is refused');
select pg_temp.check(public.esim_order_event((select id from ids where name = 'a'), 'order',
  pg_temp.tp((select id from ids where name = 'a'), 'Issued', '{"issuedAtUtc": "2026-10-26T09:15:41.903552Z",
    "esim": {"iccid": "89000000000000000001", "expiresAtUtc": "2027-04-24T09:15:41Z"}}'),
  pg_temp.install()) = 'issued', '6) Issued with the encrypted installation → issued');
select pg_temp.act_as_system();
select pg_temp.check((select iccid = '89000000000000000001' and esim_expires_at = '2027-04-24T09:15:41Z'
    and issued_at = '2026-10-26T09:15:41.903552Z' and next_attempt_at is null
  from pg_temp.o((select id from ids where name = 'a'))), '6) ICCID and UTC times saved');
select pg_temp.check((select to_email = 'esim-buyer@test.kg' and lang = 'en' and data ->> 'number' is not null
    and data::text not like '%LPA%' and data::text not like '%c2VjcmV0%'
  from public.esim_emails where kind = 'order_ready'), '6) the buyer gets «eSIM ready» in their language, without codes');
select pg_temp.check_error($q$insert into public.esim_installations (order_id, ciphertext, iv)
  values ((select id from ids where name = 'b'), 'LPA:1$smdp.example.com$EXAMPLE-MATCHING-ID-0001', 'aXYtMTItYnl0ZXM=')$q$,
  'new row for relation "esim_installations" violates check constraint', '6) plain installation data cannot be stored');
select pg_temp.check((select balance_check_requested from public.esim_settings), '6) the balance is read again');

select pg_temp.act_as('fe000000-0000-0000-0000-000000000002');
select pg_temp.check(public.my_esim_installation((select id from ids where name = 'a')) ->> 'ciphertext'
  = 'c2VjcmV0LWNpcGhlcnRleHQtYnl0ZXM=', '6) the buyer gets the ciphertext for the edge function');
select pg_temp.check((select o ->> 'stage' = 'ready' and o ->> 'iccid' = '89000000000000000001'
  from jsonb_array_elements(public.my_esim_orders() -> 'orders') o where (o ->> 'id')::uuid = (select id from ids where name = 'a')),
  '6) «Мои eSIM»: ready');
select pg_temp.act_as('fe000000-0000-0000-0000-000000000003');
select pg_temp.check_error($q$select public.my_esim_installation((select id from ids where name = 'a'))$q$,
  'esim_order_not_found', '6) another customer cannot get it');
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select pg_temp.check_error($q$select public.my_esim_installation((select id from ids where name = 'a'))$q$,
  'esim_order_not_found', '6) nor can an admin');
select pg_temp.check((select o.value::text not like '%c2VjcmV0%'
  from jsonb_array_elements(public.admin_esim_orders(null) -> 'orders') o
  where (o.value ->> 'id')::uuid = (select id from ids where name = 'a')), '6) the admin list has no installation data');
select pg_temp.act_as_anon();
select pg_temp.check_error($q$select public.my_esim_installation((select id from ids where name = 'a'))$q$,
  'permission denied', '6) nor a guest');

-- ---------- 7. Failed, refunds ----------
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select public.admin_esim_mark_paid((select id from ids where name = 'b'));
select pg_temp.act_as_worker();
select public.esim_claim_orders(10);
select public.esim_order_event((select id from ids where name = 'b'), 'order', pg_temp.tp((select id from ids where name = 'b'), 'Accepted'));
select pg_temp.check(public.esim_order_event((select id from ids where name = 'b'), 'order',
  pg_temp.tp((select id from ids where name = 'b'), 'Failed', '{"failedAtUtc": "2026-10-26T10:00:00Z"}')) = 'failed',
  '7) Failed → failed');
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.emails('order_failed') = 1 and pg_temp.emails('admin_refund_due') = 1,
  '7) the buyer is told, the team is asked to return the money');
select pg_temp.act_as('fe000000-0000-0000-0000-000000000002');
select pg_temp.check((select o ->> 'stage' from jsonb_array_elements(public.my_esim_orders() -> 'orders') o
  where (o ->> 'id')::uuid = (select id from ids where name = 'b')) = 'refund_pending', '7) the buyer sees «money comes back»');
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select public.admin_esim_mark_refunded((select id from ids where name = 'b'), 'Возврат на карту');
select pg_temp.act_as_system();
select pg_temp.check((select status = 'refunded' and refund_note = 'Возврат на карту'
  from pg_temp.o((select id from ids where name = 'b'))), '7) the admin marks the money returned');
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select pg_temp.check_error($q$select public.admin_esim_mark_refunded((select id from ids where name = 'a'))$q$,
  'esim_transition_not_allowed', '7) an issued eSIM is not refunded');

-- ---------- 8. refusals, holds, repeats ----------
select pg_temp.act_as('fe000000-0000-0000-0000-000000000002');
insert into ids values ('d', public.esim_create_order('3f2c8a61-5d4e-4b7a-9c1e-2a6b8d0f4e17'));
insert into ids values ('e', public.esim_create_order('a7d94e02-6b1c-4f38-8e5a-0c2b9d7f1e63'));
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select public.admin_esim_mark_paid((select id from ids where name = 'd'));
select public.admin_esim_mark_paid((select id from ids where name = 'e'));

-- A timeout during the order request: the same request later; TransitPay may have it.
select pg_temp.act_as_worker();
select public.esim_claim_orders(10);
select public.esim_order_event((select id from ids where name = 'd'), 'error', '{"code": "timeout", "during_send": true}');
select pg_temp.act_as_system();
select pg_temp.check((select status = 'paid' and uncertain and error_streak = 1 and last_error = 'timeout'
    and next_attempt_at > now() + interval '4 seconds'
  from pg_temp.o((select id from ids where name = 'd'))), '8) timeout: still paid, uncertain, tried again later');
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select pg_temp.check_error($q$select public.admin_esim_cancel((select id from ids where name = 'd'))$q$,
  'esim_transition_not_allowed', '8) a paid order already sent cannot be cancelled');
select pg_temp.act_as_worker();
select pg_temp.check_error($q$select public.esim_order_event((select id from ids where name = 'd'), 'unavailable')$q$,
  'esim_bad_event', '8) an uncertain order is never failed by the catalogue check');
-- The repeat: insufficient_balance. A definite answer: TransitPay has no order.
select pg_temp.check(public.esim_order_event((select id from ids where name = 'd'), 'refused',
  '{"code": "insufficient_balance"}') = 'on_hold', '8) insufficient_balance → on hold, not repeated by itself');
select pg_temp.act_as_system();
select pg_temp.check((select not uncertain and hold_reason = 'insufficient_balance' and next_attempt_at is null
  from pg_temp.o((select id from ids where name = 'd'))), '8) the hold is clear and certain');
select pg_temp.check(pg_temp.emails('admin_hold') = 1 and (select balance_check_requested from public.esim_settings),
  '8) the team is asked to top up; the balance is read again');
select pg_temp.act_as_worker();
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.esim_claim_orders(10) -> 'jobs') j
  where (j ->> 'id')::uuid = (select id from ids where name = 'd')), '8) the held order is not taken');
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select public.admin_esim_resend((select id from ids where name = 'd'));
select pg_temp.act_as_system();
select pg_temp.check((select status = 'paid' and client_request_id = 'tr-' || id::text
  from pg_temp.o((select id from ids where name = 'd'))), '8) after the top-up: sent again with the same client_request_id');

-- The package is not sold now: the money goes back, the catalogue is read again.
select pg_temp.act_as_worker();
select public.esim_order_event((select id from ids where name = 'e'), 'release');
select pg_temp.check(public.esim_order_event((select id from ids where name = 'e'), 'refused',
  '{"code": "package_unavailable"}') = 'failed', '8) package_unavailable → failed');
select pg_temp.act_as_system();
select pg_temp.check((select not is_available from public.esim_packages where code = 'GE_1GB_DAILY_30D_512K')
  and (select catalog_sync_requested from public.esim_settings),
  '8) the package is not ordered again; the catalogue is read again');

-- The price went up: an admin decides.
select pg_temp.act_as('fe000000-0000-0000-0000-000000000002');
insert into ids values ('f', public.esim_create_order('b1000000-0000-4000-8000-000000000001'));
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select public.admin_esim_mark_paid((select id from ids where name = 'f'));
select pg_temp.act_as_worker();
select public.esim_claim_orders(10);
select public.esim_order_event((select id from ids where name = 'f'), 'price_up', '{"cost": "12.0000"}');
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select public.admin_esim_resend((select id from ids where name = 'f'));
select pg_temp.act_as_system();
select pg_temp.check((select status = 'paid' and price_override from pg_temp.o((select id from ids where name = 'f'))),
  '8) a price rise is held; sent again, the check is skipped');
-- 401 / 403: the admin cancels a paid order that never left.
select pg_temp.act_as_worker();
select public.esim_pause('unauthorized');
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select pg_temp.check_error($q$select public.admin_esim_cancel((select id from ids where name = 'f'))$q$,
  'esim_transition_not_allowed', '8) an order that was tried cannot be cancelled while paused');
select pg_temp.act_as('fe000000-0000-0000-0000-000000000002');
insert into ids values ('h', public.esim_create_order('3f2c8a61-5d4e-4b7a-9c1e-2a6b8d0f4e17'));
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select public.admin_esim_mark_paid((select id from ids where name = 'h'));
select public.admin_esim_cancel((select id from ids where name = 'h'), 'Вернули деньги до отправки');
select pg_temp.act_as_system();
select pg_temp.check((select status = 'failed' and failure_reason = 'cancelled' from pg_temp.o((select id from ids where name = 'h')))
  and exists (select 1 from public.esim_emails where kind = 'order_failed' and order_id = (select id from ids where name = 'h')),
  '8) a paid order that never left can be cancelled: the money goes back');

-- ---------- 9. other statuses ----------
select pg_temp.act_as_system();
update public.esim_settings set paused_reason = null where id;
select pg_temp.act_as('fe000000-0000-0000-0000-000000000002');
insert into ids values ('g', public.esim_create_order('3f2c8a61-5d4e-4b7a-9c1e-2a6b8d0f4e17'));
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select public.admin_esim_mark_paid((select id from ids where name = 'g'));
select pg_temp.act_as_worker();
select public.esim_order_event((select id from ids where name = 'g'), 'order', pg_temp.tp((select id from ids where name = 'g'), 'Accepted'));
select public.esim_order_event((select id from ids where name = 'g'), 'order', pg_temp.tp((select id from ids where name = 'g'), 'NeedsReview'));
select pg_temp.act_as_system();
select pg_temp.check((select next_attempt_at > now() + interval '14 minutes'
  from pg_temp.o((select id from ids where name = 'g'))), '9) NeedsReview: read less often (15 min)');
select pg_temp.act_as('fe000000-0000-0000-0000-000000000002');
select pg_temp.check((select o ->> 'stage' from jsonb_array_elements(public.my_esim_orders() -> 'orders') o
  where (o ->> 'id')::uuid = (select id from ids where name = 'g')) = 'review', '9) the buyer sees «being checked»');
select pg_temp.act_as_worker();
select public.esim_order_event((select id from ids where name = 'g'), 'order', pg_temp.tp((select id from ids where name = 'g'), 'Refunding'));
select public.esim_order_event((select id from ids where name = 'g'), 'order', pg_temp.tp((select id from ids where name = 'g'), 'Refunding'));
select pg_temp.act_as_system();
select pg_temp.check((select status = 'sent' and tp_status = 'Refunding' from pg_temp.o((select id from ids where name = 'g')))
  and pg_temp.emails('admin_unknown_status') = 1, '9) an unknown status is «in progress», reported once');
-- Five errors in a row: the team hears once.
select pg_temp.act_as_worker();
select public.esim_order_event((select id from ids where name = 'g'), 'error', '{"code": "http_500"}') from generate_series(1, 6);
select pg_temp.act_as_system();
select pg_temp.check((select error_streak = 6 and not uncertain
    and next_attempt_at > now() + interval '2 minutes' and next_attempt_at <= now() + interval '5 minutes'
  from pg_temp.o((select id from ids where name = 'g'))) and pg_temp.emails('admin_errors') = 1,
  '9) errors wait longer each time (up to 5 min); the team hears once');
select pg_temp.check((select polls from pg_temp.o((select id from ids where name = 'g'))) = 3
  and public.esim_poll_delay(0) = '5 seconds' and public.esim_poll_delay(7) = '10 seconds'
  and public.esim_poll_delay(20) = '60 seconds', '9) the pauses between reads grow');

-- ---------- 10. balance ----------
select pg_temp.act_as_worker();
select public.esim_save_balance('{"currency": "USD", "balance": "248.0500", "reservedAmount": "4.5000", "availableAmount": "243.5500"}',
  '[{"id": "5d0c2e7b-91a4-4f6e-b3d8-7a2c9e1f4b60", "kind": "Reserve", "amount": "4.5000", "currency": "USD",
     "orderId": "c4f7a9e1-2b8d-4c6e-9f0a-5e3d7b1c8a24", "createdAtUtc": "2026-10-26T10:02:11.120934Z"}]');
select pg_temp.act_as_system();
select pg_temp.check((select available_usd = 243.55 and not balance_check_requested
    and balance_operations -> 0 ->> 'kind' = 'Reserve' and not low_balance_alerted
  from public.esim_settings) and pg_temp.emails('admin_low_balance') = 0, '10) balance saved; above the threshold — no email');
select pg_temp.act_as_worker();
select public.esim_save_balance('{"currency": "USD", "balance": "40.0000", "reservedAmount": "0.0000", "availableAmount": "40.0000"}');
select public.esim_save_balance('{"currency": "USD", "balance": "30.0000", "reservedAmount": "0.0000", "availableAmount": "30.0000"}');
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.emails('admin_low_balance') = 1, '10) below $50: one email, not one per check');
select pg_temp.act_as_worker();
select public.esim_save_balance('{"currency": "USD", "balance": "300.0000", "reservedAmount": "0.0000", "availableAmount": "300.0000"}');
select pg_temp.act_as_system();
select pg_temp.check(not (select low_balance_alerted from public.esim_settings), '10) after a top-up the alert is ready again');

-- ---------- 11. pause ----------
select pg_temp.act_as_worker();
select public.esim_pause('forbidden');
select public.esim_pause('forbidden');
select pg_temp.act_as_system();
update public.esim_orders set next_attempt_at = now() where id = (select id from ids where name = 'g');
select pg_temp.check((select paused_reason = 'forbidden' from public.esim_settings)
  and (select count(*) from public.esim_emails where kind = 'admin_paused' and data ->> 'reason' = 'forbidden') = 1,
  '11) 403: requests stop; the team hears once');
select pg_temp.act_as_worker();
select pg_temp.check(jsonb_array_length(public.esim_claim_orders(10) -> 'jobs') = 0, '11) no orders are taken while paused');
select pg_temp.check((public.esim_worker_state() ->> 'paused_reason') = 'forbidden', '11) the worker sees the pause');
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select public.admin_esim_resume();
select pg_temp.act_as_worker();
select pg_temp.check(exists (select 1 from jsonb_array_elements(public.esim_claim_orders(10) -> 'jobs') j
    where (j ->> 'id')::uuid = (select id from ids where name = 'g'))
  and (public.esim_worker_state() ->> 'catalog_due')::boolean, '11) after «Возобновить» work goes on');

-- ---------- 12. emails ----------
select pg_temp.act_as_worker();
create temp table batch as select public.esim_emails_claim(100) as b;
select pg_temp.check((select jsonb_array_length(b) from batch) = (select count(*) from public.esim_emails)
  and (select bool_and(e ->> 'site_url' = 'https://tourricon.app') from batch, jsonb_array_elements(b) e),
  '12) the sender takes every pending email with the site address');
select pg_temp.check(jsonb_array_length(public.esim_emails_claim(100)) = 0, '12) nothing twice');
select public.esim_emails_mark((select (e ->> 'id')::uuid from batch, jsonb_array_elements(b) e
  where e ->> 'kind' = 'order_ready'), true, null, 're_1');
select public.esim_emails_mark((select (e ->> 'id')::uuid from batch, jsonb_array_elements(b) e
  where e ->> 'kind' = 'order_failed' and (e ->> 'order_id')::uuid = (select id from ids where name = 'b')), false, '500 oops');
select pg_temp.act_as_system();
select pg_temp.check((select status from public.esim_emails where kind = 'order_ready') = 'sent'
  and (select status from public.esim_emails where kind = 'order_failed'
    and order_id = (select id from ids where name = 'b')) = 'pending',
  '12) sent, or back to the queue after an error');
select pg_temp.check((select count(*) from public.esim_emails where data::text like '%LPA%') = 0,
  '12) no email carries installation data');

-- ---------- 13. admin lists ----------
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select pg_temp.check((select (v -> 'counts' ->> 'issued')::int = 1 and (v -> 'counts' ->> 'refunded')::int = 1
    and (v ->> 'packages_available')::int = 2 and (v ->> 'available_usd')::numeric = 300
    and v -> 'admin_emails' = '["esim-admin@test.kg"]' and not (v ? 'cron_secret')
    and v ? 'last_run_at'
  from (select public.admin_esim_overview() as v) x),
  '13) the overview: counts, catalogue, balance, last run, no cron secret');
select pg_temp.act_as_system();
create temp table num as select number::text as n from public.esim_orders where id = (select id from ids where name = 'a');
grant select on num to authenticated;
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select pg_temp.check((select (r ->> 'total')::int = 1 and r #>> '{orders,0,status}' = 'issued'
    and r #>> '{orders,0,email}' = 'esim-buyer@test.kg'
  from (select public.admin_esim_orders(null, '№' || (select n from num)) as r) x),
  '13) an order is found by its number');
select pg_temp.check((select (r ->> 'total')::int = 2 and r #>> '{orders,0,status}' = 'failed'
  from (select public.admin_esim_orders('action', 'BUYER@') as r) x),
  '13) «needs action» by part of the email: the two failed orders (money to return)');

-- ---------- 14. the check before ordering ----------
select pg_temp.act_as('fe000000-0000-0000-0000-000000000003');
insert into ids values ('i', public.esim_create_order('3f2c8a61-5d4e-4b7a-9c1e-2a6b8d0f4e17'));
insert into ids values ('j', public.esim_create_order('3f2c8a61-5d4e-4b7a-9c1e-2a6b8d0f4e17'));
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select public.admin_esim_mark_paid((select id from ids where name = 'i'));
select public.admin_esim_mark_paid((select id from ids where name = 'j'));
create temp table pkg as select '{"id": "3f2c8a61-5d4e-4b7a-9c1e-2a6b8d0f4e17", "code": "GE_1GB_7D",
  "name": "Georgia · 1 GB · 7 days", "destinationCode": "GE", "coveredCountryCodes": ["GE"],
  "dataAllowanceType": "Total", "dataVolumeBytes": 1073741824, "validityDays": 7, "priceAmount": "1.9500",
  "currency": "USD", "isAvailable": true}'::jsonb as p;
grant select on pkg to service_role;
select pg_temp.act_as_worker();
select pg_temp.check(public.esim_order_event((select id from ids where name = 'i'), 'package', (select p from pkg)) = 'ok',
  '14) available, price as expected → ok, the order goes on');
select pg_temp.check(public.esim_order_event((select id from ids where name = 'i'), 'package',
  (select p || '{"priceAmount": "2.5000"}' from pkg)) = 'on_hold', '14) dearer than the customer paid → on hold');
select pg_temp.check_error($q$select public.esim_order_event((select id from ids where name = 'j'), 'package',
  (select p || '{"id": "a7d94e02-6b1c-4f38-8e5a-0c2b9d7f1e63"}' from pkg))$q$, 'esim_wrong_package',
  '14) another package is refused');
select pg_temp.check(public.esim_order_event((select id from ids where name = 'j'), 'package',
  (select p || '{"isAvailable": false}' from pkg)) = 'failed', '14) not sold now → failed, money back');
select pg_temp.act_as_system();
select pg_temp.check((select hold_reason = 'price_increased' and last_error = 'price_increased:2.5000'
  from pg_temp.o((select id from ids where name = 'i')))
  and (select not is_available and cost_usd = 1.95 from public.esim_packages where code = 'GE_1GB_7D'),
  '14) the reason is kept; the catalogue row is updated from the answer');

-- ---------- 15. starting the worker from the site ----------
select pg_temp.act_as_system();
update public.esim_settings set last_run_at = null where id;
select pg_temp.act_as_anon();
select pg_temp.check_error($q$select public.esim_worker_ping()$q$, 'permission denied',
  '15) a guest cannot start the worker');
select pg_temp.act_as('fe000000-0000-0000-0000-000000000003');
select pg_temp.check(public.esim_worker_ping(), '15) a signed-in visitor starts it');
select pg_temp.check(not public.esim_worker_ping(), '15) not again within 10 seconds');
select pg_temp.check_error($q$select public.esim_mark_run()$q$, 'permission denied',
  '15) only the worker marks its own runs');
select pg_temp.act_as_system();
update public.esim_settings set last_run_at = now() - interval '11 seconds' where id;
select pg_temp.act_as('fe000000-0000-0000-0000-000000000002');
select pg_temp.check(public.esim_worker_ping(), '15) after 10 seconds — again');

-- ---------- 16. the install video (drizzle/migrations/0023_cc_esim_video.sql) ----------
select pg_temp.act_as_system();
insert into storage.objects (bucket_id, name, owner, metadata) values
  ('site-media', 'esim/install.mp4', 'fe000000-0000-0000-0000-000000000001', '{"mimetype": "video/mp4", "size": 9000000}'),
  ('site-media', 'esim/huge.mp4', 'fe000000-0000-0000-0000-000000000001', '{"mimetype": "video/mp4", "size": 20000000}');
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select pg_temp.check_error($q$select public.admin_esim_save_settings(
  (select jsonb_build_object('sales_enabled', true, 'payment_instructions_ru', 'МБанк', 'install_video_url', 'https://vimeo.com/123'))
)$q$, 'esim_invalid_video', '16) only an uploaded MP4 or a YouTube link');
select pg_temp.check_error($q$select public.admin_esim_save_settings(jsonb_build_object('sales_enabled', true,
  'payment_instructions_ru', 'МБанк',
  'install_video_url', 'https://example.supabase.co/storage/v1/object/public/site-media/esim/huge.mp4'))$q$,
  'site_media_too_large', '16) an MP4 up to 15 MB');
select public.admin_esim_save_settings(jsonb_build_object('sales_enabled', true, 'payment_instructions_ru', 'МБанк',
  'install_video_url', ' https://youtu.be/dQw4w9WgXcQ '));
select pg_temp.check((public.admin_esim_overview() ->> 'install_video_url') = 'https://youtu.be/dQw4w9WgXcQ',
  '16) a YouTube link is saved, trimmed');
select public.admin_esim_save_settings(jsonb_build_object('sales_enabled', true, 'payment_instructions_ru', 'МБанк'));
select pg_temp.check((public.admin_esim_overview() ->> 'install_video_url') = 'https://youtu.be/dQw4w9WgXcQ',
  '16) saving without the field keeps the video');
select public.admin_esim_save_settings(jsonb_build_object('sales_enabled', true, 'payment_instructions_ru', 'МБанк',
  'install_video_url', 'https://example.supabase.co/storage/v1/object/public/site-media/esim/install.mp4'));
select pg_temp.act_as_anon();
select pg_temp.check(public.esim_destinations() ->> 'video_url' like '%/site-media/esim/install.mp4',
  '16) /esim gets the uploaded MP4');
select pg_temp.act_as('fe000000-0000-0000-0000-000000000001');
select public.admin_esim_save_settings(jsonb_build_object('sales_enabled', true, 'payment_instructions_ru', 'МБанк',
  'install_video_url', ''));
select pg_temp.check(public.admin_esim_overview() -> 'install_video_url' = 'null'::jsonb, '16) an empty field removes it');

rollback;
