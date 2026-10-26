-- ============ partners: logos under the home hero, a page per partner ============
-- docs/partners.md.
--   * public.partners — name, logo, descriptions in ru/en/ky, links, order;
--   * everyone reads the shown partners; admins also read the hidden ones;
--   * admins write through admin_save_partner / admin_delete_partner /
--     admin_reorder_partners, each logged as partner.* in admin_audit_log.
-- Logos live in the public bucket site-media under partners/ (its admin write
-- policies already cover the folder). Supabase does not let SQL delete stored
-- files: admin_delete_partner returns the logo URL and the admin panel removes
-- the file through the Storage API.

-- ---------- link checks ----------
-- A website: http(s)://host.tld[:port][/…], no spaces, no user@ part — so no
-- javascript:, data: and the like.
create or replace function public.partner_website_ok(_url text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select _url ~* '^https?://[^[:space:]/?#@:]+\.[^[:space:]/?#@:]+(:[0-9]{1,5})?([/?#][^[:space:]]*)?$'
    and char_length(_url) <= 500
$$;

-- Instagram: only https://instagram.com/<handle>.
create or replace function public.partner_instagram_ok(_url text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select _url ~ '^https://instagram\.com/[A-Za-z0-9._]{1,30}$'
$$;

-- Telegram: only https://t.me/<handle>.
create or replace function public.partner_telegram_ok(_url text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select _url ~ '^https://t\.me/[A-Za-z0-9_]{4,32}$'
$$;

-- Plain checks with no data access: callable by anyone, so the table's CHECK
-- constraints work for every role that may write (service_role, the SQL editor).

-- ---------- table ----------
create table public.partners (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique constraint partners_slug_check check (slug ~ '^[a-z0-9][a-z0-9-]{0,59}$'),
  name text not null constraint partners_name_check check (char_length(name) between 1 and 80 and name = btrim(name)),
  logo_url text not null constraint partners_logo_check check (char_length(logo_url) between 1 and 1000),
  description_ru text constraint partners_description_ru_check check (char_length(description_ru) <= 3000),
  description_en text constraint partners_description_en_check check (char_length(description_en) <= 3000),
  description_ky text constraint partners_description_ky_check check (char_length(description_ky) <= 3000),
  website_url text constraint partners_website_check check (public.partner_website_ok(website_url)),
  instagram_url text constraint partners_instagram_check check (public.partner_instagram_ok(instagram_url)),
  telegram_url text constraint partners_telegram_check check (public.partner_telegram_ok(telegram_url)),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index partners_order_idx on public.partners (sort_order, name);

alter table public.partners enable row level security;
-- Writes go through the admin functions only.
revoke all on public.partners from anon, authenticated;
grant select on public.partners to anon, authenticated;
grant all on public.partners to service_role;
-- Two rules: guests may not call is_admin().
create policy "partners read shown" on public.partners
  for select to anon using (is_active);
create policy "partners read" on public.partners
  for select to authenticated using (is_active or (select public.is_admin()));

-- ---------- admin: save ----------
-- p_id null creates a partner (it goes to the end of the row), otherwise
-- updates it. p_data: name, logo_url, description_ru/en/ky, website_url,
-- instagram_url, telegram_url, slug (empty — built from the name, -2, -3 …
-- when taken), is_active. Empty texts and links are stored as null.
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
      website_url, instagram_url, telegram_url, is_active, sort_order)
    values (_slug, _name, _logo, _desc_ru, _desc_en, _desc_ky, _website, _instagram, _telegram, _active,
      coalesce((select max(p.sort_order) from public.partners p), 0) + 1)
    returning * into _new;
    perform public.log_admin_action('partner.create', 'partner', _new.id, null, to_jsonb(_new));
  else
    update public.partners p
    set slug = _slug, name = _name, logo_url = _logo,
        description_ru = _desc_ru, description_en = _desc_en, description_ky = _desc_ky,
        website_url = _website, instagram_url = _instagram, telegram_url = _telegram,
        is_active = _active, updated_at = now()
    where p.id = p_id
    returning * into _new;
    perform public.log_admin_action('partner.update', 'partner', _new.id, to_jsonb(_old), to_jsonb(_new));
  end if;
  return _new.id;
end
$$;

-- ---------- admin: delete ----------
-- Returns the logo URL for the admin panel to remove the file (null when
-- another partner still shows the same file).
create or replace function public.admin_delete_partner(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _row public.partners;
begin
  select * into _row from public.partners where id = p_id for update;
  if not found then
    raise exception 'partner_not_found: Партнёр не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  delete from public.partners where id = p_id;
  perform public.log_admin_action('partner.delete', 'partner', p_id, to_jsonb(_row), null);
  if exists (select 1 from public.partners p where p.logo_url = _row.logo_url) then
    return null;
  end if;
  return _row.logo_url;
end
$$;

-- ---------- admin: order ----------
-- p_ids: every partner exactly once, in the new order.
create or replace function public.admin_reorder_partners(p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _before jsonb;
  _after jsonb;
begin
  perform 1 from public.partners for update;
  if p_ids is null
     or cardinality(p_ids) <> (select count(*) from public.partners)
     or (select count(distinct x) from unnest(p_ids) x) <> cardinality(p_ids)
     or exists (select 1 from unnest(p_ids) x where not exists (select 1 from public.partners p where p.id = x)) then
    raise exception 'partner_invalid_order: Список партнёров изменился — обновите страницу' using errcode = '22023', hint = 'invalid_order';
  end if;

  select coalesce(jsonb_agg(p.name order by p.sort_order, p.name), '[]') into _before from public.partners p;
  update public.partners p
  set sort_order = o.ord
  from unnest(p_ids) with ordinality as o(id, ord)
  where p.id = o.id;
  select coalesce(jsonb_agg(p.name order by p.sort_order, p.name), '[]') into _after from public.partners p;

  perform public.log_admin_action('partner.reorder', 'partner', null,
    jsonb_build_object('order', _before), jsonb_build_object('order', _after));
end
$$;

revoke all on function public.admin_save_partner(uuid, jsonb) from public, anon;
revoke all on function public.admin_delete_partner(uuid) from public, anon;
revoke all on function public.admin_reorder_partners(uuid[]) from public, anon;
grant execute on function public.admin_save_partner(uuid, jsonb) to authenticated;
grant execute on function public.admin_delete_partner(uuid) to authenticated;
grant execute on function public.admin_reorder_partners(uuid[]) to authenticated;
