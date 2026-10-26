-- The hero's video for phones (docs/living-home.md): a vertical MP4 that
-- phones play instead of the main video, over the phone photo as its poster.
-- The functions below are 0012_cc_living_home's, with the new file added.

alter table public.site_hero_media
  add column mobile_video_mp4_url text check (char_length(mobile_video_mp4_url) <= 1000);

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
        'mobile_video_mp4_url', h.mobile_video_mp4_url,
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

-- Saves a background (new: p_data without id). Files that changed are checked
-- (folder, type, size); widths and the video length come from the browser:
-- image_width / poster_width (≥ 1920), mobile_image_width (≥ 1080),
-- video_duration and mobile_video_duration (≤ 20 s). Does not change which background is active.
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
  _mobile_mp4 text := nullif(btrim(p_data ->> 'mobile_video_mp4_url'), '');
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
    _mp4 := null; _webm := null; _poster := null; _mobile_mp4 := null;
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
  if _mobile_mp4 is distinct from _old.mobile_video_mp4_url and _mobile_mp4 is not null then
    perform public.site_media_check(_mobile_mp4, 'hero', 'mp4');
    if coalesce(nullif(p_data ->> 'mobile_video_duration', '')::numeric, 999) > 20.5 then
      raise exception 'hero_media_video_too_long: Видео для телефона — не длиннее 20 секунд'
        using errcode = '22023', hint = 'video_too_long';
    end if;
  end if;

  if _id is null then
    insert into public.site_hero_media (kind, image_url, video_mp4_url, video_webm_url, poster_url, mobile_image_url,
      mobile_video_mp4_url, alt_ru, alt_en, place_label_ru, place_label_en, place_href, focal_x, focal_y, created_by)
    values (_kind, _image, _mp4, _webm, _poster, _mobile, _mobile_mp4, _alt_ru, _alt_en, _place_ru, _place_en, _href,
      _fx, _fy, _uid)
    returning * into _new;
  else
    update public.site_hero_media set
      kind = _kind, image_url = _image, video_mp4_url = _mp4, video_webm_url = _webm, poster_url = _poster,
      mobile_image_url = _mobile, mobile_video_mp4_url = _mobile_mp4, alt_ru = _alt_ru, alt_en = _alt_en, place_label_ru = _place_ru,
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
        public.site_media_path(h.poster_url), public.site_media_path(h.mobile_video_mp4_url)))
    or exists (select 1 from public.categories c where public.site_media_path(c.cover_url) = _path)
    or exists (select 1 from public.home_hero_slides s where public.site_media_path(s.image_url) = _path)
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
    from unnest(array[_row.image_url, _row.mobile_image_url, _row.video_mp4_url, _row.video_webm_url, _row.poster_url,
      _row.mobile_video_mp4_url]) u
  ) f
  where f.path is not null and not public.site_media_in_use(f.path);

  perform public.log_admin_action('hero_media.delete', 'site_hero_media', p_id, to_jsonb(_row), null);
  return jsonb_build_object('paths', to_jsonb(_paths));
end
$$;
