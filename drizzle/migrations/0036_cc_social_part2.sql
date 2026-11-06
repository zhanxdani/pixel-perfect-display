
-- ---------- 5) профиль путешественника ----------

-- «Пройденные»: состоявшиеся заявки человека и поездки вместе, где он был
-- участником (не собирающим: у того это его заявка). Только месяц и год.
create or replace function public._tp_completed(
  _owner uuid, _viewer uuid, _self boolean, _lang text, _offset integer, _limit integer
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  with items as (
    select 'booking'::text as src, b.id as ref_id, b.tour_id, b.desired_date as d
    from public.bookings b
    where b.tourist_id = _owner and b.status = 'completed'
      -- «Дополнение к группе» — та же поездка, что и её главная заявка.
      and (b.group_trip_id is null or exists (
        select 1 from public.group_trips g where g.id = b.group_trip_id and g.booking_id = b.id))
    union all
    select 'trip', g.id, g.tour_id, g.desired_date
    from public.group_trips g
    join public.group_trip_members m on m.trip_id = g.id and m.user_id = _owner and m.status = 'joined'
    where g.status = 'completed' and g.host_id <> _owner and public._member_went(g.id, _owner)
  ),
  shown as (
    select i.*, public._item_visibility(_owner, 'completed', i.ref_id) as v,
      (select x.visibility from public.profile_item_visibility x
       where x.user_id = _owner and x.kind = 'completed' and x.ref_id = i.ref_id) as override
    from items i
    where public.tour_is_visible(i.tour_id)
  ),
  allowed as (
    select s.* from shown s where _self or public.can_see(_viewer, _owner, s.v)
  )
  select jsonb_build_object(
    'total', (select count(*) from allowed a where a.v <> 'hidden'),
    'regions', (select count(distinct l.region_id) from allowed a
      join public.tour_locations tl on tl.tour_id = a.tour_id
      join public.locations l on l.id = tl.location_id
      where a.v <> 'hidden'),
    'items', coalesce((
      select jsonb_agg(x.j order by x.d desc, x.ref_id)
      from (
        select a.d, a.ref_id, jsonb_build_object(
            'src', a.src,
            'ref_id', a.ref_id,
            'tour', public._social_tour(a.tour_id, _lang),
            'month', to_char(a.d, 'YYYY-MM'),
            'reviewed', exists (select 1 from public.reviews r
              where r.tourist_id = _owner and r.tour_id = a.tour_id and r.status = 'published'))
          || case when _self then jsonb_build_object('visibility', a.v, 'override', a.override, 'hidden', a.v = 'hidden')
             else '{}'::jsonb end as j
        from allowed a
        order by a.d desc, a.ref_id
        offset greatest(_offset, 0) limit greatest(_limit, 0)
      ) x), '[]'::jsonb),
    'more', (select count(*) from allowed) > greatest(_offset, 0) + greatest(_limit, 0))
$function$;

-- «Скоро еду»: заявки new / accepted с датой с сегодняшнего дня (Бишкек) и
-- открытые поездки вместе, где человек «в деле». День — только друзьям.
create or replace function public._tp_upcoming(
  _owner uuid, _viewer uuid, _self boolean, _lang text, _offset integer, _limit integer
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  with today as (select public._bishkek_today() as d),
  items as (
    select 'booking'::text as src, b.id as ref_id, b.tour_id, b.desired_date as d, b.status as st, null::uuid as host_id,
      null::integer as seats, b.participants_count as people
    from public.bookings b, today
    where b.tourist_id = _owner and b.status in ('new', 'accepted') and b.desired_date >= today.d
      and b.group_trip_id is null
      and not exists (
        select 1 from public.group_trips g
        join public.group_trip_members m on m.trip_id = g.id and m.user_id = _owner and m.status = 'joined'
        where g.booking_id = b.id and g.status in ('gathering', 'requested', 'accepted'))
    union all
    select 'trip', g.id, g.tour_id, g.desired_date, g.status, g.host_id, g.seats, null::integer
    from public.group_trips g
    join public.group_trip_members m on m.trip_id = g.id and m.user_id = _owner and m.status = 'joined'
    cross join today
    where g.status in ('gathering', 'requested', 'accepted') and g.desired_date >= today.d
      and public.is_active_user(g.host_id)
  ),
  shown as (
    select i.*, public._item_visibility(_owner, 'upcoming', i.ref_id) as v,
      (select x.visibility from public.profile_item_visibility x
       where x.user_id = _owner and x.kind = 'upcoming' and x.ref_id = i.ref_id) as override
    from items i
    where public.tour_is_visible(i.tour_id)
  ),
  allowed as (
    select s.* from shown s where _self or public.can_see(_viewer, _owner, s.v)
  ),
  rel as (select _self or public._are_friends(_viewer, _owner) as close)
  select jsonb_build_object(
    'total', (select count(*) from allowed a where a.v <> 'hidden'),
    'items', coalesce((
      select jsonb_agg(x.j order by x.d, x.ref_id)
      from (
        select a.d, a.ref_id, jsonb_build_object(
            'src', a.src,
            'ref_id', a.ref_id,
            'tour', public._social_tour(a.tour_id, _lang),
            'month', to_char(a.d, 'YYYY-MM'),
            'date', case when rel.close then a.d end,
            'status', a.st,
            'trip', case when a.src = 'trip' then jsonb_build_object(
              'id', a.ref_id,
              'seats', a.seats,
              'taken', public._trip_taken(a.ref_id),
              'is_host', a.host_id = _owner,
              'host', case when acc.blocked then null
                when acc.has_full then public._person(a.host_id)
                else jsonb_build_object('first_name', public._person(a.host_id) ->> 'first_name',
                  'avatar_url', public._person(a.host_id) -> 'avatar_url') end,
              'viewer_status', (select m.status from public.group_trip_members m
                where m.trip_id = a.ref_id and m.user_id = _viewer),
              'code', case when acc.has_full and not acc.blocked
                then (select g.code from public.group_trips g where g.id = a.ref_id) end) end)
          || case when _self then jsonb_build_object('visibility', a.v, 'override', a.override, 'hidden', a.v = 'hidden',
               'people', a.people)
             else '{}'::jsonb end as j
        from allowed a
        cross join rel
        cross join lateral (
          select _viewer is not null and a.host_id is not null and public._blocked_pair(_viewer, a.host_id) as blocked,
            _self or (_viewer is not null and a.host_id is not null and (
              exists (select 1 from public.group_trip_members m where m.trip_id = a.ref_id and m.user_id = _viewer
                and m.status in ('joined', 'invited'))
              or public._are_friends(_viewer, a.host_id))) as has_full) acc
        order by a.d, a.ref_id
        offset greatest(_offset, 0) limit greatest(_limit, 0)
      ) x), '[]'::jsonb),
    'more', (select count(*) from allowed) > greatest(_offset, 0) + greatest(_limit, 0))
$function$;

-- Открытая поездка, которую человек собирает на тур (для «Присоединиться» /
-- «Позвать в поездку»).
create or replace function public._open_hosted_trip(_host uuid, _tour uuid)
returns public.group_trips
language sql
stable
security definer
set search_path = public
as $function$
  select g.* from public.group_trips g
  where g.host_id = _host and g.tour_id = _tour
    and g.status in ('gathering', 'requested', 'accepted') and g.desired_date >= public._bishkek_today()
  order by g.created_at desc
  limit 1
$function$;

-- «Хочу поехать»: туры с 👍 человека, которые сейчас на сайте, новые 👍 первыми.
-- Зрителю — его друзья, которые тоже хотят (если их 👍 видны ему).
create or replace function public._tp_wishlist(
  _owner uuid, _viewer uuid, _self boolean, _lang text, _offset integer, _limit integer
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  with likes as (
    select l.tour_id, l.created_at from public.tour_likes l
    where l.user_id = _owner and public.tour_is_visible(l.tour_id)
  ),
  vf as (
    select fid from public._friend_ids(_viewer) fid
    where _viewer is not null and fid <> _owner and not public._blocked_pair(_viewer, fid)
      and public.can_see(_viewer, fid, public._section_visibility(fid, 'wishlist'))
  ),
  page as (
    select * from likes order by created_at desc, tour_id offset greatest(_offset, 0) limit greatest(_limit, 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from likes),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
          'tour', public._social_tour(p.tour_id, _lang),
          'friends', coalesce((
            select jsonb_agg(public._person(f.user_id) order by f.created_at desc)
            from (select l2.user_id, l2.created_at from public.tour_likes l2
              where l2.tour_id = p.tour_id and l2.user_id in (select fid from vf)
              order by l2.created_at desc limit 3) f), '[]'::jsonb),
          'friends_total', (select count(*) from public.tour_likes l2
            where l2.tour_id = p.tour_id and l2.user_id in (select fid from vf)),
          'go_with', _viewer is not null and not _self and exists (select 1 from public.wish_intents w
            where w.user_id = _viewer and w.owner_id = _owner and w.tour_id = p.tour_id),
          'going_with', case when _self then coalesce((
            select jsonb_agg(public._person(w.user_id) order by w.created_at desc)
            from public.wish_intents w
            where w.owner_id = _owner and w.tour_id = p.tour_id
              and w.user_id in (select fid from public._friend_ids(_owner) fid)), '[]'::jsonb) end,
          'owner_trip', case when _self or public._are_friends(_viewer, _owner) then (
            select jsonb_build_object('id', g.id, 'code', g.code, 'status', g.status, 'seats', g.seats,
              'taken', public._trip_taken(g.id),
              'viewer_status', (select m.status from public.group_trip_members m where m.trip_id = g.id and m.user_id = _viewer))
            from public._open_hosted_trip(_owner, p.tour_id) g
            where g.id is not null
              and (_self or public.can_see(_viewer, _owner, public._item_visibility(_owner, 'upcoming', g.id)))) end,
          'my_trip', case when _viewer is not null and not _self then (
            select jsonb_build_object('id', g.id, 'code', g.code, 'status', g.status,
              'owner_status', (select m.status from public.group_trip_members m where m.trip_id = g.id and m.user_id = _owner))
            from public._open_hosted_trip(_viewer, p.tour_id) g where g.id is not null) end)
        order by p.created_at desc, p.tour_id)
      from page p), '[]'::jsonb),
    'more', (select count(*) from likes) > greatest(_offset, 0) + greatest(_limit, 0))
$function$;

create or replace function public._tp_reviews(_owner uuid, _lang text, _offset integer, _limit integer)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  with rows as (
    select r.* from public.reviews r
    where r.tourist_id = _owner and r.status = 'published' and public.tour_is_visible(r.tour_id)
  )
  select jsonb_build_object(
    'total', (select count(*) from rows),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', x.id, 'tour', public._social_tour(x.tour_id, _lang), 'rating', x.rating,
          'text', x.text, 'language', x.language, 'created_at', x.created_at)
        order by x.created_at desc, x.id)
      from (select * from rows order by created_at desc, id offset greatest(_offset, 0) limit greatest(_limit, 0)) x
    ), '[]'::jsonb),
    'more', (select count(*) from rows) > greatest(_offset, 0) + greatest(_limit, 0))
$function$;

create or replace function public._tp_friends(_owner uuid, _viewer uuid, _offset integer, _limit integer)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  with rows as (
    select fid, lower(coalesce(p.name, p.username)) as sort
    from public._friend_ids(_owner) fid
    join public.profiles p on p.id = fid
    where p.username is not null and (_viewer is null or not public._blocked_pair(_viewer, fid))
  )
  select jsonb_build_object(
    'total', (select count(*) from rows),
    'items', coalesce((
      select jsonb_agg(public._person(x.fid) || jsonb_build_object('relation', public._relation(_viewer, x.fid))
        order by x.sort, x.fid)
      from (select * from rows order by sort, fid offset greatest(_offset, 0) limit greatest(_limit, 0)) x
    ), '[]'::jsonb),
    'more', (select count(*) from rows) > greatest(_offset, 0) + greatest(_limit, 0))
$function$;

-- Профиль по нику: человек (без контактов), отношение зрителя, счётчики и те
-- разделы, которые зрителю можно видеть. Неизвестный, неактивный и
-- заблокированный в любую сторону — одинаковое not_found. Владелец видит всё,
-- с настройками; p_preview — как его видит не-друг.
create or replace function public.get_traveller_profile(
  p_username text,
  p_lang text default 'ru',
  p_preview boolean default false
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _viewer uuid := auth.uid();
  _p public.profiles%rowtype;
  _self boolean;
  _close boolean;
  _sections jsonb := '{}'::jsonb;
  _counters jsonb := '{}'::jsonb;
  _c jsonb;
  _since timestamptz;
begin
  if _viewer is not null and not public.is_active_user(_viewer) then
    _viewer := null;
  end if;
  select * into _p from public.profiles p
  where lower(p.username) = lower(btrim(regexp_replace(coalesce(p_username, ''), '^\s*@', '')));
  if not found or _p.status <> 'active' or (_viewer is not null and public._blocked_pair(_viewer, _p.id)) then
    raise exception 'not_found: Профиль не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  _self := _viewer is not distinct from _p.id;
  if _self and coalesce(p_preview, false) then
    _viewer := null;
    _self := false;
  end if;
  _close := _self or public._are_friends(_viewer, _p.id);

  if _self or public.can_see(_viewer, _p.id, public._section_visibility(_p.id, 'completed')) then
    _c := public._tp_completed(_p.id, _viewer, _self, p_lang, 0, 20);
    _sections := _sections || jsonb_build_object('completed', _c);
    _counters := _counters || jsonb_build_object('completed', _c -> 'total', 'regions', _c -> 'regions');
  end if;
  if _self or public.can_see(_viewer, _p.id, public._section_visibility(_p.id, 'wishlist')) then
    _c := public._tp_wishlist(_p.id, _viewer, _self, p_lang, 0, 20);
    _sections := _sections || jsonb_build_object('wishlist', _c);
  end if;
  if _self or public.can_see(_viewer, _p.id, public._section_visibility(_p.id, 'upcoming')) then
    _c := public._tp_upcoming(_p.id, _viewer, _self, p_lang, 0, 20);
    _sections := _sections || jsonb_build_object('upcoming', _c);
  end if;
  if _self or public.can_see(_viewer, _p.id, public._section_visibility(_p.id, 'reviews')) then
    _c := public._tp_reviews(_p.id, p_lang, 0, 20);
    _sections := _sections || jsonb_build_object('reviews', _c);
    _counters := _counters || jsonb_build_object('reviews', _c -> 'total');
  end if;
  if _self or public.can_see(_viewer, _p.id, public._section_visibility(_p.id, 'friends_list')) then
    _counters := _counters || jsonb_build_object('friends', (
      select count(*) from public._friend_ids(_p.id) fid
      join public.profiles p on p.id = fid
      where p.username is not null and (_viewer is null or not public._blocked_pair(_viewer, fid))));
  end if;

  if _viewer is not null and not _self then
    select f.accepted_at into _since from public.friendships f
    where f.user_low = least(_viewer, _p.id) and f.user_high = greatest(_viewer, _p.id) and f.status = 'accepted';
  end if;

  return jsonb_build_object(
    'user', public._person(_p.id) || jsonb_build_object(
      'cover', _p.cover,
      'bio', case when _close then _p.bio end,
      'city', case when _close then _p.city end),
    'self', _self,
    'preview', coalesce(p_preview, false) and auth.uid() is not distinct from _p.id,
    'relation', public._relation(_viewer, _p.id),
    'friends_since', _since,
    'mutual', case when _viewer is not null and not _self
      and public.can_see(_viewer, _p.id, public._section_visibility(_p.id, 'friends_list'))
      then public._mutual_count(_viewer, _p.id) end,
    'can_add', _viewer is not null and not _self and public._relation(_viewer, _p.id) = 'none'
      and public._may_add(_viewer, _p.id),
    'indexable', public._section_visibility(_p.id, 'completed') = 'everyone',
    -- Не другу, которому ничего не видно: откроется ли что-то в друзьях.
    'friends_see_more', not _self and not coalesce(_close, false) and exists (
      select 1 from unnest(array['completed', 'wishlist', 'upcoming', 'reviews']) k
      where public._section_visibility(_p.id, k) = 'friends'),
    'counters', _counters,
    'sections', _sections,
    'visibility', case when _self then jsonb_build_object(
      'completed', public._section_visibility(_p.id, 'completed'),
      'wishlist', public._section_visibility(_p.id, 'wishlist'),
      'upcoming', public._section_visibility(_p.id, 'upcoming'),
      'reviews', public._section_visibility(_p.id, 'reviews'),
      'friends_list', public._section_visibility(_p.id, 'friends_list')) end,
    'privacy', case when _self then public._privacy_json(_p.id) end,
    'onboarded', case when _self then _p.social_onboarded_at is not null end);
end
$function$;

-- Следующие страницы раздела (по 20): completed | wishlist | upcoming | reviews | friends.
create or replace function public.get_traveller_section(
  p_username text,
  p_section text,
  p_cursor text default null,
  p_lang text default 'ru'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _viewer uuid := public.assert_active_user();
  _p public.profiles%rowtype;
  _self boolean;
  _offset integer := 0;
  _c jsonb;
  _key text := case p_section when 'friends' then 'friends_list' else p_section end;
begin
  select * into _p from public.profiles p
  where lower(p.username) = lower(btrim(regexp_replace(coalesce(p_username, ''), '^\s*@', '')));
  if not found or _p.status <> 'active' or public._blocked_pair(_viewer, _p.id) then
    raise exception 'not_found: Профиль не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if p_section is null or p_section not in ('completed', 'wishlist', 'upcoming', 'reviews', 'friends') then
    raise exception 'not_found: Раздел не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if coalesce(p_cursor, '') ~ '^\d{1,6}$' then
    _offset := p_cursor::integer;
  end if;
  _self := _viewer = _p.id;
  if not (_self or public.can_see(_viewer, _p.id, public._section_visibility(_p.id, _key))) then
    return jsonb_build_object('items', '[]'::jsonb, 'next', null, 'visible', false);
  end if;
  _c := case p_section
    when 'completed' then public._tp_completed(_p.id, _viewer, _self, p_lang, _offset, 20)
    when 'wishlist' then public._tp_wishlist(_p.id, _viewer, _self, p_lang, _offset, 20)
    when 'upcoming' then public._tp_upcoming(_p.id, _viewer, _self, p_lang, _offset, 20)
    when 'reviews' then public._tp_reviews(_p.id, p_lang, _offset, 20)
    else public._tp_friends(_p.id, _viewer, _offset, 20)
  end;
  return jsonb_build_object(
    'items', _c -> 'items',
    'next', case when (_c ->> 'more')::boolean then (_offset + 20)::text end,
    'visible', true);
end
$function$;

-- «Пожаловаться» на профиль.
create or replace function public.report_profile(p_username text, p_reason text, p_comment text default null)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _target uuid;
  _comment text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  select p.id into _target from public.profiles p
  where lower(p.username) = lower(btrim(regexp_replace(coalesce(p_username, ''), '^\s*@', '')))
    and p.status = 'active';
  if _target is null or _target = _uid or public._blocked_pair(_uid, _target) then
    raise exception 'not_found: Профиль не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if p_reason is null or p_reason not in ('spam', 'fake', 'offensive', 'other') then
    raise exception 'report_invalid_reason: Выберите причину' using errcode = '22023', hint = 'invalid_reason';
  end if;
  if p_reason = 'other' and _comment is null then
    raise exception 'report_comment_required: Опишите, что не так' using errcode = '22023', hint = 'comment_required';
  end if;
  if char_length(coalesce(_comment, '')) > 1000 then
    raise exception 'report_comment_too_long: Комментарий слишком длинный' using errcode = '22023', hint = 'comment_too_long';
  end if;
  if exists (select 1 from public.profile_reports r where r.reporter_id = _uid and r.target_id = _target and r.status = 'new') then
    raise exception 'profile_report_duplicate: Вы уже пожаловались на этот профиль' using errcode = '23505', hint = 'duplicate';
  end if;
  insert into public.profile_reports (reporter_id, target_id, reason, comment) values (_uid, _target, p_reason, _comment);
end
$function$;

-- /admin/users: жалобы на профили (администратор и модератор).
create or replace function public.staff_profile_reports(p_status text default 'new')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
begin
  perform public.assert_moderator();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', r.id, 'reason', r.reason, 'comment', r.comment, 'status', r.status,
        'created_at', r.created_at, 'resolved_at', r.resolved_at,
        'reporter', jsonb_build_object('id', a.id, 'name', a.name, 'username', a.username),
        'target', jsonb_build_object('id', t.id, 'name', t.name, 'username', t.username, 'status', t.status),
        'reports', (select count(*) from public.profile_reports x where x.target_id = r.target_id and x.status = 'new'))
      order by r.created_at desc)
    from (select * from public.profile_reports r
      where p_status is null or p_status = '' or r.status = p_status
      order by r.created_at desc limit 200) r
    join public.profiles a on a.id = r.reporter_id
    join public.profiles t on t.id = r.target_id
  ), '[]'::jsonb);
end
$function$;

create or replace function public.staff_resolve_profile_report(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := auth.uid();
  _r public.profile_reports%rowtype;
begin
  perform public.assert_moderator();
  update public.profile_reports r set status = 'resolved', resolved_at = now(), resolved_by = _uid
  where r.id = p_id and r.status = 'new'
  returning * into _r;
  if not found then
    raise exception 'report_not_found: Жалоба не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform public.log_admin_action('profile_report.resolve', 'profile', _r.target_id,
    jsonb_build_object('status', 'new'), jsonb_build_object('status', 'resolved', 'reason', _r.reason));
end
$function$;

-- ---------- 6) заявка: ядро create_booking для одной заявки на всех ----------

-- Тело create_booking (drizzle/migrations/0004_cc_i18n_error_codes.sql) без
-- изменений, кроме: человек — параметр _uid, и group_trip_id у новой заявки.
create or replace function public._create_booking(_uid uuid, tour_id uuid, contact_name text, contact_phone text, contact_email text, desired_date date, participants_count integer, comment text, group_trip_id uuid default null)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _tour public.tours%rowtype;
  _max integer;
  _name text := btrim(coalesce(_create_booking.contact_name, ''));
  _phone text := btrim(coalesce(_create_booking.contact_phone, ''));
  _email text := nullif(btrim(coalesce(_create_booking.contact_email, '')), '');
  _comment text := nullif(btrim(coalesce(_create_booking.comment, '')), '');
  _tomorrow date := (now() at time zone 'Asia/Bishkek')::date + 1;
  _id uuid;
  -- The tourist's site language: the organizer can answer in it.
  _lang text := coalesce((select p.preferred_language from public.profiles p where p.id = _uid), 'ru');
begin
  if not exists (
    select 1 from auth.users u where u.id = _uid and u.email_confirmed_at is not null
  ) then
    raise exception 'email_not_confirmed: Сначала подтвердите email' using errcode = '42501', hint = 'email_not_confirmed';
  end if;

  select * into _tour from public.tours t where t.id = _create_booking.tour_id;
  if not found
    or _tour.status <> 'published'
    or _tour.deleted_at is not null
    or not public.is_active_organizer(_tour.organizer_id) then
    raise exception 'tour_unavailable: Тур сейчас недоступен для заявок' using errcode = 'P0002', hint = 'tour_unavailable';
  end if;

  if public.tour_owner_id(_tour.id) = _uid then
    raise exception 'own_tour_booking: Нельзя оставить заявку на собственный тур' using errcode = '42501', hint = 'own_tour';
  end if;

  if char_length(_name) = 0 or char_length(_name) > 120 then
    raise exception 'booking_invalid_name: Укажите имя' using errcode = '22023', hint = 'invalid_name';
  end if;
  if char_length(regexp_replace(_phone, '\D', '', 'g')) not between 7 and 15 then
    raise exception 'booking_invalid_phone: Проверьте номер телефона' using errcode = '22023', hint = 'invalid_phone';
  end if;
  if _email is not null and (char_length(_email) > 254 or _email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then
    raise exception 'booking_invalid_email: Проверьте email' using errcode = '22023', hint = 'invalid_email';
  end if;
  if _create_booking.desired_date is null or _create_booking.desired_date < _tomorrow then
    raise exception 'booking_invalid_date: Выберите дату не раньше завтрашнего дня' using errcode = '22023', hint = 'invalid_date';
  end if;

  _max := coalesce(_tour.max_participants, 50);
  if _create_booking.participants_count is null
    or _create_booking.participants_count < 1
    or _create_booking.participants_count > _max then
    raise exception 'booking_invalid_participants: Количество человек — от 1 до %', _max
      using errcode = '22023', hint = 'invalid_participants';
  end if;
  if _comment is not null and char_length(_comment) > 1000 then
    raise exception 'booking_comment_too_long: Комментарий слишком длинный' using errcode = '22023', hint = 'invalid_comment';
  end if;

  if exists (
    select 1 from public.bookings b
    where b.tourist_id = _uid and b.tour_id = _tour.id and b.status = 'new'
  ) then
    raise exception 'booking_duplicate: Вы уже отправили заявку на этот тур' using errcode = '23505', hint = 'duplicate';
  end if;

  insert into public.bookings (
    tour_id, tourist_id, contact_name, contact_phone, contact_email,
    desired_date, participants_count, comment, status, status_changed_at, language, group_trip_id
  ) values (
    _tour.id, _uid, _name, _phone, _email,
    _create_booking.desired_date, _create_booking.participants_count, _comment, 'new', now(), _lang,
    _create_booking.group_trip_id
  )
  returning id into _id;

  return _id;
exception
  when unique_violation then
    raise exception 'booking_duplicate: Вы уже отправили заявку на этот тур' using errcode = '23505', hint = 'duplicate';
end
$function$;


-- Та же подпись и то же поведение: проверка аккаунта первой, затем ядро.
create or replace function public.create_booking(tour_id uuid, contact_name text, contact_phone text, contact_email text, desired_date date, participants_count integer, comment text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return public._create_booking(public.assert_active_user(), create_booking.tour_id, create_booking.contact_name,
    create_booking.contact_phone, create_booking.contact_email, create_booking.desired_date,
    create_booking.participants_count, create_booking.comment, null);
end
$function$;

-- ---------- 7) отзыв участника поездки вместе ----------

-- create_review (drizzle/migrations/0004_cc_i18n_error_codes.sql): кроме
-- своей заявки — главная заявка состоявшейся поездки вместе, где человек был
-- «в деле»; один отзыв на заявку и человека.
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
  -- Участник поездки вместе пишет отзыв к её главной заявке (docs/social.md).
  if not found or (_b.tourist_id is distinct from _uid and not exists (
    select 1 from public.group_trips g
    where g.booking_id = _b.id and public._member_went(g.id, _uid))) then
    raise exception 'review_booking_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  -- «Дополнение к группе» — та же поездка: отзыв один, к её главной заявке.
  if _b.group_trip_id is not null and not exists (
    select 1 from public.group_trips g where g.id = _b.group_trip_id and g.booking_id = _b.id) then
    raise exception 'review_booking_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  -- Even if a booking on one's own tour exists somehow, it cannot be reviewed.
  if public.tour_owner_id(_b.tour_id) = _uid then
    raise exception 'own_tour_review: Нельзя оставить отзыв на собственный тур' using errcode = '42501', hint = 'own_tour';
  end if;
  if _b.status <> 'completed' then
    raise exception 'review_not_completed: Отзыв можно оставить только после состоявшегося тура' using errcode = '42501', hint = 'not_completed';
  end if;
  if coalesce(_b.status_changed_at, _b.updated_at) < now() - interval '60 days' then
    raise exception 'review_too_late: Срок, когда можно оставить отзыв, истёк' using errcode = '42501', hint = 'too_late';
  end if;
  if exists (select 1 from public.reviews r where r.booking_id = _b.id and r.tourist_id = _uid) then
    raise exception 'review_duplicate: Вы уже оставили отзыв на эту поездку' using errcode = '23505', hint = 'duplicate';
  end if;
  if create_review.rating is null or create_review.rating not between 1 and 5 then
    raise exception 'review_invalid_rating: Поставьте оценку от 1 до 5' using errcode = '22023', hint = 'invalid_rating';
  end if;
  if char_length(_text) < 20 or char_length(_text) > 2000 then
    raise exception 'review_invalid_text: Текст отзыва — от 20 до 2000 символов' using errcode = '22023', hint = 'invalid_text';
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
    raise exception 'review_duplicate: Вы уже оставили отзыв на эту поездку' using errcode = '23505', hint = 'duplicate';
end
$function$;


-- ---------- 8) поездки вместе ----------

create or replace function public._trip_open(_g public.group_trips)
returns boolean
language sql
stable
set search_path = public
as $function$
  select _g.status in ('gathering', 'requested', 'accepted') and _g.desired_date >= public._bishkek_today()
$function$;

-- Мест уже в заявках организатору (главная и «Дополнение к группе»).
create or replace function public._trip_booked(_g public.group_trips)
returns integer
language sql
stable
security definer
set search_path = public
as $function$
  select coalesce(sum(b.participants_count), 0)::int
  from public.bookings b
  where (b.id = _g.booking_id or b.group_trip_id = _g.id) and b.status in ('new', 'accepted', 'completed')
$function$;

-- Группа для организатора: N человек, имена участников с аккаунтом, сколько без аккаунта.
create or replace function public._booking_group(_booking_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  with b as (select * from public.bookings b where b.id = _booking_id),
  joined as (
    select m.user_id, m.covered_by, m.created_at, m.user_id = g.host_id as is_host
    from b
    join public.group_trips g on g.id = b.group_trip_id
    join public.group_trip_members m on m.trip_id = g.id and m.status = 'joined'
    join public.profiles p on p.id = m.user_id and p.status = 'active'
  ),
  -- Кого везёт эта заявка; пока не отмечено (письмо уходит в момент её
  -- создания) — тех, кого ещё нет ни в одной живой заявке.
  m as (
    select j.* from joined j where j.covered_by = _booking_id
    union all
    select j.* from joined j
    where not exists (select 1 from joined x where x.covered_by = _booking_id)
      and not exists (select 1 from public.bookings bb where bb.id = j.covered_by and bb.status not in ('rejected', 'cancelled'))
  )
  select jsonb_build_object(
    'people', (select b.participants_count from b),
    'names', coalesce((select jsonb_agg(public._person(m.user_id) ->> 'first_name' order by m.is_host desc, m.created_at, m.user_id)
      from m), '[]'::jsonb),
    'without_account', greatest(coalesce((select b.participants_count from b), 0) - (select count(*) from m), 0),
    'supplement', exists (select 1 from b join public.group_trips g on g.id = b.group_trip_id
      where g.booking_id is not null and g.booking_id <> b.id))
$function$;

create or replace function public._trip_for_host(_trip_id uuid, _uid uuid)
returns public.group_trips
language plpgsql
security definer
set search_path = public
as $function$
declare
  _g public.group_trips%rowtype;
begin
  select * into _g from public.group_trips g where g.id = _trip_id for update;
  if not found or not public.is_active_user(_g.host_id) or public._blocked_pair(_uid, _g.host_id) then
    raise exception 'not_found: Поездка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _g.host_id <> _uid then
    raise exception 'trip_host_only: Это может только тот, кто собирает поездку' using errcode = '42501', hint = 'trip_host_only';
  end if;
  return _g;
end
$function$;

-- Места: от минимума тура (не меньше 2) до максимума (нет — 50); по умолчанию
-- максимум тура или 6.
create or replace function public._trip_seat_range(_tour_id uuid)
returns int4range
language sql
stable
security definer
set search_path = public
as $function$
  select case when greatest(coalesce(t.min_participants, 1), 2) <= coalesce(t.max_participants, 50)
    then int4range(greatest(coalesce(t.min_participants, 1), 2), coalesce(t.max_participants, 50), '[]')
    else 'empty'::int4range end
  from public.tours t where t.id = _tour_id
$function$;

create or replace function public.create_group_trip(
  p_tour_id uuid,
  p_desired_date date default null,
  p_seats integer default null,
  p_note text default null,
  p_from_booking uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _b public.bookings%rowtype;
  _t public.tours%rowtype;
  _tour uuid := p_tour_id;
  _date date := p_desired_date;
  _range int4range;
  _seats integer;
  _note text := nullif(btrim(coalesce(p_note, '')), '');
  _status text := 'gathering';
  _host_seats integer := 1;
  _id uuid;
  _code text;
begin
  if p_from_booking is not null then
    select * into _b from public.bookings b where b.id = p_from_booking and b.tourist_id = _uid for update;
    if not found or _b.status not in ('new', 'accepted') or _b.desired_date < public._bishkek_today() then
      raise exception 'booking_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'not_found';
    end if;
    -- Поездка у этой заявки уже есть — её и открыть.
    select g.id, g.code into _id, _code from public.group_trips g
    where (g.booking_id = _b.id or g.id = _b.group_trip_id) and g.status in ('gathering', 'requested', 'accepted')
    order by g.created_at desc limit 1;
    if _id is not null then
      return jsonb_build_object('id', _id, 'code', _code);
    end if;
    _tour := _b.tour_id;
    _date := _b.desired_date;
    _status := case when _b.status = 'accepted' then 'accepted' else 'gathering' end;
    _host_seats := greatest(_b.participants_count, 1);
  end if;

  select * into _t from public.tours t where t.id = _tour;
  if not found or not public.tour_is_visible(_tour) then
    raise exception 'tour_unavailable: Тур сейчас недоступен для заявок' using errcode = 'P0002', hint = 'tour_unavailable';
  end if;
  if public.tour_owner_id(_tour) = _uid then
    raise exception 'own_tour_booking: Нельзя оставить заявку на собственный тур' using errcode = '42501', hint = 'own_tour';
  end if;
  if p_from_booking is null and (_date is null or _date < public._bishkek_today() + 1) then
    raise exception 'booking_invalid_date: Выберите дату не раньше завтрашнего дня' using errcode = '22023', hint = 'invalid_date';
  end if;
  _range := public._trip_seat_range(_tour);
  if isempty(_range) then
    raise exception 'trip_invalid_seats: В этот тур нельзя поехать группой' using errcode = '22023', hint = 'trip_invalid_seats';
  end if;
  _seats := coalesce(p_seats, case when _t.max_participants is not null then _t.max_participants else 6 end);
  if p_from_booking is not null and p_seats is null then
    _seats := greatest(_seats, _b.participants_count);
  end if;
  if not (_range @> _seats) or _seats < _host_seats then
    raise exception 'trip_invalid_seats: Мест в поездке — от % до %', greatest(lower(_range), _host_seats), upper(_range) - 1
      using errcode = '22023', hint = 'trip_invalid_seats';
  end if;
  if char_length(coalesce(_note, '')) > 300 then
    raise exception 'trip_invalid_note: Заметка — до 300 символов' using errcode = '22023', hint = 'trip_invalid_note';
  end if;
  if (select count(*) from public.group_trips g
      where g.host_id = _uid and g.status in ('gathering', 'requested', 'accepted')) >= 20 then
    raise exception 'trip_limit: Слишком много открытых поездок' using errcode = '54000', hint = 'trip_limit';
  end if;

  insert into public.group_trips (code, tour_id, host_id, desired_date, seats, note, status, booking_id)
  values (left(replace(gen_random_uuid()::text, '-', ''), 20), _tour, _uid, _date, _seats, _note, _status,
    case when p_from_booking is not null then _b.id end)
  returning id, code into _id, _code;
  -- Из своей заявки: собирающий с компанией уже в ней.
  insert into public.group_trip_members (trip_id, user_id, status, seats, invited_by, covered_by)
  values (_id, _uid, 'joined', _host_seats, _uid, case when p_from_booking is not null then _b.id end);
  -- Своя видимость тура в «Скоро еду» переходит от заявки к поездке (и к событию ленты).
  if p_from_booking is not null then
    insert into public.profile_item_visibility (user_id, kind, ref_id, visibility)
    select v.user_id, v.kind, _id, v.visibility from public.profile_item_visibility v
    where v.user_id = _uid and v.kind = 'upcoming' and v.ref_id = _b.id
    on conflict (user_id, kind, ref_id) do nothing;
  end if;
  insert into public.social_events (actor_id, kind, tour_id, ref_id) values (_uid, 'trip', _tour, _id)
  on conflict (actor_id, kind, ref_id) where ref_id is not null do nothing;
  return jsonb_build_object('id', _id, 'code', _code);
end
$function$;

-- Дата, места, заметка — пока поездка собирается. Дату поездки из заявки
-- меняет только организатор; null — не менять, пустая заметка — убрать.
create or replace function public.update_group_trip(
  p_trip_id uuid,
  p_desired_date date default null,
  p_seats integer default null,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype := public._trip_for_host(p_trip_id, _uid);
  _range int4range := public._trip_seat_range(_g.tour_id);
  _note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if _g.status <> 'gathering' then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  if p_desired_date is not null and p_desired_date <> _g.desired_date then
    if _g.booking_id is not null then
      raise exception 'trip_date_locked: Дата задана заявкой — её меняет организатор' using errcode = '42501', hint = 'trip_date_locked';
    end if;
    if p_desired_date < public._bishkek_today() + 1 then
      raise exception 'booking_invalid_date: Выберите дату не раньше завтрашнего дня' using errcode = '22023', hint = 'invalid_date';
    end if;
  end if;
  if p_seats is not null then
    if not (_range @> p_seats) then
      raise exception 'trip_invalid_seats: Мест в поездке — от % до %', lower(_range), upper(_range) - 1
        using errcode = '22023', hint = 'trip_invalid_seats';
    end if;
    if p_seats < public._trip_taken(_g.id) then
      raise exception 'trip_full: Мест меньше, чем уже едет' using errcode = '22023', hint = 'trip_full';
    end if;
  end if;
  if char_length(coalesce(_note, '')) > 300 then
    raise exception 'trip_invalid_note: Заметка — до 300 символов' using errcode = '22023', hint = 'trip_invalid_note';
  end if;
  update public.group_trips g set
    desired_date = coalesce(p_desired_date, g.desired_date),
    seats = coalesce(p_seats, g.seats),
    note = case when p_note is null then g.note else _note end,
    updated_at = now()
  where g.id = _g.id;
end
$function$;

-- Позвать друзей (только друзей). Тот, кто уже просился, сразу «в деле».
create or replace function public.invite_to_trip(p_trip_id uuid, p_user_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype := public._trip_for_host(p_trip_id, _uid);
  _u uuid;
  _st text;
  _n integer := 0;
begin
  if not public._trip_open(_g) then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  foreach _u in array coalesce(p_user_ids[1:50], '{}'::uuid[]) loop
    continue when _u is null or _u = _uid;
    if not public._are_friends(_uid, _u) or public._blocked_pair(_uid, _u) then
      raise exception 'trip_not_friend: Позвать можно только друзей' using errcode = '42501', hint = 'trip_not_friend';
    end if;
    continue when public.tour_owner_id(_g.tour_id) = _u;
    select m.status into _st from public.group_trip_members m where m.trip_id = _g.id and m.user_id = _u for update;
    continue when _st in ('joined', 'invited');
    if _st = 'requested' then
      if public._trip_taken(_g.id)
          + coalesce((select m.seats from public.group_trip_members m where m.trip_id = _g.id and m.user_id = _u), 1)
          > _g.seats then
        raise exception 'trip_full: Мест больше нет' using errcode = '22023', hint = 'trip_full';
      end if;
      update public.group_trip_members m set status = 'joined', updated_at = now()
      where m.trip_id = _g.id and m.user_id = _u;
      perform public._trip_cover(_g.id, _u);
      perform public._social_notify(_u, 'trip_status', _uid, _g.tour_id, _g.id, jsonb_build_object('status', 'approved'));
    else
      insert into public.group_trip_members (trip_id, user_id, status, seats, invited_by)
      values (_g.id, _u, 'invited', 1, _uid)
      on conflict (trip_id, user_id) do update set status = 'invited', invited_by = _uid, updated_at = now();
      perform public._social_notify(_u, 'trip_invite', _uid, _g.tour_id, _g.id);
    end if;
    _n := _n + 1;
  end loop;
  return _n;
end
$function$;

-- Вход по ссылке /trips/<code>: друг собирающего и приглашённый — сразу «в
-- деле», остальные — просятся, собирающий решает.
create or replace function public._trip_join(_g public.group_trips, _uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _m public.group_trip_members%rowtype;
  _direct boolean;
begin
  if _g.host_id = _uid then
    return jsonb_build_object('trip_id', _g.id, 'code', _g.code, 'status', 'joined');
  end if;
  if public.tour_owner_id(_g.tour_id) = _uid then
    raise exception 'own_tour_booking: Нельзя оставить заявку на собственный тур' using errcode = '42501', hint = 'own_tour';
  end if;
  if not public._trip_open(_g) then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  select * into _m from public.group_trip_members m where m.trip_id = _g.id and m.user_id = _uid for update;
  if _m.status in ('joined', 'requested') then
    return jsonb_build_object('trip_id', _g.id, 'code', _g.code, 'status', _m.status);
  end if;
  _direct := _m.status = 'invited'
    or (public._are_friends(_uid, _g.host_id) and _m.status is distinct from 'removed');
  if _direct then
    if public._trip_taken(_g.id) + coalesce(_m.seats, 1) > _g.seats then
      raise exception 'trip_full: Мест больше нет' using errcode = '22023', hint = 'trip_full';
    end if;
    insert into public.group_trip_members (trip_id, user_id, status, seats, invited_by)
    values (_g.id, _uid, 'joined', 1, null)
    on conflict (trip_id, user_id) do update set status = 'joined', covered_by = null, updated_at = now();
    perform public._trip_cover(_g.id, _uid);
    perform public._social_notify(_g.host_id, 'trip_member_joined', _uid, _g.tour_id, _g.id);
    return jsonb_build_object('trip_id', _g.id, 'code', _g.code, 'status', 'joined');
  end if;
  insert into public.group_trip_members (trip_id, user_id, status, seats, invited_by)
  values (_g.id, _uid, 'requested', 1, null)
  on conflict (trip_id, user_id) do update set status = 'requested', updated_at = now();
  perform public._social_notify(_g.host_id, 'trip_join_request', _uid, _g.tour_id, _g.id);
  return jsonb_build_object('trip_id', _g.id, 'code', _g.code, 'status', 'requested');
end
$function$;

create or replace function public.trip_link_join(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype;
begin
  select * into _g from public.group_trips g where g.code = lower(btrim(coalesce(p_code, ''))) for update;
  if not found or not public.is_active_user(_g.host_id) or public._blocked_pair(_uid, _g.host_id) then
    raise exception 'not_found: Поездка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  return public._trip_join(_g, _uid);
end
$function$;

-- «Хочу с вами» на туре друга в «Скоро еду»: поездка — как по ссылке; заявка
-- без поездки — поездка из этой заявки (собирает её владелец), а я прошусь.
create or replace function public.want_to_join(p_owner uuid, p_src text, p_ref_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype;
  _b public.bookings%rowtype;
  _range int4range;
  _t public.tours%rowtype;
begin
  -- «Хочу с вами» — к другу (docs/social.md); чужому этот тур не виден как поездка.
  if p_owner is null or p_owner = _uid or p_src is null or p_src not in ('trip', 'booking')
    or not public._are_friends(_uid, p_owner)
    or not public.can_see(_uid, p_owner, public._item_visibility(p_owner, 'upcoming', p_ref_id)) then
    raise exception 'not_found: Поездка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if p_src = 'trip' then
    select g.* into _g from public.group_trips g
    join public.group_trip_members m on m.trip_id = g.id and m.user_id = p_owner and m.status = 'joined'
    where g.id = p_ref_id
    for update of g;
    if not found or not public.is_active_user(_g.host_id) or public._blocked_pair(_uid, _g.host_id) then
      raise exception 'not_found: Поездка не найдена' using errcode = 'P0002', hint = 'not_found';
    end if;
    return public._trip_join(_g, _uid);
  end if;

  select * into _b from public.bookings b
  where b.id = p_ref_id and b.tourist_id = p_owner and b.status in ('new', 'accepted')
    and b.desired_date >= public._bishkek_today() and b.group_trip_id is null
  for update;
  if not found or not public.tour_is_visible(_b.tour_id) then
    raise exception 'not_found: Поездка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if public.tour_owner_id(_b.tour_id) = _uid then
    raise exception 'own_tour_booking: Нельзя оставить заявку на собственный тур' using errcode = '42501', hint = 'own_tour';
  end if;
  select * into _g from public.group_trips g
  where g.booking_id = _b.id and g.status in ('gathering', 'requested', 'accepted')
  order by g.created_at desc limit 1
  for update;
  if not found then
    select * into _t from public.tours t where t.id = _b.tour_id;
    _range := public._trip_seat_range(_b.tour_id);
    if isempty(_range) then
      raise exception 'trip_invalid_seats: В этот тур нельзя поехать группой' using errcode = '22023', hint = 'trip_invalid_seats';
    end if;
    insert into public.group_trips (code, tour_id, host_id, desired_date, seats, status, booking_id)
    values (left(replace(gen_random_uuid()::text, '-', ''), 20), _b.tour_id, p_owner, _b.desired_date,
      greatest(lower(_range), least(upper(_range) - 1,
        greatest(coalesce(_t.max_participants, 6), _b.participants_count + 1))),
      case when _b.status = 'accepted' then 'accepted' else 'gathering' end, _b.id)
    returning * into _g;
    insert into public.group_trip_members (trip_id, user_id, status, seats, invited_by, covered_by)
    values (_g.id, p_owner, 'joined', greatest(_b.participants_count, 1), p_owner, _b.id);
    -- Своя видимость тура в «Скоро еду» переходит от заявки к поездке.
    insert into public.profile_item_visibility (user_id, kind, ref_id, visibility)
    select v.user_id, v.kind, _g.id, v.visibility from public.profile_item_visibility v
    where v.user_id = p_owner and v.kind = 'upcoming' and v.ref_id = _b.id
    on conflict (user_id, kind, ref_id) do nothing;
  end if;
  if exists (select 1 from public.group_trip_members m where m.trip_id = _g.id and m.user_id = _uid and m.status = 'joined') then
    return jsonb_build_object('trip_id', _g.id, 'code', _g.code, 'status', 'joined');
  end if;
  insert into public.group_trip_members (trip_id, user_id, status, seats, invited_by)
  values (_g.id, _uid, 'requested', 1, null)
  on conflict (trip_id, user_id) do update set status = 'requested', updated_at = now();
  perform public._social_notify(p_owner, 'trip_join_request', _uid, _g.tour_id, _g.id);
  return jsonb_build_object('trip_id', _g.id, 'code', _g.code, 'status', 'requested');
end
$function$;

-- Ответ на приглашение: «Я в деле» или «Не смогу».
create or replace function public.respond_trip(p_trip_id uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype;
  _m public.group_trip_members%rowtype;
begin
  select * into _g from public.group_trips g where g.id = p_trip_id for update;
  select * into _m from public.group_trip_members m where m.trip_id = p_trip_id and m.user_id = _uid for update;
  if _g.id is null or _m.status is distinct from 'invited' or not public.is_active_user(_g.host_id)
    or public._blocked_pair(_uid, _g.host_id) then
    raise exception 'trip_not_member: Вас нет в этой поездке' using errcode = '42501', hint = 'trip_not_member';
  end if;
  if not coalesce(p_accept, false) then
    update public.group_trip_members m set status = 'declined', updated_at = now()
    where m.trip_id = _g.id and m.user_id = _uid;
    return jsonb_build_object('status', 'declined');
  end if;
  if not public._trip_open(_g) then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  if public._trip_taken(_g.id) + _m.seats > _g.seats then
    raise exception 'trip_full: Мест больше нет' using errcode = '22023', hint = 'trip_full';
  end if;
  update public.group_trip_members m set status = 'joined', updated_at = now()
  where m.trip_id = _g.id and m.user_id = _uid;
  perform public._trip_cover(_g.id, _uid);
  perform public._social_notify(_g.host_id, 'trip_member_joined', _uid, _g.tour_id, _g.id);
  return jsonb_build_object('status', 'joined');
end
$function$;
