-- ============ partners: the highlight in the row ============
-- A partner can be marked in the row under the hero (docs/partners.md,
-- «Выделение»): «brand» — the teal frame and the tag «Партнёр Tourricon»;
-- «gold» — the gold frame and the tag «Реклама», a paid place in the row.
-- admin_save_partner() takes «highlight» in p_data; absent — kept as it was
-- («none» for a new partner). The same as 0016_cc_partners.sql otherwise.

alter table public.partners
  add column highlight text not null default 'none'
    constraint partners_highlight_check check (highlight in ('none', 'brand', 'gold'));

create or replace function public.admin_save_partner(p_id uuid, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.partners;
  _new public.partners;
  _txt jsonb := coalesce(p_data, '{}'::jsonb);
  _name text := btrim(coalesce(_txt ->> 'name', ''));
  _logo text := nullif(btrim(coalesce(_txt ->> 'logo_url', '')), '');
  _desc_ru text := nullif(btrim(coalesce(_txt ->> 'description_ru', '')), '');
  _desc_en text := nullif(btrim(coalesce(_txt ->> 'description_en', '')), '');
  _desc_ky text := nullif(btrim(coalesce(_txt ->> 'description_ky', '')), '');
  _website text := nullif(btrim(coalesce(_txt ->> 'website_url', '')), '');
  _instagram text := nullif(btrim(coalesce(_txt ->> 'instagram_url', '')), '');
  _telegram text := nullif(btrim(coalesce(_txt ->> 'telegram_url', '')), '');
  _slug text := lower(btrim(coalesce(_txt ->> 'slug', '')));
  _active boolean := case jsonb_typeof(_txt -> 'is_active') when 'boolean' then (_txt ->> 'is_active')::boolean else true end;
  _highlight text := nullif(btrim(coalesce(_txt ->> 'highlight', '')), '');
  _base text;
  _n integer := 1;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'partner_invalid_data: Нет данных партнёра' using errcode = '22023', hint = 'invalid_data';
  end if;
  if p_id is not null then
    select * into _old from public.partners where id = p_id for update;
    if not found then
      raise exception 'partner_not_found: Партнёр не найден' using errcode = 'P0002', hint = 'not_found';
    end if;
  end if;

  if char_length(_name) < 1 or char_length(_name) > 80 then
    raise exception 'partner_invalid_name: Название — от 1 до 80 символов' using errcode = '22023', hint = 'invalid_name';
  end if;
  if _logo is null then
    raise exception 'partner_logo_required: Загрузите логотип' using errcode = '22023', hint = 'logo_required';
  end if;
  -- A new logo must be a file the admin uploaded to site-media/partners/.
  if _old.id is null or _logo is distinct from _old.logo_url then
    perform public.site_media_check(_logo, 'partners', 'image');
  end if;
  if char_length(coalesce(_desc_ru, '')) > 3000 or char_length(coalesce(_desc_en, '')) > 3000
     or char_length(coalesce(_desc_ky, '')) > 3000 then
    raise exception 'partner_text_too_long: Описание — не больше 3000 символов' using errcode = '22023', hint = 'text_too_long';
  end if;
  if _website is not null and not public.partner_website_ok(_website) then
    raise exception 'partner_invalid_website: Сайт — ссылка вида https://example.kg' using errcode = '22023', hint = 'invalid_website';
  end if;
  if _instagram is not null and not public.partner_instagram_ok(_instagram) then
    raise exception 'partner_invalid_instagram: Instagram — ссылка вида https://instagram.com/имя' using errcode = '22023', hint = 'invalid_instagram';
  end if;
  if _telegram is not null and not public.partner_telegram_ok(_telegram) then
    raise exception 'partner_invalid_telegram: Telegram — ссылка вида https://t.me/имя' using errcode = '22023', hint = 'invalid_telegram';
  end if;
  -- The highlight: absent — as it was («none» for a new partner).
  _highlight := coalesce(_highlight, _old.highlight, 'none');
  if _highlight not in ('none', 'brand', 'gold') then
    raise exception 'partner_invalid_highlight: Выделение — none, brand или gold' using errcode = '22023', hint = 'invalid_highlight';
  end if;

  if _slug = '' then
    -- Room for «-NN» within 60 characters.
    _base := rtrim(left(public.slugify(_name), 56), '-');
    if _base = '' then
      _base := 'partner';
    end if;
    _slug := _base;
    while exists (select 1 from public.partners p where p.slug = _slug and p.id is distinct from p_id) loop
      _n := _n + 1;
      _slug := _base || '-' || _n;
    end loop;
  else
    if _slug !~ '^[a-z0-9][a-z0-9-]{0,59}$' then
      raise exception 'partner_invalid_slug: Адрес страницы — латиница, цифры и дефис, до 60 символов' using errcode = '22023', hint = 'invalid_slug';
    end if;
    if exists (select 1 from public.partners p where p.slug = _slug and p.id is distinct from p_id) then
      raise exception 'partner_slug_taken: Такой адрес страницы уже занят' using errcode = '23505', hint = 'slug_taken';
    end if;
  end if;

  if p_id is null then
    insert into public.partners (slug, name, logo_url, description_ru, description_en, description_ky,
      website_url, instagram_url, telegram_url, is_active, sort_order, highlight)
    values (_slug, _name, _logo, _desc_ru, _desc_en, _desc_ky, _website, _instagram, _telegram, _active,
      coalesce((select max(p.sort_order) from public.partners p), 0) + 1, _highlight)
    returning * into _new;
    perform public.log_admin_action('partner.create', 'partner', _new.id, null, to_jsonb(_new));
  else
    update public.partners p
    set slug = _slug, name = _name, logo_url = _logo,
        description_ru = _desc_ru, description_en = _desc_en, description_ky = _desc_ky,
        website_url = _website, instagram_url = _instagram, telegram_url = _telegram,
        is_active = _active, highlight = _highlight, updated_at = now()
    where p.id = p_id
    returning * into _new;
    perform public.log_admin_action('partner.update', 'partner', _new.id, to_jsonb(_old), to_jsonb(_new));
  end if;
  return _new.id;
end
$$;
