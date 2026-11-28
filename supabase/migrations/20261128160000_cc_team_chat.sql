-- Переписка с командой Tourricon (docs/team-chat.md).
--
-- 1) У каждого аккаунта одна переписка с командой: team_chats (одна строка
--    на человека), team_messages, отметки «прочитал до» у человека и у команды
--    (общая на всех сотрудников).
-- 2) Человек пишет команде сам или отвечает ей: дружба не нужна; запрет писать
--    из «Переписки» (chat_restrictions) сюда не действует — так человек может
--    его оспорить. Текст 1–2000 знаков, не больше 30 сообщений за 10 минут.
-- 3) Модератор и админ видят все переписки с командой, находят человека по
--    @нику, имени или email и пишут первыми. Человек видит «Команда
--    Tourricon»; команда видит, кто из сотрудников что написал.
-- 4) Telegram, очередь чатов (telegram_chat_notifications):
--    team_message — человеку, на его языке, одна весточка на пачку, как у
--    друзей; без переключателей уведомлений, как служебные;
--    team_inbox — каждому активному модератору и админу с ботом, по-русски,
--    одна на переписку, пока команда её не прочитала.
-- 5) Удалённый аккаунт уносит переписку (on delete cascade) и весточки команде
--    с его текстом (team_chats_forget).
--
-- Только добавляет: ни одна существующая функция не заменяется. Повторный
-- запуск ничего не меняет.

-- ---------- 1) таблицы ----------
create table if not exists public.team_chats (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  last_message_at timestamptz,
  -- «Прочитал до»: человек и команда (кто из сотрудников открыл последним).
  user_read_at timestamptz,
  team_read_at timestamptz,
  team_read_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
alter table public.team_chats enable row level security;
revoke all on public.team_chats from public, anon, authenticated;

create table if not exists public.team_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.team_chats (user_id) on delete cascade,
  -- true — от команды (author_id — сотрудник), false — от самого человека.
  from_team boolean not null,
  author_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists team_messages_chat_idx on public.team_messages (user_id, created_at);
alter table public.team_messages enable row level security;
revoke all on public.team_messages from public, anon, authenticated;

-- ---------- 2) кто ----------
-- Человек для карточек: имя, ник, фото, статус и компания, если он организатор.
create or replace function public._team_person(_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('id', p.id, 'username', p.username, 'name', p.name,
    'first_name', p.first_name, 'avatar_url', p.avatar_url, 'status', p.status,
    'organizer', (select jsonb_build_object('name', o.display_name, 'slug', o.slug)
                  from public.organizer_profiles o where o.user_id = p.id limit 1))
  from public.profiles p where p.id = _id
$$;

create or replace function public._team_name(_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(nullif(btrim(p.first_name), ''), nullif(btrim(p.name), ''),
    case when p.username is not null then '@' || p.username end, 'Tourricon')
  from public.profiles p where p.id = _id
$$;

create or replace function public._team_check_text(_body text)
returns void
language plpgsql
immutable
as $$
begin
  if char_length(_body) < 1 or char_length(_body) > 2000 then
    raise exception 'chat_invalid_text: Сообщение — от 1 до 2000 символов'
      using errcode = '22023', hint = 'chat_invalid_text';
  end if;
end
$$;

-- ---------- 3) Telegram ----------
alter table public.telegram_chat_notifications drop constraint if exists telegram_chat_notifications_kind_check;
alter table public.telegram_chat_notifications add constraint telegram_chat_notifications_kind_check
  check (kind in ('chat_message', 'friend_message', 'chat_report_new', 'chat_warned', 'chat_restricted',
                  'chat_signal', 'legal_update', 'team_message', 'team_inbox'));

-- Человеку: «Сообщение от команды Tourricon». Пока он не прочитал переписку
-- после прошлой весточки, 15 минут новые не дублируются.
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

-- Команде: «Новое сообщение команде от …» — каждому активному сотруднику с
-- ботом, кроме самого автора; одна на переписку, пока команда её не прочитала.
create or replace function public._team_inbox_notify(_m public.team_messages)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _staff record;
  _read timestamptz;
  _person public.profiles;
  _org text;
begin
  select c.team_read_at into _read from public.team_chats c where c.user_id = _m.user_id;
  select * into _person from public.profiles p where p.id = _m.user_id;
  select o.display_name into _org from public.organizer_profiles o where o.user_id = _m.user_id limit 1;
  for _staff in
    select a.user_id, a.chat_id from public.telegram_accounts a
    join public.profiles p on p.id = a.user_id
    where (p.is_admin or p.is_moderator) and p.status = 'active' and p.id <> _m.user_id
      and a.chat_id is not null and a.bot_can_message and a.bot_blocked_at is null
  loop
    if exists (select 1 from public.telegram_chat_notifications n
               where n.kind = 'team_inbox' and n.user_id = _staff.user_id
                 and n.data ->> 'user_id' = _m.user_id::text
                 and n.created_at > coalesce(_read, '-infinity'::timestamptz)) then
      continue;
    end if;
    insert into public.telegram_chat_notifications (dedupe_key, kind, user_id, chat_id, lang, data)
    values ('team_inbox:' || _m.id || ':' || _staff.user_id, 'team_inbox', _staff.user_id, _staff.chat_id, 'ru',
      jsonb_build_object('user_id', _m.user_id, 'username', _person.username,
        'sender_name', public._team_name(_m.user_id), 'organizer', _org, 'text', left(_m.body, 300)))
    on conflict (dedupe_key) do nothing;
  end loop;
end
$$;

-- ---------- 4) человек ----------
-- {team_read_at, messages: [{id, mine, team, body, created_at}]} — последние 200.
create or replace function public.my_team_chat()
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
    'team_read_at', (select c.team_read_at from public.team_chats c where c.user_id = _uid),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'mine', not m.from_team, 'team', m.from_team,
          'body', m.body, 'created_at', m.created_at) order by m.created_at, m.id)
      from (select * from public.team_messages x where x.user_id = _uid
            order by x.created_at desc, x.id desc limit 200) m), '[]'::jsonb));
end
$$;

-- Для строки в «Сообщениях» и счётчиков: {unread, last_at, last: {body, mine}}.
create or replace function public.my_team_unread()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'unread', coalesce((select count(*) from public.team_messages m join public.team_chats c on c.user_id = m.user_id
                        where m.user_id = auth.uid() and m.from_team
                          and m.created_at > coalesce(c.user_read_at, '-infinity'::timestamptz)), 0),
    'last_at', (select c.last_message_at from public.team_chats c where c.user_id = auth.uid()),
    'last', (select jsonb_build_object('body', left(m.body, 120), 'mine', not m.from_team)
             from public.team_messages m where m.user_id = auth.uid()
             order by m.created_at desc, m.id desc limit 1))
  where auth.uid() is not null
$$;

create or replace function public.team_chat_read()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  update public.team_chats c set user_read_at = clock_timestamp() where c.user_id = _uid;
end
$$;

create or replace function public.send_team_message(p_body text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _body text := btrim(coalesce(p_body, ''));
  _m public.team_messages;
begin
  perform public._team_check_text(_body);
  if (select count(*) from public.team_messages m
      where m.user_id = _uid and not m.from_team and m.created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'chat_rate_limited: Слишком много сообщений подряд. Подождите немного'
      using errcode = '54000', hint = 'chat_rate_limited';
  end if;
  insert into public.team_chats (user_id, last_message_at, user_read_at)
  values (_uid, clock_timestamp(), clock_timestamp())
  on conflict (user_id) do update set last_message_at = excluded.last_message_at, user_read_at = excluded.user_read_at;
  insert into public.team_messages (user_id, from_team, author_id, body)
  values (_uid, false, _uid, _body)
  returning * into _m;
  perform public._team_inbox_notify(_m);
  return jsonb_build_object('id', _m.id, 'mine', true, 'team', false, 'body', _m.body, 'created_at', _m.created_at);
end
$$;

-- ---------- 5) команда ----------
-- Переписки, где есть сообщения: непрочитанные командой сверху, потом свежие.
-- p_query — часть @ника, имени или email.
create or replace function public.staff_team_chats(p_query text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _q text := nullif(lower(btrim(regexp_replace(coalesce(p_query, ''), '^\s*@', ''))), '');
begin
  return coalesce((
    with found as (
      select c.user_id, c.last_message_at,
        (select count(*) from public.team_messages m
         where m.user_id = c.user_id and not m.from_team
           and m.created_at > coalesce(c.team_read_at, '-infinity'::timestamptz)) as unread
      from public.team_chats c
      join public.profiles p on p.id = c.user_id
      left join auth.users u on u.id = c.user_id
      where c.last_message_at is not null
        and (_q is null or strpos(lower(coalesce(p.username, '')), _q) > 0
             or strpos(lower(coalesce(p.name, '')), _q) > 0
             or strpos(lower(coalesce(u.email::text, '')), _q) > 0)
    ), chats as (
      select * from found f order by (f.unread > 0) desc, f.last_message_at desc limit 200
    )
    select jsonb_agg(jsonb_build_object(
        'person', public._team_person(c.user_id),
        'last_at', c.last_message_at,
        'unread', c.unread,
        'last', (select jsonb_build_object('body', left(m.body, 120), 'team', m.from_team)
                 from public.team_messages m where m.user_id = c.user_id
                 order by m.created_at desc, m.id desc limit 1))
      order by (c.unread > 0) desc, c.last_message_at desc)
    from chats c), '[]'::jsonb);
end
$$;

-- Кому написать: до 20 человек по части @ника, имени или email (от 2 знаков).
create or replace function public.staff_team_find_people(p_query text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _q text := lower(btrim(regexp_replace(coalesce(p_query, ''), '^\s*@', '')));
begin
  if char_length(_q) < 2 then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(x.card order by x.exact desc, x.name)
    from (
      select public._team_person(p.id) || jsonb_build_object('email', u.email,
          'has_chat', exists (select 1 from public.team_chats c where c.user_id = p.id and c.last_message_at is not null)) as card,
        (lower(coalesce(p.username, '')) = _q or lower(coalesce(u.email::text, '')) = _q) as exact,
        coalesce(p.name, p.username, '') as name
      from public.profiles p
      left join auth.users u on u.id = p.id
      where p.id <> _uid
        and (strpos(lower(coalesce(p.username, '')), _q) > 0
             or strpos(lower(coalesce(p.name, '')), _q) > 0
             or strpos(lower(coalesce(u.email::text, '')), _q) > 0)
      order by exact desc, coalesce(p.name, p.username, '')
      limit 20
    ) x), '[]'::jsonb);
end
$$;

-- Переписка с человеком (может быть пустой — команда пишет первой):
-- {person (+ email), user_read_at, team_read_at, messages: [{id, mine, team, author, body, created_at}]}.
-- mine — от команды: в админке это «наша» сторона.
create or replace function public.staff_team_chat(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _c public.team_chats;
begin
  if p_user is null or not exists (select 1 from public.profiles p where p.id = p_user) then
    raise exception 'chat_not_found: Переписка не найдена' using errcode = 'P0002', hint = 'chat_not_found';
  end if;
  select * into _c from public.team_chats c where c.user_id = p_user;
  return jsonb_build_object(
    'person', public._team_person(p_user) || jsonb_build_object('email', (select u.email from auth.users u where u.id = p_user)),
    'user_read_at', _c.user_read_at,
    'team_read_at', _c.team_read_at,
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.from_team, 'team', m.from_team,
          'author', case when m.from_team then coalesce(public._team_name(m.author_id), 'Tourricon') end,
          'body', m.body, 'created_at', m.created_at) order by m.created_at, m.id)
      from (select * from public.team_messages x where x.user_id = p_user
            order by x.created_at desc, x.id desc limit 200) m), '[]'::jsonb));
end
$$;

create or replace function public.staff_team_chat_read(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
begin
  update public.team_chats c set team_read_at = clock_timestamp(), team_read_by = _uid where c.user_id = p_user;
end
$$;

create or replace function public.staff_send_team_message(p_user uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _body text := btrim(coalesce(p_body, ''));
  _m public.team_messages;
begin
  if p_user is null or not exists (select 1 from public.profiles p where p.id = p_user) then
    raise exception 'chat_not_found: Переписка не найдена' using errcode = 'P0002', hint = 'chat_not_found';
  end if;
  if p_user = _uid then
    raise exception 'team_chat_self: Себе от имени команды не пишут' using errcode = '22023', hint = 'team_chat_self';
  end if;
  perform public._team_check_text(_body);
  insert into public.team_chats (user_id, last_message_at, team_read_at, team_read_by)
  values (p_user, clock_timestamp(), clock_timestamp(), _uid)
  on conflict (user_id) do update set last_message_at = excluded.last_message_at,
    team_read_at = excluded.team_read_at, team_read_by = excluded.team_read_by;
  insert into public.team_messages (user_id, from_team, author_id, body)
  values (p_user, true, _uid, _body)
  returning * into _m;
  perform public._team_message_notify(_m);
  return jsonb_build_object('id', _m.id, 'mine', true, 'team', true, 'author', public._team_name(_uid),
    'body', _m.body, 'created_at', _m.created_at);
end
$$;

-- Для значка «Переписка» в меню админки: сколько переписок ждут ответа.
create or replace function public.staff_team_unread()
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
begin
  return (select count(distinct c.user_id)::int from public.team_chats c
          join public.team_messages m on m.user_id = c.user_id and not m.from_team
          where m.created_at > coalesce(c.team_read_at, '-infinity'::timestamptz));
end
$$;

-- ---------- 6) переписка удалена — без весточек команде с её текстом ----------
create or replace function public._team_chats_forget()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.telegram_chat_notifications n
  where n.kind = 'team_inbox' and n.data ->> 'user_id' = old.user_id::text;
  return null;
end
$$;

drop trigger if exists team_chats_forget on public.team_chats;
create trigger team_chats_forget
  after delete on public.team_chats
  for each row execute function public._team_chats_forget();

-- ---------- права ----------
revoke all on function public._team_person(uuid) from public, anon, authenticated;
revoke all on function public._team_name(uuid) from public, anon, authenticated;
revoke all on function public._team_check_text(text) from public, anon, authenticated;
revoke all on function public._team_message_notify(public.team_messages) from public, anon, authenticated;
revoke all on function public._team_inbox_notify(public.team_messages) from public, anon, authenticated;
revoke all on function public._team_chats_forget() from public, anon, authenticated;
revoke all on function public.my_team_chat() from public, anon;
grant execute on function public.my_team_chat() to authenticated;
revoke all on function public.my_team_unread() from public, anon;
grant execute on function public.my_team_unread() to authenticated;
revoke all on function public.team_chat_read() from public, anon;
grant execute on function public.team_chat_read() to authenticated;
revoke all on function public.send_team_message(text) from public, anon;
grant execute on function public.send_team_message(text) to authenticated;
revoke all on function public.staff_team_chats(text) from public, anon;
grant execute on function public.staff_team_chats(text) to authenticated;
revoke all on function public.staff_team_find_people(text) from public, anon;
grant execute on function public.staff_team_find_people(text) to authenticated;
revoke all on function public.staff_team_chat(uuid) from public, anon;
grant execute on function public.staff_team_chat(uuid) to authenticated;
revoke all on function public.staff_team_chat_read(uuid) from public, anon;
grant execute on function public.staff_team_chat_read(uuid) to authenticated;
revoke all on function public.staff_send_team_message(uuid, text) from public, anon;
grant execute on function public.staff_send_team_message(uuid, text) to authenticated;
revoke all on function public.staff_team_unread() from public, anon;
grant execute on function public.staff_team_unread() to authenticated;
