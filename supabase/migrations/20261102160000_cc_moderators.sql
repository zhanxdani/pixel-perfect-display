-- Модераторы (docs/moderators.md).
--
-- Роль, которую админ выдаёт в /admin/users: profiles.is_moderator. Модератор
-- модерирует туры, отзывы и жалобы, работы, комментарии и жалобы конкурсов,
-- блокирует обычных пользователей. Всё остальное в админке — только
-- администратору. Права проверяет база: функции из таблицы прав ниже
-- пересозданы из своих последних определений (файл указан у каждой) с одной
-- заменой — assert_admin() → assert_moderator(); тела не менялись.
--
--   is_moderator()           — активный аккаунт с is_moderator или is_admin
--   assert_moderator()       — uid вызывающего или moderator_only
--   admin_set_moderator()    — выдать / снять роль (только админ)
--   moderator_queue_counts() — очереди для бейджей и обзора модератора
--
-- Сами проверки is_admin() / assert_admin() / contest_is_admin() не трогаем:
-- для чтения модератором добавлены отдельные политики только на select.

-- ---------- колонка ----------
alter table public.profiles add column is_moderator boolean not null default false;
-- Клиент читает её вместе с профилем (право select на таблицу), а менять не
-- может: право update у authenticated есть только на name, avatar_url,
-- phone и preferred_language — как и с is_admin.
create index profiles_is_moderator_idx on public.profiles (id) where is_moderator;

-- ---------- помощники ----------
-- Как is_admin() (supabase/migrations/20260929215259_….sql): заблокированный
-- аккаунт — не модератор. Администратор — всегда модератор.
create or replace function public.is_moderator()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and (p.is_moderator or p.is_admin) and p.status = 'active'
  )
$$;
revoke all on function public.is_moderator() from public, anon;
grant execute on function public.is_moderator() to authenticated;

create or replace function public.assert_moderator()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_moderator() then
    raise exception 'moderator_only: Только для модератора или администратора' using errcode = '42501', hint = 'forbidden';
  end if;
  return auth.uid();
end
$$;
revoke all on function public.assert_moderator() from public, anon, authenticated;

-- ---------- админ: выдать или снять роль ----------
-- По образцу admin_set_admin (drizzle/migrations/0004_cc_i18n_error_codes.sql).
create or replace function public.admin_set_moderator(user_id uuid, value boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _admin uuid := public.assert_admin();
  _old boolean;
begin
  if admin_set_moderator.value is null then
    raise exception 'admin_value_required: Не указано значение' using errcode = '22023', hint = 'invalid_value';
  end if;

  select p.is_moderator into _old from public.profiles p where p.id = admin_set_moderator.user_id for update;
  if not found then
    raise exception 'user_not_found: Пользователь не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _old = admin_set_moderator.value then
    return;
  end if;

  update public.profiles p set is_moderator = admin_set_moderator.value where p.id = admin_set_moderator.user_id;

  perform public.log_admin_action('user.moderator', 'user', admin_set_moderator.user_id,
    jsonb_build_object('is_moderator', _old), jsonb_build_object('is_moderator', admin_set_moderator.value));
end
$$;
revoke all on function public.admin_set_moderator(uuid, boolean) from public, anon;
grant execute on function public.admin_set_moderator(uuid, boolean) to authenticated;

-- ---------- очереди модератора ----------
-- Те же определения, что в admin_overview_stats() и admin_list_contests():
-- цифры совпадают с теми, что видит админ.
create or replace function public.moderator_queue_counts()
returns table (
  pending_tours bigint,
  edited_tours bigint,
  reports_new bigint,
  contest_entries_pending bigint,
  contest_comments_pending bigint,
  contest_reports_new bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_moderator();
  return query
  select
    (select count(*) from public.tours t where t.status = 'pending_review' and t.deleted_at is null),
    (select count(*) from public.tours t
      where t.status = 'pending_review' and t.edited_after_review and t.deleted_at is null),
    (select count(*) from public.review_reports rr where rr.status = 'new'),
    (select count(*) from public.contest_entries x where x.status = 'pending'),
    (select count(*) from public.contest_comments x where x.status = 'pending'),
    (select count(*) from public.contest_reports x where x.status = 'new');
end
$$;
revoke all on function public.moderator_queue_counts() from public, anon;
grant execute on function public.moderator_queue_counts() to authenticated;

-- ============================================================
-- Туры
-- ============================================================

-- admin_list_tours — из supabase/migrations/20260929131814_ea3aa385-….sql:378-460.
create or replace function public.admin_list_tours(
  _status text default null,
  _region_id uuid default null,
  _organizer_id uuid default null,
  _search text default null,
  _edited_only boolean default false,
  _limit integer default 50,
  _offset integer default 0
)
returns table (
  id uuid,
  slug text,
  title text,
  status text,
  price_kgs integer,
  cover_url text,
  organizer_id uuid,
  organizer_name text,
  organizer_active boolean,
  regions text[],
  edited_after_review boolean,
  rejection_reason text,
  admin_hidden_reason text,
  submitted_at timestamptz,
  published_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  _q text := nullif(btrim(coalesce(_search, '')), '');
  _pattern text;
begin
  perform public.assert_moderator();
  if _q is not null then
    _pattern := '%' || replace(replace(replace(_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return query
  select t.id, t.slug, t.title, t.status, t.price_kgs,
    (select m.url from public.tour_media m where m.tour_id = t.id
      order by m.is_cover desc, m.sort_order limit 1),
    o.id, o.display_name, public.is_active_organizer(o.id),
    array(
      select distinct r.name_ru
      from public.tour_locations tl
      join public.locations l on l.id = tl.location_id
      join public.regions r on r.id = l.region_id
      where tl.tour_id = t.id
      order by r.name_ru
    ),
    t.edited_after_review, t.rejection_reason, t.admin_hidden_reason,
    t.submitted_at, t.published_at, t.created_at, t.updated_at, t.deleted_at,
    count(*) over ()
  from public.tours t
  join public.organizer_profiles o on o.id = t.organizer_id
  where (case
      when _status = 'deleted' then t.deleted_at is not null
      else t.deleted_at is null and (_status is null or t.status = _status)
    end)
    and (not coalesce(_edited_only, false) or t.edited_after_review)
    and (_organizer_id is null or t.organizer_id = _organizer_id)
    and (_region_id is null or exists (
      select 1 from public.tour_locations tl
      join public.locations l on l.id = tl.location_id
      where tl.tour_id = t.id and l.region_id = _region_id
    ))
    and (_pattern is null or t.title ilike _pattern or o.display_name ilike _pattern)
  order by
    case when _status = 'pending_review' then t.submitted_at end asc nulls last,
    t.created_at desc,
    t.id
  limit least(greatest(coalesce(_limit, 50), 1), 100)
  offset greatest(coalesce(_offset, 0), 0);
end
$$;
revoke all on function public.admin_list_tours(text, uuid, uuid, text, boolean, integer, integer)
  from public, anon;
grant execute on function public.admin_list_tours(text, uuid, uuid, text, boolean, integer, integer)
  to authenticated;

-- admin_publish_tour — из drizzle/migrations/0004_cc_i18n_error_codes.sql:832-876.
create or replace function public.admin_publish_tour(_tour_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _tour public.tours%rowtype;
begin
  perform public.assert_moderator();

  select * into _tour from public.tours t
  where t.id = _tour_id and t.deleted_at is null
  for update;
  if not found then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _tour.status <> 'pending_review' then
    raise exception 'tour_not_pending: Тур не ждёт модерации'
      using errcode = '42501', hint = 'transition_not_allowed';
  end if;
  if _tour.short_description is null or _tour.description is null
    or _tour.duration_hours is null or _tour.max_participants is null then
    raise exception 'tour_incomplete: Заполните обязательные поля тура' using errcode = '22023', hint = 'incomplete';
  end if;
  if not exists (select 1 from public.tour_media m where m.tour_id = _tour.id) then
    raise exception 'tour_no_photos: Добавьте хотя бы одно фото' using errcode = '22023', hint = 'no_photos';
  end if;
  if not exists (select 1 from public.tour_locations l where l.tour_id = _tour.id) then
    raise exception 'tour_no_locations: Укажите хотя бы одно место' using errcode = '22023', hint = 'no_locations';
  end if;

  update public.tours t set
    status = 'published',
    published_at = coalesce(t.published_at, now()),
    rejection_reason = null,
    admin_hidden_reason = null,
    edited_after_review = false
  where t.id = _tour.id;

  perform public.log_admin_action('tour.publish', 'tour', _tour.id,
    jsonb_build_object('status', _tour.status, 'edited_after_review', _tour.edited_after_review),
    jsonb_build_object('status', 'published'));
end
$function$;
revoke all on function public.admin_publish_tour(uuid) from public, anon;
grant execute on function public.admin_publish_tour(uuid) to authenticated;

-- admin_reject_tour — из drizzle/migrations/0004_cc_i18n_error_codes.sql:878-917.
create or replace function public.admin_reject_tour(_tour_id uuid, _reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _tour public.tours%rowtype;
  _reason_clean text := nullif(btrim(coalesce(_reason, '')), '');
begin
  perform public.assert_moderator();
  if _reason_clean is null then
    raise exception 'admin_reason_required: Укажите причину' using errcode = '22023', hint = 'reason_required';
  end if;
  if char_length(_reason_clean) > 500 then
    raise exception 'admin_reason_too_long: Причина слишком длинная' using errcode = '22023', hint = 'reason_too_long';
  end if;

  select * into _tour from public.tours t
  where t.id = _tour_id and t.deleted_at is null
  for update;
  if not found then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _tour.status <> 'pending_review' then
    raise exception 'tour_not_pending: Тур не ждёт модерации'
      using errcode = '42501', hint = 'transition_not_allowed';
  end if;

  update public.tours t set
    status = 'rejected',
    rejection_reason = _reason_clean,
    admin_hidden_reason = null
  where t.id = _tour.id;

  perform public.log_admin_action('tour.reject', 'tour', _tour.id,
    jsonb_build_object('status', _tour.status),
    jsonb_build_object('status', 'rejected', 'reason', _reason_clean));
end
$function$;
revoke all on function public.admin_reject_tour(uuid, text) from public, anon;
grant execute on function public.admin_reject_tour(uuid, text) to authenticated;

-- admin_mark_tour_reviewed — из drizzle/migrations/0001_cc_i18n.sql:546-569.
create or replace function public.admin_mark_tour_reviewed(_tour_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _tour public.tours%rowtype;
begin
  perform public.assert_moderator();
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

-- admin_set_tour_hidden — из drizzle/migrations/0004_cc_i18n_error_codes.sql:1113-1165.
create or replace function public.admin_set_tour_hidden(_tour_id uuid, _hidden boolean, _reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _tour public.tours%rowtype;
  _reason_clean text := nullif(btrim(coalesce(_reason, '')), '');
begin
  perform public.assert_moderator();

  select * into _tour from public.tours t
  where t.id = _tour_id and t.deleted_at is null
  for update;
  if not found then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002', hint = 'not_found';
  end if;

  if coalesce(_hidden, false) then
    if _reason_clean is null then
      raise exception 'admin_reason_required: Укажите причину' using errcode = '22023', hint = 'reason_required';
    end if;
    if char_length(_reason_clean) > 500 then
      raise exception 'admin_reason_too_long: Причина слишком длинная' using errcode = '22023', hint = 'reason_too_long';
    end if;
    if _tour.status <> 'published' then
      raise exception 'tour_hide_not_allowed: Скрыть можно только опубликованный тур'
        using errcode = '42501', hint = 'transition_not_allowed';
    end if;

    update public.tours t set status = 'hidden', admin_hidden_reason = _reason_clean
    where t.id = _tour.id;

    perform public.log_admin_action('tour.hide', 'tour', _tour.id,
      jsonb_build_object('status', _tour.status),
      jsonb_build_object('status', 'hidden', 'reason', _reason_clean));
  else
    if _tour.status <> 'hidden' or _tour.admin_hidden_reason is null
      or _tour.published_at is null or _tour.edited_after_review then
      raise exception 'tour_show_not_allowed: Тур нельзя показать без модерации'
        using errcode = '42501', hint = 'transition_not_allowed';
    end if;

    update public.tours t set status = 'published', admin_hidden_reason = null
    where t.id = _tour.id;

    perform public.log_admin_action('tour.show', 'tour', _tour.id,
      jsonb_build_object('status', _tour.status, 'reason', _tour.admin_hidden_reason),
      jsonb_build_object('status', 'published'));
  end if;
end
$function$;
revoke all on function public.admin_set_tour_hidden(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_tour_hidden(uuid, boolean, text) to authenticated;

-- get_tour_page — из drizzle/migrations/0001_cc_i18n.sql:1216-1353: предпросмотр
-- неопубликованного тура теперь и для модератора (is_admin() → is_moderator()).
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

-- ============================================================
-- Отзывы и жалобы
-- ============================================================

-- admin_list_reviews — из supabase/migrations/20260929200205_ad4286d3-….sql:71-124.
create or replace function public.admin_list_reviews(
  _status text default null,
  _search text default null,
  _limit integer default 50,
  _offset integer default 0
)
returns table (
  id uuid,
  status text,
  rating integer,
  text text,
  organizer_reply text,
  created_at timestamptz,
  author_name text,
  author_email text,
  tour_id uuid,
  tour_title text,
  organizer_name text,
  reports_new bigint,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  _q text := nullif(btrim(coalesce(_search, '')), '');
  _pattern text;
begin
  perform public.assert_moderator();
  if _q is not null then
    _pattern := '%' || replace(replace(replace(_q, chr(92), chr(92) || chr(92)), '%', chr(92) || '%'),
      '_', chr(92) || '_') || '%';
  end if;

  return query
  select r.id, r.status, r.rating, r.text, r.organizer_reply, r.created_at,
    ap.name, au.email::text, t.id, t.title, o.display_name,
    (select count(*) from public.review_reports rr where rr.review_id = r.id and rr.status = 'new'),
    count(*) over ()
  from public.reviews r
  join public.tours t on t.id = r.tour_id
  join public.organizer_profiles o on o.id = r.organizer_id
  left join public.profiles ap on ap.id = r.tourist_id
  left join auth.users au on au.id = r.tourist_id
  where (_status is null or r.status = _status)
    and (_pattern is null or r.text ilike _pattern or t.title ilike _pattern or ap.name ilike _pattern)
  order by r.created_at desc, r.id
  limit least(greatest(coalesce(_limit, 50), 1), 100)
  offset greatest(coalesce(_offset, 0), 0);
end
$$;
revoke all on function public.admin_list_reviews(text, text, integer, integer) from public, anon;
grant execute on function public.admin_list_reviews(text, text, integer, integer) to authenticated;

-- admin_list_review_reports — из supabase/migrations/20260929195723_23cd38be-….sql:146-194.
create or replace function public.admin_list_review_reports(
  _status text default null,
  _limit integer default 50,
  _offset integer default 0
)
returns table (
  id uuid,
  status text,
  reason text,
  comment text,
  created_at timestamptz,
  reporter_name text,
  reporter_email text,
  review_id uuid,
  review_status text,
  review_rating integer,
  review_text text,
  review_created_at timestamptz,
  author_name text,
  tour_id uuid,
  tour_title text,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  perform public.assert_moderator();
  return query
  select rr.id, rr.status, rr.reason, rr.comment, rr.created_at,
    rp.name, ru.email::text,
    r.id, r.status, r.rating, r.text, r.created_at,
    ap.name, t.id, t.title,
    count(*) over ()
  from public.review_reports rr
  join public.reviews r on r.id = rr.review_id
  join public.tours t on t.id = r.tour_id
  left join public.profiles rp on rp.id = rr.reporter_id
  left join auth.users ru on ru.id = rr.reporter_id
  left join public.profiles ap on ap.id = r.tourist_id
  where (_status is null or rr.status = _status)
  order by (rr.status = 'new') desc, rr.created_at desc, rr.id
  limit least(greatest(coalesce(_limit, 50), 1), 100)
  offset greatest(coalesce(_offset, 0), 0);
end
$$;
revoke all on function public.admin_list_review_reports(text, integer, integer) from public, anon;
grant execute on function public.admin_list_review_reports(text, integer, integer) to authenticated;

-- admin_set_review_hidden — из drizzle/migrations/0004_cc_i18n_error_codes.sql:1075-1111.
create or replace function public.admin_set_review_hidden(_review_id uuid, _hidden boolean, _comment text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _r public.reviews%rowtype;
  _comment_clean text := nullif(btrim(coalesce(_comment, '')), '');
  _new text := case when coalesce(_hidden, false) then 'hidden' else 'published' end;
begin
  perform public.assert_moderator();
  if char_length(coalesce(_comment_clean, '')) > 500 then
    raise exception 'admin_comment_too_long: Комментарий слишком длинный' using errcode = '22023', hint = 'reason_too_long';
  end if;

  select * into _r from public.reviews r where r.id = _review_id for update;
  if not found then
    raise exception 'review_not_found: Отзыв не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _r.status = _new then
    raise exception 'review_same_status: У отзыва уже этот статус' using errcode = '42501', hint = 'transition_not_allowed';
  end if;

  update public.reviews r set status = _new where r.id = _r.id;
  if _new = 'hidden' then
    update public.review_reports rr set status = 'resolved'
    where rr.review_id = _r.id and rr.status = 'new';
  end if;

  perform public.log_admin_action(
    case when _new = 'hidden' then 'review.hide' else 'review.show' end,
    'review', _r.id,
    jsonb_build_object('status', _r.status),
    jsonb_strip_nulls(jsonb_build_object('status', _new, 'comment', _comment_clean)));
end
$function$;
revoke all on function public.admin_set_review_hidden(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_review_hidden(uuid, boolean, text) to authenticated;

-- admin_dismiss_report — из drizzle/migrations/0004_cc_i18n_error_codes.sql:806-830.
create or replace function public.admin_dismiss_report(_report_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _rr public.review_reports%rowtype;
begin
  perform public.assert_moderator();
  select * into _rr from public.review_reports rr where rr.id = _report_id for update;
  if not found then
    raise exception 'report_not_found: Жалоба не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _rr.status <> 'new' then
    raise exception 'report_already_handled: Жалоба уже рассмотрена' using errcode = '42501', hint = 'transition_not_allowed';
  end if;

  update public.review_reports rr set status = 'dismissed' where rr.id = _rr.id;

  perform public.log_admin_action('report.dismiss', 'report', _rr.id,
    jsonb_build_object('status', _rr.status, 'review_id', _rr.review_id, 'reason', _rr.reason),
    jsonb_build_object('status', 'dismissed'));
end
$function$;
revoke all on function public.admin_dismiss_report(uuid) from public, anon;
grant execute on function public.admin_dismiss_report(uuid) to authenticated;

-- ============================================================
-- Конкурсы
-- ============================================================

-- admin_list_contests — из drizzle/migrations/0008_cc_contests_admin_emails.sql:62-94.
create or replace function public.admin_list_contests()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_moderator();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'slug', c.slug, 'status', c.status, 'title', c.title, 'cover_url', c.cover_url,
      'announced_at', c.announced_at, 'entries_open_at', c.entries_open_at,
      'entries_close_at', c.entries_close_at, 'voting_open_at', c.voting_open_at,
      'voting_close_at', c.voting_close_at, 'results_due_at', c.results_due_at,
      'results_published_at', c.results_published_at, 'is_demo', c.is_demo, 'created_at', c.created_at,
      'entries_count', e.approved, 'pending_count', e.pending, 'entries_total', e.total,
      'votes_count', v.n, 'reports_new', r.n, 'comments_pending', m.n)
      order by c.created_at desc, c.id)
    from public.contests c
    cross join lateral (
      select count(*) filter (where x.status = 'approved') as approved,
        count(*) filter (where x.status = 'pending') as pending, count(*) as total
      from public.contest_entries x where x.contest_id = c.id) e
    cross join lateral (
      select count(*) as n from public.contest_votes x where x.contest_id = c.id and not x.is_annulled) v
    cross join lateral (
      select count(*) as n from public.contest_reports x where x.contest_id = c.id and x.status = 'new') r
    cross join lateral (
      select count(*) as n from public.contest_comments x where x.contest_id = c.id and x.status = 'pending') m
  ), '[]'::jsonb);
end
$$;
revoke all on function public.admin_list_contests() from public, anon;
grant execute on function public.admin_list_contests() to authenticated;

-- admin_contest_entries — из drizzle/migrations/0008_cc_contests_admin_emails.sql:98-140.
create or replace function public.admin_contest_entries(p_contest_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_moderator();
  if not exists (select 1 from public.contests where id = p_contest_id) then
    perform public.contest_raise('contest_not_found');
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id, 'contest_id', e.contest_id, 'status', e.status, 'title', e.title, 'story', e.story,
      'photo_path', e.photo_path, 'photo_url', e.photo_url,
      'photo_width', e.photo_width, 'photo_height', e.photo_height,
      'location', case when l.id is null then null
                  else jsonb_build_object('id', l.id, 'name', l.name_ru) end,
      'instagram_post_url', e.instagram_post_url,
      'instagram_handle_snapshot', e.instagram_handle_snapshot,
      'rejection_reason', e.rejection_reason, 'is_pinned', e.is_pinned,
      'likes_count', e.likes_count,
      'annulled_votes', (select count(*) from public.contest_votes v where v.entry_id = e.id and v.is_annulled),
      'counted_comments_count', e.counted_comments_count,
      'comments_count', (select count(*) from public.contest_comments m
                         where m.entry_id = e.id and m.status = 'published'),
      'jury_score', e.jury_score, 'score', e.score, 'place', e.place,
      'is_audience_award', e.is_audience_award, 'created_at', e.created_at,
      'approved_at', e.approved_at, 'is_demo', e.is_demo,
      'author', jsonb_build_object(
        'id', e.user_id, 'name', p.name, 'email', u.email::text, 'avatar_url', p.avatar_url,
        'instagram_handle', p.instagram_handle, 'status', p.status,
        'account_created_at', u.created_at, 'contests_banned_until', p.contests_banned_until))
      order by e.created_at, e.id)
    from public.contest_entries e
    left join public.profiles p on p.id = e.user_id
    left join auth.users u on u.id = e.user_id
    left join public.locations l on l.id = e.location_id
    where e.contest_id = p_contest_id
  ), '[]'::jsonb);
end
$$;
revoke all on function public.admin_contest_entries(uuid) from public, anon;
grant execute on function public.admin_contest_entries(uuid) to authenticated;

-- admin_contest_comments — из drizzle/migrations/0008_cc_contests_admin_emails.sql:144-196.
create or replace function public.admin_contest_comments(p_contest_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_moderator();
  if not exists (select 1 from public.contests where id = p_contest_id) then
    perform public.contest_raise('contest_not_found');
  end if;
  return jsonb_build_object(
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'target_type', r.target_type, 'target_id', r.target_id, 'reason', r.reason,
        'comment', r.comment, 'status', r.status, 'created_at', r.created_at,
        'reporter', jsonb_build_object('id', r.reporter_id, 'name', rp.name),
        'entry', case when e.id is null then null else jsonb_build_object(
          'id', e.id, 'title', e.title, 'status', e.status, 'photo_path', e.photo_path,
          'photo_url', e.photo_url, 'author_name', ep.name) end,
        'target_comment', case when m.id is null then null else jsonb_build_object(
          'id', m.id, 'text', m.text, 'status', m.status,
          'author', jsonb_build_object('id', m.user_id, 'name', mp.name)) end)
        order by (r.status = 'new') desc, r.created_at desc)
      from public.contest_reports r
      left join public.profiles rp on rp.id = r.reporter_id
      left join public.contest_comments m on r.target_type = 'comment' and m.id = r.target_id
      left join public.profiles mp on mp.id = m.user_id
      left join public.contest_entries e
        on e.id = case when r.target_type = 'entry' then r.target_id else m.entry_id end
      left join public.profiles ep on ep.id = e.user_id
      where r.contest_id = p_contest_id), '[]'::jsonb),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'entry_id', m.entry_id, 'entry_title', e.title, 'text', m.text,
        'status', m.status, 'is_counted', m.is_counted, 'created_at', m.created_at,
        'edited_at', m.edited_at,
        'author', jsonb_build_object('id', m.user_id, 'name', p.name, 'email', u.email::text),
        'reports_new', (select count(*) from public.contest_reports r
                        where r.target_type = 'comment' and r.target_id = m.id and r.status = 'new'))
        order by (m.status = 'pending') desc, m.created_at desc)
      from public.contest_comments m
      join public.contest_entries e on e.id = m.entry_id
      left join public.profiles p on p.id = m.user_id
      left join auth.users u on u.id = m.user_id
      where m.contest_id = p_contest_id
        and (m.status in ('pending', 'hidden')
             or exists (select 1 from public.contest_reports r
                        where r.target_type = 'comment' and r.target_id = m.id))), '[]'::jsonb)
  );
end
$$;
revoke all on function public.admin_contest_comments(uuid) from public, anon;
grant execute on function public.admin_contest_comments(uuid) to authenticated;

-- admin_moderate_entry — из drizzle/migrations/0007_cc_contests.sql:1735-1783.
-- Закрепление (pin / unpin) — кураторство, оно остаётся за админом.
create or replace function public.admin_moderate_entry(p_entry_id uuid, p_action text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _e public.contest_entries%rowtype;
  _reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if p_action in ('pin', 'unpin') then
    perform public.assert_admin();
  end if;
  select * into _e from public.contest_entries where id = p_entry_id for update;
  if not found then
    perform public.contest_raise('contest_entry_not_found');
  end if;
  if p_action in ('reject', 'disqualify') and _reason is null then
    perform public.contest_raise('contest_reason_required');
  end if;
  case p_action
    when 'approve' then
      if _e.status not in ('pending', 'rejected') then perform public.contest_raise('contest_invalid_action'); end if;
      update public.contest_entries set status = 'approved', rejection_reason = null,
        approved_at = coalesce(approved_at, now()) where id = _e.id;
    when 'reject' then
      if _e.status <> 'pending' then perform public.contest_raise('contest_invalid_action'); end if;
      update public.contest_entries set status = 'rejected', rejection_reason = _reason where id = _e.id;
    when 'disqualify' then
      if _e.status not in ('pending', 'approved') then perform public.contest_raise('contest_invalid_action'); end if;
      update public.contest_entries set status = 'disqualified', rejection_reason = _reason,
        is_pinned = false, place = null, is_audience_award = false where id = _e.id;
    when 'restore' then
      if _e.status not in ('rejected', 'disqualified') then perform public.contest_raise('contest_invalid_action'); end if;
      update public.contest_entries set status = 'approved', rejection_reason = null,
        approved_at = coalesce(approved_at, now()) where id = _e.id;
    when 'pin' then
      if _e.status <> 'approved' then perform public.contest_raise('contest_invalid_action'); end if;
      update public.contest_entries set is_pinned = true where id = _e.id;
    when 'unpin' then
      update public.contest_entries set is_pinned = false where id = _e.id;
    else
      perform public.contest_raise('contest_invalid_action');
  end case;
  perform public.log_admin_action('contest.entry_' || p_action, 'contest_entry', _e.id,
    jsonb_build_object('status', _e.status, 'is_pinned', _e.is_pinned),
    jsonb_build_object('status', (select status from public.contest_entries where id = _e.id),
                       'is_pinned', (select is_pinned from public.contest_entries where id = _e.id),
                       'reason', _reason));
end
$$;
revoke all on function public.admin_moderate_entry(uuid, text, text) from public, anon;
grant execute on function public.admin_moderate_entry(uuid, text, text) to authenticated;

-- admin_moderate_comment — из drizzle/migrations/0007_cc_contests.sql:1786-1818.
create or replace function public.admin_moderate_comment(p_comment_id uuid, p_action text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _m public.contest_comments%rowtype;
begin
  select * into _m from public.contest_comments where id = p_comment_id for update;
  if not found then
    perform public.contest_raise('contest_comment_not_found');
  end if;
  case p_action
    when 'approve' then
      if _m.status <> 'pending' then perform public.contest_raise('contest_invalid_action'); end if;
      update public.contest_comments set status = 'published' where id = _m.id;
    when 'hide' then
      if _m.status = 'hidden' then perform public.contest_raise('contest_invalid_action'); end if;
      update public.contest_comments set status = 'hidden' where id = _m.id;
    when 'restore' then
      if _m.status <> 'hidden' then perform public.contest_raise('contest_invalid_action'); end if;
      update public.contest_comments set status = 'published' where id = _m.id;
    when 'delete' then
      delete from public.contest_comments where id = _m.id;
    else
      perform public.contest_raise('contest_invalid_action');
  end case;
  perform public.log_admin_action('contest.comment_' || p_action, 'contest_comment', _m.id,
    to_jsonb(_m), (select to_jsonb(c) from public.contest_comments c where c.id = _m.id));
end
$$;
revoke all on function public.admin_moderate_comment(uuid, text) from public, anon;
grant execute on function public.admin_moderate_comment(uuid, text) to authenticated;

-- admin_resolve_report — из drizzle/migrations/0007_cc_contests.sql:1820-1841.
create or replace function public.admin_resolve_report(p_report_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _r public.contest_reports%rowtype;
begin
  select * into _r from public.contest_reports where id = p_report_id for update;
  if not found then
    perform public.contest_raise('contest_report_not_found');
  end if;
  if _r.status = 'resolved' then
    perform public.contest_raise('contest_invalid_action');
  end if;
  update public.contest_reports set status = 'resolved', resolved_by = _uid, resolved_at = now() where id = _r.id;
  perform public.log_admin_action('contest.report_resolve', 'contest_report', _r.id,
    jsonb_build_object('status', _r.status), jsonb_build_object('status', 'resolved'));
end
$$;
revoke all on function public.admin_resolve_report(uuid) from public, anon;
grant execute on function public.admin_resolve_report(uuid) to authenticated;

-- admin_ban_from_contests — из drizzle/migrations/0007_cc_contests.sql:2127-2150.
create or replace function public.admin_ban_from_contests(p_user_id uuid, p_until timestamptz, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _old timestamptz;
  _reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select contests_banned_until into _old from public.profiles where id = p_user_id for update;
  if not found then
    perform public.contest_raise('user_not_found');
  end if;
  if p_until is not null and _reason is null then
    perform public.contest_raise('contest_reason_required');
  end if;
  update public.profiles set contests_banned_until = p_until where id = p_user_id;
  perform public.log_admin_action('user.contests_ban', 'user', p_user_id,
    jsonb_build_object('contests_banned_until', _old),
    jsonb_build_object('contests_banned_until', p_until, 'reason', _reason));
end
$$;
revoke all on function public.admin_ban_from_contests(uuid, timestamptz, text) from public, anon;
grant execute on function public.admin_ban_from_contests(uuid, timestamptz, text) to authenticated;

-- get_entry_comments — из drizzle/migrations/0007_cc_contests.sql:1476-1516: модератор
-- видит комментарии к неодобренным работам и неопубликованные комментарии
-- (is_admin() → is_moderator() в трёх местах).
create or replace function public.get_entry_comments(
  p_entry_id uuid,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with e as (
    select e.* from public.contest_entries e
    join public.contests c on c.id = e.contest_id
    where e.id = p_entry_id
      and ((e.status = 'approved' and (c.status <> 'draft' or public.is_moderator()))
           or e.user_id is not distinct from auth.uid() or public.is_moderator())
  ),
  m as (
    select m.* from public.contest_comments m, e
    where m.entry_id = e.id
      and (m.status = 'published' or m.user_id is not distinct from auth.uid() or public.is_moderator())
  )
  select case when not exists (select 1 from e) then null else jsonb_build_object(
    'total', (select count(*) from m),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id,
        'text', x.text,
        'status', x.status,
        'created_at', x.created_at,
        'edited_at', x.edited_at,
        'author', jsonb_build_object('id', p.id, 'name', p.name, 'avatar_url', p.avatar_url),
        'is_mine', x.user_id is not distinct from auth.uid(),
        'can_edit', x.user_id is not distinct from auth.uid() and now() - x.created_at <= interval '15 minutes'
      ) order by x.created_at, x.id)
      from (select * from m order by created_at, id
            limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) x
      left join public.profiles p on p.id = x.user_id), '[]'::jsonb)
  ) end
$$;
grant execute on function public.get_entry_comments(uuid, integer, integer) to anon, authenticated;

-- delete_contest_comment — из drizzle/migrations/0007_cc_contests.sql:1046-1065: чужой
-- комментарий удаляет и модератор (is_admin() → is_moderator()).
create or replace function public.delete_contest_comment(p_comment_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _m public.contest_comments%rowtype;
begin
  select * into _m from public.contest_comments where id = p_comment_id;
  if not found or (_m.user_id <> _uid and not public.is_moderator()) then
    perform public.contest_raise('contest_comment_not_found');
  end if;
  delete from public.contest_comments where id = _m.id;
  if _m.user_id <> _uid then
    perform public.log_admin_action('contest.comment_delete', 'contest_comment', _m.id, to_jsonb(_m), null);
  end if;
end
$$;
revoke all on function public.delete_contest_comment(uuid) from public, anon;
grant execute on function public.delete_contest_comment(uuid) to authenticated;

-- ============================================================
-- Пользователи
-- ============================================================

-- admin_list_users — из supabase/migrations/20260929215259_9fb03889-….sql:789-846.
-- Новая колонка is_moderator и фильтр _role = 'moderator'; derived_role
-- (admin / organizer / tourist) не изменился. Тип результата меняется —
-- функция пересоздаётся через drop. Ни одна функция и ни один вид от неё не
-- зависят; типы интерфейса Lovable перегенерирует.
drop function public.admin_list_users(text, text, text, integer, integer);
create function public.admin_list_users(
  _search text default null,
  _role text default null,
  _status text default null,
  _limit integer default 50,
  _offset integer default 0
)
returns table (
  id uuid,
  email text,
  name text,
  role text,
  status text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  email_confirmed boolean,
  organizer_id uuid,
  organizer_name text,
  is_moderator boolean,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  _q text := nullif(btrim(coalesce(_search, '')), '');
  _pattern text;
begin
  perform public.assert_moderator();
  if _q is not null then
    _pattern := '%' || replace(replace(replace(_q, chr(92), chr(92) || chr(92)), '%', chr(92) || '%'),
      '_', chr(92) || '_') || '%';
  end if;

  return query
  select x.id, x.email, x.name, x.derived_role, x.status, x.created_at, x.last_sign_in_at,
    x.email_confirmed, x.organizer_id, x.organizer_name, x.is_moderator,
    count(*) over ()
  from (
    select p.id, u.email::text as email, p.name, p.status, p.created_at, u.last_sign_in_at,
      u.email_confirmed_at is not null as email_confirmed, o.id as organizer_id,
      o.display_name as organizer_name, p.is_moderator,
      case when p.is_admin then 'admin' when o.id is not null then 'organizer' else 'tourist' end
        as derived_role
    from public.profiles p
    left join auth.users u on u.id = p.id
    left join public.organizer_profiles o on o.user_id = p.id
    where (_pattern is null or p.name ilike _pattern or u.email ilike _pattern)
      and (_status is null or p.status = _status)
  ) x
  where (_role is null or (case when _role = 'moderator' then x.is_moderator else x.derived_role = _role end))
  order by x.created_at desc, x.id
  limit least(greatest(coalesce(_limit, 50), 1), 100)
  offset greatest(coalesce(_offset, 0), 0);
end
$$;
revoke all on function public.admin_list_users(text, text, text, integer, integer) from public, anon;
grant execute on function public.admin_list_users(text, text, text, integer, integer) to authenticated;

-- admin_set_user_status — из drizzle/migrations/0004_cc_i18n_error_codes.sql:1167-1216.
-- Модератор (не админ) блокирует только обычных пользователей и всегда с причиной.
create or replace function public.admin_set_user_status(_user_id uuid, _status text, _reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _admin uuid := public.assert_moderator();
  _reason_clean text := nullif(btrim(coalesce(_reason, '')), '');
  _old text;
begin
  if _status is null or _status not in ('active', 'blocked') then
    raise exception 'admin_invalid_status: Недопустимый статус' using errcode = '22023', hint = 'invalid_status';
  end if;
  if _user_id = _admin then
    raise exception 'admin_self_status: Нельзя менять статус собственного аккаунта' using errcode = '42501', hint = 'self';
  end if;
  if char_length(coalesce(_reason_clean, '')) > 500 then
    raise exception 'admin_reason_too_long: Причина слишком длинная' using errcode = '22023', hint = 'reason_too_long';
  end if;
  if not public.is_admin() then
    if exists (select 1 from public.profiles p where p.id = _user_id and (p.is_admin or p.is_moderator)) then
      raise exception 'moderator_target_forbidden: Модератор не может менять статус администратора или модератора'
        using errcode = '42501', hint = 'forbidden';
    end if;
    if _reason_clean is null then
      raise exception 'admin_reason_required: Укажите причину' using errcode = '22023', hint = 'reason_required';
    end if;
  end if;

  select p.status into _old from public.profiles p where p.id = _user_id for update;
  if not found then
    raise exception 'user_not_found: Пользователь не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _old = _status then
    return;
  end if;

  update public.profiles p set status = _status where p.id = _user_id;

  -- Also refuse sign-in and token refresh at the auth level. Best effort: the
  -- profile status above is what the rest of the schema checks.
  begin
    update auth.users u
    set banned_until = case when _status = 'blocked' then now() + interval '100 years' end
    where u.id = _user_id;
  exception when insufficient_privilege or undefined_column then
    null;
  end;

  perform public.log_admin_action(
    case when _status = 'blocked' then 'user.block' else 'user.unblock' end,
    'user',
    _user_id,
    jsonb_build_object('status', _old),
    jsonb_strip_nulls(jsonb_build_object('status', _status, 'reason', _reason_clean))
  );
end
$function$;
revoke all on function public.admin_set_user_status(uuid, text, text) from public, anon;
grant execute on function public.admin_set_user_status(uuid, text, text) to authenticated;

-- ============================================================
-- Журнал: кто действовал
-- ============================================================

-- admin_audit_admins — из supabase/migrations/20260929195723_23cd38be-….sql:595-613.
-- Все, у кого есть записи в журнале, плюс нынешние админы и модераторы;
-- флаги для подписи «модератор». Тип результата меняется — через drop.
drop function public.admin_audit_admins();
create function public.admin_audit_admins()
returns table (id uuid, name text, email text, is_admin boolean, is_moderator boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  perform public.assert_admin();
  return query
  select p.id, p.name, u.email::text, p.is_admin, p.is_moderator
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.is_admin or p.is_moderator
     or exists (select 1 from public.admin_audit_log l where l.admin_id = p.id)
  order by 2, 3;
end
$$;
revoke all on function public.admin_audit_admins() from public, anon;
grant execute on function public.admin_audit_admins() to authenticated;

-- ============================================================
-- RLS: чтение модератором
-- ============================================================
-- Отдельные политики только на select; политики с записью («… admin all» у
-- переводов) и политики журнала, писем конкурсов, медиа сайта, hero,
-- партнёров, «О нас» и eSIM не расширяются. contest_is_admin() не
-- переопределяется.

-- Туры любого статуса (модерация, скрытие, карточка тура в админке); фото,
-- дни и места тура следуют за политиками tours.
create policy "tours moderator read" on public.tours for select to authenticated
  using ((select public.is_moderator()));
-- Организатор тура в карточке.
create policy "organizers moderator read" on public.organizer_profiles for select to authenticated
  using ((select public.is_moderator()));
-- Переводы тура, дней и организатора (английская версия в карточке).
create policy "tour_translations moderator read" on public.tour_translations for select to authenticated
  using ((select public.is_moderator()));
create policy "tour_day_translations moderator read" on public.tour_day_translations for select to authenticated
  using ((select public.is_moderator()));
create policy "organizer_translations moderator read" on public.organizer_translations for select to authenticated
  using ((select public.is_moderator()));
-- Конкурсы: черновики, работы любого статуса, комментарии и жалобы.
create policy "contests moderator read" on public.contests for select to authenticated
  using ((select public.is_moderator()));
create policy "contest entries moderator read" on public.contest_entries for select to authenticated
  using ((select public.is_moderator()));
create policy "contest comments moderator read" on public.contest_comments for select to authenticated
  using ((select public.is_moderator()));
create policy "contest reports moderator read" on public.contest_reports for select to authenticated
  using ((select public.is_moderator()));
-- Файлы туров и работ конкурсов лежат в публичных бакетах и открываются по
-- публичной ссылке: политик на storage.objects не нужно.
