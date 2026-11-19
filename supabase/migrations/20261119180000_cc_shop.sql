-- «Всё для туристов» (docs/shop.md): gear for rent and for sale from partner
-- shops and rentals. Tourricon is the shop window: a traveller leaves a
-- request, the shop confirms it and hands the thing over; money changes hands
-- in the shop.
--
--   * shop_sellers, shop_categories, shop_items — the catalogue;
--   * shop_requests — a traveller's request (rent with dates, or a purchase);
--   * shop_daily_stats — views, requests and WhatsApp clicks per item and day,
--     counted like tour views (one visitor once a day, a salted hash kept two
--     days: tour_stat_salts, 20261104160000_cc_top_picks.sql);
--   * telegram_shop_notifications — its own Telegram queue, like the one of
--     friends and trips (20261106120000_cc_social.sql): the common queue and
--     telegram_notifications_claim() stay as they are, and a telegram-notify
--     without the shop templates never sees these messages.
--
-- Nobody reads or writes the tables through the API: every table is under RLS
-- with no rights for anon and authenticated. The site reads through security
-- definer functions that return only what is public (a shop's phone and
-- telegram_chat_id never leave the database for a guest) and writes through
-- submit_shop_request / cancel_shop_request (signed-in travellers) and the
-- admin_* functions (assert_admin, each change in admin_audit_log).
--
-- Running this again changes nothing.

-- ---------- tables ----------
create table if not exists public.shop_sellers (
  id uuid primary key default gen_random_uuid(),
  -- «sellers» is the address of the shops' own pages (/shop/sellers/<slug>).
  slug text not null unique
    constraint shop_sellers_slug_check check (slug ~ '^[a-z0-9][a-z0-9-]{0,59}$' and slug <> 'sellers'),
  name text not null constraint shop_sellers_name_check check (char_length(name) between 1 and 80 and name = btrim(name)),
  kind text not null default 'both' constraint shop_sellers_kind_check check (kind in ('shop', 'rental', 'both')),
  city text constraint shop_sellers_city_check check (char_length(city) <= 80),
  address text constraint shop_sellers_address_check check (char_length(address) <= 200),
  region_id uuid references public.regions (id) on delete set null,
  logo_url text constraint shop_sellers_logo_check check (char_length(logo_url) <= 1000),
  description_ru text constraint shop_sellers_description_ru_check check (char_length(description_ru) <= 2000),
  description_en text constraint shop_sellers_description_en_check check (char_length(description_en) <= 2000),
  description_ky text constraint shop_sellers_description_ky_check check (char_length(description_ky) <= 2000),
  -- For the staff only.
  phone text constraint shop_sellers_phone_check check (char_length(phone) <= 40),
  -- Public, as the «Написать в WhatsApp» button of a tour: digits for wa.me.
  whatsapp text constraint shop_sellers_whatsapp_check check (whatsapp ~ '^[0-9]{9,15}$'),
  -- Where «Новая заявка» goes: a chat the bot can write to. For the staff only.
  telegram_chat_id bigint,
  hours text constraint shop_sellers_hours_check check (char_length(hours) <= 200),
  partner_id uuid references public.partners (id) on delete set null,
  -- The shop's own account: its Telegram gets the requests; its cabinet comes later.
  user_id uuid references public.profiles (id) on delete set null,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists shop_sellers_order_idx on public.shop_sellers (sort_order, name);

create table if not exists public.shop_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique constraint shop_categories_slug_check check (slug ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  name_ru text not null constraint shop_categories_name_ru_check check (char_length(name_ru) between 1 and 60),
  name_en text constraint shop_categories_name_en_check check (char_length(name_en) <= 60),
  name_ky text constraint shop_categories_name_ky_check check (char_length(name_ky) <= 60),
  -- The name of an icon the site knows (src/components/shop/shopIcons.ts).
  icon text not null default 'package' constraint shop_categories_icon_check check (icon ~ '^[a-z0-9-]{1,40}$'),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.shop_items (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.shop_sellers (id) on delete restrict,
  category_id uuid not null references public.shop_categories (id) on delete restrict,
  slug text not null constraint shop_items_slug_check check (slug ~ '^[a-z0-9][a-z0-9-]{0,59}$'),
  title_ru text not null constraint shop_items_title_ru_check check (char_length(title_ru) between 2 and 120),
  title_en text constraint shop_items_title_en_check check (char_length(title_en) <= 120),
  title_ky text constraint shop_items_title_ky_check check (char_length(title_ky) <= 120),
  description_ru text constraint shop_items_description_ru_check check (char_length(description_ru) <= 3000),
  description_en text constraint shop_items_description_en_check check (char_length(description_en) <= 3000),
  description_ky text constraint shop_items_description_ky_check check (char_length(description_ky) <= 3000),
  photos text[] not null default '{}' constraint shop_items_photos_check check (cardinality(photos) <= 8),
  -- Som. Rent: a day's price, the deposit, the shortest rent.
  rent_price_day integer constraint shop_items_rent_price_check check (rent_price_day between 1 and 10000000),
  rent_deposit integer constraint shop_items_rent_deposit_check check (rent_deposit between 0 and 100000000),
  rent_min_days integer not null default 1 constraint shop_items_rent_min_days_check check (rent_min_days between 1 and 60),
  sale_price integer constraint shop_items_sale_price_check check (sale_price between 1 and 100000000),
  sizes text[] not null default '{}' constraint shop_items_sizes_check check (cardinality(sizes) <= 12),
  -- null: «уточняйте».
  quantity integer constraint shop_items_quantity_check check (quantity between 0 and 100000),
  -- Keys of the ram's packing list (src/components/kochkor/kochkor.ts) this thing covers.
  pack_items text[] not null default '{}' constraint shop_items_pack_items_check check (
    pack_items <@ array['passport', 'cash', 'insurance', 'boots', 'shoes', 'pants', 'thermal', 'fleece',
      'jacket', 'hat', 'rain', 'sun', 'backpack', 'sleeping', 'torch', 'bottle', 'power', 'sunscreen',
      'meds', 'plasters', 'motion', 'mosquito']::text[]),
  -- Words of «Что взять» on a tour page this thing answers: «спальник», «sleeping bag».
  match_words text[] not null default '{}' constraint shop_items_match_words_check check (cardinality(match_words) <= 20),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shop_items_seller_slug_key unique (seller_id, slug),
  constraint shop_items_price_check check (rent_price_day is not null or sale_price is not null)
);
create index if not exists shop_items_category_idx on public.shop_items (category_id) where is_active;
create index if not exists shop_items_order_idx on public.shop_items (sort_order, created_at desc);

create table if not exists public.shop_requests (
  id uuid primary key default gen_random_uuid(),
  -- A deleted item leaves its requests: the title is kept here.
  item_id uuid references public.shop_items (id) on delete set null,
  seller_id uuid not null references public.shop_sellers (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete cascade,
  item_title text not null,
  mode text not null constraint shop_requests_mode_check check (mode in ('rent', 'buy')),
  date_from date,
  date_to date,
  quantity integer not null default 1 constraint shop_requests_quantity_check check (quantity between 1 and 10),
  size text constraint shop_requests_size_check check (char_length(size) <= 20),
  name text not null constraint shop_requests_name_check check (char_length(name) between 1 and 120),
  phone text not null constraint shop_requests_phone_check check (char_length(phone) <= 40),
  comment text constraint shop_requests_comment_check check (char_length(comment) <= 500),
  -- What the page showed when the request was sent, in som: a day's price or
  -- the price of one, the deposit for all, the sum without the deposit.
  price integer not null,
  deposit bigint,
  total bigint not null,
  -- The tour the traveller came from.
  tour_id uuid references public.tours (id) on delete set null,
  lang text not null default 'ru' constraint shop_requests_lang_check check (lang in ('ru', 'en', 'ky')),
  status text not null default 'new'
    constraint shop_requests_status_check check (status in ('new', 'accepted', 'rejected', 'done', 'cancelled')),
  seller_note text constraint shop_requests_seller_note_check check (char_length(seller_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shop_requests_dates_check check (
    (mode = 'rent' and date_from is not null and date_to is not null and date_to >= date_from)
    or (mode = 'buy' and date_from is null and date_to is null))
);
create index if not exists shop_requests_user_idx on public.shop_requests (user_id, created_at desc);
create index if not exists shop_requests_status_idx on public.shop_requests (status, created_at desc);

create table if not exists public.shop_daily_stats (
  item_id uuid not null references public.shop_items (id) on delete cascade,
  day date not null,
  views integer not null default 0,
  requests integer not null default 0,
  whatsapp integer not null default 0,
  primary key (item_id, day)
);

-- Who was counted today: a hash, kept two days. Only track_shop() reads and writes it.
create table if not exists public.shop_stat_hits (
  day date not null,
  visitor text not null,
  item_id uuid not null,
  kind text not null,
  primary key (day, visitor, item_id, kind)
);

create table if not exists public.telegram_shop_notifications (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null unique,
  kind text not null constraint telegram_shop_notifications_kind_check check (kind in (
    'shop_request_new', 'shop_request_status')),
  request_id uuid references public.shop_requests (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete cascade,
  chat_id bigint not null,
  lang text not null default 'ru'
    constraint telegram_shop_notifications_lang_check check (lang in ('ru', 'en', 'ky')),
  data jsonb not null default '{}',
  status text not null default 'pending'
    constraint telegram_shop_notifications_status_check check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  last_error text,
  telegram_message_id bigint,
  locked_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists telegram_shop_notifications_pending_idx
  on public.telegram_shop_notifications (created_at) where status in ('pending', 'sending');

-- Only the functions below (and service_role) touch the tables.
do $$
declare
  _t text;
begin
  foreach _t in array array['shop_sellers', 'shop_categories', 'shop_items', 'shop_requests',
    'shop_daily_stats', 'shop_stat_hits', 'telegram_shop_notifications'] loop
    execute format('alter table public.%I enable row level security', _t);
    execute format('revoke all on public.%I from anon, authenticated', _t);
    execute format('grant all on public.%I to service_role', _t);
  end loop;
end
$$;

-- ---------- the first categories ----------
insert into public.shop_categories (slug, name_ru, name_en, name_ky, icon, sort_order) values
  ('tents', 'Палатки', 'Tents', 'Чатырлар', 'tent', 1),
  ('sleeping', 'Спальники и коврики', 'Sleeping bags and mats', 'Уктоочу баштыктар жана килемчелер', 'bed', 2),
  ('backpacks', 'Рюкзаки', 'Backpacks', 'Рюкзактар', 'backpack', 3),
  ('clothing', 'Одежда', 'Clothing', 'Кийим', 'shirt', 4),
  ('footwear', 'Обувь', 'Footwear', 'Бут кийим', 'footprints', 5),
  ('poles', 'Палки и кошки', 'Poles and crampons', 'Таяктар жана кошкалар', 'mountain-snow', 6),
  ('cooking', 'Горелки и посуда', 'Stoves and cookware', 'Очоктор жана идиш-аяк', 'flame', 7),
  ('electronics', 'Фонари и электроника', 'Lights and electronics', 'Чырактар жана электроника', 'flashlight', 8),
  ('winter', 'Зимнее', 'Winter gear', 'Кышкы жабдуулар', 'snowflake', 9),
  ('first-aid', 'Аптечки и гигиена', 'First aid and hygiene', 'Дары кутулары жана гигиена', 'briefcase-medical', 10),
  ('souvenirs', 'Сувениры', 'Souvenirs', 'Сувенирлер', 'gift', 11)
on conflict (slug) do nothing;

-- ---------- what a guest may see ----------
create or replace function public.shop_lang(p_lang text)
returns text
language sql
immutable
set search_path = public
as $$
  select case when p_lang in ('ru', 'en', 'ky') then p_lang else 'ru' end
$$;

-- A text in the page's language; the Russian one when there is none.
create or replace function public.shop_text(p_lang text, p_ru text, p_en text, p_ky text)
returns text
language sql
immutable
set search_path = public
as $$
  select coalesce(
    nullif(btrim(case p_lang when 'en' then p_en when 'ky' then p_ky else p_ru end), ''),
    nullif(btrim(p_ru), ''))
$$;

-- The card of an item in a list.
create or replace function public.shop_item_card(i public.shop_items, s public.shop_sellers, c public.shop_categories, p_lang text)
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'id', i.id,
    'slug', i.slug,
    'title', public.shop_text(p_lang, i.title_ru, i.title_en, i.title_ky),
    'photo', i.photos[1],
    'rent_price_day', i.rent_price_day,
    'sale_price', i.sale_price,
    'category', c.slug,
    'seller_slug', s.slug,
    'seller_name', s.name,
    'city', s.city)
$$;

-- A shop as everyone sees it: no phone, no telegram_chat_id, no account.
create or replace function public.shop_seller_card(s public.shop_sellers, p_lang text)
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'id', s.id,
    'slug', s.slug,
    'name', s.name,
    'kind', s.kind,
    'city', s.city,
    'address', s.address,
    'logo_url', s.logo_url,
    'description', public.shop_text(p_lang, s.description_ru, s.description_en, s.description_ky),
    'whatsapp', s.whatsapp,
    'hours', s.hours,
    'partner_slug', (select p.slug from public.partners p where p.id = s.partner_id and p.is_active))
$$;

-- /shop: the categories with how many things each has, the shops, the cities
-- to filter by and the first things.
create or replace function public.get_shop_home(p_lang text default 'ru')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with lang as (select public.shop_lang(p_lang) as l),
  shown as (
    select i.*
    from public.shop_items i
    join public.shop_sellers s on s.id = i.seller_id and s.is_active
    join public.shop_categories c on c.id = i.category_id and c.is_active
    where i.is_active
  )
  select jsonb_build_object(
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slug', c.slug,
        'name', public.shop_text((select l from lang), c.name_ru, c.name_en, c.name_ky),
        'icon', c.icon,
        'items', (select count(*) from shown i where i.category_id = c.id)
      ) order by c.sort_order, c.name_ru)
      from public.shop_categories c where c.is_active
    ), '[]'::jsonb),
    'sellers', coalesce((
      select jsonb_agg(public.shop_seller_card(s, (select l from lang))
        || jsonb_build_object('items', (select count(*) from shown i where i.seller_id = s.id))
        order by s.sort_order, s.name)
      from public.shop_sellers s where s.is_active
    ), '[]'::jsonb),
    'cities', coalesce((
      select jsonb_agg(x.city order by x.city)
      from (select distinct s.city from public.shop_sellers s
        where s.is_active and s.city is not null
          and exists (select 1 from shown i where i.seller_id = s.id)) x
    ), '[]'::jsonb),
    'total', (select count(*) from shown)
  )
$$;

-- The things of /shop: by category (its slug), «rent» or «buy», the shop's
-- city, the shop (its slug) and words of the title. {total, items}; at most
-- 240 things at once («Показать ещё» asks for 24 more each time).
create or replace function public.search_shop_items(
  p_lang text default 'ru',
  p_category text default null,
  p_mode text default null,
  p_city text default null,
  p_query text default null,
  p_limit integer default 24,
  p_offset integer default 0,
  p_seller text default null
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with q as (
    select public.shop_lang(p_lang) as l,
      nullif(btrim(coalesce(p_category, '')), '') as category,
      nullif(btrim(coalesce(p_city, '')), '') as city,
      nullif(btrim(coalesce(p_seller, '')), '') as seller,
      -- % and _ are letters here, not patterns.
      nullif(replace(replace(replace(lower(btrim(left(coalesce(p_query, ''), 80))), '\', '\\'), '%', '\%'), '_', '\_'), '') as word
  ),
  found as (
    select i, s, c
    from public.shop_items i
    join public.shop_sellers s on s.id = i.seller_id and s.is_active
    join public.shop_categories c on c.id = i.category_id and c.is_active
    cross join q
    where i.is_active
      and (q.category is null or c.slug = q.category)
      and (q.city is null or s.city = q.city)
      and (q.seller is null or s.slug = q.seller)
      and (p_mode is distinct from 'rent' or i.rent_price_day is not null)
      and (p_mode is distinct from 'buy' or i.sale_price is not null)
      and (q.word is null
        or lower(i.title_ru) like '%' || q.word || '%'
        or lower(coalesce(i.title_en, '')) like '%' || q.word || '%'
        or lower(coalesce(i.title_ky, '')) like '%' || q.word || '%'
        or exists (select 1 from unnest(i.match_words) w where w like '%' || q.word || '%'))
  )
  select jsonb_build_object(
    'total', (select count(*) from found),
    'items', coalesce((
      select jsonb_agg(public.shop_item_card(x.i, x.s, x.c, (select l from q)) order by x.rn)
      from (
        select f.i, f.s, f.c,
          row_number() over (order by (f.i).sort_order, (f.i).created_at desc, (f.i).id) as rn
        from found f
        order by rn
        limit least(greatest(coalesce(p_limit, 24), 1), 240)
        offset greatest(coalesce(p_offset, 0), 0)
      ) x
    ), '[]'::jsonb)
  )
$$;

-- A thing's page; null when there is none for this visitor. A hidden thing
-- (or one of a hidden shop or category) is there for an admin only: «hidden».
create or replace function public.get_shop_item(p_seller_slug text, p_item_slug text, p_lang text default 'ru')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _l text := public.shop_lang(p_lang);
  _i public.shop_items;
  _s public.shop_sellers;
  _c public.shop_categories;
  _shown boolean;
begin
  select * into _s from public.shop_sellers s where s.slug = p_seller_slug;
  if not found then
    return null;
  end if;
  select * into _i from public.shop_items i where i.seller_id = _s.id and i.slug = p_item_slug;
  if not found then
    return null;
  end if;
  select * into _c from public.shop_categories c where c.id = _i.category_id;
  _shown := _i.is_active and _s.is_active and _c.is_active;
  if not _shown and not coalesce(public.is_admin(), false) then
    return null;
  end if;
  return jsonb_build_object(
    'id', _i.id,
    'slug', _i.slug,
    'title', public.shop_text(_l, _i.title_ru, _i.title_en, _i.title_ky),
    'description', public.shop_text(_l, _i.description_ru, _i.description_en, _i.description_ky),
    'photos', to_jsonb(_i.photos),
    'rent_price_day', _i.rent_price_day,
    'rent_deposit', _i.rent_deposit,
    'rent_min_days', _i.rent_min_days,
    'sale_price', _i.sale_price,
    'sizes', to_jsonb(_i.sizes),
    'quantity', _i.quantity,
    'category', jsonb_build_object('slug', _c.slug,
      'name', public.shop_text(_l, _c.name_ru, _c.name_en, _c.name_ky)),
    'seller', public.shop_seller_card(_s, _l),
    'hidden', not _shown,
    -- The languages the page exists in (docs/seo.md, «Непереведённые страницы»).
    'langs', to_jsonb(array['ru']
      || case when nullif(btrim(_i.title_en), '') is not null then array['en'] else '{}'::text[] end
      || case when nullif(btrim(_i.title_ky), '') is not null then array['ky'] else '{}'::text[] end),
    'updated_at', _i.updated_at,
    'similar', coalesce((
      select jsonb_agg(public.shop_item_card(x.i, x.s, _c, _l) order by x.own desc, x.ord, x.created_at desc)
      from (
        select i, s, (i.seller_id = _s.id) as own, i.sort_order as ord, i.created_at
        from public.shop_items i
        join public.shop_sellers s on s.id = i.seller_id and s.is_active
        where i.category_id = _c.id and i.is_active and i.id <> _i.id and _c.is_active
        order by (i.seller_id = _s.id) desc, i.sort_order, i.created_at desc
        limit 4
      ) x
    ), '[]'::jsonb)
  );
end
$$;

-- A shop's page with its things; null when there is none for this visitor.
create or replace function public.get_shop_seller(p_slug text, p_lang text default 'ru')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _l text := public.shop_lang(p_lang);
  _s public.shop_sellers;
begin
  select * into _s from public.shop_sellers s where s.slug = p_slug;
  if not found or (not _s.is_active and not coalesce(public.is_admin(), false)) then
    return null;
  end if;
  return public.shop_seller_card(_s, _l) || jsonb_build_object(
    'hidden', not _s.is_active,
    'langs', to_jsonb(array['ru']
      || case when nullif(btrim(_s.description_en), '') is not null then array['en'] else '{}'::text[] end
      || case when nullif(btrim(_s.description_ky), '') is not null then array['ky'] else '{}'::text[] end),
    'updated_at', _s.updated_at,
    'items', coalesce((
      select jsonb_agg(public.shop_item_card(i, _s, c, _l) order by i.sort_order, i.created_at desc, i.id)
      from public.shop_items i
      join public.shop_categories c on c.id = i.category_id and c.is_active
      where i.seller_id = _s.id and i.is_active
    ), '[]'::jsonb)
  );
end
$$;

-- The pages of the section for /sitemap-shop.xml: [{path, updated_at, langs}].
create or replace function public.shop_sitemap()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(x.page order by x.path), '[]'::jsonb)
  from (
    select '/shop/sellers/' || s.slug as path,
      jsonb_build_object('path', '/shop/sellers/' || s.slug, 'updated_at', s.updated_at,
        'langs', to_jsonb(array['ru']
          || case when nullif(btrim(s.description_en), '') is not null then array['en'] else '{}'::text[] end
          || case when nullif(btrim(s.description_ky), '') is not null then array['ky'] else '{}'::text[] end)) as page
    from public.shop_sellers s
    where s.is_active
    union all
    select '/shop/' || s.slug || '/' || i.slug,
      jsonb_build_object('path', '/shop/' || s.slug || '/' || i.slug, 'updated_at', i.updated_at,
        'langs', to_jsonb(array['ru']
          || case when nullif(btrim(i.title_en), '') is not null then array['en'] else '{}'::text[] end
          || case when nullif(btrim(i.title_ky), '') is not null then array['ky'] else '{}'::text[] end))
    from public.shop_items i
    join public.shop_sellers s on s.id = i.seller_id and s.is_active
    join public.shop_categories c on c.id = i.category_id and c.is_active
    where i.is_active
  ) x
$$;

-- ---------- the counter ----------
-- «view»: the thing's page was opened; «whatsapp»: the button was pressed.
-- Requests are counted by submit_shop_request. One visitor once a day per
-- thing and kind, at most 300 events a day; admins are not counted.
create or replace function public.track_shop(p_item_id uuid, p_kind text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  _day date := (now() at time zone 'Asia/Bishkek')::date;
  _headers json := nullif(current_setting('request.headers', true), '')::json;
  _salt text;
  _visitor text;
  _n integer;
begin
  if p_kind is null or p_kind not in ('view', 'whatsapp') or p_item_id is null then
    return;
  end if;
  if not exists (
    select 1 from public.shop_items i
    join public.shop_sellers s on s.id = i.seller_id and s.is_active
    where i.id = p_item_id and i.is_active
  ) then
    return;
  end if;
  if auth.uid() is not null and (coalesce(public.is_admin(), false) or exists (
    select 1 from public.shop_items i join public.shop_sellers s on s.id = i.seller_id
    where i.id = p_item_id and s.user_id = auth.uid()
  )) then
    return;
  end if;

  select s.salt into _salt from public.tour_stat_salts s where s.day = _day;
  if _salt is null then
    insert into public.tour_stat_salts (day, salt)
    values (_day, gen_random_uuid()::text || gen_random_uuid()::text)
    on conflict (day) do nothing;
    select s.salt into _salt from public.tour_stat_salts s where s.day = _day;
  end if;
  _visitor := encode(sha256(convert_to(_salt || '|shop|' || btrim(coalesce(
      _headers ->> 'cf-connecting-ip',
      _headers ->> 'x-real-ip',
      split_part(coalesce(_headers ->> 'x-forwarded-for', ''), ',', 1),
      ''
    )) || '|' || left(coalesce(_headers ->> 'user-agent', ''), 300), 'UTF8')), 'hex');

  -- The first event of a day: who was counted before yesterday is not needed any more.
  if not exists (select 1 from public.shop_stat_hits h where h.day = _day) then
    delete from public.shop_stat_hits where day < _day - 1;
  end if;
  select count(*) into _n from public.shop_stat_hits h where h.day = _day and h.visitor = _visitor;
  if _n >= 300 then
    return;
  end if;

  insert into public.shop_stat_hits (day, visitor, item_id, kind)
  values (_day, _visitor, p_item_id, p_kind)
  on conflict do nothing;
  if not found then
    return;
  end if;

  insert into public.shop_daily_stats (item_id, day, views, whatsapp)
  values (p_item_id, _day, (p_kind = 'view')::int, (p_kind = 'whatsapp')::int)
  on conflict (item_id, day) do update
    set views = public.shop_daily_stats.views + excluded.views,
        whatsapp = public.shop_daily_stats.whatsapp + excluded.whatsapp;
end
$$;

-- ---------- Telegram ----------
-- A chat the bot may write to for this account, or null (as booking_notify()).
create or replace function public.shop_chat_of(_user uuid)
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select a.chat_id from public.telegram_accounts a
  where a.user_id = _user and a.chat_id is not null and a.bot_can_message
    and a.notify_bookings and a.bot_blocked_at is null
$$;

-- «Новая заявка»: to the shop (its chat, or its account's) and to every admin
-- with the bot; «Статус заявки»: to the traveller, in the request's language.
create or replace function public.shop_request_notify(_request uuid, _kind text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _r public.shop_requests;
  _s public.shop_sellers;
  _data jsonb;
  _chat bigint;
  _seller_chat bigint;
  _admin record;
begin
  select * into _r from public.shop_requests r where r.id = _request;
  if not found then
    return;
  end if;
  select * into _s from public.shop_sellers s where s.id = _r.seller_id;
  _data := jsonb_build_object(
    'request_id', _r.id,
    'item_title', _r.item_title,
    'seller_name', _s.name,
    'mode', _r.mode,
    'date_from', _r.date_from,
    'date_to', _r.date_to,
    'quantity', _r.quantity,
    'size', _r.size,
    'total', _r.total,
    'deposit', _r.deposit);

  if _kind = 'shop_request_new' then
    _data := _data || jsonb_build_object('name', _r.name, 'phone', _r.phone, 'comment', _r.comment);
    _seller_chat := coalesce(_s.telegram_chat_id, public.shop_chat_of(_s.user_id));
    if _seller_chat is not null then
      insert into public.telegram_shop_notifications (dedupe_key, kind, request_id, user_id, chat_id, lang, data)
      values ('shop_new:' || _r.id || ':seller', _kind, _r.id, _s.user_id, _seller_chat, 'ru',
        _data || jsonb_build_object('to', 'seller'))
      on conflict (dedupe_key) do nothing;
    end if;
    for _admin in
      select p.id, public.shop_chat_of(p.id) as chat
      from public.profiles p
      where p.is_admin and p.status = 'active'
    loop
      if _admin.chat is not null and _admin.chat is distinct from _seller_chat then
        insert into public.telegram_shop_notifications (dedupe_key, kind, request_id, user_id, chat_id, lang, data)
        values ('shop_new:' || _r.id || ':' || _admin.id, _kind, _r.id, _admin.id, _admin.chat, 'ru',
          _data || jsonb_build_object('to', 'admin'))
        on conflict (dedupe_key) do nothing;
      end if;
    end loop;
  elsif _kind = 'shop_request_status' then
    _chat := public.shop_chat_of(_r.user_id);
    if _chat is not null then
      insert into public.telegram_shop_notifications (dedupe_key, kind, request_id, user_id, chat_id, lang, data)
      values ('shop_status:' || _r.id || ':' || _r.status, _kind, _r.id, _r.user_id, _chat, _r.lang,
        _data || jsonb_build_object(
          'status', _r.status,
          'note', _r.seller_note,
          'address', _s.address,
          'hours', _s.hours,
          'whatsapp', _s.whatsapp))
      on conflict (dedupe_key) do nothing;
    end if;
  end if;
end
$$;

-- The queue for telegram-notify, by the rules of the common one: stuck for 15
-- minutes — again, five attempts. Each job carries 'shop': true.
create or replace function public.telegram_shop_claim(p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _site text;
  _batch jsonb;
begin
  update public.telegram_shop_notifications set status = 'pending', locked_at = null
  where status = 'sending' and locked_at < now() - interval '15 minutes';

  select s.site_url into _site from public.telegram_settings s where s.id;
  with batch as (
    select m.id from public.telegram_shop_notifications m
    where m.status = 'pending'
    order by m.created_at, m.id
    limit greatest(coalesce(p_limit, 20), 1)
    for update skip locked
  ), claimed as (
    update public.telegram_shop_notifications m
    set status = 'sending', attempts = m.attempts + 1, locked_at = now()
    from batch
    where m.id = batch.id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'dedupe_key', c.dedupe_key,
      'chat_id', c.chat_id, 'lang', c.lang, 'user_id', c.user_id, 'data', c.data, 'site_url', _site,
      'shop', true)
    order by c.created_at, c.id), '[]'::jsonb)
  into _batch
  from claimed c;
  return _batch;
end
$$;

create or replace function public.telegram_shop_mark(
  p_id uuid, p_ok boolean, p_error text default null, p_message_id bigint default null, p_final boolean default false)
returns void
language sql
security definer
set search_path = public
as $$
  update public.telegram_shop_notifications set
    status = case when p_ok then 'sent' when p_final or attempts >= 5 then 'failed' else 'pending' end,
    sent_at = case when p_ok then now() end,
    last_error = case when p_ok then null else left(coalesce(p_error, 'error'), 500) end,
    telegram_message_id = coalesce(p_message_id, telegram_message_id),
    locked_at = null
  where id = p_id and status = 'sending'
$$;

-- ---------- a traveller's request ----------
-- Rent: p_date_from … p_date_to, both days count («12–14 июля» is three days),
-- from tomorrow (Bishkek), not longer than 60 days and not shorter than the
-- thing's rent_min_days. A purchase has no dates. At most ten requests a day
-- from one account. Returns the request's id.
create or replace function public.submit_shop_request(
  p_item uuid,
  p_mode text,
  p_date_from date default null,
  p_date_to date default null,
  p_quantity integer default 1,
  p_size text default null,
  p_name text default null,
  p_phone text default null,
  p_comment text default null,
  p_tour_slug text default null,
  p_lang text default 'ru'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _i public.shop_items;
  _s public.shop_sellers;
  _name text := btrim(coalesce(p_name, ''));
  _phone text := btrim(coalesce(p_phone, ''));
  _comment text := nullif(btrim(coalesce(p_comment, '')), '');
  _size text := nullif(btrim(coalesce(p_size, '')), '');
  _tomorrow date := (now() at time zone 'Asia/Bishkek')::date + 1;
  _days integer;
  _price integer;
  _total bigint;
  _deposit bigint;
  _tour uuid;
  _id uuid;
begin
  if not exists (select 1 from auth.users u where u.id = _uid and u.email_confirmed_at is not null) then
    raise exception 'email_not_confirmed: Сначала подтвердите email' using errcode = '42501', hint = 'email_not_confirmed';
  end if;

  select * into _i from public.shop_items i where i.id = p_item and i.is_active;
  if found then
    select * into _s from public.shop_sellers s where s.id = _i.seller_id and s.is_active;
  end if;
  if _i.id is null or _s.id is null
    or not exists (select 1 from public.shop_categories c where c.id = _i.category_id and c.is_active) then
    raise exception 'shop_item_unavailable: Эта вещь сейчас недоступна' using errcode = 'P0002', hint = 'item_unavailable';
  end if;

  if p_mode is null or p_mode not in ('rent', 'buy')
    or (p_mode = 'rent' and _i.rent_price_day is null)
    or (p_mode = 'buy' and _i.sale_price is null) then
    raise exception 'shop_invalid_mode: Выберите «Напрокат» или «Купить»' using errcode = '22023', hint = 'invalid_mode';
  end if;
  if p_quantity is null or p_quantity not between 1 and 10 then
    raise exception 'shop_invalid_quantity: Количество — от 1 до 10' using errcode = '22023', hint = 'invalid_quantity';
  end if;
  if cardinality(_i.sizes) > 0 and (_size is null or not (_size = any (_i.sizes))) then
    raise exception 'shop_invalid_size: Выберите размер' using errcode = '22023', hint = 'invalid_size';
  end if;
  if cardinality(_i.sizes) = 0 then
    _size := null;
  end if;
  if char_length(_name) = 0 or char_length(_name) > 120 then
    raise exception 'shop_invalid_name: Укажите имя' using errcode = '22023', hint = 'invalid_name';
  end if;
  if char_length(_phone) > 40 or char_length(regexp_replace(_phone, '\D', '', 'g')) not between 7 and 15 then
    raise exception 'shop_invalid_phone: Проверьте номер телефона' using errcode = '22023', hint = 'invalid_phone';
  end if;
  if _comment is not null and char_length(_comment) > 500 then
    raise exception 'shop_comment_too_long: Комментарий — не больше 500 символов' using errcode = '22023', hint = 'invalid_comment';
  end if;

  if p_mode = 'rent' then
    if p_date_from is null or p_date_to is null or p_date_from < _tomorrow or p_date_to < p_date_from
      or p_date_from > _tomorrow + 365 then
      raise exception 'shop_invalid_dates: Выберите даты проката не раньше завтрашнего дня' using errcode = '22023', hint = 'invalid_dates';
    end if;
    _days := p_date_to - p_date_from + 1;
    if _days > 60 then
      raise exception 'shop_rent_too_long: Прокат — не дольше 60 дней' using errcode = '22023', hint = 'rent_too_long';
    end if;
    if _days < _i.rent_min_days then
      raise exception 'shop_rent_too_short: Минимальный срок проката — % дн.', _i.rent_min_days
        using errcode = '22023', hint = 'rent_too_short';
    end if;
    _price := _i.rent_price_day;
    _total := _price::bigint * _days * p_quantity;
    _deposit := _i.rent_deposit::bigint * p_quantity;
  else
    p_date_from := null;
    p_date_to := null;
    _price := _i.sale_price;
    _total := _price::bigint * p_quantity;
  end if;

  if exists (
    select 1 from public.shop_requests r
    where r.user_id = _uid and r.item_id = _i.id and r.status = 'new'
  ) then
    raise exception 'shop_request_duplicate: Вы уже отправили заявку на эту вещь' using errcode = '23505', hint = 'duplicate';
  end if;
  if (select count(*) from public.shop_requests r
      where r.user_id = _uid and r.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'shop_rate_limited: Слишком много заявок за день. Попробуйте завтра' using errcode = '54000', hint = 'rate_limited';
  end if;

  if nullif(btrim(coalesce(p_tour_slug, '')), '') is not null then
    select t.id into _tour from public.tours t
    where t.slug = btrim(p_tour_slug) and public.tour_is_visible(t.id);
  end if;

  insert into public.shop_requests (item_id, seller_id, user_id, item_title, mode, date_from, date_to,
    quantity, size, name, phone, comment, price, deposit, total, tour_id, lang)
  values (_i.id, _s.id, _uid, _i.title_ru, p_mode, p_date_from, p_date_to,
    p_quantity, _size, _name, _phone, _comment, _price, _deposit, _total, _tour,
    public.shop_lang(p_lang))
  returning id into _id;

  insert into public.shop_daily_stats (item_id, day, requests)
  values (_i.id, (now() at time zone 'Asia/Bishkek')::date, 1)
  on conflict (item_id, day) do update set requests = public.shop_daily_stats.requests + 1;

  perform public.shop_request_notify(_id, 'shop_request_new');
  return _id;
end
$$;

-- A request as its traveller and the staff see it.
create or replace function public.shop_request_json(r public.shop_requests, p_lang text, p_staff boolean)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', r.id,
    'status', r.status,
    'mode', r.mode,
    'date_from', r.date_from,
    'date_to', r.date_to,
    'quantity', r.quantity,
    'size', r.size,
    'comment', r.comment,
    'price', r.price,
    'deposit', r.deposit,
    'total', r.total,
    'seller_note', r.seller_note,
    'created_at', r.created_at,
    'updated_at', r.updated_at,
    'item', jsonb_build_object(
      'title', coalesce(public.shop_text(p_lang, i.title_ru, i.title_en, i.title_ky), r.item_title),
      'slug', i.slug,
      'photo', i.photos[1]),
    'seller', jsonb_build_object('slug', s.slug, 'name', s.name, 'city', s.city, 'address', s.address,
      'hours', s.hours, 'whatsapp', s.whatsapp)
  ) || case when p_staff then jsonb_build_object(
    'name', r.name,
    'phone', r.phone,
    'lang', r.lang,
    'seller_phone', s.phone,
    'tour', (select jsonb_build_object('slug', t.slug, 'title', t.title) from public.tours t where t.id = r.tour_id)
  ) else '{}'::jsonb end
  from public.shop_sellers s
  left join public.shop_items i on i.id = r.item_id
  where s.id = r.seller_id
$$;

-- «Мои заявки» → «Снаряжение»: the newest first.
create or replace function public.my_shop_requests(p_lang text default 'ru')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(public.shop_request_json(r, public.shop_lang(p_lang), false)
    order by r.created_at desc, r.id), '[]'::jsonb)
  from public.shop_requests r
  where r.user_id = auth.uid()
$$;

-- The traveller takes back a request the shop has not answered yet.
create or replace function public.cancel_shop_request(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _r public.shop_requests;
begin
  select * into _r from public.shop_requests r where r.id = p_id and r.user_id = _uid for update;
  if not found then
    raise exception 'shop_request_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _r.status <> 'new' then
    raise exception 'shop_request_transition: Эту заявку уже нельзя отменить. Напишите в магазин'
      using errcode = '22023', hint = 'transition';
  end if;
  update public.shop_requests set status = 'cancelled', updated_at = now() where id = p_id;
end
$$;

-- ---------- admin ----------
-- Everything /admin/shop shows: the shops, the categories and the things,
-- hidden ones too, and how many requests wait.
create or replace function public.admin_shop_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
begin
  return jsonb_build_object(
    'sellers', coalesce((
      select jsonb_agg(to_jsonb(s) || jsonb_build_object(
        'items', (select count(*) from public.shop_items i where i.seller_id = s.id),
        'account', (select coalesce('@' || p.username, u.email::text)
          from public.profiles p join auth.users u on u.id = p.id where p.id = s.user_id),
        'telegram_ready', coalesce(s.telegram_chat_id, public.shop_chat_of(s.user_id)) is not null
      ) order by s.sort_order, s.name)
      from public.shop_sellers s), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(to_jsonb(c) || jsonb_build_object(
        'items', (select count(*) from public.shop_items i where i.category_id = c.id)
      ) order by c.sort_order, c.name_ru)
      from public.shop_categories c), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(to_jsonb(i) || jsonb_build_object(
        'seller_name', s.name, 'seller_slug', s.slug, 'category_name', c.name_ru,
        'views_30', (select coalesce(sum(d.views), 0) from public.shop_daily_stats d
          where d.item_id = i.id and d.day > current_date - 30),
        'requests_30', (select coalesce(sum(d.requests), 0) from public.shop_daily_stats d
          where d.item_id = i.id and d.day > current_date - 30),
        'whatsapp_30', (select coalesce(sum(d.whatsapp), 0) from public.shop_daily_stats d
          where d.item_id = i.id and d.day > current_date - 30)
      ) order by s.sort_order, s.name, i.sort_order, i.created_at desc)
      from public.shop_items i
      join public.shop_sellers s on s.id = i.seller_id
      join public.shop_categories c on c.id = i.category_id), '[]'::jsonb),
    'new_requests', (select count(*) from public.shop_requests r where r.status = 'new')
  );
end
$$;

-- The badge in the panel's menu: requests nobody answered.
create or replace function public.admin_shop_new_count()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case when public.is_admin()
    then (select count(*)::integer from public.shop_requests r where r.status = 'new')
    else 0 end
$$;

-- p_id null creates a shop (it goes last), otherwise updates it. p_data: name,
-- kind, city, address, region_id, logo_url, description_ru/en/ky, phone,
-- whatsapp, telegram_chat_id, hours, partner_id, account (the shop's own
-- account on the site: its email or @nickname; empty — none), slug (empty —
-- from the name), is_active. Empty texts are stored as null.
create or replace function public.admin_save_shop_seller(p_id uuid, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.shop_sellers;
  _new public.shop_sellers;
  _d jsonb := coalesce(p_data, '{}'::jsonb);
  _name text := btrim(coalesce(_d ->> 'name', ''));
  _kind text := coalesce(nullif(btrim(coalesce(_d ->> 'kind', '')), ''), 'both');
  _city text := nullif(btrim(coalesce(_d ->> 'city', '')), '');
  _address text := nullif(btrim(coalesce(_d ->> 'address', '')), '');
  _region uuid := nullif(btrim(coalesce(_d ->> 'region_id', '')), '')::uuid;
  _logo text := nullif(btrim(coalesce(_d ->> 'logo_url', '')), '');
  _desc_ru text := nullif(btrim(coalesce(_d ->> 'description_ru', '')), '');
  _desc_en text := nullif(btrim(coalesce(_d ->> 'description_en', '')), '');
  _desc_ky text := nullif(btrim(coalesce(_d ->> 'description_ky', '')), '');
  _phone text := nullif(btrim(coalesce(_d ->> 'phone', '')), '');
  _wa_raw text := nullif(btrim(coalesce(_d ->> 'whatsapp', '')), '');
  _wa text;
  _chat_raw text := nullif(btrim(coalesce(_d ->> 'telegram_chat_id', '')), '');
  _chat bigint;
  _hours text := nullif(btrim(coalesce(_d ->> 'hours', '')), '');
  _partner uuid := nullif(btrim(coalesce(_d ->> 'partner_id', '')), '')::uuid;
  _account text := nullif(btrim(coalesce(_d ->> 'account', '')), '');
  _user uuid;
  _slug text := lower(btrim(coalesce(_d ->> 'slug', '')));
  _active boolean := case jsonb_typeof(_d -> 'is_active') when 'boolean' then (_d ->> 'is_active')::boolean else true end;
  _base text;
  _n integer := 1;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'shop_invalid_data: Нет данных' using errcode = '22023', hint = 'invalid_data';
  end if;
  if p_id is not null then
    select * into _old from public.shop_sellers where id = p_id for update;
    if not found then
      raise exception 'shop_seller_not_found: Магазин не найден' using errcode = 'P0002', hint = 'not_found';
    end if;
  end if;

  if char_length(_name) < 1 or char_length(_name) > 80 then
    raise exception 'shop_invalid_name: Название — от 1 до 80 символов' using errcode = '22023', hint = 'invalid_name';
  end if;
  if _kind not in ('shop', 'rental', 'both') then
    raise exception 'shop_invalid_kind: Выберите: магазин, прокат или оба' using errcode = '22023', hint = 'invalid_kind';
  end if;
  if char_length(coalesce(_city, '')) > 80 or char_length(coalesce(_address, '')) > 200
    or char_length(coalesce(_hours, '')) > 200 or char_length(coalesce(_phone, '')) > 40
    or char_length(coalesce(_desc_ru, '')) > 2000 or char_length(coalesce(_desc_en, '')) > 2000
    or char_length(coalesce(_desc_ky, '')) > 2000 then
    raise exception 'shop_text_too_long: Один из текстов слишком длинный' using errcode = '22023', hint = 'text_too_long';
  end if;
  if _region is not null and not exists (select 1 from public.regions r where r.id = _region) then
    raise exception 'shop_invalid_region: Регион не найден' using errcode = '22023', hint = 'invalid_region';
  end if;
  if _partner is not null and not exists (select 1 from public.partners p where p.id = _partner) then
    raise exception 'shop_invalid_partner: Партнёр не найден' using errcode = '22023', hint = 'invalid_partner';
  end if;
  -- A new logo must be a file the admin uploaded to site-media/shop/.
  if _logo is not null and (_old.id is null or _logo is distinct from _old.logo_url) then
    perform public.site_media_check(_logo, 'shop', 'image');
  end if;
  if _wa_raw is not null then
    _wa := public.wa_digits(_wa_raw);
    if _wa is null then
      raise exception 'shop_invalid_whatsapp: WhatsApp — номер с кодом страны, например +996 555 123 456'
        using errcode = '22023', hint = 'invalid_whatsapp';
    end if;
  end if;
  if _chat_raw is not null then
    if _chat_raw !~ '^-?[0-9]{1,18}$' then
      raise exception 'shop_invalid_chat: ID чата Telegram — число' using errcode = '22023', hint = 'invalid_chat';
    end if;
    _chat := _chat_raw::bigint;
  end if;
  if _account is not null then
    select p.id into _user
    from public.profiles p
    join auth.users u on u.id = p.id
    where lower(u.email::text) = lower(_account)
      or lower(p.username) = lower(ltrim(_account, '@'))
    limit 1;
    if _user is null then
      raise exception 'shop_account_not_found: Аккаунт не найден. Проверьте email или никнейм'
        using errcode = 'P0002', hint = 'account_not_found';
    end if;
  end if;

  if _slug = '' then
    _base := rtrim(left(public.slugify(_name), 56), '-');
    if _base = '' or _base = 'sellers' then
      _base := 'shop';
    end if;
    _slug := _base;
    while exists (select 1 from public.shop_sellers s where s.slug = _slug and s.id is distinct from p_id) loop
      _n := _n + 1;
      _slug := _base || '-' || _n;
    end loop;
  else
    if _slug !~ '^[a-z0-9][a-z0-9-]{0,59}$' or _slug = 'sellers' then
      raise exception 'shop_invalid_slug: Адрес страницы — латиница, цифры и дефис, до 60 символов' using errcode = '22023', hint = 'invalid_slug';
    end if;
    if exists (select 1 from public.shop_sellers s where s.slug = _slug and s.id is distinct from p_id) then
      raise exception 'shop_slug_taken: Такой адрес страницы уже занят' using errcode = '23505', hint = 'slug_taken';
    end if;
  end if;

  if p_id is null then
    insert into public.shop_sellers (slug, name, kind, city, address, region_id, logo_url,
      description_ru, description_en, description_ky, phone, whatsapp, telegram_chat_id, hours,
      partner_id, user_id, is_active, sort_order)
    values (_slug, _name, _kind, _city, _address, _region, _logo, _desc_ru, _desc_en, _desc_ky,
      _phone, _wa, _chat, _hours, _partner, _user, _active,
      coalesce((select max(s.sort_order) from public.shop_sellers s), 0) + 1)
    returning * into _new;
    perform public.log_admin_action('shop.seller.create', 'shop_seller', _new.id, null, to_jsonb(_new));
  else
    update public.shop_sellers s
    set slug = _slug, name = _name, kind = _kind, city = _city, address = _address, region_id = _region,
        logo_url = _logo, description_ru = _desc_ru, description_en = _desc_en, description_ky = _desc_ky,
        phone = _phone, whatsapp = _wa, telegram_chat_id = _chat, hours = _hours, partner_id = _partner,
        user_id = _user, is_active = _active, updated_at = now()
    where s.id = p_id
    returning * into _new;
    perform public.log_admin_action('shop.seller.update', 'shop_seller', _new.id, to_jsonb(_old), to_jsonb(_new));
  end if;
  return _new.id;
end
$$;

-- p_data: name_ru, name_en, name_ky, icon, slug (empty — from the Russian
-- name), is_active, sort_order.
create or replace function public.admin_save_shop_category(p_id uuid, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.shop_categories;
  _new public.shop_categories;
  _d jsonb := coalesce(p_data, '{}'::jsonb);
  _name_ru text := btrim(coalesce(_d ->> 'name_ru', ''));
  _name_en text := nullif(btrim(coalesce(_d ->> 'name_en', '')), '');
  _name_ky text := nullif(btrim(coalesce(_d ->> 'name_ky', '')), '');
  _icon text := coalesce(nullif(btrim(coalesce(_d ->> 'icon', '')), ''), 'package');
  _slug text := lower(btrim(coalesce(_d ->> 'slug', '')));
  _active boolean := case jsonb_typeof(_d -> 'is_active') when 'boolean' then (_d ->> 'is_active')::boolean else true end;
  _order integer := case when (_d ->> 'sort_order') ~ '^[0-9]{1,6}$' then (_d ->> 'sort_order')::integer end;
  _base text;
  _n integer := 1;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'shop_invalid_data: Нет данных' using errcode = '22023', hint = 'invalid_data';
  end if;
  if p_id is not null then
    select * into _old from public.shop_categories where id = p_id for update;
    if not found then
      raise exception 'shop_category_not_found: Категория не найдена' using errcode = 'P0002', hint = 'not_found';
    end if;
  end if;
  if char_length(_name_ru) < 1 or char_length(_name_ru) > 60
    or char_length(coalesce(_name_en, '')) > 60 or char_length(coalesce(_name_ky, '')) > 60 then
    raise exception 'shop_invalid_name: Название — от 1 до 60 символов' using errcode = '22023', hint = 'invalid_name';
  end if;
  if _icon !~ '^[a-z0-9-]{1,40}$' then
    raise exception 'shop_invalid_icon: Выберите значок из списка' using errcode = '22023', hint = 'invalid_icon';
  end if;
  if _slug = '' then
    _base := rtrim(left(public.slugify(_name_ru), 36), '-');
    if _base = '' then
      _base := 'category';
    end if;
    _slug := _base;
    while exists (select 1 from public.shop_categories c where c.slug = _slug and c.id is distinct from p_id) loop
      _n := _n + 1;
      _slug := _base || '-' || _n;
    end loop;
  else
    if _slug !~ '^[a-z0-9][a-z0-9-]{0,39}$' then
      raise exception 'shop_invalid_slug: Адрес — латиница, цифры и дефис, до 40 символов' using errcode = '22023', hint = 'invalid_slug';
    end if;
    if exists (select 1 from public.shop_categories c where c.slug = _slug and c.id is distinct from p_id) then
      raise exception 'shop_slug_taken: Такой адрес уже занят' using errcode = '23505', hint = 'slug_taken';
    end if;
  end if;

  if p_id is null then
    insert into public.shop_categories (slug, name_ru, name_en, name_ky, icon, is_active, sort_order)
    values (_slug, _name_ru, _name_en, _name_ky, _icon, _active,
      coalesce(_order, coalesce((select max(c.sort_order) from public.shop_categories c), 0) + 1))
    returning * into _new;
    perform public.log_admin_action('shop.category.create', 'shop_category', _new.id, null, to_jsonb(_new));
  else
    update public.shop_categories c
    set slug = _slug, name_ru = _name_ru, name_en = _name_en, name_ky = _name_ky, icon = _icon,
        is_active = _active, sort_order = coalesce(_order, c.sort_order), updated_at = now()
    where c.id = p_id
    returning * into _new;
    perform public.log_admin_action('shop.category.update', 'shop_category', _new.id, to_jsonb(_old), to_jsonb(_new));
  end if;
  return _new.id;
end
$$;

-- A list of short texts from JSON: trimmed, no empty ones, no repeats.
create or replace function public.shop_text_list(_value jsonb, _lower boolean default false)
returns text[]
language sql
immutable
set search_path = public
as $$
  select coalesce(array_agg(x.v order by x.first), '{}'::text[])
  from (
    select v, min(ord) as first
    from (
      select case when _lower then lower(btrim(e.value)) else btrim(e.value) end as v, e.ord
      from jsonb_array_elements_text(case when jsonb_typeof(_value) = 'array' then _value else '[]'::jsonb end)
        with ordinality as e(value, ord)
    ) y
    where v <> ''
    group by v
  ) x
$$;

-- p_data: seller_id, category_id, title_ru/en/ky, description_ru/en/ky, photos
-- (up to 8, uploaded to site-media/shop/), rent_price_day, rent_deposit,
-- rent_min_days, sale_price (an empty price — none; one of the two is needed),
-- sizes, quantity, pack_items, match_words, slug (empty — from the title),
-- is_active, sort_order.
create or replace function public.admin_save_shop_item(p_id uuid, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.shop_items;
  _new public.shop_items;
  _d jsonb := coalesce(p_data, '{}'::jsonb);
  _seller uuid := nullif(btrim(coalesce(_d ->> 'seller_id', '')), '')::uuid;
  _category uuid := nullif(btrim(coalesce(_d ->> 'category_id', '')), '')::uuid;
  _title_ru text := btrim(coalesce(_d ->> 'title_ru', ''));
  _title_en text := nullif(btrim(coalesce(_d ->> 'title_en', '')), '');
  _title_ky text := nullif(btrim(coalesce(_d ->> 'title_ky', '')), '');
  _desc_ru text := nullif(btrim(coalesce(_d ->> 'description_ru', '')), '');
  _desc_en text := nullif(btrim(coalesce(_d ->> 'description_en', '')), '');
  _desc_ky text := nullif(btrim(coalesce(_d ->> 'description_ky', '')), '');
  _photos text[] := public.shop_text_list(_d -> 'photos');
  _sizes text[] := public.shop_text_list(_d -> 'sizes');
  _pack text[] := public.shop_text_list(_d -> 'pack_items');
  _words text[] := public.shop_text_list(_d -> 'match_words', true);
  _slug text := lower(btrim(coalesce(_d ->> 'slug', '')));
  _active boolean := case jsonb_typeof(_d -> 'is_active') when 'boolean' then (_d ->> 'is_active')::boolean else true end;
  _order integer := case when (_d ->> 'sort_order') ~ '^[0-9]{1,6}$' then (_d ->> 'sort_order')::integer end;
  _rent integer;
  _deposit integer;
  _min_days integer;
  _sale integer;
  _quantity integer;
  _photo text;
  _base text;
  _n integer := 1;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'shop_invalid_data: Нет данных' using errcode = '22023', hint = 'invalid_data';
  end if;
  if p_id is not null then
    select * into _old from public.shop_items where id = p_id for update;
    if not found then
      raise exception 'shop_item_not_found: Товар не найден' using errcode = 'P0002', hint = 'not_found';
    end if;
  end if;
  if _seller is null or not exists (select 1 from public.shop_sellers s where s.id = _seller) then
    raise exception 'shop_invalid_seller: Выберите магазин' using errcode = '22023', hint = 'invalid_seller';
  end if;
  if _category is null or not exists (select 1 from public.shop_categories c where c.id = _category) then
    raise exception 'shop_invalid_category: Выберите категорию' using errcode = '22023', hint = 'invalid_category';
  end if;
  if char_length(_title_ru) < 2 or char_length(_title_ru) > 120
    or char_length(coalesce(_title_en, '')) > 120 or char_length(coalesce(_title_ky, '')) > 120 then
    raise exception 'shop_invalid_title: Название — от 2 до 120 символов' using errcode = '22023', hint = 'invalid_title';
  end if;
  if char_length(coalesce(_desc_ru, '')) > 3000 or char_length(coalesce(_desc_en, '')) > 3000
    or char_length(coalesce(_desc_ky, '')) > 3000 then
    raise exception 'shop_text_too_long: Описание — не больше 3000 символов' using errcode = '22023', hint = 'text_too_long';
  end if;

  -- Numbers: an empty field is «none»; anything else must be a whole number.
  if exists (
    select 1 from unnest(array['rent_price_day', 'rent_deposit', 'rent_min_days', 'sale_price', 'quantity']) k
    where nullif(btrim(coalesce(_d ->> k, '')), '') is not null and btrim(_d ->> k) !~ '^[0-9]{1,9}$'
  ) then
    raise exception 'shop_invalid_number: Проверьте числа: только цифры' using errcode = '22023', hint = 'invalid_number';
  end if;
  _rent := nullif(btrim(coalesce(_d ->> 'rent_price_day', '')), '')::integer;
  _deposit := nullif(btrim(coalesce(_d ->> 'rent_deposit', '')), '')::integer;
  _min_days := coalesce(nullif(btrim(coalesce(_d ->> 'rent_min_days', '')), '')::integer, 1);
  _sale := nullif(btrim(coalesce(_d ->> 'sale_price', '')), '')::integer;
  _quantity := nullif(btrim(coalesce(_d ->> 'quantity', '')), '')::integer;
  if _rent is null and _sale is null then
    raise exception 'shop_price_required: Укажите цену проката за день или цену покупки' using errcode = '22023', hint = 'price_required';
  end if;
  if _rent not between 1 and 10000000 or _sale not between 1 and 100000000
    or _deposit not between 0 and 100000000 or _min_days not between 1 and 60
    or _quantity not between 0 and 100000 then
    raise exception 'shop_invalid_number: Проверьте цены, залог, срок и количество' using errcode = '22023', hint = 'invalid_number';
  end if;
  if _rent is null then
    _deposit := null;
    _min_days := 1;
  end if;

  if cardinality(_photos) > 8 then
    raise exception 'shop_too_many_photos: Не больше 8 фото' using errcode = '22023', hint = 'too_many_photos';
  end if;
  -- A new photo must be a file the admin uploaded to site-media/shop/.
  foreach _photo in array _photos loop
    if _old.id is null or not (_photo = any (_old.photos)) then
      perform public.site_media_check(_photo, 'shop', 'image');
    end if;
  end loop;
  if cardinality(_sizes) > 12 or exists (select 1 from unnest(_sizes) s where char_length(s) > 20) then
    raise exception 'shop_invalid_sizes: Размеры — до 12 штук, каждый до 20 символов' using errcode = '22023', hint = 'invalid_sizes';
  end if;
  if cardinality(_words) > 20 or exists (select 1 from unnest(_words) w where char_length(w) > 40) then
    raise exception 'shop_invalid_words: Слова — до 20 штук, каждое до 40 символов' using errcode = '22023', hint = 'invalid_words';
  end if;
  if not (_pack <@ array['passport', 'cash', 'insurance', 'boots', 'shoes', 'pants', 'thermal', 'fleece',
      'jacket', 'hat', 'rain', 'sun', 'backpack', 'sleeping', 'torch', 'bottle', 'power', 'sunscreen',
      'meds', 'plasters', 'motion', 'mosquito']::text[]) then
    raise exception 'shop_invalid_pack: Неизвестный пункт списка сборов' using errcode = '22023', hint = 'invalid_pack';
  end if;

  if _slug = '' then
    _base := rtrim(left(public.slugify(coalesce(_title_en, _title_ru)), 56), '-');
    if _base = '' then
      _base := 'item';
    end if;
    _slug := _base;
    while exists (select 1 from public.shop_items i
      where i.seller_id = _seller and i.slug = _slug and i.id is distinct from p_id) loop
      _n := _n + 1;
      _slug := _base || '-' || _n;
    end loop;
  else
    if _slug !~ '^[a-z0-9][a-z0-9-]{0,59}$' then
      raise exception 'shop_invalid_slug: Адрес страницы — латиница, цифры и дефис, до 60 символов' using errcode = '22023', hint = 'invalid_slug';
    end if;
    if exists (select 1 from public.shop_items i
      where i.seller_id = _seller and i.slug = _slug and i.id is distinct from p_id) then
      raise exception 'shop_slug_taken: Такой адрес страницы уже занят' using errcode = '23505', hint = 'slug_taken';
    end if;
  end if;

  if p_id is null then
    insert into public.shop_items (seller_id, category_id, slug, title_ru, title_en, title_ky,
      description_ru, description_en, description_ky, photos, rent_price_day, rent_deposit, rent_min_days,
      sale_price, sizes, quantity, pack_items, match_words, is_active, sort_order)
    values (_seller, _category, _slug, _title_ru, _title_en, _title_ky, _desc_ru, _desc_en, _desc_ky,
      _photos, _rent, _deposit, _min_days, _sale, _sizes, _quantity, _pack, _words, _active,
      coalesce(_order, coalesce((select max(i.sort_order) from public.shop_items i where i.seller_id = _seller), 0) + 1))
    returning * into _new;
    perform public.log_admin_action('shop.item.create', 'shop_item', _new.id, null, to_jsonb(_new));
  else
    update public.shop_items i
    set seller_id = _seller, category_id = _category, slug = _slug,
        title_ru = _title_ru, title_en = _title_en, title_ky = _title_ky,
        description_ru = _desc_ru, description_en = _desc_en, description_ky = _desc_ky,
        photos = _photos, rent_price_day = _rent, rent_deposit = _deposit, rent_min_days = _min_days,
        sale_price = _sale, sizes = _sizes, quantity = _quantity, pack_items = _pack, match_words = _words,
        is_active = _active, sort_order = coalesce(_order, i.sort_order), updated_at = now()
    where i.id = p_id
    returning * into _new;
    perform public.log_admin_action('shop.item.update', 'shop_item', _new.id, to_jsonb(_old), to_jsonb(_new));
  end if;
  return _new.id;
end
$$;

-- Deletes a thing; its requests stay with the title they had. Returns the
-- photos for the panel to remove the files (Supabase does not let SQL do it).
create or replace function public.admin_delete_shop_item(p_id uuid)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _row public.shop_items;
begin
  select * into _row from public.shop_items where id = p_id for update;
  if not found then
    raise exception 'shop_item_not_found: Товар не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  delete from public.shop_items where id = p_id;
  perform public.log_admin_action('shop.item.delete', 'shop_item', p_id, to_jsonb(_row), null);
  return _row.photos;
end
$$;

-- The requests, the newest first: all of them or of one status.
create or replace function public.admin_shop_requests(p_status text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
begin
  return coalesce((
    select jsonb_agg(public.shop_request_json(x.r, 'ru', true) order by (x.r).created_at desc, (x.r).id)
    from (
      select r from public.shop_requests r
      where p_status is null or r.status = p_status
      order by r.created_at desc, r.id
      limit 300
    ) x
  ), '[]'::jsonb);
end
$$;

-- new → accepted | rejected; accepted → done | rejected. The traveller learns
-- it in Telegram; p_note is shown to them («Заберите до 18:00»).
create or replace function public.admin_set_shop_request_status(p_id uuid, p_status text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _r public.shop_requests;
  _note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into _r from public.shop_requests r where r.id = p_id for update;
  if not found then
    raise exception 'shop_request_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if not ((_r.status = 'new' and p_status in ('accepted', 'rejected'))
    or (_r.status = 'accepted' and p_status in ('done', 'rejected'))) then
    raise exception 'shop_request_transition: Это действие сейчас недоступно. Обновите страницу'
      using errcode = '22023', hint = 'transition';
  end if;
  if _note is not null and char_length(_note) > 500 then
    raise exception 'shop_comment_too_long: Комментарий — не больше 500 символов' using errcode = '22023', hint = 'invalid_comment';
  end if;
  update public.shop_requests
  set status = p_status, seller_note = coalesce(_note, seller_note), updated_at = now()
  where id = p_id;
  perform public.log_admin_action('shop.request.' || p_status, 'shop_request', p_id,
    jsonb_build_object('status', _r.status), jsonb_build_object('status', p_status, 'note', _note));
  perform public.shop_request_notify(p_id, 'shop_request_status');
end
$$;

-- ---------- rights ----------
-- Helpers: only inside the functions above.
revoke all on function public.shop_lang(text) from public, anon, authenticated;
revoke all on function public.shop_text(text, text, text, text) from public, anon, authenticated;
revoke all on function public.shop_item_card(public.shop_items, public.shop_sellers, public.shop_categories, text) from public, anon, authenticated;
revoke all on function public.shop_seller_card(public.shop_sellers, text) from public, anon, authenticated;
revoke all on function public.shop_chat_of(uuid) from public, anon, authenticated;
revoke all on function public.shop_request_notify(uuid, text) from public, anon, authenticated;
revoke all on function public.shop_request_json(public.shop_requests, text, boolean) from public, anon, authenticated;
revoke all on function public.shop_text_list(jsonb, boolean) from public, anon, authenticated;

-- Everyone.
revoke all on function public.get_shop_home(text) from public;
revoke all on function public.search_shop_items(text, text, text, text, text, integer, integer, text) from public;
revoke all on function public.get_shop_item(text, text, text) from public;
revoke all on function public.get_shop_seller(text, text) from public;
revoke all on function public.shop_sitemap() from public;
revoke all on function public.track_shop(uuid, text) from public;
grant execute on function public.get_shop_home(text) to anon, authenticated, service_role;
grant execute on function public.search_shop_items(text, text, text, text, text, integer, integer, text) to anon, authenticated, service_role;
grant execute on function public.get_shop_item(text, text, text) to anon, authenticated, service_role;
grant execute on function public.get_shop_seller(text, text) to anon, authenticated, service_role;
grant execute on function public.shop_sitemap() to anon, authenticated, service_role;
grant execute on function public.track_shop(uuid, text) to anon, authenticated;

-- Signed-in people.
revoke all on function public.submit_shop_request(uuid, text, date, date, integer, text, text, text, text, text, text) from public, anon;
revoke all on function public.my_shop_requests(text) from public, anon;
revoke all on function public.cancel_shop_request(uuid) from public, anon;
revoke all on function public.admin_shop_overview() from public, anon;
revoke all on function public.admin_shop_new_count() from public, anon;
revoke all on function public.admin_save_shop_seller(uuid, jsonb) from public, anon;
revoke all on function public.admin_save_shop_category(uuid, jsonb) from public, anon;
revoke all on function public.admin_save_shop_item(uuid, jsonb) from public, anon;
revoke all on function public.admin_delete_shop_item(uuid) from public, anon;
revoke all on function public.admin_shop_requests(text) from public, anon;
revoke all on function public.admin_set_shop_request_status(uuid, text, text) from public, anon;
grant execute on function public.submit_shop_request(uuid, text, date, date, integer, text, text, text, text, text, text) to authenticated;
grant execute on function public.my_shop_requests(text) to authenticated;
grant execute on function public.cancel_shop_request(uuid) to authenticated;
grant execute on function public.admin_shop_overview() to authenticated;
grant execute on function public.admin_shop_new_count() to authenticated;
grant execute on function public.admin_save_shop_seller(uuid, jsonb) to authenticated;
grant execute on function public.admin_save_shop_category(uuid, jsonb) to authenticated;
grant execute on function public.admin_save_shop_item(uuid, jsonb) to authenticated;
grant execute on function public.admin_delete_shop_item(uuid) to authenticated;
grant execute on function public.admin_shop_requests(text) to authenticated;
grant execute on function public.admin_set_shop_request_status(uuid, text, text) to authenticated;

-- telegram-notify only.
revoke all on function public.telegram_shop_claim(integer) from public, anon, authenticated;
revoke all on function public.telegram_shop_mark(uuid, boolean, text, bigint, boolean) from public, anon, authenticated;
grant execute on function public.telegram_shop_claim(integer) to service_role;
grant execute on function public.telegram_shop_mark(uuid, boolean, text, bigint, boolean) to service_role;
