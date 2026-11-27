-- Личные сообщения между друзьями (docs/friend-chat.md).
--
-- 1) Переписка один на один. Писать могут только взаимные друзья
--    (_are_friends), оба активны, блокировки нет.
-- 2) Перестали дружить — переписка остаётся, только для чтения. Блокировка в
--    любую сторону — переписку не видит ни один из двоих.
-- 3) Только текст, до 2000 знаков; не больше 30 сообщений за 10 минут от
--    одного человека в одной переписке.
-- 4) Непрочитанное — по отметке «прочитал до» у каждого из двоих.
-- 5) Telegram: вид «friend_message» в очереди чатов (telegram_chat_notifications,
--    20261127200000_cc_booking_chat.sql); одна весточка на пачку, как у чата
--    заявки. telegram_chat_claim получает p_kinds: версия бота без шаблона
--    берёт только «chat_message».
-- 6) Удалённый аккаунт уносит переписку целиком (on delete cascade) и
--    весточки в Telegram с его текстом, ушедшие другу (friend_chats_forget).
--
-- Заменяется только telegram_chat_claim (прежнее определение —
-- 20261127200000_cc_booking_chat.sql). Повторный запуск ничего не меняет.

-- ---------- 1) таблицы ----------
create table if not exists public.friend_chats (
  user_low uuid not null references public.profiles (id) on delete cascade,
  user_high uuid not null references public.profiles (id) on delete cascade,
  last_message_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_low, user_high),
  check (user_low < user_high)
);
alter table public.friend_chats enable row level security;
revoke all on public.friend_chats from public, anon, authenticated;

create table if not exists public.friend_messages (
  id uuid primary key default gen_random_uuid(),
  user_low uuid not null,
  user_high uuid not null,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  -- The moment of writing, not of the transaction: the order and «прочитал до» hold.
  created_at timestamptz not null default clock_timestamp(),
  foreign key (user_low, user_high) references public.friend_chats (user_low, user_high) on delete cascade
);
create index if not exists friend_messages_chat_idx on public.friend_messages (user_low, user_high, created_at);
alter table public.friend_messages enable row level security;
revoke all on public.friend_messages from public, anon, authenticated;

create table if not exists public.friend_chat_reads (
  user_low uuid not null,
  user_high uuid not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  read_at timestamptz not null default clock_timestamp(),
  primary key (user_low, user_high, user_id),
  foreign key (user_low, user_high) references public.friend_chats (user_low, user_high) on delete cascade
);
alter table public.friend_chat_reads enable row level security;
revoke all on public.friend_chat_reads from public, anon, authenticated;

-- ---------- 2) с кем ----------
-- Собеседник по нику; null — нет такого, он не активен или есть блокировка.
create or replace function public._friend_chat_peer(_uid uuid, _username text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select p.id from public.profiles p
  where lower(p.username) = lower(btrim(coalesce(_username, '')))
    and p.id <> _uid
    and public.is_active_user(p.id)
    and not public._blocked_pair(_uid, p.id)
$$;

create or replace function public._friend_person(_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('id', p.id, 'username', p.username, 'name', p.name,
    'first_name', p.first_name, 'avatar_url', p.avatar_url)
  from public.profiles p where p.id = _id
$$;

-- ---------- 3) прочитать ----------
-- {other, can_write, other_read_at, messages: [{id, mine, body, created_at}]} (последние 200).
create or replace function public.friend_chat(p_username text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _peer uuid := public._friend_chat_peer(_uid, p_username);
  _low uuid;
  _high uuid;
  _friends boolean;
begin
  if _peer is null then
    raise exception 'chat_not_found: Переписка не найдена' using errcode = 'P0002', hint = 'chat_not_found';
  end if;
  _low := least(_uid, _peer);
  _high := greatest(_uid, _peer);
  _friends := public._are_friends(_uid, _peer);
  if not _friends and not exists (select 1 from public.friend_chats c where c.user_low = _low and c.user_high = _high) then
    raise exception 'chat_not_found: Переписка не найдена' using errcode = 'P0002', hint = 'chat_not_found';
  end if;
  return jsonb_build_object(
    'other', public._friend_person(_peer),
    'can_write', _friends,
    'other_read_at', (select r.read_at from public.friend_chat_reads r
      where r.user_low = _low and r.user_high = _high and r.user_id = _peer),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.sender_id = _uid, 'body', m.body,
          'created_at', m.created_at) order by m.created_at, m.id)
      from (select * from public.friend_messages x where x.user_low = _low and x.user_high = _high
            order by x.created_at desc, x.id desc limit 200) m), '[]'::jsonb));
end
$$;

create or replace function public.friend_chat_read(p_username text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _peer uuid := public._friend_chat_peer(_uid, p_username);
begin
  if _peer is null or not exists (select 1 from public.friend_chats c
      where c.user_low = least(_uid, _peer) and c.user_high = greatest(_uid, _peer)) then
    return;
  end if;
  insert into public.friend_chat_reads (user_low, user_high, user_id, read_at)
  values (least(_uid, _peer), greatest(_uid, _peer), _uid, clock_timestamp())
  on conflict (user_low, user_high, user_id) do update set read_at = excluded.read_at;
end
$$;

-- Переписки этого аккаунта, свежие сверху: собеседник, последнее сообщение,
-- непрочитанное, можно ли писать. Без блокированных.
create or replace function public.my_friend_chats()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with mine as (
    select c.user_low, c.user_high, c.last_message_at,
      case when c.user_low = auth.uid() then c.user_high else c.user_low end as peer
    from public.friend_chats c
    where (c.user_low = auth.uid() or c.user_high = auth.uid()) and c.last_message_at is not null
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'other', public._friend_person(m.peer),
      'can_write', public._are_friends(auth.uid(), m.peer),
      'last_at', m.last_message_at,
      'last', (select jsonb_build_object('body', left(x.body, 120), 'mine', x.sender_id = auth.uid())
               from public.friend_messages x where x.user_low = m.user_low and x.user_high = m.user_high
               order by x.created_at desc, x.id desc limit 1),
      'unread', (select count(*) from public.friend_messages x
                 where x.user_low = m.user_low and x.user_high = m.user_high and x.sender_id <> auth.uid()
                   and x.created_at > coalesce((select r.read_at from public.friend_chat_reads r
                     where r.user_low = m.user_low and r.user_high = m.user_high and r.user_id = auth.uid()),
                     '-infinity'::timestamptz)))
    order by m.last_message_at desc), '[]'::jsonb)
  from mine m
  where auth.uid() is not null and public.is_active_user(m.peer) and not public._blocked_pair(auth.uid(), m.peer)
$$;

-- {total, by_user: {username: n}}.
create or replace function public.my_friend_unread()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with unread as (
    select p.username, count(x.id)::int as n
    from public.friend_chats c
    join public.profiles p on p.id = case when c.user_low = auth.uid() then c.user_high else c.user_low end
    join public.friend_messages x on x.user_low = c.user_low and x.user_high = c.user_high and x.sender_id <> auth.uid()
    left join public.friend_chat_reads r on r.user_low = c.user_low and r.user_high = c.user_high and r.user_id = auth.uid()
    where (c.user_low = auth.uid() or c.user_high = auth.uid())
      and x.created_at > coalesce(r.read_at, '-infinity'::timestamptz)
      and public.is_active_user(p.id) and not public._blocked_pair(auth.uid(), p.id)
    group by p.username
  )
  select jsonb_build_object(
    'total', coalesce((select sum(n) from unread), 0),
    'by_user', coalesce((select jsonb_object_agg(username, n) from unread where username is not null), '{}'::jsonb))
  where auth.uid() is not null
$$;

-- ---------- 4) Telegram ----------
alter table public.telegram_chat_notifications drop constraint if exists telegram_chat_notifications_kind_check;
alter table public.telegram_chat_notifications add constraint telegram_chat_notifications_kind_check
  check (kind in ('chat_message', 'friend_message'));

-- Живое определение (20261127200000_cc_booking_chat.sql) с p_kinds: версия бота
-- без шаблона «friend_message» берёт только «chat_message».
drop function if exists public.telegram_chat_claim(integer);
create or replace function public.telegram_chat_claim(p_limit integer default 20, p_kinds text[] default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _site text;
  _batch jsonb;
  _kinds text[] := coalesce(p_kinds, array['chat_message']);
begin
  update public.telegram_chat_notifications set status = 'pending', locked_at = null
  where status = 'sending' and locked_at < now() - interval '15 minutes';

  select s.site_url into _site from public.telegram_settings s where s.id;
  with batch as (
    select m.id from public.telegram_chat_notifications m
    where m.status = 'pending' and m.kind = any (_kinds)
    order by m.created_at, m.id
    limit greatest(coalesce(p_limit, 20), 1)
    for update skip locked
  ), claimed as (
    update public.telegram_chat_notifications m
    set status = 'sending', attempts = m.attempts + 1, locked_at = now()
    from batch
    where m.id = batch.id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'dedupe_key', c.dedupe_key,
      'chat_id', c.chat_id, 'lang', c.lang, 'user_id', c.user_id, 'booking_id', c.booking_id,
      'data', c.data, 'site_url', _site, 'chat', true)
    order by c.created_at, c.id), '[]'::jsonb)
  into _batch
  from claimed c;
  return _batch;
end
$function$;

create or replace function public._friend_chat_notify(_m public.friend_messages, _to uuid)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _account public.telegram_accounts;
  _lang text;
  _read timestamptz;
  _from public.profiles;
begin
  if not public.is_active_user(_to) then
    return;
  end if;
  select * into _account from public.telegram_accounts a where a.user_id = _to;
  -- «Друзья и поездки в Telegram» (notify_social, docs/social.md).
  if not found or _account.chat_id is null or not _account.bot_can_message
    or not coalesce(_account.notify_social, true) or _account.bot_blocked_at is not null then
    return;
  end if;
  select r.read_at into _read from public.friend_chat_reads r
  where r.user_low = _m.user_low and r.user_high = _m.user_high and r.user_id = _to;
  if exists (select 1 from public.telegram_chat_notifications n
             where n.kind = 'friend_message' and n.user_id = _to and n.data ->> 'from' = _m.sender_id::text
               and n.created_at > now() - interval '15 minutes'
               and n.created_at > coalesce(_read, '-infinity'::timestamptz)) then
    return;
  end if;
  select case when p.preferred_language in ('en', 'ky') then p.preferred_language else 'ru' end into _lang
  from public.profiles p where p.id = _to;
  select * into _from from public.profiles p where p.id = _m.sender_id;
  insert into public.telegram_chat_notifications (dedupe_key, kind, user_id, chat_id, lang, data)
  values ('friend:' || _m.id || ':' || _to, 'friend_message', _to, _account.chat_id, coalesce(_lang, 'ru'),
    jsonb_build_object('from', _m.sender_id, 'from_username', _from.username,
      'sender_name', coalesce(nullif(btrim(_from.first_name), ''), nullif(btrim(_from.name), ''), '@' || _from.username),
      'text', left(_m.body, 300)))
  on conflict (dedupe_key) do nothing;
end
$function$;

-- ---------- 5) написать ----------
create or replace function public.send_friend_message(p_username text, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _peer uuid := public._friend_chat_peer(_uid, p_username);
  _body text := btrim(coalesce(p_body, ''));
  _low uuid;
  _high uuid;
  _m public.friend_messages;
begin
  if _peer is null then
    raise exception 'chat_not_found: Переписка не найдена' using errcode = 'P0002', hint = 'chat_not_found';
  end if;
  if not public._are_friends(_uid, _peer) then
    raise exception 'chat_not_friends: Писать можно только друзьям'
      using errcode = '42501', hint = 'chat_not_friends';
  end if;
  if char_length(_body) < 1 or char_length(_body) > 2000 then
    raise exception 'chat_invalid_text: Сообщение — от 1 до 2000 символов'
      using errcode = '22023', hint = 'chat_invalid_text';
  end if;
  _low := least(_uid, _peer);
  _high := greatest(_uid, _peer);
  if (select count(*) from public.friend_messages m
      where m.user_low = _low and m.user_high = _high and m.sender_id = _uid
        and m.created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'chat_rate_limited: Слишком много сообщений подряд. Подождите немного'
      using errcode = '54000', hint = 'chat_rate_limited';
  end if;

  insert into public.friend_chats (user_low, user_high, last_message_at) values (_low, _high, clock_timestamp())
  on conflict (user_low, user_high) do update set last_message_at = excluded.last_message_at;
  insert into public.friend_messages (user_low, user_high, sender_id, body)
  values (_low, _high, _uid, _body)
  returning * into _m;
  insert into public.friend_chat_reads (user_low, user_high, user_id, read_at)
  values (_low, _high, _uid, clock_timestamp())
  on conflict (user_low, user_high, user_id) do update set read_at = excluded.read_at;
  perform public._friend_chat_notify(_m, _peer);
  return jsonb_build_object('id', _m.id, 'mine', true, 'body', _m.body, 'created_at', _m.created_at);
end
$$;

-- ---------- 6) переписка удалена — без весточек с её текстом ----------
-- Весточки получателю, который сам удалён, уходят по user_id; эта убирает
-- те, что ушли другому: в них текст удалённого.
create or replace function public._friend_chats_forget()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.telegram_chat_notifications n
  where n.kind = 'friend_message'
    and n.user_id in (old.user_low, old.user_high)
    and n.data ->> 'from' in (old.user_low::text, old.user_high::text);
  return null;
end
$$;

drop trigger if exists friend_chats_forget on public.friend_chats;
create trigger friend_chats_forget
  after delete on public.friend_chats
  for each row execute function public._friend_chats_forget();

-- ---------- права ----------
revoke all on function public._friend_chats_forget() from public, anon, authenticated;
revoke all on function public._friend_chat_peer(uuid, text) from public, anon, authenticated;
revoke all on function public._friend_person(uuid) from public, anon, authenticated;
revoke all on function public._friend_chat_notify(public.friend_messages, uuid) from public, anon, authenticated;
revoke all on function public.friend_chat(text) from public, anon;
grant execute on function public.friend_chat(text) to authenticated;
revoke all on function public.friend_chat_read(text) from public, anon;
grant execute on function public.friend_chat_read(text) to authenticated;
revoke all on function public.my_friend_chats() from public, anon;
grant execute on function public.my_friend_chats() to authenticated;
revoke all on function public.my_friend_unread() from public, anon;
grant execute on function public.my_friend_unread() to authenticated;
revoke all on function public.send_friend_message(text, text) from public, anon;
grant execute on function public.send_friend_message(text, text) to authenticated;
revoke all on function public.telegram_chat_claim(integer, text[]) from public, anon, authenticated;
grant execute on function public.telegram_chat_claim(integer, text[]) to service_role;
