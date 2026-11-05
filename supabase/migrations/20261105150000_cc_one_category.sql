-- One kind per tour, and «Вокруг света» without places in Kyrgyzstan
-- (docs/catalog.md, «Один вид»; docs/world-tours.md).
--
-- 1) save_tour: two kinds or more — tour_one_category, nothing saved. A tour
--    of «Вокруг света» keeps no places in Kyrgyzstan (its route is countries
--    and cities). The definition is the live one with these two parts added.
-- 2) submit_tour_for_review, admin_publish_tour: a tour with two kinds or more
--    cannot go to review or be published (one saved before this rule).
-- 3) Data: the demo tours with several kinds keep the one that fits them
--    best (the first by the kinds' order when not listed); the tours of
--    «Вокруг света» lose their places in Kyrgyzstan. Organizers' own tours
--    keep their kinds: the form asks to choose one at the next edit.
--
-- Re-running changes nothing.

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
    raise exception 'organizer_required: Нужен профиль организатора' using errcode = '42501';
  end if;

  begin
    _duration := nullif(_data ->> 'duration_hours', '')::integer;
    _min := nullif(_data ->> 'min_participants', '')::integer;
    _max := nullif(_data ->> 'max_participants', '')::integer;
    _price := nullif(_data ->> 'price_kgs', '')::integer;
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
  if _price is null or _price < 0 or _price > 10000000 then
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

  _included := public.jsonb_text_list(_data -> 'included', 30, 200, 'included');
  _not_included := public.jsonb_text_list(_data -> 'not_included', 30, 200, 'not_included');
  _bring := public.jsonb_text_list(_data -> 'what_to_bring', 30, 200, 'what_to_bring');
  _photos := public.jsonb_text_list(_data -> 'photos', 10, 1000, 'photos');

  -- Photos must be the caller's own uploads in the tour-media bucket.
  _photo_prefix := '/storage/v1/object/public/tour-media/' || _uid::text || '/';
  for _i in 1 .. coalesce(array_length(_photos, 1), 0) loop
    if position(_photo_prefix in _photos[_i]) = 0 then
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

  if _tour_id is null then
    insert into public.tours (organizer_id, slug, title, price_kgs, status)
    values (_org, public.unique_tour_slug(_title), _title, _price, 'draft')
    returning * into _tour;
  else
    select * into _tour from public.tours
    where id = _tour_id and organizer_id = _org and deleted_at is null
    for update;
    if not found then
      raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002';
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
      raise exception 'tour_day_text_too_long: Слишком длинный текст в программе по дням' using errcode = '22023', hint = 'invalid_days';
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

  return _id;
end
$function$;

CREATE OR REPLACE FUNCTION public.submit_tour_for_review(_tour_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _tour public.tours%rowtype;
begin
  select * into _tour from public.tours
  where id = _tour_id and organizer_id = public.my_organizer_id() and deleted_at is null
  for update;
  if not found then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002';
  end if;
  if _tour.status not in ('draft', 'rejected') then
    raise exception 'tour_submit_not_allowed: Тур нельзя отправить на модерацию из статуса %', _tour.status
      using errcode = '42501', hint = 'transition_not_allowed';
  end if;
  if _tour.short_description is null or _tour.description is null
    or _tour.duration_hours is null or _tour.max_participants is null then
    raise exception 'tour_incomplete: Заполните обязательные поля тура' using errcode = '22023', hint = 'incomplete';
  end if;
  if not exists (select 1 from public.tour_media m where m.tour_id = _tour.id) then
    raise exception 'tour_no_photos: Добавьте хотя бы одно фото' using errcode = '22023', hint = 'no_photos';
  end if;
  if (select count(*) from public.tour_categories c where c.tour_id = _tour.id) > 1 then
    raise exception 'tour_one_category: У тура может быть только один вид' using errcode = '22023', hint = 'one_category';
  end if;
  -- Место в Кыргызстане или страна маршрута (тур «Вокруг света»).
  if not exists (select 1 from public.tour_locations l where l.tour_id = _tour.id)
    and not exists (select 1 from public.tour_stops s where s.tour_id = _tour.id) then
    raise exception 'tour_no_locations: Укажите хотя бы одно место или страну' using errcode = '22023', hint = 'no_locations';
  end if;
  -- Requests arrive in Telegram: without the bot the organizer would miss them.
  if public.telegram_required_for_organizers() and not public.telegram_connected(auth.uid()) then
    raise exception 'telegram_not_connected: Подключите Telegram, чтобы получать заявки' using errcode = '42501', hint = 'telegram_not_connected';
  end if;

  update public.tours set status = 'pending_review', rejection_reason = null where id = _tour.id;
end
$function$;

CREATE OR REPLACE FUNCTION public.admin_publish_tour(_tour_id uuid)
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
  if (select count(*) from public.tour_categories c where c.tour_id = _tour.id) > 1 then
    raise exception 'tour_one_category: У тура может быть только один вид' using errcode = '22023', hint = 'one_category';
  end if;
  -- Место в Кыргызстане или страна маршрута (тур «Вокруг света»).
  if not exists (select 1 from public.tour_locations l where l.tour_id = _tour.id)
    and not exists (select 1 from public.tour_stops s where s.tour_id = _tour.id) then
    raise exception 'tour_no_locations: Укажите хотя бы одно место или страну' using errcode = '22023', hint = 'no_locations';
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

-- 3) Data.
with plan (slug, keep) as (values
  ('ala-archa-easy-hike', 'hiking'),
  ('issyk-kul-circle-5-days', 'lakes'),
  ('ala-archa-ak-sai-full-day', 'mountain-tours'),
  ('karakol-ala-kul-altyn-arashan-trek', 'hiking'),
  ('sonkul-horseback-from-kochkor', 'horseback-tours'),
  ('sonkul-jeep-from-bishkek', 'road-trips'),
  ('khan-tengri-base-camp', 'mountain-tours'),
  ('sary-chelek-lakes', 'hiking'),
  ('sonkul-trek-yurt-4-days', 'hiking')
),
multi as (
  select t.id, t.slug
  from public.tours t
  where t.is_demo and t.deleted_at is null
    and (select count(*) from public.tour_categories tc where tc.tour_id = t.id) > 1
),
keep as (
  select m.id as tour_id,
    coalesce(
      (select tc.category_id
         from plan p
         join public.categories c on c.slug = p.keep
         join public.tour_categories tc on tc.tour_id = m.id and tc.category_id = c.id
        where p.slug = m.slug),
      (select tc.category_id
         from public.tour_categories tc
         join public.categories c on c.id = tc.category_id
        where tc.tour_id = m.id
        order by c.sort_order, c.name_ru
        limit 1)) as category_id
  from multi m
)
delete from public.tour_categories tc
using keep k
where tc.tour_id = k.tour_id and tc.category_id <> k.category_id;

delete from public.tour_locations tl
using public.tour_categories tc, public.categories c
where tc.tour_id = tl.tour_id and c.id = tc.category_id and c.slug = 'type-agencies';
