-- ============ eSIM Travel: eSIMs from TransitPay ============
-- docs/extra.md, «eSIM Travel». TransitPay sells the eSIMs from our prepaid
-- USD balance. The customer pays Tourricon by bank transfer or QR, an admin
-- confirms the payment, then the edge function esim-orders (pg_cron through
-- pg_net, every minute; the job itself is created outside migrations — see
-- «schedule» at the end) orders the eSIM, follows it to Issued or Failed and
-- sends the emails.
--   * esim_settings — one row: sales on/off, markup, payment details, alerts,
--     and the worker's state (balance, the pause after 401/403);
--   * esim_packages — the catalogue (synced 4 times a day), with our cost;
--   * esim_orders — one row per purchase. client_request_id is set with the
--     row, before any request, and never changes: TransitPay's idempotency
--     key — a new one would buy a second eSIM;
--   * esim_installations — the installation data, encrypted by the edge
--     function (AES-GCM, secret ESIM_DATA_KEY): only ciphertext is stored;
--   * esim_emails — the outbox: customer emails (a link to the cabinet, never
--     the codes) and alerts to the team.
-- The tables are closed to anon and authenticated: customers and admins go
-- through the functions below, the worker uses the service role.

-- ---------- settings ----------
create table public.esim_settings (
  id boolean primary key default true check (id),
  sales_enabled boolean not null default false,
  markup_percent numeric(6,2) not null default 0
    constraint esim_settings_markup_check check (markup_percent between 0 and 500),
  low_balance_usd numeric(12,2) not null default 50
    constraint esim_settings_low_balance_check check (low_balance_usd between 0 and 1000000),
  alert_emails text[] not null default '{}',
  payment_instructions_ru text constraint esim_settings_pay_ru_check check (char_length(payment_instructions_ru) <= 2000),
  payment_instructions_en text constraint esim_settings_pay_en_check check (char_length(payment_instructions_en) <= 2000),
  payment_instructions_ky text constraint esim_settings_pay_ky_check check (char_length(payment_instructions_ky) <= 2000),
  payment_qr_url text constraint esim_settings_qr_check check (char_length(payment_qr_url) <= 1000),
  site_url text not null default 'https://tourricon.app',
  function_url text,
  cron_secret uuid not null default gen_random_uuid(),
  -- Set when TransitPay refused the key (401, 403) or the account (404): no
  -- requests until an admin resumes (rule 9 of TransitPay's guide).
  paused_reason text,
  paused_at timestamptz,
  balance_usd numeric(14,4),
  reserved_usd numeric(14,4),
  available_usd numeric(14,4),
  balance_currency text,
  balance_operations jsonb not null default '[]',
  balance_checked_at timestamptz,
  balance_check_requested boolean not null default true,
  low_balance_alerted boolean not null default false,
  catalog_synced_at timestamptz,
  catalog_sync_requested boolean not null default true,
  updated_at timestamptz not null default now()
);
-- The owner's markup: 40 %.
insert into public.esim_settings (id, function_url, markup_percent)
values (true, 'https://kjerylrrcryvcqzlcpac.supabase.co/functions/v1/esim-orders', 40);

-- ---------- catalogue ----------
-- A copy of GET /esim/packages. cost_usd is TransitPay's price for us; the
-- customer's price is esim_customer_price(cost_usd).
create table public.esim_packages (
  id uuid primary key,
  code text not null,
  name text not null,
  destination_code text not null,
  covered_country_codes text[] not null default '{}',
  data_allowance_type text not null,
  data_volume_bytes bigint,
  validity_days integer,
  fup_policy text,
  cost_usd numeric(14,4) not null,
  currency text not null,
  is_available boolean not null default false,
  activation_type text,
  is_refundable boolean,
  ip_location text,
  networks jsonb,
  network_types text,
  unused_validity_days integer,
  receives_sms boolean,
  -- In the last catalogue TransitPay sent.
  in_catalog boolean not null default true,
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index esim_packages_destination_idx on public.esim_packages (destination_code)
  where in_catalog and is_available;

-- ---------- orders ----------
--   awaiting_payment → paid (an admin saw the money) → sent (TransitPay took
--   the order) → issued
--   on_hold — TransitPay refused the order (insufficient_balance and other
--     400s), or the price went up: an admin sends it again or cancels it;
--   failed — no eSIM (TransitPay's Failed, package_unavailable, cancelled
--     after payment): the money goes back to the customer → refunded;
--   cancelled — not paid.
create table public.esim_orders (
  id uuid primary key default gen_random_uuid(),
  number integer generated always as identity (start with 1001) unique,
  client_request_id text not null unique
    constraint esim_orders_client_request_id_check check (client_request_id ~ '^[A-Za-z0-9-]{1,100}$'),
  -- The buyer (profiles.id is the account id); kept when the account goes.
  user_id uuid references public.profiles (id) on delete set null,
  package_id uuid not null references public.esim_packages (id),
  -- The package as the customer bought it.
  package jsonb not null,
  price_usd numeric(12,2) not null constraint esim_orders_price_check check (price_usd > 0),
  -- TransitPay's catalogue price when the order was made.
  cost_usd numeric(14,4) not null,
  status text not null default 'awaiting_payment'
    constraint esim_orders_status_check check (status in ('awaiting_payment', 'paid', 'sent',
      'issued', 'on_hold', 'failed', 'refunded', 'cancelled')),
  hold_reason text,
  failure_reason text,
  -- An admin sent it again after the price went up.
  price_override boolean not null default false,
  tp_order_id uuid unique,
  tp_status text,
  -- What TransitPay charges: the order's priceAmount (rule 6).
  tp_price_usd numeric(14,4),
  tp_currency text,
  tp_created_at timestamptz,
  iccid text,
  esim_expires_at timestamptz,
  send_attempts integer not null default 0,
  polls integer not null default 0,
  error_streak integer not null default 0,
  -- An order request ended without an answer: TransitPay may have the order.
  -- Only the same request with the same client_request_id may follow.
  uncertain boolean not null default false,
  next_attempt_at timestamptz,
  locked_until timestamptz,
  last_error text,
  paid_at timestamptz,
  -- The admin who marked it paid.
  paid_by uuid,
  payment_note text constraint esim_orders_payment_note_check check (char_length(payment_note) <= 500),
  sent_at timestamptz,
  issued_at timestamptz,
  failed_at timestamptz,
  refunded_at timestamptz,
  -- The admin who returned the money.
  refunded_by uuid,
  refund_note text constraint esim_orders_refund_note_check check (char_length(refund_note) <= 500),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index esim_orders_user_idx on public.esim_orders (user_id, created_at desc);
create index esim_orders_due_idx on public.esim_orders (next_attempt_at) where status in ('paid', 'sent');
create index esim_orders_status_idx on public.esim_orders (status, created_at desc);

-- One purchase has one client_request_id, forever (rule 2).
create or replace function public.esim_orders_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.client_request_id is distinct from old.client_request_id then
    raise exception 'esim_client_request_id_fixed: client_request_id не меняется' using errcode = '22023';
  end if;
  if old.tp_order_id is not null and new.tp_order_id is distinct from old.tp_order_id then
    raise exception 'esim_tp_order_fixed: заказ TransitPay не меняется' using errcode = '22023';
  end if;
  new.updated_at := now();
  return new;
end
$$;
create trigger esim_orders_guard before update on public.esim_orders
  for each row execute function public.esim_orders_guard();

-- ---------- installation data ----------
-- Only ciphertext (base64 of AES-GCM over the installation JSON). The key is
-- the edge functions' secret ESIM_DATA_KEY; the database never sees it.
create table public.esim_installations (
  order_id uuid primary key references public.esim_orders (id) on delete cascade,
  ciphertext text not null
    constraint esim_installations_ciphertext_check check (ciphertext ~ '^[A-Za-z0-9+/]+=*$' and char_length(ciphertext) between 16 and 8000),
  iv text not null constraint esim_installations_iv_check check (iv ~ '^[A-Za-z0-9+/]+=*$' and char_length(iv) between 8 and 64),
  key_version smallint not null default 1,
  created_at timestamptz not null default now()
);

-- ---------- emails ----------
-- dedupe_key is unique: the same email is never queued twice.
create table public.esim_emails (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null unique,
  kind text not null constraint esim_emails_kind_check check (kind in ('order_ready', 'order_failed',
    'admin_new_order', 'admin_refund_due', 'admin_hold', 'admin_low_balance', 'admin_paused',
    'admin_unknown_status', 'admin_errors')),
  to_email text not null,
  lang text not null default 'ru' constraint esim_emails_lang_check check (lang in ('ru', 'en', 'ky')),
  order_id uuid references public.esim_orders (id) on delete cascade,
  -- Never the installation data.
  data jsonb not null default '{}',
  status text not null default 'pending'
    constraint esim_emails_status_check check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  last_error text,
  provider_id text,
  locked_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index esim_emails_pending_idx on public.esim_emails (created_at) where status in ('pending', 'sending');

alter table public.esim_settings enable row level security;
alter table public.esim_packages enable row level security;
alter table public.esim_orders enable row level security;
alter table public.esim_installations enable row level security;
alter table public.esim_emails enable row level security;
revoke all on public.esim_settings, public.esim_packages, public.esim_orders,
  public.esim_installations, public.esim_emails from anon, authenticated;
grant all on public.esim_settings, public.esim_packages, public.esim_orders,
  public.esim_installations, public.esim_emails to service_role;

-- ---------- helpers ----------
-- The customer's price: our cost plus the markup, rounded up to a cent.
create or replace function public.esim_customer_price(_cost numeric)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select (ceil(_cost * (1 + s.markup_percent / 100) * 100) / 100)::numeric(12,2)
  from public.esim_settings s where s.id
$$;

-- TransitPay's money: a decimal string such as "1.9500" (rule 6); null when
-- it is anything else.
create or replace function public.esim_decimal(_v text)
returns numeric
language sql
immutable
set search_path = public
as $$
  select case when _v ~ '^-?[0-9]{1,10}(\.[0-9]{1,8})?$' then _v::numeric end
$$;

-- A UTC time from TransitPay, or null.
create or replace function public.esim_time(_v text)
returns timestamptz
language plpgsql
stable
set search_path = public
as $$
begin
  return _v::timestamptz;
exception when others then
  return null;
end
$$;

-- The pause between two reads of an order (rule 5): every 5 s for the first
-- half minute, then longer, then once a minute.
create or replace function public.esim_poll_delay(_polls integer)
returns interval
language sql
immutable
set search_path = public
as $$
  select case
    when _polls < 6 then interval '5 seconds'
    when _polls < 9 then interval '10 seconds'
    when _polls < 12 then interval '20 seconds'
    when _polls < 15 then interval '30 seconds'
    else interval '60 seconds'
  end
$$;

-- An email to the team: the alert addresses of the settings, or else every
-- active admin. _key makes it once per event.
create or replace function public.esim_alert(_kind text, _key text, _order_id uuid, _data jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _to text[];
begin
  select s.alert_emails into _to from public.esim_settings s where s.id;
  if coalesce(cardinality(_to), 0) = 0 then
    select array_agg(distinct lower(u.email::text)) into _to
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.is_admin and p.status = 'active' and u.email is not null;
  end if;
  insert into public.esim_emails (dedupe_key, kind, to_email, lang, order_id, data)
  select _kind || ':' || _key || ':' || lower(e), _kind, e, 'ru', _order_id, coalesce(_data, '{}'::jsonb)
  from unnest(coalesce(_to, '{}')) e
  on conflict (dedupe_key) do nothing;
end
$$;

-- An email to the buyer, in their language. The data has no codes: the
-- email links to the cabinet.
create or replace function public.esim_notify_buyer(_kind text, _o public.esim_orders)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.esim_emails (dedupe_key, kind, to_email, lang, order_id, data)
  select _kind || ':' || _o.id, _kind, u.email::text, coalesce(p.preferred_language, 'ru'), _o.id,
    jsonb_build_object('number', _o.number, 'package', _o.package ->> 'name', 'price_usd', _o.price_usd)
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = _o.user_id and u.email is not null
  on conflict (dedupe_key) do nothing
$$;

-- What the team gets about an order.
create or replace function public.esim_order_brief(_o public.esim_orders)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('number', _o.number, 'package', _o.package ->> 'name',
    'price_usd', _o.price_usd, 'email', (select u.email::text from auth.users u where u.id = _o.user_id))
$$;

-- ---------- catalogue for everyone ----------
-- /esim: whether sales are open, and the destinations with the lowest price.
create or replace function public.esim_destinations()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'enabled', s.sales_enabled,
    'destinations', case when s.sales_enabled then coalesce((
      select jsonb_agg(jsonb_build_object('code', d.code, 'packages', d.n, 'from_usd', d.from_usd,
          'countries', d.countries) order by d.code)
      from (
        select p.destination_code as code, count(*) as n,
          min(public.esim_customer_price(p.cost_usd)) as from_usd,
          max(cardinality(p.covered_country_codes)) as countries
        from public.esim_packages p
        where p.in_catalog and p.is_available and p.currency = 'USD'
        group by p.destination_code
      ) d), '[]'::jsonb) else '[]'::jsonb end)
  from public.esim_settings s
  where s.id
$$;

-- The packages for a country or region: its own first, then the regional
-- packages that cover it.
create or replace function public.esim_packages_for(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', p.name, 'destination_code', p.destination_code,
      'covered_country_codes', p.covered_country_codes,
      'data_allowance_type', p.data_allowance_type, 'data_volume_bytes', p.data_volume_bytes,
      'validity_days', p.validity_days, 'fup_policy', p.fup_policy,
      'activation_type', p.activation_type, 'ip_location', p.ip_location,
      'networks', p.networks, 'network_types', p.network_types,
      'unused_validity_days', p.unused_validity_days, 'receives_sms', p.receives_sms,
      'price_usd', public.esim_customer_price(p.cost_usd))
    order by (p.destination_code = upper(btrim(p_code))) desc, p.cost_usd, p.validity_days, p.name), '[]'::jsonb)
  from public.esim_packages p
  join public.esim_settings s on s.id and s.sales_enabled
  where p.in_catalog and p.is_available and p.currency = 'USD'
    and (p.destination_code = upper(btrim(p_code)) or upper(btrim(p_code)) = any (p.covered_country_codes))
$$;

-- ---------- customers ----------
-- A new order for a signed-in customer: awaiting payment. The team gets an
-- email to look for the transfer.
create or replace function public.esim_create_order(p_package_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _p public.esim_packages;
  _id uuid := gen_random_uuid();
  _o public.esim_orders;
begin
  if not coalesce((select s.sales_enabled from public.esim_settings s where s.id), false) then
    raise exception 'esim_sales_closed: Продажа eSIM пока закрыта' using errcode = 'P0001', hint = 'sales_closed';
  end if;
  select * into _p from public.esim_packages where id = p_package_id;
  if not found or not _p.in_catalog or not _p.is_available or _p.currency <> 'USD' then
    raise exception 'esim_package_unavailable: Этот пакет сейчас недоступен — выберите другой'
      using errcode = 'P0001', hint = 'package_unavailable';
  end if;
  perform 1 from public.profiles where id = _uid for update;
  if (select count(*) from public.esim_orders o where o.user_id = _uid and o.status = 'awaiting_payment') >= 3 then
    raise exception 'esim_too_many_unpaid: У вас уже три неоплаченных заказа — оплатите или отмените один из них'
      using errcode = 'P0001', hint = 'too_many_unpaid';
  end if;

  insert into public.esim_orders (id, client_request_id, user_id, package_id, package, price_usd, cost_usd)
  values (_id, 'tr-' || _id::text, _uid, _p.id,
    jsonb_build_object('name', _p.name, 'destination_code', _p.destination_code,
      'covered_country_codes', _p.covered_country_codes, 'data_allowance_type', _p.data_allowance_type,
      'data_volume_bytes', _p.data_volume_bytes, 'validity_days', _p.validity_days,
      'fup_policy', _p.fup_policy, 'activation_type', _p.activation_type),
    public.esim_customer_price(_p.cost_usd), _p.cost_usd)
  returning * into _o;
  perform public.esim_alert('admin_new_order', _o.id::text, _o.id, public.esim_order_brief(_o));
  return _id;
end
$$;

-- The customer cancels an order they have not paid.
create or replace function public.esim_cancel_order(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  update public.esim_orders
  set status = 'cancelled', cancelled_at = now()
  where id = p_id and user_id = _uid and status = 'awaiting_payment';
  if not found then
    raise exception 'esim_order_not_cancellable: Этот заказ уже нельзя отменить — обновите страницу'
      using errcode = 'P0001', hint = 'not_cancellable';
  end if;
end
$$;

-- «Мои eSIM»: the customer's orders and how to pay. stage is what the
-- customer sees: awaiting_payment, preparing, review (TransitPay checks it by
-- hand), ready, refund_pending, refunded, cancelled.
create or replace function public.my_esim_orders()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
begin
  if _uid is null then
    raise exception 'auth_required: Нужно войти в аккаунт' using errcode = '42501', hint = 'not_authenticated';
  end if;
  return (
    select jsonb_build_object(
      'orders', coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', o.id, 'number', o.number, 'package', o.package, 'price_usd', o.price_usd,
            'stage', case
              when o.status = 'awaiting_payment' then 'awaiting_payment'
              when o.status in ('paid', 'sent', 'on_hold') then
                case when o.tp_status = 'NeedsReview' then 'review' else 'preparing' end
              when o.status = 'issued' then 'ready'
              when o.status = 'failed' then 'refund_pending'
              else o.status end,
            'created_at', o.created_at, 'paid_at', o.paid_at, 'issued_at', o.issued_at,
            'failed_at', o.failed_at, 'refunded_at', o.refunded_at, 'cancelled_at', o.cancelled_at,
            'iccid', o.iccid, 'esim_expires_at', o.esim_expires_at)
          order by o.created_at desc)
        from public.esim_orders o
        where o.user_id = _uid), '[]'::jsonb),
      'payment', jsonb_build_object('ru', s.payment_instructions_ru, 'en', s.payment_instructions_en,
        'ky', s.payment_instructions_ky, 'qr_url', s.payment_qr_url))
    from public.esim_settings s
    where s.id
  );
end
$$;

-- The encrypted installation data of the caller's issued eSIM. The edge
-- function esim-installation calls it with the customer's token and decrypts.
create or replace function public.my_esim_installation(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _r jsonb;
begin
  if _uid is null then
    raise exception 'auth_required: Нужно войти в аккаунт' using errcode = '42501', hint = 'not_authenticated';
  end if;
  select jsonb_build_object('ciphertext', i.ciphertext, 'iv', i.iv, 'key_version', i.key_version)
  into _r
  from public.esim_installations i
  join public.esim_orders o on o.id = i.order_id
  where o.id = p_order_id and o.user_id = _uid and o.status = 'issued';
  if _r is null then
    raise exception 'esim_order_not_found: Заказ не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  return _r;
end
$$;

-- ---------- admin ----------
-- Orders that wait for an admin: not paid yet, on hold, or money to return.
create or replace function public.admin_esim_waiting()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case when public.is_admin() then (
    select count(*)::integer from public.esim_orders
    where status in ('awaiting_payment', 'on_hold', 'failed')) else 0 end
$$;

-- Whether pg_cron runs the worker: the job «esim-orders» exists and is active.
create or replace function public.esim_schedule_ok()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _ok boolean := false;
begin
  if to_regclass('cron.job') is null then
    return false;
  end if;
  execute 'select exists (select 1 from cron.job where jobname = $1 and active)' into _ok using 'esim-orders';
  return coalesce(_ok, false);
exception when others then
  return false;
end
$$;

-- Settings (without the cron secret), the balance and the counts.
create or replace function public.admin_esim_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
begin
  return (
    select jsonb_build_object(
      'sales_enabled', s.sales_enabled, 'markup_percent', s.markup_percent,
      'low_balance_usd', s.low_balance_usd, 'alert_emails', to_jsonb(s.alert_emails),
      'payment_instructions_ru', s.payment_instructions_ru,
      'payment_instructions_en', s.payment_instructions_en,
      'payment_instructions_ky', s.payment_instructions_ky,
      'payment_qr_url', s.payment_qr_url,
      'paused_reason', s.paused_reason, 'paused_at', s.paused_at,
      'schedule_ok', public.esim_schedule_ok(),
      'balance_usd', s.balance_usd, 'reserved_usd', s.reserved_usd, 'available_usd', s.available_usd,
      'balance_currency', s.balance_currency, 'balance_operations', s.balance_operations,
      'balance_checked_at', s.balance_checked_at,
      'catalog_synced_at', s.catalog_synced_at,
      'packages_listed', (select count(*) from public.esim_packages p where p.in_catalog),
      'packages_available', (select count(*) from public.esim_packages p
        where p.in_catalog and p.is_available and p.currency = 'USD'),
      'counts', coalesce((select jsonb_object_agg(c.status, c.n) from (
        select o.status, count(*) as n from public.esim_orders o group by o.status) c), '{}'::jsonb),
      'admin_emails', coalesce((select jsonb_agg(distinct lower(u.email::text))
        from public.profiles p join auth.users u on u.id = p.id
        where p.is_admin and p.status = 'active' and u.email is not null), '[]'::jsonb))
    from public.esim_settings s
    where s.id
  );
end
$$;

-- Orders for the admin panel. p_filter: 'action' (waits for an admin),
-- 'active' (paid, sent), 'done' (issued, refunded, cancelled), a status, or
-- null for all. p_search: an order number or part of the buyer's email.
create or replace function public.admin_esim_orders(
  p_filter text default 'action', p_search text default null, p_limit integer default 50, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _q text := nullif(btrim(coalesce(p_search, '')), '');
begin
  return (
    with rows as (
      select o.*, u.email::text as email, p.name as buyer_name
      from public.esim_orders o
      left join auth.users u on u.id = o.user_id
      left join public.profiles p on p.id = o.user_id
      where (p_filter is null
          or (p_filter = 'action' and o.status in ('awaiting_payment', 'on_hold', 'failed'))
          or (p_filter = 'active' and o.status in ('paid', 'sent'))
          or (p_filter = 'done' and o.status in ('issued', 'refunded', 'cancelled'))
          or o.status = p_filter)
        and (_q is null or o.number::text = ltrim(_q, '#№ ')
          or u.email ilike '%' || replace(replace(_q, '%', ''), '_', '\_') || '%')
    )
    select jsonb_build_object(
      'total', (select count(*) from rows),
      'orders', coalesce((select jsonb_agg(jsonb_build_object(
          'id', r.id, 'number', r.number, 'status', r.status, 'email', r.email, 'buyer_name', r.buyer_name,
          'package', r.package, 'price_usd', r.price_usd, 'cost_usd', coalesce(r.tp_price_usd, r.cost_usd),
          'hold_reason', r.hold_reason, 'failure_reason', r.failure_reason, 'last_error', r.last_error,
          'uncertain', r.uncertain, 'tp_order_id', r.tp_order_id, 'tp_status', r.tp_status,
          'iccid', r.iccid, 'send_attempts', r.send_attempts, 'polls', r.polls,
          'payment_note', r.payment_note, 'refund_note', r.refund_note,
          'created_at', r.created_at, 'paid_at', r.paid_at, 'sent_at', r.sent_at,
          'issued_at', r.issued_at, 'failed_at', r.failed_at, 'refunded_at', r.refunded_at,
          'cancelled_at', r.cancelled_at)
        order by r.created_at desc)
        from (select * from rows order by created_at desc
          limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) r),
        '[]'::jsonb))
  );
end
$$;

-- Saves the settings. p_data: sales_enabled, markup_percent, low_balance_usd,
-- alert_emails (array), payment_instructions_ru/en/ky, payment_qr_url (a file
-- uploaded to site-media/esim/, or empty).
create or replace function public.admin_esim_save_settings(p_data jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.esim_settings;
  _new public.esim_settings;
  _d jsonb := coalesce(p_data, '{}'::jsonb);
  _enabled boolean;
  _markup numeric;
  _low numeric;
  _emails text[];
  _pay_ru text := nullif(btrim(coalesce(_d ->> 'payment_instructions_ru', '')), '');
  _pay_en text := nullif(btrim(coalesce(_d ->> 'payment_instructions_en', '')), '');
  _pay_ky text := nullif(btrim(coalesce(_d ->> 'payment_instructions_ky', '')), '');
  _qr text := nullif(btrim(coalesce(_d ->> 'payment_qr_url', '')), '');
begin
  if jsonb_typeof(_d) <> 'object' then
    raise exception 'esim_invalid_data: Нет данных' using errcode = '22023', hint = 'invalid_data';
  end if;
  select * into _old from public.esim_settings where id for update;

  _enabled := case jsonb_typeof(_d -> 'sales_enabled') when 'boolean' then (_d ->> 'sales_enabled')::boolean
    else _old.sales_enabled end;
  _markup := public.esim_decimal(coalesce(_d ->> 'markup_percent', _old.markup_percent::text));
  if _markup is null or _markup < 0 or _markup > 500 then
    raise exception 'esim_invalid_markup: Наценка — от 0 до 500 %%' using errcode = '22023', hint = 'invalid_markup';
  end if;
  _low := public.esim_decimal(coalesce(_d ->> 'low_balance_usd', _old.low_balance_usd::text));
  if _low is null or _low < 0 or _low > 1000000 then
    raise exception 'esim_invalid_threshold: Порог баланса — число в долларах' using errcode = '22023', hint = 'invalid_threshold';
  end if;
  if jsonb_typeof(_d -> 'alert_emails') = 'array' then
    select coalesce(array_agg(distinct lower(btrim(e))) filter (where btrim(e) <> ''), '{}')
    into _emails from jsonb_array_elements_text(_d -> 'alert_emails') e;
  else
    _emails := _old.alert_emails;
  end if;
  if cardinality(_emails) > 10
     or exists (select 1 from unnest(_emails) e where e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(e) > 254) then
    raise exception 'esim_invalid_email: Проверьте адреса для писем — до 10 адресов' using errcode = '22023', hint = 'invalid_email';
  end if;
  if char_length(coalesce(_pay_ru, '')) > 2000 or char_length(coalesce(_pay_en, '')) > 2000
     or char_length(coalesce(_pay_ky, '')) > 2000 then
    raise exception 'esim_text_too_long: Как оплатить — не больше 2000 символов' using errcode = '22023', hint = 'text_too_long';
  end if;
  if _qr is not null and _qr is distinct from _old.payment_qr_url then
    perform public.site_media_check(_qr, 'esim', 'image');
  end if;
  if _enabled and _pay_ru is null then
    raise exception 'esim_payment_required: Чтобы открыть продажу, напишите, как оплатить' using errcode = '22023', hint = 'payment_required';
  end if;

  update public.esim_settings s
  set sales_enabled = _enabled, markup_percent = round(_markup, 2), low_balance_usd = round(_low, 2),
      alert_emails = _emails, payment_instructions_ru = _pay_ru, payment_instructions_en = _pay_en,
      payment_instructions_ky = _pay_ky, payment_qr_url = _qr,
      -- A new threshold is checked at once.
      low_balance_alerted = case when round(_low, 2) = _old.low_balance_usd then s.low_balance_alerted else false end,
      balance_check_requested = s.balance_check_requested or round(_low, 2) <> _old.low_balance_usd,
      updated_at = now()
  where s.id
  returning * into _new;
  perform public.log_admin_action('esim.settings', 'esim_settings', null,
    to_jsonb(_old) - 'cron_secret' - 'balance_operations', to_jsonb(_new) - 'cron_secret' - 'balance_operations');
end
$$;

-- The admin saw the money: the order goes to TransitPay.
create or replace function public.admin_esim_mark_paid(p_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.esim_orders;
  _new public.esim_orders;
begin
  select * into _old from public.esim_orders where id = p_id for update;
  if not found then
    raise exception 'esim_order_not_found: Заказ не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _old.status not in ('awaiting_payment', 'cancelled') then
    raise exception 'esim_transition_not_allowed: Это действие сейчас недоступно — обновите страницу'
      using errcode = 'P0001', hint = 'transition_not_allowed';
  end if;
  if char_length(coalesce(p_note, '')) > 500 then
    raise exception 'esim_text_too_long: Заметка — не больше 500 символов' using errcode = '22023', hint = 'text_too_long';
  end if;
  update public.esim_orders
  set status = 'paid', paid_at = now(), paid_by = _uid, cancelled_at = null,
      payment_note = nullif(btrim(coalesce(p_note, '')), ''), next_attempt_at = now(), error_streak = 0
  where id = p_id
  returning * into _new;
  perform public.log_admin_action('esim.paid', 'esim_order', p_id,
    jsonb_build_object('status', _old.status), jsonb_build_object('status', _new.status, 'note', _new.payment_note));
  perform public.esim_kick();
end
$$;

-- Cancels an order: an unpaid one — just cancelled; a paid one that
-- TransitPay surely does not have — failed, the money goes back.
create or replace function public.admin_esim_cancel(p_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.esim_orders;
  _new public.esim_orders;
begin
  select * into _old from public.esim_orders where id = p_id for update;
  if not found then
    raise exception 'esim_order_not_found: Заказ не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _old.status = 'awaiting_payment' then
    update public.esim_orders set status = 'cancelled', cancelled_at = now() where id = p_id
    returning * into _new;
  elsif (_old.status = 'on_hold' and coalesce(_old.hold_reason, '') <> 'idempotency_conflict')
     or (_old.status = 'paid' and _old.send_attempts = 0) then
    -- on_hold: TransitPay refused the order, so it has none. idempotency_conflict
    -- means it has an order with this id: that one is for TransitPay's support.
    if _old.uncertain or _old.tp_order_id is not null then
      raise exception 'esim_order_maybe_sent: Заказ мог дойти до TransitPay — отправьте его снова или напишите в TransitPay'
        using errcode = 'P0001', hint = 'maybe_sent';
    end if;
    update public.esim_orders
    set status = 'failed', failure_reason = 'cancelled', failed_at = now(), next_attempt_at = null,
        refund_note = nullif(btrim(coalesce(p_note, '')), '')
    where id = p_id
    returning * into _new;
    perform public.esim_notify_buyer('order_failed', _new);
  else
    raise exception 'esim_transition_not_allowed: Это действие сейчас недоступно — обновите страницу'
      using errcode = 'P0001', hint = 'transition_not_allowed';
  end if;
  perform public.log_admin_action('esim.cancel', 'esim_order', p_id,
    jsonb_build_object('status', _old.status, 'hold_reason', _old.hold_reason),
    jsonb_build_object('status', _new.status));
end
$$;

-- Sends an order on hold again, with the same client_request_id (after a
-- top-up, or accepting a higher price).
create or replace function public.admin_esim_resend(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.esim_orders;
begin
  select * into _old from public.esim_orders where id = p_id for update;
  if not found then
    raise exception 'esim_order_not_found: Заказ не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _old.status <> 'on_hold' then
    raise exception 'esim_transition_not_allowed: Это действие сейчас недоступно — обновите страницу'
      using errcode = 'P0001', hint = 'transition_not_allowed';
  end if;
  update public.esim_orders
  set status = 'paid', hold_reason = null, next_attempt_at = now(), error_streak = 0,
      price_override = price_override or _old.hold_reason = 'price_increased'
  where id = p_id;
  perform public.log_admin_action('esim.resend', 'esim_order', p_id,
    jsonb_build_object('status', _old.status, 'hold_reason', _old.hold_reason), jsonb_build_object('status', 'paid'));
  perform public.esim_kick();
end
$$;

-- The admin returned the money of a failed order.
create or replace function public.admin_esim_mark_refunded(p_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.esim_orders;
begin
  select * into _old from public.esim_orders where id = p_id for update;
  if not found then
    raise exception 'esim_order_not_found: Заказ не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _old.status <> 'failed' then
    raise exception 'esim_transition_not_allowed: Это действие сейчас недоступно — обновите страницу'
      using errcode = 'P0001', hint = 'transition_not_allowed';
  end if;
  if char_length(coalesce(p_note, '')) > 500 then
    raise exception 'esim_text_too_long: Заметка — не больше 500 символов' using errcode = '22023', hint = 'text_too_long';
  end if;
  update public.esim_orders
  set status = 'refunded', refunded_at = now(), refunded_by = _uid,
      refund_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), refund_note)
  where id = p_id;
  perform public.log_admin_action('esim.refunded', 'esim_order', p_id,
    jsonb_build_object('status', _old.status), jsonb_build_object('status', 'refunded', 'note', p_note));
end
$$;

-- After a new key or TransitPay's fix: requests start again.
create or replace function public.admin_esim_resume()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old text;
begin
  select paused_reason into _old from public.esim_settings where id for update;
  update public.esim_settings
  set paused_reason = null, paused_at = null, balance_check_requested = true,
      catalog_sync_requested = true, updated_at = now()
  where id;
  perform public.log_admin_action('esim.resume', 'esim_settings', null,
    jsonb_build_object('paused_reason', _old), jsonb_build_object('paused_reason', null));
  perform public.esim_kick();
end
$$;

-- «Обновить сейчас»: the catalogue and the balance on the next run.
create or replace function public.admin_esim_refresh()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
begin
  update public.esim_settings
  set catalog_sync_requested = true, balance_check_requested = true, updated_at = now()
  where id;
  perform public.esim_kick();
end
$$;

-- ---------- the worker (service role) ----------
-- What the run has to do besides the orders.
create or replace function public.esim_worker_state()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'paused_reason', s.paused_reason,
    'site_url', s.site_url,
    'catalog_due', s.catalog_sync_requested or s.catalog_synced_at is null
      or s.catalog_synced_at < now() - interval '6 hours',
    'balance_due', s.balance_check_requested or s.balance_checked_at is null
      or s.balance_checked_at < now() - interval '15 minutes')
  from public.esim_settings s
  where s.id
$$;

-- Stops all requests to TransitPay (401, 403, 404 of the account, or no key)
-- and tells the team once.
create or replace function public.esim_pause(p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.esim_settings;
begin
  select * into _s from public.esim_settings where id for update;
  if _s.paused_reason is not null then
    return;
  end if;
  update public.esim_settings set paused_reason = left(p_reason, 50), paused_at = now(), updated_at = now()
  where id;
  perform public.esim_alert('admin_paused', left(p_reason, 50) || ':' || extract(epoch from now())::bigint, null,
    jsonb_build_object('reason', left(p_reason, 50)));
end
$$;

-- One package of TransitPay's answer as a row; null when it is unusable.
create or replace function public.esim_package_row(_i jsonb)
returns public.esim_packages
language plpgsql
stable
set search_path = public
as $$
declare
  _r public.esim_packages;
begin
  if jsonb_typeof(_i) <> 'object' or coalesce(_i ->> 'id', '') !~* '^[0-9a-f-]{36}$'
     or jsonb_typeof(_i -> 'priceAmount') is distinct from 'string'
     or public.esim_decimal(_i ->> 'priceAmount') is null then
    return null;
  end if;
  _r.id := (_i ->> 'id')::uuid;
  _r.code := left(coalesce(_i ->> 'code', ''), 200);
  _r.name := left(coalesce(_i ->> 'name', ''), 300);
  _r.destination_code := upper(left(coalesce(_i ->> 'destinationCode', ''), 40));
  _r.covered_country_codes := case when jsonb_typeof(_i -> 'coveredCountryCodes') = 'array'
    then array(select upper(left(x, 10)) from jsonb_array_elements_text(_i -> 'coveredCountryCodes') x)
    else '{}' end;
  _r.data_allowance_type := left(coalesce(_i ->> 'dataAllowanceType', ''), 40);
  _r.data_volume_bytes := case when jsonb_typeof(_i -> 'dataVolumeBytes') = 'number'
    then (_i ->> 'dataVolumeBytes')::numeric::bigint end;
  _r.validity_days := case when jsonb_typeof(_i -> 'validityDays') = 'number'
    then (_i ->> 'validityDays')::numeric::integer end;
  _r.fup_policy := left(_i ->> 'fupPolicy', 100);
  _r.cost_usd := public.esim_decimal(_i ->> 'priceAmount');
  _r.currency := upper(left(coalesce(_i ->> 'currency', ''), 10));
  _r.is_available := coalesce((_i ->> 'isAvailable')::boolean, false);
  _r.activation_type := left(_i ->> 'activationType', 40);
  _r.is_refundable := (_i ->> 'isRefundable')::boolean;
  _r.ip_location := left(_i ->> 'ipLocation', 100);
  _r.networks := case when jsonb_typeof(_i -> 'networks') = 'array' then _i -> 'networks' end;
  _r.network_types := left(_i ->> 'networkTypes', 50);
  _r.unused_validity_days := case when jsonb_typeof(_i -> 'unusedValidityDays') = 'number'
    then (_i ->> 'unusedValidityDays')::numeric::integer end;
  _r.receives_sms := (_i ->> 'receivesSms')::boolean;
  _r.in_catalog := true;
  _r.synced_at := now();
  _r.created_at := now();
  if _r.name = '' or _r.destination_code = '' then
    return null;
  end if;
  return _r;
exception when others then
  return null;
end
$$;

-- Saves packages from TransitPay. p_full: the whole catalogue (GET
-- /esim/packages) — the packages missing from it leave the catalogue (unless
-- the list is empty, which is never trusted). Returns how many were saved.
create or replace function public.esim_save_packages(p_items jsonb, p_full boolean default true)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _rows public.esim_packages[];
begin
  select coalesce(array_agg(r order by r.id), '{}') into _rows
  from (
    select distinct on (r.id) r.*
    from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]' end) e,
      lateral public.esim_package_row(e.value) r
    where r.id is not null
    order by r.id
  ) r;

  insert into public.esim_packages as p (id, code, name, destination_code, covered_country_codes,
    data_allowance_type, data_volume_bytes, validity_days, fup_policy, cost_usd, currency, is_available,
    activation_type, is_refundable, ip_location, networks, network_types, unused_validity_days,
    receives_sms, in_catalog, synced_at)
  select id, code, name, destination_code, covered_country_codes, data_allowance_type, data_volume_bytes,
    validity_days, fup_policy, cost_usd, currency, is_available, activation_type, is_refundable,
    ip_location, networks, network_types, unused_validity_days, receives_sms, true, now()
  from unnest(_rows)
  on conflict (id) do update set
    code = excluded.code, name = excluded.name, destination_code = excluded.destination_code,
    covered_country_codes = excluded.covered_country_codes,
    data_allowance_type = excluded.data_allowance_type, data_volume_bytes = excluded.data_volume_bytes,
    validity_days = excluded.validity_days, fup_policy = excluded.fup_policy,
    cost_usd = excluded.cost_usd, currency = excluded.currency, is_available = excluded.is_available,
    activation_type = excluded.activation_type, is_refundable = excluded.is_refundable,
    ip_location = excluded.ip_location, networks = excluded.networks,
    network_types = excluded.network_types, unused_validity_days = excluded.unused_validity_days,
    receives_sms = excluded.receives_sms, in_catalog = true, synced_at = now();

  if p_full then
    if cardinality(_rows) > 0 then
      update public.esim_packages p set in_catalog = false
      where p.in_catalog and not (p.id = any (select x.id from unnest(_rows) x));
    end if;
    update public.esim_settings
    set catalog_synced_at = now(), catalog_sync_requested = false, updated_at = now()
    where id;
  end if;
  return cardinality(_rows);
end
$$;

-- Saves GET /account and the latest GET /account/operations; alerts once
-- when the available amount falls below the threshold.
create or replace function public.esim_save_balance(p_account jsonb, p_operations jsonb default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.esim_settings;
  _available numeric := public.esim_decimal(p_account ->> 'availableAmount');
begin
  select * into _s from public.esim_settings where id for update;
  update public.esim_settings
  set balance_usd = public.esim_decimal(p_account ->> 'balance'),
      reserved_usd = public.esim_decimal(p_account ->> 'reservedAmount'),
      available_usd = _available,
      balance_currency = left(p_account ->> 'currency', 10),
      balance_operations = case when jsonb_typeof(p_operations) = 'array' then coalesce((
        select jsonb_agg(jsonb_build_object('id', o ->> 'id', 'kind', left(o ->> 'kind', 20),
            'amount', o ->> 'amount', 'currency', o ->> 'currency', 'order_id', o ->> 'orderId',
            'created_at', o ->> 'createdAtUtc') order by n)
        from jsonb_array_elements(p_operations) with ordinality as x(o, n) where n <= 20), '[]'::jsonb)
        else balance_operations end,
      balance_checked_at = now(), balance_check_requested = false,
      low_balance_alerted = case
        when _available is null then low_balance_alerted
        when _available < _s.low_balance_usd then true
        else false end,
      updated_at = now()
  where id;
  if _available is not null and _available < _s.low_balance_usd and not _s.low_balance_alerted then
    perform public.esim_alert('admin_low_balance', extract(epoch from now())::bigint::text, null,
      jsonb_build_object('available_usd', _available, 'threshold_usd', _s.low_balance_usd));
  end if;
end
$$;

-- Takes the orders that are due: paid ones to send, sent ones to read.
-- Returns them and, when none is due, how long until the next one.
create or replace function public.esim_claim_orders(p_limit integer default 10)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _jobs jsonb;
  _next numeric;
begin
  if (select paused_reason from public.esim_settings where id) is not null then
    return jsonb_build_object('jobs', '[]'::jsonb, 'next_in_ms', null);
  end if;
  with due as (
    select o.id from public.esim_orders o
    where o.status in ('paid', 'sent') and o.next_attempt_at <= now()
      and (o.locked_until is null or o.locked_until < now())
    order by o.next_attempt_at
    limit greatest(coalesce(p_limit, 10), 1)
    for update skip locked
  ), claimed as (
    update public.esim_orders o
    set locked_until = now() + interval '2 minutes',
        send_attempts = o.send_attempts + case when o.status = 'paid' then 1 else 0 end
    from due
    where o.id = due.id
    returning o.id, o.status, o.client_request_id, o.package_id, o.tp_order_id, o.uncertain,
      o.price_usd, o.price_override, o.send_attempts, o.polls
  )
  select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) into _jobs from claimed c;

  select extract(epoch from (min(o.next_attempt_at) - now())) * 1000 into _next
  from public.esim_orders o
  where o.status in ('paid', 'sent') and (o.locked_until is null or o.locked_until < now());
  return jsonb_build_object('jobs', _jobs,
    'next_in_ms', case when _next is null then null else greatest(_next, 0)::bigint end);
end
$$;

-- What happened to an order on TransitPay's side. The edge function sorts
-- the answer into an event; the rules live here:
--   package    — the package before ordering (TransitPay's guide: check
--                isAvailable and the current priceAmount before selling):
--                'ok', or the order fails (not sold) or waits (dearer than
--                the customer paid);
--   order      — an order object (POST 202/200, GET by id); p_install: the
--                encrypted installation data when the status is Issued;
--   refused    — a definite 400 to the order request ({code});
--   unavailable— the package is not sold now (the check before ordering);
--   price_up   — the package costs more than the customer paid ({cost});
--   error      — no answer, 5xx or an answer that makes no sense ({code,
--                during_send}): the same request later (rule 3);
--   release    — nothing happened (the run stopped): unlock.
create or replace function public.esim_order_event(
  p_id uuid, p_event text, p_data jsonb default '{}', p_install jsonb default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  _o public.esim_orders;
  _d jsonb := coalesce(p_data, '{}'::jsonb);
  _tp text := _d ->> 'status';
  _code text := left(coalesce(_d ->> 'code', ''), 100);
  _delay interval;
begin
  select * into _o from public.esim_orders where id = p_id for update;
  if not found then
    raise exception 'esim_order_not_found: Заказ не найден' using errcode = 'P0002';
  end if;
  if _o.status not in ('paid', 'sent') then
    update public.esim_orders set locked_until = null where id = p_id;
    return _o.status;
  end if;

  if p_event = 'release' then
    update public.esim_orders set locked_until = null where id = p_id;
    return _o.status;
  end if;

  if p_event = 'package' then
    if _o.status <> 'paid' or _o.uncertain then
      raise exception 'esim_bad_event: % для заказа в статусе %', p_event, _o.status using errcode = '22023';
    end if;
    if lower(coalesce(_d ->> 'id', '')) <> _o.package_id::text then
      raise exception 'esim_wrong_package: TransitPay вернул другой пакет' using errcode = '22023';
    end if;
    perform public.esim_save_packages(jsonb_build_array(_d), false);
    if (_d -> 'isAvailable') is distinct from 'true'::jsonb then
      p_event := 'unavailable';
    elsif not _o.price_override
      and coalesce(public.esim_decimal(_d ->> 'priceAmount'), 0) > _o.price_usd then
      p_event := 'price_up';
      _d := _d || jsonb_build_object('cost', _d ->> 'priceAmount');
    else
      return 'ok';
    end if;
  end if;

  if p_event = 'order' then
    if _d ->> 'clientRequestId' is distinct from _o.client_request_id
       or coalesce(_d ->> 'id', '') !~* '^[0-9a-f-]{36}$'
       or (_o.tp_order_id is not null and (_d ->> 'id')::uuid <> _o.tp_order_id) then
      raise exception 'esim_wrong_order: TransitPay вернул другой заказ' using errcode = '22023';
    end if;
    update public.esim_orders
    set status = 'sent',
        tp_order_id = (_d ->> 'id')::uuid,
        tp_status = left(_tp, 50),
        tp_price_usd = coalesce(public.esim_decimal(_d ->> 'priceAmount'), tp_price_usd),
        tp_currency = coalesce(left(_d ->> 'currency', 10), tp_currency),
        tp_created_at = coalesce(public.esim_time(_d ->> 'createdAtUtc'), tp_created_at),
        sent_at = coalesce(sent_at, now()),
        uncertain = false, error_streak = 0, last_error = null,
        polls = polls + case when _o.status = 'sent' then 1 else 0 end
    where id = p_id
    returning * into _o;

    if _tp = 'Issued' then
      if p_install is null then
        -- The short form (a repeated order request) has no installation data:
        -- read the order now.
        update public.esim_orders set next_attempt_at = now(), locked_until = null where id = p_id;
        return 'sent';
      end if;
      insert into public.esim_installations (order_id, ciphertext, iv, key_version)
      values (p_id, p_install ->> 'ciphertext', p_install ->> 'iv',
        coalesce((p_install ->> 'key_version')::smallint, 1))
      on conflict (order_id) do update
        set ciphertext = excluded.ciphertext, iv = excluded.iv, key_version = excluded.key_version;
      update public.esim_orders
      set status = 'issued', issued_at = coalesce(public.esim_time(_d ->> 'issuedAtUtc'), now()),
          iccid = left(_d #>> '{esim,iccid}', 40),
          esim_expires_at = public.esim_time(_d #>> '{esim,expiresAtUtc}'),
          next_attempt_at = null, locked_until = null
      where id = p_id
      returning * into _o;
      perform public.esim_notify_buyer('order_ready', _o);
      update public.esim_settings set balance_check_requested = true where id;
      return 'issued';
    elsif _tp = 'Failed' then
      update public.esim_orders
      set status = 'failed', failure_reason = 'transitpay_failed',
          failed_at = coalesce(public.esim_time(_d ->> 'failedAtUtc'), now()),
          next_attempt_at = null, locked_until = null
      where id = p_id
      returning * into _o;
      perform public.esim_notify_buyer('order_failed', _o);
      perform public.esim_alert('admin_refund_due', _o.id::text, _o.id,
        public.esim_order_brief(_o) || jsonb_build_object('reason', 'transitpay_failed'));
      update public.esim_settings set balance_check_requested = true where id;
      return 'failed';
    elsif _tp = 'NeedsReview' then
      _delay := interval '15 minutes';
    elsif _tp in ('Accepted', 'Processing') then
      _delay := public.esim_poll_delay(_o.polls);
    else
      -- An unknown status is «in progress»; the team hears of it once (rule 12).
      perform public.esim_alert('admin_unknown_status', _o.id::text || ':' || coalesce(_tp, 'null'), _o.id,
        public.esim_order_brief(_o) || jsonb_build_object('status', _tp));
      _delay := interval '5 minutes';
    end if;
    update public.esim_orders set next_attempt_at = now() + _delay, locked_until = null where id = p_id;
    return 'sent';
  end if;

  if p_event = 'unavailable' or (p_event = 'refused' and _code = 'package_unavailable') then
    -- Not sold now (rule 7): this package is not ordered again; the money
    -- goes back to the customer.
    if _o.status <> 'paid' or (p_event = 'unavailable' and _o.uncertain) then
      raise exception 'esim_bad_event: % для заказа в статусе %', p_event, _o.status using errcode = '22023';
    end if;
    update public.esim_packages set is_available = false where id = _o.package_id;
    update public.esim_settings set catalog_sync_requested = true where id;
    update public.esim_orders
    set status = 'failed', failure_reason = 'package_unavailable', failed_at = now(),
        uncertain = false, last_error = 'package_unavailable', next_attempt_at = null, locked_until = null
    where id = p_id
    returning * into _o;
    perform public.esim_notify_buyer('order_failed', _o);
    perform public.esim_alert('admin_refund_due', _o.id::text, _o.id,
      public.esim_order_brief(_o) || jsonb_build_object('reason', 'package_unavailable'));
    return 'failed';
  end if;

  if p_event in ('refused', 'price_up') then
    -- insufficient_balance is not repeated by itself (rule 8), other 400s
    -- need a fix (rule 10), a higher price needs an admin's yes.
    if _o.status <> 'paid' then
      raise exception 'esim_bad_event: % для заказа в статусе %', p_event, _o.status using errcode = '22023';
    end if;
    update public.esim_orders
    set status = 'on_hold',
        hold_reason = case when p_event = 'price_up' then 'price_increased'
          else coalesce(nullif(_code, ''), 'invalid_request') end,
        uncertain = case when p_event = 'refused' then false else uncertain end,
        last_error = case when p_event = 'price_up' then 'price_increased:' || coalesce(_d ->> 'cost', '')
          else nullif(_code, '') end,
        next_attempt_at = null, locked_until = null
    where id = p_id
    returning * into _o;
    perform public.esim_alert('admin_hold', _o.id::text || ':' || _o.send_attempts, _o.id,
      public.esim_order_brief(_o) || jsonb_build_object('reason', _o.hold_reason, 'cost', _d ->> 'cost'));
    if _o.hold_reason = 'insufficient_balance' then
      update public.esim_settings set balance_check_requested = true where id;
    end if;
    return 'on_hold';
  end if;

  if p_event = 'error' then
    update public.esim_orders
    set error_streak = error_streak + 1,
        uncertain = uncertain or coalesce((_d ->> 'during_send')::boolean, false),
        last_error = nullif(_code, ''),
        next_attempt_at = now() + least(interval '5 seconds' * power(2, least(error_streak, 10)), interval '5 minutes'),
        locked_until = null
    where id = p_id
    returning * into _o;
    if _o.error_streak = 5 then
      perform public.esim_alert('admin_errors', _o.id::text || ':' || _o.send_attempts || ':' || _o.polls, _o.id,
        public.esim_order_brief(_o) || jsonb_build_object('error', _o.last_error));
    end if;
    return _o.status;
  end if;

  raise exception 'esim_bad_event: неизвестное событие %', p_event using errcode = '22023';
end
$$;

-- Emails: takes a batch to send (with what the templates need), and the
-- sender's report.
create or replace function public.esim_emails_claim(p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _site text;
  _batch jsonb;
begin
  -- Stuck in «sending» for 15 minutes: try again.
  update public.esim_emails set status = 'pending', locked_at = null
  where status = 'sending' and locked_at < now() - interval '15 minutes';

  select s.site_url into _site from public.esim_settings s where s.id;
  with batch as (
    select m.id from public.esim_emails m
    where m.status = 'pending'
    order by m.created_at, m.id
    limit greatest(coalesce(p_limit, 20), 1)
    for update skip locked
  ), claimed as (
    update public.esim_emails m
    set status = 'sending', attempts = m.attempts + 1, locked_at = now()
    from batch
    where m.id = batch.id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'dedupe_key', c.dedupe_key,
      'to', c.to_email, 'lang', c.lang, 'order_id', c.order_id, 'data', c.data, 'site_url', _site)
    order by c.created_at, c.id), '[]'::jsonb)
  into _batch
  from claimed c;
  return _batch;
end
$$;

create or replace function public.esim_emails_mark(
  p_id uuid, p_ok boolean, p_error text default null, p_provider_id text default null)
returns void
language sql
security definer
set search_path = public
as $$
  update public.esim_emails set
    status = case when p_ok then 'sent' when attempts >= 5 then 'failed' else 'pending' end,
    sent_at = case when p_ok then now() end,
    last_error = case when p_ok then null else left(coalesce(p_error, 'error'), 500) end,
    provider_id = coalesce(p_provider_id, provider_id),
    locked_at = null
  where id = p_id and status = 'sending'
$$;

-- pg_cron, every minute (and right after an admin's action): calls the edge
-- function through pg_net when there is something to do. Without pg_net the
-- function can be called on a schedule from outside (docs/extra.md).
create or replace function public.esim_kick()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.esim_settings;
begin
  select * into _s from public.esim_settings where id;
  if _s.function_url is null or not exists (select 1 from pg_extension where extname = 'pg_net') then
    return;
  end if;
  if not (
    exists (select 1 from public.esim_emails where status = 'pending')
    or (_s.paused_reason is null and (
      exists (select 1 from public.esim_orders o
        where o.status in ('paid', 'sent') and o.next_attempt_at <= now() + interval '50 seconds')
      or _s.catalog_sync_requested or _s.catalog_synced_at is null
      or _s.catalog_synced_at < now() - interval '6 hours'
      or _s.balance_check_requested or _s.balance_checked_at is null
      or _s.balance_checked_at < now() - interval '15 minutes'))) then
    return;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 10000)'
    using _s.function_url, '{}'::jsonb,
      jsonb_build_object('content-type', 'application/json', 'x-cron-secret', _s.cron_secret::text);
end
$$;

-- ---------- rights ----------
revoke all on function public.esim_orders_guard() from public, anon, authenticated;
revoke all on function public.esim_customer_price(numeric) from public, anon, authenticated;
revoke all on function public.esim_decimal(text) from public, anon, authenticated;
revoke all on function public.esim_time(text) from public, anon, authenticated;
revoke all on function public.esim_poll_delay(integer) from public, anon, authenticated;
revoke all on function public.esim_alert(text, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.esim_notify_buyer(text, public.esim_orders) from public, anon, authenticated;
revoke all on function public.esim_order_brief(public.esim_orders) from public, anon, authenticated;
revoke all on function public.esim_package_row(jsonb) from public, anon, authenticated;
revoke all on function public.esim_schedule_ok() from public, anon, authenticated;

revoke all on function public.esim_destinations() from public;
revoke all on function public.esim_packages_for(text) from public;
grant execute on function public.esim_destinations() to anon, authenticated;
grant execute on function public.esim_packages_for(text) to anon, authenticated;

revoke all on function public.esim_create_order(uuid) from public, anon;
revoke all on function public.esim_cancel_order(uuid) from public, anon;
revoke all on function public.my_esim_orders() from public, anon;
revoke all on function public.my_esim_installation(uuid) from public, anon;
grant execute on function public.esim_create_order(uuid) to authenticated;
grant execute on function public.esim_cancel_order(uuid) to authenticated;
grant execute on function public.my_esim_orders() to authenticated;
grant execute on function public.my_esim_installation(uuid) to authenticated;

revoke all on function public.admin_esim_waiting() from public, anon;
revoke all on function public.admin_esim_overview() from public, anon;
revoke all on function public.admin_esim_orders(text, text, integer, integer) from public, anon;
revoke all on function public.admin_esim_save_settings(jsonb) from public, anon;
revoke all on function public.admin_esim_mark_paid(uuid, text) from public, anon;
revoke all on function public.admin_esim_cancel(uuid, text) from public, anon;
revoke all on function public.admin_esim_resend(uuid) from public, anon;
revoke all on function public.admin_esim_mark_refunded(uuid, text) from public, anon;
revoke all on function public.admin_esim_resume() from public, anon;
revoke all on function public.admin_esim_refresh() from public, anon;
grant execute on function public.admin_esim_waiting() to authenticated;
grant execute on function public.admin_esim_overview() to authenticated;
grant execute on function public.admin_esim_orders(text, text, integer, integer) to authenticated;
grant execute on function public.admin_esim_save_settings(jsonb) to authenticated;
grant execute on function public.admin_esim_mark_paid(uuid, text) to authenticated;
grant execute on function public.admin_esim_cancel(uuid, text) to authenticated;
grant execute on function public.admin_esim_resend(uuid) to authenticated;
grant execute on function public.admin_esim_mark_refunded(uuid, text) to authenticated;
grant execute on function public.admin_esim_resume() to authenticated;
grant execute on function public.admin_esim_refresh() to authenticated;

revoke all on function public.esim_worker_state() from public, anon, authenticated;
revoke all on function public.esim_pause(text) from public, anon, authenticated;
revoke all on function public.esim_save_packages(jsonb, boolean) from public, anon, authenticated;
revoke all on function public.esim_save_balance(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.esim_claim_orders(integer) from public, anon, authenticated;
revoke all on function public.esim_order_event(uuid, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.esim_emails_claim(integer) from public, anon, authenticated;
revoke all on function public.esim_emails_mark(uuid, boolean, text, text) from public, anon, authenticated;
revoke all on function public.esim_kick() from public, anon, authenticated;
grant execute on function public.esim_worker_state() to service_role;
grant execute on function public.esim_pause(text) to service_role;
grant execute on function public.esim_save_packages(jsonb, boolean) to service_role;
grant execute on function public.esim_save_balance(jsonb, jsonb) to service_role;
grant execute on function public.esim_claim_orders(integer) to service_role;
grant execute on function public.esim_order_event(uuid, text, jsonb, jsonb) to service_role;
grant execute on function public.esim_emails_claim(integer) to service_role;
grant execute on function public.esim_emails_mark(uuid, boolean, text, text) to service_role;
grant execute on function public.esim_kick() to service_role;

-- ---------- schedule ----------
-- The pg_cron job is not created here: Lovable's migrations refuse a cron job
-- that ends in an HTTP call. It is one statement run once outside migrations
-- (docs/extra.md, «Запуск»):
--   select cron.schedule('esim-orders', '* * * * *', 'select public.esim_kick()');
-- /admin/esim shows a warning while it is missing (esim_schedule_ok()).
