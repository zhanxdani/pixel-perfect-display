-- Безопасность переписки, шаг 2: жалоба на переписку и модерация
-- (docs/chat-safety.md).
--
-- 1) chat_reports_from() — с какого момента действует новая редакция
--    Политики конфиденциальности: модератор видит переписку только по
--    жалобе её участника. Тот же день — NEXT_EDITION в src/lib/legalEdition.ts.
-- 2) report_chat(вид, заявка или ник, причина, комментарий): участник
--    жалуется на переписку; база сама прикладывает последние 50 сообщений
--    (chat_reports.messages). Одна открытая жалоба на человека, 10 в день.
--    Три жалобы от разных людей за 7 дней — отправка сообщений
--    приостанавливается до решения модератора.
-- 3) chat_restrictions: запрет писать до даты и предупреждение; запрет
--    проверяет триггер на booking_messages и friend_messages.
-- 4) my_chat_safety(): можно ли уже жаловаться, мой запрет, предупреждение.
-- 5) Модерация (администратор и модератор): staff_chat_reports(статус),
--    staff_resolve_chat_report(жалоба, решение, заметка) — нарушения нет,
--    предупредить, запретить писать на 7 или 30 дней, заблокировать
--    аккаунт (admin_set_user_status). Решение закрывает все открытые жалобы
--    на этого человека.
-- 6) Telegram в очереди чатов: команде — «Жалоба на переписку»
--    (chat_report_new), нарушителю — предупреждение (chat_warned) и запрет
--    (chat_restricted).
-- 7) Жалобы хранятся 3 года после решения, затем удаляются (при новой жалобе).
--
-- Повторный запуск ничего не меняет.

-- ---------- 1) с какого момента ----------
create or replace function public.chat_reports_from()
returns timestamptz
language sql
immutable
set search_path = public
as $$
  select '2026-12-05 00:00:00+06'::timestamptz
$$;

-- ---------- 2) таблицы ----------
create table if not exists public.chat_reports (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('booking', 'friend')),
  booking_id uuid references public.bookings (id) on delete set null,
  reporter_id uuid references public.profiles (id) on delete set null,
  target_id uuid references public.profiles (id) on delete set null,
  reporter_name text,
  target_name text,
  -- Тур заявки или «друзья»: чтобы модератор понимал, о чём переписка.
  context text,
  reason text not null check (reason in ('fraud', 'drugs', 'harassment', 'spam', 'offensive', 'other')),
  comment text check (char_length(comment) <= 1000),
  -- Последние 50 сообщений: [{from: reporter|target, body, created_at, flags}].
  messages jsonb not null default '[]',
  status text not null default 'new' check (status in ('new', 'resolved')),
  resolution text check (resolution in ('dismissed', 'warned', 'muted_7', 'muted_30', 'blocked')),
  note text check (char_length(note) <= 1000),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id) on delete set null
);
create unique index if not exists chat_reports_open_key on public.chat_reports (reporter_id, target_id) where status = 'new';
create index if not exists chat_reports_status_idx on public.chat_reports (status, created_at desc);
create index if not exists chat_reports_target_idx on public.chat_reports (target_id, created_at desc);
alter table public.chat_reports enable row level security;
revoke all on public.chat_reports from public, anon, authenticated;

create table if not exists public.chat_restrictions (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  -- Писать нельзя до этого времени; 'infinity' — до решения модератора.
  muted_until timestamptz,
  auto boolean not null default false,
  warned_at timestamptz,
  reason text check (char_length(reason) <= 1000),
  set_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.chat_restrictions enable row level security;
revoke all on public.chat_restrictions from public, anon, authenticated;

-- ---------- 3) запрет писать ----------
create or replace function public._chat_restriction_check()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _until timestamptz;
begin
  select r.muted_until into _until from public.chat_restrictions r where r.user_id = new.sender_id;
  if _until is not null and _until > now() then
    raise exception 'chat_restricted: Отправка сообщений ограничена' using errcode = '42501', hint = 'chat_restricted';
  end if;
  return new;
end
$$;

drop trigger if exists booking_messages_restriction on public.booking_messages;
create trigger booking_messages_restriction
  before insert on public.booking_messages
  for each row execute function public._chat_restriction_check();
drop trigger if exists friend_messages_restriction on public.friend_messages;
create trigger friend_messages_restriction
  before insert on public.friend_messages
  for each row execute function public._chat_restriction_check();

-- ---------- 4) Telegram ----------
alter table public.telegram_chat_notifications drop constraint if exists telegram_chat_notifications_kind_check;
alter table public.telegram_chat_notifications add constraint telegram_chat_notifications_kind_check
  check (kind in ('chat_message', 'friend_message', 'chat_report_new', 'chat_warned', 'chat_restricted'));

-- Служебная весточка в Telegram: о жалобе, предупреждении и запрете — без
-- переключателей уведомлений, как о безопасности аккаунта.
create or replace function public._chat_notice(_to uuid, _kind text, _key text, _data jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _account public.telegram_accounts;
  _lang text;
begin
  select * into _account from public.telegram_accounts a where a.user_id = _to;
  if not found or _account.chat_id is null or not _account.bot_can_message or _account.bot_blocked_at is not null then
    return;
  end if;
  select case when p.preferred_language in ('en', 'ky') then p.preferred_language else 'ru' end into _lang
  from public.profiles p where p.id = _to;
  insert into public.telegram_chat_notifications (dedupe_key, kind, user_id, chat_id, lang, data)
  values (_key, _kind, _to, _account.chat_id, case when _kind = 'chat_report_new' then 'ru' else coalesce(_lang, 'ru') end, _data)
  on conflict (dedupe_key) do nothing;
end
$$;

-- ---------- 5) пожаловаться ----------
create or replace function public._chat_person_name(_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(nullif(btrim(p.name), ''), nullif(btrim(p.first_name), ''), '@' || p.username)
    || coalesce(' (@' || p.username || ')', '')
  from public.profiles p where p.id = _id
$$;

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
    insert into public.chat_restrictions (user_id, muted_until, auto, reason, updated_at)
    values (_target, 'infinity', true, 'Три жалобы на переписку за неделю', now())
    on conflict (user_id) do update set muted_until = 'infinity', auto = true,
      reason = excluded.reason, updated_at = now();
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

-- ---------- 6) моё состояние ----------
create or replace function public.my_chat_safety()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'reports_from', public.chat_reports_from(),
    'reports_open', now() >= public.chat_reports_from(),
    'muted_until', (select case when r.muted_until > now() then r.muted_until end
                    from public.chat_restrictions r where r.user_id = auth.uid()),
    'muted_auto', coalesce((select r.auto and r.muted_until > now() from public.chat_restrictions r where r.user_id = auth.uid()), false),
    'warned_at', (select case when r.warned_at > now() - interval '7 days' then r.warned_at end
                  from public.chat_restrictions r where r.user_id = auth.uid()))
  where auth.uid() is not null
$$;

-- ---------- 7) модерация ----------
create or replace function public.staff_chat_reports(p_status text default 'new')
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
        'id', r.id, 'kind', r.kind, 'booking_id', r.booking_id, 'context', r.context,
        'reason', r.reason, 'comment', r.comment, 'messages', r.messages, 'status', r.status,
        'resolution', r.resolution, 'note', r.note, 'created_at', r.created_at, 'resolved_at', r.resolved_at,
        'reporter', jsonb_build_object('id', r.reporter_id, 'name', r.reporter_name),
        'target', jsonb_build_object('id', r.target_id, 'name', r.target_name,
          'status', (select p.status from public.profiles p where p.id = r.target_id),
          'staff', coalesce((select p.is_admin or p.is_moderator from public.profiles p where p.id = r.target_id), false)),
        'reports', (select count(*) from public.chat_reports x where x.target_id = r.target_id and x.status = 'new'),
        'muted_until', (select c.muted_until from public.chat_restrictions c
                        where c.user_id = r.target_id and c.muted_until > now()),
        'muted_auto', coalesce((select c.auto and c.muted_until > now() from public.chat_restrictions c
                                where c.user_id = r.target_id), false))
      order by r.created_at desc)
    from (select * from public.chat_reports x where x.status = coalesce(p_status, 'new')
          order by x.created_at desc limit 100) r), '[]'::jsonb);
end
$$;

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
  _days integer;
begin
  select * into _r from public.chat_reports r where r.id = p_id;
  if not found or _r.status <> 'new' then
    raise exception 'not_found: Жалоба не найдена или уже разобрана' using errcode = 'P0002', hint = 'not_found';
  end if;
  if p_action is null or p_action not in ('dismiss', 'warn', 'mute_7', 'mute_30', 'block') then
    raise exception 'chat_report_invalid_action: Выберите решение' using errcode = '22023', hint = 'invalid_action';
  end if;
  if char_length(coalesce(_note, '')) > 1000 then
    raise exception 'report_comment_too_long: Заметка слишком длинная' using errcode = '22023', hint = 'comment_too_long';
  end if;
  if _r.target_id = _staff then
    raise exception 'moderator_target_forbidden: Жалобу на себя решает другой сотрудник' using errcode = '42501', hint = 'forbidden';
  end if;
  if _r.target_id is not null and p_action <> 'dismiss'
     and exists (select 1 from public.profiles p where p.id = _r.target_id and (p.is_admin or p.is_moderator))
     and not public.is_admin() then
    raise exception 'moderator_target_forbidden: Решение о сотруднике принимает администратор' using errcode = '42501', hint = 'forbidden';
  end if;

  -- Решение — о человеке: закрывает все его открытые жалобы на переписку.
  update public.chat_reports r set status = 'resolved',
    resolution = case p_action when 'dismiss' then 'dismissed' when 'warn' then 'warned' when 'mute_7' then 'muted_7'
      when 'mute_30' then 'muted_30' else 'blocked' end,
    note = _note, resolved_at = now(), resolved_by = _staff
  where r.status = 'new' and (r.id = p_id or (_r.target_id is not null and r.target_id = _r.target_id));

  if _r.target_id is null then
    return;
  end if;

  if p_action in ('dismiss', 'warn') then
    -- Приостановку «до решения» снимает любое решение, кроме запрета.
    update public.chat_restrictions c set muted_until = null, auto = false, updated_at = now(), set_by = _staff
    where c.user_id = _r.target_id and c.auto;
  end if;
  if p_action = 'warn' then
    insert into public.chat_restrictions (user_id, warned_at, reason, set_by, updated_at)
    values (_r.target_id, now(), _note, _staff, now())
    on conflict (user_id) do update set warned_at = now(), reason = excluded.reason, set_by = _staff, updated_at = now();
    perform public._chat_notice(_r.target_id, 'chat_warned', 'chat_warned:' || p_id, jsonb_build_object('reason', _r.reason));
  elsif p_action in ('mute_7', 'mute_30') then
    _days := case p_action when 'mute_7' then 7 else 30 end;
    insert into public.chat_restrictions (user_id, muted_until, auto, reason, set_by, updated_at)
    values (_r.target_id, now() + make_interval(days => _days), false, _note, _staff, now())
    on conflict (user_id) do update set muted_until = excluded.muted_until, auto = false,
      reason = excluded.reason, set_by = _staff, updated_at = now();
    perform public._chat_notice(_r.target_id, 'chat_restricted', 'chat_restricted:' || p_id,
      jsonb_build_object('reason', _r.reason, 'until', now() + make_interval(days => _days)));
  elsif p_action = 'block' then
    perform public.admin_set_user_status(_r.target_id, 'blocked',
      coalesce(_note, 'Жалоба на переписку: ' || _r.reason));
  end if;
end
$$;

-- ---------- права ----------
revoke all on function public.chat_reports_from() from public, anon, authenticated;
revoke all on function public._chat_restriction_check() from public, anon, authenticated;
revoke all on function public._chat_notice(uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public._chat_person_name(uuid) from public, anon, authenticated;
revoke all on function public.report_chat(text, text, text, text) from public, anon;
grant execute on function public.report_chat(text, text, text, text) to authenticated;
revoke all on function public.my_chat_safety() from public, anon;
grant execute on function public.my_chat_safety() to authenticated;
revoke all on function public.staff_chat_reports(text) from public, anon;
grant execute on function public.staff_chat_reports(text) to authenticated;
revoke all on function public.staff_resolve_chat_report(uuid, text, text) from public, anon;
grant execute on function public.staff_resolve_chat_report(uuid, text, text) to authenticated;
