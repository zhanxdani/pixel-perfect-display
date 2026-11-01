-- ============ about: the «О нас» page — texts, team, roadmap, investors ============
-- docs/about.md.
--   * public.about_settings — one row: hero, founder, mission, values, roadmap
--     texts, investor block, stats and hiring toggles, in ru/en/ky;
--   * public.about_team_members — the team and the advisors;
--   * public.about_roadmap_items — the public roadmap with the honesty rule:
--     an item promised with a deadline is never silently removed;
--   * about_promises() — «N of M promises kept on time», about_public_stats()
--     — live tours / organizers / regions for everyone;
--   * admins write through admin_save_about_* / admin_delete_about_* /
--     admin_reorder_about_members, each logged as about.* in admin_audit_log.
-- Photos live in the public bucket site-media under about/ (its admin write
-- policies cover every folder). site_media_check gets a 'pdf' kind for the
-- investor deck; its image and video rules stay as they were.

-- ---------- site_media_check: a 'pdf' kind ----------
-- Same signature, grants and messages as 0012_cc_living_home.sql; only the
-- new branch for application/pdf (up to 20 MB) is added.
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
  elsif _kind = 'pdf' then
    if _mime is not null and _mime <> 'application/pdf' then
      raise exception 'site_media_invalid_type: Презентация — только PDF' using errcode = '22023', hint = 'invalid_type';
    end if;
    if _size > 20 * 1024 * 1024 then
      raise exception 'site_media_too_large: Презентация — не больше 20 МБ' using errcode = '22023', hint = 'too_large';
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

-- ---------- link checks ----------
-- LinkedIn: only https://linkedin.com/in/<id> (with or without www).
create or replace function public.about_linkedin_ok(_url text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select _url ~ '^https://(www\.)?linkedin\.com/in/[A-Za-z0-9_%.-]{1,100}/?$'
$$;

-- Instagram: https://instagram.com/<handle>, www allowed.
create or replace function public.about_instagram_ok(_url text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select _url ~ '^https://(www\.)?instagram\.com/[A-Za-z0-9._]{1,30}$'
$$;

-- The hiring link: https://… (like a partner's website) or mailto:…
create or replace function public.about_hiring_url_ok(_url text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select char_length(_url) <= 500
    and (public.partner_website_ok(_url) or _url ~* '^mailto:[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
$$;

-- ---------- team ----------
create table public.about_team_members (
  id uuid primary key default gen_random_uuid(),
  member_group text not null default 'team' constraint about_team_members_group_check check (member_group in ('team', 'advisor')),
  name_ru text not null constraint about_team_members_name_ru_check check (char_length(name_ru) between 1 and 80),
  name_en text constraint about_team_members_name_en_check check (char_length(name_en) <= 80),
  name_ky text constraint about_team_members_name_ky_check check (char_length(name_ky) <= 80),
  role_ru text constraint about_team_members_role_ru_check check (char_length(role_ru) <= 80),
  role_en text constraint about_team_members_role_en_check check (char_length(role_en) <= 80),
  role_ky text constraint about_team_members_role_ky_check check (char_length(role_ky) <= 80),
  bio_ru text constraint about_team_members_bio_ru_check check (char_length(bio_ru) <= 300),
  bio_en text constraint about_team_members_bio_en_check check (char_length(bio_en) <= 300),
  bio_ky text constraint about_team_members_bio_ky_check check (char_length(bio_ky) <= 300),
  fun_fact_ru text constraint about_team_members_fun_fact_ru_check check (char_length(fun_fact_ru) <= 140),
  fun_fact_en text constraint about_team_members_fun_fact_en_check check (char_length(fun_fact_en) <= 140),
  fun_fact_ky text constraint about_team_members_fun_fact_ky_check check (char_length(fun_fact_ky) <= 140),
  photo_url text constraint about_team_members_photo_check check (char_length(photo_url) between 1 and 1000),
  linkedin_url text constraint about_team_members_linkedin_check check (public.about_linkedin_ok(linkedin_url)),
  telegram_url text constraint about_team_members_telegram_check check (public.partner_telegram_ok(telegram_url)),
  instagram_url text constraint about_team_members_instagram_check check (public.about_instagram_ok(instagram_url)),
  website_url text constraint about_team_members_website_check check (public.partner_website_ok(website_url)),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A team member is shown with a photo; an advisor may go without.
  constraint about_team_members_team_photo_check check (member_group = 'advisor' or photo_url is not null)
);
create index about_team_members_order_idx on public.about_team_members (member_group, sort_order, name_ru);

alter table public.about_team_members enable row level security;
revoke all on public.about_team_members from anon, authenticated;
grant select on public.about_team_members to anon, authenticated;
grant all on public.about_team_members to service_role;
create policy "about team read shown" on public.about_team_members
  for select to anon using (is_active);
create policy "about team read" on public.about_team_members
  for select to authenticated using (is_active or (select public.is_admin()));

-- ---------- roadmap ----------
create table public.about_roadmap_items (
  id uuid primary key default gen_random_uuid(),
  title_ru text not null constraint about_roadmap_title_ru_check check (char_length(title_ru) between 1 and 100),
  title_en text constraint about_roadmap_title_en_check check (char_length(title_en) <= 100),
  title_ky text constraint about_roadmap_title_ky_check check (char_length(title_ky) <= 100),
  description_ru text constraint about_roadmap_description_ru_check check (char_length(description_ru) <= 400),
  description_en text constraint about_roadmap_description_en_check check (char_length(description_en) <= 400),
  description_ky text constraint about_roadmap_description_ky_check check (char_length(description_ky) <= 400),
  status text not null default 'planned' constraint about_roadmap_status_check check (status in ('done', 'in_progress', 'planned', 'changed')),
  change_note_ru text constraint about_roadmap_change_note_ru_check check (char_length(change_note_ru) <= 300),
  change_note_en text constraint about_roadmap_change_note_en_check check (char_length(change_note_en) <= 300),
  change_note_ky text constraint about_roadmap_change_note_ky_check check (char_length(change_note_ky) <= 300),
  category text not null default 'travellers' constraint about_roadmap_category_check check (category in ('travellers', 'organizers', 'expansion', 'company')),
  progress smallint constraint about_roadmap_progress_check check (progress between 0 and 100),
  target_date date,
  target_precision text constraint about_roadmap_precision_check check (target_precision in ('month', 'quarter', 'half', 'year')),
  promised_on date,
  completed_on date,
  first_published_at timestamptz,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint about_roadmap_target_check check ((target_date is null) = (target_precision is null)),
  constraint about_roadmap_completed_check check ((status = 'done') = (completed_on is not null)),
  constraint about_roadmap_progress_status_check check (progress is null or status = 'in_progress'),
  constraint about_roadmap_change_note_check check (status <> 'changed' or change_note_ru is not null)
);
create index about_roadmap_items_status_idx on public.about_roadmap_items (is_active, status, target_date, completed_on);

alter table public.about_roadmap_items enable row level security;
revoke all on public.about_roadmap_items from anon, authenticated;
grant select on public.about_roadmap_items to anon, authenticated;
grant all on public.about_roadmap_items to service_role;
create policy "about roadmap read shown" on public.about_roadmap_items
  for select to anon using (is_active);
create policy "about roadmap read" on public.about_roadmap_items
  for select to authenticated using (is_active or (select public.is_admin()));

-- ---------- settings ----------
create table public.about_settings (
  id boolean primary key default true constraint about_settings_single_check check (id),
  hero_image_url text constraint about_settings_hero_image_check check (char_length(hero_image_url) between 1 and 1000),
  hero_image_alt_ru text constraint about_settings_hero_alt_ru_check check (char_length(hero_image_alt_ru) <= 200),
  hero_image_alt_en text constraint about_settings_hero_alt_en_check check (char_length(hero_image_alt_en) <= 200),
  hero_image_alt_ky text constraint about_settings_hero_alt_ky_check check (char_length(hero_image_alt_ky) <= 200),
  hero_badge_ru text constraint about_settings_hero_badge_ru_check check (char_length(hero_badge_ru) <= 40),
  hero_badge_en text constraint about_settings_hero_badge_en_check check (char_length(hero_badge_en) <= 40),
  hero_badge_ky text constraint about_settings_hero_badge_ky_check check (char_length(hero_badge_ky) <= 40),
  hero_title_ru text constraint about_settings_hero_title_ru_check check (char_length(hero_title_ru) <= 120),
  hero_title_en text constraint about_settings_hero_title_en_check check (char_length(hero_title_en) <= 120),
  hero_title_ky text constraint about_settings_hero_title_ky_check check (char_length(hero_title_ky) <= 120),
  hero_lead_ru text constraint about_settings_hero_lead_ru_check check (char_length(hero_lead_ru) <= 300),
  hero_lead_en text constraint about_settings_hero_lead_en_check check (char_length(hero_lead_en) <= 300),
  hero_lead_ky text constraint about_settings_hero_lead_ky_check check (char_length(hero_lead_ky) <= 300),
  founder_member_id uuid references public.about_team_members (id) on delete set null,
  founder_quote_ru text constraint about_settings_founder_quote_ru_check check (char_length(founder_quote_ru) <= 280),
  founder_quote_en text constraint about_settings_founder_quote_en_check check (char_length(founder_quote_en) <= 280),
  founder_quote_ky text constraint about_settings_founder_quote_ky_check check (char_length(founder_quote_ky) <= 280),
  founder_story_ru text constraint about_settings_founder_story_ru_check check (char_length(founder_story_ru) <= 6000),
  founder_story_en text constraint about_settings_founder_story_en_check check (char_length(founder_story_en) <= 6000),
  founder_story_ky text constraint about_settings_founder_story_ky_check check (char_length(founder_story_ky) <= 6000),
  mission_title_ru text constraint about_settings_mission_title_ru_check check (char_length(mission_title_ru) <= 80),
  mission_title_en text constraint about_settings_mission_title_en_check check (char_length(mission_title_en) <= 80),
  mission_title_ky text constraint about_settings_mission_title_ky_check check (char_length(mission_title_ky) <= 80),
  mission_ru text constraint about_settings_mission_ru_check check (char_length(mission_ru) <= 1200),
  mission_en text constraint about_settings_mission_en_check check (char_length(mission_en) <= 1200),
  mission_ky text constraint about_settings_mission_ky_check check (char_length(mission_ky) <= 1200),
  value_cards jsonb not null default '[]'::jsonb constraint about_settings_values_check check (jsonb_typeof(value_cards) = 'array' and jsonb_array_length(value_cards) <= 6),
  roadmap_title_ru text constraint about_settings_roadmap_title_ru_check check (char_length(roadmap_title_ru) <= 80),
  roadmap_title_en text constraint about_settings_roadmap_title_en_check check (char_length(roadmap_title_en) <= 80),
  roadmap_title_ky text constraint about_settings_roadmap_title_ky_check check (char_length(roadmap_title_ky) <= 80),
  roadmap_lead_ru text constraint about_settings_roadmap_lead_ru_check check (char_length(roadmap_lead_ru) <= 300),
  roadmap_lead_en text constraint about_settings_roadmap_lead_en_check check (char_length(roadmap_lead_en) <= 300),
  roadmap_lead_ky text constraint about_settings_roadmap_lead_ky_check check (char_length(roadmap_lead_ky) <= 300),
  summit_ru text constraint about_settings_summit_ru_check check (char_length(summit_ru) <= 140),
  summit_en text constraint about_settings_summit_en_check check (char_length(summit_en) <= 140),
  summit_ky text constraint about_settings_summit_ky_check check (char_length(summit_ky) <= 140),
  investor_enabled boolean not null default false,
  investor_title_ru text constraint about_settings_investor_title_ru_check check (char_length(investor_title_ru) <= 140),
  investor_title_en text constraint about_settings_investor_title_en_check check (char_length(investor_title_en) <= 140),
  investor_title_ky text constraint about_settings_investor_title_ky_check check (char_length(investor_title_ky) <= 140),
  investor_text_ru text constraint about_settings_investor_text_ru_check check (char_length(investor_text_ru) <= 600),
  investor_text_en text constraint about_settings_investor_text_en_check check (char_length(investor_text_en) <= 600),
  investor_text_ky text constraint about_settings_investor_text_ky_check check (char_length(investor_text_ky) <= 600),
  investor_metrics jsonb not null default '[]'::jsonb constraint about_settings_metrics_check check (jsonb_typeof(investor_metrics) = 'array' and jsonb_array_length(investor_metrics) <= 4),
  investor_email text constraint about_settings_investor_email_check check (investor_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' and char_length(investor_email) <= 120),
  investor_deck_url text constraint about_settings_investor_deck_check check (char_length(investor_deck_url) between 1 and 1000),
  investor_deck_public boolean not null default false,
  stats_enabled boolean not null default true,
  stats_min integer not null default 5 constraint about_settings_stats_min_check check (stats_min between 0 and 10000),
  hiring_enabled boolean not null default false,
  hiring_text_ru text constraint about_settings_hiring_text_ru_check check (char_length(hiring_text_ru) <= 160),
  hiring_text_en text constraint about_settings_hiring_text_en_check check (char_length(hiring_text_en) <= 160),
  hiring_text_ky text constraint about_settings_hiring_text_ky_check check (char_length(hiring_text_ky) <= 160),
  hiring_url text constraint about_settings_hiring_url_check check (public.about_hiring_url_ok(hiring_url)),
  updated_at timestamptz not null default now()
);

alter table public.about_settings enable row level security;
revoke all on public.about_settings from anon, authenticated;
grant select on public.about_settings to anon, authenticated;
grant all on public.about_settings to service_role;
create policy "about settings read" on public.about_settings
  for select to anon, authenticated using (true);

-- ---------- site_media_in_use: the about photos and deck count ----------
-- Same signature as 0012_cc_living_home.sql; admin_unused_site_media and the
-- storage cleanups keep working and now also keep the about files.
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
$$;

-- ---------- deadlines and the promise meter ----------
-- The last day of the period a target date names: a month, a quarter, a
-- half-year or a year.
create or replace function public.about_deadline(_date date, _precision text)
returns date
language sql
immutable
set search_path = public
as $$
  select case _precision
    when 'month' then (date_trunc('month', _date) + interval '1 month - 1 day')::date
    when 'quarter' then (date_trunc('quarter', _date) + interval '3 months - 1 day')::date
    when 'half' then case when extract(month from _date) <= 6
      then make_date(extract(year from _date)::int, 6, 30)
      else make_date(extract(year from _date)::int, 12, 31) end
    when 'year' then make_date(extract(year from _date)::int, 12, 31)
    else _date end
$$;

-- «kept of total»: the shown items that were promised with a deadline and
-- whose deadline has passed, or that are done, or whose plans changed. Kept
-- — done by the deadline. Late, overdue and changed items count in total.
create or replace function public.about_promises()
returns table (kept integer, total integer)
language sql
stable
set search_path = public
as $$
  with promised as (
    select r.status, r.completed_on, public.about_deadline(r.target_date, r.target_precision) as deadline
    from public.about_roadmap_items r
    where r.is_active and r.promised_on is not null and r.target_date is not null
  )
  select
    count(*) filter (where status = 'done' and completed_on <= deadline)::integer as kept,
    count(*) filter (where status = 'done' or status = 'changed' or deadline < current_date)::integer as total
  from promised
$$;

-- ---------- live numbers ----------
-- Published, non-demo tours of active, non-demo organizers (the catalog's
-- rule in get_tour_cards, minus the demo content); the organizers with at
-- least one such tour; the regions those tours visit.
create or replace function public.about_public_stats()
returns table (tours integer, organizers integer, regions integer)
language sql
stable
security definer
set search_path = public
as $$
  with visible as (
    select t.id, t.organizer_id
    from public.tours t
    join public.organizer_profiles o on o.id = t.organizer_id
    join public.profiles p on p.id = o.user_id
    where t.status = 'published' and t.deleted_at is null and p.status = 'active'
      and not t.is_demo and not o.is_demo
  )
  select
    (select count(*) from visible)::integer,
    (select count(distinct organizer_id) from visible)::integer,
    (select count(distinct l.region_id)
       from public.tour_locations tl
       join public.locations l on l.id = tl.location_id
       where tl.tour_id in (select id from visible))::integer
$$;

revoke all on function public.about_linkedin_ok(text) from public;
revoke all on function public.about_instagram_ok(text) from public;
revoke all on function public.about_hiring_url_ok(text) from public;
grant execute on function public.about_linkedin_ok(text) to anon, authenticated, service_role;
grant execute on function public.about_instagram_ok(text) to anon, authenticated, service_role;
grant execute on function public.about_hiring_url_ok(text) to anon, authenticated, service_role;
revoke all on function public.about_deadline(date, text) from public;
grant execute on function public.about_deadline(date, text) to anon, authenticated, service_role;
revoke all on function public.about_promises() from public;
grant execute on function public.about_promises() to anon, authenticated, service_role;
revoke all on function public.about_public_stats() from public;
grant execute on function public.about_public_stats() to anon, authenticated, service_role;

-- ---------- helpers for the admin functions ----------
-- A text field of p_data: trimmed, empty → null, no longer than _max.
create or replace function public.about_text(_data jsonb, _key text, _max integer)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  _v text := nullif(btrim(coalesce(_data ->> _key, '')), '');
begin
  if char_length(_v) > _max then
    raise exception 'about_text_too_long: Поле «%» — не больше % символов', _key, _max using errcode = '22023', hint = 'text_too_long';
  end if;
  return _v;
end
$$;

create or replace function public.about_bool(_data jsonb, _key text, _default boolean)
returns boolean
language sql
immutable
set search_path = public
as $$
  select case jsonb_typeof(_data -> _key) when 'boolean' then (_data ->> _key)::boolean else _default end
$$;

revoke all on function public.about_text(jsonb, text, integer) from public, anon, authenticated;
revoke all on function public.about_bool(jsonb, text, boolean) from public, anon, authenticated;

-- ---------- admin: team ----------
-- p_id null creates a member (at the end of its group), otherwise updates it.
-- p_data: member_group, name_ru/en/ky, role_*, bio_*, fun_fact_*, photo_url,
-- linkedin_url, telegram_url, instagram_url, website_url, is_active.
create or replace function public.admin_save_about_member(p_id uuid, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.about_team_members;
  _new public.about_team_members;
  _d jsonb := coalesce(p_data, '{}'::jsonb);
  _group text := coalesce(nullif(btrim(coalesce(_d ->> 'member_group', '')), ''), 'team');
  _name_ru text := public.about_text(_d, 'name_ru', 80);
  _photo text := nullif(btrim(coalesce(_d ->> 'photo_url', '')), '');
  _linkedin text := nullif(btrim(coalesce(_d ->> 'linkedin_url', '')), '');
  _telegram text := nullif(btrim(coalesce(_d ->> 'telegram_url', '')), '');
  _instagram text := nullif(btrim(coalesce(_d ->> 'instagram_url', '')), '');
  _website text := nullif(btrim(coalesce(_d ->> 'website_url', '')), '');
  _active boolean := public.about_bool(_d, 'is_active', true);
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'about_invalid_data: Нет данных для сохранения' using errcode = '22023', hint = 'invalid_data';
  end if;
  if p_id is not null then
    select * into _old from public.about_team_members where id = p_id for update;
    if not found then
      raise exception 'about_member_not_found: Участник команды не найден' using errcode = 'P0002', hint = 'not_found';
    end if;
  end if;
  if _group not in ('team', 'advisor') then
    raise exception 'about_member_invalid_group: Группа — team (команда) или advisor (советник)' using errcode = '22023', hint = 'invalid_group';
  end if;
  if _name_ru is null then
    raise exception 'about_member_invalid_name: Укажите имя — от 1 до 80 символов' using errcode = '22023', hint = 'invalid_name';
  end if;
  if _group = 'team' and _photo is null then
    raise exception 'about_member_photo_required: Загрузите фото участника команды' using errcode = '22023', hint = 'photo_required';
  end if;
  if _photo is not null and (_old.id is null or _photo is distinct from _old.photo_url) then
    perform public.site_media_check(_photo, 'about', 'image');
  end if;
  if _linkedin is not null and not public.about_linkedin_ok(_linkedin) then
    raise exception 'about_invalid_linkedin: LinkedIn — ссылка вида https://linkedin.com/in/имя' using errcode = '22023', hint = 'invalid_linkedin';
  end if;
  if _telegram is not null and not public.partner_telegram_ok(_telegram) then
    raise exception 'about_invalid_telegram: Telegram — ссылка вида https://t.me/имя' using errcode = '22023', hint = 'invalid_telegram';
  end if;
  if _instagram is not null and not public.about_instagram_ok(_instagram) then
    raise exception 'about_invalid_instagram: Instagram — ссылка вида https://instagram.com/имя' using errcode = '22023', hint = 'invalid_instagram';
  end if;
  if _website is not null and not public.partner_website_ok(_website) then
    raise exception 'about_invalid_website: Сайт — ссылка вида https://example.kg' using errcode = '22023', hint = 'invalid_website';
  end if;

  if p_id is null then
    insert into public.about_team_members (member_group, name_ru, name_en, name_ky, role_ru, role_en, role_ky,
      bio_ru, bio_en, bio_ky, fun_fact_ru, fun_fact_en, fun_fact_ky, photo_url,
      linkedin_url, telegram_url, instagram_url, website_url, is_active, sort_order)
    values (_group, _name_ru, public.about_text(_d, 'name_en', 80), public.about_text(_d, 'name_ky', 80),
      public.about_text(_d, 'role_ru', 80), public.about_text(_d, 'role_en', 80), public.about_text(_d, 'role_ky', 80),
      public.about_text(_d, 'bio_ru', 300), public.about_text(_d, 'bio_en', 300), public.about_text(_d, 'bio_ky', 300),
      public.about_text(_d, 'fun_fact_ru', 140), public.about_text(_d, 'fun_fact_en', 140), public.about_text(_d, 'fun_fact_ky', 140),
      _photo, _linkedin, _telegram, _instagram, _website, _active,
      coalesce((select max(m.sort_order) from public.about_team_members m where m.member_group = _group), 0) + 1)
    returning * into _new;
    perform public.log_admin_action('about.member.create', 'about_member', _new.id, null, to_jsonb(_new));
  else
    update public.about_team_members m
    set member_group = _group, name_ru = _name_ru,
        name_en = public.about_text(_d, 'name_en', 80), name_ky = public.about_text(_d, 'name_ky', 80),
        role_ru = public.about_text(_d, 'role_ru', 80), role_en = public.about_text(_d, 'role_en', 80), role_ky = public.about_text(_d, 'role_ky', 80),
        bio_ru = public.about_text(_d, 'bio_ru', 300), bio_en = public.about_text(_d, 'bio_en', 300), bio_ky = public.about_text(_d, 'bio_ky', 300),
        fun_fact_ru = public.about_text(_d, 'fun_fact_ru', 140), fun_fact_en = public.about_text(_d, 'fun_fact_en', 140), fun_fact_ky = public.about_text(_d, 'fun_fact_ky', 140),
        photo_url = _photo, linkedin_url = _linkedin, telegram_url = _telegram, instagram_url = _instagram,
        website_url = _website, is_active = _active, updated_at = now()
    where m.id = p_id
    returning * into _new;
    perform public.log_admin_action('about.member.update', 'about_member', _new.id, to_jsonb(_old), to_jsonb(_new));
  end if;
  return _new.id;
end
$$;

-- Returns the photo URL for the admin panel to remove the file (null when
-- nothing else shows the same file). The founder link in the settings is
-- cleared by the foreign key.
create or replace function public.admin_delete_about_member(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _row public.about_team_members;
begin
  select * into _row from public.about_team_members where id = p_id for update;
  if not found then
    raise exception 'about_member_not_found: Участник команды не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  delete from public.about_team_members where id = p_id;
  perform public.log_admin_action('about.member.delete', 'about_member', p_id, to_jsonb(_row), null);
  if _row.photo_url is null or public.site_media_in_use(public.site_media_path(_row.photo_url)) then
    return null;
  end if;
  return _row.photo_url;
end
$$;

-- p_ids: every member exactly once, in the new order (both groups together;
-- the page sorts within a group).
create or replace function public.admin_reorder_about_members(p_ids uuid[])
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
  perform 1 from public.about_team_members for update;
  if p_ids is null
     or cardinality(p_ids) <> (select count(*) from public.about_team_members)
     or (select count(distinct x) from unnest(p_ids) x) <> cardinality(p_ids)
     or exists (select 1 from unnest(p_ids) x where not exists (select 1 from public.about_team_members m where m.id = x)) then
    raise exception 'about_member_invalid_order: Список команды изменился — обновите страницу' using errcode = '22023', hint = 'invalid_order';
  end if;
  select coalesce(jsonb_agg(m.name_ru order by m.sort_order, m.name_ru), '[]') into _before from public.about_team_members m;
  update public.about_team_members m
  set sort_order = o.ord
  from unnest(p_ids) with ordinality as o(id, ord)
  where m.id = o.id;
  select coalesce(jsonb_agg(m.name_ru order by m.sort_order, m.name_ru), '[]') into _after from public.about_team_members m;
  perform public.log_admin_action('about.member.reorder', 'about_member', null,
    jsonb_build_object('order', _before), jsonb_build_object('order', _after));
end
$$;

-- ---------- admin: roadmap ----------
-- p_id null creates an item, otherwise updates it. p_data: title_*,
-- description_*, status, change_note_*, category, progress, target_date,
-- target_precision, completed_on, promised_on (honoured only until the item
-- is first shown), is_active.
--   * first_published_at — set the first time the item is saved shown;
--   * promised_on — set the first time a shown item with a target date is
--     saved; from then on it stays, and the item cannot be deleted.
create or replace function public.admin_save_about_roadmap_item(p_id uuid, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.about_roadmap_items;
  _new public.about_roadmap_items;
  _d jsonb := coalesce(p_data, '{}'::jsonb);
  _title_ru text := public.about_text(_d, 'title_ru', 100);
  _status text := coalesce(nullif(btrim(coalesce(_d ->> 'status', '')), ''), 'planned');
  _category text := coalesce(nullif(btrim(coalesce(_d ->> 'category', '')), ''), 'travellers');
  _progress smallint;
  _target date;
  _precision text := nullif(btrim(coalesce(_d ->> 'target_precision', '')), '');
  _completed date;
  _promised date;
  _note_ru text := public.about_text(_d, 'change_note_ru', 300);
  _active boolean := public.about_bool(_d, 'is_active', true);
  _published timestamptz;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'about_invalid_data: Нет данных для сохранения' using errcode = '22023', hint = 'invalid_data';
  end if;
  if p_id is not null then
    select * into _old from public.about_roadmap_items where id = p_id for update;
    if not found then
      raise exception 'about_roadmap_not_found: Пункт roadmap не найден' using errcode = 'P0002', hint = 'not_found';
    end if;
  end if;
  if _title_ru is null then
    raise exception 'about_roadmap_invalid_title: Укажите название пункта — от 1 до 100 символов' using errcode = '22023', hint = 'invalid_title';
  end if;
  if _status not in ('done', 'in_progress', 'planned', 'changed') then
    raise exception 'about_roadmap_invalid_status: Статус — done, in_progress, planned или changed' using errcode = '22023', hint = 'invalid_status';
  end if;
  if _category not in ('travellers', 'organizers', 'expansion', 'company') then
    raise exception 'about_roadmap_invalid_category: Направление — travellers, organizers, expansion или company' using errcode = '22023', hint = 'invalid_category';
  end if;

  begin
    _target := nullif(btrim(coalesce(_d ->> 'target_date', '')), '')::date;
    _completed := nullif(btrim(coalesce(_d ->> 'completed_on', '')), '')::date;
    _promised := nullif(btrim(coalesce(_d ->> 'promised_on', '')), '')::date;
  exception when others then
    raise exception 'about_roadmap_invalid_date: Дата — в виде ГГГГ-ММ-ДД' using errcode = '22023', hint = 'invalid_date';
  end;
  if _target is not null then
    _precision := coalesce(_precision, 'month');
    if _precision not in ('month', 'quarter', 'half', 'year') then
      raise exception 'about_roadmap_invalid_date: Точность срока — month, quarter, half или year' using errcode = '22023', hint = 'invalid_date';
    end if;
  else
    _precision := null;
  end if;

  if _status = 'done' then
    if _completed is null then
      raise exception 'about_roadmap_completed_required: У сделанного пункта укажите дату выполнения' using errcode = '22023', hint = 'completed_required';
    end if;
    if _completed > current_date then
      raise exception 'about_roadmap_invalid_date: Дата выполнения не может быть в будущем' using errcode = '22023', hint = 'invalid_date';
    end if;
  else
    _completed := null;
  end if;

  if _status = 'in_progress' then
    begin
      _progress := nullif(btrim(coalesce(_d ->> 'progress', '')), '')::smallint;
    exception when others then
      raise exception 'about_roadmap_invalid_progress: Прогресс — число от 0 до 100' using errcode = '22023', hint = 'invalid_progress';
    end;
    if _progress is not null and _progress not between 0 and 100 then
      raise exception 'about_roadmap_invalid_progress: Прогресс — число от 0 до 100' using errcode = '22023', hint = 'invalid_progress';
    end if;
  else
    _progress := null;
  end if;

  if _status = 'changed' and _note_ru is null then
    raise exception 'about_roadmap_note_required: Объясните, почему планы изменились' using errcode = '22023', hint = 'note_required';
  end if;

  -- The honesty rule: once shown, the item keeps its publication and promise dates.
  _published := _old.first_published_at;
  if _published is null and _active then
    _published := now();
  end if;
  if _old.first_published_at is not null then
    _promised := _old.promised_on;
  end if;
  if _promised is null and _active and _target is not null then
    _promised := current_date;
  end if;
  if _promised is not null and _promised > current_date then
    raise exception 'about_roadmap_invalid_date: Дата обещания не может быть в будущем' using errcode = '22023', hint = 'invalid_date';
  end if;

  if p_id is null then
    insert into public.about_roadmap_items (title_ru, title_en, title_ky, description_ru, description_en, description_ky,
      status, change_note_ru, change_note_en, change_note_ky, category, progress, target_date, target_precision,
      promised_on, completed_on, first_published_at, is_active, sort_order)
    values (_title_ru, public.about_text(_d, 'title_en', 100), public.about_text(_d, 'title_ky', 100),
      public.about_text(_d, 'description_ru', 400), public.about_text(_d, 'description_en', 400), public.about_text(_d, 'description_ky', 400),
      _status, _note_ru, public.about_text(_d, 'change_note_en', 300), public.about_text(_d, 'change_note_ky', 300),
      _category, _progress, _target, _precision, _promised, _completed, _published, _active,
      coalesce((select max(r.sort_order) from public.about_roadmap_items r), 0) + 1)
    returning * into _new;
    perform public.log_admin_action('about.roadmap.create', 'about_roadmap', _new.id, null, to_jsonb(_new));
  else
    update public.about_roadmap_items r
    set title_ru = _title_ru,
        title_en = public.about_text(_d, 'title_en', 100), title_ky = public.about_text(_d, 'title_ky', 100),
        description_ru = public.about_text(_d, 'description_ru', 400), description_en = public.about_text(_d, 'description_en', 400),
        description_ky = public.about_text(_d, 'description_ky', 400),
        status = _status, change_note_ru = _note_ru,
        change_note_en = public.about_text(_d, 'change_note_en', 300), change_note_ky = public.about_text(_d, 'change_note_ky', 300),
        category = _category, progress = _progress, target_date = _target, target_precision = _precision,
        promised_on = _promised, completed_on = _completed, first_published_at = _published,
        is_active = _active, updated_at = now()
    where r.id = p_id
    returning * into _new;
    perform public.log_admin_action('about.roadmap.update', 'about_roadmap', _new.id, to_jsonb(_old), to_jsonb(_new));
  end if;
  return _new.id;
end
$$;

-- An item that was shown with a promise stays: mark it «changed» or hide it.
create or replace function public.admin_delete_about_roadmap_item(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _row public.about_roadmap_items;
begin
  select * into _row from public.about_roadmap_items where id = p_id for update;
  if not found then
    raise exception 'about_roadmap_not_found: Пункт roadmap не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _row.first_published_at is not null and _row.promised_on is not null then
    raise exception 'about_roadmap_promised: Это обещание уже было опубликовано — удалить нельзя, отметьте «Планы изменились» или скройте пункт' using errcode = '22023', hint = 'promised';
  end if;
  delete from public.about_roadmap_items where id = p_id;
  perform public.log_admin_action('about.roadmap.delete', 'about_roadmap', p_id, to_jsonb(_row), null);
end
$$;

-- ---------- admin: settings ----------
-- Saves the whole row. p_data: every column of about_settings but id and
-- updated_at; values — up to 6 {icon, title_ru/en/ky, text_ru/en/ky};
-- investor_metrics — up to 4 {value, label_ru/en/ky}.
create or replace function public.admin_save_about_settings(p_data jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.about_settings;
  _new public.about_settings;
  _d jsonb := coalesce(p_data, '{}'::jsonb);
  _hero text := nullif(btrim(coalesce(_d ->> 'hero_image_url', '')), '');
  _founder uuid;
  _values jsonb := '[]'::jsonb;
  _metrics jsonb := '[]'::jsonb;
  _item jsonb;
  _icon text;
  _email text := nullif(btrim(coalesce(_d ->> 'investor_email', '')), '');
  _deck text := nullif(btrim(coalesce(_d ->> 'investor_deck_url', '')), '');
  _hiring_url text := nullif(btrim(coalesce(_d ->> 'hiring_url', '')), '');
  _stats_min integer;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'about_invalid_data: Нет данных для сохранения' using errcode = '22023', hint = 'invalid_data';
  end if;
  insert into public.about_settings (id) values (true) on conflict (id) do nothing;
  select * into _old from public.about_settings where id for update;

  if _hero is not null and _hero is distinct from _old.hero_image_url then
    perform public.site_media_check(_hero, 'about', 'image');
  end if;

  begin
    _founder := nullif(btrim(coalesce(_d ->> 'founder_member_id', '')), '')::uuid;
  exception when others then
    raise exception 'about_invalid_founder: Основатель — активный участник команды' using errcode = '22023', hint = 'invalid_founder';
  end;
  if _founder is not null and not exists (
    select 1 from public.about_team_members m where m.id = _founder and m.is_active and m.member_group = 'team') then
    raise exception 'about_invalid_founder: Основатель — активный участник команды' using errcode = '22023', hint = 'invalid_founder';
  end if;

  if _d ? 'values' then
    if jsonb_typeof(_d -> 'values') <> 'array' or jsonb_array_length(_d -> 'values') > 6 then
      raise exception 'about_invalid_values: Ценностей — не больше 6' using errcode = '22023', hint = 'invalid_values';
    end if;
    for _item in select * from jsonb_array_elements(_d -> 'values') loop
      _icon := coalesce(nullif(btrim(coalesce(_item ->> 'icon', '')), ''), 'sparkles');
      if jsonb_typeof(_item) <> 'object' or _icon !~ '^[a-z0-9-]{1,40}$'
         or public.about_text(_item, 'title_ru', 60) is null then
        raise exception 'about_invalid_values: У каждой ценности нужны значок и название (RU) до 60 символов, текст до 200' using errcode = '22023', hint = 'invalid_values';
      end if;
      _values := _values || jsonb_build_object(
        'icon', _icon,
        'title_ru', public.about_text(_item, 'title_ru', 60),
        'title_en', public.about_text(_item, 'title_en', 60),
        'title_ky', public.about_text(_item, 'title_ky', 60),
        'text_ru', public.about_text(_item, 'text_ru', 200),
        'text_en', public.about_text(_item, 'text_en', 200),
        'text_ky', public.about_text(_item, 'text_ky', 200));
    end loop;
  else
    _values := _old.value_cards;
  end if;

  if _d ? 'investor_metrics' then
    if jsonb_typeof(_d -> 'investor_metrics') <> 'array' or jsonb_array_length(_d -> 'investor_metrics') > 4 then
      raise exception 'about_invalid_metrics: Метрик — не больше 4' using errcode = '22023', hint = 'invalid_metrics';
    end if;
    for _item in select * from jsonb_array_elements(_d -> 'investor_metrics') loop
      if jsonb_typeof(_item) <> 'object' or public.about_text(_item, 'value', 16) is null
         or public.about_text(_item, 'label_ru', 40) is null then
        raise exception 'about_invalid_metrics: У каждой метрики нужны значение до 16 символов и подпись (RU) до 40' using errcode = '22023', hint = 'invalid_metrics';
      end if;
      _metrics := _metrics || jsonb_build_object(
        'value', public.about_text(_item, 'value', 16),
        'label_ru', public.about_text(_item, 'label_ru', 40),
        'label_en', public.about_text(_item, 'label_en', 40),
        'label_ky', public.about_text(_item, 'label_ky', 40));
    end loop;
  else
    _metrics := _old.investor_metrics;
  end if;

  if _email is not null and (_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or char_length(_email) > 120) then
    raise exception 'about_invalid_email: Почта для инвесторов — адрес вида name@example.com' using errcode = '22023', hint = 'invalid_email';
  end if;
  -- The deck: a PDF uploaded to site-media/about/, or a link elsewhere.
  if _deck is not null and _deck is distinct from _old.investor_deck_url then
    if public.site_media_path(_deck) is not null then
      perform public.site_media_check(_deck, 'about', 'pdf');
    elsif not public.partner_website_ok(_deck) then
      raise exception 'about_invalid_url: Презентация — PDF, загруженный здесь, или ссылка вида https://…' using errcode = '22023', hint = 'invalid_url';
    end if;
  end if;
  if _hiring_url is not null and not public.about_hiring_url_ok(_hiring_url) then
    raise exception 'about_invalid_url: Ссылка «Хотите к нам?» — https://… или mailto:…' using errcode = '22023', hint = 'invalid_url';
  end if;
  begin
    _stats_min := coalesce(nullif(btrim(coalesce(_d ->> 'stats_min', '')), '')::integer, _old.stats_min);
  exception when others then
    raise exception 'about_invalid_stats_min: Порог цифр — целое число от 0 до 10000' using errcode = '22023', hint = 'invalid_stats_min';
  end;
  if _stats_min not between 0 and 10000 then
    raise exception 'about_invalid_stats_min: Порог цифр — целое число от 0 до 10000' using errcode = '22023', hint = 'invalid_stats_min';
  end if;

  update public.about_settings s
  set hero_image_url = _hero,
      hero_image_alt_ru = public.about_text(_d, 'hero_image_alt_ru', 200), hero_image_alt_en = public.about_text(_d, 'hero_image_alt_en', 200), hero_image_alt_ky = public.about_text(_d, 'hero_image_alt_ky', 200),
      hero_badge_ru = public.about_text(_d, 'hero_badge_ru', 40), hero_badge_en = public.about_text(_d, 'hero_badge_en', 40), hero_badge_ky = public.about_text(_d, 'hero_badge_ky', 40),
      hero_title_ru = public.about_text(_d, 'hero_title_ru', 120), hero_title_en = public.about_text(_d, 'hero_title_en', 120), hero_title_ky = public.about_text(_d, 'hero_title_ky', 120),
      hero_lead_ru = public.about_text(_d, 'hero_lead_ru', 300), hero_lead_en = public.about_text(_d, 'hero_lead_en', 300), hero_lead_ky = public.about_text(_d, 'hero_lead_ky', 300),
      founder_member_id = _founder,
      founder_quote_ru = public.about_text(_d, 'founder_quote_ru', 280), founder_quote_en = public.about_text(_d, 'founder_quote_en', 280), founder_quote_ky = public.about_text(_d, 'founder_quote_ky', 280),
      founder_story_ru = public.about_text(_d, 'founder_story_ru', 6000), founder_story_en = public.about_text(_d, 'founder_story_en', 6000), founder_story_ky = public.about_text(_d, 'founder_story_ky', 6000),
      mission_title_ru = public.about_text(_d, 'mission_title_ru', 80), mission_title_en = public.about_text(_d, 'mission_title_en', 80), mission_title_ky = public.about_text(_d, 'mission_title_ky', 80),
      mission_ru = public.about_text(_d, 'mission_ru', 1200), mission_en = public.about_text(_d, 'mission_en', 1200), mission_ky = public.about_text(_d, 'mission_ky', 1200),
      value_cards = _values,
      roadmap_title_ru = public.about_text(_d, 'roadmap_title_ru', 80), roadmap_title_en = public.about_text(_d, 'roadmap_title_en', 80), roadmap_title_ky = public.about_text(_d, 'roadmap_title_ky', 80),
      roadmap_lead_ru = public.about_text(_d, 'roadmap_lead_ru', 300), roadmap_lead_en = public.about_text(_d, 'roadmap_lead_en', 300), roadmap_lead_ky = public.about_text(_d, 'roadmap_lead_ky', 300),
      summit_ru = public.about_text(_d, 'summit_ru', 140), summit_en = public.about_text(_d, 'summit_en', 140), summit_ky = public.about_text(_d, 'summit_ky', 140),
      investor_enabled = public.about_bool(_d, 'investor_enabled', _old.investor_enabled),
      investor_title_ru = public.about_text(_d, 'investor_title_ru', 140), investor_title_en = public.about_text(_d, 'investor_title_en', 140), investor_title_ky = public.about_text(_d, 'investor_title_ky', 140),
      investor_text_ru = public.about_text(_d, 'investor_text_ru', 600), investor_text_en = public.about_text(_d, 'investor_text_en', 600), investor_text_ky = public.about_text(_d, 'investor_text_ky', 600),
      investor_metrics = _metrics,
      investor_email = _email,
      investor_deck_url = _deck,
      investor_deck_public = public.about_bool(_d, 'investor_deck_public', _old.investor_deck_public),
      stats_enabled = public.about_bool(_d, 'stats_enabled', _old.stats_enabled),
      stats_min = _stats_min,
      hiring_enabled = public.about_bool(_d, 'hiring_enabled', _old.hiring_enabled),
      hiring_text_ru = public.about_text(_d, 'hiring_text_ru', 160), hiring_text_en = public.about_text(_d, 'hiring_text_en', 160), hiring_text_ky = public.about_text(_d, 'hiring_text_ky', 160),
      hiring_url = _hiring_url,
      updated_at = now()
  where s.id
  returning * into _new;
  perform public.log_admin_action('about.settings.update', 'about_settings', null, to_jsonb(_old), to_jsonb(_new));
end
$$;

revoke all on function public.admin_save_about_member(uuid, jsonb) from public, anon;
revoke all on function public.admin_delete_about_member(uuid) from public, anon;
revoke all on function public.admin_reorder_about_members(uuid[]) from public, anon;
revoke all on function public.admin_save_about_roadmap_item(uuid, jsonb) from public, anon;
revoke all on function public.admin_delete_about_roadmap_item(uuid) from public, anon;
revoke all on function public.admin_save_about_settings(jsonb) from public, anon;
grant execute on function public.admin_save_about_member(uuid, jsonb) to authenticated;
grant execute on function public.admin_delete_about_member(uuid) to authenticated;
grant execute on function public.admin_reorder_about_members(uuid[]) to authenticated;
grant execute on function public.admin_save_about_roadmap_item(uuid, jsonb) to authenticated;
grant execute on function public.admin_delete_about_roadmap_item(uuid) to authenticated;
grant execute on function public.admin_save_about_settings(jsonb) to authenticated;

-- ---------- seed ----------
-- The settings row with the page's current texts (src/i18n/*.ts, `about`)
-- and three values; done roadmap items with the dates from the repository's
-- history (not promises: no promised_on); planned drafts hidden until the
-- admin reviews and shows them. No team members.
insert into public.about_settings (id,
  hero_badge_ru, hero_badge_en, hero_badge_ky,
  hero_title_ru, hero_title_en, hero_title_ky,
  hero_lead_ru, hero_lead_en, hero_lead_ky,
  mission_title_ru, mission_title_en, mission_title_ky,
  mission_ru, mission_en, mission_ky,
  value_cards,
  roadmap_title_ru, roadmap_title_en, roadmap_title_ky,
  roadmap_lead_ru, roadmap_lead_en, roadmap_lead_ky,
  summit_ru, summit_en, summit_ky)
values (true,
  'Бишкек · с 2026', 'Bishkek · since 2026', 'Бишкек · 2026-жылдан',
  'О Tourricon', 'About Tourricon', 'Tourricon жөнүндө',
  'Tourricon — платформа, на которой путешественники находят туры по Кыргызстану от местных гидов и туристических компаний.',
  'Tourricon is a platform where travellers find tours in Kyrgyzstan from local guides and tour companies.',
  'Tourricon — саякатчылар Кыргызстан боюнча турларды жергиликтүү гиддерден жана тур компанияларынан таба турган платформа.',
  'Наша миссия', 'Our mission', 'Биздин миссия',
  'Мы хотим, чтобы о горах, озёрах и гостеприимстве Кыргызстана узнало как можно больше людей, а местные гиды и небольшие турфирмы получали туристов напрямую — без посредников и лишних комиссий. Развивая туризм, мы помогаем развиваться регионам.',
  'We want as many people as possible to discover the mountains, lakes and hospitality of Kyrgyzstan, and we want local guides and small tour companies to get travellers directly — without middlemen or extra fees. By growing tourism, we help the regions grow.',
  'Мүмкүн болушунча көп адам Кыргызстандын тоолорун, көлдөрүн жана меймандостугун ачышын, ал эми жергиликтүү гиддер жана чакан тур компаниялары саякатчыларды ортомчусуз жана ашыкча комиссиясыз түз алышын каалайбыз. Туризмди өнүктүрүү менен аймактардын өнүгүшүнө салым кошобуз.',
  jsonb_build_array(
    jsonb_build_object('icon', 'handshake',
      'title_ru', 'Напрямую', 'title_en', 'Direct', 'title_ky', 'Түз',
      'text_ru', 'Турист и организатор договариваются сами. Платформа не берёт комиссию с заявок.',
      'text_en', 'The traveller and the organizer agree between themselves. The platform takes no commission on requests.',
      'text_ky', 'Саякатчы менен уюштуруучу өз ара макулдашат. Платформа өтүнмөлөрдөн комиссия албайт.'),
    jsonb_build_object('icon', 'shield-check',
      'title_ru', 'Проверено', 'title_en', 'Checked', 'title_ky', 'Текшерилген',
      'text_ru', 'Каждый тур проходит модерацию, а отзывы оставляют только те, кто ездил.',
      'text_en', 'Every tour is moderated, and only people who went on the trip can review it.',
      'text_ky', 'Ар бир тур модерациядан өтөт, пикирди барып келгендер гана калтырат.'),
    jsonb_build_object('icon', 'mountain',
      'title_ru', 'Для регионов', 'title_en', 'For the regions', 'title_ky', 'Аймактар үчүн',
      'text_ru', 'Гиды из сёл и небольших городов получают туристов без посредников — деньги остаются на месте.',
      'text_en', 'Guides from villages and small towns get travellers without middlemen, so the money stays local.',
      'text_ky', 'Айыл-кыштактардагы гиддер саякатчыларды ортомчусуз алышат — акча жергиликтүү жерде калат.')),
  'Маршрут', 'Roadmap', 'Маршрут',
  'Что уже сделано и что впереди. Пункт с датой — это обещание: мы не удаляем его, даже если планы изменились.',
  'What is done and what is ahead. An item with a date is a promise: we never delete it, even when the plans change.',
  'Эмне жасалды жана алдыда эмне бар. Күнү көрсөтүлгөн пункт — убада: пландар өзгөрсө да, биз аны өчүрбөйбүз.',
  'Вершина: туры по всей Центральной Азии напрямую от местных', 'The summit: tours across Central Asia, straight from locals',
  'Чоку: Борбор Азия боюнча турлар түз жергиликтүү адамдардан');

insert into public.about_roadmap_items (title_ru, title_en, title_ky, description_ru, description_en, description_ky,
  status, category, target_date, target_precision, completed_on, first_published_at, is_active, sort_order)
values
  ('Запуск площадки: каталог, заявки и отзывы',
   'Launch: the catalogue, booking requests and reviews',
   'Аянтчанын ишке кириши: каталог, өтүнмөлөр жана пикирлер',
   'Организаторы публикуют туры, туристы отправляют заявки и оставляют отзывы после поездки.',
   'Organizers publish tours, travellers send requests and review the trip afterwards.',
   'Уюштуруучулар турларды жарыялайт, саякатчылар өтүнмө жөнөтүп, сапардан кийин пикир калтырышат.',
   'done', 'travellers', '2026-09-25', 'month', '2026-09-25', now(), true, 1),
  ('Админ-панель и модерация туров',
   'Admin panel and tour moderation',
   'Админ-панель жана турларды модерациялоо',
   'Каждый тур проверяется перед публикацией; жалобы на отзывы разбирает модератор.',
   'Every tour is checked before publication; review reports go to a moderator.',
   'Ар бир тур жарыяланганга чейин текшерилет; пикирлерге даттанууларды модератор карайт.',
   'done', 'company', '2026-09-29', 'month', '2026-09-29', now(), true, 2),
  ('Фотоконкурсы',
   'Photo contests',
   'Сүрөт конкурстары',
   'Конкурсы с голосованием и галереей работ — чтобы о местах рассказывали сами путешественники.',
   'Contests with voting and a gallery, so travellers tell about the places themselves.',
   'Добуш берүү жана иштердин галереясы бар конкурстар — жерлер жөнүндө саякатчылар өздөрү айтып берсин.',
   'done', 'travellers', '2026-10-16', 'month', '2026-10-16', now(), true, 3),
  ('Три языка: русский, английский, кыргызский',
   'Three languages: Russian, English, Kyrgyz',
   'Үч тил: орус, англис, кыргыз',
   'Сайт, каталог и кабинет путешественника на трёх языках; туры переводятся автоматически.',
   'The site, the catalogue and the traveller''s cabinet in three languages; tours are translated automatically.',
   'Сайт, каталог жана саякатчынын кабинети үч тилде; турлар автоматтык түрдө которулат.',
   'done', 'expansion', '2026-10-26', 'month', '2026-10-26', now(), true, 4),
  ('Партнёры площадки',
   'Platform partners',
   'Аянтчанын өнөктөштөрү',
   'Лента партнёров на главной и страница у каждого партнёра.',
   'A partners row on the home page and a page for every partner.',
   'Башкы беттеги өнөктөштөр лентасы жана ар бир өнөктөштүн барагы.',
   'done', 'company', '2026-10-26', 'month', '2026-10-26', now(), true, 5),
  ('eSIM для путешественников',
   'eSIM for travellers',
   'Саякатчылар үчүн eSIM',
   'Мобильный интернет в поездке: пакет выбирается на сайте и ставится по QR-коду.',
   'Mobile data on the road: a plan chosen on the site and installed with a QR code.',
   'Сапардагы мобилдик интернет: пакет сайтта тандалып, QR-код менен орнотулат.',
   'done', 'travellers', '2026-10-27', 'month', '2026-10-27', now(), true, 6),
  ('Вход через Telegram и уведомления в боте',
   'Telegram sign-in and bot notifications',
   'Telegram аркылуу кирүү жана боттогу билдирмелер',
   'Организатор принимает заявки кнопками в Telegram; турист получает ответ туда же.',
   'An organizer accepts requests with buttons in Telegram; the traveller gets the answer there too.',
   'Уюштуруучу өтүнмөлөрдү Telegram’дагы баскычтар менен кабыл алат; саякатчы жоопту ошол жерден алат.',
   'done', 'organizers', '2026-11-01', 'month', '2026-11-01', now(), true, 7),
  -- Drafts: hidden until the admin confirms them (then they become promises).
  ('Календарь дат и мест у организатора',
   'Dates and seats calendar for organizers',
   'Уюштуруучу үчүн күндөр жана орундар календары',
   'Организатор отмечает даты и свободные места, турист видит их до заявки.',
   'The organizer marks dates and free seats; the traveller sees them before requesting.',
   'Уюштуруучу күндөрдү жана бош орундарды белгилейт, саякатчы аларды өтүнмөгө чейин көрөт.',
   'planned', 'organizers', '2027-01-01', 'quarter', null, null, false, 8),
  ('Онлайн-оплата и платные тарифы',
   'Online payment and paid plans',
   'Онлайн төлөм жана акы төлөнүүчү тарифтер',
   'Оплата картой на сайте и тарифы для организаторов с продвижением туров.',
   'Card payment on the site and organizer plans with tour promotion.',
   'Сайтта карта менен төлөө жана турларды илгерилетүү менен уюштуруучулар үчүн тарифтер.',
   'planned', 'company', '2027-04-01', 'quarter', null, null, false, 9),
  ('Мобильное приложение в App Store и Google Play',
   'Mobile app in the App Store and Google Play',
   'App Store жана Google Play’деги мобилдик тиркеме',
   'Приложение с уведомлениями о заявках и офлайн-доступом к купленным eSIM.',
   'An app with request notifications and offline access to purchased eSIMs.',
   'Өтүнмөлөр жөнүндө билдирмелери жана сатып алынган eSIM’дерге офлайн жетүүсү бар тиркеме.',
   'planned', 'travellers', '2027-01-01', 'half', null, null, false, 10),
  ('Туры по Казахстану и Узбекистану',
   'Tours in Kazakhstan and Uzbekistan',
   'Казакстан жана Өзбекстан боюнча турлар',
   'Организаторы из соседних стран — те же правила: напрямую и с проверкой.',
   'Organizers from the neighbouring countries under the same rules: direct and checked.',
   'Коңшу өлкөлөрдүн уюштуруучулары — ошол эле эрежелер: түз жана текшерүү менен.',
   'planned', 'expansion', '2027-07-01', 'half', null, null, false, 11);
