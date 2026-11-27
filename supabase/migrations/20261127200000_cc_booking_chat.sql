-- Чат туриста и организатора по заявке (docs/booking-chat.md).
--
-- 1) Переписка живёт внутри заявки: пишут только турист (аккаунт заявки) и
--    организатор тура (аккаунт его профиля организатора). Команда её не
--    читает. Гостевая заявка без аккаунта чата не имеет.
-- 2) Писать можно, пока заявка новая или подтверждённая, и 30 дней после
--    состоявшейся поездки; отклонённая и отменённая — только чтение.
-- 3) Только текст, до 2000 знаков; не больше 30 сообщений за 10 минут от
--    одного человека в одной заявке.
-- 4) Непрочитанное считается по отметке «прочитал до» у каждого из двоих.
-- 5) Получателю — сообщение в Telegram со ссылкой на чат (своя очередь
--    telegram_chat_notifications). Пока он не прочитал прошлое, новые
--    сообщения в течение 15 минут не шлются: одна весточка на пачку.
-- 6) Турист удалил аккаунт (заявка осталась без него, docs/account-deletion.md):
--    переписка по заявке удаляется целиком — чата без туриста нет.
--
-- Только добавляет. Повторный запуск ничего не меняет.

-- ---------- 1) таблицы ----------
create table if not exists public.booking_messages (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  -- Аккаунт удалён — его сообщения уходят с ним.
  sender_id uuid not null references public.profiles (id) on delete cascade,
  sender_role text not null check (sender_role in ('tourist', 'organizer')),
  body text not null check (char_length(body) between 1 and 2000),
  -- The moment of writing, not of the transaction: the order of messages and «прочитал до» hold.
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists booking_messages_booking_idx on public.booking_messages (booking_id, created_at);
alter table public.booking_messages enable row level security;
revoke all on public.booking_messages from public, anon, authenticated;

create table if not exists public.booking_chat_reads (
  booking_id uuid not null references public.bookings (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  read_at timestamptz not null default clock_timestamp(),
  primary key (booking_id, user_id)
);
alter table public.booking_chat_reads enable row level security;
revoke all on public.booking_chat_reads from public, anon, authenticated;

-- ---------- 2) кто в чате и открыт ли он ----------
-- «tourist», «organizer» или null.
create or replace function public._booking_chat_role(_booking uuid, _uid uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when b.tourist_id = _uid then 'tourist'
    when exists (select 1 from public.tours t join public.organizer_profiles o on o.id = t.organizer_id
                 where t.id = b.tour_id and o.user_id = _uid) then 'organizer'
  end
  from public.bookings b
  where b.id = _booking and _uid is not null and b.tourist_id is not null
$$;

-- Аккаунт по ту сторону.
create or replace function public._booking_chat_other(_booking uuid, _role text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select case when _role = 'tourist'
    then (select o.user_id from public.tours t join public.organizer_profiles o on o.id = t.organizer_id
          where t.id = b.tour_id)
    else b.tourist_id end
  from public.bookings b where b.id = _booking
$$;

create or replace function public._booking_chat_open(_booking uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select b.status in ('new', 'accepted')
    or (b.status = 'completed' and coalesce(b.desired_date, b.status_changed_at::date) >= current_date - 30)
  from public.bookings b where b.id = _booking
$$;

-- ---------- 3) прочитать ----------
-- {role, open, other: {name, avatar}, other_read_at, messages: [{id, mine, body, created_at}]}
-- (последние 200).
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
    'open', public._booking_chat_open(p_booking),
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
          'created_at', m.created_at) order by m.created_at, m.id)
      from (select * from public.booking_messages x where x.booking_id = p_booking
            order by x.created_at desc, x.id desc limit 200) m), '[]'::jsonb));
end
$$;

-- Отметить прочитанным всё, что есть.
create or replace function public.booking_chat_read(p_booking uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  if public._booking_chat_role(p_booking, _uid) is null then
    raise exception 'chat_not_found: Чат не найден' using errcode = 'P0002', hint = 'chat_not_found';
  end if;
  insert into public.booking_chat_reads (booking_id, user_id, read_at) values (p_booking, _uid, clock_timestamp())
  on conflict (booking_id, user_id) do update set read_at = excluded.read_at;
end
$$;

-- Непрочитанное этого аккаунта: {tourist, organizer, by_booking: {id: n}}.
create or replace function public.my_chat_unread()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with mine as (
    select b.id, 'tourist' as role from public.bookings b where b.tourist_id = auth.uid()
    union all
    select b.id, 'organizer' from public.bookings b
    join public.tours t on t.id = b.tour_id
    join public.organizer_profiles o on o.id = t.organizer_id
    where o.user_id = auth.uid() and b.tourist_id is not null
  ), unread as (
    select m.id, m.role, count(x.id)::int as n
    from mine m
    join public.booking_messages x on x.booking_id = m.id and x.sender_id <> auth.uid()
    left join public.booking_chat_reads r on r.booking_id = m.id and r.user_id = auth.uid()
    where x.created_at > coalesce(r.read_at, '-infinity'::timestamptz)
    group by m.id, m.role
  )
  select jsonb_build_object(
    'tourist', coalesce((select sum(n) from unread where role = 'tourist'), 0),
    'organizer', coalesce((select sum(n) from unread where role = 'organizer'), 0),
    'by_booking', coalesce((select jsonb_object_agg(id, n) from unread), '{}'::jsonb))
  where auth.uid() is not null
$$;

-- ---------- 4) Telegram: своя очередь ----------
create table if not exists public.telegram_chat_notifications (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null unique,
  kind text not null constraint telegram_chat_notifications_kind_check check (kind in ('chat_message')),
  booking_id uuid references public.bookings (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete cascade,
  chat_id bigint not null,
  lang text not null default 'ru'
    constraint telegram_chat_notifications_lang_check check (lang in ('ru', 'en', 'ky')),
  data jsonb not null default '{}',
  status text not null default 'pending'
    constraint telegram_chat_notifications_status_check check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  last_error text,
  telegram_message_id bigint,
  locked_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists telegram_chat_notifications_pending_idx
  on public.telegram_chat_notifications (created_at) where status in ('pending', 'sending');
create index if not exists telegram_chat_notifications_booking_idx
  on public.telegram_chat_notifications (booking_id, user_id, created_at);
alter table public.telegram_chat_notifications enable row level security;
revoke all on public.telegram_chat_notifications from public, anon, authenticated;
grant all on public.telegram_chat_notifications to service_role;

create or replace function public.telegram_chat_claim(p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _site text;
  _batch jsonb;
begin
  update public.telegram_chat_notifications set status = 'pending', locked_at = null
  where status = 'sending' and locked_at < now() - interval '15 minutes';

  select s.site_url into _site from public.telegram_settings s where s.id;
  with batch as (
    select m.id from public.telegram_chat_notifications m
    where m.status = 'pending'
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

create or replace function public.telegram_chat_mark(
  p_id uuid, p_ok boolean, p_error text default null, p_message_id bigint default null, p_final boolean default false)
returns void
language sql
security definer
set search_path = public
as $$
  update public.telegram_chat_notifications set
    status = case when p_ok then 'sent' when p_final or attempts >= 5 then 'failed' else 'pending' end,
    sent_at = case when p_ok then now() end,
    last_error = case when p_ok then null else left(coalesce(p_error, 'error'), 500) end,
    telegram_message_id = coalesce(p_message_id, telegram_message_id),
    locked_at = null
  where id = p_id and status = 'sending'
$$;

-- Весточка получателю; не чаще одной на пачку, пока прошлое не прочитано.
create or replace function public._booking_chat_notify(_m public.booking_messages, _to uuid)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _account public.telegram_accounts;
  _lang text;
  _read timestamptz;
  _tour text;
  _sender text;
begin
  if _to is null or not public.is_active_user(_to) then
    return;
  end if;
  select * into _account from public.telegram_accounts a where a.user_id = _to;
  if not found or _account.chat_id is null or not _account.bot_can_message
    or not _account.notify_bookings or _account.bot_blocked_at is not null then
    return;
  end if;
  select r.read_at into _read from public.booking_chat_reads r where r.booking_id = _m.booking_id and r.user_id = _to;
  if exists (select 1 from public.telegram_chat_notifications n
             where n.booking_id = _m.booking_id and n.user_id = _to
               and n.created_at > now() - interval '15 minutes'
               and n.created_at > coalesce(_read, '-infinity'::timestamptz)) then
    return;
  end if;
  select case when p.preferred_language in ('en', 'ky') then p.preferred_language else 'ru' end into _lang
  from public.profiles p where p.id = _to;
  select coalesce(tt.title, t.title) into _tour
  from public.bookings b join public.tours t on t.id = b.tour_id
  left join public.tour_translations tt on tt.tour_id = t.id and tt.lang = _lang
  where b.id = _m.booking_id;
  _sender := case when _m.sender_role = 'organizer' then (
      select o.display_name from public.bookings b join public.tours t on t.id = b.tour_id
      join public.organizer_profiles o on o.id = t.organizer_id where b.id = _m.booking_id)
    else (select coalesce(nullif(btrim(p.first_name), ''), nullif(btrim(p.name), ''), b.contact_name)
          from public.bookings b left join public.profiles p on p.id = b.tourist_id where b.id = _m.booking_id) end;
  insert into public.telegram_chat_notifications (dedupe_key, kind, booking_id, user_id, chat_id, lang, data)
  values ('chat:' || _m.id || ':' || _to, 'chat_message', _m.booking_id, _to, _account.chat_id, coalesce(_lang, 'ru'),
    jsonb_build_object('tour_title', _tour, 'sender_name', _sender,
      'to', case when _m.sender_role = 'tourist' then 'organizer' else 'tourist' end,
      'text', left(_m.body, 300)))
  on conflict (dedupe_key) do nothing;
end
$function$;

-- ---------- 5) написать ----------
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
begin
  if _role is null then
    raise exception 'chat_not_found: Чат не найден' using errcode = 'P0002', hint = 'chat_not_found';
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

-- ---------- 6) заявка без туриста — без переписки ----------
create or replace function public._bookings_chat_forget()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if old.tourist_id is not null and new.tourist_id is null then
    delete from public.booking_messages where booking_id = new.id;
    delete from public.booking_chat_reads where booking_id = new.id;
    delete from public.telegram_chat_notifications where booking_id = new.id;
  end if;
  return null;
end
$function$;

drop trigger if exists bookings_chat_forget on public.bookings;
create trigger bookings_chat_forget
  after update of tourist_id on public.bookings
  for each row execute function public._bookings_chat_forget();

-- ---------- права ----------
revoke all on function public._booking_chat_role(uuid, uuid) from public, anon, authenticated;
revoke all on function public._booking_chat_other(uuid, text) from public, anon, authenticated;
revoke all on function public._booking_chat_open(uuid) from public, anon, authenticated;
revoke all on function public._booking_chat_notify(public.booking_messages, uuid) from public, anon, authenticated;
revoke all on function public._bookings_chat_forget() from public, anon, authenticated;
revoke all on function public.booking_chat(uuid) from public, anon;
grant execute on function public.booking_chat(uuid) to authenticated;
revoke all on function public.booking_chat_read(uuid) from public, anon;
grant execute on function public.booking_chat_read(uuid) to authenticated;
revoke all on function public.my_chat_unread() from public, anon;
grant execute on function public.my_chat_unread() to authenticated;
revoke all on function public.send_booking_message(uuid, text) from public, anon;
grant execute on function public.send_booking_message(uuid, text) to authenticated;
revoke all on function public.telegram_chat_claim(integer) from public, anon, authenticated;
grant execute on function public.telegram_chat_claim(integer) to service_role;
revoke all on function public.telegram_chat_mark(uuid, boolean, text, bigint, boolean) from public, anon, authenticated;
grant execute on function public.telegram_chat_mark(uuid, boolean, text, bigint, boolean) to service_role;
