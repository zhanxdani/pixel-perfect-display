-- Hike guide articles (docs/hike-guides.md; docs/ios-native-plan.md, work «С1»).
--
-- Short articles the owner writes for the «В походе» tab of the iOS app: how
-- to dress, what to take, what to do when lost, altitude sickness, first aid,
-- tips. The owner edits them in /admin/hike-guides; the app downloads the
-- published ones with get_hike_guides() and keeps them for use without a
-- network. The site can show the same articles at /guides behind the rollout
-- flag «hike_guides» (off).
--
-- The body of an article is a list of plain blocks stored as JSON, one list
-- per language (heading, paragraph, steps, list, warning): a native screen
-- draws them without a web view or a Markdown parser.
--
-- The table is not readable directly: guests go through get_hike_guides(),
-- administrators through the admin_ functions.

-- ---------- the rollout flag of the site page /guides ----------
-- The whole list of keys again, as docs/flags.md asks.
alter table public.site_flags drop constraint if exists site_flags_key_check;
alter table public.site_flags add constraint site_flags_key_check
  check (key in ('shop_rent', 'investors_link', 'shop', 'agents_credit',
    'weather_widget', 'web_push', 'organizer_analytics', 'participants_list',
    'reply_templates', 'review_diff',
    'battle', 'xp_claims', 'league_discounts',
    'battle_nav', 'nomad_homes',
    'hike_guides'));
insert into public.site_flags (key, is_on, audience) values ('hike_guides', false, 'off')
on conflict (key) do nothing;

-- ---------- the body: a list of blocks ----------
-- Cleans one language's body from p_data: trims the texts, drops the empty
-- blocks and items, refuses anything that is not a known block. Returns a
-- JSON array (empty when there is no text).
--   {"type": "heading",   "text": "…"}
--   {"type": "paragraph", "text": "…"}
--   {"type": "steps",     "items": ["…", "…"]}   numbered, the order matters
--   {"type": "list",      "items": ["…", "…"]}   bulleted
--   {"type": "warning",   "text": "…"}
create or replace function public.hike_guide_body(_data jsonb, _key text)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  _in jsonb := _data -> _key;
  _out jsonb := '[]'::jsonb;
  _block jsonb;
  _type text;
  _text text;
  _items jsonb;
  _item jsonb;
  _line text;
begin
  if _in is null or jsonb_typeof(_in) = 'null' then
    return _out;
  end if;
  if jsonb_typeof(_in) <> 'array' then
    raise exception 'hike_guide_invalid_body: Текст статьи — список блоков' using errcode = '22023', hint = 'invalid_body';
  end if;
  for _block in select * from jsonb_array_elements(_in) loop
    if jsonb_typeof(_block) <> 'object' then
      raise exception 'hike_guide_invalid_body: Текст статьи — список блоков' using errcode = '22023', hint = 'invalid_body';
    end if;
    _type := _block ->> 'type';
    if _type in ('heading', 'paragraph', 'warning') then
      _text := nullif(btrim(coalesce(_block ->> 'text', '')), '');
      if _text is null then
        continue;
      end if;
      if char_length(_text) > (case _type when 'heading' then 120 else 2000 end) then
        raise exception 'hike_guide_text_too_long: Заголовок — до 120 символов, абзац и предупреждение — до 2000' using errcode = '22023', hint = 'text_too_long';
      end if;
      _out := _out || jsonb_build_array(jsonb_build_object('type', _type, 'text', _text));
    elsif _type in ('steps', 'list') then
      if jsonb_typeof(_block -> 'items') is distinct from 'array' then
        raise exception 'hike_guide_invalid_body: У списка и шагов должны быть пункты' using errcode = '22023', hint = 'invalid_body';
      end if;
      _items := '[]'::jsonb;
      for _item in select * from jsonb_array_elements(_block -> 'items') loop
        if jsonb_typeof(_item) <> 'string' then
          raise exception 'hike_guide_invalid_body: Пункт списка — текст' using errcode = '22023', hint = 'invalid_body';
        end if;
        _line := nullif(btrim(_item #>> '{}'), '');
        if _line is null then
          continue;
        end if;
        if char_length(_line) > 500 then
          raise exception 'hike_guide_text_too_long: Пункт списка — до 500 символов' using errcode = '22023', hint = 'text_too_long';
        end if;
        _items := _items || jsonb_build_array(_line);
      end loop;
      if jsonb_array_length(_items) = 0 then
        continue;
      end if;
      if jsonb_array_length(_items) > 40 then
        raise exception 'hike_guide_too_many_blocks: В одном списке — до 40 пунктов' using errcode = '22023', hint = 'too_many_blocks';
      end if;
      _out := _out || jsonb_build_array(jsonb_build_object('type', _type, 'items', _items));
    else
      raise exception 'hike_guide_invalid_block: Неизвестный блок статьи «%»', coalesce(_type, '') using errcode = '22023', hint = 'invalid_block';
    end if;
  end loop;
  if jsonb_array_length(_out) > 80 then
    raise exception 'hike_guide_too_many_blocks: В статье — до 80 блоков' using errcode = '22023', hint = 'too_many_blocks';
  end if;
  return _out;
end
$$;
revoke all on function public.hike_guide_body(jsonb, text) from public, anon, authenticated;

-- A text field of p_data: trimmed, empty → null, not longer than _max.
create or replace function public.hike_guide_text(_data jsonb, _key text, _max integer)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  _v text := nullif(btrim(coalesce(_data ->> _key, '')), '');
begin
  if char_length(_v) > _max then
    raise exception 'hike_guide_text_too_long: Поле «%» — не больше % символов', _key, _max using errcode = '22023', hint = 'text_too_long';
  end if;
  return _v;
end
$$;
revoke all on function public.hike_guide_text(jsonb, text, integer) from public, anon, authenticated;

-- The moment of a change, to the millisecond: «version» goes to the app and
-- comes back as p_since, and a client that keeps it as a date (Swift's Date,
-- JavaScript's) has no microseconds — with them the newest article would look
-- changed on every request.
create or replace function public.hike_guide_now()
returns timestamptz
language sql
volatile
set search_path = public
as $$
  select date_trunc('milliseconds', clock_timestamp())
$$;
revoke all on function public.hike_guide_now() from public, anon, authenticated;

-- ---------- the table ----------
create table if not exists public.hike_guides (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique constraint hike_guides_slug_check check (slug ~ '^[a-z0-9][a-z0-9-]{0,59}$'),
  category text not null constraint hike_guides_category_check
    check (category in ('clothing', 'gear', 'safety', 'health', 'tips')),
  -- The place inside the category, from 1.
  sort_order integer not null default 0,
  is_published boolean not null default false,
  -- A photo in site-media/guides/.
  cover_url text constraint hike_guides_cover_check check (char_length(cover_url) between 1 and 1000),
  title_ru text not null constraint hike_guides_title_ru_check check (char_length(title_ru) between 1 and 120),
  title_en text constraint hike_guides_title_en_check check (char_length(title_en) <= 120),
  title_ky text constraint hike_guides_title_ky_check check (char_length(title_ky) <= 120),
  summary_ru text constraint hike_guides_summary_ru_check check (char_length(summary_ru) <= 300),
  summary_en text constraint hike_guides_summary_en_check check (char_length(summary_en) <= 300),
  summary_ky text constraint hike_guides_summary_ky_check check (char_length(summary_ky) <= 300),
  body_ru jsonb not null default '[]'::jsonb constraint hike_guides_body_ru_check check (jsonb_typeof(body_ru) = 'array'),
  body_en jsonb not null default '[]'::jsonb constraint hike_guides_body_en_check check (jsonb_typeof(body_en) = 'array'),
  body_ky jsonb not null default '[]'::jsonb constraint hike_guides_body_ky_check check (jsonb_typeof(body_ky) = 'array'),
  -- The mountain guide or rescuer who checked the text; safety and health
  -- articles are not published without one.
  reviewed_by text constraint hike_guides_reviewed_by_check check (char_length(reviewed_by) <= 120),
  created_at timestamptz not null default now(),
  -- The version of the article: the app asks for what changed after the one it has.
  updated_at timestamptz not null default public.hike_guide_now(),
  constraint hike_guides_published_check check (
    not is_published
    or (jsonb_array_length(body_ru) > 0 and (category not in ('safety', 'health') or reviewed_by is not null))
  )
);
create index if not exists hike_guides_order_idx on public.hike_guides (category, sort_order, created_at);
create index if not exists hike_guides_updated_idx on public.hike_guides (updated_at);

alter table public.hike_guides enable row level security;
revoke all on public.hike_guides from anon, authenticated;
grant all on public.hike_guides to service_role;

-- ---------- site_media_in_use: the covers of the guides are in use ----------
-- The same signature as in 20261102150000_cc_tutorials.sql; every branch kept.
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
    or exists (select 1 from public.partners p where public.site_media_path(p.logo_url) = _path)
    or exists (select 1 from public.about_team_members m where public.site_media_path(m.photo_url) = _path)
    or exists (select 1 from public.about_settings s
      where _path in (public.site_media_path(s.hero_image_url), public.site_media_path(s.investor_deck_url)))
    or exists (select 1 from public.tutorial_videos v
      where _path in (public.site_media_path(v.video_url), public.site_media_path(v.poster_url)))
    or exists (select 1 from public.hike_guides g where public.site_media_path(g.cover_url) = _path)
$$;

-- ---------- everyone: the published articles ----------
-- p_lang: ru | en | ky (anything else — ru). An article is given in p_lang
-- when it has a title and a body in it (the summary falls back to Russian);
-- otherwise the whole article is Russian, and «lang» says which it is.
-- p_since: the «version» of the previous answer, or null for everything.
--
--   {"version": "<timestamptz>" | null,   pass it back as p_since
--    "lang": "en",
--    "guides": [{id, slug, category, sort_order, cover_url, title, summary,
--                body: [blocks], lang, reviewed_by, updated_at}],
--                                          published and changed after p_since,
--                                          in the order of the list
--    "ids": ["<uuid>", …]}                 every published article now: one
--                                          the app has and this list lacks
--                                          was hidden or deleted
create or replace function public.get_hike_guides(p_lang text default 'ru', p_since timestamptz default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with l as (
    select case when p_lang in ('ru', 'en', 'ky') then p_lang else 'ru' end as lang
  ), pub as (
    select g.*, l.lang as want,
      case l.lang
        when 'en' then nullif(btrim(g.title_en), '') is not null and jsonb_array_length(g.body_en) > 0
        when 'ky' then nullif(btrim(g.title_ky), '') is not null and jsonb_array_length(g.body_ky) > 0
        else true
      end as translated
    from public.hike_guides g, l
    where g.is_published
  )
  select jsonb_build_object(
    'version', greatest((select max(g.updated_at) from public.hike_guides g), p_since),
    'lang', (select lang from l),
    'guides', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'slug', p.slug,
        'category', p.category,
        'sort_order', p.sort_order,
        'cover_url', p.cover_url,
        'title', case when not p.translated then p.title_ru when p.want = 'en' then p.title_en when p.want = 'ky' then p.title_ky else p.title_ru end,
        'summary', case
          when not p.translated then p.summary_ru
          when p.want = 'en' then coalesce(nullif(btrim(p.summary_en), ''), p.summary_ru)
          when p.want = 'ky' then coalesce(nullif(btrim(p.summary_ky), ''), p.summary_ru)
          else p.summary_ru end,
        'body', case when not p.translated then p.body_ru when p.want = 'en' then p.body_en when p.want = 'ky' then p.body_ky else p.body_ru end,
        'lang', case when p.translated then p.want else 'ru' end,
        'reviewed_by', p.reviewed_by,
        'updated_at', p.updated_at
      ) order by array_position(array['clothing', 'gear', 'safety', 'health', 'tips'], p.category), p.sort_order, p.created_at, p.id)
      from pub p
      where p_since is null or p.updated_at > p_since), '[]'::jsonb),
    'ids', coalesce((select jsonb_agg(p.id order by p.id) from pub p), '[]'::jsonb)
  )
$$;

-- ---------- admin: every article, hidden ones too ----------
create or replace function public.admin_hike_guides()
returns setof public.hike_guides
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return query
    select g.* from public.hike_guides g
    order by array_position(array['clothing', 'gear', 'safety', 'health', 'tips'], g.category),
      g.sort_order, g.created_at, g.id;
end
$$;

-- The rule of publishing, for the save and the switch alike.
create or replace function public.hike_guide_assert_publishable(_category text, _body_ru jsonb, _reviewed_by text)
returns void
language plpgsql
immutable
set search_path = public
as $$
begin
  if jsonb_array_length(_body_ru) = 0 then
    raise exception 'hike_guide_empty_body: Нельзя опубликовать статью без русского текста' using errcode = '22023', hint = 'empty_body';
  end if;
  if _category in ('safety', 'health') and _reviewed_by is null then
    raise exception 'hike_guide_not_reviewed: Статьи о безопасности и здоровье публикуются после проверки горным гидом или спасателем — укажите, кто проверил текст' using errcode = '22023', hint = 'not_reviewed';
  end if;
end
$$;
revoke all on function public.hike_guide_assert_publishable(text, jsonb, text) from public, anon, authenticated;

-- ---------- admin: create or change an article ----------
-- p_data: title_ru (required), title_en, title_ky, summary_*, body_* (lists
-- of blocks), slug (empty — from the Russian title, -2, -3… when taken),
-- category, cover_url (a photo from site-media/guides/), reviewed_by,
-- is_published. The form sends everything: a field that is not in p_data is
-- empty. A new article, or one moved to another category, goes to the end of
-- its category.
create or replace function public.admin_save_hike_guide(p_id uuid, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.hike_guides;
  _new public.hike_guides;
  _title text;
  _slug text;
  _base text;
  _category text;
  _cover text;
  _reviewed text;
  _published boolean;
  _body_ru jsonb;
  _order integer;
  _n integer := 1;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'hike_guide_invalid_data: Нет данных для сохранения' using errcode = '22023', hint = 'invalid_data';
  end if;

  if p_id is not null then
    select * into _old from public.hike_guides where id = p_id for update;
    if not found then
      raise exception 'hike_guide_not_found: Статья не найдена' using errcode = '22023', hint = 'not_found';
    end if;
  end if;

  _title := public.hike_guide_text(p_data, 'title_ru', 120);
  if _title is null then
    raise exception 'hike_guide_invalid_title: Укажите название статьи — от 1 до 120 символов' using errcode = '22023', hint = 'invalid_title';
  end if;

  _category := nullif(btrim(coalesce(p_data ->> 'category', '')), '');
  if _category is null or _category not in ('clothing', 'gear', 'safety', 'health', 'tips') then
    raise exception 'hike_guide_invalid_category: Раздел — clothing, gear, safety, health или tips' using errcode = '22023', hint = 'invalid_category';
  end if;

  _cover := nullif(btrim(coalesce(p_data ->> 'cover_url', '')), '');
  if _cover is not null and (_old.id is null or _cover is distinct from _old.cover_url) then
    perform public.site_media_check(_cover, 'guides', 'image');
  end if;

  _reviewed := public.hike_guide_text(p_data, 'reviewed_by', 120);
  _body_ru := public.hike_guide_body(p_data, 'body_ru');
  _published := case jsonb_typeof(p_data -> 'is_published')
    when 'boolean' then (p_data ->> 'is_published')::boolean
    else coalesce(_old.is_published, false) end;
  if _published then
    perform public.hike_guide_assert_publishable(_category, _body_ru, _reviewed);
  end if;

  -- The address: the given one, or made from the title.
  _slug := nullif(btrim(coalesce(p_data ->> 'slug', '')), '');
  if _slug is not null then
    if _slug !~ '^[a-z0-9][a-z0-9-]{0,59}$' then
      raise exception 'hike_guide_invalid_slug: Адрес — строчные латинские буквы, цифры и дефис, до 60 символов' using errcode = '22023', hint = 'invalid_slug';
    end if;
    if exists (select 1 from public.hike_guides g where g.slug = _slug and g.id is distinct from p_id) then
      raise exception 'hike_guide_slug_taken: Такой адрес статьи уже занят' using errcode = '22023', hint = 'slug_taken';
    end if;
  elsif _old.id is not null then
    _slug := _old.slug;
  else
    _base := coalesce(nullif(rtrim(left(public.slugify(_title), 56), '-'), ''), 'guide');
    _slug := _base;
    while exists (select 1 from public.hike_guides g where g.slug = _slug) loop
      _n := _n + 1;
      _slug := _base || '-' || _n;
    end loop;
  end if;

  if _old.id is null or _old.category <> _category then
    _order := coalesce((select max(g.sort_order) from public.hike_guides g where g.category = _category), 0) + 1;
  else
    _order := _old.sort_order;
  end if;

  if _old.id is null then
    insert into public.hike_guides (
      slug, category, sort_order, is_published, cover_url,
      title_ru, title_en, title_ky, summary_ru, summary_en, summary_ky,
      body_ru, body_en, body_ky, reviewed_by, created_at, updated_at)
    values (
      _slug, _category, _order, _published, _cover,
      _title, public.hike_guide_text(p_data, 'title_en', 120), public.hike_guide_text(p_data, 'title_ky', 120),
      public.hike_guide_text(p_data, 'summary_ru', 300), public.hike_guide_text(p_data, 'summary_en', 300),
      public.hike_guide_text(p_data, 'summary_ky', 300),
      _body_ru, public.hike_guide_body(p_data, 'body_en'), public.hike_guide_body(p_data, 'body_ky'),
      _reviewed, public.hike_guide_now(), public.hike_guide_now())
    returning * into _new;
    perform public.log_admin_action('hike_guide.create', 'hike_guide', _new.id, null, to_jsonb(_new));
  else
    update public.hike_guides set
      slug = _slug,
      category = _category,
      sort_order = _order,
      is_published = _published,
      cover_url = _cover,
      title_ru = _title,
      title_en = public.hike_guide_text(p_data, 'title_en', 120),
      title_ky = public.hike_guide_text(p_data, 'title_ky', 120),
      summary_ru = public.hike_guide_text(p_data, 'summary_ru', 300),
      summary_en = public.hike_guide_text(p_data, 'summary_en', 300),
      summary_ky = public.hike_guide_text(p_data, 'summary_ky', 300),
      body_ru = _body_ru,
      body_en = public.hike_guide_body(p_data, 'body_en'),
      body_ky = public.hike_guide_body(p_data, 'body_ky'),
      reviewed_by = _reviewed
    where id = p_id
    returning * into _new;
    -- A save that changed nothing is not a new version for the app.
    if to_jsonb(_old) is distinct from to_jsonb(_new) then
      update public.hike_guides set updated_at = public.hike_guide_now() where id = p_id returning * into _new;
      perform public.log_admin_action('hike_guide.update', 'hike_guide', _new.id, to_jsonb(_old), to_jsonb(_new));
    end if;
  end if;
  return _new.id;
end
$$;

-- ---------- admin: publish or hide ----------
create or replace function public.admin_publish_hike_guide(p_id uuid, p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.hike_guides;
  _on boolean := coalesce(p_on, false);
begin
  select * into _old from public.hike_guides where id = p_id for update;
  if not found then
    raise exception 'hike_guide_not_found: Статья не найдена' using errcode = '22023', hint = 'not_found';
  end if;
  if _old.is_published = _on then
    return _on;
  end if;
  if _on then
    perform public.hike_guide_assert_publishable(_old.category, _old.body_ru, _old.reviewed_by);
  end if;
  update public.hike_guides set is_published = _on, updated_at = public.hike_guide_now() where id = p_id;
  perform public.log_admin_action(case when _on then 'hike_guide.publish' else 'hike_guide.hide' end,
    'hike_guide', p_id, jsonb_build_object('is_published', _old.is_published, 'title_ru', _old.title_ru),
    jsonb_build_object('is_published', _on, 'title_ru', _old.title_ru));
  return _on;
end
$$;

-- ---------- admin: delete an article ----------
-- Returns the cover when nothing else uses it: the panel removes it from Storage.
create or replace function public.admin_delete_hike_guide(p_id uuid)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _row public.hike_guides;
  _free text[] := '{}';
begin
  delete from public.hike_guides where id = p_id returning * into _row;
  if not found then
    raise exception 'hike_guide_not_found: Статья не найдена' using errcode = '22023', hint = 'not_found';
  end if;
  perform public.log_admin_action('hike_guide.delete', 'hike_guide', _row.id, to_jsonb(_row), null);
  if _row.cover_url is not null and not public.site_media_in_use(public.site_media_path(_row.cover_url)) then
    _free := _free || _row.cover_url;
  end if;
  return _free;
end
$$;

-- ---------- admin: the order inside a category ----------
-- p_ids: every article of the category, once, in the new order.
create or replace function public.admin_reorder_hike_guides(p_category text, p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _before text;
  _after text;
begin
  if p_ids is null
     or cardinality(p_ids) <> (select count(*) from public.hike_guides g where g.category = p_category)
     or (select count(distinct x) from unnest(p_ids) x) <> cardinality(p_ids)
     or exists (select 1 from unnest(p_ids) x
       where not exists (select 1 from public.hike_guides g where g.id = x and g.category = p_category)) then
    raise exception 'hike_guide_invalid_order: Список статей изменился — обновите страницу' using errcode = '22023', hint = 'invalid_order';
  end if;
  select string_agg(g.title_ru, ', ' order by g.sort_order, g.created_at, g.id) into _before
  from public.hike_guides g where g.category = p_category;
  update public.hike_guides g set sort_order = o.n, updated_at = public.hike_guide_now()
  from unnest(p_ids) with ordinality as o(id, n)
  where g.id = o.id and g.sort_order is distinct from o.n::integer;
  select string_agg(g.title_ru, ', ' order by g.sort_order, g.created_at, g.id) into _after
  from public.hike_guides g where g.category = p_category;
  if _before is distinct from _after then
    perform public.log_admin_action('hike_guide.reorder', 'hike_guide', null,
      jsonb_build_object('category', p_category, 'order', _before),
      jsonb_build_object('category', p_category, 'order', _after));
  end if;
end
$$;

revoke all on function public.get_hike_guides(text, timestamptz) from public;
grant execute on function public.get_hike_guides(text, timestamptz) to anon, authenticated, service_role;
revoke all on function public.admin_hike_guides() from public, anon;
revoke all on function public.admin_save_hike_guide(uuid, jsonb) from public, anon;
revoke all on function public.admin_publish_hike_guide(uuid, boolean) from public, anon;
revoke all on function public.admin_delete_hike_guide(uuid) from public, anon;
revoke all on function public.admin_reorder_hike_guides(text, uuid[]) from public, anon;
grant execute on function public.admin_hike_guides() to authenticated;
grant execute on function public.admin_save_hike_guide(uuid, jsonb) to authenticated;
grant execute on function public.admin_publish_hike_guide(uuid, boolean) to authenticated;
grant execute on function public.admin_delete_hike_guide(uuid) to authenticated;
grant execute on function public.admin_reorder_hike_guides(text, uuid[]) to authenticated;

-- ---------- four hidden drafts: a shape to edit, not advice ----------
-- They say what to write, not what to do in the mountains: the texts are
-- written or checked by a mountain guide or a rescuer before they are shown.
insert into public.hike_guides (slug, category, sort_order, is_published, title_ru, summary_ru, body_ru)
select v.slug, v.category, 1, false, v.title, v.summary, v.body::jsonb
from (values
  ('how-to-dress', 'clothing',
    'ЧЕРНОВИК: Как одеться в поход',
    'Черновик-образец. Текст не написан и не проверен — замените его своим.',
    '[
      {"type": "warning", "text": "Это черновик-образец: он показывает, как устроена статья. Советов здесь нет — напишите их сами и покажите горному гиду."},
      {"type": "heading", "text": "Три слоя одежды"},
      {"type": "paragraph", "text": "Напишите здесь, какие слои нужны и зачем каждый."},
      {"type": "list", "items": ["Первый слой: напишите, что это", "Второй слой: напишите, что это", "Третий слой: напишите, что это"]},
      {"type": "heading", "text": "Обувь и носки"},
      {"type": "paragraph", "text": "Напишите здесь, какую обувь брать на однодневный поход и на несколько дней."}
    ]'),
  ('what-to-pack', 'gear',
    'ЧЕРНОВИК: Что взять с собой',
    'Черновик-образец. Текст не написан и не проверен — замените его своим.',
    '[
      {"type": "warning", "text": "Это черновик-образец: он показывает, как устроена статья. Список вещей напишите сами и покажите горному гиду."},
      {"type": "heading", "text": "На однодневный поход"},
      {"type": "list", "items": ["Напишите первую вещь", "Напишите вторую вещь", "Напишите третью вещь"]},
      {"type": "heading", "text": "На поход с ночёвкой"},
      {"type": "list", "items": ["Напишите первую вещь", "Напишите вторую вещь"]}
    ]'),
  ('if-you-are-lost', 'safety',
    'ЧЕРНОВИК: Что делать, если вы заблудились',
    'Черновик-образец. Текст не написан и не проверен — такую статью пишет или проверяет спасатель.',
    '[
      {"type": "warning", "text": "Это черновик-образец: он показывает, как устроена статья. Порядок действий здесь не написан — его пишет или проверяет спасатель."},
      {"type": "heading", "text": "Порядок действий"},
      {"type": "steps", "items": ["Напишите первый шаг", "Напишите второй шаг", "Напишите третий шаг"]},
      {"type": "heading", "text": "Куда звонить"},
      {"type": "paragraph", "text": "Напишите здесь проверенные номера служб спасения и что им сказать."}
    ]'),
  ('altitude-sickness', 'health',
    'ЧЕРНОВИК: Горная болезнь',
    'Черновик-образец. Текст не написан и не проверен — такую статью пишет или проверяет врач или горный гид.',
    '[
      {"type": "warning", "text": "Это черновик-образец: он показывает, как устроена статья. Признаков и действий здесь нет — их пишет или проверяет врач или горный гид."},
      {"type": "heading", "text": "Как понять, что это она"},
      {"type": "list", "items": ["Напишите первый признак", "Напишите второй признак"]},
      {"type": "heading", "text": "Что делать"},
      {"type": "steps", "items": ["Напишите первый шаг", "Напишите второй шаг"]}
    ]')
) as v(slug, category, title, summary, body)
on conflict (slug) do nothing;

insert into public.cc_migration_marks(name) values ('20261217120000_cc_hike_guides') on conflict do nothing;
