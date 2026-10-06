-- Stable error codes: every error a person can see starts with a code, then
-- the Russian text: «own_tour_booking: Нельзя оставить заявку на собственный тур».
-- The interface translates by the code (the part before the first «: »);
-- `hint` keeps its old value, so today's error messages in the UI stay as they
-- are. All codes are listed in docs/i18n.md.
--
-- Only the raise lines change; the functions are otherwise the same
-- (create or replace keeps their grants).

create or replace function public.assert_active_user()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _uid uuid := auth.uid();
begin
  if _uid is null then
    raise exception 'auth_required: Нужно войти в аккаунт' using errcode = '42501', hint = 'not_authenticated';
  end if;
  if not public.is_active_user(_uid) then
    raise exception 'account_blocked: Аккаунт заблокирован' using errcode = '42501', hint = 'blocked';
  end if;
  return _uid;
end
$function$;

create or replace function public.assert_admin()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_admin() then
    raise exception 'admin_only: Только для администратора' using errcode = '42501', hint = 'forbidden';
  end if;
  return auth.uid();
end
$function$;

create or replace function public.become_organizer(display_name text, type text DEFAULT 'individual'::text, region_id uuid DEFAULT NULL::uuid, city text DEFAULT NULL::text, description text DEFAULT NULL::text, logo_url text DEFAULT NULL::text, phone text DEFAULT NULL::text, whatsapp text DEFAULT NULL::text, telegram text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _uid uuid := public.assert_active_user();
  _name text := btrim(coalesce(become_organizer.display_name, ''));
  _type text := coalesce(nullif(btrim(coalesce(become_organizer.type, '')), ''), 'individual');
  _description text := nullif(btrim(coalesce(become_organizer.description, '')), '');
  _id uuid;
begin
  if exists (select 1 from public.organizer_profiles o where o.user_id = _uid) then
    raise exception 'organizer_exists: Профиль организатора уже создан' using errcode = '23505', hint = 'already_organizer';
  end if;
  if char_length(_name) < 2 or char_length(_name) > 120 then
    raise exception 'organizer_invalid_name: Укажите название или имя организатора — от 2 до 120 символов'
      using errcode = '22023', hint = 'invalid_display_name';
  end if;
  if _type not in ('individual', 'company') then
    raise exception 'organizer_invalid_type: Тип организатора: individual (частный гид) или company (компания)'
      using errcode = '22023', hint = 'invalid_type';
  end if;
  if become_organizer.region_id is not null
    and not exists (select 1 from public.regions r where r.id = become_organizer.region_id) then
    raise exception 'organizer_invalid_region: Регион не найден' using errcode = '22023', hint = 'invalid_region';
  end if;
  if char_length(coalesce(_description, '')) > 1000 then
    raise exception 'organizer_invalid_description: Описание — не больше 1000 символов' using errcode = '22023', hint = 'invalid_description';
  end if;
  if char_length(coalesce(become_organizer.city, '')) > 120
    or char_length(coalesce(become_organizer.phone, '')) > 40
    or char_length(coalesce(become_organizer.whatsapp, '')) > 40
    or char_length(coalesce(become_organizer.telegram, '')) > 64
    or char_length(coalesce(become_organizer.logo_url, '')) > 1000 then
    raise exception 'organizer_invalid_contacts: Слишком длинное значение в контактах' using errcode = '22023', hint = 'invalid_text';
  end if;

  insert into public.organizer_profiles
    (user_id, display_name, type, region_id, city, description, logo_url, phone, whatsapp, telegram)
  values (
    _uid, _name, _type, become_organizer.region_id,
    nullif(btrim(coalesce(become_organizer.city, '')), ''),
    _description,
    nullif(btrim(coalesce(become_organizer.logo_url, '')), ''),
    nullif(btrim(coalesce(become_organizer.phone, '')), ''),
    nullif(btrim(coalesce(become_organizer.whatsapp, '')), ''),
    nullif(btrim(coalesce(become_organizer.telegram, '')), '')
  )
  returning id into _id;

  update public.profiles p set active_mode = 'organizer' where p.id = _uid;

  return _id;
exception
  when unique_violation then
    raise exception 'organizer_exists: Профиль организатора уже создан' using errcode = '23505', hint = 'already_organizer';
end
$function$;

create or replace function public.set_active_mode(mode text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _uid uuid := public.assert_active_user();
begin
  if set_active_mode.mode is null or set_active_mode.mode not in ('tourist', 'organizer') then
    raise exception 'invalid_mode: Неизвестный режим. Допустимые значения: tourist, organizer'
      using errcode = '22023', hint = 'invalid_mode';
  end if;
  if set_active_mode.mode = 'organizer' and not public.is_organizer() then
    raise exception 'mode_not_organizer: Режим организатора станет доступен после создания профиля организатора'
      using errcode = '42501', hint = 'not_organizer';
  end if;

  update public.profiles p set active_mode = set_active_mode.mode where p.id = _uid;
end
$function$;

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
    raise exception 'email_not_confirmed: Сначала подтвердите email' using errcode = '42501', hint = 'email_not_confirmed';
  end if;

  select * into _tour from public.tours t where t.id = create_booking.tour_id;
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
  if create_booking.desired_date is null or create_booking.desired_date < _tomorrow then
    raise exception 'booking_invalid_date: Выберите дату не раньше завтрашнего дня' using errcode = '22023', hint = 'invalid_date';
  end if;

  _max := coalesce(_tour.max_participants, 50);
  if create_booking.participants_count is null
    or create_booking.participants_count < 1
    or create_booking.participants_count > _max then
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
    desired_date, participants_count, comment, status, status_changed_at, language
  ) values (
    _tour.id, _uid, _name, _phone, _email,
    create_booking.desired_date, create_booking.participants_count, _comment, 'new', now(), _lang
  )
  returning id into _id;

  return _id;
exception
  when unique_violation then
    raise exception 'booking_duplicate: Вы уже отправили заявку на этот тур' using errcode = '23505', hint = 'duplicate';
end
$function$;

create or replace function public.change_booking_status(booking_id uuid, new_status text, reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _uid uuid := public.assert_active_user();
  _b public.bookings%rowtype;
  _is_tourist boolean;
  _is_organizer boolean;
  _reason text := nullif(btrim(coalesce(change_booking_status.reason, '')), '');
  _today date := (now() at time zone 'Asia/Bishkek')::date;
  _allowed boolean := false;
begin
  select * into _b from public.bookings b where b.id = change_booking_status.booking_id for update;
  if not found then
    raise exception 'booking_not_found: Заявка не найдена' using errcode = 'P0002';
  end if;

  _is_tourist := _b.tourist_id is not distinct from _uid;
  _is_organizer := public.tour_owner_id(_b.tour_id) is not distinct from _uid;
  if not (_is_tourist or _is_organizer) then
    -- Same error as a missing row: don't reveal other people's bookings.
    raise exception 'booking_not_found: Заявка не найдена' using errcode = 'P0002';
  end if;
  if _is_tourist and _is_organizer then
    raise exception 'own_tour_booking_status: Нельзя быть одновременно туристом и организатором одной заявки'
      using errcode = '42501', hint = 'own_tour';
  end if;

  _allowed := case
    when _b.status = 'new' and new_status in ('accepted', 'rejected') then _is_organizer
    when _b.status = 'new' and new_status = 'cancelled' then _is_tourist
    when _b.status = 'accepted' and new_status = 'cancelled' then _is_tourist or _is_organizer
    when _b.status = 'accepted' and new_status = 'completed' then _is_tourist or _is_organizer
    else false
  end;
  if not _allowed then
    raise exception 'booking_transition_not_allowed: Нельзя перевести заявку из статуса % в %', _b.status, new_status
      using errcode = '42501', hint = 'transition_not_allowed';
  end if;

  if new_status = 'completed' and _today < _b.desired_date then
    raise exception 'booking_too_early: Заявку можно завершить не раньше %', _b.desired_date
      using errcode = '22023', hint = 'too_early';
  end if;

  if new_status in ('rejected', 'cancelled') then
    if _reason is null then
      raise exception 'booking_reason_required: Укажите причину' using errcode = '22023', hint = 'reason_required';
    end if;
    if char_length(_reason) > 500 then
      raise exception 'booking_reason_too_long: Причина слишком длинная' using errcode = '22023', hint = 'reason_too_long';
    end if;
  end if;

  update public.bookings b set
    status = new_status,
    status_changed_at = now(),
    cancel_reason = case when new_status in ('rejected', 'cancelled') then _reason else b.cancel_reason end
  where b.id = _b.id;
end
$function$;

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
  if exists (select 1 from public.reviews r where r.booking_id = _b.id) then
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

create or replace function public.update_review(review_id uuid, rating integer, text text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _uid uuid := public.assert_active_user();
  _r public.reviews%rowtype;
  _text text := btrim(coalesce(update_review.text, ''));
begin
  select * into _r from public.reviews r where r.id = update_review.review_id for update;
  if not found or _r.tourist_id is distinct from _uid then
    raise exception 'review_not_found: Отзыв не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _r.created_at < now() - interval '7 days' then
    raise exception 'review_edit_too_late: Срок, когда можно изменить отзыв, истёк' using errcode = '42501', hint = 'too_late';
  end if;
  if update_review.rating is null or update_review.rating not between 1 and 5 then
    raise exception 'review_invalid_rating: Поставьте оценку от 1 до 5' using errcode = '22023', hint = 'invalid_rating';
  end if;
  if char_length(_text) < 20 or char_length(_text) > 2000 then
    raise exception 'review_invalid_text: Текст отзыва — от 20 до 2000 символов' using errcode = '22023', hint = 'invalid_text';
  end if;

  update public.reviews r set rating = update_review.rating, text = _text
  where r.id = _r.id;
end
$function$;

create or replace function public.reply_to_review(review_id uuid, reply text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _uid uuid := public.assert_active_user();
  _r public.reviews%rowtype;
  _reply text := btrim(coalesce(reply_to_review.reply, ''));
begin
  select * into _r from public.reviews r where r.id = reply_to_review.review_id for update;
  if not found or _r.organizer_id is distinct from public.current_organizer_id() then
    raise exception 'review_not_found: Отзыв не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _r.organizer_reply is not null then
    raise exception 'reply_duplicate: Ответ на этот отзыв уже есть' using errcode = '23505', hint = 'duplicate';
  end if;
  if char_length(_reply) < 1 or char_length(_reply) > 1000 then
    raise exception 'reply_invalid_text: Ответ — от 1 до 1000 символов' using errcode = '22023', hint = 'invalid_text';
  end if;

  update public.reviews r set organizer_reply = _reply, organizer_replied_at = now()
  where r.id = _r.id;
end
$function$;

create or replace function public.report_review(_review_id uuid, _reason text, _comment text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _uid uuid := public.assert_active_user();
  _comment_clean text := nullif(btrim(coalesce(_comment, '')), '');
begin
  if not exists (select 1 from public.reviews r where r.id = _review_id and r.status = 'published') then
    raise exception 'review_not_found: Отзыв не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _reason is null or _reason not in ('insult', 'spam', 'off_topic', 'other') then
    raise exception 'report_invalid_reason: Выберите причину жалобы' using errcode = '22023', hint = 'invalid_reason';
  end if;
  if _reason = 'other' and _comment_clean is null then
    raise exception 'report_comment_required: Опишите, что не так' using errcode = '22023', hint = 'comment_required';
  end if;
  if char_length(coalesce(_comment_clean, '')) > 1000 then
    raise exception 'report_comment_too_long: Комментарий слишком длинный' using errcode = '22023', hint = 'invalid_comment';
  end if;

  insert into public.review_reports (review_id, reporter_id, reason, comment)
  values (_review_id, _uid, _reason, _comment_clean);
exception
  when unique_violation then
    raise exception 'report_duplicate: Вы уже пожаловались на этот отзыв' using errcode = '23505', hint = 'duplicate';
end
$function$;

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

create or replace function public.jsonb_text_list(_value jsonb, _max_items integer, _max_len integer, _field text)
 RETURNS text[]
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
declare
  _result text[] := '{}';
  _item text;
begin
  if _value is null or jsonb_typeof(_value) = 'null' then
    return _result;
  end if;
  if jsonb_typeof(_value) <> 'array' then
    raise exception 'list_invalid: Поле % должно быть списком', _field using errcode = '22023', hint = 'invalid_' || _field;
  end if;
  for _item in select btrim(x) from jsonb_array_elements_text(_value) as x loop
    if _item <> '' then
      if char_length(_item) > _max_len then
        raise exception 'list_item_too_long: Слишком длинный пункт в поле %', _field using errcode = '22023', hint = 'invalid_' || _field;
      end if;
      _result := _result || _item;
    end if;
  end loop;
  if coalesce(array_length(_result, 1), 0) > _max_items then
    raise exception 'list_too_many_items: Слишком много пунктов в поле %', _field using errcode = '22023', hint = 'invalid_' || _field;
  end if;
  return _result;
end
$function$;

create or replace function public.submit_tour_for_review(_tour_id uuid)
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
  if not exists (select 1 from public.tour_locations l where l.tour_id = _tour.id) then
    raise exception 'tour_no_locations: Укажите хотя бы одно место' using errcode = '22023', hint = 'no_locations';
  end if;

  update public.tours set status = 'pending_review', rejection_reason = null where id = _tour.id;
end
$function$;

create or replace function public.set_tour_hidden(_tour_id uuid, _hidden boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _org uuid := public.my_organizer_id();
  _tour public.tours%rowtype;
begin
  select * into _tour from public.tours
  where id = _tour_id and organizer_id = _org and deleted_at is null
  for update;
  if not found then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002';
  end if;

  if _hidden then
    if _tour.status <> 'published' then
      raise exception 'tour_hide_not_allowed: Скрыть можно только опубликованный тур' using errcode = '22023';
    end if;
    update public.tours set status = 'hidden' where id = _tour_id;
  else
    if _tour.status <> 'hidden' or _tour.published_at is null or _tour.edited_after_review
      or _tour.admin_hidden_reason is not null then
      raise exception 'tour_show_not_allowed: Тур нельзя показать без модерации' using errcode = '22023';
    end if;
    update public.tours set status = 'published' where id = _tour_id;
  end if;
end
$function$;

create or replace function public.soft_delete_tour(_tour_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update public.tours set deleted_at = now()
  where id = _tour_id and organizer_id = public.my_organizer_id() and deleted_at is null;
  if not found then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002';
  end if;
end
$function$;

create or replace function public.delete_own_account()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _uid uuid := public.assert_active_user();
begin
  if exists (select 1 from public.profiles p where p.id = _uid and p.is_admin) then
    raise exception 'admin_account_delete: Аккаунт администратора здесь удалить нельзя' using errcode = '42501', hint = 'admin';
  end if;
  delete from auth.users where id = _uid;
end
$function$;

create or replace function public.admin_change_booking_status(_booking_id uuid, _new_status text, _comment text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _b public.bookings%rowtype;
  _comment_clean text := nullif(btrim(coalesce(_comment, '')), '');
begin
  perform public.assert_admin();
  if _new_status is null or _new_status not in ('new', 'accepted', 'rejected', 'completed', 'cancelled') then
    raise exception 'admin_invalid_status: Недопустимый статус' using errcode = '22023', hint = 'invalid_status';
  end if;
  if _comment_clean is null then
    raise exception 'admin_comment_required: Укажите комментарий' using errcode = '22023', hint = 'reason_required';
  end if;
  if char_length(_comment_clean) > 500 then
    raise exception 'admin_comment_too_long: Комментарий слишком длинный' using errcode = '22023', hint = 'reason_too_long';
  end if;

  select * into _b from public.bookings b where b.id = _booking_id for update;
  if not found then
    raise exception 'booking_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _b.status = _new_status then
    raise exception 'admin_same_status: У заявки уже этот статус' using errcode = '22023', hint = 'same_status';
  end if;

  update public.bookings b set
    status = _new_status,
    status_changed_at = now(),
    cancel_reason = case when _new_status in ('rejected', 'cancelled') then _comment_clean else b.cancel_reason end
  where b.id = _b.id;

  -- The history trigger has just added the entry (as 'system'); mark it as the admin's.
  update public.booking_status_history h
  set changed_by_role = 'admin', reason = _comment_clean
  where h.booking_id = _b.id and h.created_at = now() and h.to_status = _new_status;

  perform public.log_admin_action('booking.status', 'booking', _b.id,
    jsonb_build_object('status', _b.status),
    jsonb_build_object('status', _new_status, 'comment', _comment_clean));
end
$function$;

create or replace function public.admin_delete_tour(_tour_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _tour public.tours%rowtype;
begin
  perform public.assert_admin();

  select * into _tour from public.tours t
  where t.id = _tour_id and t.deleted_at is null
  for update;
  if not found then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002', hint = 'not_found';
  end if;

  update public.tours t set deleted_at = now() where t.id = _tour.id;

  perform public.log_admin_action('tour.delete', 'tour', _tour.id,
    jsonb_build_object('status', _tour.status),
    jsonb_build_object('status', _tour.status, 'deleted', true));
end
$function$;

create or replace function public.admin_dismiss_report(_report_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _rr public.review_reports%rowtype;
begin
  perform public.assert_admin();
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

create or replace function public.admin_publish_tour(_tour_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _tour public.tours%rowtype;
begin
  perform public.assert_admin();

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
  perform public.assert_admin();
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

create or replace function public.admin_save_category(_id uuid, _name_ru text, _name_en text, _icon text, _sort_order integer, _is_active boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _old public.categories%rowtype;
  _new public.categories%rowtype;
  _icon_clean text := nullif(btrim(coalesce(_icon, '')), '');
begin
  perform public.assert_admin();
  perform public.check_reference_names(_name_ru, _name_en);
  if char_length(coalesce(_icon_clean, '')) > 50 then
    raise exception 'category_invalid_icon: Слишком длинный значок' using errcode = '22023', hint = 'invalid_icon';
  end if;
  if _sort_order is null or _sort_order not between -10000 and 10000 then
    raise exception 'category_invalid_sort_order: Неверный порядок сортировки' using errcode = '22023', hint = 'invalid_sort_order';
  end if;

  if _id is null then
    insert into public.categories (name_ru, name_en, slug, icon, sort_order, is_active)
    values (btrim(_name_ru), btrim(_name_en), public.unique_reference_slug('categories', _name_en),
      _icon_clean, _sort_order, coalesce(_is_active, true))
    returning * into _new;
    perform public.log_admin_action('category.create', 'category', _new.id, null, to_jsonb(_new));
  else
    select * into _old from public.categories c where c.id = _id for update;
    if not found then
      raise exception 'category_not_found: Категория не найдена' using errcode = 'P0002', hint = 'not_found';
    end if;
    update public.categories c set
      name_ru = btrim(_name_ru), name_en = btrim(_name_en), icon = _icon_clean,
      sort_order = _sort_order, is_active = coalesce(_is_active, c.is_active)
    where c.id = _id
    returning * into _new;
    perform public.log_admin_action('category.update', 'category', _id, to_jsonb(_old), to_jsonb(_new));
  end if;
  return _new.id;
end
$function$;

create or replace function public.admin_save_location(_id uuid, _region_id uuid, _name_ru text, _name_en text, _synonyms text[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _old public.locations%rowtype;
  _new public.locations%rowtype;
  _syn text[];
begin
  perform public.assert_admin();
  perform public.check_reference_names(_name_ru, _name_en);
  if _region_id is null or not exists (select 1 from public.regions r where r.id = _region_id) then
    raise exception 'location_invalid_region: Регион не найден' using errcode = '22023', hint = 'invalid_region';
  end if;

  select coalesce(array_agg(s order by first_pos), '{}') into _syn
  from (
    select btrim(x) as s, min(ord) as first_pos
    from unnest(coalesce(_synonyms, '{}')) with ordinality as u(x, ord)
    where btrim(x) <> ''
    group by btrim(x)
  ) d;
  if coalesce(array_length(_syn, 1), 0) > 30
    or exists (select 1 from unnest(_syn) s where char_length(s) > 100) then
    raise exception 'location_invalid_synonyms: Проверьте синонимы' using errcode = '22023', hint = 'invalid_synonyms';
  end if;

  if _id is null then
    insert into public.locations (region_id, name_ru, name_en, slug, synonyms)
    values (_region_id, btrim(_name_ru), btrim(_name_en),
      public.unique_reference_slug('locations', _name_en), _syn)
    returning * into _new;
    perform public.log_admin_action('location.create', 'location', _new.id, null, to_jsonb(_new));
  else
    select * into _old from public.locations l where l.id = _id for update;
    if not found then
      raise exception 'location_not_found: Место не найдено' using errcode = 'P0002', hint = 'not_found';
    end if;
    update public.locations l set
      region_id = _region_id, name_ru = btrim(_name_ru), name_en = btrim(_name_en), synonyms = _syn
    where l.id = _id
    returning * into _new;
    perform public.log_admin_action('location.update', 'location', _id, to_jsonb(_old), to_jsonb(_new));
  end if;
  return _new.id;
end
$function$;

create or replace function public.admin_save_region(_id uuid, _name_ru text, _name_en text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _old public.regions%rowtype;
  _new public.regions%rowtype;
begin
  perform public.assert_admin();
  perform public.check_reference_names(_name_ru, _name_en);

  if _id is null then
    insert into public.regions (name_ru, name_en, slug)
    values (btrim(_name_ru), btrim(_name_en), public.unique_reference_slug('regions', _name_en))
    returning * into _new;
    perform public.log_admin_action('region.create', 'region', _new.id, null, to_jsonb(_new));
  else
    select * into _old from public.regions r where r.id = _id for update;
    if not found then
      raise exception 'region_not_found: Регион не найден' using errcode = 'P0002', hint = 'not_found';
    end if;
    update public.regions r set name_ru = btrim(_name_ru), name_en = btrim(_name_en)
    where r.id = _id
    returning * into _new;
    perform public.log_admin_action('region.update', 'region', _id, to_jsonb(_old), to_jsonb(_new));
  end if;
  return _new.id;
end
$function$;

create or replace function public.admin_set_admin(user_id uuid, value boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _admin uuid := public.assert_admin();
  _old boolean;
begin
  if admin_set_admin.value is null then
    raise exception 'admin_value_required: Не указано значение' using errcode = '22023', hint = 'invalid_value';
  end if;
  if admin_set_admin.user_id = _admin and not admin_set_admin.value then
    raise exception 'admin_self: Нельзя снять права администратора с самого себя' using errcode = '42501', hint = 'self';
  end if;

  select p.is_admin into _old from public.profiles p where p.id = admin_set_admin.user_id for update;
  if not found then
    raise exception 'user_not_found: Пользователь не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _old = admin_set_admin.value then
    return;
  end if;

  update public.profiles p set is_admin = admin_set_admin.value where p.id = admin_set_admin.user_id;

  perform public.log_admin_action('user.admin', 'user', admin_set_admin.user_id,
    jsonb_build_object('is_admin', _old), jsonb_build_object('is_admin', admin_set_admin.value));
end
$function$;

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
  perform public.assert_admin();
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
  perform public.assert_admin();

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

create or replace function public.admin_set_user_status(_user_id uuid, _status text, _reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _admin uuid := public.assert_admin();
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

create or replace function public.check_reference_names(_name_ru text, _name_en text)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
begin
  if char_length(btrim(coalesce(_name_ru, ''))) not between 1 and 100
    or char_length(btrim(coalesce(_name_en, ''))) not between 1 and 100 then
    raise exception 'reference_invalid_name: Название — от 1 до 100 символов' using errcode = '22023', hint = 'invalid_name';
  end if;
end
$function$;
