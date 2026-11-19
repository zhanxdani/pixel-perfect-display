-- WhatsApp in the tour and links on the organizer page (docs/whatsapp-button.md).
--
-- * organizer_profiles: instagram, tiktok (usernames), facebook, website (links)
--   and whatsapp_public — the organizer shows their WhatsApp to everyone
--   («Написать в WhatsApp» on their tours and page). Off by default: the
--   profile's contacts were private until now (shared after an accepted booking).
--   public_whatsapp is that number for everyone to read, kept by a trigger:
--   wa_digits(whatsapp) while whatsapp_public, null otherwise.
-- * tours.whatsapp: a number for this tour only (digits with the country code);
--   null — the profile's public_whatsapp.
-- * tour_daily_stats.whatsapp: clicks on the button (track_tour 'whatsapp', the
--   same anonymous daily counting as views); the organizer reads them through
--   my_tour_whatsapp_stats().

-- ---------- a WhatsApp number as wa.me wants it ----------
-- Digits only with the country code; a Kyrgyz number without it (0555 123 456,
-- 555 123 456) gets 996. null — not a phone number.
create or replace function public.wa_digits(p text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when d ~ '^0[0-9]{9}$' then '996' || substr(d, 2)
    when d ~ '^[0-9]{9}$' then '996' || d
    when d ~ '^[0-9]{10,15}$' then d
  end
  from (select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') as d) x
$$;

-- ---------- organizer_profiles: links + whatsapp_public ----------
alter table public.organizer_profiles
  add column if not exists instagram text,
  add column if not exists tiktok text,
  add column if not exists facebook text,
  add column if not exists website text,
  add column if not exists whatsapp_public boolean not null default false,
  add column if not exists public_whatsapp text;

create or replace function public.organizer_profiles_public_whatsapp()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.public_whatsapp := case when new.whatsapp_public then public.wa_digits(new.whatsapp) end;
  return new;
end
$$;
revoke all on function public.organizer_profiles_public_whatsapp() from public, anon, authenticated;
drop trigger if exists organizer_profiles_public_whatsapp on public.organizer_profiles;
create trigger organizer_profiles_public_whatsapp
  before insert or update of whatsapp, whatsapp_public, public_whatsapp on public.organizer_profiles
  for each row execute function public.organizer_profiles_public_whatsapp();

alter table public.organizer_profiles
  drop constraint if exists organizer_profiles_instagram_format,
  add constraint organizer_profiles_instagram_format
    check (instagram is null or instagram ~ '^[A-Za-z0-9._]{1,30}$'),
  drop constraint if exists organizer_profiles_tiktok_format,
  add constraint organizer_profiles_tiktok_format
    check (tiktok is null or tiktok ~ '^[A-Za-z0-9._]{2,24}$'),
  drop constraint if exists organizer_profiles_facebook_format,
  add constraint organizer_profiles_facebook_format
    check (facebook is null or (facebook ~ '^https://(www\.|m\.)?(facebook|fb)\.com/[^[:space:]]+$'
      and char_length(facebook) <= 200)),
  drop constraint if exists organizer_profiles_website_format,
  add constraint organizer_profiles_website_format
    check (website is null or (website ~ '^https?://[^[:space:]/?#]+\.[^[:space:]]+$'
      and char_length(website) <= 200));

-- Public like the name and the logo; the organizer edits them in the profile form.
grant select (instagram, tiktok, facebook, website, whatsapp_public, public_whatsapp)
  on public.organizer_profiles to anon, authenticated;
grant update (instagram, tiktok, facebook, website, whatsapp_public)
  on public.organizer_profiles to authenticated;

-- ---------- tours.whatsapp ----------
alter table public.tours
  add column if not exists whatsapp text;
alter table public.tours
  drop constraint if exists tours_whatsapp_format,
  add constraint tours_whatsapp_format check (whatsapp is null or whatsapp ~ '^[0-9]{10,15}$');

-- The organizer sets it after save_tour (the editor's «Связь»). Not a moderated
-- field: it is their own contact, like the profile's.
create or replace function public.set_tour_whatsapp(_tour_id uuid, _whatsapp text)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  _org uuid := public.my_organizer_id();
  _n text := public.wa_digits(_whatsapp);
begin
  if auth.uid() is null or _org is null then
    raise exception 'organizer_required: Нужен профиль организатора' using errcode = '42501';
  end if;
  if not public.is_active_user(auth.uid()) then
    raise exception 'account_blocked: Аккаунт заблокирован' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(_whatsapp, '')), '') is not null and _n is null then
    raise exception 'tour_invalid_whatsapp: Проверьте номер WhatsApp'
      using errcode = '22023', hint = 'invalid_whatsapp';
  end if;
  update public.tours set whatsapp = _n
  where id = _tour_id and organizer_id = _org and deleted_at is null;
  if not found then
    raise exception 'tour_not_found: Тур не найден' using errcode = '42501';
  end if;
  return _n;
end
$$;
revoke all on function public.set_tour_whatsapp(uuid, text) from public, anon;
grant execute on function public.set_tour_whatsapp(uuid, text) to authenticated;

-- ---------- clicks on «Написать в WhatsApp» ----------
alter table public.tour_daily_stats
  add column if not exists whatsapp integer not null default 0;

-- The signed-in organizer's tours: clicks over the last 30 days and in all.
create or replace function public.my_tour_whatsapp_stats()
returns table (tour_id uuid, last_30 integer, total integer)
language sql
stable
security definer
set search_path = public
as $$
  select s.tour_id,
    coalesce(sum(s.whatsapp) filter (
      where s.day > (now() at time zone 'Asia/Bishkek')::date - 30), 0)::integer,
    coalesce(sum(s.whatsapp), 0)::integer
  from public.tour_daily_stats s
  join public.tours t on t.id = s.tour_id
  where t.organizer_id = public.my_organizer_id() and s.whatsapp > 0
  group by s.tour_id
$$;
revoke all on function public.my_tour_whatsapp_stats() from public, anon;
grant execute on function public.my_tour_whatsapp_stats() to authenticated;

-- ---------- track_tour: + «whatsapp» (a click on «Написать в WhatsApp») ----------
create or replace function public.track_tour(p_tour_id uuid, p_kind text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  _day date := (now() at time zone 'Asia/Bishkek')::date;
  _headers json := nullif(current_setting('request.headers', true), '')::json;
  _ip text;
  _agent text;
  _salt text;
  _visitor text;
  _n integer;
begin
  if p_kind is null or p_kind not in ('view', 'click', 'whatsapp') or p_tour_id is null then
    return;
  end if;
  if not public.tour_is_visible(p_tour_id) then
    return;
  end if;
  -- The organizer's own visits do not count.
  if auth.uid() is not null and exists (
    select 1 from public.tours t join public.organizer_profiles o on o.id = t.organizer_id
    where t.id = p_tour_id and o.user_id = auth.uid()
  ) then
    return;
  end if;

  select s.salt into _salt from public.tour_stat_salts s where s.day = _day;
  if _salt is null then
    insert into public.tour_stat_salts (day, salt)
    values (_day, gen_random_uuid()::text || gen_random_uuid()::text)
    on conflict (day) do nothing;
    select s.salt into _salt from public.tour_stat_salts s where s.day = _day;
    -- A new day: who was counted before yesterday is not needed any more.
    delete from public.tour_stat_hits where day < _day - 1;
    delete from public.tour_stat_salts where day < _day - 1;
  end if;

  _ip := btrim(coalesce(
    _headers ->> 'cf-connecting-ip',
    _headers ->> 'x-real-ip',
    split_part(coalesce(_headers ->> 'x-forwarded-for', ''), ',', 1),
    ''
  ));
  _agent := left(coalesce(_headers ->> 'user-agent', ''), 300);
  _visitor := encode(sha256(convert_to(_salt || '|' || _ip || '|' || _agent, 'UTF8')), 'hex');

  select count(*) into _n from public.tour_stat_hits h where h.day = _day and h.visitor = _visitor;
  if _n >= 300 then
    return;
  end if;

  insert into public.tour_stat_hits (day, visitor, tour_id, kind)
  values (_day, _visitor, p_tour_id, p_kind)
  on conflict do nothing;
  if not found then
    return;
  end if;

  insert into public.tour_daily_stats (tour_id, day, views, clicks, whatsapp)
  values (p_tour_id, _day, (p_kind = 'view')::int, (p_kind = 'click')::int,
    (p_kind = 'whatsapp')::int)
  on conflict (tour_id, day) do update
    set views = public.tour_daily_stats.views + excluded.views,
        clicks = public.tour_daily_stats.clicks + excluded.clicks,
        whatsapp = public.tour_daily_stats.whatsapp + excluded.whatsapp;
end
$$;
revoke all on function public.track_tour(uuid, text) from public;
grant execute on function public.track_tour(uuid, text) to anon, authenticated;

-- ---------- get_tour_page: + tour.whatsapp ----------
CREATE OR REPLACE FUNCTION public.get_tour_page(p_slug text, p_lang text DEFAULT 'ru'::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
        or public.is_moderator()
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
      -- «Написать в WhatsApp»: the tour's own number, else the profile's when
      -- the organizer shows it (public_whatsapp); null — no button.
      'whatsapp', coalesce(t.whatsapp, (select o.public_whatsapp from org o)),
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
    -- A trip abroad: route, activities, package (docs/world-tours.md); null otherwise.
    'world', public.world_tour_json(t.id, lang.code),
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
$function$;

revoke all on function public.get_tour_page(text, text) from public;
grant execute on function public.get_tour_page(text, text) to anon, authenticated;

-- ---------- get_organizer_page: + links and whatsapp ----------
-- Contacts for a booking stay in my_booking_organizer_contacts(); here only what
-- the organizer chose to show everyone: links and the WhatsApp button.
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
      'created_at', o.created_at,
      'instagram', o.instagram,
      'tiktok', o.tiktok,
      'facebook', o.facebook,
      'website', o.website,
      'whatsapp', o.public_whatsapp),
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
