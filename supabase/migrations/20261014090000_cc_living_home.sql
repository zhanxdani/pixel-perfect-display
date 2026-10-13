-- ============ living home: hero media, category photos, live data ============
-- docs/living-home.md. The data and admin side of the home page:
--   * site_hero_media — the hero background, a photo or a video, one active;
--   * a photo per category (shown in the hero when a visitor taps it);
--   * categories and hero media in the Realtime publication;
--   * get_hero_data() and get_live_feed() for the public page.
-- Files live in the public bucket site-media: hero/{uuid}.{ext} and
-- categories/{uuid}.{ext}. Supabase does not let SQL delete stored files, so
-- the admin functions return the paths to remove and the admin panel removes
-- them through the Storage API right after the call.

-- ---------- helpers ----------

-- The path inside site-media of a public Storage URL; null for other URLs.
create or replace function public.site_media_path(_url text)
returns text
language sql
immutable
set search_path = public
as $$
  select nullif(substring(_url from '/storage/v1/object/public/site-media/([^?#]+)'), '')
$$;

-- A file the admin uploaded: in site-media/<folder>/, a photo (JPG, PNG, WebP,
-- up to 10 MB) or a video (MP4 / WebM, up to 15 MB) as Storage recorded it.
create or replace function public.site_media_check(_url text, _folder text, _kind text)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _path text := public.site_media_path(_url);
  _meta jsonb;
  _mime text;
  _size bigint;
begin
  if _path is null or _path not like _folder || '/%' then
    raise exception 'site_media_invalid_file: Загрузите файл через эту страницу' using errcode = '22023', hint = 'invalid_file';
  end if;
  select o.metadata into _meta from storage.objects o where o.bucket_id = 'site-media' and o.name = _path;
  if not found then
    raise exception 'site_media_invalid_file: Файл не найден — загрузите его ещё раз' using errcode = '22023', hint = 'invalid_file';
  end if;
  _mime := lower(_meta ->> 'mimetype');
  _size := nullif(_meta ->> 'size', '')::bigint;
  if _kind = 'image' then
    if _mime is not null and _mime not in ('image/jpeg', 'image/png', 'image/webp') then
      raise exception 'site_media_invalid_type: Фото — только JPG, PNG или WebP' using errcode = '22023', hint = 'invalid_type';
    end if;
    if _size > 10 * 1024 * 1024 then
      raise exception 'site_media_too_large: Фото — не больше 10 МБ' using errcode = '22023', hint = 'too_large';
    end if;
  else
    if _mime is not null and _mime <> (case _kind when 'webm' then 'video/webm' else 'video/mp4' end) then
      raise exception 'site_media_invalid_type: Видео — MP4 (H.264), дополнительно WebM' using errcode = '22023', hint = 'invalid_type';
    end if;
    if _size > 15 * 1024 * 1024 then
      raise exception 'site_media_too_large: Видео — не больше 15 МБ' using errcode = '22023', hint = 'too_large';
    end if;
  end if;
end
$$;

-- Percent-encodes a text for a URL query (the seeded place link).
create or replace function public.living_url_encode(_t text)
returns text
language sql
immutable
set search_path = public
as $$
  select string_agg(
    case when ch ~ '^[A-Za-z0-9_.~-]$' then ch
         else regexp_replace(upper(encode(convert_to(ch, 'UTF8'), 'hex')), '(..)', '%\1', 'g') end,
    '' order by n)
  from regexp_split_to_table(_t, '') with ordinality as s(ch, n)
$$;

revoke all on function public.site_media_path(text) from public, anon, authenticated;
revoke all on function public.site_media_check(text, text, text) from public, anon, authenticated;
revoke all on function public.living_url_encode(text) from public, anon, authenticated;

-- ---------- hero media ----------

create table public.site_hero_media (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('image', 'video')),
  image_url text check (char_length(image_url) <= 1000),
  video_mp4_url text check (char_length(video_mp4_url) <= 1000),
  video_webm_url text check (char_length(video_webm_url) <= 1000),
  poster_url text check (char_length(poster_url) <= 1000),
  mobile_image_url text check (char_length(mobile_image_url) <= 1000),
  alt_ru text check (char_length(alt_ru) <= 200),
  alt_en text check (char_length(alt_en) <= 200),
  place_label_ru text check (char_length(place_label_ru) <= 120),
  place_label_en text check (char_length(place_label_en) <= 120),
  place_href text check (char_length(place_href) <= 500),
  -- object-position of the photo, in %
  focal_x integer not null default 50 check (focal_x between 0 and 100),
  focal_y integer not null default 50 check (focal_y between 0 and 100),
  is_active boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  is_demo boolean not null default false,
  constraint site_hero_media_files check (
    (kind = 'image' and image_url is not null)
    or (kind = 'video' and video_mp4_url is not null and poster_url is not null)
  )
);
-- Exactly one active background (the admin functions keep one active).
create unique index site_hero_media_one_active on public.site_hero_media (is_active) where is_active;
create index site_hero_media_created_idx on public.site_hero_media (created_at desc);

alter table public.site_hero_media enable row level security;
grant select on public.site_hero_media to anon, authenticated;
grant all on public.site_hero_media to service_role;
-- Everyone (and Realtime) sees the active background only; admins see the history.
-- Two rules: guests may not call is_admin().
create policy "site hero media read active" on public.site_hero_media
  for select to anon, authenticated using (is_active);
create policy "site hero media admin read" on public.site_hero_media
  for select to authenticated using (public.is_admin());

-- The current hero, unchanged: the first active slide of the hero editor, or
-- the built-in first photo (src/config/heroMoods.ts) when nothing is saved.
insert into public.site_hero_media
  (kind, image_url, alt_ru, alt_en, place_label_ru, place_label_en, place_href, is_active)
select 'image',
  coalesce(s.image_url,
    'https://images.unsplash.com/photo-1484507842654-d54de2d07723?auto=format&fit=crop&w=2400&q=80'),
  case when s.id is null then 'Заснеженные пики Тянь-Шаня в ущелье Ала-Арча' else s.image_alt_ru end,
  case when s.id is null then 'Snow-capped Tian Shan peaks in Ala-Archa Gorge' else s.image_alt_en end,
  case when s.id is null then 'Ала-Арча, Чуйская область' else s.place_label_ru end,
  case when s.id is null then 'Ala-Archa, Chuy Region' else s.place_label_en end,
  '/tours?q=' || public.living_url_encode(
    case when s.id is null then 'Ала-Арча' else coalesce(s.place_query_ru, s.place_label_ru, '') end),
  true
from (select 1) one
left join lateral (
  select h.* from public.home_hero_slides h where h.is_active order by h.sort_order limit 1
) s on true
where not exists (select 1 from public.site_hero_media);

-- ---------- category photos ----------

alter table public.categories
  add column cover_url text check (char_length(cover_url) <= 1000),
  add column cover_alt_ru text check (char_length(cover_alt_ru) <= 200),
  add column cover_alt_en text check (char_length(cover_alt_en) <= 200),
  add column cover_focal_x integer not null default 50 check (cover_focal_x between 0 and 100),
  add column cover_focal_y integer not null default 50 check (cover_focal_y between 0 and 100);

-- Everyone (and Realtime) sees active categories; admins see all of them.
drop policy if exists "categories public read" on public.categories;
create policy "categories public read" on public.categories
  for select to anon, authenticated using (is_active);
create policy "categories admin read" on public.categories
  for select to authenticated using (public.is_admin());

-- ---------- what the home page reads ----------

-- Tours anyone may see: published, not deleted, the organizer's account active
-- (the same rule as get_home_feed and the public RLS).
create or replace function public.living_visible_tours(_lang text)
returns table (id uuid, title text, average_rating numeric, total_reviews integer, published_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, coalesce(tt.title, t.title), t.average_rating, t.total_reviews, t.published_at
  from public.tours t
  join public.organizer_profiles o on o.id = t.organizer_id
  join public.profiles p on p.id = o.user_id
  left join public.tour_translations tt
    on tt.tour_id = t.id and tt.lang = public.i18n_lang(_lang) and public.i18n_lang(_lang) <> t.original_language
  where t.status = 'published' and t.deleted_at is null and p.status = 'active'
$$;

-- A category's photo: its own; otherwise the cover photo of its highest-rated
-- visible tour that has photos; otherwise none.
create or replace function public.category_photo(_c public.categories, _lang text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case
    when _c.cover_url is not null then jsonb_build_object(
      'url', _c.cover_url,
      'alt', coalesce(
        case when public.i18n_lang(_lang) = 'en' then nullif(btrim(_c.cover_alt_en), '') end,
        nullif(btrim(_c.cover_alt_ru), ''),
        public.i18n_ref_name(_c.name_ru, _c.name_en, _c.names, _lang)),
      'focal_x', _c.cover_focal_x,
      'focal_y', _c.cover_focal_y,
      'source', 'category')
    else (
      select jsonb_build_object('url', m.url, 'alt', v.title, 'focal_x', 50, 'focal_y', 50, 'source', 'tour')
      from public.tour_categories tc
      join public.living_visible_tours(_lang) v on v.id = tc.tour_id
      join lateral (
        select tm.url from public.tour_media tm where tm.tour_id = v.id
        order by tm.is_cover desc, tm.sort_order, tm.id limit 1
      ) m on true
      where tc.category_id = _c.id
      order by v.average_rating desc, v.total_reviews desc, v.published_at desc nulls last, v.id
      limit 1)
  end
$$;

revoke all on function public.living_visible_tours(text) from public, anon, authenticated;
revoke all on function public.category_photo(public.categories, text) from public, anon, authenticated;

-- The hero: the active background and the active categories with their photos.
create or replace function public.get_hero_data(p_lang text default 'ru')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with lang as (select public.i18n_lang(p_lang) as code),
  visible as materialized (select * from public.living_visible_tours(p_lang)),
  counts as (
    select tc.category_id, count(*)::int as n
    from public.tour_categories tc join visible v on v.id = tc.tour_id
    group by tc.category_id
  )
  select jsonb_build_object(
    'media', (
      select jsonb_build_object(
        'id', h.id,
        'kind', h.kind,
        'image_url', h.image_url,
        'mobile_image_url', h.mobile_image_url,
        'video_mp4_url', h.video_mp4_url,
        'video_webm_url', h.video_webm_url,
        'poster_url', h.poster_url,
        'alt', case when lang.code = 'en' then coalesce(nullif(btrim(h.alt_en), ''), h.alt_ru) else h.alt_ru end,
        'place_label', case when lang.code = 'en' then coalesce(nullif(btrim(h.place_label_en), ''), h.place_label_ru)
                            else h.place_label_ru end,
        'place_href', h.place_href,
        'focal_x', h.focal_x,
        'focal_y', h.focal_y)
      from public.site_hero_media h cross join lang
      where h.is_active
      limit 1),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', c.id,
          'slug', c.slug,
          'name', public.i18n_ref_name(c.name_ru, c.name_en, c.names, p_lang),
          'icon', c.icon,
          'sort_order', c.sort_order,
          'tours_count', coalesce(n.n, 0),
          'photo_url', ph.photo ->> 'url',
          'photo_alt', ph.photo ->> 'alt',
          'photo_focal_x', (ph.photo ->> 'focal_x')::int,
          'photo_focal_y', (ph.photo ->> 'focal_y')::int,
          'photo_source', ph.photo ->> 'source',
          'catalog_query', 'category=' || c.id)
        order by c.sort_order, c.name_ru)
      from public.categories c
      left join counts n on n.category_id = c.id
      cross join lateral (select public.category_photo(c, p_lang) as photo) ph
      where c.is_active), '[]'::jsonb)
  )
$$;

revoke all on function public.get_hero_data(text) from public;
grant execute on function public.get_hero_data(text) to anon, authenticated;

-- Review texts in the feed: no contacts typed into the text (emails, phones,
-- links, messenger names).
create or replace function public.living_mask_contacts(_t text)
returns text
language sql
immutable
set search_path = public
as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(_t,
    '[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}', '…', 'g'),
    '(https?://|www\.|t\.me/|wa\.me/)\S+', '…', 'gi'),
    '@[[:alnum:]_.]{3,}', '…', 'g'),
    '\+?\d[\d\s().-]{6,}\d', '…', 'g')
$$;

-- «Ainura Sadykova» → «Ainura S.»; no name → «Путешественник» / «Traveller».
create or replace function public.living_short_name(_name text, _lang text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when parts[1] is null or parts[1] = '' then case when _lang = 'en' then 'Traveller' else 'Путешественник' end
    when parts[2] is null then parts[1]
    else parts[1] || ' ' || upper(left(parts[2], 1)) || '.'
  end
  from (select regexp_split_to_array(btrim(coalesce(_name, '')), '\s+') as parts) s
$$;

-- Up to 220 characters, cut at a word boundary, «…» when cut.
create or replace function public.living_cut(_t text, _max integer)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when char_length(_t) <= _max then _t
    else left(rtrim(coalesce(nullif(regexp_replace(left(_t, _max + 1), '\s+\S*$', ''), ''), left(_t, _max)), ' ,.;:—-'), _max) || '…'
  end
$$;

revoke all on function public.living_mask_contacts(text) from public, anon, authenticated;
revoke all on function public.living_short_name(text, text) from public, anon, authenticated;
revoke all on function public.living_cut(text, integer) from public, anon, authenticated;

-- One feed for the moving rows: contest posts, tour reviews, more tours.
create or replace function public.get_live_feed(p_lang text default 'ru', p_limit integer default 16)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with lang as (select public.i18n_lang(p_lang) as code),
  lim as (select least(greatest(coalesce(p_limit, 16), 1), 50) as n),
  visible as materialized (select * from public.living_visible_tours(p_lang)),
  -- The «Лучшие туры» row of get_home_feed (same rule): not repeated here.
  top_rated as (
    select v.id from visible v where v.total_reviews >= 3
    order by v.average_rating desc, v.total_reviews desc, v.published_at desc nulls last, v.id
    limit 12
  ),
  more_tours as (
    select v.id from visible v
    where v.id not in (select id from top_rated)
    order by md5(v.id::text || ((now() at time zone 'Asia/Bishkek')::date)::text)
    limit (select n from lim)
  ),
  good_reviews as (
    select r.*, row_number() over (partition by r.tour_id order by r.created_at desc, r.id) as per_tour
    from public.reviews r
    join visible v on v.id = r.tour_id
    where r.status = 'published' and r.rating >= 4 and char_length(btrim(coalesce(r.text, ''))) >= 60
  )
  select jsonb_build_object(
    'posts', coalesce((
      select jsonb_agg(x.post order by x.at desc, x.id)
      from (
        select e.id, coalesce(e.approved_at, e.created_at) as at,
          jsonb_build_object(
            'id', e.id,
            'photo_url', e.photo_url,
            'photo_path', e.photo_path,
            'title', e.title,
            'author_name', p.name,
            'author_avatar_url', p.avatar_url,
            'instagram_handle', e.instagram_handle_snapshot,
            'contest_title', public.contest_texts(c, p_lang) ->> 'title',
            'contest_slug', c.slug,
            'href', '/contests/' || c.slug || '/entries/' || e.id) as post
        from public.contest_entries e
        join public.contests c on c.id = e.contest_id
        join public.profiles p on p.id = e.user_id
        where e.status = 'approved'
          and c.status not in ('draft', 'cancelled')
          and p.status = 'active'
        order by coalesce(e.approved_at, e.created_at) desc, e.id
        limit (select n from lim)
      ) x), '[]'::jsonb),
    'comments', coalesce((
      select jsonb_agg(x.comment order by x.created_at desc, x.id)
      from (
        select r.id, r.created_at,
          jsonb_build_object(
            'id', r.id,
            'rating', r.rating,
            'text', public.living_cut(public.living_mask_contacts(btrim(r.text)), 220),
            'author_display', public.living_short_name(p.name, (select code from lang)),
            'author_avatar_url', p.avatar_url,
            'language', r.language,
            'tour_title', v.title,
            'tour_slug', t.slug,
            'created_at', r.created_at) as comment
        from good_reviews r
        join visible v on v.id = r.tour_id
        join public.tours t on t.id = r.tour_id
        left join public.profiles p on p.id = r.tourist_id
        where r.per_tour <= 2
        order by r.created_at desc, r.id
        limit (select n from lim)
      ) x), '[]'::jsonb),
    'tours', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', c.id,
          'slug', c.slug,
          'title', c.title,
          'region_name', c.region_name,
          'duration_hours', c.duration_hours,
          'max_participants', c.max_participants,
          'format', c.format,
          'price_kgs', c.price_kgs,
          'average_rating', c.average_rating,
          'total_reviews', c.total_reviews,
          'is_promoted', c.is_promoted,
          'organizer_display_name', c.organizer_display_name,
          'organizer_slug', c.organizer_slug,
          'organizer_logo_url', c.organizer_logo_url,
          'organizer_average_rating', c.organizer_average_rating,
          'photos', to_jsonb(c.photos),
          'is_translated', c.is_translated,
          'original_language', c.original_language)
        order by md5(c.id::text || ((now() at time zone 'Asia/Bishkek')::date)::text))
      from public.get_tour_cards(array(select id from more_tours), p_lang) c), '[]'::jsonb)
  )
$$;

revoke all on function public.get_live_feed(text, integer) from public;
grant execute on function public.get_live_feed(text, integer) to anon, authenticated;

-- ---------- admin functions ----------

-- Saves a background (new: p_data without id). Files that changed are checked
-- (folder, type, size); widths and the video length come from the browser:
-- image_width / poster_width (≥ 1920), mobile_image_width (≥ 1080),
-- video_duration (≤ 20 s). Does not change which background is active.
create or replace function public.admin_upsert_hero_media(p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _id uuid;
  _old public.site_hero_media;
  _kind text;
  _image text := nullif(btrim(p_data ->> 'image_url'), '');
  _mobile text := nullif(btrim(p_data ->> 'mobile_image_url'), '');
  _mp4 text := nullif(btrim(p_data ->> 'video_mp4_url'), '');
  _webm text := nullif(btrim(p_data ->> 'video_webm_url'), '');
  _poster text := nullif(btrim(p_data ->> 'poster_url'), '');
  _alt_ru text := nullif(btrim(p_data ->> 'alt_ru'), '');
  _alt_en text := nullif(btrim(p_data ->> 'alt_en'), '');
  _place_ru text := nullif(btrim(p_data ->> 'place_label_ru'), '');
  _place_en text := nullif(btrim(p_data ->> 'place_label_en'), '');
  _href text := nullif(btrim(p_data ->> 'place_href'), '');
  _fx integer;
  _fy integer;
  _new public.site_hero_media;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'hero_media_invalid: Нет данных для сохранения' using errcode = '22023', hint = 'invalid_data';
  end if;
  _id := nullif(p_data ->> 'id', '')::uuid;
  if _id is not null then
    select * into _old from public.site_hero_media where id = _id for update;
    if not found then
      raise exception 'hero_media_not_found: Фон не найден' using errcode = 'P0002', hint = 'not_found';
    end if;
  end if;

  _kind := coalesce(nullif(p_data ->> 'kind', ''), _old.kind);
  if _kind is null or _kind not in ('image', 'video') then
    raise exception 'hero_media_invalid: Выберите фото или видео' using errcode = '22023', hint = 'invalid_kind';
  end if;
  if _kind = 'image' then
    _mp4 := null; _webm := null; _poster := null;
    if _image is null then
      raise exception 'hero_media_file_required: Загрузите фото' using errcode = '22023', hint = 'file_required';
    end if;
  else
    _image := null;
    if _mp4 is null then
      raise exception 'hero_media_file_required: Загрузите видео в MP4' using errcode = '22023', hint = 'file_required';
    end if;
    if _poster is null then
      raise exception 'hero_media_poster_required: Нужна обложка видео — загрузите фото или возьмите кадр из видео'
        using errcode = '22023', hint = 'poster_required';
    end if;
  end if;

  if _alt_ru is null then
    raise exception 'hero_media_alt_required: Опишите, что на фоне, по-русски — это прочтут незрячие посетители'
      using errcode = '22023', hint = 'alt_required';
  end if;
  if char_length(_alt_ru) > 200 or char_length(coalesce(_alt_en, '')) > 200
     or char_length(coalesce(_place_ru, '')) > 120 or char_length(coalesce(_place_en, '')) > 120 then
    raise exception 'hero_media_text_too_long: Описание — до 200 символов, место — до 120' using errcode = '22023', hint = 'text_too_long';
  end if;
  if _href is not null and not (_href ~ '^/[^/]' or _href = '/' or _href ~* '^https://[^\s]+$') then
    raise exception 'hero_media_invalid_link: Ссылка на место — путь на сайте («/tours?q=…») или адрес https://'
      using errcode = '22023', hint = 'invalid_link';
  end if;
  if char_length(coalesce(_href, '')) > 500 then
    raise exception 'hero_media_invalid_link: Ссылка слишком длинная' using errcode = '22023', hint = 'invalid_link';
  end if;
  begin
    _fx := coalesce(nullif(p_data ->> 'focal_x', '')::numeric, 50)::int;
    _fy := coalesce(nullif(p_data ->> 'focal_y', '')::numeric, 50)::int;
  exception when others then
    _fx := -1;
  end;
  if _fx not between 0 and 100 or _fy not between 0 and 100 then
    raise exception 'hero_media_invalid_focal: Точка фокуса — от 0 до 100%%' using errcode = '22023', hint = 'invalid_focal';
  end if;

  -- New files: where they are, their type and size, their width / length.
  if _image is distinct from _old.image_url and _image is not null then
    perform public.site_media_check(_image, 'hero', 'image');
    if coalesce(nullif(p_data ->> 'image_width', '')::numeric, 0) < 1920 then
      raise exception 'hero_media_too_small: Фото — не меньше 1920 пикселей в ширину' using errcode = '22023', hint = 'too_small';
    end if;
  end if;
  if _poster is distinct from _old.poster_url and _poster is not null then
    perform public.site_media_check(_poster, 'hero', 'image');
    if coalesce(nullif(p_data ->> 'poster_width', '')::numeric, 0) < 1920 then
      raise exception 'hero_media_too_small: Обложка — не меньше 1920 пикселей в ширину (видео от 1080p)'
        using errcode = '22023', hint = 'too_small';
    end if;
  end if;
  if _mobile is distinct from _old.mobile_image_url and _mobile is not null then
    perform public.site_media_check(_mobile, 'hero', 'image');
    if coalesce(nullif(p_data ->> 'mobile_image_width', '')::numeric, 0) < 1080 then
      raise exception 'hero_media_too_small: Фото для телефонов — не меньше 1080 пикселей в ширину'
        using errcode = '22023', hint = 'too_small';
    end if;
  end if;
  if _mp4 is distinct from _old.video_mp4_url and _mp4 is not null then
    perform public.site_media_check(_mp4, 'hero', 'mp4');
    if coalesce(nullif(p_data ->> 'video_duration', '')::numeric, 999) > 20.5 then
      raise exception 'hero_media_video_too_long: Видео — не длиннее 20 секунд' using errcode = '22023', hint = 'video_too_long';
    end if;
  end if;
  if _webm is distinct from _old.video_webm_url and _webm is not null then
    perform public.site_media_check(_webm, 'hero', 'webm');
  end if;

  if _id is null then
    insert into public.site_hero_media (kind, image_url, video_mp4_url, video_webm_url, poster_url, mobile_image_url,
      alt_ru, alt_en, place_label_ru, place_label_en, place_href, focal_x, focal_y, created_by)
    values (_kind, _image, _mp4, _webm, _poster, _mobile, _alt_ru, _alt_en, _place_ru, _place_en, _href, _fx, _fy, _uid)
    returning * into _new;
  else
    update public.site_hero_media set
      kind = _kind, image_url = _image, video_mp4_url = _mp4, video_webm_url = _webm, poster_url = _poster,
      mobile_image_url = _mobile, alt_ru = _alt_ru, alt_en = _alt_en, place_label_ru = _place_ru,
      place_label_en = _place_en, place_href = _href, focal_x = _fx, focal_y = _fy
    where id = _id
    returning * into _new;
  end if;

  perform public.log_admin_action(
    case when _id is null then 'hero_media.create' else 'hero_media.update' end,
    'site_hero_media', _new.id, case when _id is null then null else to_jsonb(_old) end, to_jsonb(_new));
  return _new.id;
end
$$;

-- Makes a background the active one; the previous one stops in the same transaction.
create or replace function public.admin_set_active_hero_media(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _row public.site_hero_media;
  _prev uuid;
begin
  select * into _row from public.site_hero_media where id = p_id for update;
  if not found then
    raise exception 'hero_media_not_found: Фон не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _row.is_active then
    return;
  end if;
  select id into _prev from public.site_hero_media where is_active for update;
  update public.site_hero_media set is_active = false where is_active;
  update public.site_hero_media set is_active = true where id = p_id;
  perform public.log_admin_action('hero_media.activate', 'site_hero_media', p_id,
    jsonb_build_object('is_active', false, 'alt_ru', _row.alt_ru, 'previous_id', _prev),
    jsonb_build_object('is_active', true, 'alt_ru', _row.alt_ru, 'previous_id', _prev));
end
$$;

-- Whether a hero background, a category photo or a slide of the old hero
-- (home_hero_slides) still uses a file in site-media.
create or replace function public.site_media_in_use(_path text)
returns boolean
language sql
stable
set search_path = public
as $$
  select exists (
      select 1 from public.site_hero_media h
      where _path in (public.site_media_path(h.image_url), public.site_media_path(h.mobile_image_url),
        public.site_media_path(h.video_mp4_url), public.site_media_path(h.video_webm_url),
        public.site_media_path(h.poster_url)))
    or exists (select 1 from public.categories c where public.site_media_path(c.cover_url) = _path)
    or exists (select 1 from public.home_hero_slides s where public.site_media_path(s.image_url) = _path)
$$;

revoke all on function public.site_media_in_use(text) from public, anon, authenticated;

-- The admin panel's cleanup after an edit or a cancelled form: of these URLs,
-- the site-media paths nothing uses any more (to remove through Storage).
create or replace function public.admin_unused_site_media(p_urls text[])
returns text[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
begin
  return coalesce((
    select array_agg(distinct f.path order by f.path)
    from (select public.site_media_path(u) as path from unnest(p_urls) u) f
    where f.path is not null and not public.site_media_in_use(f.path)
  ), '{}');
end
$$;

-- Deletes a background that is not active. Returns {paths: […]}: its files in
-- site-media that nothing else uses, for the admin panel to remove from Storage.
create or replace function public.admin_delete_hero_media(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _row public.site_hero_media;
  _paths text[];
begin
  select * into _row from public.site_hero_media where id = p_id for update;
  if not found then
    raise exception 'hero_media_not_found: Фон не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _row.is_active then
    raise exception 'hero_media_active: Активный фон удалить нельзя — сначала сделайте активным другой'
      using errcode = '22023', hint = 'active';
  end if;
  delete from public.site_hero_media where id = p_id;

  select coalesce(array_agg(distinct f.path), '{}') into _paths
  from (
    select public.site_media_path(u) as path
    from unnest(array[_row.image_url, _row.mobile_image_url, _row.video_mp4_url, _row.video_webm_url, _row.poster_url]) u
  ) f
  where f.path is not null and not public.site_media_in_use(f.path);

  perform public.log_admin_action('hero_media.delete', 'site_hero_media', p_id, to_jsonb(_row), null);
  return jsonb_build_object('paths', to_jsonb(_paths));
end
$$;

-- A category's photo: p_url null removes it. Returns {removed_path}: the old
-- file in site-media when nothing else uses it, for the admin panel to remove.
create or replace function public.admin_update_category_cover(
  p_category_id uuid,
  p_url text,
  p_alt_ru text,
  p_alt_en text,
  p_focal_x integer,
  p_focal_y integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.categories;
  _new public.categories;
  _url text := nullif(btrim(p_url), '');
  _alt_ru text := nullif(btrim(p_alt_ru), '');
  _alt_en text := nullif(btrim(p_alt_en), '');
  _fx integer := coalesce(p_focal_x, 50);
  _fy integer := coalesce(p_focal_y, 50);
  _removed text;
begin
  select * into _old from public.categories where id = p_category_id for update;
  if not found then
    raise exception 'category_not_found: Категория не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _url is null then
    _alt_ru := null; _alt_en := null; _fx := 50; _fy := 50;
  else
    if _url is distinct from _old.cover_url then
      perform public.site_media_check(_url, 'categories', 'image');
    end if;
    if _alt_ru is null then
      raise exception 'category_cover_alt_required: Опишите фото по-русски — это прочтут незрячие посетители'
        using errcode = '22023', hint = 'alt_required';
    end if;
    if char_length(_alt_ru) > 200 or char_length(coalesce(_alt_en, '')) > 200 then
      raise exception 'category_cover_invalid: Описание фото — до 200 символов' using errcode = '22023', hint = 'text_too_long';
    end if;
    if _fx not between 0 and 100 or _fy not between 0 and 100 then
      raise exception 'category_cover_invalid: Точка фокуса — от 0 до 100%%' using errcode = '22023', hint = 'invalid_focal';
    end if;
  end if;

  update public.categories set
    cover_url = _url, cover_alt_ru = _alt_ru, cover_alt_en = _alt_en, cover_focal_x = _fx, cover_focal_y = _fy
  where id = p_category_id
  returning * into _new;

  if _old.cover_url is distinct from _url then
    _removed := public.site_media_path(_old.cover_url);
    if _removed is not null and public.site_media_in_use(_removed) then
      _removed := null;
    end if;
  end if;

  perform public.log_admin_action('category.cover', 'category', p_category_id,
    jsonb_build_object('cover_url', _old.cover_url, 'cover_alt_ru', _old.cover_alt_ru, 'cover_alt_en', _old.cover_alt_en,
      'cover_focal_x', _old.cover_focal_x, 'cover_focal_y', _old.cover_focal_y),
    jsonb_build_object('cover_url', _new.cover_url, 'cover_alt_ru', _new.cover_alt_ru, 'cover_alt_en', _new.cover_alt_en,
      'cover_focal_x', _new.cover_focal_x, 'cover_focal_y', _new.cover_focal_y));
  return jsonb_build_object('removed_path', _removed);
end
$$;

-- For «Справочники → Категории»: every category's photo and where it comes from
-- (inactive ones too): [{id, photo_url, photo_source: 'category' | 'tour' | null}].
create or replace function public.admin_list_category_photos()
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
    select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'photo_url', ph.photo ->> 'url',
        'photo_source', ph.photo ->> 'source')
      order by c.sort_order, c.name_ru)
    from public.categories c
    cross join lateral (select public.category_photo(c, 'ru') as photo) ph), '[]'::jsonb);
end
$$;

revoke all on function public.admin_upsert_hero_media(jsonb) from public, anon;
revoke all on function public.admin_set_active_hero_media(uuid) from public, anon;
revoke all on function public.admin_delete_hero_media(uuid) from public, anon;
revoke all on function public.admin_update_category_cover(uuid, text, text, text, integer, integer) from public, anon;
revoke all on function public.admin_list_category_photos() from public, anon;
revoke all on function public.admin_unused_site_media(text[]) from public, anon;
grant execute on function public.admin_upsert_hero_media(jsonb) to authenticated;
grant execute on function public.admin_set_active_hero_media(uuid) to authenticated;
grant execute on function public.admin_delete_hero_media(uuid) to authenticated;
grant execute on function public.admin_update_category_cover(uuid, text, text, text, integer, integer) to authenticated;
grant execute on function public.admin_list_category_photos() to authenticated;
grant execute on function public.admin_unused_site_media(text[]) to authenticated;

-- ---------- live updates ----------
-- Pages subscribe to changes of both tables (docs/living-home.md, «Живые
-- обновления»). Realtime applies the read rules above: guests get events of
-- active categories and of the active background only.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'categories') then
      alter publication supabase_realtime add table public.categories;
    end if;
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'site_hero_media') then
      alter publication supabase_realtime add table public.site_hero_media;
    end if;
  end if;
end
$$;

-- ---------- storage: room for videos ----------
-- The bucket was created with a 10 MB limit (photos); a hero video may be up
-- to 15 MB. site_media_check() keeps photos at 10 MB. Where this role may not
-- change buckets, set the limit with the storage tool instead (docs/living-home.md).
do $$
begin
  if to_regclass('storage.buckets') is not null then
    update storage.buckets set file_size_limit = 15 * 1024 * 1024
    where id = 'site-media' and file_size_limit is not null and file_size_limit < 15 * 1024 * 1024;
  end if;
exception when others then
  raise notice 'site-media: could not raise the size limit (%); set 15 MB with the storage tool', sqlerrm;
end
$$;
