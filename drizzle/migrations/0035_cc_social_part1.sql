-- Друзья, профиль путешественника, «Хочу поехать», поездки вместе, лента и
-- уведомления (docs/social.md).
--
-- 1) Таблицы: friendships (одна строка на пару, pending | accepted), user_blocks,
--    profile_privacy и profile_item_visibility (кто что видит), wish_intents
--    («Поеду с тобой»), wish_match_log (совпадение 👍 — один раз на пару и тур),
--    group_trips и group_trip_members («Поездка вместе»), social_events (лента),
--    social_notifications (колокольчик), profile_reports («Пожаловаться»),
--    social_rate_log (лимиты), telegram_social_notifications (своя очередь
--    сообщений в Telegram о друзьях и поездках). bookings.group_trip_id,
--    profiles.city / cover / social_onboarded_at, telegram_accounts.notify_social.
-- 2) Правила видимости в одном месте: can_see(viewer, owner, visibility).
--    Раздел: everyone | friends | only_me; тур в разделе может быть только
--    строже (ещё hidden). 👍 до первого входа в новый профиль
--    (social_onboarded_at) никому, кроме владельца, не видны.
-- 3) Функции сайта (security definer, только активный вошедший): друзья,
--    приватность, профиль (get_traveller_profile — и гостю), «Поеду с тобой»,
--    поездки вместе (get_group_trip — и гостю), карточки, лента, уведомления,
--    счётчики. Совпадения 👍 и лента 👍 — триггер на tour_likes: set_tour_like
--    не меняется.
-- 4) Пересозданы из последних определений (порядок e2e/support/migrations.mjs):
--    create_booking (drizzle/migrations/0004_cc_i18n_error_codes.sql) — теперь
--    обёртка над _create_booking с тем же поведением; create_review (там же) —
--    отзыв участника поездки вместе; save_my_profile
--    (drizzle/migrations/0027_cc_telegram.sql) — плюс city и cover;
--    booking_emails_queue (0027) — «группа друзей» в письмах и Telegram
--    организатору; telegram_set_notify (0027) — /stop выключает и «Друзья и
--    поездки»; my_telegram_status
--    (supabase/migrations/20261105230000_cc_whatsapp_login.sql) — плюс
--    notify_social. Общую очередь Telegram (telegram_notifications, её список
--    видов и telegram_notifications_claim) миграция не трогает: у сообщений о
--    друзьях и поездках своя таблица и telegram_social_claim / _mark, их берёт
--    только новая telegram-notify. Статус поездки повторяет статус её заявки —
--    триггер на bookings (так и при смене статуса админом);
--    _change_booking_status не меняется.
-- 5) reviews: один отзыв на заявку и человека (booking_id, tourist_id) вместо
--    одного на заявку: участники поездки вместе пишут отзыв к её заявке.
--
-- Повторный запуск ничего не меняет.

-- ---------- 1) таблицы ----------

alter table public.profiles add column if not exists social_onboarded_at timestamptz;
alter table public.profiles add column if not exists city text;
alter table public.profiles add column if not exists cover text not null default 'teal';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_city_check') then
    alter table public.profiles add constraint profiles_city_check check (char_length(city) between 1 and 60);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_cover_check') then
    alter table public.profiles add constraint profiles_cover_check
      check (cover in ('teal', 'lake', 'sunset', 'gold'));
  end if;
end $$;

alter table public.telegram_accounts add column if not exists notify_social boolean not null default true;

-- Друзья: одна строка на пару, user_low < user_high. Заявка (pending) живёт 60 дней.
create table if not exists public.friendships (
  user_low uuid not null references public.profiles (id) on delete cascade,
  user_high uuid not null references public.profiles (id) on delete cascade,
  requested_by uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  primary key (user_low, user_high),
  check (user_low < user_high),
  check (requested_by = user_low or requested_by = user_high)
);
create index if not exists friendships_high_idx on public.friendships (user_high, status);
create index if not exists friendships_requested_idx on public.friendships (requested_by, status, created_at);

create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists user_blocks_blocked_idx on public.user_blocks (blocked_id);

-- Нет строки — значения по умолчанию (_privacy()).
create table if not exists public.profile_privacy (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  completed text not null default 'friends' check (completed in ('everyone', 'friends', 'only_me')),
  wishlist text not null default 'friends' check (wishlist in ('everyone', 'friends', 'only_me')),
  upcoming text not null default 'friends' check (upcoming in ('everyone', 'friends', 'only_me')),
  reviews text not null default 'everyone' check (reviews in ('everyone', 'friends', 'only_me')),
  friends_list text not null default 'friends' check (friends_list in ('everyone', 'friends', 'only_me')),
  who_can_add text not null default 'everyone' check (who_can_add in ('everyone', 'friends_of_friends', 'nobody')),
  updated_at timestamptz not null default now()
);

-- Свой выбор у тура в «Пройденных» и «Скоро еду»: ref_id — заявка или поездка вместе.
create table if not exists public.profile_item_visibility (
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('completed', 'upcoming')),
  ref_id uuid not null,
  visibility text not null check (visibility in ('everyone', 'friends', 'only_me', 'hidden')),
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, ref_id)
);

-- «Поеду с тобой»: user_id поедет с owner_id в tour_id.
create table if not exists public.wish_intents (
  user_id uuid not null references public.profiles (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  tour_id uuid not null references public.tours (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, owner_id, tour_id),
  check (user_id <> owner_id)
);
create index if not exists wish_intents_owner_idx on public.wish_intents (owner_id, tour_id);

create table if not exists public.wish_match_log (
  user_low uuid not null references public.profiles (id) on delete cascade,
  user_high uuid not null references public.profiles (id) on delete cascade,
  tour_id uuid not null references public.tours (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_low, user_high, tour_id),
  check (user_low < user_high)
);

create table if not exists public.group_trips (
  id uuid primary key default gen_random_uuid(),
  -- Адрес приглашения /trips/<code>: 20 случайных шестнадцатеричных знаков.
  code text not null unique check (code ~ '^[a-f0-9]{20}$'),
  tour_id uuid not null references public.tours (id) on delete cascade,
  host_id uuid not null references public.profiles (id) on delete cascade,
  desired_date date not null,
  seats integer not null check (seats between 2 and 50),
  note text check (char_length(note) <= 300),
  status text not null default 'gathering'
    check (status in ('gathering', 'requested', 'accepted', 'rejected', 'completed', 'cancelled')),
  -- Главная заявка организатору (одна на всех).
  booking_id uuid references public.bookings (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists group_trips_host_idx on public.group_trips (host_id, status);
create index if not exists group_trips_tour_idx on public.group_trips (tour_id, status);
create index if not exists group_trips_booking_idx on public.group_trips (booking_id) where booking_id is not null;

create table if not exists public.group_trip_members (
  trip_id uuid not null references public.group_trips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null check (status in ('invited', 'requested', 'joined', 'declined', 'left', 'removed')),
  -- Сколько мест занимает человек: он и до трёх людей без аккаунта; у
  -- собирающего, чья заявка стала поездкой, — вся компания из той заявки.
  seats integer not null default 1 check (seats between 1 and 50),
  invited_by uuid references public.profiles (id) on delete set null,
  -- Какая заявка организатору везёт этого человека: главная или «Дополнение к
  -- группе». Null — пока ни в одной (или та отклонена, отменена).
  covered_by uuid references public.bookings (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);
create index if not exists group_trip_members_user_idx on public.group_trip_members (user_id, status);
alter table public.group_trip_members add column if not exists covered_by uuid references public.bookings (id) on delete set null;
alter table public.group_trip_members drop constraint if exists group_trip_members_seats_check;
alter table public.group_trip_members add constraint group_trip_members_seats_check check (seats between 1 and 50);
create index if not exists group_trip_members_covered_idx on public.group_trip_members (covered_by) where covered_by is not null;

alter table public.bookings add column if not exists group_trip_id uuid
  references public.group_trips (id) on delete set null;
create index if not exists bookings_group_trip_idx on public.bookings (group_trip_id) where group_trip_id is not null;

-- Лента: события пишет только база; при чтении — текущая видимость.
create table if not exists public.social_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('completed', 'wish', 'trip', 'review', 'friends')),
  tour_id uuid references public.tours (id) on delete cascade,
  ref_id uuid,
  -- wish: одно событие на человека в день (по Бишкеку), туры в data.tour_ids.
  day date,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists social_events_actor_idx on public.social_events (actor_id, created_at desc);
create index if not exists social_events_ref_idx on public.social_events (ref_id) where ref_id is not null;
create unique index if not exists social_events_wish_day_key on public.social_events (actor_id, day) where kind = 'wish';
create unique index if not exists social_events_ref_key on public.social_events (actor_id, kind, ref_id) where ref_id is not null;

create table if not exists public.social_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('friend_request', 'friend_accepted', 'go_with_you', 'wish_match',
    'trip_invite', 'trip_join_request', 'trip_member_joined', 'trip_member_left', 'trip_booking_sent', 'trip_status')),
  actor_id uuid references public.profiles (id) on delete cascade,
  tour_id uuid references public.tours (id) on delete cascade,
  trip_id uuid references public.group_trips (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists social_notifications_recipient_idx on public.social_notifications (recipient_id, created_at desc);
create index if not exists social_notifications_unread_idx on public.social_notifications (recipient_id) where read_at is null;

-- «Пожаловаться» на профиль: путей для жалоб на людей раньше не было. Видны в /admin/users.
create table if not exists public.profile_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  target_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null check (reason in ('spam', 'fake', 'offensive', 'other')),
  comment text check (char_length(comment) <= 1000),
  status text not null default 'new' check (status in ('new', 'resolved')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id) on delete set null
);
create unique index if not exists profile_reports_open_key on public.profile_reports (reporter_id, target_id) where status = 'new';
create index if not exists profile_reports_status_idx on public.profile_reports (status, created_at desc);

-- Счёт действий для лимитов (заявки в друзья за сутки).
create table if not exists public.social_rate_log (
  user_id uuid not null references public.profiles (id) on delete cascade,
  action text not null,
  created_at timestamptz not null default now()
);
create index if not exists social_rate_log_idx on public.social_rate_log (user_id, action, created_at);

-- Отзыв участника поездки вместе — к главной заявке поездки, поэтому один отзыв
-- на заявку и человека, а не на заявку.
alter table public.reviews drop constraint if exists reviews_booking_id_key;
create unique index if not exists reviews_booking_tourist_key on public.reviews (booking_id, tourist_id);

-- Сообщения в Telegram о друзьях и поездках вместе: своя очередь с теми же
-- столбцами и правилами, что у telegram_notifications
-- (drizzle/migrations/0027_cc_telegram.sql). Общую очередь и её
-- telegram_notifications_claim эта миграция не трогает: старая версия
-- telegram-notify эти сообщения не увидит, а другие миграции, которые меняют
-- общую очередь, с этой не пересекаются.
create table if not exists public.telegram_social_notifications (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null unique,
  kind text not null constraint telegram_social_notifications_kind_check check (kind in (
    'friend_request', 'trip_invite', 'trip_join_request', 'trip_member_joined', 'trip_status')),
  user_id uuid references public.profiles (id) on delete cascade,
  chat_id bigint not null,
  lang text not null default 'ru'
    constraint telegram_social_notifications_lang_check check (lang in ('ru', 'en', 'ky')),
  data jsonb not null default '{}',
  status text not null default 'pending'
    constraint telegram_social_notifications_status_check check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  last_error text,
  telegram_message_id bigint,
  locked_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists telegram_social_notifications_pending_idx
  on public.telegram_social_notifications (created_at) where status in ('pending', 'sending');
alter table public.telegram_social_notifications enable row level security;
revoke all on public.telegram_social_notifications from anon, authenticated;
grant all on public.telegram_social_notifications to service_role;

-- ---------- RLS: чтение только своего; пишут только функции ----------

alter table public.friendships enable row level security;
alter table public.user_blocks enable row level security;
alter table public.profile_privacy enable row level security;
alter table public.profile_item_visibility enable row level security;
alter table public.wish_intents enable row level security;
alter table public.wish_match_log enable row level security;
alter table public.group_trips enable row level security;
alter table public.group_trip_members enable row level security;
alter table public.social_events enable row level security;
alter table public.social_notifications enable row level security;
alter table public.profile_reports enable row level security;
alter table public.social_rate_log enable row level security;

revoke all on public.friendships, public.user_blocks, public.profile_privacy, public.profile_item_visibility,
  public.wish_intents, public.wish_match_log, public.group_trips, public.group_trip_members,
  public.social_events, public.social_notifications, public.profile_reports, public.social_rate_log
  from anon, authenticated;
grant select on public.friendships, public.user_blocks, public.profile_privacy, public.profile_item_visibility,
  public.group_trips, public.group_trip_members, public.social_notifications to authenticated;

drop policy if exists "friendships own read" on public.friendships;
create policy "friendships own read" on public.friendships
  for select to authenticated using ((select auth.uid()) in (user_low, user_high));
drop policy if exists "user_blocks own read" on public.user_blocks;
create policy "user_blocks own read" on public.user_blocks
  for select to authenticated using (blocker_id = (select auth.uid()));
drop policy if exists "profile_privacy own read" on public.profile_privacy;
create policy "profile_privacy own read" on public.profile_privacy
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "profile_item_visibility own read" on public.profile_item_visibility;
create policy "profile_item_visibility own read" on public.profile_item_visibility
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "social_notifications own read" on public.social_notifications;
create policy "social_notifications own read" on public.social_notifications
  for select to authenticated using (recipient_id = (select auth.uid()));

-- ---------- 2) помощники (с сайта не вызываются) ----------

create or replace function public._bishkek_today()
returns date
language sql
stable
set search_path = public
as $function$
  select (now() at time zone 'Asia/Bishkek')::date
$function$;

create or replace function public._are_friends(_a uuid, _b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select _a is not null and _b is not null and exists (
    select 1 from public.friendships f
    where f.user_low = least(_a, _b) and f.user_high = greatest(_a, _b) and f.status = 'accepted')
$function$;

-- Блокировка в любую сторону.
create or replace function public._blocked_pair(_a uuid, _b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select _a is not null and _b is not null and exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = _a and b.blocked_id = _b) or (b.blocker_id = _b and b.blocked_id = _a))
$function$;

-- Действующий друг: дружба принята, оба активны, блокировки нет.
create or replace function public._friend_ids(_uid uuid)
returns setof uuid
language sql
stable
security definer
set search_path = public
as $function$
  select case when f.user_low = _uid then f.user_high else f.user_low end
  from public.friendships f
  join public.profiles p on p.id = case when f.user_low = _uid then f.user_high else f.user_low end
  where (f.user_low = _uid or f.user_high = _uid)
    and f.status = 'accepted'
    and p.status = 'active'
$function$;

create or replace function public._vis_rank(_v text)
returns integer
language sql
immutable
set search_path = public
as $function$
  select case _v when 'everyone' then 0 when 'friends' then 1 when 'only_me' then 2 when 'hidden' then 3 else 2 end
$function$;

-- Более строгое из двух; null — «как раздел».
create or replace function public._stricter(_a text, _b text)
returns text
language sql
immutable
set search_path = public
as $function$
  select case when _b is null then _a when public._vis_rank(_b) > public._vis_rank(_a) then _b else _a end
$function$;

-- Видимость раздела: completed | wishlist | upcoming | reviews | friends_list.
-- 👍 были личными: до экрана «Твой профиль путешественника» (social_onboarded_at)
-- «Хочу поехать» видит только владелец, что бы ни было в настройке.
create or replace function public._section_visibility(_owner uuid, _section text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _p public.profile_privacy%rowtype;
  _v text;
begin
  select * into _p from public.profile_privacy p where p.user_id = _owner;
  _v := case _section
    when 'completed' then coalesce(_p.completed, 'friends')
    when 'wishlist' then coalesce(_p.wishlist, 'friends')
    when 'upcoming' then coalesce(_p.upcoming, 'friends')
    when 'reviews' then coalesce(_p.reviews, 'everyone')
    when 'friends_list' then coalesce(_p.friends_list, 'friends')
    else 'only_me'
  end;
  if _section = 'wishlist' and not exists (
    select 1 from public.profiles p where p.id = _owner and p.social_onboarded_at is not null
  ) then
    _v := 'only_me';
  end if;
  return _v;
end
$function$;

-- Видимость тура в «Пройденных» или «Скоро еду»: раздел или строже.
create or replace function public._item_visibility(_owner uuid, _kind text, _ref uuid)
returns text
language sql
stable
security definer
set search_path = public
as $function$
  select public._stricter(
    public._section_visibility(_owner, _kind),
    (select v.visibility from public.profile_item_visibility v
     where v.user_id = _owner and v.kind = _kind and v.ref_id = _ref))
$function$;

-- Правила в одном месте: видит ли viewer (null — гость) то, что owner показал с
-- visibility. Неактивный владелец и блокировка в любую сторону — ничего;
-- заблокированный зритель — как гость; hidden не видит никто (владелец видит
-- такой тур серым — это решают функции профиля).
create or replace function public.can_see(viewer uuid, owner uuid, visibility text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _viewer uuid := case when viewer is not null and public.is_active_user(viewer) then viewer end;
begin
  if owner is null or not public.is_active_user(owner) then
    return false;
  end if;
  if _viewer is not distinct from owner then
    return coalesce(visibility, 'only_me') <> 'hidden';
  end if;
  if _viewer is not null and public._blocked_pair(_viewer, owner) then
    return false;
  end if;
  return case visibility
    when 'everyone' then true
    when 'friends' then public._are_friends(_viewer, owner)
    else false
  end;
end
$function$;

-- Человек для чужих глаз: никаких контактов.
create or replace function public._person(_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  select jsonb_build_object(
    'id', p.id,
    'username', p.username,
    'name', coalesce(nullif(btrim(p.name), ''), p.username),
    'first_name', coalesce(nullif(btrim(p.first_name), ''),
      nullif(split_part(btrim(coalesce(p.name, '')), ' ', 1), ''), p.username),
    'avatar_url', p.avatar_url)
  from public.profiles p
  where p.id = _uid
$function$;

-- Тур для карточек профиля, ленты и поездок: название на языке страницы,
-- обложка, область.
create or replace function public._social_tour(_tour_id uuid, _lang text default 'ru')
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  with lang as (select public.i18n_lang(_lang) as code)
  select jsonb_build_object(
    'id', t.id,
    'slug', t.slug,
    'title', coalesce(tt.title, t.title),
    'price_kgs', t.price_kgs,
    'min_participants', t.min_participants,
    'max_participants', t.max_participants,
    'cover_url', (select m.url from public.tour_media m where m.tour_id = t.id
      order by m.is_cover desc, m.sort_order, m.created_at, m.id limit 1),
    'region', (select public.i18n_ref_name(r.name_ru, r.name_en, r.names, lang.code)
      from public.tour_locations tl
      join public.locations l on l.id = tl.location_id
      join public.regions r on r.id = l.region_id
      where tl.tour_id = t.id
      group by r.id, r.name_ru, r.name_en, r.names
      order by count(*) desc, r.name_ru
      limit 1),
    'organizer', (select o.display_name from public.organizer_profiles o where o.id = t.organizer_id),
    'visible', public.tour_is_visible(t.id))
  from public.tours t
  cross join lang
  left join public.tour_translations tt
    on tt.tour_id = t.id and tt.lang = lang.code and lang.code <> t.original_language
  where t.id = _tour_id
$function$;

-- Мест занято в поездке: места участников «в деле» с активным аккаунтом.
create or replace function public._trip_taken(_trip_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $function$
  select coalesce(sum(m.seats), 0)::int
  from public.group_trip_members m
  join public.profiles p on p.id = m.user_id
  where m.trip_id = _trip_id and m.status = 'joined' and p.status = 'active'
$function$;

-- «В деле» и уже в живой заявке организатору (не отклонённой, не отменённой).
create or replace function public._member_covered(_trip_id uuid, _user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select exists (
    select 1 from public.group_trip_members m
    join public.bookings b on b.id = m.covered_by
    where m.trip_id = _trip_id and m.user_id = _user_id and m.status = 'joined'
      and b.status not in ('rejected', 'cancelled'))
$function$;

-- «В деле» и в заявке, которую организатор принял (или тур уже проведён):
-- только такие получают тур в «Пройденные» и могут оставить отзыв.
create or replace function public._member_went(_trip_id uuid, _user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select exists (
    select 1 from public.group_trip_members m
    join public.bookings b on b.id = m.covered_by
    where m.trip_id = _trip_id and m.user_id = _user_id and m.status = 'joined'
      and b.status in ('accepted', 'completed'))
$function$;

-- Вошедший занимает свободное место в живой заявке поездки (кто-то вышел, а
-- заявку ещё не обновили): сначала главная, затем дополнения по порядку. Мест
-- нет — человек ждёт «Обновить заявку». Вызывается под блокировкой поездки.
create or replace function public._trip_cover(_trip_id uuid, _user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _seats integer;
  _main uuid;
  _b uuid;
begin
  select m.seats into _seats from public.group_trip_members m
  where m.trip_id = _trip_id and m.user_id = _user_id and m.status = 'joined';
  if _seats is null then
    return;
  end if;
  select g.booking_id into _main from public.group_trips g where g.id = _trip_id;
  select b.id into _b from public.bookings b
  where (b.id = _main or b.group_trip_id = _trip_id) and b.status in ('new', 'accepted')
    and b.participants_count - coalesce((select sum(m.seats) from public.group_trip_members m
      where m.trip_id = _trip_id and m.status = 'joined' and m.covered_by = b.id and m.user_id <> _user_id), 0) >= _seats
  order by b.id = _main desc, b.id
  limit 1;
  update public.group_trip_members m set covered_by = _b
  where m.trip_id = _trip_id and m.user_id = _user_id;
end
$function$;

-- Статус вошедшего в поездке (для RLS: без чужих вопросов).
create or replace function public._my_trip_status(_trip_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $function$
  select m.status from public.group_trip_members m
  where m.trip_id = _trip_id and m.user_id = auth.uid()
$function$;

create or replace function public._rate_count(_uid uuid, _action text, _since interval)
returns integer
language sql
stable
security definer
set search_path = public
as $function$
  select count(*)::int from public.social_rate_log r
  where r.user_id = _uid and r.action = _action and r.created_at > now() - _since
$function$;

-- Уведомление в колокольчик и, для важных видов, в Telegram (если бот может
-- писать и не выключено «Друзья и поездки в Telegram»). Не себе, не
-- неактивному, не при блокировке; тот же вид, автор и объект за 24 часа —
-- один раз.
create or replace function public._social_notify(
  _recipient uuid,
  _kind text,
  _actor uuid,
  _tour uuid default null,
  _trip uuid default null,
  _data jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _id uuid;
  _a public.telegram_accounts%rowtype;
  _lang text;
  _actor_json jsonb;
begin
  if _recipient is null or _recipient is not distinct from _actor or not public.is_active_user(_recipient) then
    return;
  end if;
  if _actor is not null and (not public.is_active_user(_actor) or public._blocked_pair(_recipient, _actor)) then
    return;
  end if;
  if exists (
    select 1 from public.social_notifications n
    where n.recipient_id = _recipient and n.kind = _kind
      and n.actor_id is not distinct from _actor
      and n.tour_id is not distinct from _tour
      and n.trip_id is not distinct from _trip
      and coalesce(n.data ->> 'status', '') = coalesce(_data ->> 'status', '')
      and n.created_at > now() - interval '24 hours'
  ) then
    return;
  end if;

  insert into public.social_notifications (recipient_id, kind, actor_id, tour_id, trip_id, data)
  values (_recipient, _kind, _actor, _tour, _trip, coalesce(_data, '{}'::jsonb))
  returning id into _id;

  if _kind in ('friend_request', 'trip_invite', 'trip_join_request', 'trip_member_joined', 'trip_status') then
    select * into _a from public.telegram_accounts a where a.user_id = _recipient;
    if found and _a.chat_id is not null and _a.bot_can_message and _a.notify_social and _a.bot_blocked_at is null then
      _lang := coalesce((select p.preferred_language from public.profiles p where p.id = _recipient), 'ru');
      _actor_json := public._person(_actor);
      insert into public.telegram_social_notifications (dedupe_key, kind, user_id, chat_id, lang, data)
      values ('social:' || _id, _kind, _recipient, _a.chat_id, _lang,
        coalesce(_data, '{}'::jsonb) || jsonb_build_object(
          'actor_name', _actor_json ->> 'first_name',
          'tour_title', public._social_tour(_tour, _lang) ->> 'title',
          'trip_code', (select g.code from public.group_trips g where g.id = _trip)))
      on conflict (dedupe_key) do nothing;
    end if;
  end if;
end
$function$;

-- Для RLS поездок: участник «в деле» или приглашённый.
drop policy if exists "group_trips member read" on public.group_trips;
create policy "group_trips member read" on public.group_trips
  for select to authenticated using (public._my_trip_status(id) in ('joined', 'invited'));
-- Строки участников: только своя. Остальных сайт видит через get_group_trip и
-- my_group_trips, где действуют блокировки и правила доступа.
drop policy if exists "group_trip_members member read" on public.group_trip_members;
drop policy if exists "group_trip_members own read" on public.group_trip_members;
create policy "group_trip_members own read" on public.group_trip_members
  for select to authenticated using (user_id = (select auth.uid()));

-- ---------- 3) друзья ----------

-- Принятая дружба: уведомление тому, кто звал, и событие ленты «теперь друзья».
create or replace function public._friends_accepted(_acceptor uuid, _requester uuid)
returns void
language plpgsql
security definer
set search_path = public
as $function$
begin
  perform public._social_notify(_requester, 'friend_accepted', _acceptor);
  insert into public.social_events (actor_id, kind, ref_id)
  values (least(_acceptor, _requester), 'friends', greatest(_acceptor, _requester))
  on conflict (actor_id, kind, ref_id) where ref_id is not null do update set created_at = now();
end
$function$;

-- Пускает ли who_can_add человека _uid к _target.
create or replace function public._may_add(_uid uuid, _target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select case coalesce((select p.who_can_add from public.profile_privacy p where p.user_id = _target), 'everyone')
    when 'everyone' then true
    when 'friends_of_friends' then exists (
      select 1 from public._friend_ids(_uid) a where a in (select b from public._friend_ids(_target) b))
    else false
  end
$function$;

create or replace function public.send_friend_request(target uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _low uuid := least(_uid, send_friend_request.target);
  _high uuid := greatest(_uid, send_friend_request.target);
  _f public.friendships%rowtype;
begin
  if not exists (select 1 from public.profiles p where p.id = _uid and p.username is not null) then
    raise exception 'username_required: Сначала выберите никнейм' using errcode = '22023', hint = 'username_required';
  end if;
  if send_friend_request.target is null or send_friend_request.target = _uid or not exists (
    select 1 from public.profiles p
    where p.id = send_friend_request.target and p.status = 'active' and p.username is not null
  ) then
    raise exception 'not_found: Профиль не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if exists (select 1 from public.user_blocks b where b.blocker_id = _uid and b.blocked_id = send_friend_request.target) then
    raise exception 'friend_blocked: Вы заблокировали этого человека' using errcode = '42501', hint = 'friend_blocked';
  end if;
  -- Тот, кого заблокировали, слышит то же, что при «Никто».
  if exists (select 1 from public.user_blocks b where b.blocker_id = send_friend_request.target and b.blocked_id = _uid) then
    raise exception 'friend_not_allowed: Этот человек не принимает заявки в друзья' using errcode = '42501', hint = 'friend_not_allowed';
  end if;

  select * into _f from public.friendships f where f.user_low = _low and f.user_high = _high for update;
  if found then
    if _f.status = 'accepted' then
      raise exception 'already_friends: Вы уже друзья' using errcode = '23505', hint = 'already_friends';
    end if;
    if _f.created_at > now() - interval '60 days' then
      if _f.requested_by = send_friend_request.target then
        -- Встречная заявка: это «принять».
        update public.friendships f set status = 'accepted', accepted_at = now()
        where f.user_low = _low and f.user_high = _high;
        perform public._friends_accepted(_uid, send_friend_request.target);
        return jsonb_build_object('status', 'accepted');
      end if;
      return jsonb_build_object('status', 'pending');
    end if;
    -- Заявка старше 60 дней не действует.
    delete from public.friendships f where f.user_low = _low and f.user_high = _high;
  end if;

  if not public._may_add(_uid, send_friend_request.target) then
    raise exception 'friend_not_allowed: Этот человек не принимает заявки в друзья' using errcode = '42501', hint = 'friend_not_allowed';
  end if;
  if (select count(*) from public.friendships f
      where f.requested_by = _uid and f.status = 'pending' and f.created_at > now() - interval '60 days') >= 50
    or public._rate_count(_uid, 'friend_request', interval '1 day') >= 30 then
    raise exception 'friend_limit: Слишком много заявок в друзья. Попробуйте позже' using errcode = '54000', hint = 'friend_limit';
  end if;

  insert into public.friendships (user_low, user_high, requested_by, status)
  values (_low, _high, _uid, 'pending')
  on conflict (user_low, user_high) do nothing;
  if not found then
    -- Встречная заявка пришла в тот же миг: она уже есть — это «принять».
    select * into _f from public.friendships f where f.user_low = _low and f.user_high = _high for update;
    if found and _f.status = 'pending' and _f.requested_by = send_friend_request.target then
      update public.friendships f set status = 'accepted', accepted_at = now()
      where f.user_low = _low and f.user_high = _high;
      perform public._friends_accepted(_uid, send_friend_request.target);
      return jsonb_build_object('status', 'accepted');
    end if;
    return jsonb_build_object('status', case when _f.status = 'accepted' then 'accepted' else 'pending' end);
  end if;
  insert into public.social_rate_log (user_id, action) values (_uid, 'friend_request');
  perform public._social_notify(send_friend_request.target, 'friend_request', _uid);
  return jsonb_build_object('status', 'pending');
end
$function$;

create or replace function public.respond_friend_request(other uuid, accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _low uuid := least(_uid, respond_friend_request.other);
  _high uuid := greatest(_uid, respond_friend_request.other);
begin
  perform 1 from public.friendships f
  where f.user_low = _low and f.user_high = _high and f.status = 'pending'
    and f.requested_by = respond_friend_request.other and f.requested_by <> _uid
    and f.created_at > now() - interval '60 days'
  for update;
  if not found or not public.is_active_user(respond_friend_request.other) then
    raise exception 'not_found: Заявка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if coalesce(respond_friend_request.accept, false) then
    update public.friendships f set status = 'accepted', accepted_at = now()
    where f.user_low = _low and f.user_high = _high;
    perform public._friends_accepted(_uid, respond_friend_request.other);
    return jsonb_build_object('status', 'accepted');
  end if;
  -- Отклонить — молча.
  delete from public.friendships f where f.user_low = _low and f.user_high = _high;
  return jsonb_build_object('status', 'declined');
end
$function$;

create or replace function public.cancel_friend_request(other uuid)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
begin
  delete from public.friendships f
  where f.user_low = least(_uid, cancel_friend_request.other)
    and f.user_high = greatest(_uid, cancel_friend_request.other)
    and f.status = 'pending' and f.requested_by = _uid;
end
$function$;

create or replace function public.remove_friend(other uuid)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
begin
  delete from public.friendships f
  where f.user_low = least(_uid, remove_friend.other)
    and f.user_high = greatest(_uid, remove_friend.other)
    and f.status = 'accepted';
  delete from public.wish_intents w
  where (w.user_id = _uid and w.owner_id = remove_friend.other)
     or (w.user_id = remove_friend.other and w.owner_id = _uid);
end
$function$;

-- Блокировка: дружба и заявки уходят, «Поеду с тобой» тоже; из открытых
-- поездок друг друга оба выходят. Заблокированному ничего не сообщается.
create or replace function public.block_user(other uuid)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
begin
  if block_user.other is null or block_user.other = _uid
    or not exists (select 1 from public.profiles p where p.id = block_user.other) then
    raise exception 'not_found: Профиль не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  insert into public.user_blocks (blocker_id, blocked_id) values (_uid, block_user.other)
  on conflict do nothing;
  delete from public.friendships f
  where f.user_low = least(_uid, block_user.other) and f.user_high = greatest(_uid, block_user.other);
  delete from public.wish_intents w
  where (w.user_id = _uid and w.owner_id = block_user.other)
     or (w.user_id = block_user.other and w.owner_id = _uid);
  update public.group_trip_members m set status = 'removed', covered_by = null, updated_at = now()
  from public.group_trips g
  where g.id = m.trip_id and g.host_id = _uid and m.user_id = block_user.other
    and g.status in ('gathering', 'requested', 'accepted') and m.status in ('invited', 'requested', 'joined');
  update public.group_trip_members m
  set status = case when m.status = 'invited' then 'declined' else 'left' end, covered_by = null, updated_at = now()
  from public.group_trips g
  where g.id = m.trip_id and g.host_id = block_user.other and m.user_id = _uid
    and g.status in ('gathering', 'requested', 'accepted') and m.status in ('invited', 'requested', 'joined');
end
$function$;

create or replace function public.unblock_user(other uuid)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
begin
  delete from public.user_blocks b where b.blocker_id = _uid and b.blocked_id = unblock_user.other;
end
$function$;

-- Мои друзья: p_q — поиск по имени или нику.
create or replace function public.my_friends(p_q text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _q text := nullif(lower(btrim(regexp_replace(coalesce(p_q, ''), '^\s*@', ''))), '');
begin
  return coalesce((
    select jsonb_agg(public._person(p.id) || jsonb_build_object('since', f.accepted_at, 'city', p.city)
      order by lower(coalesce(p.name, p.username)))
    from public._friend_ids(_uid) fid
    join public.profiles p on p.id = fid
    join public.friendships f on f.user_low = least(_uid, fid) and f.user_high = greatest(_uid, fid)
    where not public._blocked_pair(_uid, fid)
      and (_q is null or strpos(lower(coalesce(p.name, '')), _q) > 0 or strpos(lower(coalesce(p.username, '')), _q) = 1)
  ), '[]'::jsonb);
end
$function$;

create or replace function public._mutual_count(_a uuid, _b uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $function$
  select count(*)::int from public._friend_ids(_a) x where x in (select y from public._friend_ids(_b) y)
$function$;

create or replace function public.my_friend_requests()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
begin
  return jsonb_build_object(
    'incoming', coalesce((
      select jsonb_agg(public._person(f.requested_by) || jsonb_build_object(
          'created_at', f.created_at,
          'mutual', case when public.can_see(_uid, f.requested_by, public._section_visibility(f.requested_by, 'friends_list'))
            then public._mutual_count(_uid, f.requested_by) end)
        order by f.created_at desc)
      from public.friendships f
      where (f.user_low = _uid or f.user_high = _uid) and f.status = 'pending' and f.requested_by <> _uid
        and f.created_at > now() - interval '60 days'
        and public.is_active_user(f.requested_by) and not public._blocked_pair(_uid, f.requested_by)
    ), '[]'::jsonb),
    'outgoing', coalesce((
      select jsonb_agg(public._person(o.id) || jsonb_build_object('created_at', f.created_at)
        order by f.created_at desc)
      from public.friendships f
      join public.profiles o on o.id = case when f.user_low = _uid then f.user_high else f.user_low end
      where f.requested_by = _uid and f.status = 'pending'
        and f.created_at > now() - interval '60 days'
        and o.status = 'active' and not public._blocked_pair(_uid, o.id)
    ), '[]'::jsonb));
end
$function$;

create or replace function public._relation(_viewer uuid, _other uuid)
returns text
language sql
stable
security definer
set search_path = public
as $function$
  select case
    when _viewer is null then 'anon'
    when _viewer = _other then 'self'
    else coalesce((
      select case
        when f.status = 'accepted' then 'friend'
        when f.requested_by = _viewer then 'request_sent'
        else 'request_received'
      end
      from public.friendships f
      where f.user_low = least(_viewer, _other) and f.user_high = greatest(_viewer, _other)
        and (f.status = 'accepted' or f.created_at > now() - interval '60 days')), 'none')
  end
$function$;

-- «Вы были вместе в туре»: тот же тур, состоявшийся в пределах ±3 дней от
-- моего (заявка или поездка вместе), и человек принимает заявки от меня.
create or replace function public.friend_suggestions(p_lang text default 'ru')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
begin
  return coalesce((
    -- Только кто правда был в туре (участник — если его везла принятая заявка)
    -- и только тур, который человек мне показывает в «Пройденных».
    with mine as (
      select b.tour_id, b.desired_date from public.bookings b
      where b.tourist_id = _uid and b.status = 'completed'
      union
      select g.tour_id, g.desired_date from public.group_trips g
      join public.group_trip_members m on m.trip_id = g.id and m.user_id = _uid and m.status = 'joined'
      where g.status = 'completed' and public._member_went(g.id, _uid)
    ),
    together as (
      select b.tourist_id as uid, b.id as ref_id, b.tour_id, b.desired_date
      from public.bookings b
      join mine on mine.tour_id = b.tour_id and abs(b.desired_date - mine.desired_date) <= 3
      where b.status = 'completed' and b.tourist_id is not null
        and (b.group_trip_id is null or exists (
          select 1 from public.group_trips g where g.id = b.group_trip_id and g.booking_id = b.id))
      union
      select m.user_id, g.id, g.tour_id, g.desired_date
      from public.group_trips g
      join public.group_trip_members m on m.trip_id = g.id and m.status = 'joined'
      join mine on mine.tour_id = g.tour_id and abs(g.desired_date - mine.desired_date) <= 3
      where g.status = 'completed' and m.user_id <> g.host_id and public._member_went(g.id, m.user_id)
    ),
    pick as (
      select distinct on (t.uid) t.uid, t.tour_id, t.desired_date
      from together t
      join public.profiles p on p.id = t.uid
      where t.uid <> _uid and p.status = 'active' and p.username is not null
        and public._relation(_uid, t.uid) = 'none'
        and not public._blocked_pair(_uid, t.uid)
        and public._may_add(_uid, t.uid)
        -- Кто скрыл этот тур или «Пройденные» от всех, тот не подсказывается
        -- (по умолчанию «Друзья»: спутники по туру встречались сами).
        and public._item_visibility(t.uid, 'completed', t.ref_id) in ('everyone', 'friends')
      order by t.uid, t.desired_date desc
    )
    select jsonb_agg(public._person(pick.uid) || jsonb_build_object(
        'tour', public._social_tour(pick.tour_id, p_lang),
        'month', to_char(pick.desired_date, 'YYYY-MM'))
      order by pick.desired_date desc)
    from (select * from pick order by desired_date desc limit 10) pick
  ), '[]'::jsonb);
end
$function$;

-- Поиск по @нику или имени: только с ником, активные, без блокировки, кто
-- принимает заявки от меня (или уже друг / есть заявка). От 2 знаков, до 20.
create or replace function public.search_travellers(p_q text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _q text := lower(btrim(regexp_replace(coalesce(p_q, ''), '^\s*@', '')));
begin
  if char_length(_q) < 2 then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(public._person(y.id) || jsonb_build_object('relation', y.relation) order by y.rank, y.sort)
    from (
      select x.* from (
        select p.id, public._relation(_uid, p.id) as relation,
          case when lower(p.username) = _q then 0 when strpos(lower(p.username), _q) = 1 then 1 else 2 end as rank,
          lower(coalesce(p.name, p.username)) as sort
        from public.profiles p
        where p.status = 'active' and p.username is not null and p.id <> _uid
          and (strpos(lower(p.username), _q) = 1 or strpos(lower(coalesce(p.name, '')), _q) > 0)
          and not public._blocked_pair(_uid, p.id)
        order by 3, 4
        limit 60
      ) x
      where x.relation <> 'none' or public._may_add(_uid, x.id)
      order by x.rank, x.sort
      limit 20
    ) y
  ), '[]'::jsonb);
end
$function$;

create or replace function public.my_blocked_users()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
begin
  return coalesce((
    -- Только имя и фото, как в отзывах на странице тура: блокировка по id не
    -- должна открывать ни полное имя, ни ник.
    select jsonb_agg(jsonb_build_object('id', b.blocked_id,
        'name', public._person(b.blocked_id) ->> 'first_name',
        'first_name', public._person(b.blocked_id) ->> 'first_name',
        'avatar_url', public._person(b.blocked_id) -> 'avatar_url',
        'blocked_at', b.created_at)
      order by b.created_at desc)
    from public.user_blocks b
    where b.blocker_id = _uid
  ), '[]'::jsonb);
end
$function$;

-- ---------- 4) приватность ----------

create or replace function public._privacy_json(_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  select jsonb_build_object(
    'completed', coalesce(p.completed, 'friends'),
    'wishlist', coalesce(p.wishlist, 'friends'),
    'upcoming', coalesce(p.upcoming, 'friends'),
    'reviews', coalesce(p.reviews, 'everyone'),
    'friends_list', coalesce(p.friends_list, 'friends'),
    'who_can_add', coalesce(p.who_can_add, 'everyone'))
  from (select 1) one
  left join public.profile_privacy p on p.user_id = _uid
$function$;

-- Пустое значение — оставить как есть.
create or replace function public.save_profile_privacy(
  p_completed text default null,
  p_wishlist text default null,
  p_upcoming text default null,
  p_reviews text default null,
  p_friends_list text default null,
  p_who_can_add text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
begin
  if exists (
    select 1 from unnest(array[p_completed, p_wishlist, p_upcoming, p_reviews, p_friends_list]) v
    where v is not null and v not in ('everyone', 'friends', 'only_me')
  ) or (p_who_can_add is not null and p_who_can_add not in ('everyone', 'friends_of_friends', 'nobody')) then
    raise exception 'privacy_invalid: Неизвестное значение видимости' using errcode = '22023', hint = 'privacy_invalid';
  end if;
  insert into public.profile_privacy (user_id) values (_uid) on conflict (user_id) do nothing;
  update public.profile_privacy p set
    completed = coalesce(p_completed, p.completed),
    wishlist = coalesce(p_wishlist, p.wishlist),
    upcoming = coalesce(p_upcoming, p.upcoming),
    reviews = coalesce(p_reviews, p.reviews),
    friends_list = coalesce(p_friends_list, p.friends_list),
    who_can_add = coalesce(p_who_can_add, p.who_can_add),
    updated_at = now()
  where p.user_id = _uid;
  return public._privacy_json(_uid);
end
$function$;

-- «Твой профиль путешественника» → «Готово»: настройки и отметка, что человек
-- видел, что покажется друзьям. С этого момента «Хочу поехать» видно по настройке.
create or replace function public.complete_social_onboarding(
  p_completed text default null,
  p_wishlist text default null,
  p_upcoming text default null,
  p_reviews text default null,
  p_friends_list text default null,
  p_who_can_add text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _privacy jsonb;
begin
  _privacy := public.save_profile_privacy(p_completed, p_wishlist, p_upcoming, p_reviews, p_friends_list, p_who_can_add);
  update public.profiles p set social_onboarded_at = coalesce(p.social_onboarded_at, now()) where p.id = _uid;
  return _privacy;
end
$function$;

-- Тур в «Пройденных» или «Скоро еду»: свой выбор (только строже раздела) или
-- null — как раздел. Возвращает, что действует теперь.
create or replace function public.set_item_visibility(p_kind text, p_ref_id uuid, p_visibility text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _today date := public._bishkek_today();
begin
  if p_kind is null or p_kind not in ('completed', 'upcoming')
    or (p_visibility is not null and p_visibility not in ('everyone', 'friends', 'only_me', 'hidden')) then
    raise exception 'privacy_invalid: Неизвестное значение видимости' using errcode = '22023', hint = 'privacy_invalid';
  end if;
  if not (
    (p_kind = 'completed' and (
      exists (select 1 from public.bookings b where b.id = p_ref_id and b.tourist_id = _uid and b.status = 'completed')
      or exists (select 1 from public.group_trips g
        join public.group_trip_members m on m.trip_id = g.id and m.user_id = _uid and m.status = 'joined'
        where g.id = p_ref_id and g.status = 'completed')))
    or (p_kind = 'upcoming' and (
      exists (select 1 from public.bookings b where b.id = p_ref_id and b.tourist_id = _uid
        and b.status in ('new', 'accepted') and b.desired_date >= _today)
      or exists (select 1 from public.group_trips g
        join public.group_trip_members m on m.trip_id = g.id and m.user_id = _uid and m.status = 'joined'
        where g.id = p_ref_id and g.status in ('gathering', 'requested', 'accepted'))))
  ) then
    raise exception 'not_found: Тур не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if p_visibility is null then
    delete from public.profile_item_visibility v where v.user_id = _uid and v.kind = p_kind and v.ref_id = p_ref_id;
  else
    insert into public.profile_item_visibility (user_id, kind, ref_id, visibility)
    values (_uid, p_kind, p_ref_id, p_visibility)
    on conflict (user_id, kind, ref_id) do update set visibility = excluded.visibility, updated_at = now();
  end if;
  return jsonb_build_object(
    'visibility', public._item_visibility(_uid, p_kind, p_ref_id),
    'override', p_visibility);
end
$function$;

-- Профиль: город и обложка (null — не менять, пустой город — убрать).
drop function if exists public.save_my_profile(text, text, text, text, text);
create or replace function public.save_my_profile(
  first_name text,
  last_name text,
  username text,
  bio text default null,
  phone text default null,
  city text default null,
  cover text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _first text := btrim(coalesce(save_my_profile.first_name, ''));
  _last text := btrim(coalesce(save_my_profile.last_name, ''));
  _username text := public.username_normalize(save_my_profile.username);
  _bio text := nullif(btrim(coalesce(save_my_profile.bio, '')), '');
  _phone text := nullif(btrim(coalesce(save_my_profile.phone, '')), '');
  _city text := nullif(btrim(coalesce(save_my_profile.city, '')), '');
  _cover text := nullif(btrim(coalesce(save_my_profile.cover, '')), '');
  _complete boolean;
begin
  if char_length(_first) < 1 or char_length(_first) > 60 then
    raise exception 'profile_invalid_first_name: Укажите имя — до 60 символов' using errcode = '22023', hint = 'invalid_first_name';
  end if;
  if char_length(_last) < 1 or char_length(_last) > 60 then
    raise exception 'profile_invalid_last_name: Укажите фамилию — до 60 символов' using errcode = '22023', hint = 'invalid_last_name';
  end if;
  if _username !~ '^[a-z0-9_]{5,32}$' then
    raise exception 'username_invalid: Никнейм — от 5 до 32 латинских букв, цифр и подчёркиваний' using errcode = '22023', hint = 'username_invalid';
  end if;
  if exists (select 1 from public.profiles p where lower(p.username) = _username and p.id <> _uid) then
    raise exception 'username_taken: Этот никнейм уже занят' using errcode = '23505', hint = 'username_taken';
  end if;
  if char_length(coalesce(_bio, '')) > 500 then
    raise exception 'profile_invalid_bio: «О себе» — не больше 500 символов' using errcode = '22023', hint = 'invalid_bio';
  end if;
  if _phone is not null and char_length(regexp_replace(_phone, '\D', '', 'g')) not between 7 and 15 then
    raise exception 'profile_invalid_phone: Проверьте номер телефона' using errcode = '22023', hint = 'invalid_phone';
  end if;
  if char_length(coalesce(_city, '')) > 60 then
    raise exception 'profile_invalid_city: Город — до 60 символов' using errcode = '22023', hint = 'invalid_city';
  end if;
  if _cover is not null and _cover not in ('teal', 'lake', 'sunset', 'gold') then
    raise exception 'profile_invalid_cover: Такой обложки нет' using errcode = '22023', hint = 'invalid_cover';
  end if;

  update public.profiles p set
    first_name = _first,
    last_name = _last,
    username = _username,
    bio = _bio,
    phone = _phone,
    city = case when save_my_profile.city is null then p.city else _city end,
    cover = coalesce(_cover, p.cover),
    name = left(_first || ' ' || _last, 120),
    profile_completed_at = case
      when p.avatar_url is not null then coalesce(p.profile_completed_at, now())
      else null
    end
  where p.id = _uid;

  select public.profile_is_complete(_uid) into _complete;
  return jsonb_build_object('completed', _complete);
exception
  when unique_violation then
    raise exception 'username_taken: Этот никнейм уже занят' using errcode = '23505', hint = 'username_taken';
end
$$;