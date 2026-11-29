-- The link preview of the home page (docs/share-preview.md): the picture,
-- title and description messengers and social networks show when someone
-- sends tourricon.com (Open Graph og:image / og:title / og:description and
-- the Twitter card). An administrator changes them in the panel
-- («Превью ссылки», /admin/share) to put a new offer there.
--
--   * share_preview — one row (id = true): image_url (a 1200×630 JPEG the
--     panel made and uploaded to site-media/share/), image_alt_*, title_*,
--     description_* in Russian, English and Kyrgyz. An empty field: the
--     site's own text (the dictionaries' seo.pages.home) or its own picture.
--     Only the preview changes: the page's <title> and meta description —
--     what Google shows — stay the site's.
--   * Everyone reads the row (the home page's head is rendered by an
--     anonymous server). Only admin_save_share_preview writes it, logged as
--     share_preview.update.
--
-- Running this again changes nothing.

create table if not exists public.share_preview (
  id boolean primary key default true check (id),
  image_url text,
  image_alt_ru text,
  image_alt_en text,
  image_alt_ky text,
  title_ru text,
  title_en text,
  title_ky text,
  description_ru text,
  description_en text,
  description_ky text,
  updated_at timestamptz not null default now()
);

alter table public.share_preview enable row level security;

drop policy if exists "share preview read" on public.share_preview;
create policy "share preview read" on public.share_preview for select to anon, authenticated using (true);

revoke all on public.share_preview from anon, authenticated;
grant select on public.share_preview to anon, authenticated;

-- p_data: {image_url, image_alt_ru/en/ky, title_ru/en/ky, description_ru/en/ky}.
-- Empty texts become null. image_url: null (the site's picture) or a file of
-- site-media/share/. Returns the saved row.
create or replace function public.admin_save_share_preview(p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old jsonb := (select to_jsonb(s) from public.share_preview s where id);
  _new jsonb;
  _image text := nullif(btrim(coalesce(p_data ->> 'image_url', '')), '');
  _path text;
  _key text;
  _len int;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'invalid_data: Нет данных превью' using errcode = '22023', hint = 'invalid_data';
  end if;

  if _image is not null then
    _path := public.site_media_path(_image);
    if _path is null or _path not like 'share/%' then
      raise exception 'invalid_data: Картинку превью нужно загрузить в админке'
        using errcode = '22023', hint = 'invalid_image';
    end if;
  end if;

  foreach _key in array array['title_ru', 'title_en', 'title_ky'] loop
    _len := char_length(btrim(coalesce(p_data ->> _key, '')));
    if _len > 100 then
      raise exception 'invalid_data: Заголовок превью — до 100 символов' using errcode = '22023', hint = 'invalid_text';
    end if;
  end loop;
  foreach _key in array array['description_ru', 'description_en', 'description_ky',
                               'image_alt_ru', 'image_alt_en', 'image_alt_ky'] loop
    _len := char_length(btrim(coalesce(p_data ->> _key, '')));
    if _len > 300 then
      raise exception 'invalid_data: Описание превью — до 300 символов' using errcode = '22023', hint = 'invalid_text';
    end if;
  end loop;

  insert into public.share_preview as s (
    id, image_url, image_alt_ru, image_alt_en, image_alt_ky,
    title_ru, title_en, title_ky, description_ru, description_en, description_ky, updated_at
  ) values (
    true, _image,
    nullif(btrim(coalesce(p_data ->> 'image_alt_ru', '')), ''),
    nullif(btrim(coalesce(p_data ->> 'image_alt_en', '')), ''),
    nullif(btrim(coalesce(p_data ->> 'image_alt_ky', '')), ''),
    nullif(btrim(coalesce(p_data ->> 'title_ru', '')), ''),
    nullif(btrim(coalesce(p_data ->> 'title_en', '')), ''),
    nullif(btrim(coalesce(p_data ->> 'title_ky', '')), ''),
    nullif(btrim(coalesce(p_data ->> 'description_ru', '')), ''),
    nullif(btrim(coalesce(p_data ->> 'description_en', '')), ''),
    nullif(btrim(coalesce(p_data ->> 'description_ky', '')), ''),
    now()
  )
  on conflict (id) do update set
    image_url = excluded.image_url,
    image_alt_ru = excluded.image_alt_ru,
    image_alt_en = excluded.image_alt_en,
    image_alt_ky = excluded.image_alt_ky,
    title_ru = excluded.title_ru,
    title_en = excluded.title_en,
    title_ky = excluded.title_ky,
    description_ru = excluded.description_ru,
    description_en = excluded.description_en,
    description_ky = excluded.description_ky,
    updated_at = now();

  _new := (select to_jsonb(s) from public.share_preview s where id);
  perform public.log_admin_action('share_preview.update', 'share_preview', null, _old, _new);
  return _new;
end
$$;

revoke all on function public.admin_save_share_preview(jsonb) from public, anon;
grant execute on function public.admin_save_share_preview(jsonb) to authenticated;
