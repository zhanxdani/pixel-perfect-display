-- ============ eSIM Travel: eSIMs from TransitPay — part 1: tables ============
-- docs/extra.md, «eSIM Travel». TransitPay sells the eSIMs from our prepaid
-- USD balance. The customer pays Tourricon by bank transfer or QR, an admin
-- confirms the payment, then the edge function esim-orders orders the eSIM,
-- follows it to Issued or Failed and sends the emails.
--   * esim_settings — one row: sales on/off, markup, payment details, alerts,
--     and the worker's state (balance, the pause after 401/403);
--   * esim_packages — the catalogue (synced 4 times a day), with our cost;
--   * esim_orders — one row per purchase. client_request_id is set with the
--     row, before any request, and never changes: TransitPay's idempotency
--     key — a new one would buy a second eSIM;
--   * esim_installations — the installation data, encrypted by the edge
--     function (AES-256-GCM from the secret ESIM_DATA_KEY): only ciphertext;
--   * esim_emails — the outbox: customer emails (a link to the cabinet, never
--     the codes) and alerts to the team.
-- The tables are closed to anon and authenticated: customers and admins go
-- through functions, the worker uses the service role.
--
-- Part 1 (this file): the tables and the first helpers — what Lovable applied
-- as drizzle/migrations/0020_cc_esim.sql (+ 0021). Everything here can run
-- again. Part 2 — the functions: drizzle/migrations/0022_cc_esim_functions.sql
-- (Lovable's copy; the original is removed).

-- ---------- settings ----------
create table if not exists public.esim_settings (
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
values (true, 'https://kjerylrrcryvcqzlcpac.supabase.co/functions/v1/esim-orders', 40)
on conflict (id) do nothing;

-- ---------- catalogue ----------
-- A copy of GET /esim/packages. cost_usd is TransitPay's price for us; the
-- customer's price is esim_customer_price(cost_usd).
create table if not exists public.esim_packages (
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
create index if not exists esim_packages_destination_idx on public.esim_packages (destination_code)
  where in_catalog and is_available;

-- ---------- orders ----------
--   awaiting_payment → paid (an admin saw the money) → sent (TransitPay took
--   the order) → issued
--   on_hold — TransitPay refused the order (insufficient_balance and other
--     400s), or the price went up: an admin sends it again or cancels it;
--   failed — no eSIM (TransitPay's Failed, package_unavailable, cancelled
--     after payment): the money goes back to the customer → refunded;
--   cancelled — not paid.
create table if not exists public.esim_orders (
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
create index if not exists esim_orders_user_idx on public.esim_orders (user_id, created_at desc);
create index if not exists esim_orders_due_idx on public.esim_orders (next_attempt_at) where status in ('paid', 'sent');
create index if not exists esim_orders_status_idx on public.esim_orders (status, created_at desc);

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
drop trigger if exists esim_orders_guard on public.esim_orders;
create trigger esim_orders_guard before update on public.esim_orders
  for each row execute function public.esim_orders_guard();

-- ---------- installation data ----------
-- Only ciphertext (base64 of AES-GCM over the installation JSON). The key is
-- the edge functions' secret ESIM_DATA_KEY; the database never sees it.
create table if not exists public.esim_installations (
  order_id uuid primary key references public.esim_orders (id) on delete cascade,
  ciphertext text not null
    constraint esim_installations_ciphertext_check check (ciphertext ~ '^[A-Za-z0-9+/]+=*$' and char_length(ciphertext) between 16 and 8000),
  iv text not null constraint esim_installations_iv_check check (iv ~ '^[A-Za-z0-9+/]+=*$' and char_length(iv) between 8 and 64),
  key_version smallint not null default 1,
  created_at timestamptz not null default now()
);

-- ---------- emails ----------
-- dedupe_key is unique: the same email is never queued twice.
create table if not exists public.esim_emails (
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
create index if not exists esim_emails_pending_idx on public.esim_emails (created_at) where status in ('pending', 'sending');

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
