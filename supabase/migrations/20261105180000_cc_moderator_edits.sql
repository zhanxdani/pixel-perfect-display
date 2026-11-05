-- Moderators and admins edit an organizer's tour — everything but the price
-- (docs/moderators.md, «Правка тура модератором»).
--
-- 1) save_tour is split in two parts that both saves use:
--    _tour_data_check — every check of the form's data, as before and in the
--    same order; _tour_data_write — the texts, numbers, program, photos,
--    kind, places and «Куда едем». save_tour itself works as before.
-- 2) admin_save_tour(_tour_id, _data, _note): a moderator or an admin saves
--    the tour with the same checks.
--    - The price stays the organizer's: another one — tour_price_locked.
--    - The status stays: a published tour stays published, a tour waiting
--      for moderation keeps waiting. A draft is the organizer's own
--      (tour_edit_not_allowed).
--    - Photos: the organizer's uploads or the editor's own.
--    - What changed goes to tour_moderation_edits (for the organizer) and to
--      the audit log (tour.edit, the old and the new values, the comment).
--      The organizer gets a Telegram message (demo tours send nothing).
--    Returns {"fields": [...], "notified": bool}; nothing changed — no
--    record and no message.
-- 3) my_tour_moderation_edits(), mark_tour_moderation_edits_seen(_tour_id):
--    the organizer's edits not seen yet, and «Понятно».
-- 4) telegram_notifications: the kind tour_edited. telegram_notifications_claim
--    hands these out only to a telegram-notify that knows them (p_tour_edits):
--    an older one, still deployed, leaves them waiting instead of sending a
--    wrong text.
--
-- Re-running changes nothing.

-- ---------- 1) the checks and the writes of save_tour ----------

create or replace function public._tour_data_check(
  _data jsonb,
  _photo_owners uuid[],
  _keep_price boolean default false
)
returns void
language plpgsql
stable
set search_path = public
as $function$
declare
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
  _photos text[];
  _day jsonb;
  _i integer;
begin
  begin
    _duration := nullif(_data ->> 'duration_hours', '')::integer;
    _min := nullif(_data ->> 'min_participants', '')::integer;
    _max := nullif(_data ->> 'max_participants', '')::integer;
    if not _keep_price then
      _price := nullif(_data ->> 'price_kgs', '')::integer;
    end if;
    _age := nullif(_data ->> 'min_age', '')::integer;
  exception when others then
    raise exception 'tour_invalid_number: Проверьте числовые поля' using errcode = '22023', hint = 'invalid_number';
  end;

  if char_length(_title) < 3 or char_length(_title) > 120 then
    raise exception 'tour_invalid_title: Название — от 3 до 120 символов' using errcode = '22023', hint = 'invalid_title';
  end if;
  if _short is not null and char_length(_short) > 300 then
    raise exception 'tour_invalid_short_description: Краткое описание — не больше 300 символов' using errcode = '22023', hint = 'invalid_short_description';
  end if;
  if _descr is not null and char_length(_descr) > 5000 then
    raise exception 'tour_invalid_description: Описание — не больше 5000 символов' using errcode = '22023', hint = 'invalid_description';
  end if;
  if _format not in ('individual', 'group') or _difficulty not in ('easy', 'medium', 'hard') then
    raise exception 'tour_invalid_format: Проверьте формат и сложность' using errcode = '22023', hint = 'invalid_format';
  end if;
  if not _keep_price and (_price is null or _price < 0 or _price > 10000000) then
    raise exception 'tour_invalid_price: Проверьте цену' using errcode = '22023', hint = 'invalid_price';
  end if;
  if _duration is not null and (_duration < 1 or _duration > 24 * 60) then
    raise exception 'tour_invalid_duration: Проверьте длительность' using errcode = '22023', hint = 'invalid_duration';
  end if;
  if (_min is not null and (_min < 1 or _min > 500)) or (_max is not null and (_max < 1 or _max > 500))
    or (_min is not null and _max is not null and _max < _min) then
    raise exception 'tour_invalid_participants: Проверьте количество участников' using errcode = '22023', hint = 'invalid_participants';
  end if;
  if _age is not null and (_age < 0 or _age > 99) then
    raise exception 'tour_invalid_min_age: Проверьте минимальный возраст' using errcode = '22023', hint = 'invalid_min_age';
  end if;
  if char_length(coalesce(_start, '')) > 200 or char_length(coalesce(_end, '')) > 200
    or char_length(coalesce(_req, '')) > 2000 then
    raise exception 'tour_text_too_long: Слишком длинный текст в одном из полей' using errcode = '22023', hint = 'invalid_text';
  end if;

  perform public.jsonb_text_list(_data -> 'included', 30, 200, 'included');
  perform public.jsonb_text_list(_data -> 'not_included', 30, 200, 'not_included');
  perform public.jsonb_text_list(_data -> 'what_to_bring', 30, 200, 'what_to_bring');
  _photos := public.jsonb_text_list(_data -> 'photos', 10, 1000, 'photos');

  -- Photos must be uploads in the tour-media bucket of one of these accounts.
  for _i in 1 .. coalesce(array_length(_photos, 1), 0) loop
    if not exists (
      select 1 from unnest(_photo_owners) as o(uid)
      where o.uid is not null
        and position('/storage/v1/object/public/tour-media/' || o.uid::text || '/' in _photos[_i]) > 0
    ) then
      raise exception 'tour_invalid_photos: Фото должны быть загружены вами' using errcode = '22023', hint = 'invalid_photos';
    end if;
  end loop;

  if _data -> 'days' is not null and jsonb_typeof(_data -> 'days') not in ('array', 'null') then
    raise exception 'tour_invalid_days: Программа по дням должна быть списком' using errcode = '22023', hint = 'invalid_days';
  end if;
  if _orig_lang is not null and _orig_lang not in ('ru', 'en', 'ky') then
    raise exception 'tour_invalid_language: Неизвестный язык тура' using errcode = '22023', hint = 'invalid_language';
  end if;
  if jsonb_array_length(coalesce(nullif(_data -> 'days', 'null'::jsonb), '[]'::jsonb)) > 30 then
    raise exception 'tour_too_many_days: Слишком много дней в программе' using errcode = '22023', hint = 'invalid_days';
  end if;

  -- Один вид у тура (docs/catalog.md, «Один вид»): два и больше — ошибка, ничего не сохраняется.
  if (select count(distinct c.id)
        from jsonb_array_elements_text(coalesce(nullif(_data -> 'category_ids', 'null'::jsonb), '[]'::jsonb)) as x(v)
        join public.categories c on c.id::text = x.v and c.is_active) > 1 then
    raise exception 'tour_one_category: У тура может быть только один вид' using errcode = '22023', hint = 'one_category';
  end if;

  for _day in select * from jsonb_array_elements(coalesce(nullif(_data -> 'days', 'null'::jsonb), '[]'::jsonb)) loop
    if char_length(coalesce(_day ->> 'title', '')) > 200
      or char_length(coalesce(_day ->> 'description', '')) > 3000 then
      raise exception 'tour_day_text_too_long: Слишком длинный текст в программе по дням' using errcode = '22023', hint = 'invalid_days';
    end if;
  end loop;
end
$function$;

revoke all on function public._tour_data_check(jsonb, uuid[], boolean) from public, anon, authenticated;

create or replace function public._tour_data_write(_id uuid, _data jsonb, _keep_price boolean default false)
returns void
language plpgsql
set search_path = public
as $function$
declare
  _orig_lang text := nullif(lower(btrim(coalesce(_data ->> 'original_language', ''))), '');
  _photos text[] := public.jsonb_text_list(_data -> 'photos', 10, 1000, 'photos');
  _day jsonb;
  _n integer := 0;
  _cat uuid;
  _loc uuid;
  _i integer;
begin
  update public.tours set
    title = btrim(coalesce(_data ->> 'title', '')),
    short_description = nullif(btrim(coalesce(_data ->> 'short_description', '')), ''),
    description = nullif(btrim(coalesce(_data ->> 'description', '')), ''),
    format = coalesce(nullif(_data ->> 'format', ''), 'group'),
    start_point = nullif(btrim(coalesce(_data ->> 'start_point', '')), ''),
    end_point = nullif(btrim(coalesce(_data ->> 'end_point', '')), ''),
    duration_hours = nullif(_data ->> 'duration_hours', '')::integer,
    min_participants = nullif(_data ->> 'min_participants', '')::integer,
    max_participants = nullif(_data ->> 'max_participants', '')::integer,
    price_kgs = case when _keep_price then price_kgs else nullif(_data ->> 'price_kgs', '')::integer end,
    difficulty = coalesce(nullif(_data ->> 'difficulty', ''), 'easy'),
    min_age = nullif(_data ->> 'min_age', '')::integer,
    included = public.jsonb_text_list(_data -> 'included', 30, 200, 'included'),
    not_included = public.jsonb_text_list(_data -> 'not_included', 30, 200, 'not_included'),
    what_to_bring = public.jsonb_text_list(_data -> 'what_to_bring', 30, 200, 'what_to_bring'),
    requirements = nullif(btrim(coalesce(_data ->> 'requirements', '')), ''),
    original_language = coalesce(_orig_lang, original_language)
  where id = _id;

  -- Days are updated in place by number, so their ids — and translations —
  -- stay; only days past the new last one are removed.
  for _day in select * from jsonb_array_elements(coalesce(nullif(_data -> 'days', 'null'::jsonb), '[]'::jsonb)) loop
    if nullif(btrim(coalesce(_day ->> 'title', '')), '') is null
      and nullif(btrim(coalesce(_day ->> 'description', '')), '') is null then
      continue;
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

  -- Тур «Вокруг света» — без мест в Кыргызстане: только страны и города маршрута (docs/world-tours.md).
  delete from public.tour_locations where tour_id = _id;
  if not exists (
    select 1 from public.tour_categories tc
    join public.categories c on c.id = tc.category_id
    where tc.tour_id = _id and c.slug = 'type-agencies'
  ) then
    for _loc in
      select distinct l.id
      from jsonb_array_elements_text(coalesce(nullif(_data -> 'location_ids', 'null'::jsonb), '[]'::jsonb)) as x(v)
      join public.locations l on l.id::text = x.v
    loop
      insert into public.tour_locations (tour_id, location_id) values (_id, _loc);
    end loop;
  end if;

  -- Маршрут, активности и пакет тура за границей (ключ world).
  perform public.save_tour_world(_id, _data);
end
$function$;

revoke all on function public._tour_data_write(uuid, jsonb, boolean) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.save_tour(_tour_id uuid, _data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _uid uuid := auth.uid();
  _org uuid := public.my_organizer_id();
  _tour public.tours%rowtype;
  _title text := btrim(coalesce(_data ->> 'title', ''));
begin
  if _uid is null or _org is null then
    raise exception 'organizer_required: Нужен профиль организатора' using errcode = '42501';
  end if;

  -- Every check first (docs/moderators.md, «Правка тура модератором»): nothing is saved on an error.
  perform public._tour_data_check(_data, array[_uid], false);

  if _tour_id is null then
    insert into public.tours (organizer_id, slug, title, price_kgs, status)
    values (_org, public.unique_tour_slug(_title), _title, nullif(_data ->> 'price_kgs', '')::integer, 'draft')
    returning * into _tour;
  else
    select * into _tour from public.tours
    where id = _tour_id and organizer_id = _org and deleted_at is null
    for update;
    if not found then
      raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002';
    end if;
  end if;

  perform public._tour_data_write(_tour.id, _data, false);

  -- A moderated tour that is edited goes back to moderation.
  update public.tours set
    status = case when _tour.status in ('published', 'hidden') then 'pending_review' else _tour.status end,
    edited_after_review = case
      when _tour.status in ('published', 'hidden') then true
      else _tour.edited_after_review end
  where id = _tour.id;

  return _tour.id;
end
$function$;

-- ---------- 2) the moderator's edit ----------

create table if not exists public.tour_moderation_edits (
  id uuid primary key default gen_random_uuid(),
  tour_id uuid not null references public.tours (id) on delete cascade,
  editor_id uuid references public.profiles (id) on delete set null,
  -- title, short_description, description, kind, places, world, photos, details, program, lists
  fields text[] not null,
  note text,
  -- The moment of the edit itself: two edits in one transaction keep their order.
  created_at timestamptz not null default clock_timestamp(),
  -- «Понятно» in the organizer's form.
  seen_at timestamptz
);

create index if not exists tour_moderation_edits_tour_idx
  on public.tour_moderation_edits (tour_id, created_at desc);

alter table public.tour_moderation_edits enable row level security;
-- Staff read every edit; the organizer reads theirs through my_tour_moderation_edits().
drop policy if exists "tour_moderation_edits staff read" on public.tour_moderation_edits;
create policy "tour_moderation_edits staff read" on public.tour_moderation_edits
  for select to authenticated using ((select public.is_moderator()));
revoke all on public.tour_moderation_edits from anon, authenticated;
grant select on public.tour_moderation_edits to authenticated;

-- The tour as the edit compares it: one key per part of the form.
create or replace function public._tour_snapshot(_id uuid)
returns jsonb
language sql
stable
set search_path = public
as $function$
  select jsonb_build_object(
    'title', t.title,
    'short_description', t.short_description,
    'description', t.description,
    'kind', coalesce((select jsonb_agg(tc.category_id order by tc.category_id)
      from public.tour_categories tc where tc.tour_id = t.id), '[]'::jsonb),
    'places', coalesce((select jsonb_agg(tl.location_id order by tl.location_id)
      from public.tour_locations tl where tl.tour_id = t.id), '[]'::jsonb),
    'world', jsonb_build_object(
      'stops', coalesce((select jsonb_agg(jsonb_build_object(
          'country', s.country_code, 'city_id', s.city_id, 'city', s.custom_city, 'nights', s.nights)
          order by s.position)
        from public.tour_stops s where s.tour_id = t.id), '[]'::jsonb),
      'activities', coalesce((select jsonb_agg(a.activity_id order by a.activity_id)
        from public.tour_activities a where a.tour_id = t.id), '[]'::jsonb),
      'custom_activities', to_jsonb(t.custom_activities),
      'includes_flight', t.includes_flight,
      'includes_transfer', t.includes_transfer,
      'includes_insurance', t.includes_insurance,
      'hotel_stars', t.hotel_stars,
      'meal_plan', t.meal_plan),
    'photos', coalesce((select jsonb_agg(m.url order by m.sort_order, m.created_at, m.id)
      from public.tour_media m where m.tour_id = t.id), '[]'::jsonb),
    'details', jsonb_build_object(
      'format', t.format,
      'difficulty', t.difficulty,
      'duration_hours', t.duration_hours,
      'min_participants', t.min_participants,
      'max_participants', t.max_participants,
      'min_age', t.min_age,
      'start_point', t.start_point,
      'end_point', t.end_point,
      'requirements', t.requirements),
    'program', coalesce((select jsonb_agg(jsonb_build_object('title', d.title, 'description', d.description)
        order by d.day_number)
      from public.tour_days d where d.tour_id = t.id), '[]'::jsonb),
    'lists', jsonb_build_object(
      'included', to_jsonb(t.included),
      'not_included', to_jsonb(t.not_included),
      'what_to_bring', to_jsonb(t.what_to_bring)))
  from public.tours t
  where t.id = _id
$function$;

revoke all on function public._tour_snapshot(uuid) from public, anon, authenticated;

create or replace function public.admin_save_tour(_tour_id uuid, _data jsonb, _note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _editor uuid;
  _tour public.tours%rowtype;
  _owner uuid;
  _price integer;
  _note_clean text := nullif(btrim(coalesce(_note, '')), '');
  _before jsonb;
  _after jsonb;
  _fields text[];
  _edit uuid;
  _account public.telegram_accounts%rowtype;
  _lang text;
  _notified boolean := false;
begin
  _editor := public.assert_moderator();
  if char_length(coalesce(_note_clean, '')) > 500 then
    raise exception 'admin_note_too_long: Комментарий — не больше 500 символов' using errcode = '22023', hint = 'note_too_long';
  end if;

  select * into _tour from public.tours t
  where t.id = _tour_id and t.deleted_at is null
  for update;
  if not found then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _tour.status = 'draft' then
    raise exception 'tour_edit_not_allowed: Черновик правит только организатор'
      using errcode = '42501', hint = 'transition_not_allowed';
  end if;

  -- The price is agreed with the organizer: only they change it.
  if coalesce(jsonb_typeof(_data -> 'price_kgs'), 'null') <> 'null' then
    begin
      _price := (_data ->> 'price_kgs')::integer;
    exception when others then
      _price := null;
    end;
    if _price is distinct from _tour.price_kgs then
      raise exception 'tour_price_locked: Цену меняет только организатор' using errcode = '42501', hint = 'price_locked';
    end if;
  end if;
  _data := coalesce(_data, '{}'::jsonb) - 'price_kgs' - 'original_language';

  select o.user_id into _owner from public.organizer_profiles o where o.id = _tour.organizer_id;
  perform public._tour_data_check(_data, array[_owner, _editor], true);

  _before := public._tour_snapshot(_tour.id);
  perform public._tour_data_write(_tour.id, _data, true);
  _after := public._tour_snapshot(_tour.id);

  select coalesce(array_agg(f.k order by f.n), '{}') into _fields
  from unnest(array['title', 'short_description', 'description', 'kind', 'places', 'world',
                    'photos', 'details', 'program', 'lists']) with ordinality as f(k, n)
  where _before -> f.k is distinct from _after -> f.k;
  if cardinality(_fields) = 0 then
    return jsonb_build_object('fields', '[]'::jsonb, 'notified', false);
  end if;

  insert into public.tour_moderation_edits (tour_id, editor_id, fields, note)
  values (_tour.id, _editor, _fields, _note_clean)
  returning id into _edit;

  perform public.log_admin_action('tour.edit', 'tour', _tour.id,
    (select jsonb_object_agg(k, _before -> k) from unnest(_fields) as k),
    (select jsonb_object_agg(k, _after -> k) from unnest(_fields) as k)
      || jsonb_build_object('note', _note_clean));

  -- The organizer learns it in Telegram too (docs/telegram.md), like a booking.
  if not _tour.is_demo and _owner is not null then
    select * into _account from public.telegram_accounts a where a.user_id = _owner;
    if found and _account.chat_id is not null and _account.bot_can_message
      and _account.notify_bookings and _account.bot_blocked_at is null then
      select case when p.preferred_language in ('en', 'ky') then p.preferred_language else 'ru' end
      into _lang
      from public.profiles p where p.id = _owner;
      insert into public.telegram_notifications (dedupe_key, kind, user_id, chat_id, lang, data)
      values ('tour_edited:' || _edit, 'tour_edited', _owner, _account.chat_id, coalesce(_lang, 'ru'),
        jsonb_build_object(
          'tour_id', _tour.id,
          'tour_title', _after ->> 'title',
          'fields', to_jsonb(_fields),
          'note', _note_clean));
      _notified := true;
    end if;
  end if;

  return jsonb_build_object('fields', to_jsonb(_fields), 'notified', _notified);
end
$function$;

revoke all on function public.admin_save_tour(uuid, jsonb, text) from public, anon;
grant execute on function public.admin_save_tour(uuid, jsonb, text) to authenticated;

-- ---------- 3) the organizer's side ----------

create or replace function public.my_tour_moderation_edits()
returns table (id uuid, tour_id uuid, fields text[], note text, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $function$
  select e.id, e.tour_id, e.fields, e.note, e.created_at
  from public.tour_moderation_edits e
  join public.tours t on t.id = e.tour_id
  where t.organizer_id = public.my_organizer_id()
    and t.deleted_at is null
    and e.seen_at is null
  order by e.created_at desc, e.id
$function$;

revoke all on function public.my_tour_moderation_edits() from public, anon;
grant execute on function public.my_tour_moderation_edits() to authenticated;

create or replace function public.mark_tour_moderation_edits_seen(_tour_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _org uuid := public.my_organizer_id();
begin
  if _org is null then
    raise exception 'organizer_required: Нужен профиль организатора' using errcode = '42501';
  end if;
  update public.tour_moderation_edits e set seen_at = now()
  from public.tours t
  where e.tour_id = _tour_id
    and t.id = e.tour_id
    and t.organizer_id = _org
    and e.seen_at is null;
end
$function$;

revoke all on function public.mark_tour_moderation_edits_seen(uuid) from public, anon;
grant execute on function public.mark_tour_moderation_edits_seen(uuid) to authenticated;

-- ---------- 4) Telegram ----------

alter table public.telegram_notifications drop constraint if exists telegram_notifications_kind_check;
alter table public.telegram_notifications add constraint telegram_notifications_kind_check
  check (kind = any (array['booking_new', 'booking_accepted', 'booking_rejected',
    'booking_cancelled_by_tourist', 'booking_cancelled_by_organizer', 'booking_completed',
    'test', 'tour_edited']));

drop function if exists public.telegram_notifications_claim(integer);

create or replace function public.telegram_notifications_claim(
  p_limit integer default 20,
  -- The caller renders tour_edited (supabase/functions/telegram-notify).
  p_tour_edits boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _site text;
  _batch jsonb;
begin
  update public.telegram_notifications set status = 'pending', locked_at = null
  where status = 'sending' and locked_at < now() - interval '15 minutes';

  select s.site_url into _site from public.telegram_settings s where s.id;
  with batch as (
    select m.id from public.telegram_notifications m
    where m.status = 'pending'
      and (coalesce(p_tour_edits, false) or m.kind <> 'tour_edited')
    order by m.created_at, m.id
    limit greatest(coalesce(p_limit, 20), 1)
    for update skip locked
  ), claimed as (
    update public.telegram_notifications m
    set status = 'sending', attempts = m.attempts + 1, locked_at = now()
    from batch
    where m.id = batch.id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'dedupe_key', c.dedupe_key,
      'chat_id', c.chat_id, 'lang', c.lang, 'booking_id', c.booking_id, 'user_id', c.user_id,
      'data', c.data, 'site_url', _site)
    order by c.created_at, c.id), '[]'::jsonb)
  into _batch
  from claimed c;
  return _batch;
end
$function$;

revoke all on function public.telegram_notifications_claim(integer, boolean) from public, anon, authenticated;
grant execute on function public.telegram_notifications_claim(integer, boolean) to service_role;
