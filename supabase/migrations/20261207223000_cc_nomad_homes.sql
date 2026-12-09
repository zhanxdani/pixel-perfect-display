-- «Дом кочевника» — отдельный раздел жилья (docs/nomad-homes.md), этап 1: база.
--
-- Юрты, гостевые дома и домики, которые сдают организаторы. Гость оставляет
-- заявку на даты (оплаты на сайте нет): цена — за ночь за весь дом, «до N
-- гостей». Хозяин отвечает в кабинете, узнаёт о заявке в Telegram.
--
--   флаг:     nomad_homes (site_flags, по умолчанию «off»): раздел, заявки
--             хозяев, дома и заявки гостей. Персонал модерирует всегда.
--   хозяева:  организатор подаёт заявку «Сдавать дом кочевника» (как
--             «Стать продавцом» в магазине): место, рассказ, WhatsApp, 1–5 фото.
--             Модератор одобряет — организатор может добавлять дома.
--   дома:     черновик → на проверке → опубликован / отклонён. Правка
--             опубликованного дома не снимает его с сайта, а помечает
--             edited_after_review (как у туров). Хозяин может скрыть дом,
--             удалить — только дом без заявок.
--   заявки:   гость выбирает даты (от завтра, до года вперёд, 1–30 ночей) и
--             число гостей; занятые дни и принятые заявки не пересекаются.
--             Адрес и контакты хозяина гость видит, когда заявку приняли.
--   отзывы:   после выезда по принятой заявке, 60 дней; править — 7 дней;
--             хозяин отвечает один раз; жалобы — как на отзывы магазина.
--   вид тура: «Дом кочевника» больше не вид тура: тур туда не кладётся
--             (триггер), прежние туры этого вида переходят в «Экскурсии».
--   фото:     бакет nomad-homes (публичный): «<user id>/<имя>», JPG, PNG или
--             WebP до 10 МБ. Файлы стёртого аккаунта уходят в storage_purge.
--
-- Удаление аккаунта и виды сообщений Telegram — в следующем файле
-- (20261207223100_cc_nomad_homes_account.sql): тесты, что применяют прежние
-- версии этих объектов снова, применяют и его.
--
-- Повторный запуск ничего не меняет.

-- ====================================================================
-- Флаг
-- ====================================================================
alter table public.site_flags drop constraint if exists site_flags_key_check;
alter table public.site_flags add constraint site_flags_key_check
  check (key in ('shop_rent', 'investors_link', 'shop', 'agents_credit',
    'weather_widget', 'web_push', 'organizer_analytics', 'participants_list',
    'reply_templates', 'review_diff',
    'battle', 'xp_claims', 'league_discounts',
    'battle_nav', 'nomad_homes'));
insert into public.site_flags (key, is_on, audience) values ('nomad_homes', false, 'off')
on conflict (key) do nothing;

create or replace function public._homes_on()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case coalesce((select f.audience from public.site_flags f where f.key = 'nomad_homes'), 'off')
    when 'off' then false
    when 'staff' then coalesce(public.is_moderator(), false)
    else true
  end
$$;

create or replace function public._homes_assert_on()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public._homes_on() then
    raise exception 'homes_closed: Раздел «Дом кочевника» пока закрыт' using errcode = '42501', hint = 'homes_closed';
  end if;
end
$$;

-- ====================================================================
-- Таблицы
-- ====================================================================
create table if not exists public.nomad_home_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  organizer_id uuid references public.organizer_profiles (id) on delete cascade,
  region_id uuid references public.regions (id) on delete set null,
  -- Где дом: село, урочище, озеро.
  place text not null constraint nomad_home_applications_place_check check (char_length(place) between 2 and 120),
  about text not null constraint nomad_home_applications_about_check check (char_length(about) between 20 and 1000),
  whatsapp text not null constraint nomad_home_applications_whatsapp_check check (whatsapp ~ '^[0-9]{10,15}$'),
  photos text[] not null
    constraint nomad_home_applications_photos_check check (cardinality(photos) between 1 and 5),
  lang text not null default 'ru' constraint nomad_home_applications_lang_check check (lang in ('ru', 'en', 'ky')),
  status text not null default 'new'
    constraint nomad_home_applications_status_check check (status in ('new', 'approved', 'rejected')),
  reject_reason text constraint nomad_home_applications_reason_check check (char_length(reject_reason) <= 500),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists nomad_home_applications_open_idx
  on public.nomad_home_applications (user_id) where status = 'new';
create index if not exists nomad_home_applications_status_idx
  on public.nomad_home_applications (status, created_at desc);

create table if not exists public.nomad_homes (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.organizer_profiles (id) on delete cascade,
  slug text not null constraint nomad_homes_slug_key unique
    constraint nomad_homes_slug_check check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80),
  kind text not null
    constraint nomad_homes_kind_check check (kind in ('yurt', 'yurt_camp', 'guest_house', 'village_house', 'cabin')),
  title text not null constraint nomad_homes_title_check check (char_length(title) between 3 and 120),
  title_en text constraint nomad_homes_title_en_check check (char_length(title_en) between 3 and 120),
  title_ky text constraint nomad_homes_title_ky_check check (char_length(title_ky) between 3 and 120),
  description text not null default '' constraint nomad_homes_description_check check (char_length(description) <= 5000),
  description_en text constraint nomad_homes_description_en_check check (char_length(description_en) <= 5000),
  description_ky text constraint nomad_homes_description_ky_check check (char_length(description_ky) <= 5000),
  region_id uuid not null references public.regions (id),
  location_id uuid references public.locations (id) on delete set null,
  -- Видно всем: село или урочище. Адрес — только гостю с принятой заявкой.
  place text constraint nomad_homes_place_check check (char_length(place) <= 120),
  address text constraint nomad_homes_address_check check (char_length(address) <= 300),
  -- Для гостя с принятой заявкой; нет — WhatsApp организатора.
  whatsapp text constraint nomad_homes_whatsapp_check check (whatsapp ~ '^[0-9]{10,15}$'),
  photos text[] not null default '{}' constraint nomad_homes_photos_check check (cardinality(photos) <= 12),
  max_guests smallint not null default 2 constraint nomad_homes_max_guests_check check (max_guests between 1 and 30),
  rooms smallint not null default 1 constraint nomad_homes_rooms_check check (rooms between 1 and 30),
  -- За ночь за весь дом, сом.
  price_night integer not null constraint nomad_homes_price_check check (price_night between 100 and 1000000),
  min_nights smallint not null default 1 constraint nomad_homes_min_nights_check check (min_nights between 1 and 30),
  amenities text[] not null default '{}' constraint nomad_homes_amenities_check check (amenities <@ array[
    'breakfast', 'dinner', 'banya', 'hot_shower', 'indoor_toilet', 'wifi', 'mobile_signal', 'electricity',
    'heating', 'parking', 'horse_ride', 'transfer', 'kitchen']::text[]),
  check_in_time time not null default '14:00',
  check_out_time time not null default '12:00',
  kids_ok boolean not null default true,
  pets_ok boolean not null default false,
  rules text constraint nomad_homes_rules_check check (char_length(rules) <= 1000),
  -- Месяцы, когда дом принимает гостей.
  season_months smallint[] not null default '{1,2,3,4,5,6,7,8,9,10,11,12}'
    constraint nomad_homes_season_check check (cardinality(season_months) between 1 and 12
      and season_months <@ '{1,2,3,4,5,6,7,8,9,10,11,12}'::smallint[]),
  status text not null default 'draft'
    constraint nomad_homes_status_check check (status in ('draft', 'pending', 'published', 'rejected')),
  reject_reason text constraint nomad_homes_reason_check check (char_length(reject_reason) <= 500),
  edited_after_review boolean not null default false,
  -- Показан на сайте: выключатель хозяина, только у опубликованного.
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
  constraint nomad_homes_active_check check (not is_active or status = 'published')
);
create index if not exists nomad_homes_organizer_idx on public.nomad_homes (organizer_id);
create index if not exists nomad_homes_list_idx on public.nomad_homes (region_id) where status = 'published' and is_active;
create index if not exists nomad_homes_status_idx on public.nomad_homes (status, updated_at);

-- Ночи, когда дом занят (день заезда этой ночи).
create table if not exists public.nomad_home_busy (
  home_id uuid not null references public.nomad_homes (id) on delete cascade,
  day date not null,
  primary key (home_id, day)
);

create table if not exists public.nomad_home_requests (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references public.nomad_homes (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  -- Как дом назывался, когда пришла заявка.
  home_title text not null,
  check_in date not null,
  check_out date not null,
  nights smallint not null constraint nomad_home_requests_nights_check check (nights between 1 and 30),
  guests smallint not null constraint nomad_home_requests_guests_check check (guests between 1 and 30),
  name text not null constraint nomad_home_requests_name_check check (char_length(name) <= 120),
  phone text not null constraint nomad_home_requests_phone_check check (char_length(phone) <= 40),
  comment text constraint nomad_home_requests_comment_check check (char_length(comment) <= 500),
  price_night integer not null,
  total bigint not null,
  status text not null default 'new'
    constraint nomad_home_requests_status_check check (status in ('new', 'accepted', 'rejected', 'cancelled')),
  -- Кто закрыл: хозяин (отказ, отмена принятой) или гость (отмена).
  cancelled_by text constraint nomad_home_requests_cancelled_by_check check (cancelled_by in ('host', 'guest')),
  host_message text constraint nomad_home_requests_message_check check (char_length(host_message) <= 500),
  status_at timestamptz,
  lang text not null default 'ru' constraint nomad_home_requests_lang_check check (lang in ('ru', 'en', 'ky')),
  created_at timestamptz not null default now(),
  constraint nomad_home_requests_dates_check check (check_out > check_in)
);
create index if not exists nomad_home_requests_home_idx on public.nomad_home_requests (home_id, status, check_in);
create index if not exists nomad_home_requests_user_idx on public.nomad_home_requests (user_id, created_at desc);

create table if not exists public.nomad_home_reviews (
  id uuid primary key default gen_random_uuid(),
  -- Один отзыв на заявку.
  request_id uuid not null constraint nomad_home_reviews_request_key unique
    references public.nomad_home_requests (id) on delete cascade,
  home_id uuid not null references public.nomad_homes (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  rating integer not null constraint nomad_home_reviews_rating_check check (rating between 1 and 5),
  text text constraint nomad_home_reviews_text_check check (char_length(text) between 20 and 2000),
  -- Ответ хозяина: один раз.
  reply text constraint nomad_home_reviews_reply_check check (char_length(reply) between 1 and 1000),
  replied_at timestamptz,
  status text not null default 'published'
    constraint nomad_home_reviews_status_check check (status in ('published', 'hidden')),
  lang text not null default 'ru' constraint nomad_home_reviews_lang_check check (lang in ('ru', 'en', 'ky')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists nomad_home_reviews_home_idx on public.nomad_home_reviews (home_id, created_at desc);
create index if not exists nomad_home_reviews_user_idx on public.nomad_home_reviews (user_id);

create table if not exists public.nomad_home_review_reports (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.nomad_home_reviews (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null
    constraint nomad_home_review_reports_reason_check check (reason in ('insult', 'spam', 'off_topic', 'other')),
  comment text constraint nomad_home_review_reports_comment_check check (char_length(comment) <= 1000),
  status text not null default 'new'
    constraint nomad_home_review_reports_status_check check (status in ('new', 'resolved', 'dismissed')),
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  constraint nomad_home_review_reports_once unique (review_id, reporter_id)
);
create index if not exists nomad_home_review_reports_status_idx
  on public.nomad_home_review_reports (status, created_at);

-- Только функции: ни гость, ни вошедший не читают и не пишут таблицы сами
-- (docs/dual-mode.md).
do $$
declare
  _t text;
begin
  foreach _t in array array['nomad_home_applications', 'nomad_homes', 'nomad_home_busy', 'nomad_home_requests',
    'nomad_home_reviews', 'nomad_home_review_reports'] loop
    execute format('alter table public.%I enable row level security', _t);
    execute format('revoke all on public.%I from public, anon, authenticated', _t);
    execute format('grant all on public.%I to service_role', _t);
  end loop;
end
$$;

-- ====================================================================
-- «Дом кочевника» — не вид тура
-- ====================================================================
do $$
declare
  _home uuid := (select id from public.categories where slug = 'type-nomad-home');
  _excursions uuid := coalesce(
    (select id from public.categories where slug = 'excursions'),
    (select id from public.categories where name_ru = 'Экскурсии' order by sort_order limit 1));
  _tours uuid[];
begin
  if _home is null then
    return;
  end if;
  -- Туры, у которых других видов нет, — в «Экскурсии» («Ночь в юрте» на
  -- 7 декабря 2026 — единственный такой, это пример).
  select coalesce(array_agg(tc.tour_id), '{}') into _tours
  from public.tour_categories tc
  where tc.category_id = _home
    and not exists (select 1 from public.tour_categories o where o.tour_id = tc.tour_id and o.category_id <> _home);
  delete from public.tour_categories where category_id = _home;
  if _excursions is not null and cardinality(_tours) > 0 then
    insert into public.tour_categories (tour_id, category_id)
    select x, _excursions from unnest(_tours) x
    on conflict do nothing;
  end if;
end
$$;

update public.categories
set synonyms = (select array_agg(distinct s) from unnest(coalesce(synonyms, '{}') || array[
  'Юрта', 'Юрты', 'Ночь в юрте', 'Гостевой дом', 'Жильё', 'Ночлег']) s)
where slug = 'type-nomad-home';

create or replace function public._tour_categories_not_home()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if exists (select 1 from public.categories c where c.id = new.category_id and c.slug = 'type-nomad-home') then
    raise exception 'category_is_homes: «Дом кочевника» — отдельный раздел, а не вид тура. Выберите другой вид'
      using errcode = '22023', hint = 'category_is_homes';
  end if;
  return new;
end
$function$;
drop trigger if exists tour_categories_not_home on public.tour_categories;
create trigger tour_categories_not_home before insert or update of category_id on public.tour_categories
  for each row execute function public._tour_categories_not_home();

-- ====================================================================
-- Фото
-- ====================================================================
create or replace function public.home_media_path(_url text)
returns text
language sql
immutable
set search_path = public
as $$
  select nullif(substring(_url from '/storage/v1/object/public/nomad-homes/([^?#]+)'), '')
$$;

-- Файл загружен в папку одного из _owners, лежит в бакете, это фото до 10 МБ.
create or replace function public._home_media_check(_url text, _owners uuid[])
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _path text := public.home_media_path(_url);
  _meta jsonb;
begin
  if _path is null or not exists (
    select 1 from unnest(_owners) as o(uid)
    where o.uid is not null and _path like o.uid::text || '/%'
  ) then
    raise exception 'homes_invalid_photo: Загрузите фото через эту страницу' using errcode = '22023', hint = 'homes_invalid_photo';
  end if;
  select coalesce(o.metadata, '{}'::jsonb) into _meta
  from storage.objects o where o.bucket_id = 'nomad-homes' and o.name = _path;
  if not found then
    raise exception 'homes_invalid_photo: Файл не найден — загрузите фото ещё раз' using errcode = '22023', hint = 'homes_invalid_photo';
  end if;
  if (_meta ->> 'mimetype' is not null and lower(_meta ->> 'mimetype') not in ('image/jpeg', 'image/png', 'image/webp'))
    or coalesce(nullif(_meta ->> 'size', '')::bigint, 0) > 10 * 1024 * 1024 then
    raise exception 'homes_invalid_photo: Фото — только JPG, PNG или WebP, до 10 МБ' using errcode = '22023', hint = 'homes_invalid_photo';
  end if;
end
$$;

-- Файл бакета нужен дому или заявке хозяина: такой не удаляют.
create or replace function public.home_media_used(_path text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.nomad_homes h, unnest(h.photos) p(url) where public.home_media_path(p.url) = _path
  ) or exists (
    select 1 from public.nomad_home_applications a, unnest(a.photos) p(url) where public.home_media_path(p.url) = _path
  )
$$;

-- Загружать может организатор (заявка «Сдавать дом» и дома) и персонал.
create or replace function public.home_media_upload_allowed()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and public.is_active_user(auth.uid())
    and (public.is_moderator() or (public._homes_on() and public.is_organizer()))
$$;

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('nomad-homes', 'nomad-homes', true, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;
  end if;
end
$$;

drop policy if exists "nomad homes own insert" on storage.objects;
create policy "nomad homes own insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'nomad-homes'
    and (storage.foldername(name))[1] = auth.uid()::text
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
    and (metadata is null or lower(metadata ->> 'mimetype') in ('image/jpeg', 'image/png', 'image/webp'))
    and public.home_media_upload_allowed()
  );

drop policy if exists "nomad homes read" on storage.objects;
create policy "nomad homes read" on storage.objects for select to authenticated
  using (
    bucket_id = 'nomad-homes'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_moderator())
  );

drop policy if exists "nomad homes delete" on storage.objects;
create policy "nomad homes delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'nomad-homes'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_moderator())
    and not public.home_media_used(name)
  );

-- Удаление аккаунта: дома и заявки уходят каскадом, файлы — в очередь
-- storage_purge (docs/account-deletion.md). Свой триггер, а не правка
-- _profiles_forget.
create or replace function public._profiles_forget_homes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if to_regclass('storage.objects') is not null then
    insert into public.storage_purge (bucket, path)
    select 'nomad-homes', o.name from storage.objects o
    where o.bucket_id = 'nomad-homes' and o.name like old.id::text || '/%'
    on conflict (bucket, path) do nothing;
  end if;
  return old;
end
$$;
drop trigger if exists profiles_forget_homes on public.profiles;
create trigger profiles_forget_homes
  before delete on public.profiles
  for each row execute function public._profiles_forget_homes();

-- ====================================================================
-- Общее
-- ====================================================================
-- Организатор вошедшего, если его заявку «Сдавать дом» одобрили.
create or replace function public._home_host_org()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _org uuid;
begin
  perform public._homes_assert_on();
  select o.id into _org from public.organizer_profiles o where o.user_id = _uid;
  if _org is null or not exists (
    select 1 from public.nomad_home_applications a where a.user_id = _uid and a.status = 'approved'
  ) then
    raise exception 'homes_host_only: Добавлять дома могут организаторы, чью заявку одобрили'
      using errcode = '42501', hint = 'homes_host_only';
  end if;
  return _org;
end
$$;

create or replace function public._home_region_name(_region uuid, _lang text)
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

create or replace function public._home_visible(h public.nomad_homes)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select h.status = 'published' and h.is_active and exists (
    select 1 from public.organizer_profiles o
    join public.profiles p on p.id = o.user_id
    where o.id = h.organizer_id and p.status = 'active'
  )
$$;

-- Карточка дома в списке.
create or replace function public._home_card(h public.nomad_homes, _lang text)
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
    'region', public._home_region_name(h.region_id, _lang),
    'place', h.place,
    'photo', h.photos[1],
    'price_night', h.price_night,
    'max_guests', h.max_guests,
    'rooms', h.rooms,
    'min_nights', h.min_nights,
    'amenities', to_jsonb(h.amenities),
    'season_months', to_jsonb(h.season_months),
    'rating_avg', h.rating_avg,
    'rating_count', h.rating_count,
    'is_sample', h.is_sample
  )
$$;

-- Ночи [_in, _out) свободны: нет занятых дней и принятых заявок.
create or replace function public._home_dates_free(_home uuid, _in date, _out date, _except uuid default null)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (
    select 1 from public.nomad_home_busy b where b.home_id = _home and b.day >= _in and b.day < _out
  ) and not exists (
    select 1 from public.nomad_home_requests r
    where r.home_id = _home and r.status = 'accepted' and r.check_in < _out and _in < r.check_out
      and r.id is distinct from _except
  )
$$;

-- Занятые ночи дома от сегодня на год вперёд: отмеченные хозяином и принятые заявки.
create or replace function public._home_busy_days(_home uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with today as (select (now() at time zone 'Asia/Bishkek')::date as d)
  select coalesce(jsonb_agg(x.day order by x.day), '[]'::jsonb)
  from (
    select b.day from public.nomad_home_busy b, today
    where b.home_id = _home and b.day >= today.d and b.day <= today.d + 366
    union
    select g::date from public.nomad_home_requests r, today,
      generate_series(greatest(r.check_in, today.d), r.check_out - 1, interval '1 day') g
    where r.home_id = _home and r.status = 'accepted' and r.check_out > today.d
  ) x
$$;

-- ====================================================================
-- Заявка «Сдавать дом кочевника»
-- ====================================================================
-- p: region_id, place, about, whatsapp, photos (1–5), lang.
create or replace function public.submit_home_host_application(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _d jsonb := coalesce(p, '{}'::jsonb);
  _org uuid;
  _region uuid;
  _place text := btrim(coalesce(_d ->> 'place', ''));
  _about text := btrim(coalesce(_d ->> 'about', ''));
  _wa text := public.wa_digits(_d ->> 'whatsapp');
  _photos text[] := public.shop_text_list(_d -> 'photos');
  _photo text;
  _id uuid;
begin
  perform public._homes_assert_on();
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'homes_invalid_data: Нет данных' using errcode = '22023', hint = 'homes_invalid_data';
  end if;
  select o.id into _org from public.organizer_profiles o where o.user_id = _uid;
  if _org is null then
    raise exception 'homes_organizer_only: Сначала создайте профиль организатора' using errcode = '42501', hint = 'homes_organizer_only';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('home-host-application:' || _uid, 0));
  if exists (select 1 from public.nomad_home_applications a where a.user_id = _uid and a.status = 'approved') then
    raise exception 'homes_host_exists: Вашу заявку уже одобрили — добавляйте дома' using errcode = '23505', hint = 'homes_host_exists';
  end if;
  if exists (select 1 from public.nomad_home_applications a where a.user_id = _uid and a.status = 'new') then
    raise exception 'homes_application_open: Ваша заявка уже на рассмотрении' using errcode = '23505', hint = 'homes_application_open';
  end if;
  if (select count(*) from public.nomad_home_applications a
      where a.user_id = _uid and a.created_at > now() - interval '24 hours') >= 3 then
    raise exception 'homes_rate_limited: Слишком много заявок за день. Попробуйте завтра' using errcode = '54000', hint = 'homes_rate_limited';
  end if;

  if coalesce(_d ->> 'region_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select r.id into _region from public.regions r where r.id = (_d ->> 'region_id')::uuid;
  end if;
  if _region is null then
    raise exception 'homes_invalid_region: Выберите регион' using errcode = '22023', hint = 'homes_invalid_region';
  end if;
  if char_length(_place) not between 2 and 120 then
    raise exception 'homes_invalid_place: Укажите, где дом: село или урочище, до 120 символов'
      using errcode = '22023', hint = 'homes_invalid_place';
  end if;
  if char_length(_about) not between 20 and 1000 then
    raise exception 'homes_invalid_about: Расскажите о доме: от 20 до 1000 символов' using errcode = '22023', hint = 'homes_invalid_about';
  end if;
  if _wa is null then
    raise exception 'homes_invalid_whatsapp: WhatsApp — номер с кодом страны, например +996 555 123 456'
      using errcode = '22023', hint = 'homes_invalid_whatsapp';
  end if;
  if cardinality(_photos) not between 1 and 5 then
    raise exception 'homes_invalid_photos: Приложите от 1 до 5 фото дома' using errcode = '22023', hint = 'homes_invalid_photos';
  end if;
  foreach _photo in array _photos loop
    perform public._home_media_check(_photo, array[_uid]);
  end loop;

  insert into public.nomad_home_applications (user_id, organizer_id, region_id, place, about, whatsapp, photos, lang)
  values (_uid, _org, _region, _place, _about, _wa, _photos, public.shop_lang(_d ->> 'lang'))
  returning id into _id;
  return _id;
end
$$;

-- Новая заявка — администраторам и модераторам в Telegram.
create or replace function public._home_application_new_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _staff record;
  _account text;
begin
  select coalesce('@' || p.username, p.name) into _account from public.profiles p where p.id = new.user_id;
  for _staff in
    select p.id from public.profiles p
    where (p.is_admin or p.is_moderator) and p.status = 'active' and p.id <> new.user_id
  loop
    perform public.shop_account_notify(_staff.id, 'home_application_new',
      'home_app:' || new.id || ':new:' || _staff.id, 'ru',
      jsonb_build_object('application_id', new.id, 'place', new.place, 'account', _account,
        'region', public._home_region_name(new.region_id, 'ru')));
  end loop;
  return null;
end
$$;
drop trigger if exists nomad_home_applications_notify on public.nomad_home_applications;
create trigger nomad_home_applications_notify
  after insert on public.nomad_home_applications
  for each row execute function public._home_application_new_notify();

-- Состояние для страницы «Сдавать дом кочевника».
create or replace function public.my_home_host_application()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _a public.nomad_home_applications;
begin
  select * into _a from public.nomad_home_applications a where a.user_id = _uid
  order by (a.status = 'approved') desc, a.created_at desc limit 1;
  return jsonb_build_object(
    'open', public._homes_on(),
    'organizer', exists (select 1 from public.organizer_profiles o where o.user_id = _uid),
    'is_host', coalesce(_a.status = 'approved', false),
    'application', case when _a.id is null then null else jsonb_build_object(
      'id', _a.id, 'status', _a.status, 'reject_reason', _a.reject_reason, 'region_id', _a.region_id,
      'place', _a.place, 'about', _a.about, 'whatsapp', _a.whatsapp, 'photos', to_jsonb(_a.photos),
      'created_at', _a.created_at, 'reviewed_at', _a.reviewed_at) end
  );
end
$$;

create or replace function public.staff_home_host_applications(p_status text default null)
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
      'organizer_name', o.display_name,
      'organizer_slug', o.slug,
      'region', public._home_region_name(a.region_id, 'ru'),
      'reviewer', (select r.name from public.profiles r where r.id = a.reviewed_by),
      'homes', (select count(*) from public.nomad_homes h where h.organizer_id = a.organizer_id)
    ) order by a.created_at desc, a.id)
    from (
      select x.* from public.nomad_home_applications x
      where p_status is null or x.status = p_status
      order by x.created_at desc, x.id
      limit 300
    ) a
    join public.profiles p on p.id = a.user_id
    left join auth.users u on u.id = a.user_id
    left join public.organizer_profiles o on o.id = a.organizer_id
  ), '[]'::jsonb);
end
$$;

create or replace function public.staff_review_home_host_application(p_id uuid, p_approve boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _a public.nomad_home_applications;
  _reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into _a from public.nomad_home_applications a where a.id = p_id for update;
  if not found then
    raise exception 'homes_application_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'homes_application_not_found';
  end if;
  if _a.status <> 'new' or p_approve is null then
    raise exception 'homes_application_transition: Заявка уже рассмотрена. Обновите страницу'
      using errcode = '22023', hint = 'homes_application_transition';
  end if;
  if not p_approve then
    if _reason is null or char_length(_reason) > 500 then
      raise exception 'homes_reason_required: Укажите причину, до 500 символов' using errcode = '22023', hint = 'homes_reason_required';
    end if;
  elsif not public.is_active_user(_a.user_id)
    or not exists (select 1 from public.organizer_profiles o where o.user_id = _a.user_id) then
    raise exception 'homes_account_not_found: Аккаунт заявителя заблокирован, удалён или уже не организатор'
      using errcode = 'P0002', hint = 'homes_account_not_found';
  end if;

  update public.nomad_home_applications
  set status = case when p_approve then 'approved' else 'rejected' end,
      reject_reason = case when p_approve then null else _reason end,
      reviewed_by = _uid, reviewed_at = now(), updated_at = now()
  where id = p_id;
  perform public.log_admin_action(
    case when p_approve then 'homes.application.approve' else 'homes.application.reject' end,
    'nomad_home_application', p_id,
    jsonb_build_object('status', _a.status, 'place', _a.place),
    jsonb_build_object('status', case when p_approve then 'approved' else 'rejected' end, 'reason', _reason));
  perform public.shop_account_notify(_a.user_id, 'home_application_result',
    'home_app:' || p_id || ':' || case when p_approve then 'approved' else 'rejected' end, _a.lang,
    jsonb_build_object('application_id', p_id, 'place', _a.place, 'approved', p_approve, 'reason', _reason));
end
$$;

-- ====================================================================
-- Дома хозяина
-- ====================================================================
-- Читает и проверяет форму дома. Фото — загрузки _owner (или уже стоящие в доме).
create or replace function public._home_parse(p jsonb, _owner uuid, _old public.nomad_homes)
returns public.nomad_homes
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _d jsonb := coalesce(p, '{}'::jsonb);
  _r public.nomad_homes;
  _photo text;
  _num text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'homes_invalid_data: Нет данных' using errcode = '22023', hint = 'homes_invalid_data';
  end if;
  _r.kind := btrim(coalesce(_d ->> 'kind', ''));
  if _r.kind not in ('yurt', 'yurt_camp', 'guest_house', 'village_house', 'cabin') then
    raise exception 'homes_invalid_kind: Выберите, что вы сдаёте' using errcode = '22023', hint = 'homes_invalid_kind';
  end if;
  _r.title := btrim(coalesce(_d ->> 'title', ''));
  _r.title_en := nullif(btrim(coalesce(_d ->> 'title_en', '')), '');
  _r.title_ky := nullif(btrim(coalesce(_d ->> 'title_ky', '')), '');
  if char_length(_r.title) not between 3 and 120
    or char_length(coalesce(_r.title_en, 'xxx')) not between 3 and 120
    or char_length(coalesce(_r.title_ky, 'xxx')) not between 3 and 120 then
    raise exception 'homes_invalid_title: Название — от 3 до 120 символов' using errcode = '22023', hint = 'homes_invalid_title';
  end if;
  _r.description := btrim(coalesce(_d ->> 'description', ''));
  _r.description_en := nullif(btrim(coalesce(_d ->> 'description_en', '')), '');
  _r.description_ky := nullif(btrim(coalesce(_d ->> 'description_ky', '')), '');
  if char_length(_r.description) > 5000 or char_length(coalesce(_r.description_en, '')) > 5000
    or char_length(coalesce(_r.description_ky, '')) > 5000 then
    raise exception 'homes_invalid_description: Описание — до 5000 символов' using errcode = '22023', hint = 'homes_invalid_description';
  end if;

  if coalesce(_d ->> 'region_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select r.id into _r.region_id from public.regions r where r.id = (_d ->> 'region_id')::uuid;
  end if;
  if _r.region_id is null then
    raise exception 'homes_invalid_region: Выберите регион' using errcode = '22023', hint = 'homes_invalid_region';
  end if;
  if nullif(_d ->> 'location_id', '') is not null then
    if (_d ->> 'location_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select l.id into _r.location_id from public.locations l
      where l.id = (_d ->> 'location_id')::uuid and l.region_id = _r.region_id;
    end if;
    if _r.location_id is null then
      raise exception 'homes_invalid_location: Место не из этого региона' using errcode = '22023', hint = 'homes_invalid_location';
    end if;
  end if;
  _r.place := nullif(btrim(coalesce(_d ->> 'place', '')), '');
  _r.address := nullif(btrim(coalesce(_d ->> 'address', '')), '');
  _r.rules := nullif(btrim(coalesce(_d ->> 'rules', '')), '');
  if char_length(coalesce(_r.place, '')) > 120 or char_length(coalesce(_r.address, '')) > 300
    or char_length(coalesce(_r.rules, '')) > 1000 then
    raise exception 'homes_invalid_text: Место — до 120 символов, адрес — до 300, правила — до 1000'
      using errcode = '22023', hint = 'homes_invalid_text';
  end if;
  if nullif(btrim(coalesce(_d ->> 'whatsapp', '')), '') is not null then
    _r.whatsapp := public.wa_digits(_d ->> 'whatsapp');
    if _r.whatsapp is null then
      raise exception 'homes_invalid_whatsapp: WhatsApp — номер с кодом страны, например +996 555 123 456'
        using errcode = '22023', hint = 'homes_invalid_whatsapp';
    end if;
  end if;

  _r.photos := public.shop_text_list(_d -> 'photos');
  if cardinality(_r.photos) > 12 then
    raise exception 'homes_invalid_photos: Не больше 12 фото' using errcode = '22023', hint = 'homes_invalid_photos';
  end if;
  foreach _photo in array _r.photos loop
    if _old.id is null or not (_photo = any (_old.photos)) then
      perform public._home_media_check(_photo, array[_owner]);
    end if;
  end loop;

  -- Числа: целые в своих пределах.
  foreach _num in array array['max_guests', 'rooms', 'price_night', 'min_nights'] loop
    if coalesce(_d ->> _num, '') !~ '^[0-9]{1,7}$' then
      raise exception 'homes_invalid_numbers: Проверьте гостей, комнаты, цену и минимум ночей'
        using errcode = '22023', hint = 'homes_invalid_numbers';
    end if;
  end loop;
  if (_d ->> 'max_guests')::integer not between 1 and 30 or (_d ->> 'rooms')::integer not between 1 and 30
    or (_d ->> 'min_nights')::integer not between 1 and 30 then
    raise exception 'homes_invalid_numbers: Гостей и комнат — от 1 до 30, минимум ночей — от 1 до 30'
      using errcode = '22023', hint = 'homes_invalid_numbers';
  end if;
  if (_d ->> 'price_night')::integer not between 100 and 1000000 then
    raise exception 'homes_invalid_price: Цена за ночь — от 100 до 1 000 000 сом' using errcode = '22023', hint = 'homes_invalid_price';
  end if;
  _r.max_guests := (_d ->> 'max_guests')::integer;
  _r.rooms := (_d ->> 'rooms')::integer;
  _r.price_night := (_d ->> 'price_night')::integer;
  _r.min_nights := (_d ->> 'min_nights')::integer;

  _r.amenities := public.shop_text_list(_d -> 'amenities');
  if not (_r.amenities <@ array['breakfast', 'dinner', 'banya', 'hot_shower', 'indoor_toilet', 'wifi', 'mobile_signal',
      'electricity', 'heating', 'parking', 'horse_ride', 'transfer', 'kitchen']::text[]) then
    raise exception 'homes_invalid_amenities: Неизвестное удобство' using errcode = '22023', hint = 'homes_invalid_amenities';
  end if;
  begin
    _r.check_in_time := coalesce(nullif(_d ->> 'check_in_time', ''), '14:00')::time;
    _r.check_out_time := coalesce(nullif(_d ->> 'check_out_time', ''), '12:00')::time;
  exception when others then
    raise exception 'homes_invalid_times: Время заезда и выезда — например, 14:00' using errcode = '22023', hint = 'homes_invalid_times';
  end;
  _r.kids_ok := case when jsonb_typeof(_d -> 'kids_ok') = 'boolean' then (_d ->> 'kids_ok')::boolean else true end;
  _r.pets_ok := case when jsonb_typeof(_d -> 'pets_ok') = 'boolean' then (_d ->> 'pets_ok')::boolean else false end;
  begin
    select coalesce(array_agg(distinct m::smallint order by m::smallint), '{}') into _r.season_months
    from jsonb_array_elements_text(case when jsonb_typeof(_d -> 'season_months') = 'array'
      then _d -> 'season_months' else '[1,2,3,4,5,6,7,8,9,10,11,12]'::jsonb end) m;
  exception when others then
    _r.season_months := '{}';
  end;
  if cardinality(_r.season_months) = 0 or not (_r.season_months <@ '{1,2,3,4,5,6,7,8,9,10,11,12}'::smallint[]) then
    raise exception 'homes_invalid_season: Отметьте месяцы, когда дом принимает гостей'
      using errcode = '22023', hint = 'homes_invalid_season';
  end if;
  return _r;
end
$$;

-- Новый дом (p_id пустой) или правка своего. Опубликованный остаётся на
-- сайте; если поменялись тексты, фото, вид или место — дом снова попадает
-- модератору (edited_after_review). Возвращает {id, slug, status}.
create or replace function public.host_save_home(p_id uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _org uuid := public._home_host_org();
  _uid uuid := auth.uid();
  _old public.nomad_homes;
  _r public.nomad_homes;
  _base text;
  _slug text;
  _n integer := 1;
  _reviewable boolean;
begin
  if p_id is not null then
    select * into _old from public.nomad_homes h where h.id = p_id and h.organizer_id = _org for update;
    if not found then
      raise exception 'homes_not_found: Дом не найден' using errcode = 'P0002', hint = 'homes_not_found';
    end if;
  end if;
  _r := public._home_parse(p, _uid, _old);

  if _old.id is null then
    if (select count(*) from public.nomad_homes h where h.organizer_id = _org) >= 20 then
      raise exception 'homes_too_many: Не больше 20 домов у одного организатора' using errcode = '54000', hint = 'homes_too_many';
    end if;
    _base := coalesce(nullif(left(public.slugify(_r.title), 70), ''), 'dom');
    _slug := _base;
    while exists (select 1 from public.nomad_homes h where h.slug = _slug) loop
      _n := _n + 1;
      _slug := _base || '-' || _n;
    end loop;
    insert into public.nomad_homes (organizer_id, slug, kind, title, title_en, title_ky, description, description_en,
      description_ky, region_id, location_id, place, address, whatsapp, photos, max_guests, rooms, price_night,
      min_nights, amenities, check_in_time, check_out_time, kids_ok, pets_ok, rules, season_months)
    values (_org, _slug, _r.kind, _r.title, _r.title_en, _r.title_ky, _r.description, _r.description_en,
      _r.description_ky, _r.region_id, _r.location_id, _r.place, _r.address, _r.whatsapp, _r.photos, _r.max_guests,
      _r.rooms, _r.price_night, _r.min_nights, _r.amenities, _r.check_in_time, _r.check_out_time, _r.kids_ok,
      _r.pets_ok, _r.rules, _r.season_months)
    returning * into _r;
    return jsonb_build_object('id', _r.id, 'slug', _r.slug, 'status', _r.status);
  end if;

  _reviewable := _old.status = 'published' and (
    (_r.kind, _r.title, _r.title_en, _r.title_ky, _r.description, _r.description_en, _r.description_ky,
      _r.region_id, _r.location_id, _r.place, _r.rules, _r.photos)
    is distinct from
    (_old.kind, _old.title, _old.title_en, _old.title_ky, _old.description, _old.description_en, _old.description_ky,
      _old.region_id, _old.location_id, _old.place, _old.rules, _old.photos));
  update public.nomad_homes
  set kind = _r.kind, title = _r.title, title_en = _r.title_en, title_ky = _r.title_ky,
      description = _r.description, description_en = _r.description_en, description_ky = _r.description_ky,
      region_id = _r.region_id, location_id = _r.location_id, place = _r.place, address = _r.address,
      whatsapp = _r.whatsapp, photos = _r.photos, max_guests = _r.max_guests, rooms = _r.rooms,
      price_night = _r.price_night, min_nights = _r.min_nights, amenities = _r.amenities,
      check_in_time = _r.check_in_time, check_out_time = _r.check_out_time, kids_ok = _r.kids_ok,
      pets_ok = _r.pets_ok, rules = _r.rules, season_months = _r.season_months,
      edited_after_review = edited_after_review or _reviewable,
      updated_at = now()
  where id = p_id
  returning * into _r;
  return jsonb_build_object('id', _r.id, 'slug', _r.slug, 'status', _r.status,
    'edited_after_review', _r.edited_after_review);
end
$$;

-- Черновик или отклонённый — на проверку: нужно 3 фото и Telegram (туда
-- приходят заявки).
create or replace function public.host_submit_home(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _org uuid := public._home_host_org();
  _h public.nomad_homes;
begin
  select * into _h from public.nomad_homes h where h.id = p_id and h.organizer_id = _org for update;
  if not found then
    raise exception 'homes_not_found: Дом не найден' using errcode = 'P0002', hint = 'homes_not_found';
  end if;
  if _h.status not in ('draft', 'rejected') then
    raise exception 'homes_transition: Дом уже на проверке или опубликован. Обновите страницу'
      using errcode = '22023', hint = 'homes_transition';
  end if;
  if cardinality(_h.photos) < 3 then
    raise exception 'homes_photos_required: Добавьте хотя бы 3 фото' using errcode = '22023', hint = 'homes_photos_required';
  end if;
  if char_length(_h.description) < 50 then
    raise exception 'homes_description_required: Расскажите о доме подробнее: от 50 символов'
      using errcode = '22023', hint = 'homes_description_required';
  end if;
  if not public.telegram_connected(auth.uid()) then
    raise exception 'homes_telegram_required: Подключите Telegram — туда придут заявки гостей'
      using errcode = '42501', hint = 'homes_telegram_required';
  end if;
  update public.nomad_homes
  set status = 'pending', submitted_at = now(), reject_reason = null, updated_at = now()
  where id = p_id;
end
$$;

-- Показать или скрыть свой опубликованный дом.
create or replace function public.host_set_home_active(p_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _org uuid := public._home_host_org();
  _h public.nomad_homes;
begin
  select * into _h from public.nomad_homes h where h.id = p_id and h.organizer_id = _org for update;
  if not found then
    raise exception 'homes_not_found: Дом не найден' using errcode = 'P0002', hint = 'homes_not_found';
  end if;
  if coalesce(p_active, false) and _h.status <> 'published' then
    raise exception 'homes_not_published: Показать можно опубликованный дом' using errcode = '22023', hint = 'homes_not_published';
  end if;
  update public.nomad_homes set is_active = coalesce(p_active, false), updated_at = now() where id = p_id;
end
$$;

-- Удалить можно только дом без заявок; с заявками — скрыть.
create or replace function public.host_delete_home(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _org uuid := public._home_host_org();
  _h public.nomad_homes;
begin
  select * into _h from public.nomad_homes h where h.id = p_id and h.organizer_id = _org for update;
  if not found then
    raise exception 'homes_not_found: Дом не найден' using errcode = 'P0002', hint = 'homes_not_found';
  end if;
  if exists (select 1 from public.nomad_home_requests r where r.home_id = p_id) then
    raise exception 'homes_has_requests: У дома есть заявки — его можно только скрыть'
      using errcode = '42501', hint = 'homes_has_requests';
  end if;
  delete from public.nomad_homes where id = p_id;
  insert into public.storage_purge (bucket, path)
  select 'nomad-homes', public.home_media_path(u.url) from unnest(_h.photos) u(url)
  where public.home_media_path(u.url) is not null and not public.home_media_used(public.home_media_path(u.url))
  on conflict (bucket, path) do nothing;
end
$$;

-- Отметить ночи занятыми (p_busy) или свободными: от сегодня на год вперёд.
create or replace function public.host_set_home_busy(p_id uuid, p_days date[], p_busy boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _org uuid := public._home_host_org();
  _today date := (now() at time zone 'Asia/Bishkek')::date;
begin
  if not exists (select 1 from public.nomad_homes h where h.id = p_id and h.organizer_id = _org) then
    raise exception 'homes_not_found: Дом не найден' using errcode = 'P0002', hint = 'homes_not_found';
  end if;
  if p_days is null or cardinality(p_days) > 400 or p_busy is null
    or exists (select 1 from unnest(p_days) d where d is null or d < _today or d > _today + 366) then
    raise exception 'homes_invalid_days: Выберите дни от сегодня на год вперёд' using errcode = '22023', hint = 'homes_invalid_days';
  end if;
  if p_busy then
    insert into public.nomad_home_busy (home_id, day)
    select p_id, d from unnest(p_days) d
    on conflict do nothing;
  else
    delete from public.nomad_home_busy b where b.home_id = p_id and b.day = any (p_days);
  end if;
end
$$;

-- «Мои дома»: все дома хозяина, со счётчиком новых заявок.
create or replace function public.host_homes()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _org uuid := public._home_host_org();
begin
  return coalesce((
    select jsonb_agg(public._home_card(h, 'ru') || jsonb_build_object(
      'status', h.status, 'is_active', h.is_active, 'reject_reason', h.reject_reason,
      'edited_after_review', h.edited_after_review, 'photos_count', cardinality(h.photos),
      'updated_at', h.updated_at,
      'requests_new', (select count(*) from public.nomad_home_requests r where r.home_id = h.id and r.status = 'new'),
      'has_requests', exists (select 1 from public.nomad_home_requests r where r.home_id = h.id))
      order by h.created_at desc, h.id)
    from public.nomad_homes h where h.organizer_id = _org
  ), '[]'::jsonb);
end
$$;

-- Дом для формы хозяина: все поля и занятые ночи.
create or replace function public.host_home(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _org uuid := public._home_host_org();
  _h public.nomad_homes;
begin
  select * into _h from public.nomad_homes h where h.id = p_id and h.organizer_id = _org;
  if not found then
    raise exception 'homes_not_found: Дом не найден' using errcode = 'P0002', hint = 'homes_not_found';
  end if;
  return to_jsonb(_h) - 'organizer_id' - 'reviewed_by'
    || jsonb_build_object(
      'check_in_time', to_char(_h.check_in_time, 'HH24:MI'),
      'check_out_time', to_char(_h.check_out_time, 'HH24:MI'),
      'busy_days', public._home_busy_days(_h.id),
      'marked_days', (select coalesce(jsonb_agg(b.day order by b.day), '[]'::jsonb) from public.nomad_home_busy b
        where b.home_id = _h.id and b.day >= (now() at time zone 'Asia/Bishkek')::date),
      'has_requests', exists (select 1 from public.nomad_home_requests r where r.home_id = _h.id));
end
$$;

-- ====================================================================
-- Модерация домов
-- ====================================================================
-- p_status: 'pending' — на проверке и правки опубликованных; иначе этот статус;
-- пусто — все.
create or replace function public.staff_homes(p_status text default 'pending')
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
      'region', public._home_region_name(h.region_id, 'ru'),
      'check_in_time', to_char(h.check_in_time, 'HH24:MI'),
      'check_out_time', to_char(h.check_out_time, 'HH24:MI'),
      'organizer_name', o.display_name,
      'organizer_slug', o.slug,
      'account', coalesce('@' || p.username, p.name),
      'reviewer', (select r.name from public.profiles r where r.id = h.reviewed_by),
      'requests', (select count(*) from public.nomad_home_requests q where q.home_id = h.id))
      order by h.submitted_at nulls last, h.updated_at, h.id)
    from (
      select x.* from public.nomad_homes x
      where p_status is null
        or (p_status = 'pending' and (x.status = 'pending' or (x.status = 'published' and x.edited_after_review)))
        or (p_status <> 'pending' and x.status = p_status)
      order by x.updated_at desc
      limit 300
    ) h
    join public.organizer_profiles o on o.id = h.organizer_id
    join public.profiles p on p.id = o.user_id
  ), '[]'::jsonb);
end
$$;

-- Решение по дому на проверке, по правкам опубликованного или снятие с сайта.
-- p_updated_at — как дом выглядел у модератора: хозяин успел поправить —
-- homes_home_changed.
create or replace function public.staff_review_home(p_id uuid, p_approve boolean, p_reason text default null,
  p_updated_at timestamptz default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _h public.nomad_homes;
  _reason text := nullif(btrim(coalesce(p_reason, '')), '');
  _user uuid;
  _edit boolean;
begin
  select * into _h from public.nomad_homes h where h.id = p_id for update;
  if not found then
    raise exception 'homes_not_found: Дом не найден' using errcode = 'P0002', hint = 'homes_not_found';
  end if;
  if p_updated_at is not null and _h.updated_at <> p_updated_at then
    raise exception 'homes_home_changed: Хозяин изменил дом, пока вы смотрели. Обновите страницу'
      using errcode = '40001', hint = 'homes_home_changed';
  end if;
  if p_approve is null or (p_approve and not (_h.status = 'pending' or (_h.status = 'published' and _h.edited_after_review)))
    or (not p_approve and _h.status not in ('pending', 'published')) then
    raise exception 'homes_transition: Дом уже рассмотрен. Обновите страницу' using errcode = '22023', hint = 'homes_transition';
  end if;
  if not p_approve and (_reason is null or char_length(_reason) > 500) then
    raise exception 'homes_reason_required: Укажите причину, до 500 символов' using errcode = '22023', hint = 'homes_reason_required';
  end if;
  _edit := _h.status = 'published';

  if p_approve then
    update public.nomad_homes
    set status = 'published', is_active = case when _edit then is_active else true end,
        published_at = coalesce(published_at, now()), edited_after_review = false, reject_reason = null,
        reviewed_by = _uid, reviewed_at = now()
    where id = p_id;
  else
    update public.nomad_homes
    set status = 'rejected', is_active = false, edited_after_review = false, reject_reason = _reason,
        reviewed_by = _uid, reviewed_at = now()
    where id = p_id;
  end if;
  perform public.log_admin_action(
    case when p_approve then 'homes.home.approve' else 'homes.home.reject' end, 'nomad_home', p_id,
    jsonb_build_object('status', _h.status, 'edited_after_review', _h.edited_after_review),
    jsonb_build_object('status', case when p_approve then 'published' else 'rejected' end, 'reason', _reason));

  select o.user_id into _user from public.organizer_profiles o where o.id = _h.organizer_id;
  perform public.shop_account_notify(_user, 'home_reviewed',
    'home_rev:' || p_id || ':' || extract(epoch from clock_timestamp())::text, 'ru',
    jsonb_build_object('home_id', p_id, 'home_title', _h.title, 'home_slug', _h.slug, 'approved', p_approve,
      'edit', _edit, 'reason', _reason));
end
$$;

-- ====================================================================
-- Для всех: список и страница дома
-- ====================================================================
create or replace function public.get_nomad_homes(p_lang text default 'ru', p_region uuid default null,
  p_guests integer default null, p_max_price integer default null, p_kind text default null,
  p_limit integer default 24, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _lang text := public.shop_lang(p_lang);
begin
  if not public._homes_on() then
    return jsonb_build_object('items', '[]'::jsonb, 'total', 0, 'open', false);
  end if;
  return (
    with homes as (
      select h.id, h.is_sample, h.sort_order, h.rating_avg, h.published_at from public.nomad_homes h
      where public._home_visible(h)
        and (p_region is null or h.region_id = p_region)
        and (p_guests is null or h.max_guests >= p_guests)
        and (p_max_price is null or h.price_night <= p_max_price)
        and (p_kind is null or h.kind = p_kind)
    ), page as (
      select x.*, row_number() over (
          order by x.is_sample, x.sort_order, x.rating_avg desc, x.published_at desc nulls last, x.id) as n
      from homes x
      order by n
      limit least(greatest(coalesce(p_limit, 24), 1), 60) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'open', true,
      'total', (select count(*) from homes),
      'items', coalesce((select jsonb_agg(public._home_card(h, _lang) order by p.n)
        from page p join public.nomad_homes h on h.id = p.id), '[]'::jsonb))
  );
end
$$;

-- Страница дома: на сайте — всем; хозяину и персоналу — и не опубликованный
-- (preview). Адреса нет: его видит гость с принятой заявкой.
create or replace function public.get_nomad_home(p_slug text, p_lang text default 'ru')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _lang text := public.shop_lang(p_lang);
  _h public.nomad_homes;
  _o public.organizer_profiles;
  _own boolean;
  _visible boolean;
begin
  select * into _h from public.nomad_homes h where h.slug = btrim(coalesce(p_slug, ''));
  if not found then
    return null;
  end if;
  select * into _o from public.organizer_profiles o where o.id = _h.organizer_id;
  _own := auth.uid() is not null and _o.user_id = auth.uid();
  _visible := public._homes_on() and public._home_visible(_h);
  if not (_visible or _own or public.is_moderator()) then
    return null;
  end if;
  return public._home_card(_h, _lang) || jsonb_build_object(
    'preview', not _visible,
    'status', case when _own or public.is_moderator() then _h.status end,
    'own', _own,
    'description', coalesce(case _lang when 'en' then _h.description_en when 'ky' then _h.description_ky end,
      _h.description),
    'photos', to_jsonb(_h.photos),
    'location', (select jsonb_build_object('id', l.id, 'name',
        coalesce(nullif(l.names ->> _lang, ''), case when _lang = 'en' then nullif(l.name_en, '') end, l.name_ru),
        'lat', l.lat, 'lng', l.lng, 'altitude', l.altitude)
      from public.locations l where l.id = _h.location_id),
    'check_in_time', to_char(_h.check_in_time, 'HH24:MI'),
    'check_out_time', to_char(_h.check_out_time, 'HH24:MI'),
    'kids_ok', _h.kids_ok,
    'pets_ok', _h.pets_ok,
    'rules', _h.rules,
    'busy_days', public._home_busy_days(_h.id),
    'host', jsonb_build_object('name', _o.display_name, 'slug', _o.slug, 'logo_url', _o.logo_url,
      'is_demo', _o.is_demo, 'rating', _o.average_rating),
    'reviews', coalesce((
      select jsonb_agg(jsonb_build_object('id', v.id, 'rating', v.rating, 'text', v.text, 'reply', v.reply,
          'replied_at', v.replied_at, 'created_at', v.created_at,
          'author', coalesce(nullif(split_part(btrim(p.name), ' ', 1), ''), 'Гость'),
          'nights', r.nights, 'stay_month', to_char(r.check_in, 'YYYY-MM'))
        order by v.created_at desc)
      from (select * from public.nomad_home_reviews x where x.home_id = _h.id and x.status = 'published'
            order by x.created_at desc limit 50) v
      join public.nomad_home_requests r on r.id = v.request_id
      left join public.profiles p on p.id = v.user_id
    ), '[]'::jsonb)
  );
end
$$;

-- ====================================================================
-- Заявки гостей
-- ====================================================================
create or replace function public.submit_home_request(p_home uuid, p_check_in date, p_check_out date,
  p_guests integer, p_name text, p_phone text, p_comment text default null, p_lang text default 'ru')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _h public.nomad_homes;
  _host uuid;
  _name text := btrim(coalesce(p_name, ''));
  _phone text := btrim(coalesce(p_phone, ''));
  _comment text := nullif(btrim(coalesce(p_comment, '')), '');
  _tomorrow date := (now() at time zone 'Asia/Bishkek')::date + 1;
  _nights integer;
  _id uuid;
begin
  perform public._homes_assert_on();
  if not exists (select 1 from auth.users u where u.id = _uid and u.email_confirmed_at is not null) then
    raise exception 'email_not_confirmed: Сначала подтвердите email' using errcode = '42501', hint = 'email_not_confirmed';
  end if;
  select * into _h from public.nomad_homes h where h.id = p_home for share;
  if not found or not public._home_visible(_h) then
    raise exception 'homes_unavailable: Этот дом сейчас не принимает заявки' using errcode = 'P0002', hint = 'homes_unavailable';
  end if;
  select o.user_id into _host from public.organizer_profiles o where o.id = _h.organizer_id;
  if _host = _uid then
    raise exception 'homes_own_home: Нельзя оставить заявку на свой дом' using errcode = '42501', hint = 'homes_own_home';
  end if;
  if _h.is_sample then
    raise exception 'homes_sample: Это пример дома — заявку на него оставить нельзя' using errcode = '42501', hint = 'homes_sample';
  end if;

  if p_check_in is null or p_check_out is null or p_check_in < _tomorrow or p_check_in > _tomorrow + 365
    or p_check_out <= p_check_in then
    raise exception 'homes_invalid_dates: Выберите даты заезда и выезда, заезд — не раньше завтра'
      using errcode = '22023', hint = 'homes_invalid_dates';
  end if;
  _nights := p_check_out - p_check_in;
  if _nights > 30 then
    raise exception 'homes_too_long: Не больше 30 ночей' using errcode = '22023', hint = 'homes_too_long';
  end if;
  if _nights < _h.min_nights then
    raise exception 'homes_too_short: Минимум ночей в этом доме — %', _h.min_nights using errcode = '22023', hint = 'homes_too_short';
  end if;
  if exists (select 1 from generate_series(p_check_in, p_check_out - 1, interval '1 day') g
      where not (extract(month from g)::smallint = any (_h.season_months))) then
    raise exception 'homes_out_of_season: В эти даты дом не принимает гостей' using errcode = '22023', hint = 'homes_out_of_season';
  end if;
  if p_guests is null or p_guests < 1 or p_guests > _h.max_guests then
    raise exception 'homes_invalid_guests: В доме — до % гостей', _h.max_guests using errcode = '22023', hint = 'homes_invalid_guests';
  end if;
  if char_length(_name) = 0 or char_length(_name) > 120 then
    raise exception 'homes_invalid_name: Укажите имя' using errcode = '22023', hint = 'homes_invalid_name';
  end if;
  if char_length(_phone) > 40 or char_length(regexp_replace(_phone, '\D', '', 'g')) not between 7 and 15 then
    raise exception 'homes_invalid_phone: Проверьте номер телефона' using errcode = '22023', hint = 'homes_invalid_phone';
  end if;
  if char_length(coalesce(_comment, '')) > 500 then
    raise exception 'homes_comment_too_long: Комментарий — не больше 500 символов' using errcode = '22023', hint = 'homes_comment_too_long';
  end if;
  if not public._home_dates_free(_h.id, p_check_in, p_check_out) then
    raise exception 'homes_dates_busy: Эти даты уже заняты — выберите другие' using errcode = '23P01', hint = 'homes_dates_busy';
  end if;
  if exists (select 1 from public.nomad_home_requests r where r.user_id = _uid and r.home_id = _h.id and r.status = 'new') then
    raise exception 'homes_request_duplicate: Вы уже отправили заявку на этот дом — дождитесь ответа'
      using errcode = '23505', hint = 'homes_request_duplicate';
  end if;
  if (select count(*) from public.nomad_home_requests r
      where r.user_id = _uid and r.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'homes_rate_limited: Слишком много заявок за день. Попробуйте завтра' using errcode = '54000', hint = 'homes_rate_limited';
  end if;

  insert into public.nomad_home_requests (home_id, user_id, home_title, check_in, check_out, nights, guests,
    name, phone, comment, price_night, total, lang)
  values (_h.id, _uid, _h.title, p_check_in, p_check_out, _nights, p_guests, _name, _phone, _comment,
    _h.price_night, _h.price_night::bigint * _nights, public.shop_lang(p_lang))
  returning id into _id;

  perform public.shop_account_notify(_host, 'home_request_new', 'home_req:' || _id || ':new', 'ru',
    jsonb_build_object('request_id', _id, 'home_title', _h.title, 'check_in', p_check_in, 'check_out', p_check_out,
      'nights', _nights, 'guests', p_guests, 'total', _h.price_night::bigint * _nights, 'name', _name,
      'phone', _phone, 'comment', _comment));
  return _id;
end
$$;

-- Заявка, как её видят гость и хозяин.
create or replace function public._home_request_json(r public.nomad_home_requests, _lang text, _for text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', r.id,
    'home_id', r.home_id,
    'home_title', r.home_title,
    'check_in', r.check_in,
    'check_out', r.check_out,
    'nights', r.nights,
    'guests', r.guests,
    'price_night', r.price_night,
    'total', r.total,
    'status', r.status,
    'cancelled_by', r.cancelled_by,
    'host_message', r.host_message,
    'status_at', r.status_at,
    'created_at', r.created_at,
    'review', (select jsonb_build_object('id', v.id, 'rating', v.rating, 'text', v.text, 'reply', v.reply,
        'status', v.status, 'created_at', v.created_at)
      from public.nomad_home_reviews v where v.request_id = r.id)
  ) || case when _for = 'guest' then jsonb_build_object(
    'home', (select public._home_card(h, _lang) from public.nomad_homes h where h.id = r.home_id),
    'can_cancel', r.status = 'new' or (r.status = 'accepted' and r.check_in > (now() at time zone 'Asia/Bishkek')::date),
    'can_review', r.status = 'accepted' and r.check_out <= (now() at time zone 'Asia/Bishkek')::date
      and r.check_out > (now() at time zone 'Asia/Bishkek')::date - 60
      and not exists (select 1 from public.nomad_home_reviews v where v.request_id = r.id),
    -- Адрес и контакты хозяина — когда заявку приняли.
    'contacts', case when r.status = 'accepted' then (
      select jsonb_build_object('address', h.address, 'place', h.place,
        'whatsapp', coalesce(h.whatsapp, public.wa_digits(o.whatsapp), public.wa_digits(o.phone)),
        'phone', o.phone, 'host_name', o.display_name,
        'check_in_time', to_char(h.check_in_time, 'HH24:MI'), 'check_out_time', to_char(h.check_out_time, 'HH24:MI'))
      from public.nomad_homes h join public.organizer_profiles o on o.id = h.organizer_id where h.id = r.home_id) end)
  else jsonb_build_object('name', r.name, 'phone', r.phone, 'comment', r.comment, 'lang', r.lang) end
$$;

create or replace function public.my_home_requests(p_lang text default 'ru')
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
    select jsonb_agg(public._home_request_json(r, public.shop_lang(p_lang), 'guest') order by r.created_at desc, r.id)
    from public.nomad_home_requests r where r.user_id = _uid
  ), '[]'::jsonb);
end
$$;

-- Гость отменяет новую заявку или принятую до заезда.
create or replace function public.cancel_home_request(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _r public.nomad_home_requests;
  _host uuid;
begin
  select * into _r from public.nomad_home_requests r where r.id = p_id and r.user_id = _uid for update;
  if not found then
    raise exception 'homes_request_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'homes_request_not_found';
  end if;
  if not (_r.status = 'new' or (_r.status = 'accepted' and _r.check_in > (now() at time zone 'Asia/Bishkek')::date)) then
    raise exception 'homes_request_transition: Эту заявку уже нельзя отменить. Обновите страницу'
      using errcode = '22023', hint = 'homes_request_transition';
  end if;
  update public.nomad_home_requests set status = 'cancelled', cancelled_by = 'guest', status_at = now() where id = p_id;
  select o.user_id into _host from public.nomad_homes h join public.organizer_profiles o on o.id = h.organizer_id
  where h.id = _r.home_id;
  perform public.shop_account_notify(_host, 'home_request_cancelled', 'home_req:' || p_id || ':cancelled', 'ru',
    jsonb_build_object('request_id', p_id, 'home_title', _r.home_title, 'check_in', _r.check_in,
      'check_out', _r.check_out, 'name', _r.name, 'was', _r.status));
end
$$;

-- «Заявки» хозяина: на все его дома, новые сначала.
create or replace function public.host_home_requests(p_status text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _org uuid := public._home_host_org();
begin
  return coalesce((
    select jsonb_agg(public._home_request_json(r, 'ru', 'host') || jsonb_build_object('home_slug', h.slug)
      order by (r.status = 'new') desc, r.check_in, r.created_at desc)
    from public.nomad_home_requests r
    join public.nomad_homes h on h.id = r.home_id
    where h.organizer_id = _org and (p_status is null or r.status = p_status)
  ), '[]'::jsonb);
end
$$;

-- Хозяин принимает новую заявку, отказывает (с причиной) или отменяет
-- принятую до выезда (с причиной). p_status: accepted | rejected | cancelled.
create or replace function public.host_answer_home_request(p_id uuid, p_status text, p_message text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _org uuid := public._home_host_org();
  _r public.nomad_home_requests;
  _h public.nomad_homes;
  _o public.organizer_profiles;
  _message text := nullif(btrim(coalesce(p_message, '')), '');
begin
  select r.* into _r from public.nomad_home_requests r
  join public.nomad_homes h on h.id = r.home_id
  where r.id = p_id and h.organizer_id = _org
  for update of r;
  if not found then
    raise exception 'homes_request_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'homes_request_not_found';
  end if;
  if not ((_r.status = 'new' and p_status in ('accepted', 'rejected'))
    or (_r.status = 'accepted' and p_status = 'cancelled' and _r.check_out > (now() at time zone 'Asia/Bishkek')::date)) then
    raise exception 'homes_request_transition: Заявка уже обработана. Обновите страницу'
      using errcode = '22023', hint = 'homes_request_transition';
  end if;
  if p_status <> 'accepted' and _message is null then
    raise exception 'homes_message_required: Напишите гостю причину' using errcode = '22023', hint = 'homes_message_required';
  end if;
  if char_length(coalesce(_message, '')) > 500 then
    raise exception 'homes_message_too_long: Сообщение — не больше 500 символов' using errcode = '22023', hint = 'homes_message_too_long';
  end if;
  select * into _h from public.nomad_homes h where h.id = _r.home_id for update;
  if p_status = 'accepted' and not public._home_dates_free(_r.home_id, _r.check_in, _r.check_out, _r.id) then
    raise exception 'homes_dates_busy: Эти даты уже заняты другой заявкой' using errcode = '23P01', hint = 'homes_dates_busy';
  end if;

  update public.nomad_home_requests
  set status = p_status, host_message = _message, status_at = now(),
      cancelled_by = case when p_status = 'cancelled' then 'host' end
  where id = p_id;

  if _r.user_id is not null then
    select * into _o from public.organizer_profiles o where o.id = _h.organizer_id;
    perform public.shop_account_notify(_r.user_id, 'home_request_status', 'home_req:' || p_id || ':' || p_status,
      _r.lang, jsonb_build_object('request_id', p_id, 'status', p_status, 'home_title',
        public.shop_text(_r.lang, _h.title, _h.title_en, _h.title_ky), 'home_slug', _h.slug,
        'check_in', _r.check_in, 'check_out', _r.check_out, 'nights', _r.nights, 'guests', _r.guests,
        'total', _r.total, 'message', _message,
        'address', case when p_status = 'accepted' then coalesce(_h.address, _h.place) end,
        'whatsapp', case when p_status = 'accepted'
          then coalesce(_h.whatsapp, public.wa_digits(_o.whatsapp), public.wa_digits(_o.phone)) end));
  end if;
end
$$;

-- Персонал: все заявки (только просмотр).
create or replace function public.staff_home_requests(p_status text default null)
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
    select jsonb_agg(public._home_request_json(r, 'ru', 'host') || jsonb_build_object('home_slug', h.slug,
        'organizer_name', o.display_name) order by r.created_at desc)
    from public.nomad_home_requests r
    join public.nomad_homes h on h.id = r.home_id
    join public.organizer_profiles o on o.id = h.organizer_id
    where r.id in (select x.id from public.nomad_home_requests x where p_status is null or x.status = p_status
                   order by x.created_at desc limit 300)
  ), '[]'::jsonb);
end
$$;

-- ====================================================================
-- Отзывы
-- ====================================================================
create or replace function public._home_recalc(_home uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.nomad_homes h
  set rating_avg = coalesce(x.average, 0), rating_count = x.total
  from (
    select round(avg(v.rating), 1) as average, count(*)::integer as total
    from public.nomad_home_reviews v where v.home_id = _home and v.status = 'published'
  ) x
  where h.id = _home
$$;

create or replace function public._home_reviews_recalc()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform public._home_recalc(old.home_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform public._home_recalc(new.home_id);
  end if;
  return null;
end
$$;
drop trigger if exists nomad_home_reviews_recalc on public.nomad_home_reviews;
create trigger nomad_home_reviews_recalc
  after insert or delete or update of rating, status, home_id on public.nomad_home_reviews
  for each row execute function public._home_reviews_recalc();

create or replace function public._home_review_text(p_rating integer, p_text text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  _text text := nullif(btrim(coalesce(p_text, '')), '');
begin
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'homes_review_invalid_rating: Поставьте оценку от 1 до 5' using errcode = '22023', hint = 'homes_review_invalid_rating';
  end if;
  if _text is not null and char_length(_text) not between 20 and 2000 then
    raise exception 'homes_review_invalid_text: Текст отзыва — от 20 до 2000 символов' using errcode = '22023', hint = 'homes_review_invalid_text';
  end if;
  return _text;
end
$$;

-- Гость оценивает дом по своей принятой заявке после выезда, 60 дней.
create or replace function public.submit_home_review(p_request uuid, p_rating integer, p_text text default null,
  p_lang text default 'ru')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _r public.nomad_home_requests;
  _h public.nomad_homes;
  _host uuid;
  _text text;
  _today date := (now() at time zone 'Asia/Bishkek')::date;
  _id uuid;
begin
  select * into _r from public.nomad_home_requests r where r.id = p_request and r.user_id = _uid for update;
  if not found then
    raise exception 'homes_request_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'homes_request_not_found';
  end if;
  select * into _h from public.nomad_homes h where h.id = _r.home_id;
  select o.user_id into _host from public.organizer_profiles o where o.id = _h.organizer_id;
  if _r.status <> 'accepted' or _r.check_out > _today then
    raise exception 'homes_review_not_yet: Отзыв можно оставить после выезда по принятой заявке'
      using errcode = '42501', hint = 'homes_review_not_yet';
  end if;
  if _r.check_out <= _today - 60 then
    raise exception 'homes_review_too_late: Срок, когда можно оставить отзыв, истёк' using errcode = '42501', hint = 'homes_review_too_late';
  end if;
  if exists (select 1 from public.nomad_home_reviews v where v.request_id = _r.id) then
    raise exception 'homes_review_duplicate: Вы уже оставили отзыв по этой заявке' using errcode = '23505', hint = 'homes_review_duplicate';
  end if;
  _text := public._home_review_text(p_rating, p_text);
  insert into public.nomad_home_reviews (request_id, home_id, user_id, rating, text, lang)
  values (_r.id, _r.home_id, _uid, p_rating, _text, public.shop_lang(p_lang))
  returning id into _id;
  perform public.shop_account_notify(_host, 'home_review_new', 'home_review:' || _id, 'ru',
    jsonb_build_object('review_id', _id, 'rating', p_rating, 'text', _text, 'home_title', _h.title));
  return _id;
exception when unique_violation then
  raise exception 'homes_review_duplicate: Вы уже оставили отзыв по этой заявке' using errcode = '23505', hint = 'homes_review_duplicate';
end
$$;

-- Автор правит отзыв 7 дней.
create or replace function public.update_home_review(p_id uuid, p_rating integer, p_text text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _v public.nomad_home_reviews;
begin
  select * into _v from public.nomad_home_reviews v where v.id = p_id and v.user_id = _uid for update;
  if not found then
    raise exception 'homes_review_not_found: Отзыв не найден' using errcode = 'P0002', hint = 'homes_review_not_found';
  end if;
  if _v.created_at < now() - interval '7 days' then
    raise exception 'homes_review_edit_too_late: Срок, когда можно изменить отзыв, истёк'
      using errcode = '42501', hint = 'homes_review_edit_too_late';
  end if;
  update public.nomad_home_reviews
  set rating = p_rating, text = public._home_review_text(p_rating, p_text), updated_at = now()
  where id = p_id;
end
$$;

-- Отзывы о домах хозяина.
create or replace function public.host_home_reviews()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _org uuid := public._home_host_org();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', v.id, 'home_id', v.home_id, 'home_title', h.title, 'rating', v.rating,
        'text', v.text, 'reply', v.reply, 'replied_at', v.replied_at, 'status', v.status, 'created_at', v.created_at,
        'author', coalesce(nullif(split_part(btrim(p.name), ' ', 1), ''), 'Гость'),
        'check_in', r.check_in, 'nights', r.nights)
      order by v.created_at desc)
    from public.nomad_home_reviews v
    join public.nomad_homes h on h.id = v.home_id
    join public.nomad_home_requests r on r.id = v.request_id
    left join public.profiles p on p.id = v.user_id
    where h.organizer_id = _org
  ), '[]'::jsonb);
end
$$;

create or replace function public.host_reply_home_review(p_id uuid, p_reply text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _org uuid := public._home_host_org();
  _reply text := nullif(btrim(coalesce(p_reply, '')), '');
  _v public.nomad_home_reviews;
begin
  select v.* into _v from public.nomad_home_reviews v
  join public.nomad_homes h on h.id = v.home_id
  where v.id = p_id and h.organizer_id = _org
  for update of v;
  if not found then
    raise exception 'homes_review_not_found: Отзыв не найден' using errcode = 'P0002', hint = 'homes_review_not_found';
  end if;
  if _v.reply is not null then
    raise exception 'homes_reply_exists: Вы уже ответили на этот отзыв' using errcode = '23505', hint = 'homes_reply_exists';
  end if;
  if _reply is null or char_length(_reply) > 1000 then
    raise exception 'homes_invalid_reply: Ответ — от 1 до 1000 символов' using errcode = '22023', hint = 'homes_invalid_reply';
  end if;
  update public.nomad_home_reviews set reply = _reply, replied_at = now() where id = p_id;
end
$$;

-- Любой вошедший жалуется на отзыв на сайте: один раз, с причиной.
create or replace function public.report_home_review(p_id uuid, p_reason text, p_comment text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _comment text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  if not exists (select 1 from public.nomad_home_reviews v where v.id = p_id and v.status = 'published') then
    raise exception 'homes_review_not_found: Отзыв не найден' using errcode = 'P0002', hint = 'homes_review_not_found';
  end if;
  if p_reason is null or p_reason not in ('insult', 'spam', 'off_topic', 'other') then
    raise exception 'homes_report_invalid_reason: Выберите причину жалобы' using errcode = '22023', hint = 'homes_report_invalid_reason';
  end if;
  if p_reason = 'other' and _comment is null then
    raise exception 'homes_report_comment_required: Опишите, что не так' using errcode = '22023', hint = 'homes_report_comment_required';
  end if;
  if char_length(coalesce(_comment, '')) > 1000 then
    raise exception 'homes_report_comment_too_long: Комментарий слишком длинный' using errcode = '22023', hint = 'homes_report_comment_too_long';
  end if;
  insert into public.nomad_home_review_reports (review_id, reporter_id, reason, comment)
  values (p_id, _uid, p_reason, _comment);
exception when unique_violation then
  raise exception 'homes_report_duplicate: Вы уже пожаловались на этот отзыв' using errcode = '23505', hint = 'homes_report_duplicate';
end
$$;

create or replace function public.staff_home_review_reports(p_status text default 'new')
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
        'home', jsonb_build_object('id', h.id, 'slug', h.slug, 'title', h.title))
      order by x.created_at desc)
    from (select r.* from public.nomad_home_review_reports r where p_status is null or r.status = p_status
          order by r.created_at desc limit 300) x
    join public.nomad_home_reviews v on v.id = x.review_id
    join public.nomad_homes h on h.id = v.home_id
    left join public.profiles rp on rp.id = x.reporter_id
    left join public.profiles ap on ap.id = v.user_id
  ), '[]'::jsonb);
end
$$;

-- Скрыть или вернуть отзыв; жалобы на него закрываются.
create or replace function public.staff_set_home_review_hidden(p_id uuid, p_hidden boolean, p_comment text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _v public.nomad_home_reviews;
begin
  select * into _v from public.nomad_home_reviews v where v.id = p_id for update;
  if not found then
    raise exception 'homes_review_not_found: Отзыв не найден' using errcode = 'P0002', hint = 'homes_review_not_found';
  end if;
  update public.nomad_home_reviews
  set status = case when coalesce(p_hidden, true) then 'hidden' else 'published' end, updated_at = now()
  where id = p_id;
  update public.nomad_home_review_reports
  set status = 'resolved', resolved_by = _uid, resolved_at = now()
  where review_id = p_id and status = 'new';
  perform public.log_admin_action(
    case when coalesce(p_hidden, true) then 'homes.review.hide' else 'homes.review.show' end, 'nomad_home_review', p_id,
    jsonb_build_object('status', _v.status),
    jsonb_build_object('status', case when coalesce(p_hidden, true) then 'hidden' else 'published' end,
      'comment', nullif(btrim(coalesce(p_comment, '')), '')));
end
$$;

create or replace function public.staff_dismiss_home_review_report(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
begin
  update public.nomad_home_review_reports
  set status = 'dismissed', resolved_by = _uid, resolved_at = now()
  where id = p_id and status = 'new';
  if not found then
    raise exception 'homes_report_not_found: Жалоба не найдена или уже рассмотрена'
      using errcode = 'P0002', hint = 'homes_report_not_found';
  end if;
end
$$;

-- Счётчики для админки.
create or replace function public.staff_home_counts()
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
    'applications', (select count(*) from public.nomad_home_applications a where a.status = 'new'),
    'homes', (select count(*) from public.nomad_homes h
      where h.status = 'pending' or (h.status = 'published' and h.edited_after_review)),
    'reports', (select count(*) from public.nomad_home_review_reports r where r.status = 'new'));
end
$$;

-- ====================================================================
-- Права на функции
-- ====================================================================
do $$
declare
  _f text;
begin
  foreach _f in array array[
    'public._homes_on()',
    'public._homes_assert_on()',
    'public._tour_categories_not_home()',
    'public._home_media_check(text, uuid[])',
    'public._profiles_forget_homes()',
    'public._home_host_org()',
    'public._home_region_name(uuid, text)',
    'public._home_visible(public.nomad_homes)',
    'public._home_card(public.nomad_homes, text)',
    'public._home_dates_free(uuid, date, date, uuid)',
    'public._home_busy_days(uuid)',
    'public._home_application_new_notify()',
    'public._home_parse(jsonb, uuid, public.nomad_homes)',
    'public._home_request_json(public.nomad_home_requests, text, text)',
    'public._home_recalc(uuid)',
    'public._home_reviews_recalc()',
    'public._home_review_text(integer, text)',
    'public.home_media_path(text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', _f);
  end loop;

  -- Вошедшим.
  foreach _f in array array[
    -- Правила бакета зовут их от имени вошедшего.
    'public.home_media_used(text)',
    'public.home_media_upload_allowed()',
    'public.submit_home_host_application(jsonb)',
    'public.my_home_host_application()',
    'public.host_save_home(uuid, jsonb)',
    'public.host_submit_home(uuid)',
    'public.host_set_home_active(uuid, boolean)',
    'public.host_delete_home(uuid)',
    'public.host_set_home_busy(uuid, date[], boolean)',
    'public.host_homes()',
    'public.host_home(uuid)',
    'public.submit_home_request(uuid, date, date, integer, text, text, text, text)',
    'public.my_home_requests(text)',
    'public.cancel_home_request(uuid)',
    'public.host_home_requests(text)',
    'public.host_answer_home_request(uuid, text, text)',
    'public.submit_home_review(uuid, integer, text, text)',
    'public.update_home_review(uuid, integer, text)',
    'public.host_home_reviews()',
    'public.host_reply_home_review(uuid, text)',
    'public.report_home_review(uuid, text, text)',
    'public.staff_home_host_applications(text)',
    'public.staff_review_home_host_application(uuid, boolean, text)',
    'public.staff_homes(text)',
    'public.staff_review_home(uuid, boolean, text, timestamptz)',
    'public.staff_home_requests(text)',
    'public.staff_home_review_reports(text)',
    'public.staff_set_home_review_hidden(uuid, boolean, text)',
    'public.staff_dismiss_home_review_report(uuid)',
    'public.staff_home_counts()'
  ] loop
    execute format('revoke all on function %s from public, anon', _f);
    execute format('grant execute on function %s to authenticated', _f);
  end loop;

  -- Всем, и гостям сайта.
  foreach _f in array array[
    'public.get_nomad_homes(text, uuid, integer, integer, text, integer, integer)',
    'public.get_nomad_home(text, text)'
  ] loop
    execute format('revoke all on function %s from public', _f);
    execute format('grant execute on function %s to anon, authenticated', _f);
  end loop;
end
$$;

insert into public.cc_migration_marks(name) values ('20261207223000_cc_nomad_homes') on conflict do nothing;
