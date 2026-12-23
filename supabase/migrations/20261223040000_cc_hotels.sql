-- «Отели» — база раздела (docs/hotels-plan.md, О2). На сайте ничего не
-- меняется: флаг `hotels` выключен (20261222130000_cc_hotels_replace_homes.sql),
-- страницы сделают О3–О5.
--
--   объект:   гостиница, гостевой дом, юрты, кемпинг… (hotels) — то, что гость
--             видит в списке. Черновик → на проверке → опубликован / отклонён;
--             правка опубликованного не снимает его с сайта, а помечает
--             edited_after_review.
--   место:    номер, кровать, юрта, дом, палатка, место под палатку
--             (hotel_units): сколько их, на сколько человек, цена за место или с
--             человека, питание. Особые цены на период — hotel_unit_prices,
--             закрытые владельцем — hotel_unit_blocks.
--   свободно: количество − закрыто − принятые заявки этой ночи. Новые заявки
--             ночь не занимают. Принять заявку, закрыть места и изменить
--             количество можно, только заблокировав строку hotel_units: иначе
--             одно место продадут дважды. Кому нужны несколько строк, тот
--             блокирует их в одном порядке: объект → место → заявка → отзыв.
--   заявка:   (hotel_requests) гость выбирает место, ночи, количество и гостей;
--             деньги — владельцу на месте. Не ответили до дня заезда — expired
--             (hotels_expire(), раз в час). Адрес, WhatsApp и точную точку гость
--             видит после принятия.
--   владелец: (hotel_hosts) любой человек, чью анкету одобрили
--             (hotel_applications), или тот, кого завела команда. Профиль
--             организатора не нужен. Команда работает за владельца теми же
--             функциями host_*: флаг для неё не проверяется, действия пишутся в
--             журнал. Выключенный командой владелец и владелец при закрытом
--             разделе новых гостей не берут, но заявки видят, отказывают и
--             отменяют: гость не ждёт зря, а аккаунт можно удалить.
--   фото:     бакет hotels (публичный): «<user id>/<имя>», JPG, PNG, WebP до 10 МБ.
--   люди:     заблокированный аккаунт — объекты уходят с сайта, как магазин;
--             delete_own_account() не удаляет владельца и гостя с открытыми
--             заявками на жильё. Личное удалённого аккаунта стирает триггер
--             _profiles_forget_hotels — и когда аккаунт удаляет команда.
--
-- Повторный запуск ничего не меняет.

-- ====================================================================
-- Кому открыт раздел, какой сегодня день
-- ====================================================================
create or replace function public._hotels_on()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case coalesce((select f.audience from public.site_flags f where f.key = 'hotels'), 'off')
    when 'off' then false
    when 'staff' then coalesce(public.is_moderator(), false)
    else true
  end
$$;

create or replace function public._hotels_assert_on()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public._hotels_on() then
    raise exception 'hotels_closed: Раздел «Отели» пока закрыт' using errcode = '42501', hint = 'hotels_closed';
  end if;
end
$$;

-- «Сегодня» раздела — по Бишкеку: и «завтра», и «день заезда» считают от него.
create or replace function public._hotel_today()
returns date
language sql
stable
set search_path = public
as $$
  select (now() at time zone 'Asia/Bishkek')::date
$$;

-- ====================================================================
-- Списки: виды и удобства. Новое слово — новая версия функции, таблицы и
-- проверки форм читают её же.
-- ====================================================================
create or replace function public._hotel_kinds()
returns text[]
language sql
immutable
set search_path = public
as $$
  select array['hotel', 'guest_house', 'hostel', 'resort', 'yurts', 'house', 'glamping', 'campsite']
$$;

create or replace function public._hotel_unit_kinds()
returns text[]
language sql
immutable
set search_path = public
as $$
  select array['room', 'bed', 'yurt', 'house', 'tent', 'pitch']
$$;

create or replace function public._hotel_amenities()
returns text[]
language sql
immutable
set search_path = public
as $$
  select array['wifi', 'mobile_signal', 'electricity', 'heating', 'hot_shower', 'indoor_toilet', 'drinking_water',
    'parking', 'kitchen', 'restaurant', 'banya', 'pool', 'laundry', 'bonfire', 'bbq', 'playground', 'horse_ride',
    'transfer', 'gear_rental', 'card_payment', 'wheelchair']
$$;

create or replace function public._hotel_unit_amenities()
returns text[]
language sql
immutable
set search_path = public
as $$
  select array['private_bathroom', 'hot_shower', 'heating', 'air_conditioning', 'electricity', 'wifi', 'tv', 'fridge',
    'kettle', 'kitchen', 'balcony', 'view', 'bed_linen', 'towels', 'sleeping_bags', 'mats', 'extra_bed', 'shade']
$$;

-- ====================================================================
-- Таблицы
-- ====================================================================
create table if not exists public.hotel_hosts (
  id uuid primary key default gen_random_uuid(),
  -- Один владелец на аккаунт; пусто — завела команда или аккаунт удалён.
  user_id uuid constraint hotel_hosts_user_key unique references public.profiles (id) on delete set null,
  name text not null constraint hotel_hosts_name_check check (char_length(name) between 2 and 120),
  -- Пусто только у удалённого аккаунта: формы без номера не примут.
  whatsapp text constraint hotel_hosts_whatsapp_check check (whatsapp ~ '^[0-9]{10,15}$'),
  region_id uuid references public.regions (id) on delete set null,
  -- Выключен — объекты не видны и заявок не принимают.
  is_active boolean not null default true,
  -- Выключен из-за блокировки аккаунта: вернётся вместе с ним (как shop_sellers).
  blocked_off boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.hotel_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null constraint hotel_applications_name_check check (char_length(name) between 2 and 120),
  kind text not null constraint hotel_applications_kind_check check (kind = any (public._hotel_kinds())),
  region_id uuid references public.regions (id) on delete set null,
  -- Село, город, урочище, озеро.
  place text not null constraint hotel_applications_place_check check (char_length(place) between 2 and 120),
  about text not null constraint hotel_applications_about_check check (char_length(about) between 20 and 1000),
  whatsapp text not null constraint hotel_applications_whatsapp_check check (whatsapp ~ '^[0-9]{10,15}$'),
  photos text[] not null constraint hotel_applications_photos_check check (cardinality(photos) between 1 and 5),
  lang text not null default 'ru' constraint hotel_applications_lang_check check (lang in ('ru', 'en', 'ky')),
  status text not null default 'new'
    constraint hotel_applications_status_check check (status in ('new', 'approved', 'rejected')),
  reject_reason text constraint hotel_applications_reason_check check (char_length(reject_reason) <= 500),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists hotel_applications_open_idx on public.hotel_applications (user_id) where status = 'new';
create index if not exists hotel_applications_user_idx on public.hotel_applications (user_id, created_at desc);
create index if not exists hotel_applications_status_idx on public.hotel_applications (status, created_at desc);

create table if not exists public.hotels (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.hotel_hosts (id),
  slug text not null constraint hotels_slug_key unique
    constraint hotels_slug_check check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80),
  kind text not null constraint hotels_kind_check check (kind = any (public._hotel_kinds())),
  title text not null constraint hotels_title_check check (char_length(title) between 3 and 120),
  title_en text constraint hotels_title_en_check check (char_length(title_en) between 3 and 120),
  title_ky text constraint hotels_title_ky_check check (char_length(title_ky) between 3 and 120),
  description text not null default '' constraint hotels_description_check check (char_length(description) <= 5000),
  description_en text constraint hotels_description_en_check check (char_length(description_en) <= 5000),
  description_ky text constraint hotels_description_ky_check check (char_length(description_ky) <= 5000),
  region_id uuid not null references public.regions (id),
  location_id uuid references public.locations (id) on delete set null,
  -- Видно всем: село или урочище.
  place text constraint hotels_place_check check (char_length(place) <= 120),
  -- Только гостю с принятой заявкой: адрес, точная точка, WhatsApp (пусто — владельца).
  address text constraint hotels_address_check check (char_length(address) <= 300),
  lat numeric(8, 5),
  lng numeric(8, 5),
  whatsapp text constraint hotels_whatsapp_check check (whatsapp ~ '^[0-9]{10,15}$'),
  photos text[] not null default '{}' constraint hotels_photos_check check (cardinality(photos) <= 20),
  amenities text[] not null default '{}'
    constraint hotels_amenities_check check (amenities <@ public._hotel_amenities()),
  check_in_time time not null default '14:00',
  check_out_time time not null default '12:00',
  kids_ok boolean not null default true,
  pets_ok boolean not null default false,
  rules text constraint hotels_rules_check check (char_length(rules) <= 1000),
  -- Месяцы, когда объект принимает гостей.
  season_months smallint[] not null default '{1,2,3,4,5,6,7,8,9,10,11,12}'
    constraint hotels_season_check check (cardinality(season_months) between 1 and 12
      and season_months <@ '{1,2,3,4,5,6,7,8,9,10,11,12}'::smallint[]),
  status text not null default 'draft'
    constraint hotels_status_check check (status in ('draft', 'pending', 'published', 'rejected')),
  reject_reason text constraint hotels_reason_check check (char_length(reject_reason) <= 500),
  edited_after_review boolean not null default false,
  -- Показан на сайте: выключатель владельца, только у опубликованного.
  is_active boolean not null default false,
  is_sample boolean not null default false,
  sort_order integer not null default 0,
  rating_avg numeric(2, 1) not null default 0,
  rating_count integer not null default 0,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles (id) on delete set null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hotels_active_check check (not is_active or status = 'published'),
  constraint hotels_point_check check (
    (lat is null and lng is null) or (lat between -90 and 90 and lng between -180 and 180
      and lat is not null and lng is not null))
);
create index if not exists hotels_host_idx on public.hotels (host_id);
create index if not exists hotels_list_idx on public.hotels (region_id) where status = 'published' and is_active;
create index if not exists hotels_status_idx on public.hotels (status, updated_at);

create table if not exists public.hotel_units (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels (id) on delete cascade,
  kind text not null constraint hotel_units_kind_check check (kind = any (public._hotel_unit_kinds())),
  title text not null constraint hotel_units_title_check check (char_length(title) between 2 and 120),
  title_en text constraint hotel_units_title_en_check check (char_length(title_en) between 2 and 120),
  title_ky text constraint hotel_units_title_ky_check check (char_length(title_ky) between 2 and 120),
  description text constraint hotel_units_description_check check (char_length(description) <= 2000),
  description_en text constraint hotel_units_description_en_check check (char_length(description_en) <= 2000),
  description_ky text constraint hotel_units_description_ky_check check (char_length(description_ky) <= 2000),
  -- Сколько таких мест и сколько человек помещается в одно.
  quantity smallint not null constraint hotel_units_quantity_check check (quantity between 1 and 200),
  max_guests smallint not null constraint hotel_units_max_guests_check check (max_guests between 1 and 30),
  -- Цена ночи, сом: за место или с человека.
  price_basis text not null default 'unit'
    constraint hotel_units_basis_check check (price_basis in ('unit', 'person')),
  price integer not null constraint hotel_units_price_check check (price between 50 and 1000000),
  meals text not null default 'none'
    constraint hotel_units_meals_check check (meals in ('none', 'breakfast', 'half_board', 'full_board')),
  photos text[] not null default '{}' constraint hotel_units_photos_check check (cardinality(photos) <= 8),
  amenities text[] not null default '{}'
    constraint hotel_units_amenities_check check (amenities <@ public._hotel_unit_amenities()),
  min_nights smallint not null default 1 constraint hotel_units_min_nights_check check (min_nights between 1 and 30),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hotel_units_hotel_idx on public.hotel_units (hotel_id, sort_order);

-- Особая цена на период: starts_on и ends_on — ночи, обе включительно.
-- Периоды одного места не пересекаются (host_save_unit_price).
create table if not exists public.hotel_unit_prices (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.hotel_units (id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  price integer not null constraint hotel_unit_prices_price_check check (price between 50 and 1000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hotel_unit_prices_dates_check check (ends_on >= starts_on)
);
create index if not exists hotel_unit_prices_unit_idx on public.hotel_unit_prices (unit_id, starts_on);

-- Сколько мест владелец закрыл на ночь day.
create table if not exists public.hotel_unit_blocks (
  unit_id uuid not null references public.hotel_units (id) on delete cascade,
  day date not null,
  quantity smallint not null constraint hotel_unit_blocks_quantity_check check (quantity between 1 and 200),
  primary key (unit_id, day)
);

-- Объект и место с заявками не удаляются: ссылки без cascade.
create table if not exists public.hotel_requests (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels (id),
  unit_id uuid not null references public.hotel_units (id),
  user_id uuid references public.profiles (id) on delete set null,
  -- Как это называлось, как считалась цена и что входило, когда пришла заявка.
  hotel_title text not null,
  unit_title text not null,
  price_basis text not null constraint hotel_requests_basis_check check (price_basis in ('unit', 'person')),
  meals text not null constraint hotel_requests_meals_check check (meals in ('none', 'breakfast', 'half_board', 'full_board')),
  -- Ночи [check_in, check_out).
  check_in date not null,
  check_out date not null,
  nights smallint not null constraint hotel_requests_nights_check check (nights between 1 and 30),
  quantity smallint not null constraint hotel_requests_quantity_check check (quantity between 1 and 200),
  guests smallint not null constraint hotel_requests_guests_check check (guests between 1 and 6000),
  name text not null constraint hotel_requests_name_check check (char_length(name) <= 120),
  phone text not null constraint hotel_requests_phone_check check (char_length(phone) <= 40),
  comment text constraint hotel_requests_comment_check check (char_length(comment) <= 500),
  -- Цена каждой ночи за место или с человека; total — за всю поездку.
  night_prices integer[] not null,
  total bigint not null constraint hotel_requests_total_check check (total > 0),
  status text not null default 'new'
    constraint hotel_requests_status_check check (status in ('new', 'accepted', 'rejected', 'cancelled', 'expired')),
  cancelled_by text constraint hotel_requests_cancelled_by_check check (cancelled_by in ('host', 'guest')),
  host_message text constraint hotel_requests_message_check check (char_length(host_message) <= 500),
  status_at timestamptz,
  lang text not null default 'ru' constraint hotel_requests_lang_check check (lang in ('ru', 'en', 'ky')),
  created_at timestamptz not null default now(),
  constraint hotel_requests_dates_check check (check_out - check_in = nights and cardinality(night_prices) = nights)
);
create index if not exists hotel_requests_hotel_idx on public.hotel_requests (hotel_id, status, check_in);
create index if not exists hotel_requests_user_idx on public.hotel_requests (user_id, created_at desc);
create index if not exists hotel_requests_taken_idx on public.hotel_requests (unit_id, check_in) where status = 'accepted';
create index if not exists hotel_requests_unit_idx on public.hotel_requests (unit_id);
create index if not exists hotel_requests_open_idx on public.hotel_requests (check_in) where status = 'new';

create table if not exists public.hotel_reviews (
  id uuid primary key default gen_random_uuid(),
  -- Один отзыв на заявку.
  request_id uuid not null constraint hotel_reviews_request_key unique
    references public.hotel_requests (id) on delete cascade,
  hotel_id uuid not null references public.hotels (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  rating integer not null constraint hotel_reviews_rating_check check (rating between 1 and 5),
  text text constraint hotel_reviews_text_check check (char_length(text) between 20 and 2000),
  -- Ответ владельца: один раз.
  reply text constraint hotel_reviews_reply_check check (char_length(reply) between 1 and 1000),
  replied_at timestamptz,
  status text not null default 'published'
    constraint hotel_reviews_status_check check (status in ('published', 'hidden')),
  lang text not null default 'ru' constraint hotel_reviews_lang_check check (lang in ('ru', 'en', 'ky')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hotel_reviews_hotel_idx on public.hotel_reviews (hotel_id, created_at desc);
create index if not exists hotel_reviews_user_idx on public.hotel_reviews (user_id);

create table if not exists public.hotel_review_reports (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.hotel_reviews (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null
    constraint hotel_review_reports_reason_check check (reason in ('insult', 'spam', 'off_topic', 'other')),
  comment text constraint hotel_review_reports_comment_check check (char_length(comment) <= 1000),
  status text not null default 'new'
    constraint hotel_review_reports_status_check check (status in ('new', 'resolved', 'dismissed')),
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  constraint hotel_review_reports_once unique (review_id, reporter_id)
);
create index if not exists hotel_review_reports_status_idx on public.hotel_review_reports (status, created_at);

-- Только функции: ни гость, ни вошедший не читают и не пишут таблицы сами
-- (docs/dual-mode.md).
do $$
declare
  _t text;
begin
  foreach _t in array array['hotel_hosts', 'hotel_applications', 'hotels', 'hotel_units', 'hotel_unit_prices',
    'hotel_unit_blocks', 'hotel_requests', 'hotel_reviews', 'hotel_review_reports'] loop
    execute format('alter table public.%I enable row level security', _t);
    execute format('revoke all on public.%I from public, anon, authenticated', _t);
    execute format('grant all on public.%I to service_role', _t);
  end loop;
end
$$;

-- ====================================================================
-- Фото
-- ====================================================================
-- Путь файла по ссылке на него; всё, что не ссылка на файл бакета, — null.
create or replace function public.hotel_media_path(_url text)
returns text
language sql
immutable
set search_path = public
as $$
  select substring(_url from '^https?://[^/?#@\s]+/storage/v1/object/public/hotels/([^?#\s]+)(?:[?#]\S*)?$')
$$;

-- Файл бакета нужен объекту, месту или анкете: такой не удаляют.
create or replace function public.hotel_media_used(_path text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.hotels h, unnest(h.photos) p(url) where public.hotel_media_path(p.url) = _path
  ) or exists (
    select 1 from public.hotel_units u, unnest(u.photos) p(url) where public.hotel_media_path(p.url) = _path
  ) or exists (
    select 1 from public.hotel_applications a, unnest(a.photos) p(url) where public.hotel_media_path(p.url) = _path
  )
$$;

-- Загружает любой активный аккаунт, пока раздел ему открыт (анкета — до
-- одобрения), команда — всегда.
create or replace function public.hotel_media_upload_allowed()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and public.is_active_user(auth.uid())
    and (coalesce(public.is_moderator(), false) or public._hotels_on())
$$;

-- Каждое фото — уже стоит в этом объекте (_known) или загружено одним из
-- _owners, лежит в бакете, это картинка до 10 МБ.
create or replace function public._hotel_photos_check(_photos text[], _owners uuid[], _known text[])
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _url text;
  _path text;
  _meta jsonb;
begin
  foreach _url in array _photos loop
    if _url = any (coalesce(_known, '{}')) then
      continue;
    end if;
    _path := public.hotel_media_path(_url);
    if _path is null or not exists (
      select 1 from unnest(_owners) as o(uid)
      where o.uid is not null and _path like o.uid::text || '/%'
    ) then
      raise exception 'hotels_invalid_photo: Загрузите фото через эту страницу' using errcode = '22023', hint = 'hotels_invalid_photo';
    end if;
    select coalesce(o.metadata, '{}'::jsonb) into _meta
    from storage.objects o where o.bucket_id = 'hotels' and o.name = _path;
    if not found then
      raise exception 'hotels_invalid_photo: Файл не найден — загрузите фото ещё раз' using errcode = '22023', hint = 'hotels_invalid_photo';
    end if;
    if (_meta ->> 'mimetype' is not null and lower(_meta ->> 'mimetype') not in ('image/jpeg', 'image/png', 'image/webp'))
      or coalesce(nullif(_meta ->> 'size', '')::bigint, 0) > 10 * 1024 * 1024 then
      raise exception 'hotels_invalid_photo: Фото — только JPG, PNG или WebP, до 10 МБ' using errcode = '22023', hint = 'hotels_invalid_photo';
    end if;
  end loop;
end
$$;

-- Фото удалённого объекта или места, которые больше никому не нужны, — в
-- очередь storage_purge.
create or replace function public._hotel_photos_purge(_photos text[])
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.storage_purge (bucket, path)
  select distinct 'hotels', public.hotel_media_path(p.url) from unnest(_photos) p(url)
  where public.hotel_media_path(p.url) is not null and not public.hotel_media_used(public.hotel_media_path(p.url))
  on conflict (bucket, path) do nothing
$$;

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('hotels', 'hotels', true, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;
  end if;
end
$$;

drop policy if exists "hotels own insert" on storage.objects;
create policy "hotels own insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'hotels'
    and (storage.foldername(name))[1] = auth.uid()::text
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
    and (metadata is null or lower(metadata ->> 'mimetype') in ('image/jpeg', 'image/png', 'image/webp'))
    and public.hotel_media_upload_allowed()
  );

drop policy if exists "hotels read" on storage.objects;
create policy "hotels read" on storage.objects for select to authenticated
  using (
    bucket_id = 'hotels'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_moderator())
  );

drop policy if exists "hotels delete" on storage.objects;
create policy "hotels delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'hotels'
    and public.is_active_user(auth.uid())
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_moderator())
    and not public.hotel_media_used(name)
  );

-- ====================================================================
-- Общее: чтение форм
-- ====================================================================
-- Без пробелов по краям — любых: табуляции, переводы строк, неразрывный и
-- невидимые. Из одних пробелов — пусто (null).
create or replace function public._hotel_trim(_text text)
returns text
language sql
immutable
set search_path = public
as $$
  select nullif(btrim(_text, U&' \0009\000A\000B\000C\000D\0085\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A'
    || U&'\200B\200C\200D\200E\200F\2028\2029\202F\205F\2060\2800\3000\3164\FEFF'), '')
$$;

create or replace function public._hotel_text(_d jsonb, _key text)
returns text
language sql
immutable
set search_path = public
as $$
  select public._hotel_trim(_d ->> _key)
$$;

-- Целое в пределах или пусто: что не так, говорит тот, кто читает форму.
create or replace function public._hotel_int(_d jsonb, _key text, _min integer, _max integer)
returns integer
language sql
immutable
set search_path = public
as $$
  select case when (_d ->> _key) ~ '^[0-9]{1,7}$' then
    case when (_d ->> _key)::integer between _min and _max then (_d ->> _key)::integer end end
$$;

create or replace function public._hotel_uuid(_d jsonb, _key text)
returns uuid
language sql
immutable
set search_path = public
as $$
  select case when (_d ->> _key) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then (_d ->> _key)::uuid end
$$;

-- Регион из формы; нет такого — hotels_invalid_region.
create or replace function public._hotel_region(_d jsonb)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _id uuid := (select r.id from public.regions r where r.id = public._hotel_uuid(_d, 'region_id'));
begin
  if _id is null then
    raise exception 'hotels_invalid_region: Выберите регион' using errcode = '22023', hint = 'hotels_invalid_region';
  end if;
  return _id;
end
$$;

-- WhatsApp из формы цифрами; пусто или не номер — hotels_invalid_whatsapp.
create or replace function public._hotel_whatsapp(_d jsonb)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  _wa text := public.wa_digits(_d ->> 'whatsapp');
begin
  if _wa is null then
    raise exception 'hotels_invalid_whatsapp: WhatsApp — номер с кодом страны, например +996 555 123 456'
      using errcode = '22023', hint = 'hotels_invalid_whatsapp';
  end if;
  return _wa;
end
$$;

create or replace function public._hotel_region_name(_region uuid, _lang text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(nullif(r.names ->> public.shop_lang(_lang), ''),
    case when public.shop_lang(_lang) = 'en' then nullif(r.name_en, '') end, r.name_ru)
  from public.regions r where r.id = _region
$$;

-- ====================================================================
-- Общее: кто работает с объектом
-- ====================================================================
-- Владелец, за которого работает вошедший: сам или — только команда — тот,
-- кого назвали в p_host. Владельцу нужен открытый раздел (кроме _closed: свои
-- заявки он видит всегда), а для правок — и не выключенный командой кабинет;
-- для команды этого не проверяют.
create or replace function public._hotel_host_of(p_host uuid, _write boolean, _closed boolean default false)
returns public.hotel_hosts
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _staff boolean := coalesce(public.is_moderator(), false);
  _h public.hotel_hosts;
begin
  if not (_staff or _closed) then
    perform public._hotels_assert_on();
  end if;
  if p_host is not null then
    select * into _h from public.hotel_hosts s where s.id = p_host and (_staff or s.user_id = _uid);
    if not found then
      raise exception 'hotels_host_not_found: Владелец не найден' using errcode = 'P0002', hint = 'hotels_host_not_found';
    end if;
  else
    select * into _h from public.hotel_hosts s where s.user_id = _uid;
    if not found and _staff then
      raise exception 'hotels_host_required: Выберите владельца, за которого работаете'
        using errcode = '22023', hint = 'hotels_host_required';
    elsif not found then
      raise exception 'hotels_host_only: Сначала подайте анкету «Отельный бизнес» и дождитесь одобрения'
        using errcode = '42501', hint = 'hotels_host_only';
    end if;
  end if;
  if _write and not _staff and not _h.is_active then
    raise exception 'hotels_host_inactive: Ваш кабинет выключен. Напишите нам, чтобы включить его снова'
      using errcode = '42501', hint = 'hotels_host_inactive';
  end if;
  return _h;
end
$$;

-- Может ли вошедший работать с объектом владельца _host. Чужое для владельца
-- «не найдено» — об этом говорит тот, кто зовёт. _closed — можно и при
-- закрытом разделе.
create or replace function public._hotel_access(_host uuid, _write boolean, _closed boolean default false)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _active boolean;
begin
  if coalesce(public.is_moderator(), false) then
    return _host is not null;
  end if;
  if not _closed then
    perform public._hotels_assert_on();
  end if;
  select s.is_active into _active from public.hotel_hosts s where s.id = _host and s.user_id = _uid;
  if not found then
    return false;
  end if;
  if _write and not _active then
    raise exception 'hotels_host_inactive: Ваш кабинет выключен. Напишите нам, чтобы включить его снова'
      using errcode = '42501', hint = 'hotels_host_inactive';
  end if;
  return true;
end
$$;

-- Действие команды за владельца — в журнал; своё собственное — нет.
create or replace function public._hotel_log(_host uuid, _action text, _entity text, _id uuid, _old jsonb, _new jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  select public.log_admin_action(_action, _entity, _id, _old, _new)
  where (select s.user_id from public.hotel_hosts s where s.id = _host) is distinct from auth.uid()
$$;

-- ====================================================================
-- Общее: сообщения (очередь telegram_shop_notifications)
-- ====================================================================
-- Всем в команде с Telegram, кроме того, кто сделал это сам.
create or replace function public._hotel_staff_notify(_kind text, _key text, _data jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _staff uuid;
begin
  for _staff in
    select p.id from public.profiles p
    where (p.is_admin or p.is_moderator) and p.status = 'active' and p.id is distinct from auth.uid()
  loop
    perform public.shop_account_notify(_staff, _kind, _key || ':' || _staff, 'ru', _data);
  end loop;
end
$$;

-- Писать ли владельцу: Telegram подключён и аккаунт не заблокирован.
create or replace function public._hotel_host_reachable(s public.hotel_hosts)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.shop_chat_of(s.user_id) is not null and coalesce(public.is_active_user(s.user_id), false)
$$;

-- Ответит ли на новую заявку только команда: владелец о ней не узнал или его
-- кабинет выключен и принять он не может.
create or replace function public._hotel_needs_staff(s public.hotel_hosts)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not s.is_active or not public._hotel_host_reachable(s)
$$;

-- Владельцу, а если отвечать за него команде (_hotel_needs_staff) — и ей:
-- for_staff, имя и WhatsApp владельца. Письма владельцу пока нет (О6).
create or replace function public._hotel_host_notify(_host uuid, _kind text, _key text, _data jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _h public.hotel_hosts;
begin
  select * into _h from public.hotel_hosts s where s.id = _host;
  if public._hotel_host_reachable(_h) then
    perform public.shop_account_notify(_h.user_id, _kind, _key, 'ru', _data || jsonb_build_object('for_staff', false));
  end if;
  if public._hotel_needs_staff(_h) then
    perform public._hotel_staff_notify(_kind, _key, _data || jsonb_build_object('for_staff', true,
      'host_name', _h.name, 'host_whatsapp', _h.whatsapp));
  end if;
end
$$;

-- ====================================================================
-- Общее: места, цены и занятость
-- ====================================================================
-- На сайте: опубликован, не скрыт, владелец работает.
create or replace function public._hotel_visible(h public.hotels)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select h.status = 'published' and h.is_active
    and exists (select 1 from public.hotel_hosts s where s.id = h.host_id and s.is_active)
$$;

-- Три следующие функции — без security definer и set search_path: только такие
-- планировщик подставляет в запрос, а список с датами зовёт их для каждого
-- места. Зовут их лишь функции отсюда, права на них закрыты.
-- Сколько мест занято принятыми заявками в эту ночь.
create or replace function public._hotel_unit_booked(_unit uuid, _day date)
returns integer
language sql
stable
as $$
  select coalesce(sum(r.quantity), 0)::integer from public.hotel_requests r
  where r.unit_id = _unit and r.status = 'accepted' and r.check_in <= _day and r.check_out > _day
$$;

-- Ночи места с _from по _to включительно. Закрыто не больше, чем осталось
-- после принятых: количество могли уменьшить уже после того, как места закрыли.
create or replace function public._hotel_unit_days(_unit uuid, _from date, _to date)
returns table (day date, quantity integer, blocked integer, booked integer, free integer, price integer, in_season boolean)
language sql
stable
as $$
  select n.day, u.quantity::integer, k.blocked, b.booked, greatest(u.quantity - b.booked - k.blocked, 0),
    coalesce((select x.price from public.hotel_unit_prices x
      where x.unit_id = u.id and n.day between x.starts_on and x.ends_on limit 1), u.price),
    extract(month from n.day)::smallint = any (h.season_months)
  from public.hotel_units u
  join public.hotels h on h.id = u.hotel_id
  cross join lateral (select _from + i as day from generate_series(0, _to - _from) i) n
  cross join lateral (
    select coalesce(sum(r.quantity), 0)::integer as booked from public.hotel_requests r
    where r.unit_id = u.id and r.status = 'accepted' and r.check_in <= n.day and r.check_out > n.day) b
  cross join lateral (select least(greatest(u.quantity - b.booked, 0), coalesce((
    select x.quantity from public.hotel_unit_blocks x where x.unit_id = u.id and x.day = n.day), 0))::integer as blocked) k
  where u.id = _unit
  order by n.day
$$;

-- Ночи [_in, _out): сколько мест свободно во все эти ночи, цена каждой ночи и
-- их сумма — за одно место или одного человека.
create or replace function public._hotel_unit_stay(_unit uuid, _in date, _out date)
returns table (free integer, night_prices integer[], price bigint, in_season boolean)
language sql
stable
as $$
  select min(d.free), array_agg(d.price order by d.day), sum(d.price), bool_and(d.in_season)
  from public._hotel_unit_days(_unit, _in, _out - 1) d
$$;

-- Цена за _quantity мест или, если она с человека, за _guests человек.
create or replace function public._hotel_total(_basis text, _price bigint, _quantity integer, _guests integer)
returns bigint
language sql
immutable
set search_path = public
as $$
  select _price * case when _basis = 'person' then _guests else _quantity end
$$;

-- Ночи, на которые можно оставить заявку: заезд от завтра до года вперёд, 1–30 ночей.
create or replace function public._hotel_dates_ok(_in date, _out date)
returns boolean
language sql
stable
set search_path = public
as $$
  -- Прибавляют только к проверенной дате: «infinity» не вычитают, а за краем
  -- календаря — ошибка.
  select case when _in > public._hotel_today() and _in <= public._hotel_today() + 366
    then coalesce(_out > _in and _out <= _in + 30, false) else false end
$$;

-- Карточка объекта. Цена — самого дешёвого места: «от 300 сом с человека».
create or replace function public._hotel_card(h public.hotels, _lang text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', h.id,
    'slug', h.slug,
    'kind', h.kind,
    'title', public.shop_text(_lang, h.title, h.title_en, h.title_ky),
    'region_id', h.region_id,
    'region', public._hotel_region_name(h.region_id, _lang),
    'place', h.place,
    'photo', h.photos[1],
    'amenities', to_jsonb(h.amenities),
    'season_months', to_jsonb(h.season_months),
    'rating_avg', h.rating_avg,
    'rating_count', h.rating_count,
    'is_sample', h.is_sample,
    'price_from', u.price,
    'price_basis', u.price_basis,
    'unit_kinds', (select coalesce(jsonb_agg(distinct x.kind), '[]'::jsonb) from public.hotel_units x
      where x.hotel_id = h.id and x.is_active)
  )
  from (select 1) one
  left join lateral (
    select x.price, x.price_basis from public.hotel_units x
    where x.hotel_id = h.id and x.is_active order by x.price, x.sort_order, x.id limit 1
  ) u on true
$$;

-- ====================================================================
-- Анкета «Отельный бизнес» и владелец
-- ====================================================================
-- p: name, kind, region_id, place, about, whatsapp, photos (1–5), lang.
create or replace function public.submit_hotel_application(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _name text := coalesce(public._hotel_text(p, 'name'), '');
  _kind text := coalesce(public._hotel_text(p, 'kind'), '');
  _place text := coalesce(public._hotel_text(p, 'place'), '');
  _about text := coalesce(public._hotel_text(p, 'about'), '');
  _photos text[] := public.shop_text_list(p -> 'photos');
  _region uuid;
  _wa text;
  _id uuid;
begin
  perform public._hotels_assert_on();
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'hotels_invalid_data: Нет данных' using errcode = '22023', hint = 'hotels_invalid_data';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hotel-application:' || _uid, 0));
  if exists (select 1 from public.hotel_hosts s where s.user_id = _uid) then
    raise exception 'hotels_host_exists: У вас уже есть кабинет — добавляйте объекты' using errcode = '23505', hint = 'hotels_host_exists';
  end if;
  if exists (select 1 from public.hotel_applications a where a.user_id = _uid and a.status = 'new') then
    raise exception 'hotels_application_open: Ваша анкета уже на рассмотрении' using errcode = '23505', hint = 'hotels_application_open';
  end if;
  if (select count(*) from public.hotel_applications a
      where a.user_id = _uid and a.created_at > now() - interval '24 hours') >= 3 then
    raise exception 'hotels_rate_limited: Слишком много анкет за день. Попробуйте завтра' using errcode = '54000', hint = 'hotels_rate_limited';
  end if;

  if char_length(_name) not between 2 and 120 then
    raise exception 'hotels_invalid_name: Укажите название или своё имя, до 120 символов'
      using errcode = '22023', hint = 'hotels_invalid_name';
  end if;
  if not (_kind = any (public._hotel_kinds())) then
    raise exception 'hotels_invalid_kind: Выберите, что вы сдаёте' using errcode = '22023', hint = 'hotels_invalid_kind';
  end if;
  _region := public._hotel_region(p);
  if char_length(_place) not between 2 and 120 then
    raise exception 'hotels_invalid_place: Укажите город, село или урочище, до 120 символов'
      using errcode = '22023', hint = 'hotels_invalid_place';
  end if;
  if char_length(_about) not between 20 and 1000 then
    raise exception 'hotels_invalid_about: Расскажите о месте: от 20 до 1000 символов' using errcode = '22023', hint = 'hotels_invalid_about';
  end if;
  _wa := public._hotel_whatsapp(p);
  if cardinality(_photos) not between 1 and 5 then
    raise exception 'hotels_invalid_photos: Приложите от 1 до 5 фото места' using errcode = '22023', hint = 'hotels_invalid_photos';
  end if;
  perform public._hotel_photos_check(_photos, array[_uid], null);

  insert into public.hotel_applications (user_id, name, kind, region_id, place, about, whatsapp, photos, lang)
  values (_uid, _name, _kind, _region, _place, _about, _wa, _photos, public.shop_lang(p ->> 'lang'))
  returning id into _id;
  perform public._hotel_staff_notify('hotel_application_new', 'hotel_app:' || _id || ':new', jsonb_build_object(
    'application_id', _id, 'name', _name, 'kind', _kind, 'place', _place,
    'region', public._hotel_region_name(_region, 'ru'),
    'account', (select coalesce('@' || p.username, p.name) from public.profiles p where p.id = _uid)));
  return _id;
end
$$;

-- Состояние для страницы «Отельный бизнес», кабинета и профиля.
create or replace function public.my_hotel_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _h public.hotel_hosts;
  _a public.hotel_applications;
begin
  select * into _h from public.hotel_hosts s where s.user_id = _uid;
  select * into _a from public.hotel_applications a where a.user_id = _uid order by a.created_at desc limit 1;
  return jsonb_build_object(
    'open', public._hotels_on(),
    'is_host', _h.id is not null,
    'host', case when _h.id is not null then jsonb_build_object(
      'id', _h.id, 'name', _h.name, 'whatsapp', _h.whatsapp, 'region_id', _h.region_id, 'is_active', _h.is_active,
      'requests_new', (select count(*) from public.hotel_requests r join public.hotels h on h.id = r.hotel_id
        where h.host_id = _h.id and r.status = 'new')) end,
    'application', case when _a.id is not null then
      to_jsonb(_a) - 'user_id' - 'reviewed_by' - 'updated_at' end
  );
end
$$;

-- Имя, WhatsApp и регион владельца. Владелец меняет их сам.
create or replace function public.host_save_hotel_host(p jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _h public.hotel_hosts := public._hotel_host_of(null, true);
  _name text := coalesce(public._hotel_text(p, 'name'), '');
begin
  if char_length(_name) not between 2 and 120 then
    raise exception 'hotels_invalid_name: Укажите название или своё имя, до 120 символов'
      using errcode = '22023', hint = 'hotels_invalid_name';
  end if;
  update public.hotel_hosts
  set name = _name, whatsapp = public._hotel_whatsapp(p), region_id = public._hotel_region(p), updated_at = now()
  where id = _h.id;
end
$$;

create or replace function public.staff_hotel_applications(p_status text default null)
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
      'account', coalesce('@' || p.username, u.email::text),
      'region', public._hotel_region_name(a.region_id, 'ru'),
      'reviewer', (select r.name from public.profiles r where r.id = a.reviewed_by),
      'host_id', (select s.id from public.hotel_hosts s where s.user_id = a.user_id)
    ) order by a.created_at desc, a.id)
    from (
      select x.* from public.hotel_applications x
      where p_status is null or x.status = p_status
      order by x.created_at desc, x.id
      limit 300
    ) a
    join public.profiles p on p.id = a.user_id
    left join auth.users u on u.id = a.user_id
  ), '[]'::jsonb);
end
$$;

-- Одобрить анкету — завести владельца: с этого дня у человека есть кабинет.
create or replace function public.staff_review_hotel_application(p_id uuid, p_approve boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _a public.hotel_applications;
  _reason text := public._hotel_trim(p_reason);
  _status text := case when p_approve then 'approved' else 'rejected' end;
begin
  select * into _a from public.hotel_applications a where a.id = p_id for update;
  if not found then
    raise exception 'hotels_application_not_found: Анкета не найдена' using errcode = 'P0002', hint = 'hotels_application_not_found';
  end if;
  if _a.status <> 'new' or p_approve is null then
    raise exception 'hotels_application_transition: Анкета уже рассмотрена. Обновите страницу'
      using errcode = '22023', hint = 'hotels_application_transition';
  end if;
  if not p_approve and (_reason is null or char_length(_reason) > 500) then
    raise exception 'hotels_reason_required: Укажите причину, до 500 символов' using errcode = '22023', hint = 'hotels_reason_required';
  end if;
  if p_approve then
    if not public.is_active_user(_a.user_id) then
      raise exception 'hotels_account_not_found: Аккаунт заявителя заблокирован или удалён'
        using errcode = 'P0002', hint = 'hotels_account_not_found';
    end if;
    -- Команда могла завести владельца сама, пока анкета ждала.
    insert into public.hotel_hosts (user_id, name, whatsapp, region_id)
    values (_a.user_id, _a.name, _a.whatsapp, _a.region_id)
    on conflict (user_id) do nothing;
    _reason := null;
  end if;

  update public.hotel_applications
  set status = _status, reject_reason = _reason, reviewed_by = _uid, reviewed_at = now(), updated_at = now()
  where id = p_id;
  perform public.log_admin_action(
    case when p_approve then 'hotels.application.approve' else 'hotels.application.reject' end, 'hotel_application', p_id,
    jsonb_build_object('status', _a.status, 'name', _a.name, 'place', _a.place),
    jsonb_build_object('status', _status, 'reason', _reason));
  perform public.shop_account_notify(_a.user_id, 'hotel_application_result', 'hotel_app:' || p_id || ':' || _status, _a.lang,
    jsonb_build_object('application_id', p_id, 'name', _a.name, 'place', _a.place, 'approved', p_approve, 'reason', _reason));
end
$$;

-- Владельцы: поиск по имени, WhatsApp, никнейму и почте.
create or replace function public.staff_hotel_hosts(p_query text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _q text := lower(ltrim(coalesce(public._hotel_trim(p_query), ''), '@'));
  -- Номер, как его пишут: «+996 555 …», «0555 …» или часть цифр.
  _digits text := coalesce(public.wa_digits(_q),
    case when _q ~ '^[-+() 0-9]+$' then nullif(regexp_replace(_q, '[^0-9]', '', 'g'), '') end);
begin
  return coalesce((
    select jsonb_agg(x.j order by x.created_at desc, x.id)
    from (
      select s.created_at, s.id, to_jsonb(s) || jsonb_build_object(
        'account', coalesce('@' || p.username, u.email::text, p.name),
        'account_blocked', p.status = 'blocked',
        'has_telegram', public.shop_chat_of(s.user_id) is not null,
        'region', public._hotel_region_name(s.region_id, 'ru'),
        'hotels', (select count(*) from public.hotels h where h.host_id = s.id),
        'requests_new', (select count(*) from public.hotel_requests r join public.hotels h on h.id = r.hotel_id
          where h.host_id = s.id and r.status = 'new')) as j
      from public.hotel_hosts s
      left join public.profiles p on p.id = s.user_id
      left join auth.users u on u.id = s.user_id
      where _q = '' or position(_q in lower(concat_ws(' ', s.name, s.whatsapp, p.username, p.name, u.email::text))) > 0
        or position(_digits in s.whatsapp) > 0
      order by s.created_at desc, s.id
      limit 300
    ) x
  ), '[]'::jsonb);
end
$$;

-- Команда заводит владельца или правит его. p: id (пусто — новый), name,
-- whatsapp, region_id, account (@никнейм или почта; пустая строка — отвязать,
-- нет ключа — не трогать), is_active.
create or replace function public.staff_save_hotel_host(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _old public.hotel_hosts;
  _new public.hotel_hosts;
  _account text := public._hotel_text(p, 'account');
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'hotels_invalid_data: Нет данных' using errcode = '22023', hint = 'hotels_invalid_data';
  end if;
  if public._hotel_text(p, 'id') is not null then
    select * into _old from public.hotel_hosts s where s.id = public._hotel_uuid(p, 'id') for update;
    if not found then
      raise exception 'hotels_host_not_found: Владелец не найден' using errcode = 'P0002', hint = 'hotels_host_not_found';
    end if;
  end if;

  _new := _old;
  _new.name := coalesce(public._hotel_text(p, 'name'), '');
  if char_length(_new.name) not between 2 and 120 then
    raise exception 'hotels_invalid_name: Укажите название или имя, до 120 символов' using errcode = '22023', hint = 'hotels_invalid_name';
  end if;
  _new.whatsapp := public._hotel_whatsapp(p);
  _new.region_id := public._hotel_region(p);
  if jsonb_typeof(p -> 'is_active') = 'boolean' then
    _new.is_active := (p ->> 'is_active')::boolean;
  end if;
  _new.is_active := coalesce(_new.is_active, true);
  -- Включили вручную — больше не «выключен из-за блокировки».
  _new.blocked_off := coalesce(_new.blocked_off, false) and not _new.is_active;
  if _account is not null then
    select a.id into _new.user_id
    from public.profiles a join auth.users u on u.id = a.id
    where lower(u.email::text) = lower(_account) or lower(a.username) = lower(ltrim(_account, '@'))
    limit 1;
    -- Заблокированного не привязать заново, но правке прежнего владельца он не мешает.
    if not found or (_new.user_id is distinct from _old.user_id and not public.is_active_user(_new.user_id)) then
      raise exception 'hotels_account_not_found: Аккаунт не найден или заблокирован. Проверьте никнейм или почту'
        using errcode = 'P0002', hint = 'hotels_account_not_found';
    end if;
    if exists (select 1 from public.hotel_hosts s where s.user_id = _new.user_id and s.id is distinct from _old.id) then
      raise exception 'hotels_account_taken: У этого аккаунта уже есть кабинет' using errcode = '23505', hint = 'hotels_account_taken';
    end if;
  elsif p ? 'account' then
    _new.user_id := null;
  end if;

  if _old.id is null then
    insert into public.hotel_hosts (user_id, name, whatsapp, region_id, is_active)
    values (_new.user_id, _new.name, _new.whatsapp, _new.region_id, _new.is_active)
    returning * into _new;
    perform public.log_admin_action('hotels.host.create', 'hotel_host', _new.id, null, to_jsonb(_new));
  else
    update public.hotel_hosts
    set user_id = _new.user_id, name = _new.name, whatsapp = _new.whatsapp, region_id = _new.region_id,
        is_active = _new.is_active, blocked_off = _new.blocked_off, updated_at = now()
    where id = _old.id
    returning * into _new;
    perform public.log_admin_action('hotels.host.update', 'hotel_host', _new.id, to_jsonb(_old), to_jsonb(_new));
  end if;
  return _new.id;
end
$$;

-- ====================================================================
-- Объекты
-- ====================================================================
-- Читает и проверяет форму объекта. Фото — загрузки _owners или уже стоящие
-- в этом объекте (_known).
create or replace function public._hotel_parse(p jsonb, _owners uuid[], _known text[])
returns public.hotels
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _r public.hotels;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'hotels_invalid_data: Нет данных' using errcode = '22023', hint = 'hotels_invalid_data';
  end if;
  _r.kind := coalesce(public._hotel_text(p, 'kind'), '');
  if not (_r.kind = any (public._hotel_kinds())) then
    raise exception 'hotels_invalid_kind: Выберите вид объекта' using errcode = '22023', hint = 'hotels_invalid_kind';
  end if;
  _r.title := coalesce(public._hotel_text(p, 'title'), '');
  _r.title_en := public._hotel_text(p, 'title_en');
  _r.title_ky := public._hotel_text(p, 'title_ky');
  if char_length(_r.title) not between 3 and 120
    or char_length(coalesce(_r.title_en, 'xxx')) not between 3 and 120
    or char_length(coalesce(_r.title_ky, 'xxx')) not between 3 and 120 then
    raise exception 'hotels_invalid_title: Название — от 3 до 120 символов' using errcode = '22023', hint = 'hotels_invalid_title';
  end if;
  _r.description := coalesce(public._hotel_text(p, 'description'), '');
  _r.description_en := public._hotel_text(p, 'description_en');
  _r.description_ky := public._hotel_text(p, 'description_ky');
  if greatest(char_length(_r.description), char_length(_r.description_en), char_length(_r.description_ky)) > 5000 then
    raise exception 'hotels_invalid_description: Описание — до 5000 символов' using errcode = '22023', hint = 'hotels_invalid_description';
  end if;

  _r.region_id := public._hotel_region(p);
  if public._hotel_text(p, 'location_id') is not null then
    select l.id into _r.location_id from public.locations l
    where l.id = public._hotel_uuid(p, 'location_id') and l.region_id = _r.region_id;
    if not found then
      raise exception 'hotels_invalid_location: Место не из этого региона' using errcode = '22023', hint = 'hotels_invalid_location';
    end if;
  end if;
  _r.place := public._hotel_text(p, 'place');
  _r.address := public._hotel_text(p, 'address');
  _r.rules := public._hotel_text(p, 'rules');
  if char_length(_r.place) > 120 or char_length(_r.address) > 300 or char_length(_r.rules) > 1000 then
    raise exception 'hotels_invalid_text: Место — до 120 символов, адрес — до 300, правила — до 1000'
      using errcode = '22023', hint = 'hotels_invalid_text';
  end if;
  -- Точка на карте: обе координаты или ни одной.
  if public._hotel_text(p, 'lat') is not null or public._hotel_text(p, 'lng') is not null then
    if coalesce(p ->> 'lat', '') !~ '^-?[0-9]{1,2}(\.[0-9]{1,20})?$' or coalesce(p ->> 'lng', '') !~ '^-?[0-9]{1,3}(\.[0-9]{1,20})?$'
      or abs((p ->> 'lat')::numeric) > 90 or abs((p ->> 'lng')::numeric) > 180 then
      raise exception 'hotels_invalid_point: Поставьте точку на карте заново' using errcode = '22023', hint = 'hotels_invalid_point';
    end if;
    _r.lat := (p ->> 'lat')::numeric;
    _r.lng := (p ->> 'lng')::numeric;
  end if;
  if public._hotel_text(p, 'whatsapp') is not null then
    _r.whatsapp := public._hotel_whatsapp(p);
  end if;

  _r.photos := public.shop_text_list(p -> 'photos');
  if cardinality(_r.photos) > 20 then
    raise exception 'hotels_invalid_photos: Не больше 20 фото' using errcode = '22023', hint = 'hotels_invalid_photos';
  end if;
  perform public._hotel_photos_check(_r.photos, _owners, _known);
  _r.amenities := public.shop_text_list(p -> 'amenities');
  if not (_r.amenities <@ public._hotel_amenities()) then
    raise exception 'hotels_invalid_amenities: Неизвестное удобство' using errcode = '22023', hint = 'hotels_invalid_amenities';
  end if;
  begin
    _r.check_in_time := coalesce(public._hotel_text(p, 'check_in_time'), '14:00')::time;
    _r.check_out_time := coalesce(public._hotel_text(p, 'check_out_time'), '12:00')::time;
  exception when others then
    raise exception 'hotels_invalid_times: Время заезда и выезда — например, 14:00' using errcode = '22023', hint = 'hotels_invalid_times';
  end;
  _r.kids_ok := case when jsonb_typeof(p -> 'kids_ok') = 'boolean' then (p ->> 'kids_ok')::boolean else true end;
  _r.pets_ok := case when jsonb_typeof(p -> 'pets_ok') = 'boolean' then (p ->> 'pets_ok')::boolean else false end;
  begin
    select coalesce(array_agg(distinct m::smallint order by m::smallint), '{}') into _r.season_months
    from jsonb_array_elements_text(case when jsonb_typeof(p -> 'season_months') = 'array'
      then p -> 'season_months' else '[1,2,3,4,5,6,7,8,9,10,11,12]'::jsonb end) m;
  exception when others then
    _r.season_months := '{}';
  end;
  if cardinality(_r.season_months) = 0 or not (_r.season_months <@ '{1,2,3,4,5,6,7,8,9,10,11,12}'::smallint[]) then
    raise exception 'hotels_invalid_season: Отметьте месяцы, когда вы принимаете гостей'
      using errcode = '22023', hint = 'hotels_invalid_season';
  end if;
  return _r;
end
$$;

-- Все фото объекта и его мест: их можно переставлять, не загружая заново.
create or replace function public._hotel_photos_of(_hotel uuid)
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(x.url), '{}') from (
    select unnest(h.photos) as url from public.hotels h where h.id = _hotel
    union
    select unnest(u.photos) from public.hotel_units u where u.hotel_id = _hotel
  ) x
$$;

-- Новый объект (p_id пустой) — у p_host, если его называет команда, иначе у
-- вошедшего; или правка. Опубликованный остаётся на сайте; владелец поменял
-- тексты, фото, вид или место — объект снова попадает модератору
-- (edited_after_review). Возвращает {id, slug, status, edited_after_review}.
create or replace function public.host_save_hotel(p_id uuid, p jsonb, p_host uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _host public.hotel_hosts;
  _old public.hotels;
  _r public.hotels;
  _base text;
  _slug text;
  _n integer := 1;
begin
  if p_id is null then
    _host := public._hotel_host_of(p_host, true);
    _r := public._hotel_parse(p, array[_uid, _host.user_id], null);
    if (select count(*) from public.hotels h where h.host_id = _host.id) >= 20 then
      raise exception 'hotels_too_many: Не больше 20 объектов у одного владельца' using errcode = '54000', hint = 'hotels_too_many';
    end if;
    _base := coalesce(nullif(btrim(left(public.slugify(_r.title), 60), '-'), ''), 'hotel');
    -- Два объекта с одним названием сразу: адрес второго — следующий.
    perform pg_advisory_xact_lock(hashtextextended('hotel-slug:' || _base, 0));
    _slug := _base;
    while exists (select 1 from public.hotels h where h.slug = _slug) loop
      _n := _n + 1;
      _slug := _base || '-' || _n;
    end loop;
    insert into public.hotels (host_id, slug, kind, title, title_en, title_ky, description, description_en,
      description_ky, region_id, location_id, place, address, lat, lng, whatsapp, photos, amenities, check_in_time,
      check_out_time, kids_ok, pets_ok, rules, season_months)
    values (_host.id, _slug, _r.kind, _r.title, _r.title_en, _r.title_ky, _r.description, _r.description_en,
      _r.description_ky, _r.region_id, _r.location_id, _r.place, _r.address, _r.lat, _r.lng, _r.whatsapp, _r.photos,
      _r.amenities, _r.check_in_time, _r.check_out_time, _r.kids_ok, _r.pets_ok, _r.rules, _r.season_months)
    returning * into _r;
    perform public._hotel_log(_host.id, 'hotels.hotel.create', 'hotel', _r.id, null, to_jsonb(_r));
    return jsonb_build_object('id', _r.id, 'slug', _r.slug, 'status', _r.status, 'edited_after_review', false);
  end if;

  select * into _old from public.hotels h where h.id = p_id for update;
  if not public._hotel_access(_old.host_id, true) then
    raise exception 'hotels_not_found: Объект не найден' using errcode = 'P0002', hint = 'hotels_not_found';
  end if;
  _r := public._hotel_parse(p, array[_uid, (select s.user_id from public.hotel_hosts s where s.id = _old.host_id)],
    public._hotel_photos_of(p_id));
  update public.hotels
  set kind = _r.kind, title = _r.title, title_en = _r.title_en, title_ky = _r.title_ky,
      description = _r.description, description_en = _r.description_en, description_ky = _r.description_ky,
      region_id = _r.region_id, location_id = _r.location_id, place = _r.place, address = _r.address,
      lat = _r.lat, lng = _r.lng, whatsapp = _r.whatsapp, photos = _r.photos, amenities = _r.amenities,
      check_in_time = _r.check_in_time, check_out_time = _r.check_out_time, kids_ok = _r.kids_ok,
      pets_ok = _r.pets_ok, rules = _r.rules, season_months = _r.season_months,
      edited_after_review = edited_after_review or (status = 'published' and not coalesce(public.is_moderator(), false)
        and (_r.kind, _r.title, _r.title_en, _r.title_ky, _r.description, _r.description_en, _r.description_ky,
          _r.region_id, _r.location_id, _r.place, _r.rules, _r.photos)
        is distinct from (kind, title, title_en, title_ky, description, description_en, description_ky,
          region_id, location_id, place, rules, photos)),
      updated_at = now()
  where id = p_id
  returning * into _r;
  perform public._hotel_log(_r.host_id, 'hotels.hotel.update', 'hotel', p_id, to_jsonb(_old), to_jsonb(_r));
  return jsonb_build_object('id', _r.id, 'slug', _r.slug, 'status', _r.status,
    'edited_after_review', _r.edited_after_review);
end
$$;

-- Без чего объект не отправить на проверку и не опубликовать: 3 фото, описание
-- и включённое место.
create or replace function public._hotel_assert_ready(_h public.hotels)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if cardinality(_h.photos) < 3 then
    raise exception 'hotels_photos_required: Добавьте хотя бы 3 фото' using errcode = '22023', hint = 'hotels_photos_required';
  end if;
  if char_length(_h.description) < 50 then
    raise exception 'hotels_description_required: Расскажите об объекте подробнее: от 50 символов'
      using errcode = '22023', hint = 'hotels_description_required';
  end if;
  if not exists (select 1 from public.hotel_units u where u.hotel_id = _h.id and u.is_active) then
    raise exception 'hotels_units_required: Добавьте хотя бы один номер или место с ценой'
      using errcode = '22023', hint = 'hotels_units_required';
  end if;
end
$$;

-- Черновик или отклонённый — на проверку.
create or replace function public.host_submit_hotel(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _h public.hotels;
begin
  select * into _h from public.hotels h where h.id = p_id for update;
  if not public._hotel_access(_h.host_id, true) then
    raise exception 'hotels_not_found: Объект не найден' using errcode = 'P0002', hint = 'hotels_not_found';
  end if;
  if _h.status not in ('draft', 'rejected') then
    raise exception 'hotels_transition: Объект уже на проверке или опубликован. Обновите страницу'
      using errcode = '22023', hint = 'hotels_transition';
  end if;
  perform public._hotel_assert_ready(_h);
  update public.hotels set status = 'pending', submitted_at = now(), reject_reason = null, updated_at = now()
  where id = p_id;
  perform public._hotel_log(_h.host_id, 'hotels.hotel.submit', 'hotel', p_id,
    jsonb_build_object('status', _h.status), jsonb_build_object('status', 'pending'));
  perform public._hotel_staff_notify('hotel_submitted', 'hotel_sub:' || p_id || ':' || extract(epoch from clock_timestamp()),
    jsonb_build_object('hotel_id', p_id, 'hotel_title', _h.title, 'hotel_slug', _h.slug, 'kind', _h.kind,
      'region', public._hotel_region_name(_h.region_id, 'ru'),
      'host_name', (select s.name from public.hotel_hosts s where s.id = _h.host_id)));
end
$$;

-- Показать или скрыть опубликованный объект.
create or replace function public.host_set_hotel_active(p_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _h public.hotels;
  _active boolean := coalesce(p_active, false);
begin
  select * into _h from public.hotels h where h.id = p_id for update;
  if not public._hotel_access(_h.host_id, true) then
    raise exception 'hotels_not_found: Объект не найден' using errcode = 'P0002', hint = 'hotels_not_found';
  end if;
  if _active and _h.status <> 'published' then
    raise exception 'hotels_not_published: Показать можно опубликованный объект' using errcode = '22023', hint = 'hotels_not_published';
  end if;
  update public.hotels set is_active = _active, updated_at = now() where id = p_id;
  perform public._hotel_log(_h.host_id, 'hotels.hotel.active', 'hotel', p_id,
    jsonb_build_object('is_active', _h.is_active), jsonb_build_object('is_active', _active));
end
$$;

-- Удалить можно только объект без заявок; с заявками — скрыть.
create or replace function public.host_delete_hotel(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _h public.hotels;
  _photos text[];
begin
  select * into _h from public.hotels h where h.id = p_id for update;
  if not public._hotel_access(_h.host_id, true) then
    raise exception 'hotels_not_found: Объект не найден' using errcode = 'P0002', hint = 'hotels_not_found';
  end if;
  if exists (select 1 from public.hotel_requests r where r.hotel_id = p_id) then
    raise exception 'hotels_has_requests: У объекта есть заявки — его можно только скрыть'
      using errcode = '42501', hint = 'hotels_has_requests';
  end if;
  _photos := public._hotel_photos_of(p_id);
  delete from public.hotels where id = p_id;
  perform public._hotel_photos_purge(_photos);
  perform public._hotel_log(_h.host_id, 'hotels.hotel.delete', 'hotel', p_id, to_jsonb(_h), null);
end
$$;

-- «Объекты» кабинета, со счётчиком новых заявок.
create or replace function public.host_hotels(p_host uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _host public.hotel_hosts := public._hotel_host_of(p_host, false);
begin
  return coalesce((
    select jsonb_agg(public._hotel_card(h, 'ru') || jsonb_build_object(
      'status', h.status, 'is_active', h.is_active, 'reject_reason', h.reject_reason,
      'edited_after_review', h.edited_after_review, 'photos_count', cardinality(h.photos), 'updated_at', h.updated_at,
      'units', (select count(*) from public.hotel_units u where u.hotel_id = h.id),
      'requests_new', (select count(*) from public.hotel_requests r where r.hotel_id = h.id and r.status = 'new'),
      'has_requests', exists (select 1 from public.hotel_requests r where r.hotel_id = h.id))
      order by h.created_at desc, h.id)
    from public.hotels h where h.host_id = _host.id
  ), '[]'::jsonb);
end
$$;

-- Места объекта со всем, что нужно форме: особые цены, есть ли заявки.
create or replace function public._hotel_units_full(_hotel uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(u) || jsonb_build_object(
    'prices', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'starts_on', x.starts_on, 'ends_on', x.ends_on,
        'price', x.price) order by x.starts_on), '[]'::jsonb)
      from public.hotel_unit_prices x where x.unit_id = u.id and x.ends_on >= public._hotel_today()),
    'has_requests', exists (select 1 from public.hotel_requests r where r.unit_id = u.id))
    order by u.sort_order, u.created_at, u.id), '[]'::jsonb)
  from public.hotel_units u where u.hotel_id = _hotel
$$;

-- Объект для формы: все поля и места.
create or replace function public.host_hotel(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _h public.hotels;
begin
  select * into _h from public.hotels h where h.id = p_id;
  if not public._hotel_access(_h.host_id, false) then
    raise exception 'hotels_not_found: Объект не найден' using errcode = 'P0002', hint = 'hotels_not_found';
  end if;
  return to_jsonb(_h) - 'reviewed_by' || jsonb_build_object(
    'check_in_time', to_char(_h.check_in_time, 'HH24:MI'),
    'check_out_time', to_char(_h.check_out_time, 'HH24:MI'),
    'units', public._hotel_units_full(_h.id),
    'has_requests', exists (select 1 from public.hotel_requests r where r.hotel_id = _h.id));
end
$$;

-- ====================================================================
-- Места и цены
-- ====================================================================
create or replace function public._hotel_unit_parse(p jsonb, _owners uuid[], _known text[])
returns public.hotel_units
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _r public.hotel_units;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'hotels_invalid_data: Нет данных' using errcode = '22023', hint = 'hotels_invalid_data';
  end if;
  _r.kind := coalesce(public._hotel_text(p, 'kind'), '');
  if not (_r.kind = any (public._hotel_unit_kinds())) then
    raise exception 'hotels_invalid_unit_kind: Выберите, что сдаёте: номер, кровать, юрту, дом, палатку или место'
      using errcode = '22023', hint = 'hotels_invalid_unit_kind';
  end if;
  _r.title := coalesce(public._hotel_text(p, 'title'), '');
  _r.title_en := public._hotel_text(p, 'title_en');
  _r.title_ky := public._hotel_text(p, 'title_ky');
  if char_length(_r.title) not between 2 and 120 or char_length(coalesce(_r.title_en, 'xx')) not between 2 and 120
    or char_length(coalesce(_r.title_ky, 'xx')) not between 2 and 120 then
    raise exception 'hotels_invalid_title: Название — от 2 до 120 символов' using errcode = '22023', hint = 'hotels_invalid_title';
  end if;
  _r.description := public._hotel_text(p, 'description');
  _r.description_en := public._hotel_text(p, 'description_en');
  _r.description_ky := public._hotel_text(p, 'description_ky');
  if greatest(char_length(_r.description), char_length(_r.description_en), char_length(_r.description_ky)) > 2000 then
    raise exception 'hotels_invalid_description: Описание места — до 2000 символов' using errcode = '22023', hint = 'hotels_invalid_description';
  end if;
  _r.quantity := public._hotel_int(p, 'quantity', 1, 200);
  _r.max_guests := public._hotel_int(p, 'max_guests', 1, 30);
  _r.min_nights := public._hotel_int(jsonb_build_object('min_nights', 1) || p, 'min_nights', 1, 30);
  if _r.quantity is null or _r.max_guests is null or _r.min_nights is null then
    raise exception 'hotels_invalid_numbers: Мест — от 1 до 200, гостей в одном — от 1 до 30, минимум ночей — от 1 до 30'
      using errcode = '22023', hint = 'hotels_invalid_numbers';
  end if;
  _r.price := public._hotel_int(p, 'price', 50, 1000000);
  if _r.price is null then
    raise exception 'hotels_invalid_price: Цена за ночь — от 50 до 1 000 000 сом' using errcode = '22023', hint = 'hotels_invalid_price';
  end if;
  _r.price_basis := coalesce(public._hotel_text(p, 'price_basis'), 'unit');
  _r.meals := coalesce(public._hotel_text(p, 'meals'), 'none');
  if _r.price_basis not in ('unit', 'person') or _r.meals not in ('none', 'breakfast', 'half_board', 'full_board') then
    raise exception 'hotels_invalid_data: Выберите, за что цена и какое питание' using errcode = '22023', hint = 'hotels_invalid_data';
  end if;
  _r.photos := public.shop_text_list(p -> 'photos');
  if cardinality(_r.photos) > 8 then
    raise exception 'hotels_invalid_photos: Не больше 8 фото у одного места' using errcode = '22023', hint = 'hotels_invalid_photos';
  end if;
  perform public._hotel_photos_check(_r.photos, _owners, _known);
  _r.amenities := public.shop_text_list(p -> 'amenities');
  if not (_r.amenities <@ public._hotel_unit_amenities()) then
    raise exception 'hotels_invalid_amenities: Неизвестное удобство' using errcode = '22023', hint = 'hotels_invalid_amenities';
  end if;
  _r.is_active := case when jsonb_typeof(p -> 'is_active') = 'boolean' then (p ->> 'is_active')::boolean else true end;
  _r.sort_order := public._hotel_int(p, 'sort_order', 0, 10000);
  return _r;
end
$$;

-- Новое место объекта (p_id пустой) или правка. Количество нельзя опустить
-- ниже принятых заявок на любую ночь с сегодняшней. Цена, количество и
-- выключатель проверки не ждут; тексты и фото опубликованного — ждут, как у
-- объекта. Возвращает {id}.
create or replace function public.host_save_hotel_unit(p_hotel uuid, p_id uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _h public.hotels;
  _old public.hotel_units;
  _r public.hotel_units;
  _reviewable boolean;
begin
  select * into _h from public.hotels h
  where h.id = coalesce((select u.hotel_id from public.hotel_units u where u.id = p_id), p_hotel) for update;
  if not public._hotel_access(_h.host_id, true) then
    raise exception 'hotels_not_found: Объект не найден' using errcode = 'P0002', hint = 'hotels_not_found';
  end if;
  if p_id is not null then
    select * into _old from public.hotel_units u where u.id = p_id and u.hotel_id = _h.id for update;
    if not found then
      raise exception 'hotels_unit_not_found: Место не найдено' using errcode = 'P0002', hint = 'hotels_unit_not_found';
    end if;
  elsif (select count(*) from public.hotel_units u where u.hotel_id = _h.id) >= 50 then
    raise exception 'hotels_too_many: Не больше 50 видов мест в одном объекте' using errcode = '54000', hint = 'hotels_too_many';
  end if;
  _r := public._hotel_unit_parse(p, array[auth.uid(), (select s.user_id from public.hotel_hosts s where s.id = _h.host_id)],
    public._hotel_photos_of(_h.id));

  if p_id is null then
    insert into public.hotel_units (hotel_id, kind, title, title_en, title_ky, description, description_en,
      description_ky, quantity, max_guests, price_basis, price, meals, photos, amenities, min_nights, is_active, sort_order)
    values (_h.id, _r.kind, _r.title, _r.title_en, _r.title_ky, _r.description, _r.description_en, _r.description_ky,
      _r.quantity, _r.max_guests, _r.price_basis, _r.price, _r.meals, _r.photos, _r.amenities, _r.min_nights, _r.is_active,
      coalesce(_r.sort_order, (select coalesce(max(u.sort_order), 0) + 1 from public.hotel_units u where u.hotel_id = _h.id)))
    returning * into _r;
    _reviewable := true;
    perform public._hotel_log(_h.host_id, 'hotels.unit.create', 'hotel_unit', _r.id, null, to_jsonb(_r));
  else
    if _r.quantity < _old.quantity and exists (
      select 1 from public.hotel_requests r
      cross join lateral generate_series(0, r.nights - 1) i
      where r.unit_id = p_id and r.status = 'accepted' and r.check_in + i >= public._hotel_today()
        and public._hotel_unit_booked(p_id, r.check_in + i) > _r.quantity
    ) then
      raise exception 'hotels_units_taken: На эти места уже приняты заявки гостей — меньше сделать нельзя'
        using errcode = '23P01', hint = 'hotels_units_taken';
    end if;
    update public.hotel_units
    set kind = _r.kind, title = _r.title, title_en = _r.title_en, title_ky = _r.title_ky, description = _r.description,
        description_en = _r.description_en, description_ky = _r.description_ky, quantity = _r.quantity,
        max_guests = _r.max_guests, price_basis = _r.price_basis, price = _r.price, meals = _r.meals, photos = _r.photos,
        amenities = _r.amenities, min_nights = _r.min_nights, is_active = _r.is_active,
        sort_order = coalesce(_r.sort_order, sort_order), updated_at = now()
    where id = p_id
    returning * into _r;
    _reviewable := (_r.kind, _r.title, _r.title_en, _r.title_ky, _r.description, _r.description_en, _r.description_ky, _r.photos)
      is distinct from (_old.kind, _old.title, _old.title_en, _old.title_ky, _old.description, _old.description_en,
        _old.description_ky, _old.photos);
    perform public._hotel_log(_h.host_id, 'hotels.unit.update', 'hotel_unit', p_id, to_jsonb(_old), to_jsonb(_r));
  end if;
  if _reviewable then
    update public.hotels
    set updated_at = now(),
        edited_after_review = edited_after_review or (status = 'published' and not coalesce(public.is_moderator(), false))
    where id = _h.id;
  end if;
  return jsonb_build_object('id', _r.id);
end
$$;

create or replace function public.host_delete_hotel_unit(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _h public.hotels;
  _u public.hotel_units;
begin
  select * into _h from public.hotels h
  where h.id = (select u.hotel_id from public.hotel_units u where u.id = p_id) for update;
  if not public._hotel_access(_h.host_id, true) then
    raise exception 'hotels_unit_not_found: Место не найдено' using errcode = 'P0002', hint = 'hotels_unit_not_found';
  end if;
  select * into _u from public.hotel_units u where u.id = p_id for update;
  if exists (select 1 from public.hotel_requests r where r.unit_id = p_id) then
    raise exception 'hotels_has_requests: На это место есть заявки — его можно только выключить'
      using errcode = '42501', hint = 'hotels_has_requests';
  end if;
  delete from public.hotel_units where id = p_id;
  -- Модератор, который смотрит объект сейчас, увидит hotels_changed.
  update public.hotels set updated_at = now() where id = _h.id;
  perform public._hotel_photos_purge(_u.photos);
  perform public._hotel_log(_h.host_id, 'hotels.unit.delete', 'hotel_unit', p_id, to_jsonb(_u), null);
end
$$;

-- Место для цен и календаря: заблокировано и проверено, чьё оно.
create or replace function public._hotel_unit_lock(_unit uuid)
returns public.hotel_units
language plpgsql
security definer
set search_path = public
as $$
declare
  _u public.hotel_units;
begin
  select * into _u from public.hotel_units u where u.id = _unit for update;
  if not public._hotel_access((select h.host_id from public.hotels h where h.id = _u.hotel_id), true) then
    raise exception 'hotels_unit_not_found: Место не найдено' using errcode = 'P0002', hint = 'hotels_unit_not_found';
  end if;
  return _u;
end
$$;

-- Особая цена с ночи p_from по ночь p_to включительно: новая (p_id пустой)
-- или правка. Возвращает её id.
create or replace function public.host_save_unit_price(p_unit uuid, p_id uuid, p_from date, p_to date, p_price integer)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _u public.hotel_units := public._hotel_unit_lock(p_unit);
  _host uuid := (select h.host_id from public.hotels h where h.id = _u.hotel_id);
  _today date := public._hotel_today();
  _old public.hotel_unit_prices;
  _new public.hotel_unit_prices;
begin
  if p_id is not null then
    select * into _old from public.hotel_unit_prices x where x.id = p_id and x.unit_id = p_unit;
    if not found then
      raise exception 'hotels_price_not_found: Эту цену уже удалили. Обновите страницу' using errcode = 'P0002', hint = 'hotels_price_not_found';
    end if;
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to < _today or p_to > _today + 800 or p_from < _today - 366 then
    raise exception 'hotels_invalid_dates: Выберите первую и последнюю ночь, не дальше двух лет'
      using errcode = '22023', hint = 'hotels_invalid_dates';
  end if;
  if p_price is null or p_price not between 50 and 1000000 then
    raise exception 'hotels_invalid_price: Цена за ночь — от 50 до 1 000 000 сом' using errcode = '22023', hint = 'hotels_invalid_price';
  end if;
  if exists (select 1 from public.hotel_unit_prices x
    where x.unit_id = p_unit and x.id is distinct from p_id and x.starts_on <= p_to and x.ends_on >= p_from) then
    raise exception 'hotels_price_overlap: На часть этих ночей цена уже задана — поправьте прежний период'
      using errcode = '23P01', hint = 'hotels_price_overlap';
  end if;
  if p_id is null then
    if (select count(*) from public.hotel_unit_prices x where x.unit_id = p_unit and x.ends_on >= _today) >= 60 then
      raise exception 'hotels_too_many: Не больше 60 особых цен у одного места' using errcode = '54000', hint = 'hotels_too_many';
    end if;
    insert into public.hotel_unit_prices (unit_id, starts_on, ends_on, price)
    values (p_unit, p_from, p_to, p_price) returning * into _new;
  else
    update public.hotel_unit_prices set starts_on = p_from, ends_on = p_to, price = p_price, updated_at = now()
    where id = p_id returning * into _new;
  end if;
  perform public._hotel_log(_host, 'hotels.price.save', 'hotel_unit', p_unit,
    case when p_id is not null then to_jsonb(_old) end, to_jsonb(_new));
  return _new.id;
end
$$;

create or replace function public.host_delete_unit_price(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _u public.hotel_units := public._hotel_unit_lock((select x.unit_id from public.hotel_unit_prices x where x.id = p_id));
  _old public.hotel_unit_prices;
begin
  delete from public.hotel_unit_prices where id = p_id returning * into _old;
  perform public._hotel_log((select h.host_id from public.hotels h where h.id = _u.hotel_id), 'hotels.price.delete',
    'hotel_unit', _u.id, to_jsonb(_old), null);
end
$$;

-- ====================================================================
-- Календарь
-- ====================================================================
create or replace function public._hotel_calendar_range(_from date, _to date)
returns void
language plpgsql
immutable
set search_path = public
as $$
begin
  if not coalesce((case when isfinite(_from) and isfinite(_to) then _to >= _from and _to - _from < 100 end), false) then
    raise exception 'hotels_invalid_dates: Календарь — от одного до 100 дней' using errcode = '22023', hint = 'hotels_invalid_dates';
  end if;
end
$$;

-- Календарь владельца, и у черновика: [{day, quantity, blocked, booked, free,
-- price, in_season}]. Вне сезона гость ночь не займёт, сколько бы ни было свободно.
create or replace function public.host_unit_calendar(p_unit uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public._hotel_access((select h.host_id from public.hotel_units u join public.hotels h on h.id = u.hotel_id
      where u.id = p_unit), false) then
    raise exception 'hotels_unit_not_found: Место не найдено' using errcode = 'P0002', hint = 'hotels_unit_not_found';
  end if;
  perform public._hotel_calendar_range(p_from, p_to);
  return (select jsonb_agg(to_jsonb(d) order by d.day) from public._hotel_unit_days(p_unit, p_from, p_to) d);
end
$$;

-- Сколько мест закрыто в эти ночи всего (не «ещё столько же»); 0 открывает все.
create or replace function public.host_set_unit_blocks(p_unit uuid, p_days date[], p_quantity integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _u public.hotel_units := public._hotel_unit_lock(p_unit);
  _today date := public._hotel_today();
begin
  if p_days is null or cardinality(p_days) not between 1 and 400
    or exists (select 1 from unnest(p_days) d where d is null or d < _today or d > _today + 400) then
    raise exception 'hotels_invalid_days: Выберите ночи от сегодняшней на год вперёд' using errcode = '22023', hint = 'hotels_invalid_days';
  end if;
  if p_quantity is null or p_quantity not between 0 and _u.quantity then
    raise exception 'hotels_invalid_quantity: Закрыть можно от 0 до % мест', _u.quantity
      using errcode = '22023', hint = 'hotels_invalid_quantity';
  end if;
  if p_quantity > 0 and exists (
    select 1 from unnest(p_days) d where p_quantity > _u.quantity - public._hotel_unit_booked(p_unit, d)) then
    raise exception 'hotels_units_taken: В эти ночи столько мест не закрыть: на них уже приняты заявки гостей'
      using errcode = '23P01', hint = 'hotels_units_taken';
  end if;
  if p_quantity = 0 then
    delete from public.hotel_unit_blocks b where b.unit_id = p_unit and b.day = any (p_days);
  else
    insert into public.hotel_unit_blocks (unit_id, day, quantity)
    select distinct p_unit, d, p_quantity from unnest(p_days) d
    on conflict (unit_id, day) do update set quantity = excluded.quantity;
  end if;
  perform public._hotel_log((select h.host_id from public.hotels h where h.id = _u.hotel_id), 'hotels.blocks.set',
    'hotel_unit', p_unit, null, jsonb_build_object('days', to_jsonb(p_days), 'quantity', p_quantity));
end
$$;

-- ====================================================================
-- Модерация объектов
-- ====================================================================
-- p_status: 'pending' — на проверке и правки опубликованных; иначе этот статус;
-- пусто — все.
create or replace function public.staff_hotels(p_status text default 'pending')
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
    select jsonb_agg(to_jsonb(h) - 'reviewed_by' || jsonb_build_object(
      'region', public._hotel_region_name(h.region_id, 'ru'),
      'check_in_time', to_char(h.check_in_time, 'HH24:MI'),
      'check_out_time', to_char(h.check_out_time, 'HH24:MI'),
      'units', public._hotel_units_full(h.id),
      'host', jsonb_build_object('id', s.id, 'name', s.name, 'whatsapp', s.whatsapp, 'is_active', s.is_active,
        'account', coalesce('@' || p.username, p.name)),
      'reviewer', (select r.name from public.profiles r where r.id = h.reviewed_by),
      'requests', (select count(*) from public.hotel_requests q where q.hotel_id = h.id))
      order by h.submitted_at nulls last, h.updated_at, h.id)
    from (
      select x.* from public.hotels x
      where p_status is null
        or (p_status = 'pending' and (x.status = 'pending' or (x.status = 'published' and x.edited_after_review)))
        or (p_status <> 'pending' and x.status = p_status)
      order by x.updated_at desc
      limit 300
    ) h
    join public.hotel_hosts s on s.id = h.host_id
    left join public.profiles p on p.id = s.user_id
  ), '[]'::jsonb);
end
$$;

-- Решение по объекту на проверке, по правкам опубликованного или снятие с
-- сайта. p_updated_at — каким объект видел модератор: владелец успел
-- поправить — hotels_changed.
create or replace function public.staff_review_hotel(p_id uuid, p_approve boolean, p_reason text default null,
  p_updated_at timestamptz default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _h public.hotels;
  _reason text := public._hotel_trim(p_reason);
  _edit boolean;
begin
  select * into _h from public.hotels h where h.id = p_id for update;
  if not found then
    raise exception 'hotels_not_found: Объект не найден' using errcode = 'P0002', hint = 'hotels_not_found';
  end if;
  if p_updated_at is not null and _h.updated_at <> p_updated_at then
    raise exception 'hotels_changed: Владелец изменил объект, пока вы смотрели. Обновите страницу'
      using errcode = '22023', hint = 'hotels_changed';
  end if;
  _edit := _h.status = 'published';
  if p_approve is null or (p_approve and not (_h.status = 'pending' or (_edit and _h.edited_after_review)))
    or (not p_approve and _h.status not in ('pending', 'published')) then
    raise exception 'hotels_transition: Объект уже рассмотрен. Обновите страницу' using errcode = '22023', hint = 'hotels_transition';
  end if;
  if p_approve then
    -- Пока объект ждал проверки, владелец мог убрать фото или место.
    if not _edit then
      perform public._hotel_assert_ready(_h);
    end if;
    _reason := null;
    update public.hotels
    set status = 'published', is_active = case when _edit then is_active else true end,
        published_at = coalesce(published_at, now()), edited_after_review = false, reject_reason = null,
        reviewed_by = _uid, reviewed_at = now(), updated_at = now()
    where id = p_id;
  else
    if _reason is null or char_length(_reason) > 500 then
      raise exception 'hotels_reason_required: Укажите причину, до 500 символов' using errcode = '22023', hint = 'hotels_reason_required';
    end if;
    update public.hotels
    set status = 'rejected', is_active = false, edited_after_review = false, reject_reason = _reason,
        reviewed_by = _uid, reviewed_at = now(), updated_at = now()
    where id = p_id;
  end if;
  perform public.log_admin_action(
    case when p_approve then 'hotels.hotel.approve' else 'hotels.hotel.reject' end, 'hotel', p_id,
    jsonb_build_object('status', _h.status, 'edited_after_review', _h.edited_after_review),
    jsonb_build_object('status', case when p_approve then 'published' else 'rejected' end, 'reason', _reason));
  perform public.shop_account_notify((select s.user_id from public.hotel_hosts s where s.id = _h.host_id), 'hotel_reviewed',
    'hotel_rev:' || p_id || ':' || extract(epoch from clock_timestamp()), 'ru',
    jsonb_build_object('hotel_id', p_id, 'hotel_title', _h.title, 'hotel_slug', _h.slug, 'approved', p_approve,
      'edit', _edit, 'reason', _reason));
end
$$;

-- ====================================================================
-- Для всех: список, страница объекта, календарь места
-- ====================================================================
-- С датами — только объекты, где одно из мест свободно во все эти ночи на
-- столько гостей, и offer: сколько мест взять и цена за всю поездку. Без дат —
-- «от» за ночь. p_max_price — цена ночи на p_guests гостей (без них — за одно
-- место или одного человека); с датами — средняя за эти ночи.
-- Даты, на которые заявку не оставить (прошли, больше 30 ночей), не считаются:
-- старая ссылка открывает обычный список. Какие учтены — в dates.
create or replace function public.get_hotels(p_lang text default 'ru', p_region uuid default null, p_kind text default null,
  p_guests integer default null, p_max_price integer default null, p_check_in date default null,
  p_check_out date default null, p_limit integer default 24, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _lang text := public.shop_lang(p_lang);
  _dates boolean := public._hotel_dates_ok(p_check_in, p_check_out);
  -- Неучтённых дат дальше нет: по ним ничего не считают.
  _in date := case when _dates then p_check_in end;
  _out date := case when _dates then p_check_out end;
  _nights integer := _out - _in;
  _guests integer := greatest(coalesce(p_guests, 1), 1);
begin
  if not public._hotels_on() then
    return jsonb_build_object('open', false, 'total', 0, 'items', '[]'::jsonb, 'dates', null);
  end if;
  return (
    with fits as (
      select h.id as hotel_id, u.id as unit_id, u.price_basis, u.price, q.need,
        case when _dates then public._hotel_total(u.price_basis, s.price, q.need, _guests) end as stay,
        public._hotel_total(u.price_basis, u.price, q.need, _guests) as night
      from public.hotels h
      join public.hotel_units u on u.hotel_id = h.id and u.is_active
      cross join lateral (select ceil(_guests::numeric / u.max_guests)::integer as need) q
      left join lateral public._hotel_unit_stay(u.id, _in, _out) s on _dates
      where public._hotel_visible(h)
        and (p_region is null or h.region_id = p_region)
        and (p_kind is null or h.kind = p_kind)
        and q.need <= u.quantity
        and (not _dates or (s.free >= q.need and s.in_season and _nights >= u.min_nights))
    ), best as (
      select distinct on (f.hotel_id) f.* from fits f
      where p_max_price is null or coalesce(f.stay, f.night * coalesce(_nights, 1)) <= p_max_price::bigint * coalesce(_nights, 1)
      order by f.hotel_id, coalesce(f.stay, f.night), f.unit_id
    ), page as (
      select b.*, row_number() over (
        order by h.is_sample, h.sort_order, h.rating_avg desc, h.published_at desc nulls last, h.id) as n
      from best b join public.hotels h on h.id = b.hotel_id
      order by n
      limit least(greatest(coalesce(p_limit, 24), 1), 60) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'open', true,
      'total', (select count(*) from best),
      'dates', case when _dates then
        jsonb_build_object('check_in', _in, 'check_out', _out, 'nights', _nights) end,
      'items', coalesce((
        select jsonb_agg(public._hotel_card(h, _lang) || jsonb_build_object(
          'price_from', p.price, 'price_basis', p.price_basis,
          'offer', case when _dates then jsonb_build_object('unit_id', u.id, 'unit_kind', u.kind,
            'unit_title', public.shop_text(_lang, u.title, u.title_en, u.title_ky), 'quantity', p.need,
            'guests', _guests, 'total', p.stay) end) order by p.n)
        from page p
        join public.hotels h on h.id = p.hotel_id
        join public.hotel_units u on u.id = p.unit_id), '[]'::jsonb))
  );
end
$$;

-- Страница объекта: на сайте — всем; владельцу (раздел ему открыт) и команде —
-- и не опубликованный (preview). Адреса, WhatsApp и точной точки здесь нет ни
-- для кого: point — место из справочника или координаты с двумя знаками.
-- С датами у каждого места — сколько свободно и цена за все эти ночи.
create or replace function public.get_hotel(p_slug text, p_lang text default 'ru', p_check_in date default null,
  p_check_out date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _lang text := public.shop_lang(p_lang);
  _dates boolean := public._hotel_dates_ok(p_check_in, p_check_out);
  _in date := case when _dates then p_check_in end;
  _out date := case when _dates then p_check_out end;
  _nights integer := _out - _in;
  _h public.hotels;
  _host public.hotel_hosts;
  _own boolean;
  _visible boolean;
  _staff boolean := coalesce(public.is_moderator(), false);
begin
  select * into _h from public.hotels h where h.slug = btrim(coalesce(p_slug, ''));
  if not found then
    return null;
  end if;
  select * into _host from public.hotel_hosts s where s.id = _h.host_id;
  _own := coalesce(_host.user_id = auth.uid(), false);
  _visible := public._hotels_on() and public._hotel_visible(_h);
  if not (_visible or _staff or (_own and public._hotels_on())) then
    return null;
  end if;
  return public._hotel_card(_h, _lang) || jsonb_build_object(
    'preview', not _visible,
    'status', case when _own or _staff then _h.status end,
    'own', _own,
    'description', public.shop_text(_lang, _h.description, _h.description_en, _h.description_ky),
    'photos', to_jsonb(_h.photos),
    'location', (select jsonb_build_object('id', l.id, 'name',
        coalesce(nullif(l.names ->> _lang, ''), case when _lang = 'en' then nullif(l.name_en, '') end, l.name_ru),
        'altitude', l.altitude)
      from public.locations l where l.id = _h.location_id),
    'point', coalesce(
      (select jsonb_build_object('lat', l.lat, 'lng', l.lng) from public.locations l
        where l.id = _h.location_id and l.lat is not null and l.lng is not null),
      case when _h.lat is not null then jsonb_build_object('lat', round(_h.lat, 2), 'lng', round(_h.lng, 2)) end),
    'check_in_time', to_char(_h.check_in_time, 'HH24:MI'),
    'check_out_time', to_char(_h.check_out_time, 'HH24:MI'),
    'kids_ok', _h.kids_ok,
    'pets_ok', _h.pets_ok,
    'rules', _h.rules,
    'host', jsonb_build_object('name', _host.name),
    'dates', case when _dates then
      jsonb_build_object('check_in', _in, 'check_out', _out, 'nights', _nights) end,
    'units', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', u.id, 'kind', u.kind,
          'title', public.shop_text(_lang, u.title, u.title_en, u.title_ky),
          'description', public.shop_text(_lang, u.description, u.description_en, u.description_ky),
          'quantity', u.quantity, 'max_guests', u.max_guests, 'price_basis', u.price_basis, 'price', u.price,
          'meals', u.meals, 'photos', to_jsonb(u.photos), 'amenities', to_jsonb(u.amenities), 'min_nights', u.min_nights)
        || case when _dates then jsonb_build_object(
          -- Свободно на все эти ночи; 0 — и когда вне сезона или ночей меньше минимума.
          'free', case when s.in_season and _nights >= u.min_nights then s.free else 0 end,
          'night_prices', to_jsonb(s.night_prices),
          'stay_price', s.price) else '{}'::jsonb end
        order by u.sort_order, u.created_at, u.id)
      from public.hotel_units u
      left join lateral public._hotel_unit_stay(u.id, _in, _out) s on _dates
      where u.hotel_id = _h.id and u.is_active
    ), '[]'::jsonb),
    'reviews', coalesce((
      select jsonb_agg(jsonb_build_object('id', v.id, 'rating', v.rating, 'text', v.text, 'reply', v.reply,
          'replied_at', v.replied_at, 'created_at', v.created_at,
          'author', coalesce(nullif(split_part(btrim(p.name), ' ', 1), ''), 'Гость'),
          'unit_title', r.unit_title, 'nights', r.nights, 'stay_month', to_char(r.check_in, 'YYYY-MM'))
        order by v.created_at desc)
      from (select * from public.hotel_reviews x where x.hotel_id = _h.id and x.status = 'published'
            order by x.created_at desc limit 50) v
      join public.hotel_requests r on r.id = v.request_id
      left join public.profiles p on p.id = v.user_id
    ), '[]'::jsonb)
  );
end
$$;

-- Календарь места для гостя: [{day, free, price}] с сегодняшней ночи; вне
-- сезона свободно 0. Объекта нет на сайте — пусто (владельцу и команде — нет).
create or replace function public.hotel_unit_calendar(p_unit uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _h public.hotels;
begin
  perform public._hotel_calendar_range(p_from, p_to);
  select h.* into _h from public.hotels h join public.hotel_units u on u.hotel_id = h.id
  where u.id = p_unit and u.is_active;
  if not found or not (coalesce(public.is_moderator(), false) or (public._hotels_on() and (public._hotel_visible(_h)
      or exists (select 1 from public.hotel_hosts s where s.id = _h.host_id and s.user_id = auth.uid())))) then
    return '[]'::jsonb;
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'free', case when d.in_season then d.free else 0 end,
      'price', d.price) order by d.day), '[]'::jsonb)
    from public._hotel_unit_days(p_unit, greatest(p_from, public._hotel_today()), p_to) d
  );
end
$$;

-- ====================================================================
-- Заявки гостей
-- ====================================================================
-- Что говорят о заявке все сообщения о ней.
create or replace function public._hotel_request_data(r public.hotel_requests, _lang text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('request_id', r.id, 'hotel_title', public.shop_text(_lang, h.title, h.title_en, h.title_ky),
    'hotel_slug', h.slug, 'unit_title', public.shop_text(_lang, u.title, u.title_en, u.title_ky),
    'check_in', r.check_in, 'check_out', r.check_out, 'nights', r.nights, 'quantity', r.quantity, 'guests', r.guests,
    'total', r.total)
  from public.hotels h, public.hotel_units u where h.id = r.hotel_id and u.id = r.unit_id
$$;

-- p_total — сумма, которую видел гость: цена поменялась — hotels_price_changed,
-- новая сумма в details.
create or replace function public.submit_hotel_request(p_unit uuid, p_check_in date, p_check_out date, p_quantity integer,
  p_guests integer, p_total bigint, p_name text, p_phone text, p_comment text default null, p_lang text default 'ru')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _h public.hotels;
  _u public.hotel_units;
  _stay record;
  _r public.hotel_requests;
  _name text := coalesce(public._hotel_trim(p_name), '');
  _phone text := coalesce(public._hotel_trim(p_phone), '');
  _comment text := public._hotel_trim(p_comment);
  _today date := public._hotel_today();
  _total bigint;
begin
  perform public._hotels_assert_on();
  if not exists (select 1 from auth.users u where u.id = _uid and u.email_confirmed_at is not null) then
    raise exception 'email_not_confirmed: Сначала подтвердите email' using errcode = '42501', hint = 'email_not_confirmed';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hotel-request:' || _uid, 0));
  -- Пока заявка пишется, объект и место не удалят и цену не поменяют.
  select * into _h from public.hotels h
  where h.id = (select u.hotel_id from public.hotel_units u where u.id = p_unit) for share;
  select * into _u from public.hotel_units u where u.id = p_unit for share;
  if _h.id is null or _u.id is null or not _u.is_active or not public._hotel_visible(_h) then
    raise exception 'hotels_unavailable: Это место сейчас не принимает заявки' using errcode = 'P0002', hint = 'hotels_unavailable';
  end if;
  if exists (select 1 from public.hotel_hosts s where s.id = _h.host_id and s.user_id = _uid) then
    raise exception 'hotels_own_hotel: Нельзя оставить заявку на своё жильё' using errcode = '42501', hint = 'hotels_own_hotel';
  end if;
  if _h.is_sample then
    raise exception 'hotels_sample: Это пример — заявку на него оставить нельзя' using errcode = '42501', hint = 'hotels_sample';
  end if;

  if (case when p_check_in > _today and p_check_in <= _today + 366 then p_check_out > p_check_in + 30 end) then
    raise exception 'hotels_too_long: Не больше 30 ночей' using errcode = '22023', hint = 'hotels_too_long';
  end if;
  if not public._hotel_dates_ok(p_check_in, p_check_out) then
    raise exception 'hotels_invalid_dates: Выберите даты заезда и выезда, заезд — не раньше завтра'
      using errcode = '22023', hint = 'hotels_invalid_dates';
  end if;
  if p_check_out - p_check_in < _u.min_nights then
    raise exception 'hotels_too_short: Минимум ночей здесь — %', _u.min_nights using errcode = '22023', hint = 'hotels_too_short';
  end if;
  select * into _stay from public._hotel_unit_stay(p_unit, p_check_in, p_check_out);
  if not _stay.in_season then
    raise exception 'hotels_out_of_season: В эти даты здесь не принимают гостей' using errcode = '22023', hint = 'hotels_out_of_season';
  end if;
  if p_quantity is null or p_quantity not between 1 and _u.quantity then
    raise exception 'hotels_invalid_quantity: Таких мест здесь — %', _u.quantity using errcode = '22023', hint = 'hotels_invalid_quantity';
  end if;
  if p_guests is null or p_guests < 1 or p_guests > p_quantity * _u.max_guests then
    raise exception 'hotels_invalid_guests: В одном месте — до % гостей. Возьмите больше мест', _u.max_guests
      using errcode = '22023', hint = 'hotels_invalid_guests';
  end if;
  -- Цена с человека: один гость не займёт двадцать мест.
  if _u.price_basis = 'person' and p_quantity > p_guests then
    raise exception 'hotels_invalid_quantity: Мест не может быть больше, чем гостей' using errcode = '22023', hint = 'hotels_invalid_quantity';
  end if;
  if _stay.free < p_quantity then
    raise exception 'hotels_dates_busy: На эти даты столько мест уже нет — выберите другие' using errcode = '23P01', hint = 'hotels_dates_busy';
  end if;
  if char_length(_name) not between 1 and 120 then
    raise exception 'hotels_invalid_name: Укажите имя' using errcode = '22023', hint = 'hotels_invalid_name';
  end if;
  if char_length(_phone) > 40 or char_length(regexp_replace(_phone, '\D', '', 'g')) not between 7 and 15 then
    raise exception 'hotels_invalid_phone: Проверьте номер телефона' using errcode = '22023', hint = 'hotels_invalid_phone';
  end if;
  if char_length(_comment) > 500 then
    raise exception 'hotels_comment_too_long: Комментарий — не больше 500 символов' using errcode = '22023', hint = 'hotels_comment_too_long';
  end if;
  if exists (select 1 from public.hotel_requests r where r.user_id = _uid and r.unit_id = p_unit and r.status = 'new') then
    raise exception 'hotels_request_duplicate: Вы уже отправили заявку на это место — дождитесь ответа'
      using errcode = '23505', hint = 'hotels_request_duplicate';
  end if;
  if (select count(*) from public.hotel_requests r
      where r.user_id = _uid and r.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'hotels_rate_limited: Слишком много заявок за день. Попробуйте завтра' using errcode = '54000', hint = 'hotels_rate_limited';
  end if;
  _total := public._hotel_total(_u.price_basis, _stay.price, p_quantity, p_guests);
  if p_total is distinct from _total then
    raise exception 'hotels_price_changed: Цена изменилась — теперь % сом. Проверьте и отправьте ещё раз', _total
      using errcode = '22023', hint = 'hotels_price_changed', detail = _total::text;
  end if;

  insert into public.hotel_requests (hotel_id, unit_id, user_id, hotel_title, unit_title, price_basis, meals, check_in,
    check_out, nights, quantity, guests, name, phone, comment, night_prices, total, lang)
  values (_h.id, _u.id, _uid, _h.title, _u.title, _u.price_basis, _u.meals, p_check_in, p_check_out,
    p_check_out - p_check_in, p_quantity, p_guests, _name, _phone, _comment, _stay.night_prices, _total,
    public.shop_lang(p_lang))
  returning * into _r;
  perform public._hotel_host_notify(_h.host_id, 'hotel_request_new', 'hotel_req:' || _r.id || ':new',
    public._hotel_request_data(_r, 'ru') || jsonb_build_object('name', _name, 'phone', _phone, 'comment', _comment));
  return _r.id;
end
$$;

-- Заявка, как её видят гость ('guest') и владелец с командой ('host').
create or replace function public._hotel_request_json(r public.hotel_requests, _lang text, _for text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', r.id,
    'hotel_id', r.hotel_id,
    'unit_id', r.unit_id,
    'hotel_title', r.hotel_title,
    'unit_title', r.unit_title,
    'price_basis', r.price_basis,
    'meals', r.meals,
    'check_in', r.check_in,
    'check_out', r.check_out,
    'nights', r.nights,
    'quantity', r.quantity,
    'guests', r.guests,
    'night_prices', to_jsonb(r.night_prices),
    'total', r.total,
    'status', r.status,
    'cancelled_by', r.cancelled_by,
    'host_message', r.host_message,
    'status_at', r.status_at,
    'created_at', r.created_at,
    'review', (select jsonb_build_object('id', v.id, 'rating', v.rating, 'text', v.text, 'reply', v.reply,
        'status', v.status, 'created_at', v.created_at)
      from public.hotel_reviews v where v.request_id = r.id)
  ) || case when _for = 'guest' then jsonb_build_object(
    'hotel', public._hotel_card(h, _lang),
    'unit', jsonb_build_object('kind', u.kind, 'title', public.shop_text(_lang, u.title, u.title_en, u.title_ky)),
    'can_cancel', r.status = 'new' or (r.status = 'accepted' and r.check_in > public._hotel_today()),
    'can_review', r.status = 'accepted' and r.check_out <= public._hotel_today() and r.check_out > public._hotel_today() - 60
      and not exists (select 1 from public.hotel_reviews v where v.request_id = r.id),
    -- Адрес, точная точка и связь с владельцем — когда заявку приняли.
    'contacts', case when r.status = 'accepted' then jsonb_build_object('address', h.address, 'place', h.place,
      'lat', h.lat, 'lng', h.lng, 'whatsapp', coalesce(h.whatsapp, s.whatsapp), 'host_name', s.name,
      'check_in_time', to_char(h.check_in_time, 'HH24:MI'), 'check_out_time', to_char(h.check_out_time, 'HH24:MI')) end)
  else jsonb_build_object('hotel_slug', h.slug, 'name', r.name, 'phone', r.phone, 'comment', r.comment, 'lang', r.lang,
    -- День заезда наступил — принять уже нельзя, хотя hotels_expire() её ещё не закрыла.
    'can_accept', r.status = 'new' and r.check_in > public._hotel_today()) end
  from public.hotels h
  join public.hotel_hosts s on s.id = h.host_id
  join public.hotel_units u on u.id = r.unit_id
  where h.id = r.hotel_id
$$;

create or replace function public.my_hotel_requests(p_lang text default 'ru')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  return coalesce((
    select jsonb_agg(public._hotel_request_json(r, public.shop_lang(p_lang), 'guest') order by r.created_at desc, r.id)
    from public.hotel_requests r where r.user_id = _uid
  ), '[]'::jsonb);
end
$$;

-- Гость отменяет новую заявку или принятую до дня заезда. Раздел мог успеть
-- закрыться: своя заявка от этого не зависит.
create or replace function public.cancel_hotel_request(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _r public.hotel_requests;
begin
  select * into _r from public.hotel_requests r where r.id = p_id and r.user_id = _uid for update;
  if not found then
    raise exception 'hotels_request_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'hotels_request_not_found';
  end if;
  if not (_r.status = 'new' or (_r.status = 'accepted' and _r.check_in > public._hotel_today())) then
    raise exception 'hotels_request_transition: Эту заявку уже нельзя отменить. Обновите страницу'
      using errcode = '22023', hint = 'hotels_request_transition';
  end if;
  update public.hotel_requests set status = 'cancelled', cancelled_by = 'guest', status_at = now() where id = p_id;
  perform public._hotel_host_notify((select h.host_id from public.hotels h where h.id = _r.hotel_id),
    'hotel_request_cancelled', 'hotel_req:' || p_id || ':cancelled',
    public._hotel_request_data(_r, 'ru') || jsonb_build_object('name', _r.name, 'was', _r.status));
end
$$;

-- «Заявки» кабинета: на все объекты владельца, новые сначала. Раздел мог успеть
-- закрыться: свои заявки владелец видит всё равно.
create or replace function public.host_hotel_requests(p_status text default null, p_host uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _host public.hotel_hosts := public._hotel_host_of(p_host, false, true);
begin
  return coalesce((
    select jsonb_agg(public._hotel_request_json(r, 'ru', 'host')
      order by (r.status = 'new') desc, r.check_in, r.created_at desc)
    from public.hotel_requests r
    join public.hotels h on h.id = r.hotel_id
    where h.host_id = _host.id and (p_status is null or r.status = p_status)
  ), '[]'::jsonb);
end
$$;

-- Ответ гостю. p_status: accepted — принять новую; rejected — отказать;
-- cancelled — отменить принятую до выезда. Отказ и отмена — с причиной; они
-- работают и с выключенным кабинетом, и при закрытом разделе.
create or replace function public.host_answer_hotel_request(p_id uuid, p_status text, p_message text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _r public.hotel_requests;
  _h public.hotels;
  _message text := public._hotel_trim(p_message);
  _today date := public._hotel_today();
  _accept boolean := p_status is not distinct from 'accepted';
begin
  select h.* into _h from public.hotels h where h.id = (select r.hotel_id from public.hotel_requests r where r.id = p_id);
  if not public._hotel_access(_h.host_id, _accept, not _accept) then
    raise exception 'hotels_request_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'hotels_request_not_found';
  end if;
  -- Сначала место, потом заявка и подсчёт: вторая заявка на последнее место
  -- ждёт здесь, пока не решится первая.
  perform 1 from public.hotel_units u
  where u.id = (select r.unit_id from public.hotel_requests r where r.id = p_id) for update;
  select * into _r from public.hotel_requests r where r.id = p_id for update;
  if not coalesce((_r.status = 'new' and p_status in ('accepted', 'rejected'))
    or (_r.status = 'accepted' and p_status = 'cancelled' and _r.check_out > _today), false) then
    raise exception 'hotels_request_transition: Заявка уже обработана. Обновите страницу'
      using errcode = '22023', hint = 'hotels_request_transition';
  end if;
  if p_status <> 'accepted' and _message is null then
    raise exception 'hotels_message_required: Напишите гостю причину' using errcode = '22023', hint = 'hotels_message_required';
  end if;
  if char_length(_message) > 500 then
    raise exception 'hotels_message_too_long: Сообщение — не больше 500 символов' using errcode = '22023', hint = 'hotels_message_too_long';
  end if;
  if p_status = 'accepted' then
    if _r.check_in <= _today then
      raise exception 'hotels_request_expired: День заезда уже наступил — принять заявку нельзя'
        using errcode = '22023', hint = 'hotels_request_expired';
    end if;
    if (select s.free from public._hotel_unit_stay(_r.unit_id, _r.check_in, _r.check_out) s) < _r.quantity then
      raise exception 'hotels_dates_busy: На эти даты столько свободных мест уже нет' using errcode = '23P01', hint = 'hotels_dates_busy';
    end if;
  end if;

  update public.hotel_requests
  set status = p_status, host_message = _message, status_at = now(),
      cancelled_by = case when p_status = 'cancelled' then 'host' end
  where id = p_id;
  perform public._hotel_log(_h.host_id, 'hotels.request.' || p_status, 'hotel_request', p_id,
    jsonb_build_object('status', _r.status), jsonb_build_object('status', p_status, 'message', _message));
  perform public.shop_account_notify(_r.user_id, 'hotel_request_status', 'hotel_req:' || p_id || ':' || p_status, _r.lang,
    public._hotel_request_data(_r, _r.lang) || jsonb_build_object('status', p_status, 'message', _message)
      || case when p_status = 'accepted' then jsonb_build_object('address', coalesce(_h.address, _h.place),
        'whatsapp', coalesce(_h.whatsapp, (select s.whatsapp from public.hotel_hosts s where s.id = _h.host_id)))
      else '{}'::jsonb end);
end
$$;

-- Заявки, на которые не ответили до дня заезда: гостю — «выберите другое».
-- Расписание «hotels-expire», раз в час.
create or replace function public.hotels_expire()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _r public.hotel_requests;
  _n integer := 0;
begin
  for _r in
    select * from public.hotel_requests r where r.status = 'new' and r.check_in <= public._hotel_today()
    order by r.id for update skip locked
  loop
    update public.hotel_requests set status = 'expired', status_at = now() where id = _r.id;
    perform public.shop_account_notify(_r.user_id, 'hotel_request_status', 'hotel_req:' || _r.id || ':expired', _r.lang,
      public._hotel_request_data(_r, _r.lang) || jsonb_build_object('status', 'expired'));
    _n := _n + 1;
  end loop;
  return _n;
end
$$;

-- Команда: все заявки. host.needs_staff — ответить за владельца: он о заявке не
-- узнал (has_telegram, аккаунт заблокирован) или его кабинет выключен (is_active).
create or replace function public.staff_hotel_requests(p_status text default null)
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
    select jsonb_agg(public._hotel_request_json(r, 'ru', 'host') || jsonb_build_object('host', jsonb_build_object(
      'id', s.id, 'name', s.name, 'whatsapp', s.whatsapp, 'has_telegram', public.shop_chat_of(s.user_id) is not null,
      'is_active', s.is_active, 'needs_staff', public._hotel_needs_staff(s)))
      order by r.created_at desc, r.id)
    from (select x.* from public.hotel_requests x where p_status is null or x.status = p_status
          order by x.created_at desc, x.id limit 300) r
    join public.hotels h on h.id = r.hotel_id
    join public.hotel_hosts s on s.id = h.host_id
  ), '[]'::jsonb);
end
$$;

-- ====================================================================
-- Отзывы
-- ====================================================================
-- Строка объекта для отзыва: оценку считают по одному. «no key update» — не
-- мешает ссылкам на объект из других заявок и отзывов.
create or replace function public._hotel_rating_lock(_hotel uuid)
returns void
language sql
security definer
set search_path = public
as $$
  select 1 from public.hotels h where h.id = _hotel for no key update
$$;

create or replace function public._hotel_recalc(_hotel uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Сначала строка, потом счёт — отдельным запросом: он видит и отзыв, который
  -- записали, пока ждали.
  perform public._hotel_rating_lock(_hotel);
  update public.hotels h
  set rating_avg = coalesce(x.average, 0), rating_count = x.total
  from (
    select round(avg(v.rating), 1) as average, count(*)::integer as total
    from public.hotel_reviews v where v.hotel_id = _hotel and v.status = 'published'
  ) x
  where h.id = _hotel;
end
$$;

create or replace function public._hotel_reviews_recalc()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform public._hotel_recalc(old.hotel_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform public._hotel_recalc(new.hotel_id);
  end if;
  return null;
end
$$;
drop trigger if exists hotel_reviews_recalc on public.hotel_reviews;
create trigger hotel_reviews_recalc
  after insert or delete or update of rating, status, hotel_id on public.hotel_reviews
  for each row execute function public._hotel_reviews_recalc();

create or replace function public._hotel_review_text(p_rating integer, p_text text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  _text text := public._hotel_trim(p_text);
begin
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'hotels_review_invalid_rating: Поставьте оценку от 1 до 5' using errcode = '22023', hint = 'hotels_review_invalid_rating';
  end if;
  if char_length(_text) not between 20 and 2000 then
    raise exception 'hotels_review_invalid_text: Текст отзыва — от 20 до 2000 символов' using errcode = '22023', hint = 'hotels_review_invalid_text';
  end if;
  return _text;
end
$$;

-- Гость оценивает объект по своей принятой заявке после выезда, 60 дней.
create or replace function public.submit_hotel_review(p_request uuid, p_rating integer, p_text text default null,
  p_lang text default 'ru')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _r public.hotel_requests;
  _h public.hotels;
  _text text;
  _today date := public._hotel_today();
  _id uuid;
begin
  perform public._hotel_rating_lock((select r.hotel_id from public.hotel_requests r where r.id = p_request and r.user_id = _uid));
  select * into _r from public.hotel_requests r where r.id = p_request and r.user_id = _uid for update;
  if not found then
    raise exception 'hotels_request_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'hotels_request_not_found';
  end if;
  if _r.status <> 'accepted' or _r.check_out > _today then
    raise exception 'hotels_review_not_yet: Отзыв можно оставить после выезда по принятой заявке'
      using errcode = '42501', hint = 'hotels_review_not_yet';
  end if;
  if _r.check_out <= _today - 60 then
    raise exception 'hotels_review_too_late: Срок, когда можно оставить отзыв, истёк' using errcode = '42501', hint = 'hotels_review_too_late';
  end if;
  -- Заявка заблокирована: второй отзыв по ней дождётся первого и увидит его.
  if exists (select 1 from public.hotel_reviews v where v.request_id = _r.id) then
    raise exception 'hotels_review_duplicate: Вы уже оставили отзыв по этой заявке' using errcode = '23505', hint = 'hotels_review_duplicate';
  end if;
  _text := public._hotel_review_text(p_rating, p_text);
  insert into public.hotel_reviews (request_id, hotel_id, user_id, rating, text, lang)
  values (_r.id, _r.hotel_id, _uid, p_rating, _text, public.shop_lang(p_lang))
  returning id into _id;
  select * into _h from public.hotels h where h.id = _r.hotel_id;
  perform public.shop_account_notify((select s.user_id from public.hotel_hosts s where s.id = _h.host_id),
    'hotel_review_new', 'hotel_review:' || _id, 'ru', jsonb_build_object('review_id', _id, 'rating', p_rating,
      'text', _text, 'hotel_id', _h.id, 'hotel_title', _h.title, 'hotel_slug', _h.slug));
  return _id;
end
$$;

-- Автор правит отзыв 7 дней.
create or replace function public.update_hotel_review(p_id uuid, p_rating integer, p_text text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _v public.hotel_reviews;
begin
  perform public._hotel_rating_lock((select v.hotel_id from public.hotel_reviews v where v.id = p_id and v.user_id = _uid));
  select * into _v from public.hotel_reviews v where v.id = p_id and v.user_id = _uid for update;
  if not found then
    raise exception 'hotels_review_not_found: Отзыв не найден' using errcode = 'P0002', hint = 'hotels_review_not_found';
  end if;
  if _v.created_at < now() - interval '7 days' then
    raise exception 'hotels_review_edit_too_late: Срок, когда можно изменить отзыв, истёк'
      using errcode = '42501', hint = 'hotels_review_edit_too_late';
  end if;
  update public.hotel_reviews
  set rating = p_rating, text = public._hotel_review_text(p_rating, p_text), updated_at = now()
  where id = p_id;
end
$$;

create or replace function public.host_hotel_reviews(p_host uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _host public.hotel_hosts := public._hotel_host_of(p_host, false);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', v.id, 'hotel_id', v.hotel_id, 'hotel_title', h.title, 'rating', v.rating,
        'text', v.text, 'reply', v.reply, 'replied_at', v.replied_at, 'status', v.status, 'created_at', v.created_at,
        'author', coalesce(nullif(split_part(btrim(p.name), ' ', 1), ''), 'Гость'),
        'unit_title', r.unit_title, 'check_in', r.check_in, 'nights', r.nights)
      order by v.created_at desc)
    from public.hotel_reviews v
    join public.hotels h on h.id = v.hotel_id
    join public.hotel_requests r on r.id = v.request_id
    left join public.profiles p on p.id = v.user_id
    where h.host_id = _host.id
  ), '[]'::jsonb);
end
$$;

create or replace function public.host_reply_hotel_review(p_id uuid, p_reply text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _reply text := public._hotel_trim(p_reply);
  _v public.hotel_reviews;
  _host uuid;
begin
  select * into _v from public.hotel_reviews v where v.id = p_id for update;
  _host := (select h.host_id from public.hotels h where h.id = _v.hotel_id);
  if not public._hotel_access(_host, true) then
    raise exception 'hotels_review_not_found: Отзыв не найден' using errcode = 'P0002', hint = 'hotels_review_not_found';
  end if;
  if _v.reply is not null then
    raise exception 'hotels_reply_exists: На этот отзыв уже ответили' using errcode = '23505', hint = 'hotels_reply_exists';
  end if;
  if _reply is null or char_length(_reply) > 1000 then
    raise exception 'hotels_invalid_reply: Ответ — от 1 до 1000 символов' using errcode = '22023', hint = 'hotels_invalid_reply';
  end if;
  update public.hotel_reviews set reply = _reply, replied_at = now() where id = p_id;
  perform public._hotel_log(_host, 'hotels.review.reply', 'hotel_review', p_id, null, jsonb_build_object('reply', _reply));
end
$$;

-- Любой вошедший жалуется на отзыв на сайте: один раз, с причиной.
create or replace function public.report_hotel_review(p_id uuid, p_reason text, p_comment text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _comment text := public._hotel_trim(p_comment);
begin
  if not exists (select 1 from public.hotel_reviews v where v.id = p_id and v.status = 'published') then
    raise exception 'hotels_review_not_found: Отзыв не найден' using errcode = 'P0002', hint = 'hotels_review_not_found';
  end if;
  if p_reason is null or p_reason not in ('insult', 'spam', 'off_topic', 'other') then
    raise exception 'hotels_report_invalid_reason: Выберите причину жалобы' using errcode = '22023', hint = 'hotels_report_invalid_reason';
  end if;
  if p_reason = 'other' and _comment is null then
    raise exception 'hotels_report_comment_required: Опишите, что не так' using errcode = '22023', hint = 'hotels_report_comment_required';
  end if;
  if char_length(_comment) > 1000 then
    raise exception 'hotels_report_comment_too_long: Комментарий слишком длинный' using errcode = '22023', hint = 'hotels_report_comment_too_long';
  end if;
  insert into public.hotel_review_reports (review_id, reporter_id, reason, comment)
  values (p_id, _uid, p_reason, _comment)
  on conflict (review_id, reporter_id) do nothing;
  if not found then
    raise exception 'hotels_report_duplicate: Вы уже пожаловались на этот отзыв' using errcode = '23505', hint = 'hotels_report_duplicate';
  end if;
end
$$;

create or replace function public.staff_hotel_review_reports(p_status text default 'new')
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
    select jsonb_agg(jsonb_build_object('id', x.id, 'reason', x.reason, 'comment', x.comment, 'status', x.status,
        'created_at', x.created_at, 'reporter', coalesce('@' || rp.username, rp.name),
        'review', jsonb_build_object('id', v.id, 'rating', v.rating, 'text', v.text, 'reply', v.reply,
          'status', v.status, 'created_at', v.created_at, 'author', coalesce('@' || ap.username, ap.name)),
        'hotel', jsonb_build_object('id', h.id, 'slug', h.slug, 'title', h.title))
      order by x.created_at desc, x.id)
    from (select r.* from public.hotel_review_reports r where p_status is null or r.status = p_status
          order by r.created_at desc, r.id limit 300) x
    join public.hotel_reviews v on v.id = x.review_id
    join public.hotels h on h.id = v.hotel_id
    left join public.profiles rp on rp.id = x.reporter_id
    left join public.profiles ap on ap.id = v.user_id
  ), '[]'::jsonb);
end
$$;

-- Скрыть или вернуть отзыв; жалобы на него закрываются.
create or replace function public.staff_set_hotel_review_hidden(p_id uuid, p_hidden boolean, p_comment text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _v public.hotel_reviews;
  _hidden boolean := coalesce(p_hidden, true);
  _status text := case when _hidden then 'hidden' else 'published' end;
begin
  perform public._hotel_rating_lock((select v.hotel_id from public.hotel_reviews v where v.id = p_id));
  select * into _v from public.hotel_reviews v where v.id = p_id for update;
  if not found then
    raise exception 'hotels_review_not_found: Отзыв не найден' using errcode = 'P0002', hint = 'hotels_review_not_found';
  end if;
  update public.hotel_reviews set status = _status, updated_at = now() where id = p_id;
  update public.hotel_review_reports set status = 'resolved', resolved_by = _uid, resolved_at = now()
  where review_id = p_id and status = 'new';
  perform public.log_admin_action(case when _hidden then 'hotels.review.hide' else 'hotels.review.show' end,
    'hotel_review', p_id, jsonb_build_object('status', _v.status),
    jsonb_build_object('status', _status, 'comment', public._hotel_trim(p_comment)));
end
$$;

create or replace function public.staff_dismiss_hotel_review_report(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _p public.hotel_review_reports;
begin
  update public.hotel_review_reports set status = 'dismissed', resolved_by = _uid, resolved_at = now()
  where id = p_id and status = 'new'
  returning * into _p;
  if not found then
    raise exception 'hotels_report_not_found: Жалоба не найдена или уже рассмотрена'
      using errcode = 'P0002', hint = 'hotels_report_not_found';
  end if;
  perform public.log_admin_action('hotels.report.dismiss', 'hotel_review_report', p_id,
    jsonb_build_object('status', 'new', 'review_id', _p.review_id, 'reason', _p.reason),
    jsonb_build_object('status', 'dismissed'));
end
$$;

-- Счётчики админки. requests — новые заявки, на которые ответит только команда.
create or replace function public.staff_hotel_counts()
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
    'applications', (select count(*) from public.hotel_applications a where a.status = 'new'),
    'hotels', (select count(*) from public.hotels h
      where h.status = 'pending' or (h.status = 'published' and h.edited_after_review)),
    'requests', (select count(*) from public.hotel_requests r
      join public.hotels h on h.id = r.hotel_id join public.hotel_hosts s on s.id = h.host_id
      where r.status = 'new' and public._hotel_needs_staff(s)),
    'reports', (select count(*) from public.hotel_review_reports r where r.status = 'new'));
end
$$;

-- ====================================================================
-- Аккаунт владельца: блокировка и удаление
-- ====================================================================
-- Как магазин (_profiles_shop_follows_block): заблокировали аккаунт —
-- объекты ушли с сайта, разблокировали — вернулись. Выключенный командой до
-- блокировки остаётся выключенным.
create or replace function public._profiles_hotels_follow_block()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if new.status = 'blocked' and old.status is distinct from 'blocked' then
    update public.hotel_hosts s set is_active = false, blocked_off = true
    where s.user_id = new.id and s.is_active;
  elsif old.status = 'blocked' and new.status = 'active' then
    update public.hotel_hosts s set is_active = true, blocked_off = false
    where s.user_id = new.id and s.blocked_off;
  end if;
  return null;
end
$function$;
drop trigger if exists profiles_hotels_follow_block on public.profiles;
create trigger profiles_hotels_follow_block after update of status on public.profiles
  for each row execute function public._profiles_hotels_follow_block();

-- Удаление аккаунта (docs/account-deletion.md), кто бы его ни удалил. Объекты
-- остаются команде: выключены, без имени и номеров владельца, адреса и точки.
-- Заявки остаются без гостя, анкеты уходят, из сообщений бота стирается личное.
-- Файлы папки аккаунта — в storage_purge, кроме тех, что стоят у других
-- владельцев: их загрузил модератор за владельца. Свой триггер, а не правка
-- _profiles_forget.
create or replace function public._profiles_forget_hotels()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _host uuid := (select s.id from public.hotel_hosts s where s.user_id = old.id);
  _mine text := '/storage/v1/object/public/hotels/' || old.id || '/';
begin
  update public.hotel_hosts s
  set is_active = false, blocked_off = false, name = 'Аккаунт удалён', whatsapp = null, updated_at = now()
  where s.id = _host;
  -- Ссылок на файлы, которых скоро не будет, в его объектах не остаётся.
  update public.hotels h
  set address = null, lat = null, lng = null, whatsapp = null,
      photos = array(select x.url from unnest(h.photos) with ordinality x(url, n) where position(_mine in x.url) = 0 order by x.n)
  where h.host_id = _host;
  update public.hotel_units u
  set photos = array(select x.url from unnest(u.photos) with ordinality x(url, n) where position(_mine in x.url) = 0 order by x.n)
  where u.hotel_id in (select h.id from public.hotels h where h.host_id = _host)
    and exists (select 1 from unnest(u.photos) x(url) where position(_mine in x.url) > 0);
  update public.hotel_requests r
  set name = 'Аккаунт удалён', phone = '', comment = null
  where r.user_id = old.id;

  -- Сообщения самого человека уходят каскадом; здесь — те, где о нём пишут другим.
  update public.telegram_shop_notifications n
  set data = n.data - array['phone', 'comment'] || '{"name": "Аккаунт удалён"}'::jsonb
  where n.kind in ('hotel_request_new', 'hotel_request_cancelled')
    and n.data ->> 'request_id' in (select r.id::text from public.hotel_requests r where r.user_id = old.id);
  update public.telegram_shop_notifications n
  set data = n.data - array['address', 'whatsapp', 'host_name', 'host_whatsapp']
  where n.kind in ('hotel_submitted', 'hotel_request_new', 'hotel_request_cancelled', 'hotel_request_status')
    and (n.data ->> 'hotel_id' in (select h.id::text from public.hotels h where h.host_id = _host)
      or n.data ->> 'request_id' in (select r.id::text from public.hotel_requests r
        join public.hotels h on h.id = r.hotel_id where h.host_id = _host));
  delete from public.telegram_shop_notifications n
  where n.kind = 'hotel_application_new'
    and n.data ->> 'application_id' in (select a.id::text from public.hotel_applications a where a.user_id = old.id);
  delete from public.hotel_applications a where a.user_id = old.id;

  if to_regclass('storage.objects') is not null then
    insert into public.storage_purge (bucket, path)
    select 'hotels', o.name from storage.objects o
    where o.bucket_id = 'hotels' and o.name like old.id::text || '/%' and not public.hotel_media_used(o.name)
    on conflict (bucket, path) do nothing;
  end if;
  return old;
end
$$;
drop trigger if exists profiles_forget_hotels on public.profiles;
create trigger profiles_forget_hotels
  before delete on public.profiles
  for each row execute function public._profiles_forget_hotels();

-- Тело — из 20261222130000_cc_hotels_replace_homes.sql, добавлены жильё гостя
-- и жильё владельца. Держат новые заявки, на которые ещё можно ответить, и
-- принятые, по которым выезд впереди. Личное в жилье стирает
-- _profiles_forget_hotels: он сработает от удаления аккаунта.
create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _organizer_id uuid;
  _today date := public._hotel_today();
begin
  if exists (select 1 from public.profiles p where p.id = _uid and p.is_admin) then
    raise exception 'admin_account_delete: Аккаунт администратора здесь удалить нельзя'
      using errcode = '42501', hint = 'admin';
  end if;

  -- The account's hotels and requests stay as they are until it is gone: no new
  -- request comes between the checks and the deletion. The order is that of the
  -- whole section: hotel, unit, request.
  perform pg_advisory_xact_lock(hashtextextended('hotel-request:' || _uid, 0));
  perform 1 from public.hotels h
  where h.host_id = (select s.id from public.hotel_hosts s where s.user_id = _uid) order by h.id for update;
  perform 1 from public.hotel_units u
  where u.hotel_id in (select h.id from public.hotels h join public.hotel_hosts s on s.id = h.host_id where s.user_id = _uid)
  order by u.id for update;
  perform 1 from public.hotel_requests r where r.user_id = _uid order by r.id for update;

  -- Nobody is left waiting: open requests block the deletion.
  select o.id into _organizer_id from public.organizer_profiles o where o.user_id = _uid;
  if _organizer_id is not null and exists (
    select 1 from public.bookings b
    join public.tours t on t.id = b.tour_id
    where t.organizer_id = _organizer_id and b.status in ('new', 'accepted')
  ) then
    raise exception 'organizer_open_bookings: Сначала закройте открытые заявки на ваши туры: ответьте на новые и завершите или отмените подтверждённые'
      using errcode = '42501', hint = 'organizer_open_bookings';
  end if;
  if exists (
    select 1 from public.shop_requests r
    join public.shop_sellers s on s.id = r.seller_id
    where s.user_id = _uid and r.status in ('new', 'accepted')
  ) then
    raise exception 'seller_open_requests: Сначала закройте открытые заявки в вашем магазине: ответьте на новые и отметьте выданные'
      using errcode = '42501', hint = 'seller_open_requests';
  end if;
  if exists (
    select 1 from public.hotel_requests r
    join public.hotels h on h.id = r.hotel_id
    join public.hotel_hosts s on s.id = h.host_id
    where s.user_id = _uid
      and ((r.status = 'new' and r.check_in > _today) or (r.status = 'accepted' and r.check_out > _today))
  ) then
    raise exception 'hotel_host_open_requests: Сначала закройте заявки на ваше жильё: ответьте на новые, а принятые отмените или дождитесь выезда гостей'
      using errcode = '42501', hint = 'hotel_host_open_requests';
  end if;
  if exists (
    select 1 from public.bookings b where b.tourist_id = _uid and b.status in ('new', 'accepted')
  ) then
    raise exception 'tourist_open_bookings: Сначала отмените открытые заявки на туры — они в «Моих заявках»'
      using errcode = '42501', hint = 'tourist_open_bookings';
  end if;
  if exists (
    select 1 from public.shop_requests r where r.user_id = _uid and r.status in ('new', 'accepted')
  ) then
    raise exception 'shop_open_requests: Сначала закройте заявки в магазинах: новую можно отменить в «Моих заявках», о подтверждённой напишите в магазин'
      using errcode = '42501', hint = 'shop_open_requests';
  end if;
  if exists (
    select 1 from public.hotel_requests r where r.user_id = _uid
      and ((r.status = 'new' and r.check_in > _today) or (r.status = 'accepted' and r.check_out > _today))
  ) then
    raise exception 'hotel_open_requests: Сначала отмените заявки на жильё в «Моих заявках»; если вы уже заехали — дождитесь дня выезда'
      using errcode = '42501', hint = 'hotel_open_requests';
  end if;

  if _organizer_id is not null then
    -- Closed requests go with the tours (bookings.tour_id is «on delete restrict»);
    -- their reviews follow by cascade.
    delete from public.bookings b
    where b.tour_id in (select t.id from public.tours t where t.organizer_id = _organizer_id);
  end if;

  -- The traveller's closed requests stay without the person.
  delete from public.booking_emails e
  where e.booking_id in (select b.id from public.bookings b where b.tourist_id = _uid);
  update public.bookings b
  set contact_name = 'Аккаунт удалён', contact_phone = '', contact_email = null, comment = null
  where b.tourist_id = _uid;
  update public.shop_requests r
  set name = 'Аккаунт удалён', phone = '', comment = null
  where r.user_id = _uid;

  -- The account's shop: off the storefront, nobody is left to answer.
  update public.shop_sellers s set is_active = false where s.user_id = _uid and s.is_active;

  delete from auth.users where id = _uid;
end
$function$;

revoke all on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;

-- ====================================================================
-- Виды сообщений и расписание
-- ====================================================================
-- Весь список, как в 20261222130000_cc_hotels_replace_homes.sql, и восемь
-- видов «Отелей». Тексты к ним напишет О4: прежняя версия telegram-notify
-- незнакомые виды не забирает.
alter table public.telegram_shop_notifications drop constraint if exists telegram_shop_notifications_kind_check;
alter table public.telegram_shop_notifications add constraint telegram_shop_notifications_kind_check
  check (kind in ('shop_request_new', 'shop_request_status', 'shop_application_result', 'shop_item_reviewed',
    'shop_review_new', 'shop_application_new', 'shop_item_purge_soon', 'shop_deleted', 'shop_purge_soon',
    'hotel_application_new', 'hotel_application_result', 'hotel_submitted', 'hotel_reviewed',
    'hotel_request_new', 'hotel_request_status', 'hotel_request_cancelled', 'hotel_review_new'));

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute 'select cron.unschedule(jobid) from cron.job where jobname = $1' using 'hotels-expire';
    execute $cron$ select cron.schedule('hotels-expire', '2 * * * *', 'select public.hotels_expire()') $cron$;
  else
    raise notice 'pg_cron is not installed: hotels_expire runs only when called (docs/hotels-plan.md)';
  end if;
end
$$;

-- ====================================================================
-- Права на функции: всё новое сначала закрыто, потом открыто по списку
-- ====================================================================
do $$
declare
  _f text;
begin
  for _f in
    select p.oid::regprocedure::text from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and (p.proname ~ '^_hotels?_' or p.proname in ('hotel_media_path', 'hotels_expire',
        '_profiles_hotels_follow_block', '_profiles_forget_hotels'))
  loop
    execute format('revoke all on function %s from public, anon, authenticated', _f);
  end loop;
  grant execute on function public.hotels_expire() to service_role;

  -- Вошедшим.
  foreach _f in array array[
    -- Правила бакета зовут их от имени вошедшего.
    'public.hotel_media_used(text)',
    'public.hotel_media_upload_allowed()',
    'public.submit_hotel_application(jsonb)',
    'public.my_hotel_state()',
    'public.host_save_hotel_host(jsonb)',
    'public.host_hotels(uuid)',
    'public.host_hotel(uuid)',
    'public.host_save_hotel(uuid, jsonb, uuid)',
    'public.host_submit_hotel(uuid)',
    'public.host_set_hotel_active(uuid, boolean)',
    'public.host_delete_hotel(uuid)',
    'public.host_save_hotel_unit(uuid, uuid, jsonb)',
    'public.host_delete_hotel_unit(uuid)',
    'public.host_save_unit_price(uuid, uuid, date, date, integer)',
    'public.host_delete_unit_price(uuid)',
    'public.host_unit_calendar(uuid, date, date)',
    'public.host_set_unit_blocks(uuid, date[], integer)',
    'public.host_hotel_requests(text, uuid)',
    'public.host_answer_hotel_request(uuid, text, text)',
    'public.host_hotel_reviews(uuid)',
    'public.host_reply_hotel_review(uuid, text)',
    'public.submit_hotel_request(uuid, date, date, integer, integer, bigint, text, text, text, text)',
    'public.my_hotel_requests(text)',
    'public.cancel_hotel_request(uuid)',
    'public.submit_hotel_review(uuid, integer, text, text)',
    'public.update_hotel_review(uuid, integer, text)',
    'public.report_hotel_review(uuid, text, text)',
    'public.staff_hotel_applications(text)',
    'public.staff_review_hotel_application(uuid, boolean, text)',
    'public.staff_hotel_hosts(text)',
    'public.staff_save_hotel_host(jsonb)',
    'public.staff_hotels(text)',
    'public.staff_review_hotel(uuid, boolean, text, timestamptz)',
    'public.staff_hotel_requests(text)',
    'public.staff_hotel_review_reports(text)',
    'public.staff_set_hotel_review_hidden(uuid, boolean, text)',
    'public.staff_dismiss_hotel_review_report(uuid)',
    'public.staff_hotel_counts()'
  ] loop
    execute format('revoke all on function %s from public, anon', _f);
    execute format('grant execute on function %s to authenticated', _f);
  end loop;

  -- Всем, и гостям сайта.
  foreach _f in array array[
    'public.get_hotels(text, uuid, text, integer, integer, date, date, integer, integer)',
    'public.get_hotel(text, text, date, date)',
    'public.hotel_unit_calendar(uuid, date, date)'
  ] loop
    execute format('revoke all on function %s from public', _f);
    execute format('grant execute on function %s to anon, authenticated', _f);
  end loop;
end
$$;

insert into public.cc_migration_marks(name) values ('20261223040000_cc_hotels') on conflict do nothing;
