-- i18n data layer: the English version of the site (and Kyrgyz later), see docs/i18n.md.
--
-- Languages are codes 'ru', 'en', 'ky'. Russian is the default and the
-- original language of everything written so far. Adding Kyrgyz needs no
-- schema change: the checks below already allow 'ky', translations are rows,
-- and reference names (regions, categories, locations) take extra languages
-- from their `names` jsonb ({"ky": "..."}).

-- ============ language columns ============

alter table public.profiles
  add column preferred_language text not null default 'ru'
    constraint profiles_preferred_language_check check (preferred_language in ('ru', 'en', 'ky'));
-- People change their own language (like name and phone).
grant update (preferred_language) on public.profiles to authenticated;

alter table public.tours
  add column original_language text not null default 'ru'
    constraint tours_original_language_check check (original_language in ('ru', 'en', 'ky'));

alter table public.organizer_profiles
  add column original_language text not null default 'ru'
    constraint organizer_profiles_original_language_check check (original_language in ('ru', 'en', 'ky'));

-- The tourist's language when the booking was made: the organizer can answer in it.
alter table public.bookings
  add column language text not null default 'ru'
    constraint bookings_language_check check (language in ('ru', 'en', 'ky'));

-- The language the review is written in; reviews are never translated.
alter table public.reviews
  add column language text not null default 'ru'
    constraint reviews_language_check check (language in ('ru', 'en', 'ky'));

-- Existing reviews: Cyrillic means Russian, any other text English; no text
-- at all stays 'ru'. updated_at is left alone (it is not an edit).
alter table public.reviews disable trigger reviews_set_updated_at;
update public.reviews
set language = 'en'
where nullif(btrim(coalesce(text, '')), '') is not null
  and text !~ '[А-Яа-яЁё]';
alter table public.reviews enable trigger reviews_set_updated_at;

-- ============ reference names in other languages ============

-- name_ru / name_en stay the main columns; `names` holds any further
-- language ({"ky": "Ысык-Көл"}), `synonyms` extra search words (any language).
alter table public.regions
  add column names jsonb not null default '{}'::jsonb,
  add column synonyms text[] not null default '{}';
alter table public.categories
  add column names jsonb not null default '{}'::jsonb,
  add column synonyms text[] not null default '{}';
alter table public.locations
  add column names jsonb not null default '{}'::jsonb;

-- ============ helpers ============

-- A supported language code; anything else (null, 'de', '') is Russian.
create or replace function public.i18n_lang(_lang text)
returns text
language sql
immutable
set search_path = public
as $$
  select case when lower(btrim(_lang)) in ('ru', 'en', 'ky') then lower(btrim(_lang)) else 'ru' end
$$;

-- A reference name (region, category, location) in a language: name_en for
-- English, `names` for other languages, Russian when there is none.
create or replace function public.i18n_ref_name(_name_ru text, _name_en text, _names jsonb, _lang text)
returns text
language sql
immutable
set search_path = public
as $$
  select case public.i18n_lang(_lang)
    when 'ru' then _name_ru
    when 'en' then coalesce(nullif(btrim(_name_en), ''), _name_ru)
    else coalesce(nullif(btrim(_names ->> public.i18n_lang(_lang)), ''), _name_ru)
  end
$$;

-- The language of a text: Cyrillic is Russian (or Kyrgyz when the author
-- prefers Kyrgyz), other text English; no text — the author's language.
create or replace function public.i18n_detect_language(_text text, _preferred text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when nullif(btrim(coalesce(_text, '')), '') is null then public.i18n_lang(_preferred)
    when _text ~ '[А-Яа-яЁёӨөҮүҢң]' then case when public.i18n_lang(_preferred) = 'ky' then 'ky' else 'ru' end
    else 'en'
  end
$$;

grant execute on function public.i18n_lang(text) to anon, authenticated;
grant execute on function public.i18n_ref_name(text, text, jsonb, text) to anon, authenticated;
grant execute on function public.i18n_detect_language(text, text) to anon, authenticated;

-- The signed-in organizer owns this (not deleted) tour.
create or replace function public.is_own_tour(_tour_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.tours t
    where t.id = _tour_id
      and t.deleted_at is null
      and t.organizer_id = public.my_organizer_id()
  )
$$;
revoke all on function public.is_own_tour(uuid) from public, anon;
grant execute on function public.is_own_tour(uuid) to authenticated;

-- ============ translation tables ============

create table public.tour_translations (
  id uuid primary key default gen_random_uuid(),
  tour_id uuid not null references public.tours (id) on delete cascade,
  lang text not null check (lang in ('ru', 'en', 'ky')),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  short_description text check (char_length(short_description) <= 500),
  description text check (char_length(description) <= 10000),
  included text[] not null default '{}',
  not_included text[] not null default '{}',
  what_to_bring text[] not null default '{}',
  requirements text check (char_length(requirements) <= 3000),
  -- 'organizer': written by the organizer; 'auto': machine or editorial (demo).
  source text not null default 'organizer' check (source in ('organizer', 'auto')),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tour_id, lang)
);

create table public.tour_day_translations (
  id uuid primary key default gen_random_uuid(),
  tour_day_id uuid not null references public.tour_days (id) on delete cascade,
  lang text not null check (lang in ('ru', 'en', 'ky')),
  title text check (char_length(title) <= 300),
  description text check (char_length(description) <= 5000),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tour_day_id, lang)
);

create table public.organizer_translations (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.organizer_profiles (id) on delete cascade,
  lang text not null check (lang in ('ru', 'en', 'ky')),
  description text check (char_length(description) <= 3000),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organizer_id, lang)
);

create index tour_translations_lang_idx on public.tour_translations (lang);
create index tour_day_translations_lang_idx on public.tour_day_translations (lang);

-- updated_at on every change; what people write themselves is never demo or
-- automatic (only migrations and admins set those).
create or replace function public.i18n_translation_before_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
  end if;
  if auth.uid() is not null and not public.is_admin() then
    new.is_demo := false;
  end if;
  return new;
end
$$;

create or replace function public.tour_translation_before_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.source := 'organizer';
  end if;
  return new;
end
$$;

-- A published (or hidden) tour whose translation an organizer changes is
-- flagged for the admin, as the tour page shows it right away.
create or replace function public.i18n_mark_tour_edited()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _tour uuid;
begin
  if auth.uid() is null or public.is_admin() then
    return null;
  end if;
  if tg_table_name = 'tour_translations' then
    _tour := case when tg_op = 'DELETE' then old.tour_id else new.tour_id end;
  else
    select d.tour_id into _tour
    from public.tour_days d
    where d.id = case when tg_op = 'DELETE' then old.tour_day_id else new.tour_day_id end;
  end if;
  update public.tours
  set edited_after_review = true
  where id = _tour and status in ('published', 'hidden') and not edited_after_review;
  return null;
end
$$;

-- Trigger functions only (triggers run them whatever the caller's rights).
revoke all on function public.i18n_translation_before_write() from public, anon, authenticated;
revoke all on function public.tour_translation_before_write() from public, anon, authenticated;
revoke all on function public.i18n_mark_tour_edited() from public, anon, authenticated;

create trigger tour_translations_before_write
  before insert or update on public.tour_translations
  for each row execute function public.i18n_translation_before_write();
create trigger tour_translations_source
  before insert or update on public.tour_translations
  for each row execute function public.tour_translation_before_write();
create trigger tour_translations_mark_edited
  after insert or update or delete on public.tour_translations
  for each row execute function public.i18n_mark_tour_edited();

create trigger tour_day_translations_before_write
  before insert or update on public.tour_day_translations
  for each row execute function public.i18n_translation_before_write();
create trigger tour_day_translations_mark_edited
  after insert or update or delete on public.tour_day_translations
  for each row execute function public.i18n_mark_tour_edited();

create trigger organizer_translations_before_write
  before insert or update on public.organizer_translations
  for each row execute function public.i18n_translation_before_write();

-- ============ RLS ============
-- Read: whoever can see the tour (or day, or organizer) sees its translations —
-- the subqueries go through the parent table's own policies (guests: public
-- tours of active organizers; organizers: also their own; admins: all).
-- Write: the owning organizer, and admins.

alter table public.tour_translations enable row level security;
alter table public.tour_day_translations enable row level security;
alter table public.organizer_translations enable row level security;

grant select on public.tour_translations, public.tour_day_translations, public.organizer_translations
  to anon, authenticated;
grant insert, update, delete on public.tour_translations, public.tour_day_translations,
  public.organizer_translations to authenticated;

create policy "tour_translations read with the tour" on public.tour_translations
  for select to anon, authenticated
  using (exists (select 1 from public.tours t where t.id = tour_translations.tour_id));
create policy "tour_translations own write" on public.tour_translations
  for all to authenticated
  using (public.is_own_tour(tour_id) and public.is_active_user(auth.uid()))
  with check (public.is_own_tour(tour_id) and public.is_active_user(auth.uid()));
create policy "tour_translations admin all" on public.tour_translations
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "tour_day_translations read with the day" on public.tour_day_translations
  for select to anon, authenticated
  using (exists (select 1 from public.tour_days d where d.id = tour_day_translations.tour_day_id));
create policy "tour_day_translations own write" on public.tour_day_translations
  for all to authenticated
  using (exists (
    select 1 from public.tour_days d
    where d.id = tour_day_translations.tour_day_id and public.is_own_tour(d.tour_id))
    and public.is_active_user(auth.uid()))
  with check (exists (
    select 1 from public.tour_days d
    where d.id = tour_day_translations.tour_day_id and public.is_own_tour(d.tour_id))
    and public.is_active_user(auth.uid()));
create policy "tour_day_translations admin all" on public.tour_day_translations
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "organizer_translations read with the organizer" on public.organizer_translations
  for select to anon, authenticated
  using (exists (select 1 from public.organizer_profiles o where o.id = organizer_translations.organizer_id));
create policy "organizer_translations own write" on public.organizer_translations
  for all to authenticated
  using (organizer_id = public.my_organizer_id())
  with check (organizer_id = public.my_organizer_id());
create policy "organizer_translations admin all" on public.organizer_translations
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- ============ writing translations ============

-- The single entry point of the tour form for a translation:
--   p_data = { title, short_description, description, included[], not_included[],
--              what_to_bring[], requirements, days: [{ tour_day_id, title, description }] }
-- Same limits as save_tour. Days left out of `days` keep their translation; a
-- day sent with an empty title and description loses it; no `days` key — days
-- untouched. Saved as the organizer's own text (source 'organizer'). A
-- published (or hidden) tour gets edited_after_review = true for the admin
-- (trigger i18n_mark_tour_edited); its status does not change.
create or replace function public.upsert_tour_translation(p_tour_id uuid, p_lang text, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _tour public.tours%rowtype;
  _lang text := lower(btrim(coalesce(p_lang, '')));
  _title text;
  _short text;
  _descr text;
  _req text;
  _included text[];
  _not_included text[];
  _bring text[];
  _id uuid;
  _day jsonb;
  _day_id uuid;
  _day_title text;
  _day_descr text;
begin
  select * into _tour from public.tours t
  where t.id = p_tour_id and t.deleted_at is null
  for update;
  if not found or not (_tour.organizer_id = public.my_organizer_id() or public.is_admin()) then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _lang not in ('ru', 'en', 'ky') then
    raise exception 'translation_invalid_language: Неизвестный язык перевода' using errcode = '22023', hint = 'invalid_language';
  end if;
  if _lang = _tour.original_language then
    raise exception 'translation_same_language: Перевод на язык оригинала не нужен — измените сам тур'
      using errcode = '22023', hint = 'same_language';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'translation_invalid_data: Нет данных перевода' using errcode = '22023', hint = 'invalid_data';
  end if;

  _title := btrim(coalesce(p_data ->> 'title', ''));
  _short := nullif(btrim(coalesce(p_data ->> 'short_description', '')), '');
  _descr := nullif(btrim(coalesce(p_data ->> 'description', '')), '');
  _req := nullif(btrim(coalesce(p_data ->> 'requirements', '')), '');
  if char_length(_title) < 3 or char_length(_title) > 120 then
    raise exception 'translation_invalid_title: Название перевода — от 3 до 120 символов'
      using errcode = '22023', hint = 'invalid_title';
  end if;
  if char_length(coalesce(_short, '')) > 300 then
    raise exception 'translation_invalid_short_description: Краткое описание — не больше 300 символов'
      using errcode = '22023', hint = 'invalid_short_description';
  end if;
  if char_length(coalesce(_descr, '')) > 5000 then
    raise exception 'translation_invalid_description: Описание — не больше 5000 символов'
      using errcode = '22023', hint = 'invalid_description';
  end if;
  if char_length(coalesce(_req, '')) > 2000 then
    raise exception 'translation_text_too_long: Слишком длинный текст требований'
      using errcode = '22023', hint = 'invalid_text';
  end if;
  _included := public.jsonb_text_list(p_data -> 'included', 30, 200, 'included');
  _not_included := public.jsonb_text_list(p_data -> 'not_included', 30, 200, 'not_included');
  _bring := public.jsonb_text_list(p_data -> 'what_to_bring', 30, 200, 'what_to_bring');

  insert into public.tour_translations as tt (
    tour_id, lang, title, short_description, description, included, not_included, what_to_bring,
    requirements, source, is_demo
  ) values (
    _tour.id, _lang, _title, _short, _descr, _included, _not_included, _bring, _req, 'organizer', false
  )
  on conflict (tour_id, lang) do update set
    title = excluded.title,
    short_description = excluded.short_description,
    description = excluded.description,
    included = excluded.included,
    not_included = excluded.not_included,
    what_to_bring = excluded.what_to_bring,
    requirements = excluded.requirements,
    source = 'organizer',
    is_demo = false
  returning tt.id into _id;

  if p_data ? 'days' and jsonb_typeof(p_data -> 'days') <> 'null' then
    if jsonb_typeof(p_data -> 'days') <> 'array' then
      raise exception 'translation_invalid_days: Программа по дням должна быть списком'
        using errcode = '22023', hint = 'invalid_days';
    end if;
    if jsonb_array_length(p_data -> 'days') > 60 then
      raise exception 'translation_invalid_days: Слишком много дней в программе'
        using errcode = '22023', hint = 'invalid_days';
    end if;
    for _day in select * from jsonb_array_elements(p_data -> 'days') loop
      if jsonb_typeof(_day) <> 'object'
        or (_day ->> 'tour_day_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'translation_invalid_day: День программы не найден'
          using errcode = '22023', hint = 'invalid_day';
      end if;
      _day_id := (_day ->> 'tour_day_id')::uuid;
      if not exists (select 1 from public.tour_days d where d.id = _day_id and d.tour_id = _tour.id) then
        raise exception 'translation_invalid_day: День программы не найден'
          using errcode = '22023', hint = 'invalid_day';
      end if;
      _day_title := nullif(btrim(coalesce(_day ->> 'title', '')), '');
      _day_descr := nullif(btrim(coalesce(_day ->> 'description', '')), '');
      if char_length(coalesce(_day_title, '')) > 200 or char_length(coalesce(_day_descr, '')) > 3000 then
        raise exception 'translation_day_text_too_long: Слишком длинный текст в программе по дням'
          using errcode = '22023', hint = 'invalid_days';
      end if;
      if _day_title is null and _day_descr is null then
        delete from public.tour_day_translations where tour_day_id = _day_id and lang = _lang;
      else
        insert into public.tour_day_translations (tour_day_id, lang, title, description, is_demo)
        values (_day_id, _lang, _day_title, _day_descr, false)
        on conflict (tour_day_id, lang) do update set
          title = excluded.title, description = excluded.description, is_demo = false;
      end if;
    end loop;
  end if;

  return _id;
end
$$;
revoke all on function public.upsert_tour_translation(uuid, text, jsonb) from public, anon;
grant execute on function public.upsert_tour_translation(uuid, text, jsonb) to authenticated;

-- Removes the tour's translation into p_lang with its days. True if there was one.
create or replace function public.delete_tour_translation(p_tour_id uuid, p_lang text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _tour public.tours%rowtype;
  _lang text := lower(btrim(coalesce(p_lang, '')));
  _n integer;
begin
  select * into _tour from public.tours t
  where t.id = p_tour_id and t.deleted_at is null
  for update;
  if not found or not (_tour.organizer_id = public.my_organizer_id() or public.is_admin()) then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _lang not in ('ru', 'en', 'ky') then
    raise exception 'translation_invalid_language: Неизвестный язык перевода' using errcode = '22023', hint = 'invalid_language';
  end if;
  delete from public.tour_day_translations dt
  using public.tour_days d
  where d.id = dt.tour_day_id and d.tour_id = _tour.id and dt.lang = _lang;
  delete from public.tour_translations where tour_id = _tour.id and lang = _lang;
  get diagnostics _n = row_count;
  return _n > 0;
end
$$;
revoke all on function public.delete_tour_translation(uuid, text) from public, anon;
grant execute on function public.delete_tour_translation(uuid, text) to authenticated;

-- The signed-in organizer's profile description in p_lang; an empty
-- description removes the translation (returns null).
create or replace function public.upsert_organizer_translation(p_lang text, p_description text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _org public.organizer_profiles%rowtype;
  _lang text := lower(btrim(coalesce(p_lang, '')));
  _descr text := nullif(btrim(coalesce(p_description, '')), '');
  _id uuid;
begin
  select * into _org from public.organizer_profiles o where o.id = public.my_organizer_id();
  if not found then
    raise exception 'organizer_required: Нужен профиль организатора' using errcode = '42501', hint = 'not_organizer';
  end if;
  if _lang not in ('ru', 'en', 'ky') then
    raise exception 'translation_invalid_language: Неизвестный язык перевода' using errcode = '22023', hint = 'invalid_language';
  end if;
  if _lang = _org.original_language then
    raise exception 'translation_same_language: Перевод на язык оригинала не нужен — измените сам профиль'
      using errcode = '22023', hint = 'same_language';
  end if;
  if char_length(coalesce(_descr, '')) > 1000 then
    raise exception 'translation_invalid_description: Описание — не больше 1000 символов'
      using errcode = '22023', hint = 'invalid_description';
  end if;
  if _descr is null then
    delete from public.organizer_translations where organizer_id = _org.id and lang = _lang;
    return null;
  end if;
  insert into public.organizer_translations as ot (organizer_id, lang, description, is_demo)
  values (_org.id, _lang, _descr, false)
  on conflict (organizer_id, lang) do update set description = excluded.description, is_demo = false
  returning ot.id into _id;
  return _id;
end
$$;
revoke all on function public.upsert_organizer_translation(text, text) from public, anon;
grant execute on function public.upsert_organizer_translation(text, text) to authenticated;

-- The signed-in user's site language.
create or replace function public.set_preferred_language(p_lang text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _lang text := lower(btrim(coalesce(p_lang, '')));
begin
  if _lang not in ('ru', 'en', 'ky') then
    raise exception 'invalid_language: Неизвестный язык' using errcode = '22023', hint = 'invalid_language';
  end if;
  update public.profiles set preferred_language = _lang where id = _uid;
end
$$;
revoke all on function public.set_preferred_language(text) from public, anon;
grant execute on function public.set_preferred_language(text) to authenticated;

-- The admin has checked a published tour's changed translation: the flag goes.
create or replace function public.admin_mark_tour_reviewed(_tour_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _tour public.tours%rowtype;
begin
  perform public.assert_admin();
  select * into _tour from public.tours t where t.id = _tour_id and t.deleted_at is null for update;
  if not found then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _tour.status not in ('published', 'hidden') then
    raise exception 'tour_not_published: Тур не опубликован — проверьте его через модерацию'
      using errcode = '42501', hint = 'transition_not_allowed';
  end if;
  update public.tours set edited_after_review = false where id = _tour_id;
  perform public.log_admin_action('tour.reviewed', 'tour', _tour_id,
    jsonb_build_object('edited_after_review', _tour.edited_after_review),
    jsonb_build_object('edited_after_review', false));
end
$$;
revoke all on function public.admin_mark_tour_reviewed(uuid) from public, anon;
grant execute on function public.admin_mark_tour_reviewed(uuid) to authenticated;

-- ============ demo data ============

-- Removes all demo content: demo translations, reviews, bookings and tours
-- (with their days, photos and translations), and demo organizer profiles
-- that have no real tours left. Admins (or the database owner, e.g. from the
-- SQL editor) only. Returns the number of removed rows per table.
create or replace function public.purge_demo_data()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _r jsonb := '{}'::jsonb;
  _n integer;
begin
  -- Called through the API: admins only. The database owner (no user) may too.
  if auth.uid() is not null then
    perform public.assert_admin();
  end if;

  delete from public.tour_day_translations where is_demo;
  get diagnostics _n = row_count; _r := _r || jsonb_build_object('tour_day_translations', _n);
  delete from public.tour_translations where is_demo;
  get diagnostics _n = row_count; _r := _r || jsonb_build_object('tour_translations', _n);
  delete from public.organizer_translations where is_demo;
  get diagnostics _n = row_count; _r := _r || jsonb_build_object('organizer_translations', _n);

  delete from public.reviews
  where is_demo or tour_id in (select id from public.tours where is_demo);
  get diagnostics _n = row_count; _r := _r || jsonb_build_object('reviews', _n);
  delete from public.bookings
  where is_demo or tour_id in (select id from public.tours where is_demo);
  get diagnostics _n = row_count; _r := _r || jsonb_build_object('bookings', _n);
  delete from public.tours where is_demo;
  get diagnostics _n = row_count; _r := _r || jsonb_build_object('tours', _n);

  -- Deleting an organizer deletes its tours: only demo organizers without tours.
  delete from public.organizer_profiles o
  where o.is_demo and not exists (select 1 from public.tours t where t.organizer_id = o.id);
  get diagnostics _n = row_count; _r := _r || jsonb_build_object('organizer_profiles', _n);

  return _r;
end
$$;
revoke all on function public.purge_demo_data() from public, anon;
grant execute on function public.purge_demo_data() to authenticated;

-- ============ language-aware reading ============
-- Each read function takes p_lang ('ru' by default, so every existing call
-- works unchanged). Text comes from the translation into p_lang when there is
-- one, otherwise the original; is_translated says which, original_language
-- what the original is. Reference names use name_en for English. Reviews are
-- never translated: they come with their `language`.
--
-- Postgres cannot add a parameter in place: the functions are dropped and
-- created again, with the same grants.

drop function public.get_home_feed();
drop function public.get_similar_tours(uuid, integer);
drop function public.get_tour_cards(uuid[]);

alter type public.tour_card
  add attribute is_translated boolean,
  add attribute original_language text;

-- The single source of tour cards (catalog, carousels, similar tours, search).
create function public.get_tour_cards(p_ids uuid[] default null, p_lang text default 'ru')
returns setof public.tour_card
language sql
stable
security definer
set search_path = public
as $$
  with lang as (
    select public.i18n_lang(p_lang) as code
  ),
  visible as materialized (
    select
      t.id, t.slug,
      coalesce(tt.title, t.title) as title,
      t.duration_hours, t.max_participants, t.format, t.price_kgs,
      t.average_rating, t.total_reviews,
      coalesce(nullif(btrim(tt.short_description), ''), t.short_description) as short_description,
      t.published_at, t.organizer_id,
      -- A promotion counts only while promoted_until is ahead.
      (t.is_promoted and coalesce(t.promoted_until > now(), false)) as is_promoted,
      o.display_name as organizer_display_name,
      o.slug as organizer_slug,
      o.logo_url as organizer_logo_url,
      o.average_rating as organizer_average_rating,
      tt.id is not null as is_translated,
      t.original_language
    from public.tours t
    join public.organizer_profiles o on o.id = t.organizer_id
    join public.profiles p on p.id = o.user_id
    cross join lang
    left join public.tour_translations tt
      on tt.tour_id = t.id and tt.lang = lang.code and lang.code <> t.original_language
    where t.status = 'published'
      and t.deleted_at is null
      and p.status = 'active'
      and (p_ids is null or t.id = any (p_ids))
  ),
  media as (
    -- Cover first, then by sort_order; at most 5.
    select
      m.tour_id,
      (array_agg(m.url order by m.is_cover desc, m.sort_order, m.created_at, m.id))[1:5] as photos
    from public.tour_media m
    where m.tour_id in (select id from visible)
    group by m.tour_id
  ),
  places as (
    select
      tl.tour_id,
      array_agg(distinct l.region_id) as region_ids,
      array_agg(public.i18n_ref_name(l.name_ru, l.name_en, l.names, lang.code)
        order by public.i18n_ref_name(l.name_ru, l.name_en, l.names, lang.code)) as location_names
    from public.tour_locations tl
    join public.locations l on l.id = tl.location_id
    cross join lang
    where tl.tour_id in (select id from visible)
    group by tl.tour_id
  ),
  main_region as (
    -- The region most of the tour's locations are in (ties: alphabetical).
    select distinct on (tl.tour_id)
      tl.tour_id,
      public.i18n_ref_name(r.name_ru, r.name_en, r.names, lang.code) as region_name
    from public.tour_locations tl
    join public.locations l on l.id = tl.location_id
    join public.regions r on r.id = l.region_id
    cross join lang
    where tl.tour_id in (select id from visible)
    group by tl.tour_id, r.id, r.name_ru, r.name_en, r.names, lang.code
    order by tl.tour_id, count(*) desc, public.i18n_ref_name(r.name_ru, r.name_en, r.names, lang.code)
  ),
  tour_cats as (
    select tc.tour_id, array_agg(tc.category_id order by tc.category_id) as category_ids
    from public.tour_categories tc
    where tc.tour_id in (select id from visible)
    group by tc.tour_id
  )
  select
    v.id,
    v.slug,
    v.title,
    mr.region_name,
    v.duration_hours,
    v.max_participants,
    v.format,
    v.price_kgs,
    v.average_rating,
    v.total_reviews,
    v.is_promoted,
    v.organizer_display_name,
    v.organizer_slug,
    v.organizer_logo_url,
    v.organizer_average_rating,
    coalesce(m.photos, '{}'),
    v.short_description,
    v.published_at,
    v.organizer_id,
    coalesce(pl.region_ids, '{}'),
    coalesce(pl.location_names, '{}'),
    coalesce(c.category_ids, '{}'),
    v.is_translated,
    v.original_language
  from visible v
  left join media m on m.tour_id = v.id
  left join places pl on pl.tour_id = v.id
  left join main_region mr on mr.tour_id = v.id
  left join tour_cats c on c.tour_id = v.id
$$;

create function public.get_similar_tours(p_tour_id uuid, p_limit integer default 8, p_lang text default 'ru')
returns setof public.tour_card
language sql
stable
security definer
set search_path = public
as $$
  with source as (
    -- Only a public tour has similar tours.
    select t.id
    from public.tours t
    where t.id = p_tour_id
      and t.status = 'published'
      and t.deleted_at is null
      and public.is_active_organizer(t.organizer_id)
  ),
  source_regions as (
    select distinct l.region_id
    from public.tour_locations tl
    join public.locations l on l.id = tl.location_id
    where tl.tour_id in (select id from source)
  ),
  source_categories as (
    select tc.category_id
    from public.tour_categories tc
    where tc.tour_id in (select id from source)
  ),
  shared as (
    -- One row per shared region or category of each other tour.
    select x.tour_id, count(*) as shared
    from (
      select distinct tl.tour_id, l.region_id as ref
      from public.tour_locations tl
      join public.locations l on l.id = tl.location_id
      where l.region_id in (select region_id from source_regions)
      union all
      select tc.tour_id, tc.category_id
      from public.tour_categories tc
      where tc.category_id in (select category_id from source_categories)
    ) x
    where x.tour_id <> p_tour_id
    group by x.tour_id
  ),
  top as (
    select s.tour_id, s.shared, t.average_rating, t.total_reviews, t.published_at
    from shared s
    join public.tours t on t.id = s.tour_id
    where t.status = 'published'
      and t.deleted_at is null
      and public.is_active_organizer(t.organizer_id)
    order by s.shared desc, t.average_rating desc, t.total_reviews desc, t.published_at desc nulls last, t.id
    limit least(greatest(coalesce(p_limit, 8), 1), 24)
  )
  select c.*
  from top
  join public.get_tour_cards(array(select tour_id from top), p_lang) c on c.id = top.tour_id
  order by top.shared desc, top.average_rating desc, top.total_reviews desc, top.published_at desc nulls last, c.id
$$;

revoke all on function public.get_tour_cards(uuid[], text) from public;
revoke all on function public.get_similar_tours(uuid, integer, text) from public;
grant execute on function public.get_tour_cards(uuid[], text) to anon, authenticated;
grant execute on function public.get_similar_tours(uuid, integer, text) to anon, authenticated;

-- Home page: sections with titles in p_lang, cards, destinations, reviews (original language).
create function public.get_home_feed(p_lang text default 'ru')
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  with lang as (
    select public.i18n_lang(p_lang) as code
  ),
  visible as materialized (
    select
      t.id, t.slug, coalesce(tt.title, t.title) as title, t.average_rating, t.total_reviews, t.published_at, t.duration_hours,
      (t.is_promoted and coalesce(t.promoted_until > now(), false)) as is_promoted
    from public.tours t
    join public.organizer_profiles o on o.id = t.organizer_id
    join public.profiles p on p.id = o.user_id
    cross join lang
    left join public.tour_translations tt
      on tt.tour_id = t.id and tt.lang = lang.code and lang.code <> t.original_language
    where t.status = 'published'
      and t.deleted_at is null
      and p.status = 'active'
  ),
  -- Bishkek (city) and the Chuy region around it, matched by name or slug:
  -- reference data is edited in the admin panel, ids are not fixed.
  near_bishkek as (
    select coalesce(array_agg(r.id order by r.name_ru), '{}') as ids
    from public.regions r
    where r.name_ru ilike any (array['Бишкек%', 'бишкек%', 'Чуй%', 'чуй%'])
       or r.slug ~* '^(bishkek|chuy|chui)'
  ),
  horse as (
    select c.id
    from public.categories c
    where c.is_active
      and (c.name_ru ilike any (array['Конн%', 'конн%']) or c.slug ~* '^(horse|konn)')
    order by c.sort_order, c.name_ru
    limit 1
  ),
  -- Rating order: rating, then number of reviews, then newest.
  ranked as (
    select 'recommended' as key, v.id,
      row_number() over (order by v.average_rating desc, v.total_reviews desc, v.published_at desc nulls last, v.id) as n
    from visible v where v.is_promoted
    union all
    select 'top_rated', v.id,
      row_number() over (order by v.average_rating desc, v.total_reviews desc, v.published_at desc nulls last, v.id)
    from visible v where v.total_reviews >= 3
    union all
    select 'one_day', v.id,
      row_number() over (order by v.average_rating desc, v.total_reviews desc, v.published_at desc nulls last, v.id)
    from visible v where v.duration_hours <= 24
    union all
    select 'near_bishkek', v.id,
      row_number() over (order by v.average_rating desc, v.total_reviews desc, v.published_at desc nulls last, v.id)
    from visible v
    where exists (
      select 1 from public.tour_locations tl
      join public.locations l on l.id = tl.location_id
      where tl.tour_id = v.id and l.region_id in (select unnest(nb.ids) from near_bishkek nb))
    union all
    select 'horse', v.id,
      row_number() over (order by v.average_rating desc, v.total_reviews desc, v.published_at desc nulls last, v.id)
    from visible v
    where exists (
      select 1 from public.tour_categories tc
      where tc.tour_id = v.id and tc.category_id = (select id from horse))
    union all
    select 'new', v.id, row_number() over (order by v.published_at desc nulls last, v.id)
    from visible v
  ),
  picked as (
    select * from ranked where n <= 12
  ),
  cards as materialized (
    select
      c.id,
      jsonb_build_object(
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
        'original_language', c.original_language
      ) as card
    from public.get_tour_cards(array(select distinct id from picked), p_lang) c
  ),
  sections as (
    select
      d.ord, d.key,
      case (select code from lang) when 'en' then d.title_en else d.title end as title,
      d.see_all_query, d.min_items,
      coalesce((
        select jsonb_agg(c.card order by p.n)
        from picked p join cards c on c.id = p.id
        where p.key = d.key
      ), '[]'::jsonb) as items
    from (values
      (1, 'recommended', 'Рекомендуем', 'Recommended', 'promoted=1&sort=rating', 1),
      (2, 'top_rated', 'Лучшие туры', 'Top-rated tours', 'min_reviews=3&sort=rating', 3),
      (3, 'one_day', 'Однодневные поездки', 'Day trips', 'max_hours=24&sort=rating', 3),
      (4, 'near_bishkek', 'Рядом с Бишкеком', 'Near Bishkek',
        'region=' || array_to_string((select ids from near_bishkek), ',') || '&sort=rating', 3),
      (5, 'horse', 'Конные туры', 'Horse riding tours',
        'category=' || coalesce((select id::text from horse), '') || '&sort=rating', 3),
      (6, 'new', 'Новые на Tourricon', 'New on Tourricon', 'sort=new', 3)
    ) as d(ord, key, title, title_en, see_all_query, min_items)
  ),
  destinations as (
    select
      l.id as location_id,
      l.slug as location_slug,
      public.i18n_ref_name(l.name_ru, l.name_en, l.names, lang.code) as name,
      public.i18n_ref_name(r.name_ru, r.name_en, r.names, lang.code) as region_name,
      count(*) as tours_count
    from visible v
    join public.tour_locations tl on tl.tour_id = v.id
    join public.locations l on l.id = tl.location_id
    join public.regions r on r.id = l.region_id
    cross join lang
    group by l.id, l.slug, l.name_ru, l.name_en, l.names, r.name_ru, r.name_en, r.names, lang.code
    order by count(*) desc, public.i18n_ref_name(l.name_ru, l.name_en, l.names, lang.code)
    limit 8
  ),
  destination_covers as (
    -- The cover of the best-rated tour there that has a photo (first photo,
    -- in the same order as the card's photos).
    select
      d.*,
      (select m.url
         from public.tour_locations tl
         join visible v on v.id = tl.tour_id
         join lateral (
           select m.url from public.tour_media m
           where m.tour_id = v.id
           order by m.is_cover desc, m.sort_order, m.created_at, m.id
           limit 1
         ) m on true
        where tl.location_id = d.location_id
        order by v.average_rating desc, v.total_reviews desc, v.published_at desc nulls last, v.id
        limit 1) as cover_url
    from destinations d
  ),
  featured_reviews as (
    select *
    from (
      select
        rv.id,
        rv.rating,
        btrim(rv.text) as text,
        rv.language,
        rv.created_at,
        -- First name only, as on the tour page.
        nullif(split_part(btrim(coalesce(p.name, '')), ' ', 1), '') as tourist_name,
        p.avatar_url as tourist_avatar_url,
        v.title as tour_title,
        v.slug as tour_slug,
        row_number() over (partition by rv.tour_id order by rv.created_at desc, rv.id) as nth_for_tour
      from public.reviews rv
      join visible v on v.id = rv.tour_id
      left join public.profiles p on p.id = rv.tourist_id
      where rv.status = 'published'
        and rv.rating >= 4
        and char_length(btrim(coalesce(rv.text, ''))) >= 80
        and (p.id is null or p.status = 'active')
    ) x
    where x.nth_for_tour <= 2
    order by x.created_at desc, x.id
    limit 10
  )
  select jsonb_build_object(
    'sections', coalesce((
      select jsonb_agg(
        jsonb_build_object('key', s.key, 'title', s.title, 'see_all_query', s.see_all_query, 'items', s.items)
        order by s.ord)
      from sections s
      where jsonb_array_length(s.items) >= s.min_items
    ), '[]'::jsonb),
    'destinations', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'location_slug', d.location_slug,
          'name', d.name,
          'region_name', d.region_name,
          'tours_count', d.tours_count,
          'cover_url', d.cover_url)
        order by d.tours_count desc, d.name)
      from destination_covers d
    ), '[]'::jsonb),
    'reviews', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', f.id,
          'rating', f.rating,
          'text', f.text,
          'language', f.language,
          'created_at', f.created_at,
          'tourist_name', f.tourist_name,
          'tourist_avatar_url', f.tourist_avatar_url,
          'tour_title', f.tour_title,
          'tour_slug', f.tour_slug)
        order by f.created_at desc, f.id)
      from featured_reviews f
    ), '[]'::jsonb)
  )
$function$;
revoke all on function public.get_home_feed(text) from public;
grant execute on function public.get_home_feed(text) to anon, authenticated;

-- ============ catalog search ============
-- There was no search function: the catalog loaded every card and matched
-- `q` in the browser. search_tours does it in the database, in any language.
--
-- Every query word (2+ letters; stop words like "the", "in", "и" are skipped)
-- must be found in the tour, in one of these ways:
--   * the English text (translation into p_lang = 'en', English names,
--     synonyms) — 'english' text search, so "horses" finds "horse", "hike"
--     finds "hiking";
--   * the Russian original and Russian names — 'russian' text search;
--   * any name or synonym as written (prefix: "kara" finds "Karakol");
--   * a near spelling (trigrams), for typos and joined words ("Sonkul").
-- The English translation text is used for p_lang = 'en' (Kyrgyz: the ky
-- translation, 'simple' search); names, synonyms and the Russian original
-- always. Results: best matches first (title, then places and categories,
-- then the rest), then rating; an empty query lists all tours, newest first. Returns cards
-- (get_tour_cards) in p_lang.

-- Supabase keeps extensions in the `extensions` schema (it already exists there).
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

create or replace function public.search_tours(p_query text default null, p_lang text default 'ru', p_limit integer default 50)
returns setof public.tour_card
language sql
stable
security definer
set search_path = public, extensions
as $$
  with lang as (
    select public.i18n_lang(p_lang) as code,
      case public.i18n_lang(p_lang) when 'en' then 'english' when 'ru' then 'russian' else 'simple' end::regconfig as cfg
  ),
  words as (
    select distinct w
    from regexp_split_to_table(lower(coalesce(p_query, '')), '[^[:alnum:]]+') as w
    where char_length(w) >= 2
  ),
  terms as (
    -- The stemmed form for each search configuration; stop words are left out
    -- (a Cyrillic word is checked against Russian, any other against English).
    select
      w,
      ts_lexize('english_stem', w) as en_lex,
      ts_lexize('russian_stem', w) as ru_lex
    from words
  ),
  required as (
    select
      w,
      (quote_literal(coalesce(en_lex[1], w)) || ':*')::tsquery as en_q,
      (quote_literal(coalesce(ru_lex[1], w)) || ':*')::tsquery as ru_q,
      (quote_literal(w) || ':*')::tsquery as simple_q
    from terms
    where case when w ~ '[а-яёөүң]' then ru_lex is distinct from '{}' else en_lex is distinct from '{}' end
  ),
  has_q as (
    select exists (select 1 from required) as yes
  ),
  any_q as (
    -- All required words, any of them: for ranking (null when there are none).
    select
      string_agg(en_q::text, ' | ')::tsquery as en_q,
      string_agg(ru_q::text, ' | ')::tsquery as ru_q,
      string_agg(simple_q::text, ' | ')::tsquery as simple_q
    from required
  ),
  visible as materialized (
    select t.*
    from public.tours t
    join public.organizer_profiles o on o.id = t.organizer_id
    join public.profiles p on p.id = o.user_id
    where t.status = 'published'
      and t.deleted_at is null
      and p.status = 'active'
  ),
  names as (
    -- Places, regions and categories in Russian, English and as synonyms.
    select
      v.id,
      string_agg(concat_ws(' ', l.name_ru, r.name_ru), ' ') as ru,
      string_agg(concat_ws(' ', l.name_en, r.name_en, array_to_string(l.synonyms, ' '),
        array_to_string(r.synonyms, ' '), l.names ->> (select code from lang),
        r.names ->> (select code from lang)), ' ') as other
    from visible v
    join public.tour_locations tl on tl.tour_id = v.id
    join public.locations l on l.id = tl.location_id
    join public.regions r on r.id = l.region_id
    group by v.id
  ),
  cats as (
    select
      v.id,
      string_agg(c.name_ru, ' ') as ru,
      string_agg(concat_ws(' ', c.name_en, array_to_string(c.synonyms, ' '),
        c.names ->> (select code from lang)), ' ') as other
    from visible v
    join public.tour_categories tc on tc.tour_id = v.id
    join public.categories c on c.id = tc.category_id
    group by v.id
  ),
  docs as materialized (
    select
      v.id, v.average_rating, v.total_reviews, v.published_at,
      -- Russian original, title first.
      setweight(to_tsvector('russian', v.title), 'A')
        || setweight(to_tsvector('russian', concat_ws(' ', n.ru, c.ru)), 'B')
        || setweight(to_tsvector('russian', coalesce(v.short_description, '')), 'C')
        || setweight(to_tsvector('russian', concat_ws(' ', v.description, v.requirements,
             array_to_string(v.included, ' '), array_to_string(v.what_to_bring, ' '),
             (select string_agg(concat_ws(' ', d.title, d.description), ' ')
                from public.tour_days d where d.tour_id = v.id))), 'D') as ru_vec,
      -- The translation into p_lang (English or Kyrgyz) and English names.
      setweight(to_tsvector(lang.cfg, coalesce(tt.title, '')), 'A')
        || setweight(to_tsvector('english', concat_ws(' ', n.other, c.other,
             -- Day trips can be found as such.
             case when v.duration_hours <= 24 then 'one day trip one-day day-trip' end)), 'B')
        || setweight(to_tsvector(lang.cfg, coalesce(tt.short_description, '')), 'C')
        || setweight(to_tsvector(lang.cfg, concat_ws(' ', tt.description, tt.requirements,
             array_to_string(tt.included, ' '), array_to_string(tt.what_to_bring, ' '),
             (select string_agg(concat_ws(' ', dt.title, dt.description), ' ')
                from public.tour_days d
                join public.tour_day_translations dt on dt.tour_day_id = d.id and dt.lang = lang.code
               where d.tour_id = v.id))), 'D') as tr_vec,
      -- Names and synonyms as written, for prefixes and near spellings.
      lower(concat_ws(' ', v.title, tt.title, n.ru, n.other, c.ru, c.other)) as names_text
    from visible v
    cross join lang
    left join names n on n.id = v.id
    left join cats c on c.id = v.id
    left join public.tour_translations tt
      on tt.tour_id = v.id and tt.lang = lang.code and lang.code <> v.original_language
         and lang.code <> 'ru'
  ),
  matched as (
    select
      d.id, d.average_rating, d.total_reviews, d.published_at,
      case when h.yes then
        ts_rank(d.tr_vec, q.en_q) + ts_rank(d.tr_vec, q.simple_q) + ts_rank(d.ru_vec, q.ru_q)
          + coalesce((select max(word_similarity(r.w, d.names_text)) from required r), 0) * 0.1
      end as rank
    from docs d
    cross join any_q q
    cross join has_q h
    where not exists (
      select 1 from required r
      where not (
        d.tr_vec @@ r.en_q
        or d.tr_vec @@ r.simple_q
        or d.ru_vec @@ r.ru_q
        or to_tsvector('simple', d.names_text) @@ r.simple_q
        or (char_length(r.w) >= 5 and word_similarity(r.w, d.names_text) >= 0.4)
      )
    )
  ),
  top as (
    select m.* from matched m
    order by m.rank desc nulls last,
      case when (select yes from has_q) then m.average_rating end desc nulls last,
      m.published_at desc nulls last, m.id
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
  )
  select c.*
  from top
  join public.get_tour_cards(array(select id from top), p_lang) c on c.id = top.id
  order by top.rank desc nulls last,
    case when (select yes from has_q) then top.average_rating end desc nulls last,
    top.published_at desc nulls last, top.id
$$;
revoke all on function public.search_tours(text, text, integer) from public;
grant execute on function public.search_tours(text, text, integer) to anon, authenticated;

-- ============ tour and organizer pages ============

-- Everything the tour page needs in one call, in p_lang; null when there is no
-- such tour or the caller may not see it (as the tours policies: guests see
-- public tours, organizers also their own, admins all; `is_public` tells).
-- Each text field falls back to the original on its own: a translation
-- without a description shows the original description. Reviews are separate
-- (tour_reviews), always in their own language.
create or replace function public.get_tour_page(p_slug text, p_lang text default 'ru')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with lang as (
    select public.i18n_lang(p_lang) as code
  ),
  tour as (
    select t.*,
      (t.status = 'published' and public.is_active_organizer(t.organizer_id)) as is_public
    from public.tours t
    where t.slug = p_slug
      and t.deleted_at is null
      and (
        (t.status = 'published' and public.is_active_organizer(t.organizer_id))
        or t.organizer_id = public.my_organizer_id()
        or public.is_admin()
      )
  ),
  tr as (
    select tt.*
    from public.tour_translations tt, tour t, lang
    where tt.tour_id = t.id and tt.lang = lang.code and lang.code <> t.original_language
  ),
  org as (
    select o.*, ot.id as tr_id, ot.description as tr_description,
      public.i18n_ref_name(r.name_ru, r.name_en, r.names, lang.code) as region_name
    from tour t
    cross join lang
    join public.organizer_profiles o on o.id = t.organizer_id
    left join public.regions r on r.id = o.region_id
    left join public.organizer_translations ot
      on ot.organizer_id = o.id and ot.lang = lang.code and lang.code <> o.original_language
  )
  select jsonb_build_object(
    'lang', lang.code,
    'tour', jsonb_build_object(
      'id', t.id,
      'slug', t.slug,
      'status', t.status,
      'is_public', t.is_public,
      'title', coalesce(tr.title, t.title),
      'short_description', coalesce(nullif(btrim(tr.short_description), ''), t.short_description),
      'description', coalesce(nullif(btrim(tr.description), ''), t.description),
      'included', to_jsonb(case when cardinality(tr.included) > 0 then tr.included else t.included end),
      'not_included', to_jsonb(case when cardinality(tr.not_included) > 0 then tr.not_included else t.not_included end),
      'what_to_bring', to_jsonb(case when cardinality(tr.what_to_bring) > 0 then tr.what_to_bring else t.what_to_bring end),
      'requirements', coalesce(nullif(btrim(tr.requirements), ''), t.requirements),
      'price_kgs', t.price_kgs,
      'duration_hours', t.duration_hours,
      'min_participants', t.min_participants,
      'max_participants', t.max_participants,
      'format', t.format,
      'difficulty', t.difficulty,
      'min_age', t.min_age,
      'start_point', t.start_point,
      'end_point', t.end_point,
      'published_at', t.published_at,
      'is_promoted', t.is_promoted and coalesce(t.promoted_until > now(), false),
      'is_translated', tr.id is not null,
      'translation_source', tr.source,
      'original_language', t.original_language,
      'content_language', case when tr.id is not null then lang.code else t.original_language end,
      'available_languages', (
        select jsonb_agg(x.l order by x.l)
        from (
          select t.original_language as l
          union
          select tt.lang from public.tour_translations tt where tt.tour_id = t.id
        ) x)
    ),
    'days', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', d.id,
          'day_number', d.day_number,
          'title', coalesce(nullif(btrim(dt.title), ''), d.title),
          'description', coalesce(nullif(btrim(dt.description), ''), d.description),
          'is_translated', dt.id is not null)
        order by d.day_number)
      from public.tour_days d
      left join public.tour_day_translations dt
        on dt.tour_day_id = d.id and dt.lang = lang.code and lang.code <> t.original_language
      where d.tour_id = t.id
    ), '[]'::jsonb),
    'photos', coalesce((
      select jsonb_agg(m.url order by m.is_cover desc, m.sort_order, m.created_at, m.id)
      from public.tour_media m where m.tour_id = t.id
    ), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', c.id, 'slug', c.slug, 'icon', c.icon,
          'name', public.i18n_ref_name(c.name_ru, c.name_en, c.names, lang.code))
        order by c.sort_order, public.i18n_ref_name(c.name_ru, c.name_en, c.names, lang.code))
      from public.tour_categories tc
      join public.categories c on c.id = tc.category_id
      where tc.tour_id = t.id
    ), '[]'::jsonb),
    'locations', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', l.id, 'slug', l.slug,
          'name', public.i18n_ref_name(l.name_ru, l.name_en, l.names, lang.code),
          'region_id', r.id,
          'region_name', public.i18n_ref_name(r.name_ru, r.name_en, r.names, lang.code))
        order by public.i18n_ref_name(l.name_ru, l.name_en, l.names, lang.code))
      from public.tour_locations tl
      join public.locations l on l.id = tl.location_id
      join public.regions r on r.id = l.region_id
      where tl.tour_id = t.id
    ), '[]'::jsonb),
    'organizer', (
      select jsonb_build_object(
        'id', o.id,
        'slug', o.slug,
        'display_name', o.display_name,
        'type', o.type,
        'logo_url', o.logo_url,
        'city', o.city,
        'region_name', o.region_name,
        'description', coalesce(nullif(btrim(o.tr_description), ''), o.description),
        'is_translated', o.tr_id is not null,
        'original_language', o.original_language,
        'average_rating', o.average_rating,
        'total_reviews', o.total_reviews)
      from org o
    ),
    'rating', jsonb_build_object(
      'average', t.average_rating,
      'total', t.total_reviews,
      'distribution', jsonb_build_object('1', t.rating_1, '2', t.rating_2, '3', t.rating_3,
        '4', t.rating_4, '5', t.rating_5))
  )
  from tour t
  cross join lang
  left join tr on true
$$;
revoke all on function public.get_tour_page(text, text) from public;
grant execute on function public.get_tour_page(text, text) to anon, authenticated;

-- The public organizer page in one call: profile (description in p_lang),
-- rating, public tours as cards in p_lang, latest reviews (own language).
-- Contacts are not here: they are shared after a booking is accepted.
-- Null when there is no such organizer or it is blocked (its owner and
-- admins still see it).
create or replace function public.get_organizer_page(p_slug text, p_lang text default 'ru', p_reviews_limit integer default 20)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with lang as (
    select public.i18n_lang(p_lang) as code
  ),
  org as (
    select o.*,
      public.is_active_user(o.user_id) as is_public,
      ot.id as tr_id, ot.description as tr_description,
      public.i18n_ref_name(r.name_ru, r.name_en, r.names, lang.code) as region_name
    from public.organizer_profiles o
    cross join lang
    left join public.regions r on r.id = o.region_id
    left join public.organizer_translations ot
      on ot.organizer_id = o.id and ot.lang = lang.code and lang.code <> o.original_language
    where o.slug = p_slug
      and (public.is_active_user(o.user_id) or o.id = public.my_organizer_id() or public.is_admin())
  ),
  tour_ids as (
    select t.id
    from public.tours t, org o
    where t.organizer_id = o.id and t.status = 'published' and t.deleted_at is null
  )
  select jsonb_build_object(
    'lang', lang.code,
    'organizer', jsonb_build_object(
      'id', o.id,
      'slug', o.slug,
      'display_name', o.display_name,
      'type', o.type,
      'logo_url', o.logo_url,
      'city', o.city,
      'region_id', o.region_id,
      'region_name', o.region_name,
      'description', coalesce(nullif(btrim(o.tr_description), ''), o.description),
      'is_translated', o.tr_id is not null,
      'original_language', o.original_language,
      'content_language', case when o.tr_id is not null then lang.code else o.original_language end,
      'is_public', o.is_public,
      'completed_tours_count', o.completed_tours_count,
      'created_at', o.created_at),
    'rating', jsonb_build_object(
      'average', o.average_rating,
      'total', o.total_reviews,
      'distribution', jsonb_build_object('1', o.rating_1, '2', o.rating_2, '3', o.rating_3,
        '4', o.rating_4, '5', o.rating_5)),
    'tours', coalesce((
      select jsonb_agg(to_jsonb(c) order by c.published_at desc nulls last, c.id)
      from public.get_tour_cards(array(select id from tour_ids), lang.code) c
    ), '[]'::jsonb),
    'reviews', coalesce((
      select jsonb_agg(x.review order by x.created_at desc, x.id)
      from (
        select rv.created_at, rv.id,
          jsonb_build_object(
            'id', rv.id,
            'rating', rv.rating,
            'text', rv.text,
            'language', rv.language,
            'organizer_reply', rv.organizer_reply,
            'created_at', rv.created_at,
            -- First name only, as on the tour page.
            'tourist_name', nullif(split_part(btrim(coalesce(p.name, '')), ' ', 1), ''),
            'tour_slug', t.slug,
            'tour_title', coalesce(tt.title, t.title)) as review
        from public.reviews rv
        join public.tours t on t.id = rv.tour_id and t.id in (select id from tour_ids)
        left join public.profiles p on p.id = rv.tourist_id
        left join public.tour_translations tt
          on tt.tour_id = t.id and tt.lang = lang.code and lang.code <> t.original_language
        where rv.status = 'published'
        order by rv.created_at desc, rv.id
        limit least(greatest(coalesce(p_reviews_limit, 20), 0), 100)
      ) x
    ), '[]'::jsonb)
  )
  from org o
  cross join lang
$$;
revoke all on function public.get_organizer_page(text, text, integer) from public;
grant execute on function public.get_organizer_page(text, text, integer) to anon, authenticated;

-- ============ existing functions: languages ============

-- create_booking: the booking keeps the tourist's language (profiles.preferred_language).
create or replace function public.create_booking(tour_id uuid, contact_name text, contact_phone text, contact_email text, desired_date date, participants_count integer, comment text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _uid uuid := public.assert_active_user();
  _tour public.tours%rowtype;
  _max integer;
  _name text := btrim(coalesce(create_booking.contact_name, ''));
  _phone text := btrim(coalesce(create_booking.contact_phone, ''));
  _email text := nullif(btrim(coalesce(create_booking.contact_email, '')), '');
  _comment text := nullif(btrim(coalesce(create_booking.comment, '')), '');
  _tomorrow date := (now() at time zone 'Asia/Bishkek')::date + 1;
  _id uuid;
  -- The tourist's site language: the organizer can answer in it.
  _lang text := coalesce((select p.preferred_language from public.profiles p where p.id = _uid), 'ru');
begin
  if not exists (
    select 1 from auth.users u where u.id = _uid and u.email_confirmed_at is not null
  ) then
    raise exception 'email not confirmed' using errcode = '42501', hint = 'email_not_confirmed';
  end if;

  select * into _tour from public.tours t where t.id = create_booking.tour_id;
  if not found
    or _tour.status <> 'published'
    or _tour.deleted_at is not null
    or not public.is_active_organizer(_tour.organizer_id) then
    raise exception 'tour is not available' using errcode = 'P0002', hint = 'tour_unavailable';
  end if;

  if public.tour_owner_id(_tour.id) = _uid then
    raise exception 'Нельзя оставить заявку на собственный тур' using errcode = '42501', hint = 'own_tour';
  end if;

  if char_length(_name) = 0 or char_length(_name) > 120 then
    raise exception 'invalid contact name' using errcode = '22023', hint = 'invalid_name';
  end if;
  if char_length(regexp_replace(_phone, '\D', '', 'g')) not between 7 and 15 then
    raise exception 'invalid contact phone' using errcode = '22023', hint = 'invalid_phone';
  end if;
  if _email is not null and (char_length(_email) > 254 or _email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then
    raise exception 'invalid contact email' using errcode = '22023', hint = 'invalid_email';
  end if;
  if create_booking.desired_date is null or create_booking.desired_date < _tomorrow then
    raise exception 'desired date must be tomorrow or later' using errcode = '22023', hint = 'invalid_date';
  end if;

  _max := coalesce(_tour.max_participants, 50);
  if create_booking.participants_count is null
    or create_booking.participants_count < 1
    or create_booking.participants_count > _max then
    raise exception 'participants must be between 1 and %', _max
      using errcode = '22023', hint = 'invalid_participants';
  end if;
  if _comment is not null and char_length(_comment) > 1000 then
    raise exception 'comment is too long' using errcode = '22023', hint = 'invalid_comment';
  end if;

  if exists (
    select 1 from public.bookings b
    where b.tourist_id = _uid and b.tour_id = _tour.id and b.status = 'new'
  ) then
    raise exception 'booking already exists' using errcode = '23505', hint = 'duplicate';
  end if;

  insert into public.bookings (
    tour_id, tourist_id, contact_name, contact_phone, contact_email,
    desired_date, participants_count, comment, status, status_changed_at, language
  ) values (
    _tour.id, _uid, _name, _phone, _email,
    create_booking.desired_date, create_booking.participants_count, _comment, 'new', now(), _lang
  )
  returning id into _id;

  return _id;
exception
  when unique_violation then
    raise exception 'booking already exists' using errcode = '23505', hint = 'duplicate';
end
$function$;

-- create_review: the review keeps the language it is written in (as the backfill).
create or replace function public.create_review(booking_id uuid, rating integer, text text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _uid uuid := public.assert_active_user();
  _b public.bookings%rowtype;
  _organizer uuid;
  _text text := btrim(coalesce(create_review.text, ''));
  _id uuid;
begin
  select * into _b from public.bookings b where b.id = create_review.booking_id for update;
  if not found or _b.tourist_id is distinct from _uid then
    raise exception 'booking not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  -- Even if a booking on one's own tour exists somehow, it cannot be reviewed.
  if public.tour_owner_id(_b.tour_id) = _uid then
    raise exception 'Нельзя оставить отзыв на собственный тур' using errcode = '42501', hint = 'own_tour';
  end if;
  if _b.status <> 'completed' then
    raise exception 'booking is not completed' using errcode = '42501', hint = 'not_completed';
  end if;
  if coalesce(_b.status_changed_at, _b.updated_at) < now() - interval '60 days' then
    raise exception 'review window has closed' using errcode = '42501', hint = 'too_late';
  end if;
  if exists (select 1 from public.reviews r where r.booking_id = _b.id) then
    raise exception 'review already exists' using errcode = '23505', hint = 'duplicate';
  end if;
  if create_review.rating is null or create_review.rating not between 1 and 5 then
    raise exception 'rating must be 1..5' using errcode = '22023', hint = 'invalid_rating';
  end if;
  if char_length(_text) < 20 or char_length(_text) > 2000 then
    raise exception 'text must be 20..2000 characters' using errcode = '22023', hint = 'invalid_text';
  end if;

  select t.organizer_id into _organizer from public.tours t where t.id = _b.tour_id;

  insert into public.reviews (booking_id, tour_id, organizer_id, tourist_id, rating, text, status, language)
  values (_b.id, _b.tour_id, _organizer, _uid, create_review.rating, _text, 'published',
    -- Cyrillic: Russian (Kyrgyz for Kyrgyz-speaking authors); otherwise English.
    public.i18n_detect_language(_text,
      (select p.preferred_language from public.profiles p where p.id = _uid)))
  returning id into _id;
  return _id;
exception
  when unique_violation then
    raise exception 'review already exists' using errcode = '23505', hint = 'duplicate';
end
$function$;

-- save_tour: days keep their ids (so their translations survive an edit);
-- optional `original_language` in _data.
create or replace function public.save_tour(_tour_id uuid, _data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _uid uuid := auth.uid();
  _org uuid := public.my_organizer_id();
  _tour public.tours%rowtype;
  _id uuid;
  _title text := btrim(coalesce(_data ->> 'title', ''));
  _short text := nullif(btrim(coalesce(_data ->> 'short_description', '')), '');
  _descr text := nullif(btrim(coalesce(_data ->> 'description', '')), '');
  _format text := coalesce(nullif(_data ->> 'format', ''), 'group');
  _difficulty text := coalesce(nullif(_data ->> 'difficulty', ''), 'easy');
  _start text := nullif(btrim(coalesce(_data ->> 'start_point', '')), '');
  _end text := nullif(btrim(coalesce(_data ->> 'end_point', '')), '');
  _req text := nullif(btrim(coalesce(_data ->> 'requirements', '')), '');
  _orig_lang text := nullif(lower(btrim(coalesce(_data ->> 'original_language', ''))), '');
  _duration integer;
  _min integer;
  _max integer;
  _price integer;
  _age integer;
  _included text[];
  _not_included text[];
  _bring text[];
  _photos text[];
  _photo_prefix text;
  _day jsonb;
  _n integer := 0;
  _cat uuid;
  _loc uuid;
  _i integer;
begin
  if _uid is null or _org is null then
    raise exception 'organizer profile required' using errcode = '42501';
  end if;

  begin
    _duration := nullif(_data ->> 'duration_hours', '')::integer;
    _min := nullif(_data ->> 'min_participants', '')::integer;
    _max := nullif(_data ->> 'max_participants', '')::integer;
    _price := nullif(_data ->> 'price_kgs', '')::integer;
    _age := nullif(_data ->> 'min_age', '')::integer;
  exception when others then
    raise exception 'numbers are invalid' using errcode = '22023', hint = 'invalid_number';
  end;

  if char_length(_title) < 3 or char_length(_title) > 120 then
    raise exception 'invalid title' using errcode = '22023', hint = 'invalid_title';
  end if;
  if _short is not null and char_length(_short) > 300 then
    raise exception 'short description is too long' using errcode = '22023', hint = 'invalid_short_description';
  end if;
  if _descr is not null and char_length(_descr) > 5000 then
    raise exception 'description is too long' using errcode = '22023', hint = 'invalid_description';
  end if;
  if _format not in ('individual', 'group') or _difficulty not in ('easy', 'medium', 'hard') then
    raise exception 'invalid format or difficulty' using errcode = '22023', hint = 'invalid_format';
  end if;
  if _price is null or _price < 0 or _price > 10000000 then
    raise exception 'invalid price' using errcode = '22023', hint = 'invalid_price';
  end if;
  if _duration is not null and (_duration < 1 or _duration > 24 * 60) then
    raise exception 'invalid duration' using errcode = '22023', hint = 'invalid_duration';
  end if;
  if (_min is not null and (_min < 1 or _min > 500)) or (_max is not null and (_max < 1 or _max > 500))
    or (_min is not null and _max is not null and _max < _min) then
    raise exception 'invalid participants' using errcode = '22023', hint = 'invalid_participants';
  end if;
  if _age is not null and (_age < 0 or _age > 99) then
    raise exception 'invalid min age' using errcode = '22023', hint = 'invalid_min_age';
  end if;
  if char_length(coalesce(_start, '')) > 200 or char_length(coalesce(_end, '')) > 200
    or char_length(coalesce(_req, '')) > 2000 then
    raise exception 'text is too long' using errcode = '22023', hint = 'invalid_text';
  end if;

  _included := public.jsonb_text_list(_data -> 'included', 30, 200, 'included');
  _not_included := public.jsonb_text_list(_data -> 'not_included', 30, 200, 'not_included');
  _bring := public.jsonb_text_list(_data -> 'what_to_bring', 30, 200, 'what_to_bring');
  _photos := public.jsonb_text_list(_data -> 'photos', 10, 1000, 'photos');

  -- Photos must be the caller's own uploads in the tour-media bucket.
  _photo_prefix := '/storage/v1/object/public/tour-media/' || _uid::text || '/';
  for _i in 1 .. coalesce(array_length(_photos, 1), 0) loop
    if position(_photo_prefix in _photos[_i]) = 0 then
      raise exception 'photo is not an upload of this user' using errcode = '22023', hint = 'invalid_photos';
    end if;
  end loop;

  if _data -> 'days' is not null and jsonb_typeof(_data -> 'days') not in ('array', 'null') then
    raise exception 'days must be a list' using errcode = '22023', hint = 'invalid_days';
  end if;
  if _orig_lang is not null and _orig_lang not in ('ru', 'en', 'ky') then
    raise exception 'tour_invalid_language: Неизвестный язык тура' using errcode = '22023', hint = 'invalid_language';
  end if;
  if jsonb_array_length(coalesce(nullif(_data -> 'days', 'null'::jsonb), '[]'::jsonb)) > 30 then
    raise exception 'too many days' using errcode = '22023', hint = 'invalid_days';
  end if;

  if _tour_id is null then
    insert into public.tours (organizer_id, slug, title, price_kgs, status)
    values (_org, public.unique_tour_slug(_title), _title, _price, 'draft')
    returning * into _tour;
  else
    select * into _tour from public.tours
    where id = _tour_id and organizer_id = _org and deleted_at is null
    for update;
    if not found then
      raise exception 'tour not found' using errcode = 'P0002';
    end if;
  end if;
  _id := _tour.id;

  update public.tours set
    title = _title,
    short_description = _short,
    description = _descr,
    format = _format,
    start_point = _start,
    end_point = _end,
    duration_hours = _duration,
    min_participants = _min,
    max_participants = _max,
    price_kgs = _price,
    difficulty = _difficulty,
    min_age = _age,
    included = _included,
    not_included = _not_included,
    what_to_bring = _bring,
    requirements = _req,
    original_language = coalesce(_orig_lang, original_language),
    -- A moderated tour that is edited goes back to moderation.
    status = case when _tour.status in ('published', 'hidden') then 'pending_review' else _tour.status end,
    edited_after_review = case
      when _tour.status in ('published', 'hidden') then true
      else _tour.edited_after_review end
  where id = _id;

  -- Days are updated in place by number, so their ids — and translations —
  -- stay; only days past the new last one are removed.
  for _day in select * from jsonb_array_elements(coalesce(nullif(_data -> 'days', 'null'::jsonb), '[]'::jsonb)) loop
    if nullif(btrim(coalesce(_day ->> 'title', '')), '') is null
      and nullif(btrim(coalesce(_day ->> 'description', '')), '') is null then
      continue;
    end if;
    if char_length(coalesce(_day ->> 'title', '')) > 200
      or char_length(coalesce(_day ->> 'description', '')) > 3000 then
      raise exception 'day text is too long' using errcode = '22023', hint = 'invalid_days';
    end if;
    _n := _n + 1;
    insert into public.tour_days (tour_id, day_number, title, description)
    values (_id, _n,
      nullif(btrim(coalesce(_day ->> 'title', '')), ''),
      nullif(btrim(coalesce(_day ->> 'description', '')), ''))
    on conflict (tour_id, day_number) do update set
      title = excluded.title, description = excluded.description;
  end loop;
  delete from public.tour_days where tour_id = _id and day_number > _n;

  delete from public.tour_media where tour_id = _id;
  for _i in 1 .. coalesce(array_length(_photos, 1), 0) loop
    insert into public.tour_media (tour_id, url, is_cover, sort_order)
    values (_id, _photos[_i], _i = 1, _i - 1);
  end loop;

  delete from public.tour_categories where tour_id = _id;
  for _cat in
    select distinct c.id
    from jsonb_array_elements_text(coalesce(nullif(_data -> 'category_ids', 'null'::jsonb), '[]'::jsonb)) as x(v)
    join public.categories c on c.id::text = x.v and c.is_active
  loop
    insert into public.tour_categories (tour_id, category_id) values (_id, _cat);
  end loop;

  delete from public.tour_locations where tour_id = _id;
  for _loc in
    select distinct l.id
    from jsonb_array_elements_text(coalesce(nullif(_data -> 'location_ids', 'null'::jsonb), '[]'::jsonb)) as x(v)
    join public.locations l on l.id::text = x.v
  loop
    insert into public.tour_locations (tour_id, location_id) values (_id, _loc);
  end loop;

  return _id;
end
$function$;

-- tour_reviews / organizer_reviews: + language (reviews are shown in their own language).
drop function public.tour_reviews(uuid, integer);
create function public.tour_reviews(_tour_id uuid, _limit integer DEFAULT 50)
 RETURNS TABLE(id uuid, rating integer, text text, organizer_reply text, created_at timestamp with time zone, author_name text, language text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select r.id, r.rating, r.text, r.organizer_reply, r.created_at,
         nullif(split_part(btrim(coalesce(p.name, '')), ' ', 1), ''),
         r.language
  from public.reviews r
  join public.tours t on t.id = r.tour_id
  left join public.profiles p on p.id = r.tourist_id
  where r.tour_id = _tour_id
    and r.status = 'published'
    and t.status = 'published'
    and t.deleted_at is null
  order by r.created_at desc
  limit least(greatest(coalesce(_limit, 50), 1), 200)
$function$;
revoke all on function public.tour_reviews(uuid, integer) from public;
grant execute on function public.tour_reviews(uuid, integer) to anon, authenticated;

drop function public.organizer_reviews(integer);
create function public.organizer_reviews(_limit integer DEFAULT 50)
 RETURNS TABLE(id uuid, rating integer, text text, organizer_reply text, created_at timestamp with time zone, tour_id uuid, tour_title text, author_name text, language text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select r.id, r.rating, r.text, r.organizer_reply, r.created_at,
         t.id, t.title, p.name, r.language
  from public.reviews r
  join public.tours t on t.id = r.tour_id
  left join public.profiles p on p.id = r.tourist_id
  where r.organizer_id = public.my_organizer_id()
    and r.status = 'published'
  order by r.created_at desc
  limit least(greatest(coalesce(_limit, 50), 1), 200)
$function$;
revoke all on function public.organizer_reviews(integer) from public, anon;
grant execute on function public.organizer_reviews(integer) to authenticated;
