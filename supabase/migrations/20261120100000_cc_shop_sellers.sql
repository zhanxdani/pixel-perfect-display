-- «Всё для туристов», the shop mode (docs/shop.md, «Режим магазина»): a shop
-- or a rental gets its own cabinet, «Мой магазин».
--
--   * shop_seller_applications — «Стать продавцом»: a form and a photo of a
--     document (the private bucket shop-documents, see
--     20261120100100_cc_shop_sellers_storage.sql). The staff approve it, and
--     the applicant's account gets a shop (shop_sellers.user_id; one account —
--     one shop);
--   * shop_items.status — draft → pending → published | rejected. A new thing
--     of a shop waits for the staff. So do the changes of a published thing's
--     title, description, photos, category and words: they are kept in
--     pending_edit, and the site shows the thing as it was until they are
--     approved. Prices, the deposit, sizes, the stock and «show / hide» change
--     at once;
--   * the staff of the section are administrators and moderators now
--     (assert_moderator), with the same rights;
--   * a card and a page show the shop's @nickname — the account's username.
--
-- A thing is on the site only while is_active, and is_active needs status =
-- 'published' (shop_items_shown_check). So the functions that read the shop
-- window by is_active (search_shop_items, shop_sitemap, track_shop,
-- submit_shop_request) stay as they are.
--
-- Replaced, each from its definition in 20261119180000_cc_shop.sql:
-- shop_item_card, shop_seller_card, get_shop_home, get_shop_item,
-- get_shop_seller, admin_shop_overview, admin_save_shop_seller,
-- admin_save_shop_category, admin_save_shop_item, admin_delete_shop_item,
-- admin_shop_requests, admin_set_shop_request_status, telegram_shop_claim.
--
-- Running this again changes nothing.

-- ---------- tables ----------
create table if not exists public.shop_seller_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null
    constraint shop_seller_applications_name_check check (char_length(name) between 1 and 80 and name = btrim(name)),
  kind text not null constraint shop_seller_applications_kind_check check (kind in ('shop', 'rental', 'both')),
  city text not null constraint shop_seller_applications_city_check check (char_length(city) between 1 and 80),
  address text not null constraint shop_seller_applications_address_check check (char_length(address) between 1 and 200),
  hours text not null constraint shop_seller_applications_hours_check check (char_length(hours) between 1 and 200),
  -- Digits for wa.me, as shop_sellers.whatsapp.
  whatsapp text not null constraint shop_seller_applications_whatsapp_check check (whatsapp ~ '^[0-9]{9,15}$'),
  -- «Что продаёте или сдаёте».
  about text not null constraint shop_seller_applications_about_check check (char_length(about) between 1 and 1000),
  -- The document in the shop-documents bucket: «<user id>/<uuid>.<ext>».
  -- Personal data: only the staff open it, by a signed link.
  document_path text constraint shop_seller_applications_document_check check (char_length(document_path) <= 200),
  lang text not null default 'ru' constraint shop_seller_applications_lang_check check (lang in ('ru', 'en', 'ky')),
  status text not null default 'new'
    constraint shop_seller_applications_status_check check (status in ('new', 'approved', 'rejected')),
  reject_reason text constraint shop_seller_applications_reason_check check (char_length(reject_reason) <= 500),
  -- The shop an approved application made.
  seller_id uuid references public.shop_sellers (id) on delete set null,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One open application an account.
create unique index if not exists shop_seller_applications_open_key
  on public.shop_seller_applications (user_id) where status = 'new';
create index if not exists shop_seller_applications_status_idx
  on public.shop_seller_applications (status, created_at desc);
create index if not exists shop_seller_applications_document_idx
  on public.shop_seller_applications (document_path) where document_path is not null;

alter table public.shop_seller_applications enable row level security;
revoke all on public.shop_seller_applications from anon, authenticated;
grant all on public.shop_seller_applications to service_role;

-- One account — one shop.
create unique index if not exists shop_sellers_user_key on public.shop_sellers (user_id) where user_id is not null;

alter table public.shop_items
  -- The staff's own things are published at once; a shop's start as drafts.
  add column if not exists status text not null default 'published',
  -- Why the thing (status = 'rejected') or its changes (edit_status = 'rejected') were not accepted.
  add column if not exists reject_reason text,
  -- The changes of a published thing that wait for the staff: title_ru/en/ky,
  -- description_ru/en/ky, photos, category_id, match_words, pack_items.
  add column if not exists pending_edit jsonb,
  add column if not exists edit_status text,
  -- When the thing or its changes were sent to the staff.
  add column if not exists submitted_at timestamptz,
  add column if not exists reviewed_by uuid references public.profiles (id) on delete set null,
  add column if not exists reviewed_at timestamptz;

alter table public.shop_items drop constraint if exists shop_items_status_check;
alter table public.shop_items add constraint shop_items_status_check
  check (status in ('draft', 'pending', 'published', 'rejected'));
alter table public.shop_items drop constraint if exists shop_items_reject_reason_check;
alter table public.shop_items add constraint shop_items_reject_reason_check
  check (char_length(reject_reason) <= 500);
alter table public.shop_items drop constraint if exists shop_items_edit_check;
alter table public.shop_items add constraint shop_items_edit_check check (
  (edit_status is null and pending_edit is null)
  or (edit_status in ('pending', 'rejected') and pending_edit is not null and status = 'published'));
-- On the site — only a published thing.
alter table public.shop_items drop constraint if exists shop_items_shown_check;
alter table public.shop_items add constraint shop_items_shown_check
  check (not is_active or status = 'published');
create index if not exists shop_items_moderation_idx on public.shop_items (submitted_at)
  where status = 'pending' or edit_status = 'pending';
create index if not exists shop_items_seller_idx on public.shop_items (seller_id);

-- When the status last changed: «Выдано» starts the time for a review.
alter table public.shop_requests add column if not exists status_at timestamptz;
update public.shop_requests set status_at = updated_at where status_at is null and status <> 'new';
create index if not exists shop_requests_seller_idx on public.shop_requests (seller_id, created_at desc);

create or replace function public.shop_requests_status_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status is distinct from old.status then
    new.status_at := now();
  end if;
  return new;
end
$$;
drop trigger if exists shop_requests_status_at on public.shop_requests;
create trigger shop_requests_status_at before update on public.shop_requests
  for each row execute function public.shop_requests_status_at();

alter table public.telegram_shop_notifications
  drop constraint if exists telegram_shop_notifications_kind_check;
alter table public.telegram_shop_notifications
  add constraint telegram_shop_notifications_kind_check check (kind in (
    'shop_request_new', 'shop_request_status', 'shop_application_result', 'shop_item_reviewed'));

-- ---------- helpers ----------
-- The caller's shop. Nobody without one gets past: shop_seller_only. A shop
-- the staff switched off keeps its cabinet for reading: _write refuses it.
create or replace function public.shop_my_seller(_write boolean default false)
returns public.shop_sellers
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _s public.shop_sellers;
begin
  select * into _s from public.shop_sellers s where s.user_id = _uid;
  if not found then
    raise exception 'shop_seller_only: Только для магазинов. Подайте заявку «Стать продавцом»'
      using errcode = '42501', hint = 'seller_only';
  end if;
  if _write and not _s.is_active then
    raise exception 'shop_seller_inactive: Магазин выключен. Напишите нам, чтобы включить его снова'
      using errcode = '42501', hint = 'seller_inactive';
  end if;
  return _s;
end
$$;

-- An active shop of the caller: who may upload to shop-media (the storage policy).
create or replace function public.shop_is_seller()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.shop_sellers s
    where s.user_id = auth.uid() and s.is_active and public.is_active_user(auth.uid()))
$$;

-- The @nickname of a shop's account; null without an account or a nickname.
create or replace function public.shop_username_of(_user uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select p.username from public.profiles p where p.id = _user and p.status = 'active'
$$;

-- The path inside shop-media of a file's URL; null for any other URL.
create or replace function public.shop_media_path(_url text)
returns text
language sql
immutable
set search_path = public
as $$
  select nullif(substring(_url from '/storage/v1/object/public/shop-media/([^?#]+)'), '')
$$;

-- A new photo or logo must be a file one of these accounts uploaded to
-- shop-media («<user id>/<uuid>.<ext>»): JPG, PNG or WebP, up to 10 MB.
create or replace function public.shop_media_check(_url text, _owners uuid[])
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _path text := public.shop_media_path(_url);
  _meta jsonb;
begin
  if _path is null or not exists (
    select 1 from unnest(_owners) as o(uid)
    where o.uid is not null and _path like o.uid::text || '/%'
  ) then
    raise exception 'shop_invalid_photo: Загрузите фото через эту страницу' using errcode = '22023', hint = 'invalid_photo';
  end if;
  select coalesce(o.metadata, '{}'::jsonb) into _meta
  from storage.objects o where o.bucket_id = 'shop-media' and o.name = _path;
  if not found then
    raise exception 'shop_invalid_photo: Файл не найден — загрузите фото ещё раз' using errcode = '22023', hint = 'invalid_photo';
  end if;
  if (_meta ->> 'mimetype' is not null and lower(_meta ->> 'mimetype') not in ('image/jpeg', 'image/png', 'image/webp'))
    or coalesce(nullif(_meta ->> 'size', '')::bigint, 0) > 10 * 1024 * 1024 then
    raise exception 'shop_invalid_photo: Фото — только JPG, PNG или WebP, до 10 МБ' using errcode = '22023', hint = 'invalid_photo';
  end if;
end
$$;

-- A photo or a logo the staff add: their own upload to shop-media, one of the
-- shop's account, or (administrators, as before) a file of site-media/shop/.
create or replace function public.shop_staff_media_check(_url text, _owners uuid[])
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if public.site_media_path(_url) is not null then
    perform public.site_media_check(_url, 'shop', 'image');
  else
    perform public.shop_media_check(_url, _owners);
  end if;
end
$$;

-- Is a file of shop-media on a thing (shown or waiting) or a shop's logo?
-- The storage policy: a file in use is not deleted.
create or replace function public.shop_media_used(_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
      select 1 from public.shop_items i
      where exists (select 1 from unnest(i.photos) p where public.shop_media_path(p) = _name)
        or exists (select 1 from jsonb_array_elements_text(
            case when jsonb_typeof(i.pending_edit -> 'photos') = 'array' then i.pending_edit -> 'photos' else '[]'::jsonb end) p
          where public.shop_media_path(p) = _name))
    or exists (select 1 from public.shop_sellers s where public.shop_media_path(s.logo_url) = _name)
$$;

-- The type of a document by its extension; null — not accepted.
create or replace function public.shop_document_type(_ext text)
returns text
language sql
immutable
set search_path = public
as $$
  select case lower(_ext)
    when 'jpg' then 'image/jpeg'
    when 'jpeg' then 'image/jpeg'
    when 'png' then 'image/png'
    when 'pdf' then 'application/pdf'
  end
$$;

-- The status of the application that carries this document; null — none does
-- (the file is not sent yet). The storage policies: the owner removes only a
-- file no application carries, the staff — one of a rejected application.
create or replace function public.shop_document_state(_name text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select a.status from public.shop_seller_applications a
  where a.document_path = _name
  order by a.created_at desc
  limit 1
$$;

-- A free address for a new shop, from its name.
create or replace function public.shop_seller_slug(_name text, _skip uuid default null)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _base text := rtrim(left(public.slugify(_name), 56), '-');
  _slug text;
  _n integer := 1;
begin
  if _base = '' or _base = 'sellers' then
    _base := 'shop';
  end if;
  _slug := _base;
  while exists (select 1 from public.shop_sellers s where s.slug = _slug and s.id is distinct from _skip) loop
    _n := _n + 1;
    _slug := _base || '-' || _n;
  end loop;
  return _slug;
end
$$;

-- What of a thing the staff check before the site shows it.
create or replace function public.shop_item_moderated(i public.shop_items)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select jsonb_build_object(
    'title_ru', i.title_ru,
    'title_en', i.title_en,
    'title_ky', i.title_ky,
    'description_ru', i.description_ru,
    'description_en', i.description_en,
    'description_ky', i.description_ky,
    'photos', to_jsonb(coalesce(i.photos, '{}'::text[])),
    'category_id', i.category_id,
    'match_words', to_jsonb(coalesce(i.match_words, '{}'::text[])),
    'pack_items', to_jsonb(coalesce(i.pack_items, '{}'::text[])))
$$;

-- The photos of a thing with those of its waiting changes.
create or replace function public.shop_item_all_photos(i public.shop_items)
returns text[]
language sql
immutable
set search_path = public
as $$
  select coalesce(i.photos, '{}'::text[]) || public.shop_text_list(i.pending_edit -> 'photos')
$$;

-- A message to a shop's or an applicant's account, if its Telegram takes them.
create or replace function public.shop_account_notify(_user uuid, _kind text, _key text, _lang text, _data jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _chat bigint := public.shop_chat_of(_user);
begin
  if _chat is null then
    return;
  end if;
  insert into public.telegram_shop_notifications (dedupe_key, kind, user_id, chat_id, lang, data)
  values (_key, _kind, _user, _chat, public.shop_lang(_lang), _data)
  on conflict (dedupe_key) do nothing;
end
$$;

-- ---------- what a guest may see ----------
-- The card of an item in a list. seller_username: «Перевал · @pereval_kg».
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
    'seller_username', public.shop_username_of(s.user_id),
    'city', s.city)
$$;

-- A shop as everyone sees it: no phone, no telegram_chat_id, no account but
-- its public @nickname.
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
    'username', public.shop_username_of(s.user_id),
    'kind', s.kind,
    'city', s.city,
    'address', s.address,
    'logo_url', s.logo_url,
    'description', public.shop_text(p_lang, s.description_ru, s.description_en, s.description_ky),
    'whatsapp', s.whatsapp,
    'hours', s.hours,
    'partner_slug', (select p.slug from public.partners p where p.id = s.partner_id and p.is_active))
$$;

-- /shop: the categories with how many things each has, the shops that have
-- something to show (a shop just approved, with no thing yet, is not listed),
-- the cities to filter by and the first things.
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
      from public.shop_sellers s
      where s.is_active and exists (select 1 from shown i where i.seller_id = s.id)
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

-- A thing's page; null when there is none for this visitor. A thing that is
-- not on the site (hidden, not published yet, of a hidden shop or category)
-- is there for the staff and for its own shop: «hidden», with its status.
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
  if not _shown and not coalesce(public.is_moderator(), false)
    and not coalesce(_s.user_id = auth.uid(), false) then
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
    'status', _i.status,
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
-- A shop that is switched off is there for the staff and for its own account.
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
  if not found or (not _s.is_active and not coalesce(public.is_moderator(), false)
    and not coalesce(_s.user_id = auth.uid(), false)) then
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

-- ---------- Telegram ----------
-- The queue for telegram-notify. p_kinds: the messages this version of the
-- function can write. One without the argument (deployed before this
-- migration) gets only the two it knows — the others wait for the new one.
drop function if exists public.telegram_shop_claim(integer);
create or replace function public.telegram_shop_claim(p_limit integer default 20, p_kinds text[] default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _site text;
  _batch jsonb;
  _kinds text[] := coalesce(p_kinds, array['shop_request_new', 'shop_request_status']);
begin
  update public.telegram_shop_notifications set status = 'pending', locked_at = null
  where status = 'sending' and locked_at < now() - interval '15 minutes';

  select s.site_url into _site from public.telegram_settings s where s.id;
  with batch as (
    select m.id from public.telegram_shop_notifications m
    where m.status = 'pending' and m.kind = any (_kinds)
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

-- ---------- «Стать продавцом» ----------
-- What the account has: its shop and its last application. The profile and
-- the menu show «Мой магазин» by it.
create or replace function public.my_shop_state()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'seller', (
      select jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'is_active', s.is_active)
      from public.shop_sellers s where s.user_id = auth.uid()),
    'application', (
      select jsonb_build_object('id', a.id, 'status', a.status, 'name', a.name,
        'reject_reason', a.reject_reason, 'created_at', a.created_at, 'reviewed_at', a.reviewed_at)
      from public.shop_seller_applications a
      where a.user_id = auth.uid()
      order by a.created_at desc
      limit 1))
$$;

-- p_data: name, kind (shop | rental | both), city, address, hours, whatsapp,
-- about, consent (true: the applicant agrees to the processing of the data),
-- document (the path of the uploaded file in shop-documents), lang.
-- One open application an account, three a day; an account with a shop needs
-- none. Returns the application's id.
create or replace function public.submit_shop_seller_application(p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _d jsonb := coalesce(p_data, '{}'::jsonb);
  _name text := btrim(coalesce(_d ->> 'name', ''));
  _kind text := btrim(coalesce(_d ->> 'kind', ''));
  _city text := btrim(coalesce(_d ->> 'city', ''));
  _address text := btrim(coalesce(_d ->> 'address', ''));
  _hours text := btrim(coalesce(_d ->> 'hours', ''));
  _wa text := public.wa_digits(_d ->> 'whatsapp');
  _about text := btrim(coalesce(_d ->> 'about', ''));
  _doc text := btrim(coalesce(_d ->> 'document', ''));
  _meta jsonb;
  _id uuid;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'shop_invalid_data: Нет данных' using errcode = '22023', hint = 'invalid_data';
  end if;
  -- Two forms sent at once: one after the other.
  perform pg_advisory_xact_lock(hashtextextended('shop-seller-application:' || _uid, 0));
  if exists (select 1 from public.shop_sellers s where s.user_id = _uid) then
    raise exception 'shop_seller_exists: У вас уже есть магазин' using errcode = '23505', hint = 'seller_exists';
  end if;
  if exists (select 1 from public.shop_seller_applications a where a.user_id = _uid and a.status = 'new') then
    raise exception 'shop_application_open: Ваша заявка уже на рассмотрении' using errcode = '23505', hint = 'application_open';
  end if;
  if (select count(*) from public.shop_seller_applications a
      where a.user_id = _uid and a.created_at > now() - interval '24 hours') >= 3 then
    raise exception 'shop_application_rate_limited: Слишком много заявок за день. Попробуйте завтра'
      using errcode = '54000', hint = 'application_rate_limited';
  end if;

  if char_length(_name) < 1 or char_length(_name) > 80 then
    raise exception 'shop_invalid_seller_name: Название — от 1 до 80 символов' using errcode = '22023', hint = 'invalid_shop_name';
  end if;
  if _kind not in ('shop', 'rental', 'both') then
    raise exception 'shop_invalid_kind: Выберите: магазин, прокат или оба' using errcode = '22023', hint = 'invalid_kind';
  end if;
  if char_length(_city) < 1 or char_length(_city) > 80 then
    raise exception 'shop_invalid_city: Укажите город' using errcode = '22023', hint = 'invalid_city';
  end if;
  if char_length(_address) < 1 or char_length(_address) > 200 then
    raise exception 'shop_invalid_address: Укажите адрес, до 200 символов' using errcode = '22023', hint = 'invalid_address';
  end if;
  if char_length(_hours) < 1 or char_length(_hours) > 200 then
    raise exception 'shop_invalid_hours: Укажите часы работы, до 200 символов' using errcode = '22023', hint = 'invalid_hours';
  end if;
  if _wa is null then
    raise exception 'shop_invalid_whatsapp: WhatsApp — номер с кодом страны, например +996 555 123 456'
      using errcode = '22023', hint = 'invalid_whatsapp';
  end if;
  if char_length(_about) < 10 or char_length(_about) > 1000 then
    raise exception 'shop_invalid_about: Расскажите, что продаёте или сдаёте: от 10 до 1000 символов'
      using errcode = '22023', hint = 'invalid_about';
  end if;

  if coalesce(_d ->> 'consent', '') <> 'true' then
    raise exception 'shop_consent_required: Нужно согласие на обработку данных'
      using errcode = '22023', hint = 'consent_required';
  end if;

  -- The document: the applicant's own upload, a JPG, PNG or PDF up to 10 MB,
  -- not one of another application.
  if _doc !~ ('^' || _uid::text || '/[0-9a-f-]{36}\.(jpg|png|pdf)$') then
    raise exception 'shop_invalid_document: Приложите фото документа: JPG, PNG или PDF до 10 МБ'
      using errcode = '22023', hint = 'invalid_document';
  end if;
  select coalesce(o.metadata, '{}'::jsonb) into _meta
  from storage.objects o where o.bucket_id = 'shop-documents' and o.name = _doc;
  if not found
    or (_meta ->> 'mimetype' is not null
      and lower(_meta ->> 'mimetype') <> public.shop_document_type(substring(_doc from '\.([a-z]{3})$')))
    or coalesce(nullif(_meta ->> 'size', '')::bigint, 0) > 10 * 1024 * 1024
    or exists (select 1 from public.shop_seller_applications a where a.document_path = _doc) then
    raise exception 'shop_invalid_document: Приложите фото документа: JPG, PNG или PDF до 10 МБ'
      using errcode = '22023', hint = 'invalid_document';
  end if;

  insert into public.shop_seller_applications (user_id, name, kind, city, address, hours, whatsapp, about,
    document_path, lang)
  values (_uid, _name, _kind, _city, _address, _hours, _wa, _about, _doc, public.shop_lang(_d ->> 'lang'))
  returning id into _id;
  return _id;
end
$$;

-- The applications for the staff, the newest first: all or of one status.
-- document_exists: the file is still in the bucket (a rejected application's
-- is removed by the panel).
create or replace function public.staff_shop_applications(p_status text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
begin
  return coalesce((
    select jsonb_agg(to_jsonb(a) || jsonb_build_object(
      'applicant_name', p.name,
      'username', p.username,
      'account', coalesce('@' || p.username, u.email::text),
      'document_exists', a.document_path is not null and exists (
        select 1 from storage.objects o where o.bucket_id = 'shop-documents' and o.name = a.document_path),
      'reviewer', (select r.name from public.profiles r where r.id = a.reviewed_by),
      'seller_slug', (select s.slug from public.shop_sellers s where s.id = a.seller_id)
    ) order by a.created_at desc, a.id)
    from (
      select x.* from public.shop_seller_applications x
      where p_status is null or x.status = p_status
      order by x.created_at desc, x.id
      limit 300
    ) a
    join public.profiles p on p.id = a.user_id
    left join auth.users u on u.id = a.user_id
  ), '[]'::jsonb);
end
$$;

-- Approves an application (the applicant's account gets a shop, switched on,
-- with no things yet) or rejects it with a reason. The applicant learns it in
-- Telegram and in the profile. Returns {seller_id, slug} or {document}: the
-- file of a rejected application, for the panel to remove.
create or replace function public.staff_review_shop_application(p_id uuid, p_approve boolean, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _a public.shop_seller_applications;
  _s public.shop_sellers;
  _reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into _a from public.shop_seller_applications a where a.id = p_id for update;
  if not found then
    raise exception 'shop_application_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _a.status <> 'new' or p_approve is null then
    raise exception 'shop_application_transition: Заявка уже рассмотрена. Обновите страницу'
      using errcode = '22023', hint = 'transition';
  end if;

  if not p_approve then
    if _reason is null or char_length(_reason) > 500 then
      raise exception 'shop_reason_required: Укажите причину, до 500 символов' using errcode = '22023', hint = 'reason_required';
    end if;
    update public.shop_seller_applications
    set status = 'rejected', reject_reason = _reason, reviewed_by = _uid, reviewed_at = now(), updated_at = now()
    where id = p_id;
    perform public.log_admin_action('shop.application.reject', 'shop_seller_application', p_id,
      jsonb_build_object('status', _a.status, 'name', _a.name),
      jsonb_build_object('status', 'rejected', 'reason', _reason));
    perform public.shop_account_notify(_a.user_id, 'shop_application_result', 'shop_app:' || p_id || ':rejected',
      _a.lang, jsonb_build_object('application_id', p_id, 'name', _a.name, 'approved', false, 'reason', _reason));
    return jsonb_build_object('document', _a.document_path);
  end if;

  if not public.is_active_user(_a.user_id) then
    raise exception 'shop_account_not_found: Аккаунт заявителя заблокирован или удалён'
      using errcode = 'P0002', hint = 'account_not_found';
  end if;
  if exists (select 1 from public.shop_sellers s where s.user_id = _a.user_id) then
    raise exception 'shop_account_taken: У этого аккаунта уже есть магазин' using errcode = '23505', hint = 'account_taken';
  end if;
  insert into public.shop_sellers (slug, name, kind, city, address, whatsapp, hours, user_id, is_active, sort_order)
  values (public.shop_seller_slug(_a.name), _a.name, _a.kind, _a.city, _a.address, _a.whatsapp, _a.hours,
    _a.user_id, true, coalesce((select max(s.sort_order) from public.shop_sellers s), 0) + 1)
  returning * into _s;
  update public.shop_seller_applications
  set status = 'approved', reject_reason = null, seller_id = _s.id, reviewed_by = _uid, reviewed_at = now(),
      updated_at = now()
  where id = p_id;
  perform public.log_admin_action('shop.application.approve', 'shop_seller_application', p_id,
    jsonb_build_object('status', _a.status, 'name', _a.name),
    jsonb_build_object('status', 'approved', 'seller_id', _s.id, 'slug', _s.slug));
  perform public.shop_account_notify(_a.user_id, 'shop_application_result', 'shop_app:' || p_id || ':approved',
    _a.lang, jsonb_build_object('application_id', p_id, 'name', _a.name, 'approved', true, 'seller_slug', _s.slug));
  return jsonb_build_object('seller_id', _s.id, 'slug', _s.slug);
end
$$;

-- ---------- a thing's form ----------
-- Reads and checks the form of a thing: category_id, title_ru/en/ky,
-- description_ru/en/ky, photos (up to 8), rent_price_day, rent_deposit,
-- rent_min_days, sale_price (an empty price — none; one of the two is
-- needed), sizes, quantity, pack_items, match_words. The same rules for the
-- staff and for a shop; who owns the photos is checked by the caller.
create or replace function public.shop_item_parse(p_data jsonb)
returns public.shop_items
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _d jsonb := coalesce(p_data, '{}'::jsonb);
  _r public.shop_items;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'shop_invalid_data: Нет данных' using errcode = '22023', hint = 'invalid_data';
  end if;
  if coalesce(_d ->> 'category_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or not exists (select 1 from public.shop_categories c where c.id = (_d ->> 'category_id')::uuid) then
    raise exception 'shop_invalid_category: Выберите категорию' using errcode = '22023', hint = 'invalid_category';
  end if;
  _r.category_id := (_d ->> 'category_id')::uuid;
  _r.title_ru := btrim(coalesce(_d ->> 'title_ru', ''));
  _r.title_en := nullif(btrim(coalesce(_d ->> 'title_en', '')), '');
  _r.title_ky := nullif(btrim(coalesce(_d ->> 'title_ky', '')), '');
  _r.description_ru := nullif(btrim(coalesce(_d ->> 'description_ru', '')), '');
  _r.description_en := nullif(btrim(coalesce(_d ->> 'description_en', '')), '');
  _r.description_ky := nullif(btrim(coalesce(_d ->> 'description_ky', '')), '');
  _r.photos := public.shop_text_list(_d -> 'photos');
  _r.sizes := public.shop_text_list(_d -> 'sizes');
  _r.pack_items := public.shop_text_list(_d -> 'pack_items');
  _r.match_words := public.shop_text_list(_d -> 'match_words', true);
  if char_length(_r.title_ru) < 2 or char_length(_r.title_ru) > 120
    or char_length(coalesce(_r.title_en, '')) > 120 or char_length(coalesce(_r.title_ky, '')) > 120 then
    raise exception 'shop_invalid_title: Название — от 2 до 120 символов' using errcode = '22023', hint = 'invalid_title';
  end if;
  if char_length(coalesce(_r.description_ru, '')) > 3000 or char_length(coalesce(_r.description_en, '')) > 3000
    or char_length(coalesce(_r.description_ky, '')) > 3000 then
    raise exception 'shop_text_too_long: Описание — не больше 3000 символов' using errcode = '22023', hint = 'text_too_long';
  end if;

  -- Numbers: an empty field is «none»; anything else must be a whole number.
  if exists (
    select 1 from unnest(array['rent_price_day', 'rent_deposit', 'rent_min_days', 'sale_price', 'quantity']) k
    where nullif(btrim(coalesce(_d ->> k, '')), '') is not null and btrim(_d ->> k) !~ '^[0-9]{1,9}$'
  ) then
    raise exception 'shop_invalid_number: Проверьте числа: только цифры' using errcode = '22023', hint = 'invalid_number';
  end if;
  _r.rent_price_day := nullif(btrim(coalesce(_d ->> 'rent_price_day', '')), '')::integer;
  _r.rent_deposit := nullif(btrim(coalesce(_d ->> 'rent_deposit', '')), '')::integer;
  _r.rent_min_days := coalesce(nullif(btrim(coalesce(_d ->> 'rent_min_days', '')), '')::integer, 1);
  _r.sale_price := nullif(btrim(coalesce(_d ->> 'sale_price', '')), '')::integer;
  _r.quantity := nullif(btrim(coalesce(_d ->> 'quantity', '')), '')::integer;
  if _r.rent_price_day is null and _r.sale_price is null then
    raise exception 'shop_price_required: Укажите цену проката за день или цену покупки' using errcode = '22023', hint = 'price_required';
  end if;
  if _r.rent_price_day not between 1 and 10000000 or _r.sale_price not between 1 and 100000000
    or _r.rent_deposit not between 0 and 100000000 or _r.rent_min_days not between 1 and 60
    or _r.quantity not between 0 and 100000 then
    raise exception 'shop_invalid_number: Проверьте цены, залог, срок и количество' using errcode = '22023', hint = 'invalid_number';
  end if;
  if _r.rent_price_day is null then
    _r.rent_deposit := null;
    _r.rent_min_days := 1;
  end if;

  if cardinality(_r.photos) > 8 then
    raise exception 'shop_too_many_photos: Не больше 8 фото' using errcode = '22023', hint = 'too_many_photos';
  end if;
  if cardinality(_r.sizes) > 12 or exists (select 1 from unnest(_r.sizes) s where char_length(s) > 20) then
    raise exception 'shop_invalid_sizes: Размеры — до 12 штук, каждый до 20 символов' using errcode = '22023', hint = 'invalid_sizes';
  end if;
  if cardinality(_r.match_words) > 20 or exists (select 1 from unnest(_r.match_words) w where char_length(w) > 40) then
    raise exception 'shop_invalid_words: Слова — до 20 штук, каждое до 40 символов' using errcode = '22023', hint = 'invalid_words';
  end if;
  if not (_r.pack_items <@ array['passport', 'cash', 'insurance', 'boots', 'shoes', 'pants', 'thermal', 'fleece',
      'jacket', 'hat', 'rain', 'sun', 'backpack', 'sleeping', 'torch', 'bottle', 'power', 'sunscreen',
      'meds', 'plasters', 'motion', 'mosquito']::text[]) then
    raise exception 'shop_invalid_pack: Неизвестный пункт списка сборов' using errcode = '22023', hint = 'invalid_pack';
  end if;
  return _r;
end
$$;

-- A free address for a thing inside its shop, from its title.
create or replace function public.shop_item_slug(_seller uuid, _title text, _skip uuid default null)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _base text := rtrim(left(public.slugify(_title), 56), '-');
  _slug text;
  _n integer := 1;
begin
  if _base = '' then
    _base := 'item';
  end if;
  _slug := _base;
  while exists (select 1 from public.shop_items i
    where i.seller_id = _seller and i.slug = _slug and i.id is distinct from _skip) loop
    _n := _n + 1;
    _slug := _base || '-' || _n;
  end loop;
  return _slug;
end
$$;

-- ---------- «Мой магазин» ----------
-- Everything the cabinet shows: the shop, whether its Telegram takes
-- requests, the categories to choose from, the things with what waits for the
-- staff and 30 days of views, requests and WhatsApp clicks.
create or replace function public.seller_shop_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _s public.shop_sellers := public.shop_my_seller(false);
begin
  return jsonb_build_object(
    'seller', jsonb_build_object(
      'id', _s.id, 'slug', _s.slug, 'name', _s.name, 'kind', _s.kind, 'city', _s.city, 'address', _s.address,
      'logo_url', _s.logo_url, 'description_ru', _s.description_ru, 'description_en', _s.description_en,
      'description_ky', _s.description_ky, 'whatsapp', _s.whatsapp, 'hours', _s.hours,
      'is_active', _s.is_active, 'username', public.shop_username_of(_s.user_id)),
    -- Requests reach the shop: its group chat or its account's Telegram.
    'telegram_ready', coalesce(_s.telegram_chat_id, public.shop_chat_of(_s.user_id)) is not null,
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name_ru, 'is_active', c.is_active)
        order by c.sort_order, c.name_ru)
      from public.shop_categories c), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(to_jsonb(i) || jsonb_build_object(
        'category_name', c.name_ru,
        'views_30', (select coalesce(sum(d.views), 0) from public.shop_daily_stats d
          where d.item_id = i.id and d.day > current_date - 30),
        'requests_30', (select coalesce(sum(d.requests), 0) from public.shop_daily_stats d
          where d.item_id = i.id and d.day > current_date - 30),
        'whatsapp_30', (select coalesce(sum(d.whatsapp), 0) from public.shop_daily_stats d
          where d.item_id = i.id and d.day > current_date - 30)
      ) order by i.sort_order, i.created_at desc, i.id)
      from public.shop_items i
      join public.shop_categories c on c.id = i.category_id
      where i.seller_id = _s.id), '[]'::jsonb),
    'new_requests', (select count(*) from public.shop_requests r where r.seller_id = _s.id and r.status = 'new')
  );
end
$$;

-- p_id null adds a thing (a draft), otherwise changes the shop's own thing.
-- p_data: the form of shop_item_parse and is_active («show / hide», only for a
-- published thing). New photos must be the shop's uploads to shop-media.
--
-- A draft, a rejected thing and one that waits are simply rewritten. Of a
-- published thing prices, the deposit, the term, sizes, the stock and
-- is_active change at once; the title, texts, photos, category and words go
-- to pending_edit and wait for the staff (saving them as they are on the site
-- takes the waiting changes back).
--
-- Returns {id, status, edit_status, removed}: «removed» — photos nothing
-- carries any more, for the cabinet to delete the files.
create or replace function public.seller_save_shop_item(p_id uuid, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.shop_sellers := public.shop_my_seller(true);
  _old public.shop_items;
  _new public.shop_items;
  _r public.shop_items;
  _edit jsonb;
  _edit_status text;
  _before text[];
  _photo text;
begin
  if p_id is not null then
    select * into _old from public.shop_items i where i.id = p_id and i.seller_id = _s.id for update;
    if not found then
      raise exception 'shop_item_not_found: Товар не найден' using errcode = 'P0002', hint = 'item_not_found';
    end if;
  elsif (select count(*) from public.shop_items i where i.seller_id = _s.id) >= 300 then
    raise exception 'shop_too_many_items: В магазине не больше 300 товаров' using errcode = '54000', hint = 'too_many_items';
  end if;

  _r := public.shop_item_parse(p_data);
  if (_old.id is null or _r.category_id is distinct from _old.category_id)
    and not exists (select 1 from public.shop_categories c where c.id = _r.category_id and c.is_active) then
    raise exception 'shop_invalid_category: Выберите категорию' using errcode = '22023', hint = 'invalid_category';
  end if;
  _before := case when _old.id is null then '{}'::text[] else public.shop_item_all_photos(_old) end;
  foreach _photo in array _r.photos loop
    if not (_photo = any (_before)) then
      perform public.shop_media_check(_photo, array[_s.user_id]);
    end if;
  end loop;

  if _old.id is null then
    insert into public.shop_items (seller_id, category_id, slug, title_ru, title_en, title_ky,
      description_ru, description_en, description_ky, photos, rent_price_day, rent_deposit, rent_min_days,
      sale_price, sizes, quantity, pack_items, match_words, is_active, status, sort_order)
    values (_s.id, _r.category_id, public.shop_item_slug(_s.id, coalesce(_r.title_en, _r.title_ru)),
      _r.title_ru, _r.title_en, _r.title_ky, _r.description_ru, _r.description_en, _r.description_ky,
      _r.photos, _r.rent_price_day, _r.rent_deposit, _r.rent_min_days, _r.sale_price, _r.sizes, _r.quantity,
      _r.pack_items, _r.match_words, false, 'draft',
      coalesce((select max(i.sort_order) from public.shop_items i where i.seller_id = _s.id), 0) + 1)
    returning * into _new;
  elsif _old.status = 'published' then
    _edit := public.shop_item_moderated(_r);
    if _edit = public.shop_item_moderated(_old) then
      _edit := null;
      _edit_status := null;
    elsif _edit = _old.pending_edit and _old.edit_status = 'rejected' then
      _edit_status := 'rejected';
    else
      _edit_status := 'pending';
    end if;
    update public.shop_items i
    set rent_price_day = _r.rent_price_day, rent_deposit = _r.rent_deposit, rent_min_days = _r.rent_min_days,
        sale_price = _r.sale_price, sizes = _r.sizes, quantity = _r.quantity,
        is_active = case jsonb_typeof(p_data -> 'is_active')
          when 'boolean' then (p_data ->> 'is_active')::boolean else i.is_active end,
        pending_edit = _edit, edit_status = _edit_status,
        reject_reason = case when _edit_status = 'rejected' then i.reject_reason end,
        submitted_at = case when _edit_status = 'pending' and _edit is distinct from i.pending_edit then now()
          else i.submitted_at end,
        updated_at = now()
    where i.id = p_id
    returning * into _new;
  else
    update public.shop_items i
    set category_id = _r.category_id, title_ru = _r.title_ru, title_en = _r.title_en, title_ky = _r.title_ky,
        description_ru = _r.description_ru, description_en = _r.description_en, description_ky = _r.description_ky,
        photos = _r.photos, rent_price_day = _r.rent_price_day, rent_deposit = _r.rent_deposit,
        rent_min_days = _r.rent_min_days, sale_price = _r.sale_price, sizes = _r.sizes, quantity = _r.quantity,
        pack_items = _r.pack_items, match_words = _r.match_words, updated_at = now()
    where i.id = p_id
    returning * into _new;
  end if;

  return jsonb_build_object(
    'id', _new.id,
    'status', _new.status,
    'edit_status', _new.edit_status,
    'removed', to_jsonb(array(
      select p from unnest(_before) p where not (p = any (public.shop_item_all_photos(_new))))));
end
$$;

-- Sends a draft or a rejected thing to the staff. Requests come in Telegram,
-- so the shop connects the bot first, as an organizer does before a tour; a
-- thing needs a photo.
create or replace function public.seller_submit_shop_item(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.shop_sellers := public.shop_my_seller(true);
  _i public.shop_items;
begin
  select * into _i from public.shop_items i where i.id = p_id and i.seller_id = _s.id for update;
  if not found then
    raise exception 'shop_item_not_found: Товар не найден' using errcode = 'P0002', hint = 'item_not_found';
  end if;
  if _i.status not in ('draft', 'rejected') then
    raise exception 'shop_item_transition: Товар уже отправлен. Обновите страницу' using errcode = '22023', hint = 'item_transition';
  end if;
  if cardinality(_i.photos) = 0 then
    raise exception 'shop_photo_required: Добавьте хотя бы одно фото' using errcode = '22023', hint = 'photo_required';
  end if;
  if _s.telegram_chat_id is null and not public.telegram_connected(_s.user_id) then
    raise exception 'telegram_not_connected: Подключите Telegram, чтобы получать заявки'
      using errcode = '42501', hint = 'telegram_not_connected';
  end if;
  update public.shop_items
  set status = 'pending', reject_reason = null, submitted_at = now(), updated_at = now()
  where id = p_id;
end
$$;

-- «Показывать / скрыть» for a published thing.
create or replace function public.seller_set_shop_item_active(p_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.shop_sellers := public.shop_my_seller(true);
  _i public.shop_items;
begin
  select * into _i from public.shop_items i where i.id = p_id and i.seller_id = _s.id for update;
  if not found then
    raise exception 'shop_item_not_found: Товар не найден' using errcode = 'P0002', hint = 'item_not_found';
  end if;
  if _i.status <> 'published' or p_active is null then
    raise exception 'shop_item_not_published: Показать на сайте можно только одобренный товар'
      using errcode = '22023', hint = 'item_not_published';
  end if;
  update public.shop_items set is_active = p_active, updated_at = now() where id = p_id;
end
$$;

-- Deletes the shop's own thing; its requests stay with the title they had.
-- Returns its photos for the cabinet to delete the files.
create or replace function public.seller_delete_shop_item(p_id uuid)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.shop_sellers := public.shop_my_seller(true);
  _i public.shop_items;
begin
  select * into _i from public.shop_items i where i.id = p_id and i.seller_id = _s.id for update;
  if not found then
    raise exception 'shop_item_not_found: Товар не найден' using errcode = 'P0002', hint = 'item_not_found';
  end if;
  delete from public.shop_items where id = p_id;
  return public.shop_item_all_photos(_i);
end
$$;

-- p_data: description_ru/en/ky, city, address, hours, whatsapp, logo_url (the
-- shop's upload to shop-media). The name and the page's address are the
-- staff's to change. Returns {removed}: the logo that was replaced.
create or replace function public.seller_save_shop_profile(p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.shop_sellers := public.shop_my_seller(true);
  _d jsonb := coalesce(p_data, '{}'::jsonb);
  _city text := nullif(btrim(coalesce(_d ->> 'city', '')), '');
  _address text := nullif(btrim(coalesce(_d ->> 'address', '')), '');
  _hours text := nullif(btrim(coalesce(_d ->> 'hours', '')), '');
  _logo text := nullif(btrim(coalesce(_d ->> 'logo_url', '')), '');
  _desc_ru text := nullif(btrim(coalesce(_d ->> 'description_ru', '')), '');
  _desc_en text := nullif(btrim(coalesce(_d ->> 'description_en', '')), '');
  _desc_ky text := nullif(btrim(coalesce(_d ->> 'description_ky', '')), '');
  _wa_raw text := nullif(btrim(coalesce(_d ->> 'whatsapp', '')), '');
  _wa text;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'shop_invalid_data: Нет данных' using errcode = '22023', hint = 'invalid_data';
  end if;
  if _city is null or char_length(_city) > 80 then
    raise exception 'shop_invalid_city: Укажите город' using errcode = '22023', hint = 'invalid_city';
  end if;
  if _address is null or char_length(_address) > 200 then
    raise exception 'shop_invalid_address: Укажите адрес, до 200 символов' using errcode = '22023', hint = 'invalid_address';
  end if;
  if char_length(coalesce(_hours, '')) > 200
    or char_length(coalesce(_desc_ru, '')) > 2000 or char_length(coalesce(_desc_en, '')) > 2000
    or char_length(coalesce(_desc_ky, '')) > 2000 then
    raise exception 'shop_text_too_long: Один из текстов слишком длинный' using errcode = '22023', hint = 'text_too_long';
  end if;
  _wa := public.wa_digits(_wa_raw);
  if _wa is null then
    raise exception 'shop_invalid_whatsapp: WhatsApp — номер с кодом страны, например +996 555 123 456'
      using errcode = '22023', hint = 'invalid_whatsapp';
  end if;
  if _logo is not null and _logo is distinct from _s.logo_url then
    perform public.shop_media_check(_logo, array[_s.user_id]);
  end if;
  update public.shop_sellers
  set city = _city, address = _address, hours = _hours, whatsapp = _wa, logo_url = _logo,
      description_ru = _desc_ru, description_en = _desc_en, description_ky = _desc_ky, updated_at = now()
  where id = _s.id;
  return jsonb_build_object('removed', to_jsonb(array(
    select _s.logo_url where _s.logo_url is not null and _s.logo_url is distinct from _logo)));
end
$$;

-- ---------- requests: the shop answers them itself ----------
-- new → accepted | rejected; accepted → done | rejected. _seller: only this
-- shop's request (null — any, for the staff). The traveller learns it in
-- Telegram; _note is shown to them. Returns the status before.
create or replace function public.shop_request_move(
  _id uuid, _seller uuid, _status text, _note text, _reason_required boolean)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  _r public.shop_requests;
  _n text := nullif(btrim(coalesce(_note, '')), '');
begin
  select * into _r from public.shop_requests r
  where r.id = _id and (_seller is null or r.seller_id = _seller)
  for update;
  if not found then
    raise exception 'shop_request_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if not coalesce((_r.status = 'new' and _status in ('accepted', 'rejected'))
    or (_r.status = 'accepted' and _status in ('done', 'rejected')), false) then
    raise exception 'shop_request_transition: Это действие сейчас недоступно. Обновите страницу'
      using errcode = '22023', hint = 'transition';
  end if;
  if _n is not null and char_length(_n) > 500 then
    raise exception 'shop_comment_too_long: Комментарий — не больше 500 символов' using errcode = '22023', hint = 'invalid_comment';
  end if;
  if _reason_required and _status = 'rejected' and _n is null then
    raise exception 'shop_reason_required: Укажите причину, до 500 символов' using errcode = '22023', hint = 'reason_required';
  end if;
  update public.shop_requests
  set status = _status, seller_note = coalesce(_n, seller_note), updated_at = now()
  where id = _id;
  perform public.shop_request_notify(_id, 'shop_request_status');
  return _r.status;
end
$$;

-- The shop's requests, the newest first, with the travellers' contacts.
create or replace function public.seller_shop_requests(p_status text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _s public.shop_sellers := public.shop_my_seller(false);
begin
  return coalesce((
    select jsonb_agg(public.shop_request_json(x.r, 'ru', true) order by (x.r).created_at desc, (x.r).id)
    from (
      select r from public.shop_requests r
      where r.seller_id = _s.id and (p_status is null or r.status = p_status)
      order by r.created_at desc, r.id
      limit 300
    ) x
  ), '[]'::jsonb);
end
$$;

-- The shop confirms a request, rejects it (with a reason) or marks «Выдано».
create or replace function public.seller_set_shop_request_status(p_id uuid, p_status text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.shop_sellers := public.shop_my_seller(true);
begin
  perform public.shop_request_move(p_id, _s.id, p_status, p_note, true);
end
$$;

-- ---------- the staff: administrators and moderators ----------
-- What waits in /admin/shop: travellers' requests nobody answered, sellers'
-- applications and things for moderation. Zeros for anyone else.
create or replace function public.staff_shop_counts()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when coalesce(public.is_moderator(), false) then jsonb_build_object(
    'requests', (select count(*) from public.shop_requests r where r.status = 'new'),
    'applications', (select count(*) from public.shop_seller_applications a where a.status = 'new'),
    'items', (select count(*) from public.shop_items i where i.status = 'pending' or i.edit_status = 'pending'))
  else jsonb_build_object('requests', 0, 'applications', 0, 'items', 0) end
$$;

-- Everything /admin/shop shows: the shops, the categories and the things,
-- hidden ones too, and how much waits.
create or replace function public.admin_shop_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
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
    'new_requests', (select count(*) from public.shop_requests r where r.status = 'new'),
    'new_applications', (select count(*) from public.shop_seller_applications a where a.status = 'new'),
    'pending_items', (select count(*) from public.shop_items i where i.status = 'pending' or i.edit_status = 'pending')
  );
end
$$;

-- p_id null creates a shop (it goes last), otherwise updates it. p_data: name,
-- kind, city, address, region_id, logo_url, description_ru/en/ky, phone,
-- whatsapp, telegram_chat_id, hours, partner_id, account (the shop's own
-- account on the site: its email or @nickname; empty — none; an account has
-- one shop), slug (empty — from the name), is_active. Empty texts are stored
-- as null.
create or replace function public.admin_save_shop_seller(p_id uuid, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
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
    if exists (select 1 from public.shop_sellers s where s.user_id = _user and s.id is distinct from p_id) then
      raise exception 'shop_account_taken: У этого аккаунта уже есть магазин' using errcode = '23505', hint = 'account_taken';
    end if;
  end if;
  -- A new logo: a file of the staff member, of the shop's account, or (an
  -- administrator, as before) of site-media/shop/.
  if _logo is not null and (_old.id is null or _logo is distinct from _old.logo_url) then
    perform public.shop_staff_media_check(_logo, array[_uid, _user, _old.user_id]);
  end if;

  if _slug = '' then
    _slug := public.shop_seller_slug(_name, p_id);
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
  _uid uuid := public.assert_moderator();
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

-- The staff add a thing (published at once) or change any thing as it is on
-- the site, without moderation. p_data: seller_id, the form of
-- shop_item_parse, slug (empty — from the title), is_active (kept off while
-- the thing is not published), sort_order. New photos: the staff member's or
-- the shop's uploads to shop-media, or files of site-media/shop/.
create or replace function public.admin_save_shop_item(p_id uuid, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _old public.shop_items;
  _new public.shop_items;
  _r public.shop_items;
  _d jsonb := coalesce(p_data, '{}'::jsonb);
  _seller uuid;
  _owner uuid;
  _slug text := lower(btrim(coalesce(_d ->> 'slug', '')));
  _active boolean := case jsonb_typeof(_d -> 'is_active') when 'boolean' then (_d ->> 'is_active')::boolean else true end;
  _order integer := case when (_d ->> 'sort_order') ~ '^[0-9]{1,6}$' then (_d ->> 'sort_order')::integer end;
  _photo text;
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
  _seller := nullif(btrim(coalesce(_d ->> 'seller_id', '')), '')::uuid;
  select s.user_id into _owner from public.shop_sellers s where s.id = _seller;
  if _seller is null or not found then
    raise exception 'shop_invalid_seller: Выберите магазин' using errcode = '22023', hint = 'invalid_seller';
  end if;

  _r := public.shop_item_parse(p_data);
  foreach _photo in array _r.photos loop
    if _old.id is null or not (_photo = any (public.shop_item_all_photos(_old))) then
      perform public.shop_staff_media_check(_photo, array[_uid, _owner]);
    end if;
  end loop;

  if _slug = '' then
    _slug := public.shop_item_slug(_seller, coalesce(_r.title_en, _r.title_ru), p_id);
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
      sale_price, sizes, quantity, pack_items, match_words, is_active, status, reviewed_by, reviewed_at, sort_order)
    values (_seller, _r.category_id, _slug, _r.title_ru, _r.title_en, _r.title_ky,
      _r.description_ru, _r.description_en, _r.description_ky, _r.photos, _r.rent_price_day, _r.rent_deposit,
      _r.rent_min_days, _r.sale_price, _r.sizes, _r.quantity, _r.pack_items, _r.match_words, _active,
      'published', _uid, now(),
      coalesce(_order, coalesce((select max(i.sort_order) from public.shop_items i where i.seller_id = _seller), 0) + 1))
    returning * into _new;
    perform public.log_admin_action('shop.item.create', 'shop_item', _new.id, null, to_jsonb(_new));
  else
    update public.shop_items i
    set seller_id = _seller, category_id = _r.category_id, slug = _slug,
        title_ru = _r.title_ru, title_en = _r.title_en, title_ky = _r.title_ky,
        description_ru = _r.description_ru, description_en = _r.description_en, description_ky = _r.description_ky,
        photos = _r.photos, rent_price_day = _r.rent_price_day, rent_deposit = _r.rent_deposit,
        rent_min_days = _r.rent_min_days, sale_price = _r.sale_price, sizes = _r.sizes, quantity = _r.quantity,
        pack_items = _r.pack_items, match_words = _r.match_words,
        is_active = _active and i.status = 'published', sort_order = coalesce(_order, i.sort_order),
        updated_at = now()
    where i.id = p_id
    returning * into _new;
    perform public.log_admin_action('shop.item.update', 'shop_item', _new.id, to_jsonb(_old), to_jsonb(_new));
  end if;
  return _new.id;
end
$$;

-- Deletes a thing; its requests stay with the title they had. Returns the
-- photos (those of waiting changes too) for the panel to remove the files.
create or replace function public.admin_delete_shop_item(p_id uuid)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _row public.shop_items;
begin
  select * into _row from public.shop_items where id = p_id for update;
  if not found then
    raise exception 'shop_item_not_found: Товар не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  delete from public.shop_items where id = p_id;
  perform public.log_admin_action('shop.item.delete', 'shop_item', p_id, to_jsonb(_row), null);
  return public.shop_item_all_photos(_row);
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
  _uid uuid := public.assert_moderator();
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

-- The staff step in for a shop: new → accepted | rejected; accepted → done |
-- rejected. The traveller learns it in Telegram; p_note is shown to them.
create or replace function public.admin_set_shop_request_status(p_id uuid, p_status text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _before text;
begin
  _before := public.shop_request_move(p_id, null, p_status, p_note, false);
  perform public.log_admin_action('shop.request.' || p_status, 'shop_request', p_id,
    jsonb_build_object('status', _before),
    jsonb_build_object('status', p_status, 'note', nullif(btrim(coalesce(p_note, '')), '')));
end
$$;

-- What waits for moderation, the oldest first: new things of shops and the
-- changes of published ones (pending_edit by the thing as it is: «было /
-- стало»).
create or replace function public.staff_shop_moderation()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
begin
  return coalesce((
    select jsonb_agg(to_jsonb(i) || jsonb_build_object(
      'seller_name', s.name,
      'seller_slug', s.slug,
      'seller_username', public.shop_username_of(s.user_id),
      'category_name', c.name_ru,
      'edit_category_name', (select e.name_ru from public.shop_categories e
        where e.id::text = i.pending_edit ->> 'category_id')
    ) order by i.submitted_at nulls last, i.id)
    from public.shop_items i
    join public.shop_sellers s on s.id = i.seller_id
    join public.shop_categories c on c.id = i.category_id
    where i.status = 'pending' or i.edit_status = 'pending'
  ), '[]'::jsonb);
end
$$;

-- Approves or rejects (with a reason) a new thing or the changes of a
-- published one. p_seen: the thing's updated_at the moderator looked at — a
-- thing its shop changed since is not judged unseen (shop_item_changed). The
-- shop learns the result in Telegram. Returns {removed}: photos the thing
-- does not carry any more, for the panel to delete the files.
create or replace function public.staff_review_shop_item(
  p_id uuid, p_approve boolean, p_reason text default null, p_seen timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _i public.shop_items;
  _new public.shop_items;
  _s public.shop_sellers;
  _e jsonb;
  _reason text := nullif(btrim(coalesce(p_reason, '')), '');
  _is_edit boolean;
begin
  select * into _i from public.shop_items i where i.id = p_id for update;
  if not found then
    raise exception 'shop_item_not_found: Товар не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  _is_edit := _i.status = 'published' and coalesce(_i.edit_status = 'pending', false);
  if p_approve is null or not (_i.status = 'pending' or _is_edit) then
    raise exception 'shop_item_transition: Товар уже проверен. Обновите страницу' using errcode = '22023', hint = 'item_transition';
  end if;
  -- To the millisecond: a time that went through JSON and a browser may have lost the rest.
  if p_seen is not null and date_trunc('milliseconds', _i.updated_at) > p_seen then
    raise exception 'shop_item_changed: Магазин изменил товар. Обновите страницу и посмотрите ещё раз'
      using errcode = '40001', hint = 'item_changed';
  end if;
  if not p_approve and (_reason is null or char_length(_reason) > 500) then
    raise exception 'shop_reason_required: Укажите причину, до 500 символов' using errcode = '22023', hint = 'reason_required';
  end if;
  select * into _s from public.shop_sellers s where s.id = _i.seller_id;

  if _is_edit and p_approve then
    _e := _i.pending_edit;
    update public.shop_items i
    set title_ru = _e ->> 'title_ru', title_en = _e ->> 'title_en', title_ky = _e ->> 'title_ky',
        description_ru = _e ->> 'description_ru', description_en = _e ->> 'description_en',
        description_ky = _e ->> 'description_ky',
        photos = public.shop_text_list(_e -> 'photos'),
        category_id = (_e ->> 'category_id')::uuid,
        match_words = public.shop_text_list(_e -> 'match_words'),
        pack_items = public.shop_text_list(_e -> 'pack_items'),
        pending_edit = null, edit_status = null, reject_reason = null,
        reviewed_by = _uid, reviewed_at = now(), updated_at = now()
    where i.id = p_id
    returning * into _new;
  elsif _is_edit then
    update public.shop_items i
    set edit_status = 'rejected', reject_reason = _reason, reviewed_by = _uid, reviewed_at = now(),
        updated_at = now()
    where i.id = p_id
    returning * into _new;
  elsif p_approve then
    update public.shop_items i
    set status = 'published', is_active = true, reject_reason = null, reviewed_by = _uid, reviewed_at = now(),
        updated_at = now()
    where i.id = p_id
    returning * into _new;
  else
    update public.shop_items i
    set status = 'rejected', reject_reason = _reason, reviewed_by = _uid, reviewed_at = now(),
        updated_at = now()
    where i.id = p_id
    returning * into _new;
  end if;

  perform public.log_admin_action(
    'shop.item.' || case when _is_edit then 'edit_' else '' end || case when p_approve then 'approve' else 'reject' end,
    'shop_item', p_id,
    jsonb_build_object('status', _i.status, 'edit_status', _i.edit_status, 'title_ru', _i.title_ru,
      'pending_edit', _i.pending_edit),
    jsonb_build_object('status', _new.status, 'edit_status', _new.edit_status, 'title_ru', _new.title_ru,
      'reason', _reason));
  if _s.user_id is not null then
    perform public.shop_account_notify(_s.user_id, 'shop_item_reviewed',
      'shop_item:' || p_id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint, 'ru',
      jsonb_build_object('item_id', p_id, 'item_title', _new.title_ru, 'approved', p_approve, 'edit', _is_edit,
        'reason', _reason, 'seller_slug', _s.slug, 'item_slug', _new.slug));
  end if;
  return jsonb_build_object('removed', to_jsonb(array(
    select p from unnest(public.shop_item_all_photos(_i)) p
    where not (p = any (public.shop_item_all_photos(_new))))));
end
$$;

-- ---------- rights ----------
-- Helpers: only inside the functions above (and the storage policies, which
-- run as the person: shop_is_seller, shop_media_used, shop_document_state and
-- shop_document_type are open to signed-in people).
revoke all on function public.shop_requests_status_at() from public, anon, authenticated;
revoke all on function public.shop_my_seller(boolean) from public, anon, authenticated;
revoke all on function public.shop_username_of(uuid) from public, anon, authenticated;
revoke all on function public.shop_media_path(text) from public, anon, authenticated;
revoke all on function public.shop_media_check(text, uuid[]) from public, anon, authenticated;
revoke all on function public.shop_staff_media_check(text, uuid[]) from public, anon, authenticated;
revoke all on function public.shop_seller_slug(text, uuid) from public, anon, authenticated;
revoke all on function public.shop_item_moderated(public.shop_items) from public, anon, authenticated;
revoke all on function public.shop_item_all_photos(public.shop_items) from public, anon, authenticated;
revoke all on function public.shop_account_notify(uuid, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.shop_item_parse(jsonb) from public, anon, authenticated;
revoke all on function public.shop_item_slug(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.shop_request_move(uuid, uuid, text, text, boolean) from public, anon, authenticated;
revoke all on function public.shop_item_card(public.shop_items, public.shop_sellers, public.shop_categories, text) from public, anon, authenticated;
revoke all on function public.shop_seller_card(public.shop_sellers, text) from public, anon, authenticated;

revoke all on function public.shop_is_seller() from public, anon;
revoke all on function public.shop_media_used(text) from public, anon;
revoke all on function public.shop_document_state(text) from public, anon;
revoke all on function public.shop_document_type(text) from public, anon;
grant execute on function public.shop_is_seller() to authenticated;
grant execute on function public.shop_media_used(text) to authenticated;
grant execute on function public.shop_document_state(text) to authenticated;
grant execute on function public.shop_document_type(text) to authenticated;

-- Everyone (as before).
revoke all on function public.get_shop_home(text) from public;
revoke all on function public.get_shop_item(text, text, text) from public;
revoke all on function public.get_shop_seller(text, text) from public;
grant execute on function public.get_shop_home(text) to anon, authenticated, service_role;
grant execute on function public.get_shop_item(text, text, text) to anon, authenticated, service_role;
grant execute on function public.get_shop_seller(text, text) to anon, authenticated, service_role;

-- Signed-in people: each function checks who calls.
revoke all on function public.my_shop_state() from public, anon;
revoke all on function public.submit_shop_seller_application(jsonb) from public, anon;
revoke all on function public.seller_shop_overview() from public, anon;
revoke all on function public.seller_save_shop_item(uuid, jsonb) from public, anon;
revoke all on function public.seller_submit_shop_item(uuid) from public, anon;
revoke all on function public.seller_set_shop_item_active(uuid, boolean) from public, anon;
revoke all on function public.seller_delete_shop_item(uuid) from public, anon;
revoke all on function public.seller_save_shop_profile(jsonb) from public, anon;
revoke all on function public.seller_shop_requests(text) from public, anon;
revoke all on function public.seller_set_shop_request_status(uuid, text, text) from public, anon;
revoke all on function public.staff_shop_counts() from public, anon;
revoke all on function public.staff_shop_applications(text) from public, anon;
revoke all on function public.staff_review_shop_application(uuid, boolean, text) from public, anon;
revoke all on function public.staff_shop_moderation() from public, anon;
revoke all on function public.staff_review_shop_item(uuid, boolean, text, timestamptz) from public, anon;
revoke all on function public.admin_shop_overview() from public, anon;
revoke all on function public.admin_save_shop_seller(uuid, jsonb) from public, anon;
revoke all on function public.admin_save_shop_category(uuid, jsonb) from public, anon;
revoke all on function public.admin_save_shop_item(uuid, jsonb) from public, anon;
revoke all on function public.admin_delete_shop_item(uuid) from public, anon;
revoke all on function public.admin_shop_requests(text) from public, anon;
revoke all on function public.admin_set_shop_request_status(uuid, text, text) from public, anon;
grant execute on function public.my_shop_state() to authenticated;
grant execute on function public.submit_shop_seller_application(jsonb) to authenticated;
grant execute on function public.seller_shop_overview() to authenticated;
grant execute on function public.seller_save_shop_item(uuid, jsonb) to authenticated;
grant execute on function public.seller_submit_shop_item(uuid) to authenticated;
grant execute on function public.seller_set_shop_item_active(uuid, boolean) to authenticated;
grant execute on function public.seller_delete_shop_item(uuid) to authenticated;
grant execute on function public.seller_save_shop_profile(jsonb) to authenticated;
grant execute on function public.seller_shop_requests(text) to authenticated;
grant execute on function public.seller_set_shop_request_status(uuid, text, text) to authenticated;
grant execute on function public.staff_shop_counts() to authenticated;
grant execute on function public.staff_shop_applications(text) to authenticated;
grant execute on function public.staff_review_shop_application(uuid, boolean, text) to authenticated;
grant execute on function public.staff_shop_moderation() to authenticated;
grant execute on function public.staff_review_shop_item(uuid, boolean, text, timestamptz) to authenticated;
grant execute on function public.admin_shop_overview() to authenticated;
grant execute on function public.admin_save_shop_seller(uuid, jsonb) to authenticated;
grant execute on function public.admin_save_shop_category(uuid, jsonb) to authenticated;
grant execute on function public.admin_save_shop_item(uuid, jsonb) to authenticated;
grant execute on function public.admin_delete_shop_item(uuid) to authenticated;
grant execute on function public.admin_shop_requests(text) to authenticated;
grant execute on function public.admin_set_shop_request_status(uuid, text, text) to authenticated;

-- telegram-notify only.
revoke all on function public.telegram_shop_claim(integer, text[]) from public, anon, authenticated;
grant execute on function public.telegram_shop_claim(integer, text[]) to service_role;
