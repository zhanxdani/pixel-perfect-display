-- Переписка и модерация: исправления по аудиту 2026-11-28
-- (docs/chat-safety.md, docs/booking-chat.md, docs/friend-chat.md).
--
-- 1) HA-0025. У приостановки «до решения» теперь своя отметка на каждую
--    причину: chat_restrictions.auto_reports (три жалобы) и auto_filter (три
--    попытки запрещённого), а ручной запрет модератора — manual_until.
--    muted_until и auto считаются из них (_chat_restriction_sync), поэтому
--    проверка запрета и сайт читают их как раньше. Решение по жалобе снимает
--    только приостановку жалоб, решение по сигналу — только приостановку
--    фильтра и только оно обнуляет счётчики фильтра. Приостановка не трогает
--    ручной запрет, а новый запрет не укорачивает прежний.
-- 2) HA-0035. «Заблокировать аккаунт»: причина блокировки — первые 500 знаков
--    заметки (предел admin_set_user_status); заметка целиком остаётся в жалобе.
-- 3) HA-0032. my_friend_chats, my_friend_unread, my_chat_unread — только
--    активному аккаунту (assert_active_user), как остальная переписка.
-- 4) HA-0034. Турист и организатор заблокировали друг друга (в любую
--    сторону) — переписка по заявке только для чтения: booking_chat отдаёт
--    blocked = true и open = false, send_booking_message отказывает
--    chat_user_blocked, сообщений в Telegram нет.
--
-- Заменяет функции из 20261127200000_cc_booking_chat.sql,
-- 20261127230000_cc_friend_chat.sql, 20261127235000_cc_chat_safety.sql,
-- 20261128000000_cc_chat_reports.sql и 20261128100000_cc_chat_filter.sql.
-- Повторный запуск ничего не меняет.

-- ---------- 1) откуда запрет ----------
alter table public.chat_restrictions add column if not exists manual_until timestamptz;
alter table public.chat_restrictions add column if not exists auto_reports boolean not null default false;
alter table public.chat_restrictions add column if not exists auto_filter boolean not null default false;

-- Прежние строки. Ручной запрет — как есть; приостановка — по тому, что у
-- человека открыто: сигнал «запрещённое» или три жалобы за неделю.
update public.chat_restrictions c set manual_until = c.muted_until
where not c.auto and c.muted_until is not null and c.muted_until <> 'infinity' and c.manual_until is null;
update public.chat_restrictions c set
  auto_filter = exists (select 1 from public.chat_signals s
                        where s.user_id = c.user_id and s.kind = 'banned' and s.status = 'new'),
  auto_reports = (select count(distinct r.reporter_id) from public.chat_reports r
                  where r.target_id = c.user_id and r.status = 'new') >= 3
where c.auto and not c.auto_reports and not c.auto_filter;

-- muted_until и auto — из трёх отметок.
create or replace function public._chat_restriction_sync(_user uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.chat_restrictions c set
    muted_until = case when c.auto_reports or c.auto_filter then 'infinity'::timestamptz
                       when c.manual_until > now() then c.manual_until end,
    auto = c.auto_reports or c.auto_filter
  where c.user_id = _user
$$;

-- Приостановка без открытой причины (её нечем было бы снять) уходит.
select public._chat_restriction_sync(c.user_id) from public.chat_restrictions c
where c.auto and not c.auto_reports and not c.auto_filter;

-- ---------- 2) жалоба: своя отметка ----------
-- Как в 20261128000000_cc_chat_reports.sql, кроме приостановки.
create or replace function public.report_chat(p_kind text, p_ref text, p_reason text, p_comment text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _comment text := nullif(btrim(coalesce(p_comment, '')), '');
  _booking uuid;
  _role text;
  _target uuid;
  _low uuid;
  _high uuid;
  _context text;
  _messages jsonb;
  _id uuid;
  _reporters integer;
  _paused boolean := false;
  _staff record;
begin
  if now() < public.chat_reports_from() then
    raise exception 'chat_reports_not_yet: Жалоба на переписку пока недоступна' using errcode = '42501', hint = 'chat_reports_not_yet';
  end if;
  if p_reason is null or p_reason not in ('fraud', 'drugs', 'harassment', 'spam', 'offensive', 'other') then
    raise exception 'report_invalid_reason: Выберите причину' using errcode = '22023', hint = 'invalid_reason';
  end if;
  if p_reason = 'other' and _comment is null then
    raise exception 'report_comment_required: Опишите, что не так' using errcode = '22023', hint = 'comment_required';
  end if;
  if char_length(coalesce(_comment, '')) > 1000 then
    raise exception 'report_comment_too_long: Комментарий слишком длинный' using errcode = '22023', hint = 'comment_too_long';
  end if;

  if p_kind = 'booking' then
    begin
      _booking := p_ref::uuid;
    exception when others then
      _booking := null;
    end;
    _role := public._booking_chat_role(_booking, _uid);
    if _role is not null then
      _target := public._booking_chat_other(_booking, _role);
    end if;
    select '«' || t.title || '»' into _context
    from public.bookings b join public.tours t on t.id = b.tour_id where b.id = _booking;
    select coalesce(jsonb_agg(jsonb_build_object('from', case when m.sender_id = _uid then 'reporter' else 'target' end,
        'body', m.body, 'created_at', m.created_at, 'flags', to_jsonb(public._chat_flags(m.body)))
        order by m.created_at, m.id), '[]'::jsonb)
      into _messages
    from (select * from public.booking_messages x where x.booking_id = _booking
          order by x.created_at desc, x.id desc limit 50) m;
  elsif p_kind = 'friend' then
    -- Не _friend_chat_peer: на того, кого уже заблокировали, пожаловаться можно.
    select p.id into _target from public.profiles p
    where lower(p.username) = lower(btrim(regexp_replace(coalesce(p_ref, ''), '^\s*@', '')));
    _low := least(_uid, _target);
    _high := greatest(_uid, _target);
    if not exists (select 1 from public.friend_chats c where c.user_low = _low and c.user_high = _high) then
      _target := null;
    end if;
    _context := 'Сообщения между друзьями';
    select coalesce(jsonb_agg(jsonb_build_object('from', case when m.sender_id = _uid then 'reporter' else 'target' end,
        'body', m.body, 'created_at', m.created_at, 'flags', to_jsonb(public._chat_flags(m.body)))
        order by m.created_at, m.id), '[]'::jsonb)
      into _messages
    from (select * from public.friend_messages x where x.user_low = _low and x.user_high = _high
          order by x.created_at desc, x.id desc limit 50) m;
  else
    raise exception 'chat_not_found: Переписка не найдена' using errcode = 'P0002', hint = 'chat_not_found';
  end if;

  if _target is null or _target = _uid then
    raise exception 'chat_not_found: Переписка не найдена' using errcode = 'P0002', hint = 'chat_not_found';
  end if;
  if not exists (select 1 from jsonb_array_elements(_messages) e where e ->> 'from' = 'target') then
    raise exception 'chat_report_empty: Собеседник ещё ничего не написал' using errcode = '22023', hint = 'chat_report_empty';
  end if;
  if exists (select 1 from public.chat_reports r where r.reporter_id = _uid and r.target_id = _target and r.status = 'new') then
    raise exception 'chat_report_duplicate: Вы уже пожаловались на эту переписку' using errcode = '23505', hint = 'duplicate';
  end if;
  if (select count(*) from public.chat_reports r where r.reporter_id = _uid and r.created_at > now() - interval '1 day') >= 10 then
    raise exception 'chat_report_limit: Слишком много жалоб за день' using errcode = '54000', hint = 'chat_report_limit';
  end if;

  insert into public.chat_reports (kind, booking_id, reporter_id, target_id, reporter_name, target_name, context,
    reason, comment, messages)
  values (p_kind, _booking, _uid, _target, public._chat_person_name(_uid), public._chat_person_name(_target),
    _context, p_reason, _comment, _messages)
  returning id into _id;

  -- Три человека за неделю: отправка приостанавливается до решения модератора.
  select count(distinct r.reporter_id) into _reporters from public.chat_reports r
  where r.target_id = _target and r.status = 'new' and r.created_at > now() - interval '7 days';
  if _reporters >= 3 then
    -- Отметка своя: ручной запрет модератора (manual_until) остаётся как был.
    insert into public.chat_restrictions as c (user_id, auto_reports, reason, updated_at)
    values (_target, true, 'Три жалобы на переписку за неделю', now())
    on conflict (user_id) do update set auto_reports = true,
      reason = case when c.manual_until > now() then c.reason else excluded.reason end, updated_at = now();
    perform public._chat_restriction_sync(_target);
    _paused := true;
  end if;

  for _staff in
    select p.id from public.profiles p
    where (p.is_admin or p.is_moderator) and p.status = 'active' and p.id not in (_uid, _target)
  loop
    perform public._chat_notice(_staff.id, 'chat_report_new', 'chat_report:' || _id || ':' || _staff.id,
      jsonb_build_object('report_id', _id, 'reason', p_reason, 'context', _context,
        'target_name', public._chat_person_name(_target), 'reporters', _reporters, 'paused', _paused));
  end loop;

  -- Срок хранения: 3 года после решения.
  delete from public.chat_reports r where r.status = 'resolved' and r.resolved_at < now() - interval '3 years';

  return jsonb_build_object('id', _id);
end
$$;

-- ---------- 3) фильтр: своя отметка ----------
-- Как в 20261128100000_cc_chat_filter.sql, кроме приостановки.
create or replace function public._chat_screen(_uid uuid, _body text, _chat text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  _found jsonb := public._chat_filter(_body);
  _norm text;
  _same integer;
  _count integer;
begin
  if _found ->> 'block' is not null then
    insert into public.chat_filter_hits (user_id, kind, category) values (_uid, 'banned', _found ->> 'block');
    select count(*) into _count from public.chat_filter_hits h
    where h.user_id = _uid and h.kind = 'banned' and h.created_at > now() - interval '1 day';
    if _count >= 3 then
      insert into public.chat_restrictions as c (user_id, auto_filter, reason, updated_at)
      values (_uid, true, 'Три попытки отправить запрещённое за сутки', now())
      on conflict (user_id) do update set auto_filter = true,
        reason = case when c.manual_until > now() then c.reason else excluded.reason end, updated_at = now();
      perform public._chat_restriction_sync(_uid);
    end if;
    perform public._chat_signal(_uid, 'banned', _found ->> 'block', _count = 3);
    return _found ->> 'block';
  end if;

  -- Рассылка: тот же текст пятому собеседнику за сутки.
  _norm := btrim(public._chat_normalize(_body));
  if char_length(_norm) >= 20 then
    select count(distinct x.chat) into _same from (
      select 'b:' || m.booking_id as chat, m.body from public.booking_messages m
      where m.sender_id = _uid and m.created_at > now() - interval '1 day'
      union all
      select 'f:' || m.user_low || ':' || m.user_high, m.body from public.friend_messages m
      where m.sender_id = _uid and m.created_at > now() - interval '1 day') x
    where x.chat <> _chat and btrim(public._chat_normalize(x.body)) = _norm;
    if _same >= 4 then
      insert into public.chat_filter_hits (user_id, kind) values (_uid, 'mass');
      perform public._chat_signal(_uid, 'mass', null);
      return 'mass';
    end if;
  end if;

  if _found ->> 'signal' is not null then
    insert into public.chat_filter_hits (user_id, kind, category) values (_uid, 'suspicious', _found ->> 'signal');
    select count(*) into _count from public.chat_filter_hits h
    where h.user_id = _uid and h.kind = 'suspicious' and h.created_at > now() - interval '1 day';
    if _count >= 5 then
      perform public._chat_signal(_uid, 'suspicious', _found ->> 'signal');
    end if;
  end if;
  return null;
end
$$;

-- ---------- 4) решение команды ----------
-- _source — по чему решение: 'reports' (жалоба) или 'signals' (сигнал фильтра).
drop function if exists public._chat_decide(uuid, text, text, uuid, text, text);
create or replace function public._chat_decide(_target uuid, _action text, _note text, _staff uuid, _key text,
  _reason text, _source text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _days integer;
  _until timestamptz;
begin
  if _action is null or _action not in ('dismiss', 'warn', 'mute_7', 'mute_30', 'block') then
    raise exception 'chat_report_invalid_action: Выберите решение' using errcode = '22023', hint = 'invalid_action';
  end if;
  if char_length(coalesce(_note, '')) > 1000 then
    raise exception 'report_comment_too_long: Заметка слишком длинная' using errcode = '22023', hint = 'comment_too_long';
  end if;
  if _target is null then
    return;
  end if;
  if _target = _staff then
    raise exception 'moderator_target_forbidden: Решение о себе принимает другой сотрудник' using errcode = '42501', hint = 'forbidden';
  end if;
  if _action <> 'dismiss'
     and exists (select 1 from public.profiles p where p.id = _target and (p.is_admin or p.is_moderator))
     and not public.is_admin() then
    raise exception 'moderator_target_forbidden: Решение о сотруднике принимает администратор' using errcode = '42501', hint = 'forbidden';
  end if;

  if _source = 'signals' then
    -- Решение по сигналу обнуляет счётчики фильтра: прежние попытки больше не считаются.
    delete from public.chat_filter_hits h where h.user_id = _target and h.kind in ('banned', 'suspicious');
  end if;
  -- Приостановку «до решения» снимает решение по её причине — и только её.
  update public.chat_restrictions c set
    auto_reports = c.auto_reports and _source <> 'reports',
    auto_filter = c.auto_filter and _source <> 'signals',
    updated_at = now(), set_by = _staff
  where c.user_id = _target and (c.auto_reports or c.auto_filter);
  if _action = 'warn' then
    insert into public.chat_restrictions (user_id, warned_at, reason, set_by, updated_at)
    values (_target, now(), _note, _staff, now())
    on conflict (user_id) do update set warned_at = now(), reason = excluded.reason, set_by = _staff, updated_at = now();
    perform public._chat_notice(_target, 'chat_warned', 'chat_warned:' || _key, jsonb_build_object('reason', _reason));
  elsif _action in ('mute_7', 'mute_30') then
    _days := case _action when 'mute_7' then 7 else 30 end;
    -- Прежний запрет с более поздним сроком остаётся.
    insert into public.chat_restrictions as c (user_id, manual_until, reason, set_by, updated_at)
    values (_target, now() + make_interval(days => _days), _note, _staff, now())
    on conflict (user_id) do update set
      manual_until = greatest(excluded.manual_until, case when c.manual_until > now() then c.manual_until end),
      reason = excluded.reason, set_by = _staff, updated_at = now()
    returning c.manual_until into _until;
    perform public._chat_notice(_target, 'chat_restricted', 'chat_restricted:' || _key,
      jsonb_build_object('reason', _reason, 'until', _until));
  elsif _action = 'block' then
    -- Предел причины у admin_set_user_status — 500 знаков; заметка целиком — в жалобе или сигнале.
    perform public.admin_set_user_status(_target, 'blocked', left(coalesce(_note, 'Переписка: ' || _reason), 500));
  end if;
  perform public._chat_restriction_sync(_target);
end
$$;

-- Как в 20261128100000_cc_chat_filter.sql, с причиной решения.
create or replace function public.staff_resolve_chat_report(p_id uuid, p_action text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _staff uuid := public.assert_moderator();
  _r public.chat_reports;
  _note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into _r from public.chat_reports r where r.id = p_id;
  if not found or _r.status <> 'new' then
    raise exception 'not_found: Жалоба не найдена или уже разобрана' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform public._chat_decide(_r.target_id, p_action, _note, _staff, p_id::text, _r.reason, 'reports');
  -- Решение — о человеке: закрывает все его открытые жалобы на переписку.
  update public.chat_reports r set status = 'resolved',
    resolution = case p_action when 'dismiss' then 'dismissed' when 'warn' then 'warned' when 'mute_7' then 'muted_7'
      when 'mute_30' then 'muted_30' else 'blocked' end,
    note = _note, resolved_at = now(), resolved_by = _staff
  where r.status = 'new' and (r.id = p_id or (_r.target_id is not null and r.target_id = _r.target_id));
end
$$;

create or replace function public.staff_resolve_chat_signal(p_id uuid, p_action text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _staff uuid := public.assert_moderator();
  _s public.chat_signals;
  _note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into _s from public.chat_signals s where s.id = p_id;
  if not found or _s.status <> 'new' then
    raise exception 'not_found: Сигнал не найден или уже разобран' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform public._chat_decide(_s.user_id, p_action, _note, _staff, 'signal:' || p_id, 'signal_' || _s.kind, 'signals');
  -- Решение — о человеке: закрывает все его открытые сигналы.
  update public.chat_signals s set status = 'resolved',
    resolution = case p_action when 'dismiss' then 'dismissed' when 'warn' then 'warned' when 'mute_7' then 'muted_7'
      when 'mute_30' then 'muted_30' else 'blocked' end,
    note = _note, resolved_at = now(), resolved_by = _staff
  where s.status = 'new' and s.user_id = _s.user_id;
end
$$;

-- ---------- 5) списки переписок — только активному аккаунту ----------
-- Как в 20261127230000_cc_friend_chat.sql, плюс assert_active_user.
create or replace function public.my_friend_chats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  return (
    with mine as (
      select c.user_low, c.user_high, c.last_message_at,
        case when c.user_low = _uid then c.user_high else c.user_low end as peer
      from public.friend_chats c
      where (c.user_low = _uid or c.user_high = _uid) and c.last_message_at is not null
    )
    select coalesce(jsonb_agg(jsonb_build_object(
        'other', public._friend_person(m.peer),
        'can_write', public._are_friends(_uid, m.peer),
        'last_at', m.last_message_at,
        'last', (select jsonb_build_object('body', left(x.body, 120), 'mine', x.sender_id = _uid)
                 from public.friend_messages x where x.user_low = m.user_low and x.user_high = m.user_high
                 order by x.created_at desc, x.id desc limit 1),
        'unread', (select count(*) from public.friend_messages x
                   where x.user_low = m.user_low and x.user_high = m.user_high and x.sender_id <> _uid
                     and x.created_at > coalesce((select r.read_at from public.friend_chat_reads r
                       where r.user_low = m.user_low and r.user_high = m.user_high and r.user_id = _uid),
                       '-infinity'::timestamptz)))
      order by m.last_message_at desc), '[]'::jsonb)
    from mine m
    where public.is_active_user(m.peer) and not public._blocked_pair(_uid, m.peer));
end
$$;

create or replace function public.my_friend_unread()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  return (
    with unread as (
      select p.username, count(x.id)::int as n
      from public.friend_chats c
      join public.profiles p on p.id = case when c.user_low = _uid then c.user_high else c.user_low end
      join public.friend_messages x on x.user_low = c.user_low and x.user_high = c.user_high and x.sender_id <> _uid
      left join public.friend_chat_reads r on r.user_low = c.user_low and r.user_high = c.user_high and r.user_id = _uid
      where (c.user_low = _uid or c.user_high = _uid)
        and x.created_at > coalesce(r.read_at, '-infinity'::timestamptz)
        and public.is_active_user(p.id) and not public._blocked_pair(_uid, p.id)
      group by p.username
    )
    select jsonb_build_object(
      'total', coalesce((select sum(n) from unread), 0),
      'by_user', coalesce((select jsonb_object_agg(username, n) from unread where username is not null), '{}'::jsonb)));
end
$$;

-- Как в 20261127200000_cc_booking_chat.sql, плюс assert_active_user.
create or replace function public.my_chat_unread()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  return (
    with mine as (
      select b.id, 'tourist' as role from public.bookings b where b.tourist_id = _uid
      union all
      select b.id, 'organizer' from public.bookings b
      join public.tours t on t.id = b.tour_id
      join public.organizer_profiles o on o.id = t.organizer_id
      where o.user_id = _uid and b.tourist_id is not null
    ), unread as (
      select m.id, m.role, count(x.id)::int as n
      from mine m
      join public.booking_messages x on x.booking_id = m.id and x.sender_id <> _uid
      left join public.booking_chat_reads r on r.booking_id = m.id and r.user_id = _uid
      where x.created_at > coalesce(r.read_at, '-infinity'::timestamptz)
      group by m.id, m.role
    )
    select jsonb_build_object(
      'tourist', coalesce((select sum(n) from unread where role = 'tourist'), 0),
      'organizer', coalesce((select sum(n) from unread where role = 'organizer'), 0),
      'by_booking', coalesce((select jsonb_object_agg(id, n) from unread), '{}'::jsonb)));
end
$$;

-- ---------- 6) переписка по заявке и блокировка ----------
-- Турист и организатор заявки заблокировали друг друга (в любую сторону).
create or replace function public._booking_chat_blocked(_booking uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select public._blocked_pair(b.tourist_id, o.user_id)
    from public.bookings b
    join public.tours t on t.id = b.tour_id
    join public.organizer_profiles o on o.id = t.organizer_id
    where b.id = _booking), false)
$$;

-- Как в 20261127235000_cc_chat_safety.sql, плюс blocked.
create or replace function public.booking_chat(p_booking uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _role text := public._booking_chat_role(p_booking, _uid);
  _other uuid;
begin
  if _role is null then
    raise exception 'chat_not_found: Чат не найден' using errcode = 'P0002', hint = 'chat_not_found';
  end if;
  _other := public._booking_chat_other(p_booking, _role);
  return jsonb_build_object(
    'role', _role,
    'open', public._booking_chat_open(p_booking) and not public._booking_chat_blocked(p_booking),
    'blocked', public._booking_chat_blocked(p_booking),
    'other', case when _role = 'tourist' then (
        select jsonb_build_object('name', o.display_name, 'avatar', o.logo_url)
        from public.bookings b join public.tours t on t.id = b.tour_id
        join public.organizer_profiles o on o.id = t.organizer_id where b.id = p_booking)
      else (
        select jsonb_build_object('name', coalesce(nullif(btrim(p.name), ''), b.contact_name), 'avatar', p.avatar_url)
        from public.bookings b left join public.profiles p on p.id = b.tourist_id where b.id = p_booking) end,
    'other_read_at', (select r.read_at from public.booking_chat_reads r where r.booking_id = p_booking and r.user_id = _other),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.sender_id = _uid, 'body', m.body,
          'created_at', m.created_at,
          'flags', case when m.sender_id = _uid then '[]'::jsonb else to_jsonb(public._chat_flags(m.body)) end)
        order by m.created_at, m.id)
      from (select * from public.booking_messages x where x.booking_id = p_booking
            order by x.created_at desc, x.id desc limit 200) m), '[]'::jsonb));
end
$$;

-- Как в 20261128100000_cc_chat_filter.sql, плюс отказ при блокировке.
create or replace function public.send_booking_message(p_booking uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _role text := public._booking_chat_role(p_booking, _uid);
  _body text := btrim(coalesce(p_body, ''));
  _m public.booking_messages;
  _blocked text;
  _until timestamptz;
begin
  if _role is null then
    raise exception 'chat_not_found: Чат не найден' using errcode = 'P0002', hint = 'chat_not_found';
  end if;
  if public._booking_chat_blocked(p_booking) then
    raise exception 'chat_user_blocked: Один из вас заблокировал другого: переписка только для чтения'
      using errcode = '42501', hint = 'chat_user_blocked';
  end if;
  if not public._booking_chat_open(p_booking) then
    raise exception 'chat_closed: Заявка закрыта: переписка только для чтения'
      using errcode = '22023', hint = 'chat_closed';
  end if;
  if char_length(_body) < 1 or char_length(_body) > 2000 then
    raise exception 'chat_invalid_text: Сообщение — от 1 до 2000 символов'
      using errcode = '22023', hint = 'chat_invalid_text';
  end if;
  if (select count(*) from public.booking_messages m
      where m.booking_id = p_booking and m.sender_id = _uid and m.created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'chat_rate_limited: Слишком много сообщений подряд. Подождите немного'
      using errcode = '54000', hint = 'chat_rate_limited';
  end if;
  -- Запрет писать — раньше фильтра: попытки под запретом не считаются.
  select r.muted_until into _until from public.chat_restrictions r where r.user_id = _uid;
  if _until is not null and _until > now() then
    raise exception 'chat_restricted: Отправка сообщений ограничена' using errcode = '42501', hint = 'chat_restricted';
  end if;
  _blocked := public._chat_screen(_uid, _body, 'b:' || p_booking);
  if _blocked is not null then
    return jsonb_build_object('blocked', _blocked);
  end if;

  insert into public.booking_messages (booking_id, sender_id, sender_role, body)
  values (p_booking, _uid, _role, _body)
  returning * into _m;
  -- Своё прочитано.
  insert into public.booking_chat_reads (booking_id, user_id, read_at) values (p_booking, _uid, clock_timestamp())
  on conflict (booking_id, user_id) do update set read_at = excluded.read_at;
  perform public._booking_chat_notify(_m, public._booking_chat_other(p_booking, _role));
  return jsonb_build_object('id', _m.id, 'mine', true, 'body', _m.body, 'created_at', _m.created_at);
end
$$;

-- ---------- права ----------
revoke all on function public._chat_restriction_sync(uuid) from public, anon, authenticated;
revoke all on function public._chat_decide(uuid, text, text, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public._booking_chat_blocked(uuid) from public, anon, authenticated;
