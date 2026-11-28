-- Безопасность переписки, шаг 3: автоматический фильтр (docs/chat-safety.md).
--
-- 1) chat_filter_terms — список слов, который ведёт команда (/admin/chat):
--    block — сообщение не отправляется; signal — двусмысленное слово,
--    сообщение уходит, но копится сигнал. Слово целиком; со звёздочкой в
--    конце — все слова, которые так начинаются. Начальный список — ниже.
-- 2) _chat_normalize(текст): строчные, ё → е, три и больше одинаковых букв
--    подряд — одна («кооокаин»). Проверяются ещё: латинские двойники
--    кириллицы заменены («кoкаин» с латинской o), и слова по буквам
--    («к.о.к.а.и.н», «к о к а и н») — склеиваются только цепочки одиночных
--    букв, чтобы «склад, менеджер» не стало «кладмен».
-- 3) send_booking_message и send_friend_message (прежние определения —
--    20261127200000_cc_booking_chat.sql, 20261127230000_cc_friend_chat.sql)
--    проверяют текст до записи. Запрещённое — сообщение не сохраняется, ответ
--    {blocked: категория}: не ошибка, чтобы отметка о попытке осталась.
--    Одинаковый текст (от 20 знаков) пятому собеседнику за сутки —
--    {blocked: 'mass'}. Новый аккаунт (меньше суток) начинает не больше 3
--    переписок с друзьями за сутки (chat_new_account_limit).
-- 4) Отметки без текста (chat_filter_hits) и сигналы для команды
--    (chat_signals): человек, вид, категория, сколько раз. Текст сообщения
--    команда не видит: переписку читают только по жалобе.
--    Три попытки запрещённого за сутки — отправка приостанавливается до
--    решения модератора. Сигнал команде: такая приостановка; пять сообщений
--    со «signal»-словами за сутки; рассылка; трое разных людей заблокировали
--    за неделю.
-- 5) Команда: staff_chat_signals, staff_resolve_chat_signal; список слов:
--    staff_chat_filter_terms, staff_save_chat_filter_term,
--    staff_delete_chat_filter_term.
-- 6) Решение по жалобе и по сигналу — одна функция _chat_decide;
--    staff_resolve_chat_report (20261128000000_cc_chat_reports.sql) заменена.
--    Решение обнуляет счётчики фильтра у этого человека.
-- 7) Telegram команде — chat_signal.
-- 8) Отметки хранятся 30 дней, разобранные сигналы — год.
--
-- Повторный запуск ничего не меняет.

-- ---------- 1) нормализация ----------
create or replace function public._chat_normalize(_body text)
returns text
language sql
immutable
set search_path = public
as $$
  select regexp_replace(regexp_replace(
    translate(lower(translate(coalesce(_body, ''),
      'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯҢӨҮ', 'абвгдеёжзийклмнопрстуфхцчшщъыьэюяңөү')), 'ё', 'е'),
    '\s+', ' ', 'g'), '([a-zа-яңөү])\1{2,}', '\1', 'g')
$$;

-- Латинские буквы и цифры, похожие на кириллицу, — кириллицей.
create or replace function public._chat_cyrillic(_norm text)
returns text
language sql
immutable
set search_path = public
as $$
  select regexp_replace(translate(_norm, 'aeopcxykmthb03', 'аеорсхукмтнвоз'), '([а-я])\1{2,}', '\1', 'g')
$$;

-- ---------- 2) список слов ----------
create table if not exists public.chat_filter_terms (
  id uuid primary key default gen_random_uuid(),
  term text not null check (char_length(term) between 2 and 60),
  mode text not null check (mode in ('block', 'signal')),
  category text not null check (category in ('drugs', 'sex', 'weapons', 'fraud', 'other')),
  active boolean not null default true,
  -- Считаются сами (триггер): основа без звёздочки, со звёздочкой ли, шаблон.
  stem text not null default '',
  prefix boolean not null default false,
  pattern text not null default '',
  note text check (char_length(note) <= 300),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists chat_filter_terms_term_key on public.chat_filter_terms (term);
alter table public.chat_filter_terms enable row level security;
revoke all on public.chat_filter_terms from public, anon, authenticated;

create or replace function public._chat_filter_term_prepare()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.term := regexp_replace(btrim(lower(new.term)), '\s+', ' ', 'g');
  new.prefix := right(new.term, 1) = '*';
  new.stem := public._chat_normalize(rtrim(new.term, '*'));
  new.pattern := '(^|[^a-zа-яңөү0-9])'
    || regexp_replace(new.stem, '([.^$*+?()\[\]{}|\\])', '\\\1', 'g')
    || case when new.prefix then '' else '([^a-zа-яңөү0-9]|$)' end;
  new.updated_at := now();
  return new;
end
$$;

drop trigger if exists chat_filter_terms_prepare on public.chat_filter_terms;
create trigger chat_filter_terms_prepare
  before insert or update of term on public.chat_filter_terms
  for each row execute function public._chat_filter_term_prepare();

-- Начальный список. Только однозначное блокируется; «фен», «соль», «трава»,
-- «шишки», «грибы», «план» не входят вовсе — это обычные слова в поездке.
insert into public.chat_filter_terms (term, mode, category, note) values
  -- Наркотики: блокировать.
  ('кокаин*', 'block', 'drugs', null),
  ('героин', 'block', 'drugs', 'не «героиня»: только эти формы'),
  ('героина', 'block', 'drugs', null),
  ('героину', 'block', 'drugs', null),
  ('героином', 'block', 'drugs', null),
  ('мефедрон*', 'block', 'drugs', null),
  ('меф', 'block', 'drugs', null),
  ('мефа', 'block', 'drugs', null),
  ('мефом', 'block', 'drugs', null),
  ('амфетамин*', 'block', 'drugs', null),
  ('метамфетамин*', 'block', 'drugs', null),
  ('первитин*', 'block', 'drugs', null),
  ('гашиш*', 'block', 'drugs', null),
  ('марихуан*', 'block', 'drugs', null),
  ('анаша', 'block', 'drugs', null),
  ('анаши', 'block', 'drugs', null),
  ('анашу', 'block', 'drugs', null),
  ('анашой', 'block', 'drugs', null),
  ('спайс*', 'block', 'drugs', null),
  ('экстази', 'block', 'drugs', null),
  ('мдма', 'block', 'drugs', null),
  ('лсд', 'block', 'drugs', null),
  ('кетамин*', 'block', 'drugs', null),
  ('метадон*', 'block', 'drugs', null),
  ('опиум', 'block', 'drugs', null),
  ('псилоцибин*', 'block', 'drugs', null),
  ('альфа-пвп', 'block', 'drugs', null),
  ('закладчик*', 'block', 'drugs', null),
  ('кладмен*', 'block', 'drugs', null),
  ('cocaine', 'block', 'drugs', null),
  ('heroin', 'block', 'drugs', null),
  ('mephedrone', 'block', 'drugs', null),
  ('amphetamine*', 'block', 'drugs', null),
  ('methamphetamine', 'block', 'drugs', null),
  ('meth', 'block', 'drugs', null),
  ('mdma', 'block', 'drugs', null),
  ('lsd', 'block', 'drugs', null),
  ('ketamine', 'block', 'drugs', null),
  ('marijuana', 'block', 'drugs', null),
  ('hashish', 'block', 'drugs', null),
  ('alpha-pvp', 'block', 'drugs', null),
  ('a-pvp', 'block', 'drugs', null),
  -- Наркотики: двусмысленное — только сигнал.
  ('закладк*', 'signal', 'drugs', 'ещё и «закладки» в браузере'),
  ('конопл*', 'signal', 'drugs', 'растёт у Иссык-Куля, о ней спрашивают'),
  ('травк*', 'signal', 'drugs', null),
  ('бошки', 'signal', 'drugs', null),
  ('дурь', 'signal', 'drugs', null),
  ('барыг*', 'signal', 'drugs', null),
  ('наркотик*', 'signal', 'drugs', 'туристы спрашивают о законах'),
  ('баңгизат*', 'signal', 'drugs', null),
  ('weed', 'signal', 'drugs', null),
  ('cannabis', 'signal', 'drugs', null),
  ('ecstasy', 'signal', 'drugs', null),
  ('drugs', 'signal', 'drugs', null),
  -- Интим-услуги.
  ('интим услуг*', 'block', 'sex', null),
  ('интим за деньги', 'block', 'sex', null),
  ('эскорт услуг*', 'block', 'sex', null),
  ('escort service*', 'block', 'sex', null),
  ('проститутк*', 'signal', 'sex', null),
  ('эскорт*', 'signal', 'sex', null)
on conflict (term) do nothing;

-- Слова, написанные по буквам («к.о.к.а.и.н»): цепочки одиночных букв,
-- склеенные; каждая — отдельным словом.
create or replace function public._chat_spelled(_text text)
returns text
language sql
immutable
set search_path = public
as $$
  select coalesce(string_agg(regexp_replace(m[1], '[^a-zа-яңөү]', '', 'g'), ' '), '')
  from regexp_matches(_text,
    '(?:^|[^a-zа-яңөү])((?:[a-zа-яңөү][^a-zа-яңөү0-9]{1,3}){3,}[a-zа-яңөү])(?=[^a-zа-яңөү]|$)', 'g') m
$$;

-- Что нашёл фильтр: {block: категория, signal: категория} (null — ничего).
create or replace function public._chat_filter(_body text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _v1 text := public._chat_normalize(_body);
  _v2 text;
  _v3 text;
  _v4 text;
  _block text;
  _signal text;
begin
  if btrim(_v1) = '' then
    return jsonb_build_object('block', null, 'signal', null);
  end if;
  _v2 := public._chat_cyrillic(_v1);
  _v3 := public._chat_spelled(_v1);
  _v4 := public._chat_spelled(_v2);
  select (array_agg(t.category order by t.category) filter (where t.mode = 'block'))[1],
         (array_agg(t.category order by t.category) filter (where t.mode = 'signal'))[1]
    into _block, _signal
  from public.chat_filter_terms t
  where t.active and t.pattern <> ''
    and (_v1 ~ t.pattern or _v2 ~ t.pattern or _v3 ~ t.pattern or _v4 ~ t.pattern);
  return jsonb_build_object('block', _block, 'signal', _signal);
end
$$;

-- ---------- 3) отметки и сигналы ----------
create table if not exists public.chat_filter_hits (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('banned', 'suspicious', 'mass')),
  category text,
  created_at timestamptz not null default now()
);
create index if not exists chat_filter_hits_user_idx on public.chat_filter_hits (user_id, kind, created_at desc);
alter table public.chat_filter_hits enable row level security;
revoke all on public.chat_filter_hits from public, anon, authenticated;
revoke all on sequence public.chat_filter_hits_id_seq from public, anon, authenticated;

create table if not exists public.chat_signals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('banned', 'suspicious', 'mass', 'blocked_often')),
  -- Все категории, что попадались: наркотики, интим-услуги…
  categories text[] not null default '{}',
  count integer not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  status text not null default 'new' check (status in ('new', 'resolved')),
  resolution text check (resolution in ('dismissed', 'warned', 'muted_7', 'muted_30', 'blocked')),
  note text check (char_length(note) <= 1000),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id) on delete set null
);
create unique index if not exists chat_signals_open_key on public.chat_signals (user_id, kind) where status = 'new';
create index if not exists chat_signals_status_idx on public.chat_signals (status, last_at desc);
alter table public.chat_signals enable row level security;
revoke all on public.chat_signals from public, anon, authenticated;

alter table public.telegram_chat_notifications drop constraint if exists telegram_chat_notifications_kind_check;
alter table public.telegram_chat_notifications add constraint telegram_chat_notifications_kind_check
  check (kind in ('chat_message', 'friend_message', 'chat_report_new', 'chat_warned', 'chat_restricted', 'chat_signal'));

-- Открыть или пополнить сигнал; команде — в Telegram, когда он новый или
-- когда отправка приостановлена.
create or replace function public._chat_signal(_user uuid, _kind text, _category text, _paused boolean default false)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _id uuid;
  _count integer;
  _new boolean;
  _staff record;
begin
  insert into public.chat_signals (user_id, kind, categories)
  values (_user, _kind, array_remove(array[_category], null))
  on conflict (user_id, kind) where status = 'new'
  do update set count = public.chat_signals.count + 1, last_at = now(),
    categories = array(select distinct c from unnest(public.chat_signals.categories || excluded.categories) c order by c)
  returning id, count, (xmax = 0) into _id, _count, _new;
  if _new or _paused then
    for _staff in
      select p.id from public.profiles p
      where (p.is_admin or p.is_moderator) and p.status = 'active' and p.id <> _user
    loop
      perform public._chat_notice(_staff.id, 'chat_signal',
        'chat_signal:' || _id || ':' || _count || ':' || _staff.id,
        jsonb_build_object('signal_id', _id, 'kind', _kind, 'category', _category, 'count', _count,
          'target_name', public._chat_person_name(_user), 'paused', _paused));
    end loop;
  end if;
  -- Сроки хранения.
  delete from public.chat_filter_hits h where h.created_at < now() - interval '30 days';
  delete from public.chat_signals s where s.status = 'resolved' and s.resolved_at < now() - interval '1 year';
end
$$;

-- Проверка текста перед записью. null — можно отправлять; иначе — почему нельзя.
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
      insert into public.chat_restrictions (user_id, muted_until, auto, reason, updated_at)
      values (_uid, 'infinity', true, 'Три попытки отправить запрещённое за сутки', now())
      on conflict (user_id) do update set muted_until = 'infinity', auto = true,
        reason = excluded.reason, updated_at = now();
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

create index if not exists booking_messages_sender_idx on public.booking_messages (sender_id, created_at desc);
create index if not exists friend_messages_sender_idx on public.friend_messages (sender_id, created_at desc);

-- ---------- 4) отправка ----------
-- Как в 20261127200000_cc_booking_chat.sql, плюс _chat_screen перед записью.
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

-- Как в 20261127230000_cc_friend_chat.sql, плюс _chat_screen и предел для нового аккаунта.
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
  _blocked text;
  _until timestamptz;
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
  -- Новый аккаунт: не больше трёх новых переписок за сутки.
  if not exists (select 1 from public.friend_chats c where c.user_low = _low and c.user_high = _high)
     and (select u.created_at from auth.users u where u.id = _uid) > now() - interval '1 day'
     and (select count(*) from public.friend_chats c
          where (c.user_low = _uid or c.user_high = _uid) and c.created_at > now() - interval '1 day') >= 3 then
    raise exception 'chat_new_account_limit: Новый аккаунт может начать не больше трёх переписок в день'
      using errcode = '54000', hint = 'chat_new_account_limit';
  end if;
  select r.muted_until into _until from public.chat_restrictions r where r.user_id = _uid;
  if _until is not null and _until > now() then
    raise exception 'chat_restricted: Отправка сообщений ограничена' using errcode = '42501', hint = 'chat_restricted';
  end if;
  _blocked := public._chat_screen(_uid, _body, 'f:' || _low || ':' || _high);
  if _blocked is not null then
    return jsonb_build_object('blocked', _blocked);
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

-- ---------- 5) часто блокируют ----------
create or replace function public._user_blocks_signal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select count(distinct b.blocker_id) from public.user_blocks b
      where b.blocked_id = new.blocked_id and b.created_at > now() - interval '7 days') >= 3 then
    perform public._chat_signal(new.blocked_id, 'blocked_often', null);
  end if;
  return null;
end
$$;

drop trigger if exists user_blocks_signal on public.user_blocks;
create trigger user_blocks_signal
  after insert on public.user_blocks
  for each row execute function public._user_blocks_signal();

-- ---------- 6) решение команды ----------
-- О человеке, по жалобе или по сигналу: проверка прав, запрет, предупреждение,
-- блокировка, весточка в Telegram.
create or replace function public._chat_decide(_target uuid, _action text, _note text, _staff uuid, _key text, _reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _days integer;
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

  -- Решение обнуляет счётчики фильтра: прежние попытки больше не считаются.
  delete from public.chat_filter_hits h where h.user_id = _target and h.kind in ('banned', 'suspicious');
  if _action in ('dismiss', 'warn') then
    -- Приостановку «до решения» снимает любое решение, кроме запрета.
    update public.chat_restrictions c set muted_until = null, auto = false, updated_at = now(), set_by = _staff
    where c.user_id = _target and c.auto;
  end if;
  if _action = 'warn' then
    insert into public.chat_restrictions (user_id, warned_at, reason, set_by, updated_at)
    values (_target, now(), _note, _staff, now())
    on conflict (user_id) do update set warned_at = now(), reason = excluded.reason, set_by = _staff, updated_at = now();
    perform public._chat_notice(_target, 'chat_warned', 'chat_warned:' || _key, jsonb_build_object('reason', _reason));
  elsif _action in ('mute_7', 'mute_30') then
    _days := case _action when 'mute_7' then 7 else 30 end;
    insert into public.chat_restrictions (user_id, muted_until, auto, reason, set_by, updated_at)
    values (_target, now() + make_interval(days => _days), false, _note, _staff, now())
    on conflict (user_id) do update set muted_until = excluded.muted_until, auto = false,
      reason = excluded.reason, set_by = _staff, updated_at = now();
    perform public._chat_notice(_target, 'chat_restricted', 'chat_restricted:' || _key,
      jsonb_build_object('reason', _reason, 'until', now() + make_interval(days => _days)));
  elsif _action = 'block' then
    perform public.admin_set_user_status(_target, 'blocked', coalesce(_note, 'Переписка: ' || _reason));
  end if;
end
$$;

-- Как в 20261128000000_cc_chat_reports.sql, через _chat_decide.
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
  perform public._chat_decide(_r.target_id, p_action, _note, _staff, p_id::text, _r.reason);
  -- Решение — о человеке: закрывает все его открытые жалобы на переписку.
  update public.chat_reports r set status = 'resolved',
    resolution = case p_action when 'dismiss' then 'dismissed' when 'warn' then 'warned' when 'mute_7' then 'muted_7'
      when 'mute_30' then 'muted_30' else 'blocked' end,
    note = _note, resolved_at = now(), resolved_by = _staff
  where r.status = 'new' and (r.id = p_id or (_r.target_id is not null and r.target_id = _r.target_id));
end
$$;

create or replace function public.staff_chat_signals(p_status text default 'new')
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
        'id', s.id, 'kind', s.kind, 'categories', to_jsonb(s.categories), 'count', s.count,
        'first_at', s.first_at, 'last_at', s.last_at, 'status', s.status, 'resolution', s.resolution, 'note', s.note,
        'user', jsonb_build_object('id', s.user_id, 'name', public._chat_person_name(s.user_id),
          'status', p.status, 'staff', p.is_admin or p.is_moderator),
        'muted_until', (select c.muted_until from public.chat_restrictions c
                        where c.user_id = s.user_id and c.muted_until > now()),
        'muted_auto', coalesce((select c.auto and c.muted_until > now() from public.chat_restrictions c
                                where c.user_id = s.user_id), false))
      order by s.last_at desc)
    from (select * from public.chat_signals x where x.status = coalesce(p_status, 'new')
          order by x.last_at desc limit 100) s
    join public.profiles p on p.id = s.user_id), '[]'::jsonb);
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
  perform public._chat_decide(_s.user_id, p_action, _note, _staff, 'signal:' || p_id, 'signal_' || _s.kind);
  -- Решение — о человеке: закрывает все его открытые сигналы.
  update public.chat_signals s set status = 'resolved',
    resolution = case p_action when 'dismiss' then 'dismissed' when 'warn' then 'warned' when 'mute_7' then 'muted_7'
      when 'mute_30' then 'muted_30' else 'blocked' end,
    note = _note, resolved_at = now(), resolved_by = _staff
  where s.status = 'new' and s.user_id = _s.user_id;
end
$$;

-- ---------- 7) список слов для команды ----------
create or replace function public.staff_chat_filter_terms()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_moderator();
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'term', t.term, 'mode', t.mode, 'category', t.category,
        'active', t.active, 'note', t.note, 'updated_at', t.updated_at)
      order by t.category, t.mode, t.term)
    from public.chat_filter_terms t), '[]'::jsonb);
end
$$;

create or replace function public.staff_save_chat_filter_term(p_id uuid, p_term text, p_mode text, p_category text,
  p_active boolean default true, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _staff uuid := public.assert_moderator();
  _term text := regexp_replace(btrim(lower(coalesce(p_term, ''))), '\s+', ' ', 'g');
  _id uuid;
begin
  if char_length(rtrim(_term, '*')) < 2 or char_length(_term) > 60 or _term ~ '\*.' then
    raise exception 'chat_filter_invalid_term: Слово — от 2 до 60 знаков, звёздочка только в конце'
      using errcode = '22023', hint = 'chat_filter_invalid_term';
  end if;
  if p_mode is null or p_mode not in ('block', 'signal') or p_category is null
     or p_category not in ('drugs', 'sex', 'weapons', 'fraud', 'other') then
    raise exception 'chat_filter_invalid_term: Выберите, что делать, и категорию'
      using errcode = '22023', hint = 'chat_filter_invalid_term';
  end if;
  if exists (select 1 from public.chat_filter_terms t where t.term = _term and t.id is distinct from p_id) then
    raise exception 'chat_filter_duplicate: Такое слово уже есть в списке' using errcode = '23505', hint = 'duplicate';
  end if;
  if p_id is null then
    insert into public.chat_filter_terms (term, mode, category, active, note, created_by)
    values (_term, p_mode, p_category, coalesce(p_active, true), nullif(btrim(coalesce(p_note, '')), ''), _staff)
    returning id into _id;
  else
    update public.chat_filter_terms t set term = _term, mode = p_mode, category = p_category,
      active = coalesce(p_active, true), note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now()
    where t.id = p_id returning id into _id;
    if _id is null then
      raise exception 'not_found: Слово не найдено' using errcode = 'P0002', hint = 'not_found';
    end if;
  end if;
  return _id;
end
$$;

create or replace function public.staff_delete_chat_filter_term(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_moderator();
  delete from public.chat_filter_terms t where t.id = p_id;
end
$$;

-- ---------- права ----------
revoke all on function public._chat_normalize(text) from public, anon, authenticated;
revoke all on function public._chat_cyrillic(text) from public, anon, authenticated;
revoke all on function public._chat_spelled(text) from public, anon, authenticated;
revoke all on function public._chat_filter_term_prepare() from public, anon, authenticated;
revoke all on function public._chat_filter(text) from public, anon, authenticated;
revoke all on function public._chat_signal(uuid, text, text, boolean) from public, anon, authenticated;
revoke all on function public._chat_screen(uuid, text, text) from public, anon, authenticated;
revoke all on function public._user_blocks_signal() from public, anon, authenticated;
revoke all on function public._chat_decide(uuid, text, text, uuid, text, text) from public, anon, authenticated;
revoke all on function public.staff_chat_signals(text) from public, anon;
grant execute on function public.staff_chat_signals(text) to authenticated;
revoke all on function public.staff_resolve_chat_signal(uuid, text, text) from public, anon;
grant execute on function public.staff_resolve_chat_signal(uuid, text, text) to authenticated;
revoke all on function public.staff_chat_filter_terms() from public, anon;
grant execute on function public.staff_chat_filter_terms() to authenticated;
revoke all on function public.staff_save_chat_filter_term(uuid, text, text, text, boolean, text) from public, anon;
grant execute on function public.staff_save_chat_filter_term(uuid, text, text, text, boolean, text) to authenticated;
revoke all on function public.staff_delete_chat_filter_term(uuid) from public, anon;
grant execute on function public.staff_delete_chat_filter_term(uuid) to authenticated;
