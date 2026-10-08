-- Fixes admin_save_home_hero() from 0005_cc_home_hero.sql (docs/home-hero.md):
-- it removed the old slides with a DELETE without WHERE, which databases with
-- pg-safeupdate (Lovable Cloud) refuse: «DELETE requires a WHERE clause», and
-- the hero could not be saved. The function is the same otherwise; its
-- signature, rights and errors do not change.

create or replace function public.admin_save_home_hero(p_data jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old jsonb;
  _slides jsonb;
  _s jsonb;
  _i integer := 0;
  _key text;
  _img text;
  _label text;
  _cat uuid;
  _hours integer;
  _autoplay integer;
  _t text;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'hero_invalid_data: Нет данных для сохранения' using errcode = '22023', hint = 'invalid_data';
  end if;

  select jsonb_build_object(
    'settings', (select to_jsonb(s) from public.home_hero_settings s),
    'slides', coalesce((select jsonb_agg(to_jsonb(h) order by h.sort_order) from public.home_hero_slides h), '[]'::jsonb)
  ) into _old;

  -- Texts: trimmed, empty → null, with their limits.
  foreach _t in array array['title_ru', 'title_en'] loop
    if char_length(btrim(coalesce(p_data ->> _t, ''))) > 120 then
      raise exception 'hero_text_too_long: Заголовок — не больше 120 символов' using errcode = '22023', hint = 'invalid_text';
    end if;
  end loop;
  foreach _t in array array['subtitle_ru', 'subtitle_en'] loop
    if char_length(btrim(coalesce(p_data ->> _t, ''))) > 300 then
      raise exception 'hero_text_too_long: Подзаголовок — не больше 300 символов' using errcode = '22023', hint = 'invalid_text';
    end if;
  end loop;
  begin
    _autoplay := coalesce((p_data ->> 'autoplay_seconds')::integer, 7);
  exception when others then
    _autoplay := -1;
  end;
  if _autoplay not between 3 and 30 then
    raise exception 'hero_invalid_autoplay: Смена фото — от 3 до 30 секунд' using errcode = '22023', hint = 'invalid_autoplay';
  end if;

  _slides := coalesce(nullif(p_data -> 'slides', 'null'::jsonb), '[]'::jsonb);
  if jsonb_typeof(_slides) <> 'array' then
    raise exception 'hero_invalid_data: Слайды должны быть списком' using errcode = '22023', hint = 'invalid_data';
  end if;
  if jsonb_array_length(_slides) > 5 then
    raise exception 'hero_too_many_slides: Не больше 5 слайдов' using errcode = '22023', hint = 'too_many_slides';
  end if;

  insert into public.home_hero_settings as h (id, title_ru, title_en, subtitle_ru, subtitle_en, autoplay_seconds, updated_at, updated_by)
  values (
    1,
    nullif(btrim(coalesce(p_data ->> 'title_ru', '')), ''),
    nullif(btrim(coalesce(p_data ->> 'title_en', '')), ''),
    nullif(btrim(coalesce(p_data ->> 'subtitle_ru', '')), ''),
    nullif(btrim(coalesce(p_data ->> 'subtitle_en', '')), ''),
    _autoplay, now(), _uid
  )
  on conflict (id) do update set
    title_ru = excluded.title_ru,
    title_en = excluded.title_en,
    subtitle_ru = excluded.subtitle_ru,
    subtitle_en = excluded.subtitle_en,
    autoplay_seconds = excluded.autoplay_seconds,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by;

  -- "where true": databases with pg-safeupdate (Lovable Cloud) refuse a
  -- DELETE without WHERE.
  delete from public.home_hero_slides where true;

  for _s in select * from jsonb_array_elements(_slides) loop
    _i := _i + 1;
    if jsonb_typeof(_s) <> 'object' then
      raise exception 'hero_invalid_data: Слайд % — нет данных', _i using errcode = '22023', hint = 'invalid_data';
    end if;
    _key := lower(btrim(coalesce(_s ->> 'key', '')));
    if _key = '' then
      _key := 'slide-' || substr(md5(random()::text), 1, 8);
    end if;
    if _key !~ '^[a-z0-9][a-z0-9_-]{0,39}$' then
      raise exception 'hero_invalid_slide: Слайд % — неверный ключ', _i using errcode = '22023', hint = 'invalid_slide';
    end if;
    _img := btrim(coalesce(_s ->> 'image_url', ''));
    if _img = '' or char_length(_img) > 1000 or _img !~ '^(https?://|/)' then
      raise exception 'hero_invalid_image: Слайд % — добавьте фото', _i using errcode = '22023', hint = 'invalid_image';
    end if;
    _label := btrim(coalesce(_s ->> 'label_ru', ''));
    if char_length(_label) not between 1 and 40 then
      raise exception 'hero_invalid_label: Слайд % — название кнопки от 1 до 40 символов', _i
        using errcode = '22023', hint = 'invalid_label';
    end if;
    if char_length(btrim(coalesce(_s ->> 'label_en', ''))) > 40
      or char_length(btrim(coalesce(_s ->> 'subtitle_ru', ''))) > 60
      or char_length(btrim(coalesce(_s ->> 'subtitle_en', ''))) > 60
      or char_length(btrim(coalesce(_s ->> 'image_alt_ru', ''))) > 200
      or char_length(btrim(coalesce(_s ->> 'image_alt_en', ''))) > 200
      or char_length(btrim(coalesce(_s ->> 'place_label_ru', ''))) > 120
      or char_length(btrim(coalesce(_s ->> 'place_label_en', ''))) > 120
      or char_length(btrim(coalesce(_s ->> 'place_query_ru', ''))) > 100
      or char_length(btrim(coalesce(_s ->> 'place_query_en', ''))) > 100
      or char_length(btrim(coalesce(_s ->> 'link_query', ''))) > 100 then
      raise exception 'hero_text_too_long: Слайд % — слишком длинный текст', _i using errcode = '22023', hint = 'invalid_text';
    end if;

    _cat := null;
    if nullif(btrim(coalesce(_s ->> 'link_category_id', '')), '') is not null then
      if (_s ->> 'link_category_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'hero_invalid_link: Слайд % — категория не найдена', _i using errcode = '22023', hint = 'invalid_link';
      end if;
      _cat := (_s ->> 'link_category_id')::uuid;
      if not exists (select 1 from public.categories c where c.id = _cat) then
        raise exception 'hero_invalid_link: Слайд % — категория не найдена', _i using errcode = '22023', hint = 'invalid_link';
      end if;
    end if;
    _hours := null;
    if nullif(btrim(coalesce(_s ->> 'link_max_hours', '')), '') is not null then
      if (_s ->> 'link_max_hours') !~ '^\d{1,4}$' or (_s ->> 'link_max_hours')::integer not between 1 and 2000 then
        raise exception 'hero_invalid_link: Слайд % — длительность от 1 до 2000 часов', _i
          using errcode = '22023', hint = 'invalid_link';
      end if;
      _hours := (_s ->> 'link_max_hours')::integer;
    end if;

    if exists (select 1 from public.home_hero_slides h where h.key = _key) then
      raise exception 'hero_invalid_slide: Слайд % — такой ключ уже есть', _i using errcode = '22023', hint = 'invalid_slide';
    end if;

    insert into public.home_hero_slides (
      key, sort_order, is_active, image_url, image_alt_ru, image_alt_en, label_ru, label_en,
      subtitle_ru, subtitle_en, place_label_ru, place_label_en, place_query_ru, place_query_en,
      link_category_id, link_max_hours, link_query
    ) values (
      _key, _i, coalesce(_s -> 'is_active', 'true'::jsonb) <> 'false'::jsonb, _img,
      nullif(btrim(coalesce(_s ->> 'image_alt_ru', '')), ''),
      nullif(btrim(coalesce(_s ->> 'image_alt_en', '')), ''),
      _label,
      nullif(btrim(coalesce(_s ->> 'label_en', '')), ''),
      nullif(btrim(coalesce(_s ->> 'subtitle_ru', '')), ''),
      nullif(btrim(coalesce(_s ->> 'subtitle_en', '')), ''),
      nullif(btrim(coalesce(_s ->> 'place_label_ru', '')), ''),
      nullif(btrim(coalesce(_s ->> 'place_label_en', '')), ''),
      nullif(btrim(coalesce(_s ->> 'place_query_ru', '')), ''),
      nullif(btrim(coalesce(_s ->> 'place_query_en', '')), ''),
      _cat, _hours,
      nullif(btrim(coalesce(_s ->> 'link_query', '')), '')
    );
  end loop;

  perform public.log_admin_action('hero.update', 'home_hero', null, _old,
    jsonb_build_object(
      'settings', (select to_jsonb(s) from public.home_hero_settings s),
      'slides', coalesce((select jsonb_agg(to_jsonb(h) order by h.sort_order) from public.home_hero_slides h), '[]'::jsonb)
    ));
end
$$;
revoke all on function public.admin_save_home_hero(jsonb) from public, anon;
grant execute on function public.admin_save_home_hero(jsonb) to authenticated;
