-- Четыре ошибки базы из проверки здоровья 23.12.2026 (docs/health-audit.md).
--
--   1. HA-0077. Аккаунт удалён, а имя, телефон, почта и комментарий человека
--      оставались в очередях сообщений организатору, магазину, команде и
--      друзьям. Теперь они уходят вместе с аккаунтом (docs/account-deletion.md),
--      а у тех, кто удалился раньше, стираются один раз здесь.
--   2. HA-0081. Заблокированному контакты на сайте не видны, но бот и письма их
--      присылали (docs/dual-mode.md). Теперь не присылают.
--   3. HA-0085. Файл фото, с которым конкурсная работа уже принята, можно было
--      удалить. Теперь — только неотправленный (docs/contests.md).
--   4. HA-0094. Владелец отменил принятую заявку, когда гость уже заехал: гость
--      терял адрес и право на отзыв. Теперь они остаются (docs/hotels.md).

-- ====================================================================
-- 1. Очереди сообщений после удаления аккаунта
-- ====================================================================
-- Сообщения самого человека уходят каскадом. Здесь — те, где о нём пишут
-- другим: заявка в них остаётся, как и сама заявка, без человека. Письма о его
-- заявках удаляет delete_own_account(), о жилье — _profiles_forget_hotels и
-- _profiles_forget_hotel_messages, переписку — _bookings_chat_forget,
-- _friend_chats_forget и _team_chats_forget. Новая очередь — сюда же: пока её
-- здесь нет, cc_account_deletion_test.sql падает.
create or replace function public._profiles_forget_queues()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  update public.telegram_notifications n
  set data = n.data - array['tourist_phone', 'tourist_email', 'comment', 'group'] || '{"tourist_name": "Аккаунт удалён"}'::jsonb
  where n.booking_id in (select b.id from public.bookings b where b.tourist_id = old.id);
  delete from public.push_notifications n
  where n.data ->> 'booking_id' in (select b.id::text from public.bookings b where b.tourist_id = old.id);

  -- Заявка друга на всю группу: в ней имена тех, кто едет.
  update public.telegram_notifications n
  set data = n.data - 'group'
  where n.data ? 'group' and n.booking_id in (select b.id from public.bookings b
    join public.group_trip_members m on m.trip_id = b.group_trip_id where m.user_id = old.id);
  update public.booking_emails e
  set data = e.data - 'group'
  where e.data ? 'group' and e.booking_id in (select b.id from public.bookings b
    join public.group_trip_members m on m.trip_id = b.group_trip_id where m.user_id = old.id);

  update public.telegram_shop_notifications n
  set data = n.data - array['phone', 'comment'] || '{"name": "Аккаунт удалён"}'::jsonb
  where n.kind = 'shop_request_new'
    and n.request_id in (select r.id from public.shop_requests r where r.user_id = old.id);
  delete from public.telegram_shop_notifications n
  where n.kind = 'shop_application_new'
    and n.data ->> 'application_id' in (select a.id::text from public.shop_seller_applications a where a.user_id = old.id);

  delete from public.telegram_social_notifications n
  where n.dedupe_key in (select 'social:' || s.id from public.social_notifications s where s.actor_id = old.id);

  -- Письма покупателю eSIM: заказ остаётся без аккаунта, адрес — нет.
  delete from public.esim_emails e
  where e.kind in ('order_ready', 'order_failed')
    and e.order_id in (select o.id from public.esim_orders o where o.user_id = old.id);
  -- Письма команде о том же заказе остаются без адреса.
  update public.esim_emails e
  set data = e.data - 'email'
  where e.data ? 'email' and e.order_id in (select o.id from public.esim_orders o where o.user_id = old.id);
  return old;
end
$function$;
revoke all on function public._profiles_forget_queues() from public, anon, authenticated;

drop trigger if exists profiles_forget_queues on public.profiles;
create trigger profiles_forget_queues before delete on public.profiles
  for each row execute function public._profiles_forget_queues();

-- Один раз — о тех, кто удалился раньше: их заявки уже подписаны «Аккаунт
-- удалён», а сообщения о них — ещё нет.
update public.telegram_notifications n
set data = n.data - array['tourist_phone', 'tourist_email', 'comment', 'group'] || '{"tourist_name": "Аккаунт удалён"}'::jsonb
from public.bookings b
where b.id = n.booking_id and b.tourist_id is null and b.contact_name = 'Аккаунт удалён';
delete from public.push_notifications n
using public.bookings b
where b.id::text = n.data ->> 'booking_id' and b.tourist_id is null and b.contact_name = 'Аккаунт удалён';
update public.telegram_shop_notifications n
set data = n.data - array['phone', 'comment'] || '{"name": "Аккаунт удалён"}'::jsonb
from public.shop_requests r
where n.kind = 'shop_request_new' and r.id = n.request_id and r.user_id is null and r.name = 'Аккаунт удалён';
delete from public.telegram_shop_notifications n
where n.kind = 'shop_application_new'
  and not exists (select 1 from public.shop_seller_applications a where a.id::text = n.data ->> 'application_id');
delete from public.telegram_social_notifications n
where n.dedupe_key like 'social:%'
  and not exists (select 1 from public.social_notifications s where 'social:' || s.id = n.dedupe_key);
delete from public.esim_emails e
using public.esim_orders o
where o.id = e.order_id and o.user_id is null and e.kind in ('order_ready', 'order_failed');
update public.esim_emails e
set data = e.data - 'email'
from public.esim_orders o
where o.id = e.order_id and o.user_id is null and e.data ? 'email';
-- Кто из группы друга удалился раньше, уже не узнать. Отправленное и
-- неудавшееся второй раз не уходит, поэтому имена группы из него убираются у всех.
update public.telegram_notifications n set data = n.data - 'group' where n.status in ('sent', 'failed') and n.data ? 'group';
update public.booking_emails e set data = e.data - 'group' where e.status in ('sent', 'failed') and e.data ? 'group';

-- ====================================================================
-- 2. Заблокированному аккаунту не пишут
-- ====================================================================
-- Тело — из 20261119180000_cc_shop.sql, добавлена проверка аккаунта. Отсюда
-- берут чат магазин и «Отели»; заблокированному владельцу жилья писать некуда —
-- отвечает команда (_hotel_host_reachable).
CREATE OR REPLACE FUNCTION public.shop_chat_of(_user uuid)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select a.chat_id from public.telegram_accounts a
  where a.user_id = _user and a.chat_id is not null and a.bot_can_message
    and a.notify_bookings and a.bot_blocked_at is null
    and public.is_active_user(_user)
$function$;

-- Тело — из drizzle/migrations/0027_cc_telegram.sql, добавлена проверка аккаунта.
CREATE OR REPLACE FUNCTION public.booking_notify(_kind text, _booking_id uuid, _user_id uuid, _email text, _lang text, _data jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _a public.telegram_accounts%rowtype;
begin
  -- Заблокированному — ничего; гость без аккаунта (_user_id пуст) письмо получает.
  if _user_id is not null and not public.is_active_user(_user_id) then
    return;
  end if;
  if _email is not null
    and (_user_id is null or coalesce((select p.notify_email from public.profiles p where p.id = _user_id), true)) then
    insert into public.booking_emails (dedupe_key, kind, booking_id, to_email, lang, data)
    values (_kind || ':' || _booking_id, _kind, _booking_id, _email, _lang, _data)
    on conflict (dedupe_key) do nothing;
  end if;
  if _user_id is not null then
    select * into _a from public.telegram_accounts a where a.user_id = _user_id;
    if found and _a.chat_id is not null and _a.bot_can_message and _a.notify_bookings and _a.bot_blocked_at is null then
      insert into public.telegram_notifications (dedupe_key, kind, booking_id, user_id, chat_id, lang, data)
      values (_kind || ':' || _booking_id, _kind, _booking_id, _user_id, _a.chat_id, _lang, _data)
      on conflict (dedupe_key) do nothing;
    end if;
  end if;
end
$function$;

-- Тело — из 20261118120000_cc_telegram_trip_reminder.sql, добавлена проверка аккаунта.
CREATE OR REPLACE FUNCTION public.telegram_trip_reminders_enqueue()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _tomorrow date := (now() at time zone 'Asia/Bishkek')::date + 1;
  _n integer;
begin
  insert into public.telegram_notifications (dedupe_key, kind, booking_id, user_id, chat_id, lang, data)
  select 'trip_reminder:' || b.id, 'trip_reminder', b.id, b.tourist_id, a.chat_id,
    coalesce(b.language, 'ru'),
    jsonb_build_object(
      'tour_title', t.title,
      'tour_slug', t.slug,
      'organizer_name', o.display_name,
      'desired_date', b.desired_date,
      'participants', b.participants_count,
      'phone', o.phone,
      'whatsapp', o.whatsapp,
      'telegram', o.telegram,
      'what_to_bring', to_jsonb(coalesce(t.what_to_bring[1:8], '{}'::text[]))
    )
  from public.bookings b
  join public.tours t on t.id = b.tour_id
  join public.organizer_profiles o on o.id = t.organizer_id
  join public.telegram_accounts a on a.user_id = b.tourist_id
  where b.status = 'accepted'
    and b.desired_date = _tomorrow
    and not coalesce(b.is_demo, false)
    and not coalesce(t.is_demo, false)
    and not coalesce(o.is_demo, false)
    and a.chat_id is not null
    and a.bot_can_message
    and a.notify_bookings
    and a.bot_blocked_at is null
    and public.is_active_user(b.tourist_id)
  on conflict (dedupe_key) do nothing;
  get diagnostics _n = row_count;
  return _n;
end
$function$;

-- ====================================================================
-- 3. Фото конкурсной работы
-- ====================================================================
create or replace function public.contest_photo_used(_path text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.contest_entries e where e.photo_path = _path)
$$;
revoke all on function public.contest_photo_used(text) from public, anon, authenticated;
-- Права файлов проверяются от имени того, кто удаляет.
grant execute on function public.contest_photo_used(text) to authenticated;

drop policy if exists "contest entries own delete" on storage.objects;
create policy "contest entries own delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'contest-entries'
    and ((storage.foldername(name))[2] = auth.uid()::text or public.contest_is_admin())
    and not public.contest_photo_used(name)
  );

-- ====================================================================
-- 4. Владелец отменил, когда гость уже заехал
-- ====================================================================
-- После заезда гость отменить не может, владелец — может до дня выезда. Для
-- гостя это всё равно поездка: адрес и отзыв — как у принятой заявки.
create or replace function public._hotel_guest_stayed(r public.hotel_requests)
returns boolean
language sql
stable
set search_path = public
as $$
  select coalesce(r.status = 'accepted'
    or (r.status = 'cancelled' and r.cancelled_by = 'host'
      and (r.status_at at time zone 'Asia/Bishkek')::date >= r.check_in), false)
$$;
revoke all on function public._hotel_guest_stayed(public.hotel_requests) from public, anon, authenticated;

-- Тело — из 20261223040000_cc_hotels.sql: «принята» заменена на _hotel_guest_stayed,
-- у отзыва новое поле can_edit.
CREATE OR REPLACE FUNCTION public._hotel_request_json(r hotel_requests, _lang text, _for text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'id', r.id,
    'hotel_id', r.hotel_id,
    'unit_id', r.unit_id,
    'hotel_title', r.hotel_title,
    'unit_title', r.unit_title,
    'price_basis', r.price_basis,
    'meals', r.meals,
    'check_in', r.check_in,
    'check_out', r.check_out,
    'nights', r.nights,
    'quantity', r.quantity,
    'guests', r.guests,
    'night_prices', to_jsonb(r.night_prices),
    'total', r.total,
    'status', r.status,
    'cancelled_by', r.cancelled_by,
    'host_message', r.host_message,
    'status_at', r.status_at,
    'created_at', r.created_at,
    'review', (select jsonb_build_object('id', v.id, 'rating', v.rating, 'text', v.text, 'reply', v.reply,
        'status', v.status, 'created_at', v.created_at,
        -- Тот же срок, что в update_hotel_review.
        'can_edit', v.created_at >= now() - interval '7 days')
      from public.hotel_reviews v where v.request_id = r.id)
  ) || case when _for = 'guest' then jsonb_build_object(
    'hotel', public._hotel_card(h, _lang),
    'unit', jsonb_build_object('kind', u.kind, 'title', public.shop_text(_lang, u.title, u.title_en, u.title_ky)),
    'can_cancel', r.status = 'new' or (r.status = 'accepted' and r.check_in > public._hotel_today()),
    'can_review', public._hotel_guest_stayed(r) and r.check_out <= public._hotel_today() and r.check_out > public._hotel_today() - 60
      and not exists (select 1 from public.hotel_reviews v where v.request_id = r.id),
    -- Адрес, точная точка и связь с владельцем — когда заявку приняли.
    'contacts', case when public._hotel_guest_stayed(r) then jsonb_build_object('address', h.address, 'place', h.place,
      'lat', h.lat, 'lng', h.lng, 'whatsapp', coalesce(h.whatsapp, s.whatsapp), 'host_name', s.name,
      'check_in_time', to_char(h.check_in_time, 'HH24:MI'), 'check_out_time', to_char(h.check_out_time, 'HH24:MI')) end)
  else jsonb_build_object('hotel_slug', h.slug, 'name', r.name, 'phone', r.phone, 'comment', r.comment, 'lang', r.lang,
    -- День заезда наступил — принять уже нельзя, хотя hotels_expire() её ещё не закрыла.
    'can_accept', r.status = 'new' and r.check_in > public._hotel_today()) end
  from public.hotels h
  join public.hotel_hosts s on s.id = h.host_id
  join public.hotel_units u on u.id = r.unit_id
  where h.id = r.hotel_id
$function$;

-- Тело — из 20261223040000_cc_hotels.sql, «принята» заменена на _hotel_guest_stayed.
CREATE OR REPLACE FUNCTION public.submit_hotel_review(p_request uuid, p_rating integer, p_text text DEFAULT NULL::text, p_lang text DEFAULT 'ru'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _uid uuid := public.assert_active_user();
  _r public.hotel_requests;
  _h public.hotels;
  _text text;
  _today date := public._hotel_today();
  _id uuid;
begin
  perform public._hotel_rating_lock((select r.hotel_id from public.hotel_requests r where r.id = p_request and r.user_id = _uid));
  select * into _r from public.hotel_requests r where r.id = p_request and r.user_id = _uid for update;
  if not found then
    raise exception 'hotels_request_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'hotels_request_not_found';
  end if;
  if not public._hotel_guest_stayed(_r) or _r.check_out > _today then
    raise exception 'hotels_review_not_yet: Отзыв можно оставить после выезда по принятой заявке'
      using errcode = '42501', hint = 'hotels_review_not_yet';
  end if;
  if _r.check_out <= _today - 60 then
    raise exception 'hotels_review_too_late: Срок, когда можно оставить отзыв, истёк' using errcode = '42501', hint = 'hotels_review_too_late';
  end if;
  -- Заявка заблокирована: второй отзыв по ней дождётся первого и увидит его.
  if exists (select 1 from public.hotel_reviews v where v.request_id = _r.id) then
    raise exception 'hotels_review_duplicate: Вы уже оставили отзыв по этой заявке' using errcode = '23505', hint = 'hotels_review_duplicate';
  end if;
  _text := public._hotel_review_text(p_rating, p_text);
  insert into public.hotel_reviews (request_id, hotel_id, user_id, rating, text, lang)
  values (_r.id, _r.hotel_id, _uid, p_rating, _text, public.shop_lang(p_lang))
  returning id into _id;
  select * into _h from public.hotels h where h.id = _r.hotel_id;
  perform public.shop_account_notify((select s.user_id from public.hotel_hosts s where s.id = _h.host_id),
    'hotel_review_new', 'hotel_review:' || _id, 'ru', jsonb_build_object('review_id', _id, 'rating', p_rating,
      'text', _text, 'hotel_id', _h.id, 'hotel_title', _h.title, 'hotel_slug', _h.slug));
  return _id;
end
$function$;

insert into public.cc_migration_marks(name) values ('20261224120000_cc_health_fixes') on conflict do nothing;
