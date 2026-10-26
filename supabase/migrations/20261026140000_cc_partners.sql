-- Partners of Tourricon (docs/partners.md): the row of logos that moves under
-- the home page hero, the page /partners and a page for each partner
-- (/partners/{slug}) with the description and links to the website,
-- Instagram and Telegram.
--
-- Everyone reads the shown partners; admins also see the hidden ones and write
-- through admin_save_partner(), admin_delete_partner() and
-- admin_reorder_partners(). Every change goes to the admin log (partner.*).
--
-- Logos: the public bucket "site-media" under "partners/…" — the admin
-- policies of 0005_cc_home_hero already cover it. Nothing is seeded: while
-- there are no shown partners the row is not on the page.

create table public.partners (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{0,59}$'),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  logo_url text not null check (char_length(logo_url) between 1 and 1000 and logo_url ~ '^(https?://|/)'),
  -- The description is written in Russian; English and Kyrgyz are optional
  -- (the page shows the Russian text when there is none).
  description_ru text check (char_length(description_ru) <= 3000),
  description_en text check (char_length(description_en) <= 3000),
  description_ky text check (char_length(description_ky) <= 3000),
  website_url text check (char_length(website_url) <= 300 and website_url ~ '^https?://[^\s/$.?#][^\s]*$'),
  instagram_url text check (char_length(instagram_url) <= 300
    and instagram_url ~* '^https://(www\.)?instagram\.com/[a-z0-9._]{1,30}/?$'),
  telegram_url text check (char_length(telegram_url) <= 300
    and telegram_url ~* '^https://t\.me/[a-z0-9_+]{3,64}/?$'),
  is_active boolean not null default true,
  sort_order integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index partners_sort_idx on public.partners (sort_order);

alter table public.partners enable row level security;

create policy "partners public read" on public.partners
  for select to anon using (is_active);
create policy "partners read" on public.partners
  for select to authenticated using (is_active or (select public.is_admin()));

grant select on public.partners to anon, authenticated;
revoke insert, update, delete on public.partners from anon, authenticated;
grant all on public.partners to service_role;

-- A link field: trimmed, empty → null, else it must match `_re`.
create or replace function public.partner_link(_value text, _re text, _what text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  _v text := nullif(btrim(coalesce(_value, '')), '');
begin
  if _v is not null and (char_length(_v) > 300 or _v !~* _re) then
    raise exception 'partner_invalid_link: Неверная ссылка: %', _what
      using errcode = '22023', hint = 'invalid_link';
  end if;
  return _v;
end
$$;
revoke all on function public.partner_link(text, text, text) from public, anon, authenticated;

-- Creates (p_id null) or updates a partner; returns its id.
--   p_data = { name, slug?, logo_url, description_ru, description_en,
--              description_ky, website_url, instagram_url, telegram_url,
--              is_active }
-- slug: empty → made from the name (slugify), with -2, -3… when taken.
-- A new partner goes to the end of the row.
create or replace function public.admin_save_partner(p_id uuid, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.partners;
  _id uuid;
  _name text;
  _slug text;
  _base text;
  _n integer := 1;
  _logo text;
  _t text;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'partner_invalid_data: Нет данных для сохранения' using errcode = '22023', hint = 'invalid_data';
  end if;

  if p_id is not null then
    select * into _old from public.partners where id = p_id for update;
    if not found then
      raise exception 'partner_not_found: Партнёр не найден' using errcode = 'P0002', hint = 'not_found';
    end if;
  end if;

  _name := btrim(coalesce(p_data ->> 'name', ''));
  if char_length(_name) not between 1 and 80 then
    raise exception 'partner_invalid_name: Название — от 1 до 80 символов' using errcode = '22023', hint = 'invalid_name';
  end if;

  _logo := btrim(coalesce(p_data ->> 'logo_url', ''));
  if _logo = '' or char_length(_logo) > 1000 or _logo !~ '^(https?://|/)' then
    raise exception 'partner_invalid_logo: Добавьте логотип' using errcode = '22023', hint = 'invalid_logo';
  end if;

  foreach _t in array array['description_ru', 'description_en', 'description_ky'] loop
    if char_length(btrim(coalesce(p_data ->> _t, ''))) > 3000 then
      raise exception 'partner_text_too_long: Описание — не больше 3000 символов' using errcode = '22023', hint = 'invalid_text';
    end if;
  end loop;

  _slug := lower(btrim(coalesce(p_data ->> 'slug', '')));
  if _slug = '' then
    _base := coalesce(nullif(public.slugify(_name), ''), 'partner');
    _base := left(_base, 55);
    _slug := _base;
    while exists (select 1 from public.partners where slug = _slug and id is distinct from p_id) loop
      _n := _n + 1;
      _slug := _base || '-' || _n;
    end loop;
  elsif _slug !~ '^[a-z0-9][a-z0-9-]{0,59}$' then
    raise exception 'partner_invalid_slug: Адрес страницы — латиница, цифры и дефис, до 60 символов'
      using errcode = '22023', hint = 'invalid_slug';
  elsif exists (select 1 from public.partners where slug = _slug and id is distinct from p_id) then
    raise exception 'partner_slug_taken: Такой адрес страницы уже занят' using errcode = '23505', hint = 'slug_taken';
  end if;

  if p_id is null then
    insert into public.partners (
      slug, name, logo_url, description_ru, description_en, description_ky,
      website_url, instagram_url, telegram_url, is_active, sort_order
    ) values (
      _slug, _name, _logo,
      nullif(btrim(coalesce(p_data ->> 'description_ru', '')), ''),
      nullif(btrim(coalesce(p_data ->> 'description_en', '')), ''),
      nullif(btrim(coalesce(p_data ->> 'description_ky', '')), ''),
      public.partner_link(p_data ->> 'website_url', '^https?://[^\s/$.?#][^\s]*$', 'сайт'),
      public.partner_link(p_data ->> 'instagram_url', '^https://(www\.)?instagram\.com/[a-z0-9._]{1,30}/?$', 'Instagram'),
      public.partner_link(p_data ->> 'telegram_url', '^https://t\.me/[a-z0-9_+]{3,64}/?$', 'Telegram'),
      coalesce(p_data -> 'is_active', 'true'::jsonb) <> 'false'::jsonb,
      coalesce((select max(sort_order) from public.partners), 0) + 1
    )
    returning id into _id;
  else
    update public.partners set
      slug = _slug,
      name = _name,
      logo_url = _logo,
      description_ru = nullif(btrim(coalesce(p_data ->> 'description_ru', '')), ''),
      description_en = nullif(btrim(coalesce(p_data ->> 'description_en', '')), ''),
      description_ky = nullif(btrim(coalesce(p_data ->> 'description_ky', '')), ''),
      website_url = public.partner_link(p_data ->> 'website_url', '^https?://[^\s/$.?#][^\s]*$', 'сайт'),
      instagram_url = public.partner_link(p_data ->> 'instagram_url', '^https://(www\.)?instagram\.com/[a-z0-9._]{1,30}/?$', 'Instagram'),
      telegram_url = public.partner_link(p_data ->> 'telegram_url', '^https://t\.me/[a-z0-9_+]{3,64}/?$', 'Telegram'),
      is_active = coalesce(p_data -> 'is_active', 'true'::jsonb) <> 'false'::jsonb,
      updated_at = now()
    where id = p_id;
    _id := p_id;
  end if;

  perform public.log_admin_action(
    case when p_id is null then 'partner.create' else 'partner.update' end,
    'partner', _id,
    case when p_id is null then null else to_jsonb(_old) - 'created_at' - 'updated_at' - 'sort_order' end,
    (select to_jsonb(p) - 'created_at' - 'updated_at' - 'sort_order' from public.partners p where p.id = _id));
  return _id;
end
$$;
revoke all on function public.admin_save_partner(uuid, jsonb) from public, anon;
grant execute on function public.admin_save_partner(uuid, jsonb) to authenticated;

-- Deletes a partner; returns its logo URL so the page can remove the file.
create or replace function public.admin_delete_partner(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.partners;
begin
  delete from public.partners where id = p_id returning * into _old;
  if not found then
    raise exception 'partner_not_found: Партнёр не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform public.log_admin_action('partner.delete', 'partner', p_id,
    to_jsonb(_old) - 'created_at' - 'updated_at' - 'sort_order', null);
  return _old.logo_url;
end
$$;
revoke all on function public.admin_delete_partner(uuid) from public, anon;
grant execute on function public.admin_delete_partner(uuid) to authenticated;

-- The new order of the row: every partner's id, each once.
create or replace function public.admin_reorder_partners(p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old jsonb;
begin
  if p_ids is null
    or cardinality(p_ids) <> (select count(*) from public.partners)
    or cardinality(p_ids) <> (select count(distinct x) from unnest(p_ids) x)
    or exists (select 1 from unnest(p_ids) x where not exists (select 1 from public.partners p where p.id = x)) then
    raise exception 'partner_invalid_order: Список партнёров устарел, обновите страницу'
      using errcode = '22023', hint = 'invalid_order';
  end if;

  select coalesce(jsonb_agg(p.name order by p.sort_order), '[]'::jsonb) into _old from public.partners p;

  update public.partners p set sort_order = o.n
  from unnest(p_ids) with ordinality as o(id, n)
  where p.id = o.id and p.sort_order is distinct from o.n;

  perform public.log_admin_action('partner.reorder', 'partner', null,
    jsonb_build_object('order', _old),
    jsonb_build_object('order', (select jsonb_agg(p.name order by p.sort_order) from public.partners p)));
end
$$;
revoke all on function public.admin_reorder_partners(uuid[]) from public, anon;
grant execute on function public.admin_reorder_partners(uuid[]) to authenticated;
