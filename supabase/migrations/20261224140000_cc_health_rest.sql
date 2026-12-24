-- What was left of the health audit of 2026-12-23 in the database: a blocked
-- account (HA-0050), reviews of a deleted shop (HA-0051), alerts to the
-- administrators (HA-0052, HA-0098), experience and the battle (HA-0062,
-- HA-0065, HA-0070, HA-0072), one reader of the flags (HA-0073), an owner of
-- hotels whose account is deleted (HA-0103, HA-0112).
--
-- Every function below is its last version with the lines named above it
-- changed; the rights stay as they were (create or replace keeps them).

-- ====================================================================
-- 1) One answer to «is the flag on for this person» (docs/flags.md)
-- ====================================================================
-- The functions had six copies of it, and one forgot that a blocked member of
-- the team is not the team. A share («percent») lets everybody in: which
-- browsers are in the share only the page knows.
create or replace function public._flag_on(_key text, _uid uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case coalesce((select f.audience from public.site_flags f where f.key = _key), 'off')
    when 'off' then false
    when 'staff' then exists (select 1 from public.profiles p
      where p.id = _uid and (p.is_moderator or p.is_admin) and p.status = 'active')
    else true
  end
$$;
revoke all on function public._flag_on(text, uuid) from public, anon, authenticated;

create or replace function public._battle_open()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public._flag_on('battle')
$$;

create or replace function public._xp_battle_allowed(_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public._flag_on('battle', _uid)
$$;

create or replace function public._xp_claims_on()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public._flag_on('xp_claims')
$$;

create or replace function public._league_discounts_on(_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public._flag_on('league_discounts', _uid)
$$;

create or replace function public._hotels_on()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public._flag_on('hotels')
$$;

create or replace function public._push_allowed(_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public._flag_on('web_push', _uid)
$$;

-- ====================================================================
-- 2) A blocked account (HA-0050): docs/team-chat.md
-- ====================================================================
-- The counter of the team's messages refuses it, as my_friend_unread does.
create or replace function public.my_team_unread()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  return jsonb_build_object(
    'unread', coalesce((select count(*) from public.team_messages m join public.team_chats c on c.user_id = m.user_id
                        where m.user_id = _uid and m.from_team
                          and m.created_at > coalesce(c.user_read_at, '-infinity'::timestamptz)), 0),
    'last_at', (select c.last_message_at from public.team_chats c where c.user_id = _uid),
    'last', (select jsonb_build_object('body', left(m.body, 120), 'mine', not m.from_team)
             from public.team_messages m where m.user_id = _uid
             order by m.created_at desc, m.id desc limit 1));
end
$$;

-- The bot does not write to it: the chat it calls to is closed for it.
create or replace function public._team_message_notify(_m public.team_messages)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _account public.telegram_accounts;
  _lang text;
  _read timestamptz;
begin
  if not public.is_active_user(_m.user_id) then
    return;
  end if;
  select * into _account from public.telegram_accounts a where a.user_id = _m.user_id;
  if not found or _account.chat_id is null or not _account.bot_can_message or _account.bot_blocked_at is not null then
    return;
  end if;
  select c.user_read_at into _read from public.team_chats c where c.user_id = _m.user_id;
  if exists (select 1 from public.telegram_chat_notifications n
             where n.kind = 'team_message' and n.user_id = _m.user_id
               and n.created_at > now() - interval '15 minutes'
               and n.created_at > coalesce(_read, '-infinity'::timestamptz)) then
    return;
  end if;
  select case when p.preferred_language in ('en', 'ky') then p.preferred_language else 'ru' end into _lang
  from public.profiles p where p.id = _m.user_id;
  insert into public.telegram_chat_notifications (dedupe_key, kind, user_id, chat_id, lang, data)
  values ('team:' || _m.id, 'team_message', _m.user_id, _account.chat_id, coalesce(_lang, 'ru'),
    jsonb_build_object('text', left(_m.body, 300)))
  on conflict (dedupe_key) do nothing;
end
$$;

-- ====================================================================
-- 3) Reviews of a deleted shop (HA-0051): docs/shop.md
-- ====================================================================
-- The site hides both buttons; the functions refuse as well.
create or replace function public.submit_shop_review(
  p_request uuid, p_rating integer, p_text text default null, p_lang text default 'ru')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _r public.shop_requests;
  _s public.shop_sellers;
  _text text;
  _chat bigint;
  _id uuid;
begin
  select * into _r from public.shop_requests r where r.id = p_request and r.user_id = _uid for update;
  if not found then
    raise exception 'shop_review_request_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'review_request_not_found';
  end if;
  select * into _s from public.shop_sellers s where s.id = _r.seller_id;
  if _s.user_id = _uid then
    raise exception 'shop_review_own: Нельзя оценить собственный магазин' using errcode = '42501', hint = 'review_own';
  end if;
  if _s.deleted_at is not null then
    raise exception 'shop_review_shop_deleted: Магазин удалён: отзыв о нём уже нельзя оставить или изменить'
      using errcode = '42501', hint = 'review_shop_deleted';
  end if;
  if _r.status <> 'done' then
    raise exception 'shop_review_not_done: Отзыв можно оставить после того, как вещь выдали'
      using errcode = '42501', hint = 'review_not_done';
  end if;
  if coalesce(_r.status_at, _r.updated_at) < now() - interval '60 days' then
    raise exception 'shop_review_too_late: Срок, когда можно оставить отзыв, истёк' using errcode = '42501', hint = 'review_too_late';
  end if;
  if exists (select 1 from public.shop_reviews v where v.request_id = _r.id) then
    raise exception 'shop_review_duplicate: Вы уже оставили отзыв по этой заявке' using errcode = '23505', hint = 'review_duplicate';
  end if;
  _text := public.shop_review_check(p_rating, p_text);

  insert into public.shop_reviews (request_id, seller_id, user_id, item_title, rating, text, lang)
  values (_r.id, _r.seller_id, _uid, _r.item_title, p_rating, _text, public.shop_lang(p_lang))
  returning id into _id;

  -- To the shop: its group chat, or its account's Telegram.
  _chat := coalesce(_s.telegram_chat_id, public.shop_chat_of(_s.user_id));
  if _chat is not null then
    insert into public.telegram_shop_notifications (dedupe_key, kind, request_id, user_id, chat_id, lang, data)
    values ('shop_review:' || _id, 'shop_review_new', _r.id, _s.user_id, _chat, 'ru',
      jsonb_build_object('review_id', _id, 'rating', p_rating, 'text', _text, 'item_title', _r.item_title,
        'seller_name', _s.name, 'seller_slug', _s.slug))
    on conflict (dedupe_key) do nothing;
  end if;
  return _id;
exception when unique_violation then
  raise exception 'shop_review_duplicate: Вы уже оставили отзыв по этой заявке' using errcode = '23505', hint = 'review_duplicate';
end
$$;

create or replace function public.update_shop_review(p_id uuid, p_rating integer, p_text text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _v public.shop_reviews;
  _text text;
begin
  select * into _v from public.shop_reviews v where v.id = p_id and v.user_id = _uid for update;
  if not found then
    raise exception 'shop_review_not_found: Отзыв не найден' using errcode = 'P0002', hint = 'review_not_found';
  end if;
  if exists (select 1 from public.shop_sellers s where s.id = _v.seller_id and s.deleted_at is not null) then
    raise exception 'shop_review_shop_deleted: Магазин удалён: отзыв о нём уже нельзя оставить или изменить'
      using errcode = '42501', hint = 'review_shop_deleted';
  end if;
  if _v.created_at < now() - interval '7 days' then
    raise exception 'shop_review_edit_too_late: Срок, когда можно изменить отзыв, истёк'
      using errcode = '42501', hint = 'review_edit_too_late';
  end if;
  _text := public.shop_review_check(p_rating, p_text);
  update public.shop_reviews set rating = p_rating, text = _text, updated_at = now() where id = p_id;
end
$$;

create or replace function public.shop_request_json(r public.shop_requests, p_lang text, p_staff boolean)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', r.id,
    'status', r.status,
    'mode', r.mode,
    'date_from', r.date_from,
    'date_to', r.date_to,
    'quantity', r.quantity,
    'size', r.size,
    'comment', r.comment,
    'price', r.price,
    'deposit', r.deposit,
    'total', r.total,
    'seller_note', r.seller_note,
    'created_at', r.created_at,
    'updated_at', r.updated_at,
    'item', jsonb_build_object(
      'title', coalesce(public.shop_text(p_lang, i.title_ru, i.title_en, i.title_ky), r.item_title),
      'slug', i.slug,
      'photo', i.photos[1]),
    'seller', jsonb_build_object('slug', s.slug, 'name', s.name, 'city', s.city, 'address', s.address,
      'hours', s.hours, 'whatsapp', s.whatsapp, 'deleted', s.deleted_at is not null),
    'review', (
      select jsonb_build_object('id', v.id, 'rating', v.rating, 'text', v.text, 'reply', v.reply,
        'status', v.status, 'created_at', v.created_at,
        'can_edit', s.deleted_at is null and v.created_at > now() - interval '7 days')
      from public.shop_reviews v where v.request_id = r.id),
    'can_review', r.status = 'done'
      and s.deleted_at is null
      and coalesce(r.status_at, r.updated_at) > now() - interval '60 days'
      and s.user_id is distinct from r.user_id
      and not exists (select 1 from public.shop_reviews v where v.request_id = r.id)
  ) || case when p_staff then jsonb_build_object(
    'name', r.name,
    'phone', r.phone,
    'lang', r.lang,
    'seller_phone', s.phone,
    'tour', (select jsonb_build_object('slug', t.slug, 'title', t.title) from public.tours t where t.id = r.tour_id)
  ) else '{}'::jsonb end
  from public.shop_sellers s
  left join public.shop_items i on i.id = r.item_id
  where s.id = r.seller_id
$$;

-- ====================================================================
-- 4) Alerts to the administrators (HA-0052, HA-0098): docs/errors.md
-- ====================================================================
-- Notices to phones and browsers are the eighth queue ops_check looks after.
alter table public.push_notifications add column if not exists failed_at timestamptz;
create index if not exists push_notifications_failed_idx on public.push_notifications (failed_at) where status = 'failed';
drop trigger if exists push_notifications_failed_at on public.push_notifications;
create trigger push_notifications_failed_at before update of status on public.push_notifications
  for each row execute function public._queue_failed_at();

-- A notice that is not a failure of ours: no key set yet, or the phone or the
-- browser it was for is gone (push-notify/index.ts writes these words; a push
-- service's own 404 and 410 stay when the person's phone has no key).
create or replace function public._push_nobody_to_tell(_error text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(_error in ('apns not configured', 'fcm not configured', 'no VAPID keys', 'no devices left', 'no browsers left')
    or _error ~ '^(apns 410|404|410)( |$)' or _error ~ ' (BadDeviceToken|UNREGISTERED)$', false)
$$;
revoke all on function public._push_nobody_to_tell(text) from public, anon, authenticated;

-- Which requests «48 hours without an answer» has already told about. A mark on
-- the row, not a comparison of times: booking_nudges() may end after ops_check()
-- though it began before. The requests that wait now are in the admin's list.
alter table public.booking_nudge_log add column if not exists announced_at timestamptz;
update public.booking_nudge_log set announced_at = now() where rule = 'unanswered48' and announced_at is null;

create or replace function public.ops_check()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _items jsonb := '[]'::jsonb;
  _q text;
  _extra text;
  _real text;
  _waits text;
  _no_keys boolean;
  _pending integer;
  _oldest timestamptz;
  _failed integer;
  _last_error text;
  _value jsonb;
  _w record;
  _esim public.esim_settings%rowtype;
  _count integer;
  _new jsonb;
  _since timestamptz;
  _state public.ops_alert_state;
  _sent integer;
  _buckets jsonb;
begin
  -- One check at a time: a slow run and the next one would both announce.
  perform pg_advisory_xact_lock(hashtext('public.ops_check'));

  -- Notices to phones and browsers before the first key is set: push-notify runs,
  -- says it has none and takes nothing (docs/push.md). Once a notice was tried,
  -- a queue that is not taken is a failure: the keys were there.
  select coalesce((select not s.apns_configured and not s.fcm_configured from public.push_settings s where s.id), false)
      and not exists (select 1 from public.push_notifications m where m.attempts > 0)
    into _no_keys;

  -- Queues: stuck and failing.
  foreach _q in array array['booking_emails', 'telegram_notifications', 'telegram_social_notifications',
    'telegram_shop_notifications', 'telegram_chat_notifications', 'esim_emails', 'contest_emails',
    'push_notifications'] loop
    -- Notices to browsers wait for the site's keys (VAPID) as long as it takes.
    _extra := case _q when 'telegram_chat_notifications' then ' and kind <> ''ops_alert'''
      when 'push_notifications' then ' and last_error is distinct from ''no VAPID keys'''
        || case when _no_keys then ' and status <> ''pending''' else '' end
      else '' end;
    -- push_notify_kick() lets the worker be until the next try is due, up to 16
    -- minutes: such a notice waits from then on.
    _waits := case _q when 'push_notifications' then 'coalesce(locked_at + make_interval(mins => attempts * attempts), created_at)'
      else 'created_at' end;
    -- A person who blocked the bot is not a failure (health audit HA-0046).
    _real := case when _q like 'telegram_%' then ' and not public._telegram_recipient_gone(last_error)'
      when _q = 'push_notifications' then ' and not public._push_nobody_to_tell(last_error)' else '' end;
    execute format(
      'select count(*) filter (where status = ''pending''),
              min(%4$s) filter (where status = ''pending''),
              count(*) filter (where status = ''failed'' and failed_at > now() - interval ''1 hour''%3$s),
              (select left(x.last_error, 200) from public.%1$I x
               where x.status = ''failed'' and x.failed_at > now() - interval ''1 hour''%2$s%3$s
               order by x.failed_at desc limit 1)
       from public.%1$I
       where (status = ''pending'' or (status = ''failed'' and failed_at > now() - interval ''1 hour''))%2$s',
      _q, _extra, _real, _waits)
      into _pending, _oldest, _failed, _last_error;

    _value := jsonb_build_object('kind', 'queue_stuck', 'queue', _q, 'pending', _pending,
      'minutes', floor(extract(epoch from now() - _oldest) / 60)::integer);
    _items := _items || public._ops_item('queue_stuck:' || _q, _oldest < now() - interval '15 minutes', _value);

    _value := jsonb_build_object('kind', 'queue_failed', 'queue', _q, 'failed', _failed, 'last_error', _last_error);
    _items := _items || public._ops_item('queue_failed:' || _q, _failed > 0, _value);
  end loop;

  -- Workers: work has waited 5 minutes, the worker has not run for 10.
  select * into _esim from public.esim_settings where id;
  for _w in
    select 'booking-emails' as worker, (select s.last_run_at from public.booking_email_settings s where s.id) as last_run_at,
      (select min(m.created_at) from public.booking_emails m where m.status = 'pending') as waiting
    union all
    select 'telegram-notify', (select s.last_run_at from public.telegram_settings s where s.id),
      least(
        (select min(m.created_at) from public.telegram_notifications m where m.status = 'pending'),
        (select min(m.created_at) from public.telegram_social_notifications m where m.status = 'pending'),
        (select min(m.created_at) from public.telegram_shop_notifications m where m.status = 'pending'),
        (select min(m.created_at) from public.telegram_chat_notifications m
         where m.status = 'pending' and m.kind <> 'ops_alert'))
    union all
    select 'esim-orders', _esim.last_run_at,
      least(
        (select min(m.created_at) from public.esim_emails m where m.status = 'pending'),
        case when _esim.paused_reason is null and _esim.paused_at is null then
          (select min(o.next_attempt_at) from public.esim_orders o
           where o.status in ('paid', 'sent') and o.next_attempt_at <= now()) end)
    union all
    select 'contest-emails', (select s.last_run_at from public.contest_email_settings s where s.id),
      (select min(m.created_at) from public.contest_emails m where m.status = 'pending')
    union all
    select 'push-notify', (select s.last_run_at from public.push_settings s where s.id),
      (select min(coalesce(m.locked_at + make_interval(mins => m.attempts * m.attempts), m.created_at))
       from public.push_notifications m
       where m.status = 'pending' and m.last_error is distinct from 'no VAPID keys' and not _no_keys)
  loop
    _value := jsonb_build_object('kind', 'worker_silent', 'worker', _w.worker, 'last_run_at', _w.last_run_at,
      'minutes', floor(extract(epoch from now() - _w.waiting) / 60)::integer);
    _items := _items || public._ops_item('worker_silent:' || _w.worker,
      _w.waiting < now() - interval '5 minutes'
        and (_w.last_run_at is null or _w.last_run_at < now() - interval '10 minutes'),
      _value);
  end loop;

  -- eSIM paused: once a pause, «Восстановлено» when it is lifted.
  _value := jsonb_build_object('kind', 'esim_paused', 'reason', left(_esim.paused_reason, 200), 'paused_at', _esim.paused_at);
  _items := _items || public._ops_item('esim_paused', _esim.paused_at is not null, _value, false);

  -- Files to remove (storage_purge): one has waited 2 hours, so seven attempts
  -- failed or telegram-notify does not run. The buckets are named, not the
  -- files: a deleted account's id is in the path.
  select count(*), min(f.created_at), coalesce(jsonb_agg(distinct f.bucket), '[]'::jsonb)
    into _pending, _oldest, _buckets
  from public.storage_purge f
  where f.created_at < now() - interval '2 hours';
  _value := jsonb_build_object('kind', 'files_stuck', 'pending', _pending,
    'minutes', floor(extract(epoch from now() - _oldest) / 60)::integer, 'buckets', _buckets);
  _items := _items || public._ops_item('files_stuck', _pending > 0, _value);

  -- The error log counts for the alerts without the guests' rows: anybody can
  -- write those, with any text and fingerprint (health audit HA-0041). The
  -- server's rows and the rows of signed-in users are left.
  -- A spike.
  select count(*) into _count from public.app_errors e
  where e.created_at > now() - interval '10 minutes' and (e.source <> 'client' or e.user_id is not null);
  _value := jsonb_build_object('kind', 'errors_spike', 'count', _count);
  _items := _items || public._ops_item('errors_spike', _count > 30, _value);

  -- The error log: new fingerprints — seen since the last message of this
  -- rule (or the last 10 minutes), not seen in the 7 days before. They wait
  -- for the hour to pass, then go together.
  select * into _state from public.ops_alert_state where rule = 'errors_new' for update;
  if _state.last_sent_at is null or _state.last_sent_at <= now() - interval '1 hour' then
    _since := coalesce(_state.last_sent_at, now() - interval '10 minutes');
    with fresh as (
      select e.fingerprint, count(*) as n, max(e.created_at) as last_at
      from public.app_errors e
      where e.created_at > _since and (e.source <> 'client' or e.user_id is not null)
      group by e.fingerprint
    ), news as (
      select f.* from fresh f
      where not exists (select 1 from public.app_errors o
        where o.fingerprint = f.fingerprint and (o.source <> 'client' or o.user_id is not null)
          and o.created_at > now() - interval '7 days' and o.created_at <= _since)
    )
    select count(*),
      coalesce(jsonb_agg(jsonb_build_object('fingerprint', x.fingerprint, 'count', x.n,
          'message', (select left(split_part(e.message, E'\n', 1), 200) from public.app_errors e
                      where e.fingerprint = x.fingerprint and (e.source <> 'client' or e.user_id is not null)
                      order by e.created_at desc limit 1),
          'path', (select e.path from public.app_errors e
                   where e.fingerprint = x.fingerprint and (e.source <> 'client' or e.user_id is not null)
                      order by e.created_at desc limit 1),
          'source', (select e.source from public.app_errors e
                     where e.fingerprint = x.fingerprint and (e.source <> 'client' or e.user_id is not null)
                      order by e.created_at desc limit 1))
        order by x.n desc, x.last_at desc) filter (where x.rank <= 3), '[]'::jsonb)
      into _count, _new
    from (select n.*, row_number() over (order by n.n desc, n.last_at desc) as rank from news n) x;
    if _count > 0 then
      _value := jsonb_build_object('kind', 'errors_new', 'count', _count, 'errors', _new);
      insert into public.ops_alert_state (rule, last_sent_at, last_value, updated_at)
      values ('errors_new', now(), _value, now())
      on conflict (rule) do update set last_sent_at = now(), last_value = excluded.last_value, updated_at = now();
      _items := _items || jsonb_build_array(jsonb_build_object('rule', 'errors_new', 'status', 'alert') || _value);
    end if;
  end if;

  -- Booking requests nobody has answered for 48 hours (booking_nudges marks
  -- them): the number, once a day, and only when there is a new one.
  select * into _state from public.ops_alert_state where rule = 'bookings_unanswered' for update;
  if _state.last_sent_at is null or _state.last_sent_at <= now() - interval '24 hours' then
    select count(*), count(*) filter (where l.announced_at is null)
      into _pending, _count
    from public.booking_nudge_log l
    join public.bookings b on b.id = l.booking_id
    where l.rule = 'unanswered48' and b.status = 'new'
      and b.desired_date >= (now() at time zone 'Asia/Bishkek')::date;
    if _count > 0 then
      _value := jsonb_build_object('kind', 'bookings_unanswered', 'count', _pending, 'fresh', _count);
      insert into public.ops_alert_state (rule, last_sent_at, last_value, updated_at)
      values ('bookings_unanswered', now(), _value, now())
      on conflict (rule) do update set last_sent_at = now(), last_value = excluded.last_value, updated_at = now();
      update public.booking_nudge_log set announced_at = now() where rule = 'unanswered48' and announced_at is null;
      _items := _items || jsonb_build_array(jsonb_build_object('rule', 'bookings_unanswered', 'status', 'alert') || _value);
    end if;
  end if;

  _sent := public._ops_alert_send(_items);
  -- Deliver now rather than at the next minute's kick (no pg_net: it waits).
  if _sent > 0 then
    perform public.telegram_notify_kick();
  end if;
  return jsonb_build_object('items', _items, 'sent', _sent);
end
$$;

-- ====================================================================
-- 5) Experience and the battle: docs/xp.md, docs/battle.md
-- ====================================================================
-- The league's discount on eSIM is a part of the experience: a person who does
-- not see the leagues has none (HA-0062).
create or replace function public._esim_league_percent(_uid uuid, out league text, out percent integer)
language sql
stable
security definer
set search_path = public
as $$
  select x.league_code,
    case when coalesce((select s.league_discount_enabled from public.esim_settings s where s.id), false)
        and public._xp_battle_allowed(_uid)
      then public._esim_perk_percent(l.perks) else 0 end
  from public.traveller_xp x
  join public.xp_leagues l on l.code = x.league_code
  where x.user_id = _uid
$$;

-- What a member of the team took back stays taken after the member's account is
-- deleted: the reversal loses its author and keeps the reason (HA-0065).
create or replace function public._xp_sync_user(p_user uuid, p_quiet boolean default false)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _rules constant text[] := array['tour_completed', 'tour_multiday', 'tour_altitude', 'new_region', 'review',
    'contest_entry', 'contest_winner', 'group_trip'];
  _codes constant text[] := array['first_tour', 'tours_5', 'tours_20', 'regions_3', 'regions_all', 'issyk_kul',
    'son_kul', 'alt_3000', 'alt_4000', 'alt_5000', 'winter', 'tent', 'reviewer', 'photographer', 'champion',
    'group_leader'];
  _earned jsonb;
  _keys text[];
  _tours uuid[];
  _deserved text[];
  _r record;
  _id bigint;
  _code text;
  _amount integer;
  _quiet boolean;
  _back integer;
begin
  if p_user is null or not exists (select 1 from public.profiles p where p.id = p_user) then
    return;
  end if;
  insert into public.traveller_xp (user_id) values (p_user) on conflict (user_id) do nothing;
  perform 1 from public.traveller_xp t where t.user_id = p_user for update;

  select coalesce(jsonb_agg(to_jsonb(e)), '[]'::jsonb) into _earned from public._xp_auto_earned(p_user) e;
  _keys := array(select (x ->> 'rule_code') || '|' || (x ->> 'source_ref') from jsonb_array_elements(_earned) x);
  _deserved := public._xp_auto_deserved(p_user);
  _tours := array(select t.booking_id from public._xp_user_tours(p_user) t);

  -- 1) Начисления, источник которых пропал. Положенное по текущим правилам
  -- (_keys) и то, чей источник жив, остаётся.
  for _id in
    select l.id from public.xp_ledger l
    where l.user_id = p_user and l.rule_code = any (_rules)
      and l.source in ('booking', 'review', 'contest_entry', 'contest_result', 'group_trip')
      and l.reverses_id is null and l.reversed_by is null
      and not ((l.rule_code || '|' || l.source_ref) = any (_keys))
      and not case l.source
        when 'booking' then split_part(l.source_ref, ':', 1) = any (_tours::text[])
        when 'review' then exists (
          select 1 from public.reviews rv
          where rv.id::text = l.source_ref and rv.tourist_id = p_user and rv.status = 'published'
            and not coalesce(rv.is_demo, false) and rv.booking_id = any (_tours))
        when 'contest_entry' then exists (
          select 1 from public.contest_entries e join public.contests c on c.id = e.contest_id
          where e.id::text = l.source_ref and e.user_id = p_user and e.status = 'approved'
            and not coalesce(e.is_demo, false) and not coalesce(c.is_demo, false))
        when 'contest_result' then exists (
          select 1 from public.contest_entries e join public.contests c on c.id = e.contest_id
          where e.id::text = l.source_ref and e.user_id = p_user and e.status = 'approved'
            and e.place between 1 and 3 and c.status = 'finished' and c.results_published_at is not null
            and not coalesce(e.is_demo, false) and not coalesce(c.is_demo, false))
        when 'group_trip' then exists (
          select 1 from public.group_trips g
          where g.id::text = l.source_ref and g.host_id = p_user and g.booking_id = any (_tours))
        else false
      end
    order by l.id
  loop
    perform public.xp_reverse(_id, null, null, null, true);
  end loop;

  -- 2) Достижения сверки, которые больше не положены: бонус отменяется,
  -- значок снимается, непоказанное поздравление гаснет.
  foreach _code in array _codes loop
    continue when _code = any (_deserved);
    continue when not exists (select 1 from public.xp_auto_achievements a
      where a.user_id = p_user and a.code = _code);
    for _id in
      select l.id from public.xp_ledger l
      where l.user_id = p_user and l.source = 'achievement' and l.source_ref = _code
        and l.reverses_id is null and l.reversed_by is null
      order by l.id
    loop
      perform public.xp_reverse(_id, null, null, null, true);
    end loop;
    delete from public.xp_user_achievements ua where ua.user_id = p_user and ua.code = _code;
    delete from public.xp_auto_achievements a where a.user_id = p_user and a.code = _code;
    update public.xp_events e set seen_at = coalesce(e.seen_at, now()), delivered_at = coalesce(e.delivered_at, now())
    where e.user_id = p_user and e.kind = 'achievement_unlocked' and e.payload ->> 'code' = _code
      and (e.seen_at is null or e.delivered_at is null);
  end loop;

  -- 3) Недостающие начисления.
  for _r in
    select * from jsonb_to_recordset(_earned) as e(source text, source_ref text, rule_code text, amount integer)
  loop
    continue when _r.amount is null or _r.amount <= 0;
    continue when not coalesce((select x.enabled from public.xp_rules x where x.code = _r.rule_code), false);
    -- Отменил персонал — не начислять снова.
    continue when exists (
      select 1 from public.xp_ledger l join public.xp_ledger rv on rv.id = l.reversed_by
      where l.user_id = p_user and l.rule_code = _r.rule_code and l.source_ref = _r.source_ref
        and (rv.actor_id is not null or rv.reason_code is not null));
    continue when exists (
      select 1 from public.xp_ledger l
      where l.user_id = p_user and l.rule_code = _r.rule_code and l.source_ref = _r.source_ref
        and l.reverses_id is null and l.reversed_by is null);
    -- Сверка сама отменила это начисление раньше: вернуть тихо и не больше,
    -- чем реально сняла отмена (она могла упереться в ноль).
    _amount := _r.amount;
    _quiet := p_quiet;
    select -rv.amount into _back
    from public.xp_ledger l join public.xp_ledger rv on rv.id = l.reversed_by
    where l.user_id = p_user and l.rule_code = _r.rule_code and l.source_ref = _r.source_ref
      and l.reverses_id is null
    order by l.id desc limit 1;
    if found then
      _amount := least(_amount, greatest(coalesce(_back, 0), 0));
      _quiet := true;
    end if;
    continue when _amount <= 0;
    perform public.xp_award(p_user, _amount, _r.source, _r.source_ref, _r.rule_code, null, null, null, _quiet);
  end loop;

  -- 4) Положенные достижения.
  foreach _code in array _codes loop
    continue when not (_code = any (_deserved));
    if public._xp_auto_unlock(p_user, _code, p_quiet) then
      insert into public.xp_auto_achievements (user_id, code) values (p_user, _code) on conflict do nothing;
    end if;
  end loop;
end
$$;

create or replace function public._xp_auto_unlock(p_user uuid, p_code text, p_quiet boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _a public.xp_achievements%rowtype;
  _last record;
  _bonus integer;
  _ledger bigint;
begin
  select * into _a from public.xp_achievements a where a.code = p_code;
  if not found or not _a.enabled then
    return false;
  end if;
  if exists (select 1 from public.xp_user_achievements ua where ua.user_id = p_user and ua.code = p_code) then
    return false;
  end if;
  select l.id, l.reversed_by, rv.amount as reversed_amount, rv.actor_id as reversed_actor into _last
  from public.xp_ledger l left join public.xp_ledger rv on rv.id = l.reversed_by
  where l.user_id = p_user and l.source = 'achievement' and l.source_ref = p_code and l.reverses_id is null
  order by l.id desc limit 1;
  if not found then
    return public.xp_unlock_achievement(p_user, p_code, p_quiet);
  end if;

  if exists (
    select 1 from public.xp_ledger l join public.xp_ledger rv on rv.id = l.reversed_by
    where l.user_id = p_user and l.source = 'achievement' and l.source_ref = p_code and (rv.actor_id is not null or rv.reason_code is not null)
  ) or _last.reversed_by is null then
    _bonus := 0;
  else
    _bonus := least(_a.bonus, greatest(-coalesce(_last.reversed_amount, 0), 0));
  end if;
  insert into public.xp_user_achievements (user_id, code) values (p_user, p_code) on conflict do nothing;
  if not found then
    return false;
  end if;
  insert into public.xp_events (user_id, kind, payload, quiet)
  values (p_user, 'achievement_unlocked', jsonb_build_object('code', p_code, 'bonus', _bonus), true);
  if _bonus > 0 then
    _ledger := public.xp_award(p_user, _bonus, 'achievement', p_code, 'achievement', null, null, null, true);
    update public.xp_user_achievements ua set ledger_id = _ledger
    where ua.user_id = p_user and ua.code = p_code;
  end if;
  return true;
end
$$;

-- xp_backfill turns on the mode the triggers of the season and of the invites
-- ask about (HA-0070): what it adds is old, so it gives no season points and
-- tells nobody. What it takes back leaves the season too.
create or replace function public.xp_backfill()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _marks integer;
  _users integer := 0;
  _u uuid;
begin
  if auth.uid() is not null and not public.xp_is_admin() then
    raise exception 'admin_only: Только для администратора' using errcode = '42501', hint = 'forbidden';
  end if;
  perform pg_advisory_xact_lock(hashtext('public.xp_backfill'));
  perform set_config('tourricon.xp_backfill', 'on', true);
  select count(*) into _marks from public._xp_missing_marks(null);

  for _u in
    select distinct x.u from (
      select b.tourist_id as u from public.bookings b where b.status = 'completed'
      union all
      select m.user_id from public.group_trip_members m
      join public.group_trips g on g.id = m.trip_id
      join public.bookings b on b.id = g.booking_id and b.status = 'completed'
      union all
      select r.tourist_id from public.reviews r
      union all
      select e.user_id from public.contest_entries e
      union all
      select l.user_id from public.xp_ledger l
      where l.source in ('booking', 'review', 'contest_entry', 'contest_result', 'group_trip')
      union all
      select a.user_id from public.xp_auto_achievements a
    ) x
    where x.u is not null
    order by x.u
  loop
    begin
      perform public._xp_sync_user(_u, true);
    exception when others then
      raise warning 'xp: backfill, user %: %', _u, sqlerrm;
    end;
    _users := _users + 1;
  end loop;

  perform set_config('tourricon.xp_backfill', '', true);
  return jsonb_build_object('marks', _marks, 'users', _users);
end
$$;

create or replace function public._battle_ledger_points()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _orig public.battle_point_rows%rowtype;
  _p public.battle_participants%rowtype;
  _r record;
  _season uuid;
  _left integer := new.amount;
  _take integer;
begin
  if new.source = 'achievement' and new.source_ref in ('season_top10', 'season_champion', 'region_winner') then
    return null;
  end if;
  if new.reverses_id is null and new.amount > 0
     and (new.source = 'backfill' or coalesce(current_setting('tourricon.xp_backfill', true), '') = 'on') then
    return null;
  end if;

  if new.reverses_id is not null then
    for _orig in
      select r.* from public.battle_point_rows r
      join public.battle_seasons s on s.id = r.season_id
      where r.ledger_id = new.reverses_id and new.created_at < s.ends_at + interval '7 days'
      order by r.season_id, r.battle_region
    loop
      perform public._battle_add(_orig.season_id, new.user_id, _orig.battle_region, -_orig.amount, new.id);
    end loop;
    return null;
  end if;

  select * into _p from public.battle_participants p where p.user_id = new.user_id;

  if _left < 0 then
    for _r in
      select sp.season_id, sp.battle_region, sp.points
      from public.battle_season_points sp
      join public.battle_seasons s on s.id = sp.season_id
      where sp.user_id = new.user_id and sp.points > 0
        and s.ends_at <= new.created_at and new.created_at < s.ends_at + interval '7 days'
      order by s.ends_at desc, (sp.battle_region = _p.battle_region) desc, sp.points desc, sp.battle_region
    loop
      exit when _left = 0;
      _take := greatest(_left, -_r.points);
      perform public._battle_add(_r.season_id, new.user_id, _r.battle_region, _take, new.id);
      _left := _left - _take;
    end loop;
    if _left = 0 then
      return null;
    end if;
  end if;

  if _p.user_id is null or _p.left_at is not null or _p.joined_at > new.created_at then
    return null;
  end if;
  if _left > 0 and exists (select 1 from public.xp_restrictions r
             where r.user_id = new.user_id and r.battle_banned_until > new.created_at) then
    return null;
  end if;
  _season := public._battle_season_at(new.created_at);
  if _season is null then
    return null;
  end if;
  perform public._battle_add(_season, new.user_id, _p.battle_region, _left, new.id);
  return null;
end
$$;

create or replace function public._xp_ledger_invites()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _quiet boolean := new.source = 'backfill' or coalesce(current_setting('tourricon.xp_backfill', true), '') = 'on';
begin
  if new.rule_code <> 'tour_completed' or new.reverses_id is not null then
    return null;
  end if;
  -- Другая действующая строка тура у этого человека — это не первый тур
  -- (или отмена не последнего).
  if exists (select 1 from public.xp_ledger l
             where l.user_id = new.user_id and l.rule_code = 'tour_completed' and l.id <> new.id
               and l.reverses_id is null and l.reversed_by is null) then
    return null;
  end if;

  if tg_op = 'UPDATE' then
    if old.reversed_by is null and new.reversed_by is not null then
      perform public.xp_reverse_source('invite', new.user_id::text, null, _quiet);
    end if;
    return null;
  end if;

  perform public._xp_invite_award(new.user_id,
    (select p.invited_by from public.profiles p where p.id = new.user_id), _quiet);
  return null;
end
$$;

-- The line «Ты за Нарын» of the home page (HA-0072): get_battle counts every
-- region and fifty people for it, this one reads the person's own rows. The
-- season is the one get_battle shows: the current, or the last that started.
create or replace function public.my_battle_region()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  if not public._battle_open() then
    return null;
  end if;
  return (
    select jsonb_build_object('region', p.battle_region, 'points', coalesce((
      select s.points from public.battle_season_points s
      where s.user_id = _uid and s.battle_region = p.battle_region
        and s.season_id = coalesce(public._battle_season_at(now()),
          (select x.id from public.battle_seasons x where x.starts_at <= now() order by x.ends_at desc limit 1))), 0))
    from public.battle_participants p
    where p.user_id = _uid and p.left_at is null);
end
$$;
revoke all on function public.my_battle_region() from public, anon;
grant execute on function public.my_battle_region() to authenticated;

-- ====================================================================
-- 6) An owner of hotels whose account is deleted (HA-0103, HA-0112): docs/account-deletion.md
-- ====================================================================
-- The team's journal keeps what was done and when, without the person: the
-- name, the WhatsApp, the address and the point on the map of the owner and of
-- the properties, those deleted before included.
create or replace function public._hotel_log_forget(_host uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.admin_audit_log l
  set old_value = l.old_value - array['whatsapp', 'address', 'lat', 'lng']
        || case when l.entity = 'hotel_host' and l.old_value ? 'name' then '{"name": "Аккаунт удалён"}'::jsonb else '{}'::jsonb end,
      new_value = l.new_value - array['whatsapp', 'address', 'lat', 'lng']
        || case when l.entity = 'hotel_host' and l.new_value ? 'name' then '{"name": "Аккаунт удалён"}'::jsonb else '{}'::jsonb end
  where (l.entity = 'hotel_host' and l.entity_id = _host)
     or (l.entity = 'hotel' and (l.entity_id in (select h.id from public.hotels h where h.host_id = _host)
       or _host::text in (l.old_value ->> 'host_id', l.new_value ->> 'host_id')))
$$;
revoke all on function public._hotel_log_forget(uuid) from public, anon, authenticated;

-- A guest with a stay ahead learns that there is no one to host them: the
-- request is closed and the guest is told, as after the owner's own refusal.
-- The owner cannot leave with such requests; the team can delete the account.
create or replace function public._profiles_forget_hotels()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _host uuid := (select s.id from public.hotel_hosts s where s.user_id = old.id);
  _mine text := '/storage/v1/object/public/hotels/' || old.id || '/';
  _r public.hotel_requests;
begin
  for _r in
    select r.* from public.hotel_requests r
    join public.hotels h on h.id = r.hotel_id
    where h.host_id = _host
      and ((r.status = 'accepted' and r.check_out > public._hotel_today())
        or (r.status = 'new' and r.check_in > public._hotel_today()))
    order by r.id
    for update of r
  loop
    update public.hotel_requests r
    set status = case when _r.status = 'accepted' then 'cancelled' else 'rejected' end,
        cancelled_by = case when _r.status = 'accepted' then 'host' end,
        host_message = case _r.lang
          when 'en' then 'The owner no longer hosts guests on Tourricon.'
          when 'ky' then 'Ээси мындан ары Tourricon аркылуу конок кабыл албайт.'
          else 'Владелец больше не принимает гостей на Tourricon.' end,
        status_at = now()
    where r.id = _r.id
    returning * into _r;
    if _r.user_id is not null then
      perform public._hotel_guest_notify(_r, _r.status, jsonb_build_object('message', _r.host_message));
    end if;
  end loop;

  update public.hotel_hosts s
  set is_active = false, blocked_off = false, name = 'Аккаунт удалён', whatsapp = null, updated_at = now()
  where s.id = _host;
  -- Ссылок на файлы, которых скоро не будет, в его объектах не остаётся.
  update public.hotels h
  set address = null, lat = null, lng = null, whatsapp = null,
      photos = array(select x.url from unnest(h.photos) with ordinality x(url, n) where position(_mine in x.url) = 0 order by x.n)
  where h.host_id = _host;
  if _host is not null then
    perform public._hotel_log_forget(_host);
  end if;
  update public.admin_audit_log l
  set old_value = l.old_value - 'name'
  where l.entity = 'hotel_application'
    and l.entity_id in (select a.id from public.hotel_applications a where a.user_id = old.id);
  update public.hotel_units u
  set photos = array(select x.url from unnest(u.photos) with ordinality x(url, n) where position(_mine in x.url) = 0 order by x.n)
  where u.hotel_id in (select h.id from public.hotels h where h.host_id = _host)
    and exists (select 1 from unnest(u.photos) x(url) where position(_mine in x.url) > 0);
  update public.hotel_requests r
  set name = 'Аккаунт удалён', phone = '', comment = null
  where r.user_id = old.id;

  -- Сообщения самого человека уходят каскадом; здесь — те, где о нём пишут другим.
  update public.telegram_shop_notifications n
  set data = n.data - array['phone', 'comment'] || '{"name": "Аккаунт удалён"}'::jsonb
  where n.kind in ('hotel_request_new', 'hotel_request_cancelled')
    and n.data ->> 'request_id' in (select r.id::text from public.hotel_requests r where r.user_id = old.id);
  update public.telegram_shop_notifications n
  set data = n.data - array['address', 'whatsapp', 'host_name', 'host_whatsapp']
  where n.kind in ('hotel_submitted', 'hotel_request_new', 'hotel_request_cancelled', 'hotel_request_status')
    and (n.data ->> 'hotel_id' in (select h.id::text from public.hotels h where h.host_id = _host)
      or n.data ->> 'request_id' in (select r.id::text from public.hotel_requests r
        join public.hotels h on h.id = r.hotel_id where h.host_id = _host));
  delete from public.telegram_shop_notifications n
  where n.kind = 'hotel_application_new'
    and n.data ->> 'application_id' in (select a.id::text from public.hotel_applications a where a.user_id = old.id);
  delete from public.hotel_applications a where a.user_id = old.id;

  if to_regclass('storage.objects') is not null then
    insert into public.storage_purge (bucket, path)
    select 'hotels', o.name from storage.objects o
    where o.bucket_id = 'hotels' and o.name like old.id::text || '/%' and not public.hotel_media_used(o.name)
    on conflict (bucket, path) do nothing;
  end if;
  return old;
end
$$;

-- The owners and the applicants who had left before this migration.
select public._hotel_log_forget(s.id) from public.hotel_hosts s where s.user_id is null and s.name = 'Аккаунт удалён';
update public.admin_audit_log l
set old_value = l.old_value - 'name'
where l.entity = 'hotel_application' and l.old_value ? 'name'
  and not exists (select 1 from public.hotel_applications a where a.id = l.entity_id);

insert into public.cc_migration_marks(name) values ('20261224140000_cc_health_rest') on conflict do nothing;
