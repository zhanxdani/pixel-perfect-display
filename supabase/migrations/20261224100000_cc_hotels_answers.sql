-- «Отели»: ответ без Telegram (docs/hotels-plan.md, О6).
--
--   1. Гостю — письмо и уведомление на телефон: заявку приняли, отклонили,
--      отменили или на неё не ответили вовремя.
--   2. Владельцу — письмо о новой заявке и об отмене. Нет ни писем (адреса нет,
--      он не подтверждён, письма выключены), ни Telegram — отвечает команда, как
--      и раньше.
--   3. Сутки без ответа — одно напоминание тем же, кому пришла заявка:
--      hotels_remind(), расписание «hotels-remind».
--   4. Напоминание и «не ответили вовремя» приходят днём, с 8 до 24 по Бишкеку:
--      раньше «hotels-expire» срабатывал в 00:02 и будил бы гостя звонком.
--
-- Письма идут через booking_emails, уведомления — через push_notifications.
-- Прежние версии booking-emails и push-notify этих видов не получат: отправитель
-- просит их сам (p_hotels), так что миграция встаёт раньше кода.

-- ====================================================================
-- Очередь писем
-- ====================================================================
alter table public.booking_emails
  add column if not exists hotel_request_id uuid references public.hotel_requests (id) on delete cascade;
create index if not exists booking_emails_hotel_request_idx on public.booking_emails (hotel_request_id)
  where hotel_request_id is not null;

alter table public.booking_emails drop constraint if exists booking_emails_kind_check;
alter table public.booking_emails add constraint booking_emails_kind_check
  check (kind in ('booking_new', 'booking_accepted', 'booking_rejected',
    'booking_cancelled_by_tourist', 'booking_cancelled_by_organizer', 'booking_completed',
    'booking_reminder', 'tour_published', 'tour_rejected', 'xp_tourist_completed',
    'hotel_request_new', 'hotel_request_reminder', 'hotel_request_cancelled', 'hotel_request_status'));

-- О чём письмо: заявка на тур, тур или заявка на жильё — что-то одно.
alter table public.booking_emails drop constraint if exists booking_emails_subject_check;
alter table public.booking_emails add constraint booking_emails_subject_check
  check (case when kind like 'hotel\_request\_%'
    then hotel_request_id is not null and booking_id is null and tour_id is null
    else hotel_request_id is null
      and (booking_id is not null or (tour_id is not null and kind in ('tour_published', 'tour_rejected'))) end);

-- Тело — из 20261207130000_cc_xp_auto.sql, добавлен p_hotels.
drop function if exists public.booking_emails_claim(integer, boolean, boolean, boolean);
create or replace function public.booking_emails_claim(
  p_limit integer default 20,
  p_reminders boolean default false,
  p_tours boolean default false,
  -- The caller renders xp_tourist_completed (supabase/functions/booking-emails).
  p_xp_marks boolean default false,
  -- The caller renders the letters of «Отели».
  p_hotels boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _site text;
  _batch jsonb;
begin
  -- Stuck in «sending» for 15 minutes: try again.
  update public.booking_emails set status = 'pending', locked_at = null
  where status = 'sending' and locked_at < now() - interval '15 minutes';

  select s.site_url into _site from public.booking_email_settings s where s.id;
  with batch as (
    select m.id from public.booking_emails m
    where m.status = 'pending'
      and (coalesce(p_reminders, false) or m.kind <> 'booking_reminder')
      and (coalesce(p_tours, false) or m.kind not in ('tour_published', 'tour_rejected'))
      and (coalesce(p_xp_marks, false) or m.kind <> 'xp_tourist_completed')
      and (coalesce(p_hotels, false) or m.hotel_request_id is null)
    order by m.created_at, m.id
    limit greatest(coalesce(p_limit, 20), 1)
    for update skip locked
  ), claimed as (
    update public.booking_emails m
    set status = 'sending', attempts = m.attempts + 1, locked_at = now()
    from batch
    where m.id = batch.id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'dedupe_key', c.dedupe_key,
      'to', c.to_email, 'lang', c.lang, 'booking_id', c.booking_id, 'tour_id', c.tour_id,
      'data', c.data, 'site_url', _site)
    order by c.created_at, c.id), '[]'::jsonb)
  into _batch
  from claimed c;
  return _batch;
end
$$;
revoke all on function public.booking_emails_claim(integer, boolean, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.booking_emails_claim(integer, boolean, boolean, boolean, boolean) to service_role;

-- ====================================================================
-- Очередь уведомлений
-- ====================================================================
alter table public.push_notifications drop constraint if exists push_notifications_kind_check;
alter table public.push_notifications add constraint push_notifications_kind_check
  check (kind in ('booking_new', 'booking_accepted', 'booking_rejected', 'booking_cancelled',
    'chat_message', 'trip_reminder', 'seat_free', 'test', 'xp', 'hotel_request_status'));

-- Тело — из 20261222100000_cc_push_android.sql, добавлен p_hotels.
drop function if exists public.push_notifications_claim(integer);
create or replace function public.push_notifications_claim(
  p_limit integer default 20,
  -- The caller renders hotel_request_status (supabase/functions/push-notify).
  p_hotels boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _batch jsonb;
begin
  update public.push_notifications set status = 'pending', locked_at = null
  where status = 'sending' and locked_at < now() - interval '15 minutes';

  with batch as (
    select m.id from public.push_notifications m
    where m.status = 'pending'
      and (coalesce(p_hotels, false) or m.kind <> 'hotel_request_status')
      and (m.locked_at is null or m.locked_at < now() - make_interval(mins => m.attempts * m.attempts))
    order by m.created_at, m.id
    limit greatest(least(coalesce(p_limit, 20), 100), 1)
    for update skip locked
  ), claimed as (
    update public.push_notifications m
    set status = 'sending', attempts = m.attempts + 1, locked_at = now()
    from batch
    where m.id = batch.id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'data', c.data,
      'targets', to_jsonb(c.targets),
      'subscriptions', coalesce((
        select jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh,
            'auth', s.auth, 'lang', s.lang) order by s.created_at, s.id)
        from public.push_subscriptions s
        where s.user_id = c.user_id and 'web' = any (c.targets)), '[]'::jsonb),
      'devices', coalesce((
        select jsonb_agg(jsonb_build_object('id', d.id, 'token', d.token,
            'environment', d.environment, 'lang', d.lang) order by d.created_at, d.id)
        from public.push_devices d
        where d.user_id = c.user_id and d.platform = 'ios' and 'ios' = any (c.targets)), '[]'::jsonb),
      'android', coalesce((
        select jsonb_agg(jsonb_build_object('id', d.id, 'token', d.token, 'lang', d.lang)
          order by d.created_at, d.id)
        from public.push_devices d
        where d.user_id = c.user_id and d.platform = 'android' and 'android' = any (c.targets)), '[]'::jsonb))
    order by c.created_at, c.id), '[]'::jsonb)
  into _batch
  from claimed c;
  return _batch;
end
$$;
revoke all on function public.push_notifications_claim(integer, boolean) from public, anon, authenticated;
grant execute on function public.push_notifications_claim(integer, boolean) to service_role;

-- ====================================================================
-- Кому и как пишем
-- ====================================================================
-- Адрес для писем: настоящий и подтверждённый — иначе имя и телефон гостя могут
-- уйти чужому человеку; письма не выключены, аккаунт не заблокирован.
create or replace function public._hotel_email_of(_user uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select public.booking_email_of(p.id) from public.profiles p
  where p.id = _user and p.notify_email and coalesce(public.is_active_user(p.id), false)
    and exists (select 1 from auth.users u where u.id = p.id and u.email_confirmed_at is not null)
$$;

-- Письмо о заявке, если писать есть куда. _data — как у сообщения бота: в нём request_id.
create or replace function public._hotel_email(_user uuid, _kind text, _key text, _lang text, _data jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.booking_emails (dedupe_key, kind, hotel_request_id, to_email, lang, data)
  select _key, _kind, (_data ->> 'request_id')::uuid, m.address, public.shop_lang(_lang), _data
  from (select public._hotel_email_of(_user) as address) m
  where m.address is not null
  on conflict (dedupe_key) do nothing
$$;

-- Узнает ли владелец о заявке: аккаунт не заблокирован и есть Telegram или почта.
create or replace function public._hotel_host_reachable(s public.hotel_hosts)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.is_active_user(s.user_id), false)
    and (public.shop_chat_of(s.user_id) is not null or public._hotel_email_of(s.user_id) is not null)
$$;

-- Владельцу — в Telegram и письмом, а если отвечать за него команде
-- (_hotel_needs_staff) — и ей: for_staff, имя и WhatsApp владельца.
create or replace function public._hotel_host_notify(_host uuid, _kind text, _key text, _data jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _h public.hotel_hosts;
begin
  select * into _h from public.hotel_hosts s where s.id = _host;
  if public._hotel_host_reachable(_h) then
    perform public.shop_account_notify(_h.user_id, _kind, _key, 'ru', _data || jsonb_build_object('for_staff', false));
    perform public._hotel_email(_h.user_id, _kind, _key, 'ru', _data);
  end if;
  if public._hotel_needs_staff(_h) then
    perform public._hotel_staff_notify(_kind, _key, _data || jsonb_build_object('for_staff', true,
      'host_name', _h.name, 'host_whatsapp', _h.whatsapp));
  end if;
end
$$;

-- Гостю — всем, что у него подключено: бот, письмо, телефон и браузер. Адрес и
-- WhatsApp (_more) есть в сообщении и письме о принятой заявке; в уведомлении,
-- которое видно на закрытом экране, их нет.
create or replace function public._hotel_guest_notify(r public.hotel_requests, _status text, _more jsonb default '{}')
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _key text := 'hotel_req:' || r.id || ':' || _status;
  _data jsonb := public._hotel_request_data(r, r.lang) || jsonb_build_object('status', _status) || _more;
begin
  perform public.shop_account_notify(r.user_id, 'hotel_request_status', _key, r.lang, _data);
  perform public._hotel_email(r.user_id, 'hotel_request_status', _key, r.lang, _data);
  perform public._push_enqueue(r.user_id, 'bookings', 'hotel_request_status', _key, (
    select jsonb_build_object('request_id', r.id, 'status', _status,
      'hotel', jsonb_build_object('ru', h.title, 'en', h.title_en, 'ky', h.title_ky),
      'date', r.check_in, 'path', '/account/bookings?tab=hotels', 'localized', true)
    from public.hotels h where h.id = r.hotel_id));
end
$$;

-- ====================================================================
-- Ответ, «не ответили» и напоминание
-- ====================================================================
-- Тело — из 20261223040000_cc_hotels.sql, гостю пишет _hotel_guest_notify.
create or replace function public.host_answer_hotel_request(p_id uuid, p_status text, p_message text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _r public.hotel_requests;
  _h public.hotels;
  _message text := public._hotel_trim(p_message);
  _today date := public._hotel_today();
  _accept boolean := p_status is not distinct from 'accepted';
begin
  select h.* into _h from public.hotels h where h.id = (select r.hotel_id from public.hotel_requests r where r.id = p_id);
  if not public._hotel_access(_h.host_id, _accept, not _accept) then
    raise exception 'hotels_request_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'hotels_request_not_found';
  end if;
  -- Сначала место, потом заявка и подсчёт: вторая заявка на последнее место
  -- ждёт здесь, пока не решится первая.
  perform 1 from public.hotel_units u
  where u.id = (select r.unit_id from public.hotel_requests r where r.id = p_id) for update;
  select * into _r from public.hotel_requests r where r.id = p_id for update;
  if not coalesce((_r.status = 'new' and p_status in ('accepted', 'rejected'))
    or (_r.status = 'accepted' and p_status = 'cancelled' and _r.check_out > _today), false) then
    raise exception 'hotels_request_transition: Заявка уже обработана. Обновите страницу'
      using errcode = '22023', hint = 'hotels_request_transition';
  end if;
  if p_status <> 'accepted' and _message is null then
    raise exception 'hotels_message_required: Напишите гостю причину' using errcode = '22023', hint = 'hotels_message_required';
  end if;
  if char_length(_message) > 500 then
    raise exception 'hotels_message_too_long: Сообщение — не больше 500 символов' using errcode = '22023', hint = 'hotels_message_too_long';
  end if;
  if p_status = 'accepted' then
    if _r.check_in <= _today then
      raise exception 'hotels_request_expired: День заезда уже наступил — принять заявку нельзя'
        using errcode = '22023', hint = 'hotels_request_expired';
    end if;
    if (select s.free from public._hotel_unit_stay(_r.unit_id, _r.check_in, _r.check_out) s) < _r.quantity then
      raise exception 'hotels_dates_busy: На эти даты столько свободных мест уже нет' using errcode = '23P01', hint = 'hotels_dates_busy';
    end if;
  end if;

  update public.hotel_requests
  set status = p_status, host_message = _message, status_at = now(),
      cancelled_by = case when p_status = 'cancelled' then 'host' end
  where id = p_id;
  perform public._hotel_log(_h.host_id, 'hotels.request.' || p_status, 'hotel_request', p_id,
    jsonb_build_object('status', _r.status), jsonb_build_object('status', p_status, 'message', _message));
  perform public._hotel_guest_notify(_r, p_status, jsonb_build_object('message', _message)
    || case when p_status = 'accepted' then jsonb_build_object('address', coalesce(_h.address, _h.place),
      'whatsapp', coalesce(_h.whatsapp, (select s.whatsapp from public.hotel_hosts s where s.id = _h.host_id)))
    else '{}'::jsonb end);
end
$$;

-- Тело — из 20261223040000_cc_hotels.sql, гостю пишет _hotel_guest_notify.
create or replace function public.hotels_expire()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _r public.hotel_requests;
  _n integer := 0;
begin
  for _r in
    select * from public.hotel_requests r where r.status = 'new' and r.check_in <= public._hotel_today()
    order by r.id for update skip locked
  loop
    update public.hotel_requests set status = 'expired', status_at = now() where id = _r.id;
    perform public._hotel_guest_notify(_r, 'expired');
    _n := _n + 1;
  end loop;
  return _n;
end
$$;

-- Когда напомнили о заявке без ответа: один раз.
alter table public.hotel_requests add column if not exists reminded_at timestamptz;

-- Заявки, на которые не отвечают сутки: владельцу или команде — ещё раз.
-- Расписание «hotels-remind», раз в час днём. День заезда наступил — принять уже
-- нельзя, такую закроет hotels_expire().
create or replace function public.hotels_remind()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _r public.hotel_requests;
  _n integer := 0;
begin
  for _r in
    select * from public.hotel_requests r
    where r.status = 'new' and r.reminded_at is null and r.created_at <= now() - interval '24 hours'
      and r.check_in > public._hotel_today()
    order by r.id for update skip locked
  loop
    update public.hotel_requests set reminded_at = now() where id = _r.id;
    perform public._hotel_host_notify((select h.host_id from public.hotels h where h.id = _r.hotel_id),
      'hotel_request_reminder', 'hotel_req:' || _r.id || ':reminder',
      public._hotel_request_data(_r, 'ru') || jsonb_build_object('name', _r.name, 'phone', _r.phone, 'comment', _r.comment));
    _n := _n + 1;
  end loop;
  return _n;
end
$$;

-- Весь список, как в 20261223040000_cc_hotels.sql, и напоминание. Прежняя версия
-- telegram-notify незнакомый вид не забирает.
alter table public.telegram_shop_notifications drop constraint if exists telegram_shop_notifications_kind_check;
alter table public.telegram_shop_notifications add constraint telegram_shop_notifications_kind_check
  check (kind in ('shop_request_new', 'shop_request_status', 'shop_application_result', 'shop_item_reviewed',
    'shop_review_new', 'shop_application_new', 'shop_item_purge_soon', 'shop_deleted', 'shop_purge_soon',
    'hotel_application_new', 'hotel_application_result', 'hotel_submitted', 'hotel_reviewed',
    'hotel_request_new', 'hotel_request_status', 'hotel_request_cancelled', 'hotel_review_new',
    'hotel_request_reminder'));

-- ====================================================================
-- Удаление аккаунта
-- ====================================================================
-- Письма хранят адрес, имя и телефон. Уходит гость — уходят все письма о его
-- заявках. Уходит владелец — уходят письма ему, а из писем гостям стираются его
-- адрес и номер. Остальное в жилье стирает _profiles_forget_hotels.
create or replace function public._profiles_forget_hotel_messages()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.booking_emails e
  where e.hotel_request_id in (select r.id from public.hotel_requests r where r.user_id = old.id);
  update public.telegram_shop_notifications n
  set data = n.data - array['phone', 'comment'] || '{"name": "Аккаунт удалён"}'::jsonb
  where n.kind = 'hotel_request_reminder'
    and n.data ->> 'request_id' in (select r.id::text from public.hotel_requests r where r.user_id = old.id);

  delete from public.booking_emails e
  using public.hotel_requests r, public.hotels h, public.hotel_hosts s
  where r.id = e.hotel_request_id and h.id = r.hotel_id and s.id = h.host_id and s.user_id = old.id
    and e.kind <> 'hotel_request_status';
  update public.booking_emails e
  set data = e.data - array['address', 'whatsapp']
  from public.hotel_requests r, public.hotels h, public.hotel_hosts s
  where r.id = e.hotel_request_id and h.id = r.hotel_id and s.id = h.host_id and s.user_id = old.id;
  update public.telegram_shop_notifications n
  set data = n.data - array['host_name', 'host_whatsapp']
  from public.hotel_requests r, public.hotels h, public.hotel_hosts s
  where n.kind = 'hotel_request_reminder' and n.data ->> 'request_id' = r.id::text
    and h.id = r.hotel_id and s.id = h.host_id and s.user_id = old.id;
  return old;
end
$$;
drop trigger if exists profiles_forget_hotel_messages on public.profiles;
create trigger profiles_forget_hotel_messages
  before delete on public.profiles
  for each row execute function public._profiles_forget_hotel_messages();

-- ====================================================================
-- Права и расписание
-- ====================================================================
do $$
declare
  _f text;
begin
  foreach _f in array array[
    'public._hotel_email_of(uuid)',
    'public._hotel_email(uuid, text, text, text, jsonb)',
    'public._hotel_host_reachable(public.hotel_hosts)',
    'public._hotel_host_notify(uuid, text, text, jsonb)',
    'public._hotel_guest_notify(public.hotel_requests, text, jsonb)',
    'public._profiles_forget_hotel_messages()',
    'public.hotels_expire()',
    'public.hotels_remind()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', _f);
  end loop;
  grant execute on function public.hotels_expire() to service_role;
  grant execute on function public.hotels_remind() to service_role;
  revoke all on function public.host_answer_hotel_request(uuid, text, text) from public, anon;
  grant execute on function public.host_answer_hotel_request(uuid, text, text) to authenticated;

  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute 'select cron.unschedule(jobid) from cron.job where jobname = $1' using 'hotels-remind';
    execute 'select cron.unschedule(jobid) from cron.job where jobname = $1' using 'hotels-expire';
    -- Время — по UTC: 2–17 часов — это 8–23 часа в Бишкеке.
    execute $cron$ select cron.schedule('hotels-remind', '32 2-17 * * *', 'select public.hotels_remind()') $cron$;
    execute $cron$ select cron.schedule('hotels-expire', '2 2-17 * * *', 'select public.hotels_expire()') $cron$;
  else
    raise notice 'pg_cron is not installed: hotels_expire and hotels_remind run only when called (docs/hotels.md)';
  end if;
end
$$;

insert into public.cc_migration_marks(name) values ('20261224100000_cc_hotels_answers') on conflict do nothing;
