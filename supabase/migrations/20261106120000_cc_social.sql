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

-- ---------- 5) профиль путешественника ----------

-- «Пройденные»: состоявшиеся заявки человека и поездки вместе, где он был
-- участником (не собирающим: у того это его заявка). Только месяц и год.
create or replace function public._tp_completed(
  _owner uuid, _viewer uuid, _self boolean, _lang text, _offset integer, _limit integer
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  with items as (
    select 'booking'::text as src, b.id as ref_id, b.tour_id, b.desired_date as d
    from public.bookings b
    where b.tourist_id = _owner and b.status = 'completed'
      -- «Дополнение к группе» — та же поездка, что и её главная заявка.
      and (b.group_trip_id is null or exists (
        select 1 from public.group_trips g where g.id = b.group_trip_id and g.booking_id = b.id))
    union all
    select 'trip', g.id, g.tour_id, g.desired_date
    from public.group_trips g
    join public.group_trip_members m on m.trip_id = g.id and m.user_id = _owner and m.status = 'joined'
    where g.status = 'completed' and g.host_id <> _owner and public._member_went(g.id, _owner)
  ),
  shown as (
    select i.*, public._item_visibility(_owner, 'completed', i.ref_id) as v,
      (select x.visibility from public.profile_item_visibility x
       where x.user_id = _owner and x.kind = 'completed' and x.ref_id = i.ref_id) as override
    from items i
    where public.tour_is_visible(i.tour_id)
  ),
  allowed as (
    select s.* from shown s where _self or public.can_see(_viewer, _owner, s.v)
  )
  select jsonb_build_object(
    'total', (select count(*) from allowed a where a.v <> 'hidden'),
    'regions', (select count(distinct l.region_id) from allowed a
      join public.tour_locations tl on tl.tour_id = a.tour_id
      join public.locations l on l.id = tl.location_id
      where a.v <> 'hidden'),
    'items', coalesce((
      select jsonb_agg(x.j order by x.d desc, x.ref_id)
      from (
        select a.d, a.ref_id, jsonb_build_object(
            'src', a.src,
            'ref_id', a.ref_id,
            'tour', public._social_tour(a.tour_id, _lang),
            'month', to_char(a.d, 'YYYY-MM'),
            'reviewed', exists (select 1 from public.reviews r
              where r.tourist_id = _owner and r.tour_id = a.tour_id and r.status = 'published'))
          || case when _self then jsonb_build_object('visibility', a.v, 'override', a.override, 'hidden', a.v = 'hidden')
             else '{}'::jsonb end as j
        from allowed a
        order by a.d desc, a.ref_id
        offset greatest(_offset, 0) limit greatest(_limit, 0)
      ) x), '[]'::jsonb),
    'more', (select count(*) from allowed) > greatest(_offset, 0) + greatest(_limit, 0))
$function$;

-- «Скоро еду»: заявки new / accepted с датой с сегодняшнего дня (Бишкек) и
-- открытые поездки вместе, где человек «в деле». День — только друзьям.
create or replace function public._tp_upcoming(
  _owner uuid, _viewer uuid, _self boolean, _lang text, _offset integer, _limit integer
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  with today as (select public._bishkek_today() as d),
  items as (
    select 'booking'::text as src, b.id as ref_id, b.tour_id, b.desired_date as d, b.status as st, null::uuid as host_id,
      null::integer as seats, b.participants_count as people
    from public.bookings b, today
    where b.tourist_id = _owner and b.status in ('new', 'accepted') and b.desired_date >= today.d
      and b.group_trip_id is null
      and not exists (
        select 1 from public.group_trips g
        join public.group_trip_members m on m.trip_id = g.id and m.user_id = _owner and m.status = 'joined'
        where g.booking_id = b.id and g.status in ('gathering', 'requested', 'accepted'))
    union all
    select 'trip', g.id, g.tour_id, g.desired_date, g.status, g.host_id, g.seats, null::integer
    from public.group_trips g
    join public.group_trip_members m on m.trip_id = g.id and m.user_id = _owner and m.status = 'joined'
    cross join today
    where g.status in ('gathering', 'requested', 'accepted') and g.desired_date >= today.d
      and public.is_active_user(g.host_id)
  ),
  shown as (
    select i.*, public._item_visibility(_owner, 'upcoming', i.ref_id) as v,
      (select x.visibility from public.profile_item_visibility x
       where x.user_id = _owner and x.kind = 'upcoming' and x.ref_id = i.ref_id) as override
    from items i
    where public.tour_is_visible(i.tour_id)
  ),
  allowed as (
    select s.* from shown s where _self or public.can_see(_viewer, _owner, s.v)
  ),
  rel as (select _self or public._are_friends(_viewer, _owner) as close)
  select jsonb_build_object(
    'total', (select count(*) from allowed a where a.v <> 'hidden'),
    'items', coalesce((
      select jsonb_agg(x.j order by x.d, x.ref_id)
      from (
        select a.d, a.ref_id, jsonb_build_object(
            'src', a.src,
            'ref_id', a.ref_id,
            'tour', public._social_tour(a.tour_id, _lang),
            'month', to_char(a.d, 'YYYY-MM'),
            'date', case when rel.close then a.d end,
            'status', a.st,
            'trip', case when a.src = 'trip' then jsonb_build_object(
              'id', a.ref_id,
              'seats', a.seats,
              'taken', public._trip_taken(a.ref_id),
              'is_host', a.host_id = _owner,
              'host', case when acc.blocked then null
                when acc.has_full then public._person(a.host_id)
                else jsonb_build_object('first_name', public._person(a.host_id) ->> 'first_name',
                  'avatar_url', public._person(a.host_id) -> 'avatar_url') end,
              'viewer_status', (select m.status from public.group_trip_members m
                where m.trip_id = a.ref_id and m.user_id = _viewer),
              'code', case when acc.has_full and not acc.blocked
                then (select g.code from public.group_trips g where g.id = a.ref_id) end) end)
          || case when _self then jsonb_build_object('visibility', a.v, 'override', a.override, 'hidden', a.v = 'hidden',
               'people', a.people)
             else '{}'::jsonb end as j
        from allowed a
        cross join rel
        cross join lateral (
          select _viewer is not null and a.host_id is not null and public._blocked_pair(_viewer, a.host_id) as blocked,
            _self or (_viewer is not null and a.host_id is not null and (
              exists (select 1 from public.group_trip_members m where m.trip_id = a.ref_id and m.user_id = _viewer
                and m.status in ('joined', 'invited'))
              or public._are_friends(_viewer, a.host_id))) as has_full) acc
        order by a.d, a.ref_id
        offset greatest(_offset, 0) limit greatest(_limit, 0)
      ) x), '[]'::jsonb),
    'more', (select count(*) from allowed) > greatest(_offset, 0) + greatest(_limit, 0))
$function$;

-- Открытая поездка, которую человек собирает на тур (для «Присоединиться» /
-- «Позвать в поездку»).
create or replace function public._open_hosted_trip(_host uuid, _tour uuid)
returns public.group_trips
language sql
stable
security definer
set search_path = public
as $function$
  select g.* from public.group_trips g
  where g.host_id = _host and g.tour_id = _tour
    and g.status in ('gathering', 'requested', 'accepted') and g.desired_date >= public._bishkek_today()
  order by g.created_at desc
  limit 1
$function$;

-- «Хочу поехать»: туры с 👍 человека, которые сейчас на сайте, новые 👍 первыми.
-- Зрителю — его друзья, которые тоже хотят (если их 👍 видны ему).
create or replace function public._tp_wishlist(
  _owner uuid, _viewer uuid, _self boolean, _lang text, _offset integer, _limit integer
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  with likes as (
    select l.tour_id, l.created_at from public.tour_likes l
    where l.user_id = _owner and public.tour_is_visible(l.tour_id)
  ),
  vf as (
    select fid from public._friend_ids(_viewer) fid
    where _viewer is not null and fid <> _owner and not public._blocked_pair(_viewer, fid)
      and public.can_see(_viewer, fid, public._section_visibility(fid, 'wishlist'))
  ),
  page as (
    select * from likes order by created_at desc, tour_id offset greatest(_offset, 0) limit greatest(_limit, 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from likes),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
          'tour', public._social_tour(p.tour_id, _lang),
          'friends', coalesce((
            select jsonb_agg(public._person(f.user_id) order by f.created_at desc)
            from (select l2.user_id, l2.created_at from public.tour_likes l2
              where l2.tour_id = p.tour_id and l2.user_id in (select fid from vf)
              order by l2.created_at desc limit 3) f), '[]'::jsonb),
          'friends_total', (select count(*) from public.tour_likes l2
            where l2.tour_id = p.tour_id and l2.user_id in (select fid from vf)),
          'go_with', _viewer is not null and not _self and exists (select 1 from public.wish_intents w
            where w.user_id = _viewer and w.owner_id = _owner and w.tour_id = p.tour_id),
          'going_with', case when _self then coalesce((
            select jsonb_agg(public._person(w.user_id) order by w.created_at desc)
            from public.wish_intents w
            where w.owner_id = _owner and w.tour_id = p.tour_id
              and w.user_id in (select fid from public._friend_ids(_owner) fid)), '[]'::jsonb) end,
          'owner_trip', case when _self or public._are_friends(_viewer, _owner) then (
            select jsonb_build_object('id', g.id, 'code', g.code, 'status', g.status, 'seats', g.seats,
              'taken', public._trip_taken(g.id),
              'viewer_status', (select m.status from public.group_trip_members m where m.trip_id = g.id and m.user_id = _viewer))
            from public._open_hosted_trip(_owner, p.tour_id) g
            where g.id is not null
              and (_self or public.can_see(_viewer, _owner, public._item_visibility(_owner, 'upcoming', g.id)))) end,
          'my_trip', case when _viewer is not null and not _self then (
            select jsonb_build_object('id', g.id, 'code', g.code, 'status', g.status,
              'owner_status', (select m.status from public.group_trip_members m where m.trip_id = g.id and m.user_id = _owner))
            from public._open_hosted_trip(_viewer, p.tour_id) g where g.id is not null) end)
        order by p.created_at desc, p.tour_id)
      from page p), '[]'::jsonb),
    'more', (select count(*) from likes) > greatest(_offset, 0) + greatest(_limit, 0))
$function$;

create or replace function public._tp_reviews(_owner uuid, _lang text, _offset integer, _limit integer)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  with rows as (
    select r.* from public.reviews r
    where r.tourist_id = _owner and r.status = 'published' and public.tour_is_visible(r.tour_id)
  )
  select jsonb_build_object(
    'total', (select count(*) from rows),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', x.id, 'tour', public._social_tour(x.tour_id, _lang), 'rating', x.rating,
          'text', x.text, 'language', x.language, 'created_at', x.created_at)
        order by x.created_at desc, x.id)
      from (select * from rows order by created_at desc, id offset greatest(_offset, 0) limit greatest(_limit, 0)) x
    ), '[]'::jsonb),
    'more', (select count(*) from rows) > greatest(_offset, 0) + greatest(_limit, 0))
$function$;

create or replace function public._tp_friends(_owner uuid, _viewer uuid, _offset integer, _limit integer)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  with rows as (
    select fid, lower(coalesce(p.name, p.username)) as sort
    from public._friend_ids(_owner) fid
    join public.profiles p on p.id = fid
    where p.username is not null and (_viewer is null or not public._blocked_pair(_viewer, fid))
  )
  select jsonb_build_object(
    'total', (select count(*) from rows),
    'items', coalesce((
      select jsonb_agg(public._person(x.fid) || jsonb_build_object('relation', public._relation(_viewer, x.fid))
        order by x.sort, x.fid)
      from (select * from rows order by sort, fid offset greatest(_offset, 0) limit greatest(_limit, 0)) x
    ), '[]'::jsonb),
    'more', (select count(*) from rows) > greatest(_offset, 0) + greatest(_limit, 0))
$function$;

-- Профиль по нику: человек (без контактов), отношение зрителя, счётчики и те
-- разделы, которые зрителю можно видеть. Неизвестный, неактивный и
-- заблокированный в любую сторону — одинаковое not_found. Владелец видит всё,
-- с настройками; p_preview — как его видит не-друг.
create or replace function public.get_traveller_profile(
  p_username text,
  p_lang text default 'ru',
  p_preview boolean default false
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _viewer uuid := auth.uid();
  _p public.profiles%rowtype;
  _self boolean;
  _close boolean;
  _sections jsonb := '{}'::jsonb;
  _counters jsonb := '{}'::jsonb;
  _c jsonb;
  _since timestamptz;
begin
  if _viewer is not null and not public.is_active_user(_viewer) then
    _viewer := null;
  end if;
  select * into _p from public.profiles p
  where lower(p.username) = lower(btrim(regexp_replace(coalesce(p_username, ''), '^\s*@', '')));
  if not found or _p.status <> 'active' or (_viewer is not null and public._blocked_pair(_viewer, _p.id)) then
    raise exception 'not_found: Профиль не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  _self := _viewer is not distinct from _p.id;
  if _self and coalesce(p_preview, false) then
    _viewer := null;
    _self := false;
  end if;
  _close := _self or public._are_friends(_viewer, _p.id);

  if _self or public.can_see(_viewer, _p.id, public._section_visibility(_p.id, 'completed')) then
    _c := public._tp_completed(_p.id, _viewer, _self, p_lang, 0, 20);
    _sections := _sections || jsonb_build_object('completed', _c);
    _counters := _counters || jsonb_build_object('completed', _c -> 'total', 'regions', _c -> 'regions');
  end if;
  if _self or public.can_see(_viewer, _p.id, public._section_visibility(_p.id, 'wishlist')) then
    _c := public._tp_wishlist(_p.id, _viewer, _self, p_lang, 0, 20);
    _sections := _sections || jsonb_build_object('wishlist', _c);
  end if;
  if _self or public.can_see(_viewer, _p.id, public._section_visibility(_p.id, 'upcoming')) then
    _c := public._tp_upcoming(_p.id, _viewer, _self, p_lang, 0, 20);
    _sections := _sections || jsonb_build_object('upcoming', _c);
  end if;
  if _self or public.can_see(_viewer, _p.id, public._section_visibility(_p.id, 'reviews')) then
    _c := public._tp_reviews(_p.id, p_lang, 0, 20);
    _sections := _sections || jsonb_build_object('reviews', _c);
    _counters := _counters || jsonb_build_object('reviews', _c -> 'total');
  end if;
  if _self or public.can_see(_viewer, _p.id, public._section_visibility(_p.id, 'friends_list')) then
    _counters := _counters || jsonb_build_object('friends', (
      select count(*) from public._friend_ids(_p.id) fid
      join public.profiles p on p.id = fid
      where p.username is not null and (_viewer is null or not public._blocked_pair(_viewer, fid))));
  end if;

  if _viewer is not null and not _self then
    select f.accepted_at into _since from public.friendships f
    where f.user_low = least(_viewer, _p.id) and f.user_high = greatest(_viewer, _p.id) and f.status = 'accepted';
  end if;

  return jsonb_build_object(
    'user', public._person(_p.id) || jsonb_build_object(
      'cover', _p.cover,
      'bio', case when _close then _p.bio end,
      'city', case when _close then _p.city end),
    'self', _self,
    'preview', coalesce(p_preview, false) and auth.uid() is not distinct from _p.id,
    'relation', public._relation(_viewer, _p.id),
    'friends_since', _since,
    'mutual', case when _viewer is not null and not _self
      and public.can_see(_viewer, _p.id, public._section_visibility(_p.id, 'friends_list'))
      then public._mutual_count(_viewer, _p.id) end,
    'can_add', _viewer is not null and not _self and public._relation(_viewer, _p.id) = 'none'
      and public._may_add(_viewer, _p.id),
    'indexable', public._section_visibility(_p.id, 'completed') = 'everyone',
    -- Не другу, которому ничего не видно: откроется ли что-то в друзьях.
    'friends_see_more', not _self and not coalesce(_close, false) and exists (
      select 1 from unnest(array['completed', 'wishlist', 'upcoming', 'reviews']) k
      where public._section_visibility(_p.id, k) = 'friends'),
    'counters', _counters,
    'sections', _sections,
    'visibility', case when _self then jsonb_build_object(
      'completed', public._section_visibility(_p.id, 'completed'),
      'wishlist', public._section_visibility(_p.id, 'wishlist'),
      'upcoming', public._section_visibility(_p.id, 'upcoming'),
      'reviews', public._section_visibility(_p.id, 'reviews'),
      'friends_list', public._section_visibility(_p.id, 'friends_list')) end,
    'privacy', case when _self then public._privacy_json(_p.id) end,
    'onboarded', case when _self then _p.social_onboarded_at is not null end);
end
$function$;

-- Следующие страницы раздела (по 20): completed | wishlist | upcoming | reviews | friends.
create or replace function public.get_traveller_section(
  p_username text,
  p_section text,
  p_cursor text default null,
  p_lang text default 'ru'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _viewer uuid := public.assert_active_user();
  _p public.profiles%rowtype;
  _self boolean;
  _offset integer := 0;
  _c jsonb;
  _key text := case p_section when 'friends' then 'friends_list' else p_section end;
begin
  select * into _p from public.profiles p
  where lower(p.username) = lower(btrim(regexp_replace(coalesce(p_username, ''), '^\s*@', '')));
  if not found or _p.status <> 'active' or public._blocked_pair(_viewer, _p.id) then
    raise exception 'not_found: Профиль не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if p_section is null or p_section not in ('completed', 'wishlist', 'upcoming', 'reviews', 'friends') then
    raise exception 'not_found: Раздел не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if coalesce(p_cursor, '') ~ '^\d{1,6}$' then
    _offset := p_cursor::integer;
  end if;
  _self := _viewer = _p.id;
  if not (_self or public.can_see(_viewer, _p.id, public._section_visibility(_p.id, _key))) then
    return jsonb_build_object('items', '[]'::jsonb, 'next', null, 'visible', false);
  end if;
  _c := case p_section
    when 'completed' then public._tp_completed(_p.id, _viewer, _self, p_lang, _offset, 20)
    when 'wishlist' then public._tp_wishlist(_p.id, _viewer, _self, p_lang, _offset, 20)
    when 'upcoming' then public._tp_upcoming(_p.id, _viewer, _self, p_lang, _offset, 20)
    when 'reviews' then public._tp_reviews(_p.id, p_lang, _offset, 20)
    else public._tp_friends(_p.id, _viewer, _offset, 20)
  end;
  return jsonb_build_object(
    'items', _c -> 'items',
    'next', case when (_c ->> 'more')::boolean then (_offset + 20)::text end,
    'visible', true);
end
$function$;

-- «Пожаловаться» на профиль.
create or replace function public.report_profile(p_username text, p_reason text, p_comment text default null)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _target uuid;
  _comment text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  select p.id into _target from public.profiles p
  where lower(p.username) = lower(btrim(regexp_replace(coalesce(p_username, ''), '^\s*@', '')))
    and p.status = 'active';
  if _target is null or _target = _uid or public._blocked_pair(_uid, _target) then
    raise exception 'not_found: Профиль не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if p_reason is null or p_reason not in ('spam', 'fake', 'offensive', 'other') then
    raise exception 'report_invalid_reason: Выберите причину' using errcode = '22023', hint = 'invalid_reason';
  end if;
  if p_reason = 'other' and _comment is null then
    raise exception 'report_comment_required: Опишите, что не так' using errcode = '22023', hint = 'comment_required';
  end if;
  if char_length(coalesce(_comment, '')) > 1000 then
    raise exception 'report_comment_too_long: Комментарий слишком длинный' using errcode = '22023', hint = 'comment_too_long';
  end if;
  if exists (select 1 from public.profile_reports r where r.reporter_id = _uid and r.target_id = _target and r.status = 'new') then
    raise exception 'profile_report_duplicate: Вы уже пожаловались на этот профиль' using errcode = '23505', hint = 'duplicate';
  end if;
  insert into public.profile_reports (reporter_id, target_id, reason, comment) values (_uid, _target, p_reason, _comment);
end
$function$;

-- /admin/users: жалобы на профили (администратор и модератор).
create or replace function public.staff_profile_reports(p_status text default 'new')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
begin
  perform public.assert_moderator();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', r.id, 'reason', r.reason, 'comment', r.comment, 'status', r.status,
        'created_at', r.created_at, 'resolved_at', r.resolved_at,
        'reporter', jsonb_build_object('id', a.id, 'name', a.name, 'username', a.username),
        'target', jsonb_build_object('id', t.id, 'name', t.name, 'username', t.username, 'status', t.status),
        'reports', (select count(*) from public.profile_reports x where x.target_id = r.target_id and x.status = 'new'))
      order by r.created_at desc)
    from (select * from public.profile_reports r
      where p_status is null or p_status = '' or r.status = p_status
      order by r.created_at desc limit 200) r
    join public.profiles a on a.id = r.reporter_id
    join public.profiles t on t.id = r.target_id
  ), '[]'::jsonb);
end
$function$;

create or replace function public.staff_resolve_profile_report(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := auth.uid();
  _r public.profile_reports%rowtype;
begin
  perform public.assert_moderator();
  update public.profile_reports r set status = 'resolved', resolved_at = now(), resolved_by = _uid
  where r.id = p_id and r.status = 'new'
  returning * into _r;
  if not found then
    raise exception 'report_not_found: Жалоба не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform public.log_admin_action('profile_report.resolve', 'profile', _r.target_id,
    jsonb_build_object('status', 'new'), jsonb_build_object('status', 'resolved', 'reason', _r.reason));
end
$function$;

-- ---------- 6) заявка: ядро create_booking для одной заявки на всех ----------

-- Тело create_booking (drizzle/migrations/0004_cc_i18n_error_codes.sql) без
-- изменений, кроме: человек — параметр _uid, и group_trip_id у новой заявки.
create or replace function public._create_booking(_uid uuid, tour_id uuid, contact_name text, contact_phone text, contact_email text, desired_date date, participants_count integer, comment text, group_trip_id uuid default null)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _tour public.tours%rowtype;
  _max integer;
  _name text := btrim(coalesce(_create_booking.contact_name, ''));
  _phone text := btrim(coalesce(_create_booking.contact_phone, ''));
  _email text := nullif(btrim(coalesce(_create_booking.contact_email, '')), '');
  _comment text := nullif(btrim(coalesce(_create_booking.comment, '')), '');
  _tomorrow date := (now() at time zone 'Asia/Bishkek')::date + 1;
  _id uuid;
  -- The tourist's site language: the organizer can answer in it.
  _lang text := coalesce((select p.preferred_language from public.profiles p where p.id = _uid), 'ru');
begin
  if not exists (
    select 1 from auth.users u where u.id = _uid and u.email_confirmed_at is not null
  ) then
    raise exception 'email_not_confirmed: Сначала подтвердите email' using errcode = '42501', hint = 'email_not_confirmed';
  end if;

  select * into _tour from public.tours t where t.id = _create_booking.tour_id;
  if not found
    or _tour.status <> 'published'
    or _tour.deleted_at is not null
    or not public.is_active_organizer(_tour.organizer_id) then
    raise exception 'tour_unavailable: Тур сейчас недоступен для заявок' using errcode = 'P0002', hint = 'tour_unavailable';
  end if;

  if public.tour_owner_id(_tour.id) = _uid then
    raise exception 'own_tour_booking: Нельзя оставить заявку на собственный тур' using errcode = '42501', hint = 'own_tour';
  end if;

  if char_length(_name) = 0 or char_length(_name) > 120 then
    raise exception 'booking_invalid_name: Укажите имя' using errcode = '22023', hint = 'invalid_name';
  end if;
  if char_length(regexp_replace(_phone, '\D', '', 'g')) not between 7 and 15 then
    raise exception 'booking_invalid_phone: Проверьте номер телефона' using errcode = '22023', hint = 'invalid_phone';
  end if;
  if _email is not null and (char_length(_email) > 254 or _email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then
    raise exception 'booking_invalid_email: Проверьте email' using errcode = '22023', hint = 'invalid_email';
  end if;
  if _create_booking.desired_date is null or _create_booking.desired_date < _tomorrow then
    raise exception 'booking_invalid_date: Выберите дату не раньше завтрашнего дня' using errcode = '22023', hint = 'invalid_date';
  end if;

  _max := coalesce(_tour.max_participants, 50);
  if _create_booking.participants_count is null
    or _create_booking.participants_count < 1
    or _create_booking.participants_count > _max then
    raise exception 'booking_invalid_participants: Количество человек — от 1 до %', _max
      using errcode = '22023', hint = 'invalid_participants';
  end if;
  if _comment is not null and char_length(_comment) > 1000 then
    raise exception 'booking_comment_too_long: Комментарий слишком длинный' using errcode = '22023', hint = 'invalid_comment';
  end if;

  if exists (
    select 1 from public.bookings b
    where b.tourist_id = _uid and b.tour_id = _tour.id and b.status = 'new'
  ) then
    raise exception 'booking_duplicate: Вы уже отправили заявку на этот тур' using errcode = '23505', hint = 'duplicate';
  end if;

  insert into public.bookings (
    tour_id, tourist_id, contact_name, contact_phone, contact_email,
    desired_date, participants_count, comment, status, status_changed_at, language, group_trip_id
  ) values (
    _tour.id, _uid, _name, _phone, _email,
    _create_booking.desired_date, _create_booking.participants_count, _comment, 'new', now(), _lang,
    _create_booking.group_trip_id
  )
  returning id into _id;

  return _id;
exception
  when unique_violation then
    raise exception 'booking_duplicate: Вы уже отправили заявку на этот тур' using errcode = '23505', hint = 'duplicate';
end
$function$;


-- Та же подпись и то же поведение: проверка аккаунта первой, затем ядро.
create or replace function public.create_booking(tour_id uuid, contact_name text, contact_phone text, contact_email text, desired_date date, participants_count integer, comment text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return public._create_booking(public.assert_active_user(), create_booking.tour_id, create_booking.contact_name,
    create_booking.contact_phone, create_booking.contact_email, create_booking.desired_date,
    create_booking.participants_count, create_booking.comment, null);
end
$function$;

-- ---------- 7) отзыв участника поездки вместе ----------

-- create_review (drizzle/migrations/0004_cc_i18n_error_codes.sql): кроме
-- своей заявки — главная заявка состоявшейся поездки вместе, где человек был
-- «в деле»; один отзыв на заявку и человека.
create or replace function public.create_review(booking_id uuid, rating integer, text text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _uid uuid := public.assert_active_user();
  _b public.bookings%rowtype;
  _organizer uuid;
  _text text := btrim(coalesce(create_review.text, ''));
  _id uuid;
begin
  select * into _b from public.bookings b where b.id = create_review.booking_id for update;
  -- Участник поездки вместе пишет отзыв к её главной заявке (docs/social.md).
  if not found or (_b.tourist_id is distinct from _uid and not exists (
    select 1 from public.group_trips g
    where g.booking_id = _b.id and public._member_went(g.id, _uid))) then
    raise exception 'review_booking_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  -- «Дополнение к группе» — та же поездка: отзыв один, к её главной заявке.
  if _b.group_trip_id is not null and not exists (
    select 1 from public.group_trips g where g.id = _b.group_trip_id and g.booking_id = _b.id) then
    raise exception 'review_booking_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  -- Even if a booking on one's own tour exists somehow, it cannot be reviewed.
  if public.tour_owner_id(_b.tour_id) = _uid then
    raise exception 'own_tour_review: Нельзя оставить отзыв на собственный тур' using errcode = '42501', hint = 'own_tour';
  end if;
  if _b.status <> 'completed' then
    raise exception 'review_not_completed: Отзыв можно оставить только после состоявшегося тура' using errcode = '42501', hint = 'not_completed';
  end if;
  if coalesce(_b.status_changed_at, _b.updated_at) < now() - interval '60 days' then
    raise exception 'review_too_late: Срок, когда можно оставить отзыв, истёк' using errcode = '42501', hint = 'too_late';
  end if;
  if exists (select 1 from public.reviews r where r.booking_id = _b.id and r.tourist_id = _uid) then
    raise exception 'review_duplicate: Вы уже оставили отзыв на эту поездку' using errcode = '23505', hint = 'duplicate';
  end if;
  if create_review.rating is null or create_review.rating not between 1 and 5 then
    raise exception 'review_invalid_rating: Поставьте оценку от 1 до 5' using errcode = '22023', hint = 'invalid_rating';
  end if;
  if char_length(_text) < 20 or char_length(_text) > 2000 then
    raise exception 'review_invalid_text: Текст отзыва — от 20 до 2000 символов' using errcode = '22023', hint = 'invalid_text';
  end if;

  select t.organizer_id into _organizer from public.tours t where t.id = _b.tour_id;

  insert into public.reviews (booking_id, tour_id, organizer_id, tourist_id, rating, text, status, language)
  values (_b.id, _b.tour_id, _organizer, _uid, create_review.rating, _text, 'published',
    -- Cyrillic: Russian (Kyrgyz for Kyrgyz-speaking authors); otherwise English.
    public.i18n_detect_language(_text,
      (select p.preferred_language from public.profiles p where p.id = _uid)))
  returning id into _id;
  return _id;
exception
  when unique_violation then
    raise exception 'review_duplicate: Вы уже оставили отзыв на эту поездку' using errcode = '23505', hint = 'duplicate';
end
$function$;


-- ---------- 8) поездки вместе ----------

create or replace function public._trip_open(_g public.group_trips)
returns boolean
language sql
stable
set search_path = public
as $function$
  select _g.status in ('gathering', 'requested', 'accepted') and _g.desired_date >= public._bishkek_today()
$function$;

-- Мест уже в заявках организатору (главная и «Дополнение к группе»).
create or replace function public._trip_booked(_g public.group_trips)
returns integer
language sql
stable
security definer
set search_path = public
as $function$
  select coalesce(sum(b.participants_count), 0)::int
  from public.bookings b
  where (b.id = _g.booking_id or b.group_trip_id = _g.id) and b.status in ('new', 'accepted', 'completed')
$function$;

-- Группа для организатора: N человек, имена участников с аккаунтом, сколько без аккаунта.
create or replace function public._booking_group(_booking_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  with b as (select * from public.bookings b where b.id = _booking_id),
  joined as (
    select m.user_id, m.covered_by, m.created_at, m.user_id = g.host_id as is_host
    from b
    join public.group_trips g on g.id = b.group_trip_id
    join public.group_trip_members m on m.trip_id = g.id and m.status = 'joined'
    join public.profiles p on p.id = m.user_id and p.status = 'active'
  ),
  -- Кого везёт эта заявка; пока не отмечено (письмо уходит в момент её
  -- создания) — тех, кого ещё нет ни в одной живой заявке.
  m as (
    select j.* from joined j where j.covered_by = _booking_id
    union all
    select j.* from joined j
    where not exists (select 1 from joined x where x.covered_by = _booking_id)
      and not exists (select 1 from public.bookings bb where bb.id = j.covered_by and bb.status not in ('rejected', 'cancelled'))
  )
  select jsonb_build_object(
    'people', (select b.participants_count from b),
    'names', coalesce((select jsonb_agg(public._person(m.user_id) ->> 'first_name' order by m.is_host desc, m.created_at, m.user_id)
      from m), '[]'::jsonb),
    'without_account', greatest(coalesce((select b.participants_count from b), 0) - (select count(*) from m), 0),
    'supplement', exists (select 1 from b join public.group_trips g on g.id = b.group_trip_id
      where g.booking_id is not null and g.booking_id <> b.id))
$function$;

create or replace function public._trip_for_host(_trip_id uuid, _uid uuid)
returns public.group_trips
language plpgsql
security definer
set search_path = public
as $function$
declare
  _g public.group_trips%rowtype;
begin
  select * into _g from public.group_trips g where g.id = _trip_id for update;
  if not found or not public.is_active_user(_g.host_id) or public._blocked_pair(_uid, _g.host_id) then
    raise exception 'not_found: Поездка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _g.host_id <> _uid then
    raise exception 'trip_host_only: Это может только тот, кто собирает поездку' using errcode = '42501', hint = 'trip_host_only';
  end if;
  return _g;
end
$function$;

-- Места: от минимума тура (не меньше 2) до максимума (нет — 50); по умолчанию
-- максимум тура или 6.
create or replace function public._trip_seat_range(_tour_id uuid)
returns int4range
language sql
stable
security definer
set search_path = public
as $function$
  select case when greatest(coalesce(t.min_participants, 1), 2) <= coalesce(t.max_participants, 50)
    then int4range(greatest(coalesce(t.min_participants, 1), 2), coalesce(t.max_participants, 50), '[]')
    else 'empty'::int4range end
  from public.tours t where t.id = _tour_id
$function$;

create or replace function public.create_group_trip(
  p_tour_id uuid,
  p_desired_date date default null,
  p_seats integer default null,
  p_note text default null,
  p_from_booking uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _b public.bookings%rowtype;
  _t public.tours%rowtype;
  _tour uuid := p_tour_id;
  _date date := p_desired_date;
  _range int4range;
  _seats integer;
  _note text := nullif(btrim(coalesce(p_note, '')), '');
  _status text := 'gathering';
  _host_seats integer := 1;
  _id uuid;
  _code text;
begin
  if p_from_booking is not null then
    select * into _b from public.bookings b where b.id = p_from_booking and b.tourist_id = _uid for update;
    if not found or _b.status not in ('new', 'accepted') or _b.desired_date < public._bishkek_today() then
      raise exception 'booking_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'not_found';
    end if;
    -- Поездка у этой заявки уже есть — её и открыть.
    select g.id, g.code into _id, _code from public.group_trips g
    where (g.booking_id = _b.id or g.id = _b.group_trip_id) and g.status in ('gathering', 'requested', 'accepted')
    order by g.created_at desc limit 1;
    if _id is not null then
      return jsonb_build_object('id', _id, 'code', _code);
    end if;
    _tour := _b.tour_id;
    _date := _b.desired_date;
    _status := case when _b.status = 'accepted' then 'accepted' else 'gathering' end;
    _host_seats := greatest(_b.participants_count, 1);
  end if;

  select * into _t from public.tours t where t.id = _tour;
  if not found or not public.tour_is_visible(_tour) then
    raise exception 'tour_unavailable: Тур сейчас недоступен для заявок' using errcode = 'P0002', hint = 'tour_unavailable';
  end if;
  if public.tour_owner_id(_tour) = _uid then
    raise exception 'own_tour_booking: Нельзя оставить заявку на собственный тур' using errcode = '42501', hint = 'own_tour';
  end if;
  if p_from_booking is null and (_date is null or _date < public._bishkek_today() + 1) then
    raise exception 'booking_invalid_date: Выберите дату не раньше завтрашнего дня' using errcode = '22023', hint = 'invalid_date';
  end if;
  _range := public._trip_seat_range(_tour);
  if isempty(_range) then
    raise exception 'trip_invalid_seats: В этот тур нельзя поехать группой' using errcode = '22023', hint = 'trip_invalid_seats';
  end if;
  _seats := coalesce(p_seats, case when _t.max_participants is not null then _t.max_participants else 6 end);
  if p_from_booking is not null and p_seats is null then
    _seats := greatest(_seats, _b.participants_count);
  end if;
  if not (_range @> _seats) or _seats < _host_seats then
    raise exception 'trip_invalid_seats: Мест в поездке — от % до %', greatest(lower(_range), _host_seats), upper(_range) - 1
      using errcode = '22023', hint = 'trip_invalid_seats';
  end if;
  if char_length(coalesce(_note, '')) > 300 then
    raise exception 'trip_invalid_note: Заметка — до 300 символов' using errcode = '22023', hint = 'trip_invalid_note';
  end if;
  if (select count(*) from public.group_trips g
      where g.host_id = _uid and g.status in ('gathering', 'requested', 'accepted')) >= 20 then
    raise exception 'trip_limit: Слишком много открытых поездок' using errcode = '54000', hint = 'trip_limit';
  end if;

  insert into public.group_trips (code, tour_id, host_id, desired_date, seats, note, status, booking_id)
  values (left(replace(gen_random_uuid()::text, '-', ''), 20), _tour, _uid, _date, _seats, _note, _status,
    case when p_from_booking is not null then _b.id end)
  returning id, code into _id, _code;
  -- Из своей заявки: собирающий с компанией уже в ней.
  insert into public.group_trip_members (trip_id, user_id, status, seats, invited_by, covered_by)
  values (_id, _uid, 'joined', _host_seats, _uid, case when p_from_booking is not null then _b.id end);
  -- Своя видимость тура в «Скоро еду» переходит от заявки к поездке (и к событию ленты).
  if p_from_booking is not null then
    insert into public.profile_item_visibility (user_id, kind, ref_id, visibility)
    select v.user_id, v.kind, _id, v.visibility from public.profile_item_visibility v
    where v.user_id = _uid and v.kind = 'upcoming' and v.ref_id = _b.id
    on conflict (user_id, kind, ref_id) do nothing;
  end if;
  insert into public.social_events (actor_id, kind, tour_id, ref_id) values (_uid, 'trip', _tour, _id)
  on conflict (actor_id, kind, ref_id) where ref_id is not null do nothing;
  return jsonb_build_object('id', _id, 'code', _code);
end
$function$;

-- Дата, места, заметка — пока поездка собирается. Дату поездки из заявки
-- меняет только организатор; null — не менять, пустая заметка — убрать.
create or replace function public.update_group_trip(
  p_trip_id uuid,
  p_desired_date date default null,
  p_seats integer default null,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype := public._trip_for_host(p_trip_id, _uid);
  _range int4range := public._trip_seat_range(_g.tour_id);
  _note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if _g.status <> 'gathering' then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  if p_desired_date is not null and p_desired_date <> _g.desired_date then
    if _g.booking_id is not null then
      raise exception 'trip_date_locked: Дата задана заявкой — её меняет организатор' using errcode = '42501', hint = 'trip_date_locked';
    end if;
    if p_desired_date < public._bishkek_today() + 1 then
      raise exception 'booking_invalid_date: Выберите дату не раньше завтрашнего дня' using errcode = '22023', hint = 'invalid_date';
    end if;
  end if;
  if p_seats is not null then
    if not (_range @> p_seats) then
      raise exception 'trip_invalid_seats: Мест в поездке — от % до %', lower(_range), upper(_range) - 1
        using errcode = '22023', hint = 'trip_invalid_seats';
    end if;
    if p_seats < public._trip_taken(_g.id) then
      raise exception 'trip_full: Мест меньше, чем уже едет' using errcode = '22023', hint = 'trip_full';
    end if;
  end if;
  if char_length(coalesce(_note, '')) > 300 then
    raise exception 'trip_invalid_note: Заметка — до 300 символов' using errcode = '22023', hint = 'trip_invalid_note';
  end if;
  update public.group_trips g set
    desired_date = coalesce(p_desired_date, g.desired_date),
    seats = coalesce(p_seats, g.seats),
    note = case when p_note is null then g.note else _note end,
    updated_at = now()
  where g.id = _g.id;
end
$function$;

-- Позвать друзей (только друзей). Тот, кто уже просился, сразу «в деле».
create or replace function public.invite_to_trip(p_trip_id uuid, p_user_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype := public._trip_for_host(p_trip_id, _uid);
  _u uuid;
  _st text;
  _n integer := 0;
begin
  if not public._trip_open(_g) then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  foreach _u in array coalesce(p_user_ids[1:50], '{}'::uuid[]) loop
    continue when _u is null or _u = _uid;
    if not public._are_friends(_uid, _u) or public._blocked_pair(_uid, _u) then
      raise exception 'trip_not_friend: Позвать можно только друзей' using errcode = '42501', hint = 'trip_not_friend';
    end if;
    continue when public.tour_owner_id(_g.tour_id) = _u;
    select m.status into _st from public.group_trip_members m where m.trip_id = _g.id and m.user_id = _u for update;
    continue when _st in ('joined', 'invited');
    if _st = 'requested' then
      if public._trip_taken(_g.id)
          + coalesce((select m.seats from public.group_trip_members m where m.trip_id = _g.id and m.user_id = _u), 1)
          > _g.seats then
        raise exception 'trip_full: Мест больше нет' using errcode = '22023', hint = 'trip_full';
      end if;
      update public.group_trip_members m set status = 'joined', updated_at = now()
      where m.trip_id = _g.id and m.user_id = _u;
      perform public._trip_cover(_g.id, _u);
      perform public._social_notify(_u, 'trip_status', _uid, _g.tour_id, _g.id, jsonb_build_object('status', 'approved'));
    else
      insert into public.group_trip_members (trip_id, user_id, status, seats, invited_by)
      values (_g.id, _u, 'invited', 1, _uid)
      on conflict (trip_id, user_id) do update set status = 'invited', invited_by = _uid, updated_at = now();
      perform public._social_notify(_u, 'trip_invite', _uid, _g.tour_id, _g.id);
    end if;
    _n := _n + 1;
  end loop;
  return _n;
end
$function$;

-- Вход по ссылке /trips/<code>: друг собирающего и приглашённый — сразу «в
-- деле», остальные — просятся, собирающий решает.
create or replace function public._trip_join(_g public.group_trips, _uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _m public.group_trip_members%rowtype;
  _direct boolean;
begin
  if _g.host_id = _uid then
    return jsonb_build_object('trip_id', _g.id, 'code', _g.code, 'status', 'joined');
  end if;
  if public.tour_owner_id(_g.tour_id) = _uid then
    raise exception 'own_tour_booking: Нельзя оставить заявку на собственный тур' using errcode = '42501', hint = 'own_tour';
  end if;
  if not public._trip_open(_g) then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  select * into _m from public.group_trip_members m where m.trip_id = _g.id and m.user_id = _uid for update;
  if _m.status in ('joined', 'requested') then
    return jsonb_build_object('trip_id', _g.id, 'code', _g.code, 'status', _m.status);
  end if;
  _direct := _m.status = 'invited'
    or (public._are_friends(_uid, _g.host_id) and _m.status is distinct from 'removed');
  if _direct then
    if public._trip_taken(_g.id) + coalesce(_m.seats, 1) > _g.seats then
      raise exception 'trip_full: Мест больше нет' using errcode = '22023', hint = 'trip_full';
    end if;
    insert into public.group_trip_members (trip_id, user_id, status, seats, invited_by)
    values (_g.id, _uid, 'joined', 1, null)
    on conflict (trip_id, user_id) do update set status = 'joined', covered_by = null, updated_at = now();
    perform public._trip_cover(_g.id, _uid);
    perform public._social_notify(_g.host_id, 'trip_member_joined', _uid, _g.tour_id, _g.id);
    return jsonb_build_object('trip_id', _g.id, 'code', _g.code, 'status', 'joined');
  end if;
  insert into public.group_trip_members (trip_id, user_id, status, seats, invited_by)
  values (_g.id, _uid, 'requested', 1, null)
  on conflict (trip_id, user_id) do update set status = 'requested', updated_at = now();
  perform public._social_notify(_g.host_id, 'trip_join_request', _uid, _g.tour_id, _g.id);
  return jsonb_build_object('trip_id', _g.id, 'code', _g.code, 'status', 'requested');
end
$function$;

create or replace function public.trip_link_join(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype;
begin
  select * into _g from public.group_trips g where g.code = lower(btrim(coalesce(p_code, ''))) for update;
  if not found or not public.is_active_user(_g.host_id) or public._blocked_pair(_uid, _g.host_id) then
    raise exception 'not_found: Поездка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  return public._trip_join(_g, _uid);
end
$function$;

-- «Хочу с вами» на туре друга в «Скоро еду»: поездка — как по ссылке; заявка
-- без поездки — поездка из этой заявки (собирает её владелец), а я прошусь.
create or replace function public.want_to_join(p_owner uuid, p_src text, p_ref_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype;
  _b public.bookings%rowtype;
  _range int4range;
  _t public.tours%rowtype;
begin
  -- «Хочу с вами» — к другу (docs/social.md); чужому этот тур не виден как поездка.
  if p_owner is null or p_owner = _uid or p_src is null or p_src not in ('trip', 'booking')
    or not public._are_friends(_uid, p_owner)
    or not public.can_see(_uid, p_owner, public._item_visibility(p_owner, 'upcoming', p_ref_id)) then
    raise exception 'not_found: Поездка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if p_src = 'trip' then
    select g.* into _g from public.group_trips g
    join public.group_trip_members m on m.trip_id = g.id and m.user_id = p_owner and m.status = 'joined'
    where g.id = p_ref_id
    for update of g;
    if not found or not public.is_active_user(_g.host_id) or public._blocked_pair(_uid, _g.host_id) then
      raise exception 'not_found: Поездка не найдена' using errcode = 'P0002', hint = 'not_found';
    end if;
    return public._trip_join(_g, _uid);
  end if;

  select * into _b from public.bookings b
  where b.id = p_ref_id and b.tourist_id = p_owner and b.status in ('new', 'accepted')
    and b.desired_date >= public._bishkek_today() and b.group_trip_id is null
  for update;
  if not found or not public.tour_is_visible(_b.tour_id) then
    raise exception 'not_found: Поездка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if public.tour_owner_id(_b.tour_id) = _uid then
    raise exception 'own_tour_booking: Нельзя оставить заявку на собственный тур' using errcode = '42501', hint = 'own_tour';
  end if;
  select * into _g from public.group_trips g
  where g.booking_id = _b.id and g.status in ('gathering', 'requested', 'accepted')
  order by g.created_at desc limit 1
  for update;
  if not found then
    select * into _t from public.tours t where t.id = _b.tour_id;
    _range := public._trip_seat_range(_b.tour_id);
    if isempty(_range) then
      raise exception 'trip_invalid_seats: В этот тур нельзя поехать группой' using errcode = '22023', hint = 'trip_invalid_seats';
    end if;
    insert into public.group_trips (code, tour_id, host_id, desired_date, seats, status, booking_id)
    values (left(replace(gen_random_uuid()::text, '-', ''), 20), _b.tour_id, p_owner, _b.desired_date,
      greatest(lower(_range), least(upper(_range) - 1,
        greatest(coalesce(_t.max_participants, 6), _b.participants_count + 1))),
      case when _b.status = 'accepted' then 'accepted' else 'gathering' end, _b.id)
    returning * into _g;
    insert into public.group_trip_members (trip_id, user_id, status, seats, invited_by, covered_by)
    values (_g.id, p_owner, 'joined', greatest(_b.participants_count, 1), p_owner, _b.id);
    -- Своя видимость тура в «Скоро еду» переходит от заявки к поездке.
    insert into public.profile_item_visibility (user_id, kind, ref_id, visibility)
    select v.user_id, v.kind, _g.id, v.visibility from public.profile_item_visibility v
    where v.user_id = p_owner and v.kind = 'upcoming' and v.ref_id = _b.id
    on conflict (user_id, kind, ref_id) do nothing;
  end if;
  if exists (select 1 from public.group_trip_members m where m.trip_id = _g.id and m.user_id = _uid and m.status = 'joined') then
    return jsonb_build_object('trip_id', _g.id, 'code', _g.code, 'status', 'joined');
  end if;
  insert into public.group_trip_members (trip_id, user_id, status, seats, invited_by)
  values (_g.id, _uid, 'requested', 1, null)
  on conflict (trip_id, user_id) do update set status = 'requested', updated_at = now();
  perform public._social_notify(p_owner, 'trip_join_request', _uid, _g.tour_id, _g.id);
  return jsonb_build_object('trip_id', _g.id, 'code', _g.code, 'status', 'requested');
end
$function$;

-- Ответ на приглашение: «Я в деле» или «Не смогу».
create or replace function public.respond_trip(p_trip_id uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype;
  _m public.group_trip_members%rowtype;
begin
  select * into _g from public.group_trips g where g.id = p_trip_id for update;
  select * into _m from public.group_trip_members m where m.trip_id = p_trip_id and m.user_id = _uid for update;
  if _g.id is null or _m.status is distinct from 'invited' or not public.is_active_user(_g.host_id)
    or public._blocked_pair(_uid, _g.host_id) then
    raise exception 'trip_not_member: Вас нет в этой поездке' using errcode = '42501', hint = 'trip_not_member';
  end if;
  if not coalesce(p_accept, false) then
    update public.group_trip_members m set status = 'declined', updated_at = now()
    where m.trip_id = _g.id and m.user_id = _uid;
    return jsonb_build_object('status', 'declined');
  end if;
  if not public._trip_open(_g) then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  if public._trip_taken(_g.id) + _m.seats > _g.seats then
    raise exception 'trip_full: Мест больше нет' using errcode = '22023', hint = 'trip_full';
  end if;
  update public.group_trip_members m set status = 'joined', updated_at = now()
  where m.trip_id = _g.id and m.user_id = _uid;
  perform public._trip_cover(_g.id, _uid);
  perform public._social_notify(_g.host_id, 'trip_member_joined', _uid, _g.tour_id, _g.id);
  return jsonb_build_object('status', 'joined');
end
$function$;

-- Сколько мест занимает человек (он и до трёх людей без аккаунта).
create or replace function public.set_trip_seats(p_trip_id uuid, p_seats integer)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype;
  _m public.group_trip_members%rowtype;
begin
  select * into _g from public.group_trips g where g.id = p_trip_id for update;
  select * into _m from public.group_trip_members m where m.trip_id = p_trip_id and m.user_id = _uid for update;
  if _g.id is null or _m.status is null or _m.status not in ('joined', 'invited', 'requested') then
    raise exception 'trip_not_member: Вас нет в этой поездке' using errcode = '42501', hint = 'trip_not_member';
  end if;
  if not public._trip_open(_g) then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  if p_seats is null or p_seats < 1 or p_seats > (case when _g.host_id = _uid then _g.seats else 4 end) then
    raise exception 'trip_invalid_seats: С собой — до трёх человек' using errcode = '22023', hint = 'trip_invalid_seats';
  end if;
  if _m.status = 'joined' and public._trip_taken(_g.id) - _m.seats + p_seats > _g.seats then
    raise exception 'trip_full: Мест больше нет' using errcode = '22023', hint = 'trip_full';
  end if;
  update public.group_trip_members m set seats = p_seats, updated_at = now()
  where m.trip_id = _g.id and m.user_id = _uid;
end
$function$;

create or replace function public.approve_trip_member(p_trip_id uuid, p_user_id uuid, p_approve boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype := public._trip_for_host(p_trip_id, _uid);
  _m public.group_trip_members%rowtype;
begin
  select * into _m from public.group_trip_members m where m.trip_id = _g.id and m.user_id = p_user_id for update;
  if _m.status is distinct from 'requested' or not public.is_active_user(p_user_id) then
    raise exception 'trip_not_member: Этого человека нет в поездке' using errcode = '42501', hint = 'trip_not_member';
  end if;
  if not coalesce(p_approve, false) then
    update public.group_trip_members m set status = 'removed', covered_by = null, updated_at = now()
    where m.trip_id = _g.id and m.user_id = p_user_id;
    return jsonb_build_object('status', 'removed');
  end if;
  if not public._trip_open(_g) then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  if public._trip_taken(_g.id) + _m.seats > _g.seats then
    raise exception 'trip_full: Мест больше нет' using errcode = '22023', hint = 'trip_full';
  end if;
  update public.group_trip_members m set status = 'joined', updated_at = now()
  where m.trip_id = _g.id and m.user_id = p_user_id;
  perform public._trip_cover(_g.id, p_user_id);
  perform public._social_notify(p_user_id, 'trip_status', _uid, _g.tour_id, _g.id, jsonb_build_object('status', 'approved'));
  return jsonb_build_object('status', 'joined');
end
$function$;

create or replace function public.remove_trip_member(p_trip_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype := public._trip_for_host(p_trip_id, _uid);
begin
  if _g.status in ('completed', 'cancelled', 'rejected') then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  update public.group_trip_members m set status = 'removed', covered_by = null, updated_at = now()
  where m.trip_id = _g.id and m.user_id = p_user_id and p_user_id <> _uid
    and m.status in ('invited', 'requested', 'joined');
  if not found then
    raise exception 'trip_not_member: Этого человека нет в поездке' using errcode = '42501', hint = 'trip_not_member';
  end if;
end
$function$;

-- Выйти можно, пока организатор не подтвердил заявку; потом «Выйти» только
-- просит собирающего (он знает, что организатор ждёт столько человек).
create or replace function public.leave_trip(p_trip_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype;
  _m public.group_trip_members%rowtype;
begin
  select * into _g from public.group_trips g where g.id = p_trip_id for update;
  select * into _m from public.group_trip_members m where m.trip_id = p_trip_id and m.user_id = _uid for update;
  if _g.id is null or _m.status is null or _m.status not in ('invited', 'requested', 'joined') then
    raise exception 'trip_not_member: Вас нет в этой поездке' using errcode = '42501', hint = 'trip_not_member';
  end if;
  if _g.host_id = _uid then
    raise exception 'trip_host_leave: Вы собираете эту поездку — её можно отменить' using errcode = '42501', hint = 'trip_host_leave';
  end if;
  if _g.status in ('rejected', 'cancelled', 'completed') then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  if _m.status = 'joined' and _g.status = 'accepted' then
    perform public._social_notify(_g.host_id, 'trip_member_left', _uid, _g.tour_id, _g.id, jsonb_build_object('ask', true));
    return jsonb_build_object('status', 'joined', 'asked', true);
  end if;
  update public.group_trip_members m
  set status = case when _m.status = 'invited' then 'declined' else 'left' end, covered_by = null, updated_at = now()
  where m.trip_id = _g.id and m.user_id = _uid;
  if _m.status = 'joined' then
    perform public._social_notify(_g.host_id, 'trip_member_left', _uid, _g.tour_id, _g.id);
  end if;
  return jsonb_build_object('status', case when _m.status = 'invited' then 'declined' else 'left' end, 'asked', false);
end
$function$;

-- Одна заявка на всех. Нет заявки — новая, на занятые места (ядро
-- create_booking); заявка ещё new — новое число человек; подтверждена — на
-- присоединившихся после этого «Дополнение к группе».
create or replace function public.send_trip_booking(
  p_trip_id uuid,
  contact_name text,
  contact_phone text,
  contact_email text default null,
  comment text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype;
  _b public.bookings%rowtype;
  _s public.bookings%rowtype;
  _taken integer;
  _extra integer;
  _id uuid;
  _max integer;
  _m uuid;
begin
  -- Заявки поездки — раньше самой поездки, в том же порядке, что у организатора
  -- (заявка, затем триггер на поездку): так нет взаимных блокировок.
  perform 1 from public.bookings b
  where b.id = (select g.booking_id from public.group_trips g where g.id = p_trip_id) or b.group_trip_id = p_trip_id
  order by b.id = (select g.booking_id from public.group_trips g where g.id = p_trip_id) desc, b.id
  for update;
  _g := public._trip_for_host(p_trip_id, _uid);
  _taken := public._trip_taken(p_trip_id);
  if _g.status not in ('gathering', 'requested', 'accepted') then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  if _taken < 2 then
    raise exception 'trip_too_small: Для общей заявки нужно хотя бы два места' using errcode = '22023', hint = 'trip_too_small';
  end if;

  if _g.booking_id is null then
    _id := public._create_booking(_uid, _g.tour_id, send_trip_booking.contact_name, send_trip_booking.contact_phone,
      send_trip_booking.contact_email, _g.desired_date, _taken,
      nullif(concat_ws(E'\n\n', _g.note, nullif(btrim(coalesce(send_trip_booking.comment, '')), '')), ''), _g.id);
    update public.group_trips g set booking_id = _id, status = 'requested', updated_at = now() where g.id = _g.id;
    update public.group_trip_members m set covered_by = case when m.status = 'joined' then _id end
    where m.trip_id = _g.id;
  else
    select * into _b from public.bookings b where b.id = _g.booking_id for update;
    if _b.status = 'new' then
      _max := coalesce((select t.max_participants from public.tours t where t.id = _g.tour_id), 50);
      if _taken > _max then
        raise exception 'booking_invalid_participants: Количество человек — от 1 до %', _max
          using errcode = '22023', hint = 'invalid_participants';
      end if;
      update public.bookings b set participants_count = _taken, group_trip_id = _g.id where b.id = _b.id;
      update public.group_trip_members m set covered_by = case when m.status = 'joined' then _b.id end
      where m.trip_id = _g.id and (m.status = 'joined' or m.covered_by = _b.id);
      update public.group_trips g set status = 'requested', updated_at = now()
      where g.id = _g.id and g.status = 'gathering';
      _id := _b.id;
    elsif _b.status = 'accepted' then
      -- Мест больше, чем в живых заявках (отклонённое дополнение не считается).
      _extra := _taken - public._trip_booked(_g);
      if _extra <= 0 then
        raise exception 'trip_nothing_to_send: Все участники уже в заявке' using errcode = '22023', hint = 'trip_nothing_to_send';
      end if;
      update public.bookings b set group_trip_id = _g.id where b.id = _b.id and b.group_trip_id is null;
      select * into _s from public.bookings b
      where b.group_trip_id = _g.id and b.id <> _b.id and b.status = 'new'
      order by b.created_at desc limit 1
      for update;
      if found then
        update public.bookings b set participants_count = b.participants_count + _extra where b.id = _s.id;
        _id := _s.id;
      else
        _id := public._create_booking(_uid, _g.tour_id, send_trip_booking.contact_name, send_trip_booking.contact_phone,
          send_trip_booking.contact_email, _g.desired_date, _extra, 'Дополнение к группе', _g.id);
      end if;
      update public.group_trip_members m set covered_by = _id
      where m.trip_id = _g.id and m.status = 'joined' and not public._member_covered(_g.id, m.user_id);
    else
      raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
    end if;
  end if;

  for _m in
    select m.user_id from public.group_trip_members m where m.trip_id = _g.id and m.status = 'joined' and m.user_id <> _uid
  loop
    perform public._social_notify(_m, 'trip_booking_sent', _uid, _g.tour_id, _g.id,
      jsonb_build_object('people', _taken));
  end loop;
  return jsonb_build_object('booking_id', _id, 'people', _taken,
    'status', (select g.status from public.group_trips g where g.id = _g.id));
end
$function$;

-- Отменить поездку: и её заявки организатору (причина обязательна, если заявка есть).
create or replace function public.cancel_group_trip(p_trip_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _g public.group_trips%rowtype;
  _bid uuid;
  _m uuid;
begin
  perform 1 from public.bookings b
  where b.id = (select g.booking_id from public.group_trips g where g.id = p_trip_id) or b.group_trip_id = p_trip_id
  order by b.id = (select g.booking_id from public.group_trips g where g.id = p_trip_id) desc, b.id
  for update;
  _g := public._trip_for_host(p_trip_id, _uid);
  if _g.status not in ('gathering', 'requested', 'accepted') then
    raise exception 'trip_not_open: Поездка уже не собирается' using errcode = '42501', hint = 'trip_not_open';
  end if;
  for _bid in
    select b.id from public.bookings b
    where (b.id = _g.booking_id or b.group_trip_id = _g.id) and b.tourist_id = _uid and b.status in ('new', 'accepted')
    order by b.created_at
  loop
    -- Отмена главной заявки уже закрыла открытые дополнения (триггер на bookings).
    continue when (select b.status from public.bookings b where b.id = _bid) not in ('new', 'accepted');
    perform public._change_booking_status(_uid, _bid, 'cancelled', p_reason);
  end loop;
  update public.group_trips g set status = 'cancelled', updated_at = now() where g.id = _g.id;
  for _m in
    select m.user_id from public.group_trip_members m
    where m.trip_id = _g.id and m.status in ('joined', 'invited', 'requested') and m.user_id <> _uid
  loop
    perform public._social_notify(_m, 'trip_status', _uid, _g.tour_id, _g.id, jsonb_build_object('status', 'cancelled'));
  end loop;
end
$function$;

-- Участники для страницы поездки: без контактов; без неактивных и тех, кто
-- в блокировке со зрителем.
create or replace function public._trip_members_json(_g public.group_trips, _viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  select coalesce(jsonb_agg(public._person(m.user_id) || jsonb_build_object(
      'status', m.status, 'seats', m.seats, 'is_host', m.user_id = _g.host_id)
    order by m.user_id = _g.host_id desc,
      case m.status when 'joined' then 0 when 'invited' then 1 else 2 end, m.created_at, m.user_id), '[]'::jsonb)
  from public.group_trip_members m
  join public.profiles p on p.id = m.user_id and p.status = 'active'
  where m.trip_id = _g.id
    and (m.status in ('joined', 'invited') or (m.status = 'requested' and (_viewer = _g.host_id or m.user_id = _viewer)))
    and (_viewer is null or m.user_id = _viewer or not public._blocked_pair(_viewer, m.user_id))
$function$;

-- Страница поездки (и гостю). Без доступа — только тур, имя собирающего и
-- «Вас пригласили» / «Запросить участие». Доступ: собирающий, «в деле»,
-- приглашённые и друзья собирающего.
create or replace function public.get_group_trip(p_code text, p_lang text default 'ru')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _viewer uuid := auth.uid();
  _g public.group_trips%rowtype;
  _my public.group_trip_members%rowtype;
  _host jsonb;
  _friend boolean;
  _full boolean;
  _base jsonb;
begin
  -- Пустой код — вопрос сайта «соцсеть установлена?» (useSocialInstalled у
  -- гостя на странице тура): ответ без ошибки, чтобы не было 404 в консоли.
  if btrim(coalesce(p_code, '')) = '' then
    return null;
  end if;
  if _viewer is not null and not public.is_active_user(_viewer) then
    _viewer := null;
  end if;
  select * into _g from public.group_trips g where g.code = lower(btrim(coalesce(p_code, '')));
  if not found or not public.is_active_user(_g.host_id)
    or (_viewer is not null and public._blocked_pair(_viewer, _g.host_id)) then
    raise exception 'not_found: Поездка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _viewer is not null then
    select * into _my from public.group_trip_members m where m.trip_id = _g.id and m.user_id = _viewer;
  end if;
  _friend := public._are_friends(_viewer, _g.host_id);
  _full := _viewer = _g.host_id or _my.status in ('joined', 'invited')
    or (_friend and _my.status is distinct from 'removed');
  _host := public._person(_g.host_id);
  _base := jsonb_build_object(
    'id', _g.id,
    'code', _g.code,
    'status', _g.status,
    'open', public._trip_open(_g),
    'tour', public._social_tour(_g.tour_id, p_lang),
    'host', jsonb_build_object('first_name', _host ->> 'first_name', 'avatar_url', _host -> 'avatar_url'),
    'access', case when coalesce(_full, false) then 'full' else 'limited' end,
    'viewer', jsonb_build_object(
      'signed_in', _viewer is not null,
      'is_host', _viewer is not distinct from _g.host_id,
      'status', _my.status,
      'seats', _my.seats,
      'is_friend', coalesce(_friend, false),
      'can_join_directly', coalesce(_friend, false) or _my.status = 'invited'));
  if not coalesce(_full, false) then
    return _base;
  end if;
  return _base || jsonb_build_object(
    'host', _host,
    'desired_date', _g.desired_date,
    'seats', _g.seats,
    'taken', public._trip_taken(_g.id),
    'note', _g.note,
    'members', public._trip_members_json(_g, _viewer),
    'booking', case when _g.booking_id is not null then (
      select jsonb_build_object('status', b.status, 'people', b.participants_count)
        || case when _viewer = _g.host_id then jsonb_build_object('id', b.id, 'booked', public._trip_booked(_g),
          'can_update', b.status = 'accepted' and public._trip_taken(_g.id) > public._trip_booked(_g)) else '{}'::jsonb end
      from public.bookings b where b.id = _g.booking_id) end);
end
$function$;

-- Мои поездки вместе: где я «в деле», приглашён или прошусь. Отменённые и
-- отклонённые — 30 дней.
create or replace function public.my_group_trips(p_lang text default 'ru')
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
    select jsonb_agg(jsonb_build_object(
        'id', g.id,
        'code', g.code,
        'status', g.status,
        'my_status', m.status,
        'my_seats', m.seats,
        'is_host', g.host_id = _uid,
        'tour', public._social_tour(g.tour_id, p_lang),
        'desired_date', case when a.has_full then g.desired_date end,
        'seats', case when a.has_full then g.seats end,
        'taken', case when a.has_full then public._trip_taken(g.id) end,
        'host', case when a.has_full then public._person(g.host_id)
          else jsonb_build_object('first_name', public._person(g.host_id) ->> 'first_name',
            'avatar_url', public._person(g.host_id) -> 'avatar_url') end,
        'members', case when a.has_full then (
          select coalesce(jsonb_agg(public._person(x.user_id) order by x.user_id = g.host_id desc, x.created_at, x.user_id), '[]'::jsonb)
          from (select mm.user_id, mm.created_at from public.group_trip_members mm
            join public.profiles pp on pp.id = mm.user_id and pp.status = 'active'
            where mm.trip_id = g.id and mm.status = 'joined' and not public._blocked_pair(_uid, mm.user_id)
            order by mm.user_id = g.host_id desc, mm.created_at, mm.user_id limit 5) x) else '[]'::jsonb end,
        'booking_id', case when m.status = 'joined' then g.booking_id end,
        'booking_status', case when a.has_full then (select b.status from public.bookings b where b.id = g.booking_id) end,
        'bookings', case when g.host_id = _uid then (
          select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'people', b.participants_count, 'status', b.status)
            order by b.created_at), '[]'::jsonb)
          from public.bookings b where b.id = g.booking_id or b.group_trip_id = g.id) end,
        'can_update', g.host_id = _uid and g.status = 'accepted' and public._trip_taken(g.id) > public._trip_booked(g),
        'went', public._member_went(g.id, _uid),
        'reviewed', exists (select 1 from public.reviews r where r.booking_id = g.booking_id and r.tourist_id = _uid),
        'review_until', case when g.status = 'completed' then
          (select coalesce(b.status_changed_at, b.updated_at) + interval '60 days' from public.bookings b where b.id = g.booking_id) end)
      order by case when g.status in ('gathering', 'requested', 'accepted') then 0 else 1 end, g.desired_date, g.created_at)
    from public.group_trips g
    join public.group_trip_members m on m.trip_id = g.id and m.user_id = _uid
    -- Как в get_group_trip: всё видят собирающий, участники, приглашённые и
    -- его друзья; кто только попросился по ссылке — тур и имя собирающего.
    cross join lateral (select g.host_id = _uid or m.status in ('joined', 'invited')
      or public._are_friends(_uid, g.host_id) as has_full) a
    where m.status in ('joined', 'invited', 'requested')
      and public.is_active_user(g.host_id) and not public._blocked_pair(_uid, g.host_id)
      and (g.status not in ('cancelled', 'rejected') or g.updated_at > now() - interval '30 days')
  ), '[]'::jsonb);
end
$function$;

-- Организатор: у заявок поездки вместе — «Группа друзей · N чел.», имена
-- участников с аккаунтом и «+K без аккаунта». Контактов участников нет.
create or replace function public.organizer_group_bookings(p_booking_ids uuid[] default null)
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
    select jsonb_agg(jsonb_build_object('booking_id', b.id, 'group_trip_id', b.group_trip_id)
      || public._booking_group(b.id))
    from public.bookings b
    where b.group_trip_id is not null and public.tour_owner_id(b.tour_id) = _uid
      and (p_booking_ids is null or b.id = any (p_booking_ids))
  ), '[]'::jsonb);
end
$function$;

-- booking_emails_queue (drizzle/migrations/0027_cc_telegram.sql): у заявки
-- поездки вместе в данных письма и сообщения есть group.
create or replace function public.booking_emails_queue()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _t public.tours%rowtype;
  _o public.organizer_profiles%rowtype;
  _organizer_email text;
  _organizer_lang text;
  _tourist_email text;
  _tourist_lang text := coalesce(new.language, 'ru');
  _base jsonb;
  _actor text;
begin
  if new.is_demo then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;

  select * into _t from public.tours t where t.id = new.tour_id;
  if not found then
    return new;
  end if;
  select * into _o from public.organizer_profiles o where o.id = _t.organizer_id;
  if not found then
    return new;
  end if;
  if _t.is_demo or _o.is_demo then
    return new;
  end if;

  _organizer_email := public.booking_email_of(_o.user_id);
  _organizer_lang := coalesce((select p.preferred_language from public.profiles p where p.id = _o.user_id), 'ru');
  _tourist_email := coalesce(nullif(btrim(coalesce(new.contact_email, '')), ''),
    case when new.tourist_id is not null then public.booking_email_of(new.tourist_id) end);

  _base := jsonb_build_object(
    'tour_title', _t.title,
    'tour_slug', _t.slug,
    'organizer_name', _o.display_name,
    'tourist_name', new.contact_name,
    'desired_date', new.desired_date,
    'participants', new.participants_count
  );
  -- Группа друзей (docs/social.md): имена участников с аккаунтом и сколько без.
  if new.group_trip_id is not null then
    _base := _base || jsonb_build_object('group', public._booking_group(new.id));
  end if;

  _actor := case
    when _uid is null then 'system'
    when _uid = new.tourist_id then 'tourist'
    when _uid = _o.user_id then 'organizer'
    else 'admin'
  end;

  if tg_op = 'INSERT' then
    if new.status = 'new' then
      perform public.booking_notify('booking_new', new.id, _o.user_id, _organizer_email, _organizer_lang,
        _base || jsonb_build_object('comment', new.comment, 'tourist_phone', new.contact_phone,
          'tourist_email', new.contact_email, 'tourist_lang', _tourist_lang));
    end if;
    return new;
  end if;

  if new.status = 'accepted' then
    perform public.booking_notify('booking_accepted', new.id, new.tourist_id, _tourist_email, _tourist_lang,
      _base || jsonb_build_object('phone', _o.phone, 'whatsapp', _o.whatsapp, 'telegram', _o.telegram));
  elsif new.status = 'rejected' then
    perform public.booking_notify('booking_rejected', new.id, new.tourist_id, _tourist_email, _tourist_lang,
      _base || jsonb_build_object('reason', new.cancel_reason));
  elsif new.status = 'cancelled' then
    -- The side that did not act is told; after an admin, both.
    if _actor in ('tourist', 'admin', 'system') then
      perform public.booking_notify('booking_cancelled_by_tourist', new.id, _o.user_id, _organizer_email,
        _organizer_lang, _base || jsonb_build_object('reason', new.cancel_reason));
    end if;
    if _actor in ('organizer', 'admin', 'system') then
      perform public.booking_notify('booking_cancelled_by_organizer', new.id, new.tourist_id, _tourist_email,
        _tourist_lang, _base || jsonb_build_object('reason', new.cancel_reason));
    end if;
  elsif new.status = 'completed' then
    perform public.booking_notify('booking_completed', new.id, new.tourist_id, _tourist_email, _tourist_lang, _base);
  end if;
  return new;
end
$$;


-- ---------- 9) «Поеду с тобой», совпадения, карточки ----------

-- «Поеду с тобой» на «Хочу поехать» друга; второе нажатие молча снимает.
create or replace function public.toggle_go_with(p_owner uuid, p_tour_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
begin
  if p_owner is null or p_owner = _uid or not public._are_friends(_uid, p_owner)
    or not public.tour_is_visible(p_tour_id)
    or not exists (select 1 from public.tour_likes l where l.user_id = p_owner and l.tour_id = p_tour_id)
    or not public.can_see(_uid, p_owner, public._section_visibility(p_owner, 'wishlist')) then
    raise exception 'not_found: Тур не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  delete from public.wish_intents w where w.user_id = _uid and w.owner_id = p_owner and w.tour_id = p_tour_id;
  if found then
    return jsonb_build_object('on', false);
  end if;
  insert into public.wish_intents (user_id, owner_id, tour_id) values (_uid, p_owner, p_tour_id);
  perform public._social_notify(p_owner, 'go_with_you', _uid, p_tour_id);
  return jsonb_build_object('on', true);
end
$function$;

create or replace function public._matches_today(_uid uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $function$
  select count(*)::int from public.social_notifications n
  where n.recipient_id = _uid and n.kind = 'wish_match'
    and n.created_at >= (public._bishkek_today()::timestamp at time zone 'Asia/Bishkek')
$function$;

-- 👍 → «Хочу поехать»: событие ленты (одно в день, туры копятся) и совпадение
-- с друзьями — обоим одно уведомление на пару и тур навсегда, не больше трёх
-- совпадений человеку в день. Только если 👍 обоих видны друг другу.
create or replace function public._tour_likes_social()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  _f uuid;
  _tid text := new.tour_id::text;
begin
  insert into public.social_events (actor_id, kind, tour_id, day, data)
  values (new.user_id, 'wish', new.tour_id, public._bishkek_today(), jsonb_build_object('tour_ids', jsonb_build_array(_tid)))
  on conflict (actor_id, day) where kind = 'wish' do update
  set data = jsonb_set(public.social_events.data, '{tour_ids}',
    (coalesce(public.social_events.data -> 'tour_ids', '[]'::jsonb) - _tid) || jsonb_build_array(_tid));

  if not public.is_active_user(new.user_id) then
    return new;
  end if;
  for _f in
    select l.user_id from public.tour_likes l
    where l.tour_id = new.tour_id and l.user_id <> new.user_id
      and l.user_id in (select fid from public._friend_ids(new.user_id) fid)
      and not public._blocked_pair(new.user_id, l.user_id)
  loop
    continue when not public.can_see(_f, new.user_id, public._section_visibility(new.user_id, 'wishlist'))
      or not public.can_see(new.user_id, _f, public._section_visibility(_f, 'wishlist'));
    insert into public.wish_match_log (user_low, user_high, tour_id)
    values (least(_f, new.user_id), greatest(_f, new.user_id), new.tour_id)
    on conflict do nothing;
    continue when not found;
    if public._matches_today(new.user_id) < 3 then
      perform public._social_notify(new.user_id, 'wish_match', _f, new.tour_id);
    end if;
    if public._matches_today(_f) < 3 then
      perform public._social_notify(_f, 'wish_match', new.user_id, new.tour_id);
    end if;
  end loop;
  return new;
end
$function$;

drop trigger if exists tour_likes_social on public.tour_likes;
create trigger tour_likes_social after insert on public.tour_likes
  for each row execute function public._tour_likes_social();

-- Совпадение сразу после 👍 — для окна «Совпадение: … тоже хочет сюда».
create or replace function public.my_wish_matches(p_tour_id uuid)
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
    select jsonb_agg(public._person(n.actor_id) order by n.created_at desc)
    from public.social_notifications n
    where n.recipient_id = _uid and n.kind = 'wish_match' and n.tour_id = p_tour_id
      and n.created_at > now() - interval '10 minutes'
      and public.is_active_user(n.actor_id) and not public._blocked_pair(_uid, n.actor_id)
  ), '[]'::jsonb);
end
$function$;

-- Карточки туров: до трёх друзей, которые тоже хотят (их 👍 видны мне), и сколько всего.
create or replace function public.friends_wanting(p_tour_ids uuid[])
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
    with vf as (
      select fid from public._friend_ids(_uid) fid
      where not public._blocked_pair(_uid, fid)
        and public.can_see(_uid, fid, public._section_visibility(fid, 'wishlist'))
    ),
    l as (
      select l.tour_id, l.user_id, l.created_at,
        row_number() over (partition by l.tour_id order by l.created_at desc, l.user_id) as rn
      from public.tour_likes l
      where l.tour_id = any (coalesce(p_tour_ids[1:100], '{}'::uuid[])) and l.user_id in (select fid from vf)
    )
    select jsonb_agg(jsonb_build_object('tour_id', x.tour_id, 'total', x.total, 'friends', x.friends))
    from (
      select l.tour_id, count(*) as total,
        jsonb_agg(public._person(l.user_id) order by l.rn) filter (where l.rn <= 3) as friends
      from l group by l.tour_id
    ) x
  ), '[]'::jsonb);
end
$function$;

-- ---------- 10) лента ----------

-- Событие видно по текущей видимости раздела и тура; тур — только на сайте.
create or replace function public._event_visible(_e public.social_events, _viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select case _e.kind
    when 'completed' then public.tour_is_visible(_e.tour_id)
      and public.can_see(_viewer, _e.actor_id, public._item_visibility(_e.actor_id, 'completed', _e.ref_id))
      and (exists (select 1 from public.bookings b
          where b.id = _e.ref_id and b.tourist_id = _e.actor_id and b.status = 'completed')
        or exists (select 1 from public.group_trips g
          join public.group_trip_members m on m.trip_id = g.id and m.user_id = _e.actor_id and m.status = 'joined'
          where g.id = _e.ref_id and g.status = 'completed'))
    when 'wish' then public.can_see(_viewer, _e.actor_id, public._section_visibility(_e.actor_id, 'wishlist'))
      and exists (select 1 from jsonb_array_elements_text(coalesce(_e.data -> 'tour_ids', '[]'::jsonb)) x(id)
        join public.tour_likes l on l.tour_id = x.id::uuid and l.user_id = _e.actor_id
        where public.tour_is_visible(l.tour_id))
    when 'trip' then public.tour_is_visible(_e.tour_id)
      and exists (select 1 from public.group_trips g
        where g.id = _e.ref_id and g.host_id = _e.actor_id and public._trip_open(g)
          and public._trip_taken(g.id) < g.seats)
      and public.can_see(_viewer, _e.actor_id, public._item_visibility(_e.actor_id, 'upcoming', _e.ref_id))
    when 'review' then public.tour_is_visible(_e.tour_id)
      and exists (select 1 from public.reviews r
        where r.id = _e.ref_id and r.tourist_id = _e.actor_id and r.status = 'published')
      and public.can_see(_viewer, _e.actor_id, public._section_visibility(_e.actor_id, 'reviews'))
    when 'friends' then _viewer is not null and _viewer <> _e.actor_id and _viewer <> _e.ref_id
      and public._are_friends(_e.actor_id, _e.ref_id)
      and public.can_see(_viewer, _e.actor_id, public._section_visibility(_e.actor_id, 'friends_list'))
      and public.can_see(_viewer, _e.ref_id, public._section_visibility(_e.ref_id, 'friends_list'))
    else false
  end
$function$;

create or replace function public._event_json(_e public.social_events, _viewer uuid, _lang text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  select jsonb_build_object('id', _e.id, 'kind', _e.kind, 'created_at', _e.created_at)
    || case _e.kind
      when 'friends' then
        -- Мой друг — первым: «Нурлан и Дана теперь друзья».
        case when public._are_friends(_viewer, _e.actor_id)
          then jsonb_build_object('actor', public._person(_e.actor_id), 'other', public._person(_e.ref_id))
          else jsonb_build_object('actor', public._person(_e.ref_id), 'other', public._person(_e.actor_id)) end
      when 'wish' then jsonb_build_object('actor', public._person(_e.actor_id)) || (
        select jsonb_build_object(
          'count', count(*),
          'tours', coalesce(jsonb_agg(public._social_tour(t.tour_id, _lang) order by t.created_at desc)
            filter (where t.rn <= 3), '[]'::jsonb),
          'go_with', count(*) = 1 and bool_or(exists (select 1 from public.wish_intents w
            where w.user_id = _viewer and w.owner_id = _e.actor_id and w.tour_id = t.tour_id)))
        from (
          select l.tour_id, l.created_at, row_number() over (order by l.created_at desc) as rn
          from jsonb_array_elements_text(coalesce(_e.data -> 'tour_ids', '[]'::jsonb)) x(id)
          join public.tour_likes l on l.tour_id = x.id::uuid and l.user_id = _e.actor_id
          where public.tour_is_visible(l.tour_id)
        ) t)
      when 'trip' then jsonb_build_object('actor', public._person(_e.actor_id),
        'tour', public._social_tour(_e.tour_id, _lang),
        'trip', (select jsonb_build_object('id', g.id, 'code', g.code, 'status', g.status, 'seats', g.seats,
            'taken', public._trip_taken(g.id), 'desired_date', g.desired_date,
            'viewer_status', (select m.status from public.group_trip_members m where m.trip_id = g.id and m.user_id = _viewer))
          from public.group_trips g where g.id = _e.ref_id))
      when 'review' then jsonb_build_object('actor', public._person(_e.actor_id),
        'tour', public._social_tour(_e.tour_id, _lang),
        'review', (select jsonb_build_object('rating', r.rating, 'text', r.text, 'language', r.language)
          from public.reviews r where r.id = _e.ref_id))
      else jsonb_build_object('actor', public._person(_e.actor_id),
        'tour', public._social_tour(_e.tour_id, _lang),
        'month', (select to_char(x.d, 'YYYY-MM') from (
          select b.desired_date as d from public.bookings b where b.id = _e.ref_id
          union all select g.desired_date from public.group_trips g where g.id = _e.ref_id) x limit 1))
    end
$function$;

-- Лента друзей: новые первыми, по 20, за 90 дней. p_before — created_at
-- последнего события предыдущей страницы.
-- Курсор страницы — «время|id» последнего события: события с одинаковым
-- временем (участники одной поездки) не теряются между страницами.
drop function if exists public.friends_feed(timestamptz, text);
create or replace function public.friends_feed(p_before text default null, p_lang text default 'ru')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _ts timestamptz;
  _id uuid;
begin
  if nullif(btrim(coalesce(p_before, '')), '') is not null then
    begin
      _ts := split_part(p_before, '|', 1)::timestamptz;
      _id := nullif(split_part(p_before, '|', 2), '')::uuid;
    exception when others then
      _ts := null;
      _id := null;
    end;
  end if;
  return (
    with fr as (
      select fid from public._friend_ids(_uid) fid where not public._blocked_pair(_uid, fid)
    ),
    ev as (
      select e as r, e.created_at, e.id from public.social_events e
      where e.created_at > now() - interval '90 days'
        and (_ts is null or e.created_at < _ts or (e.created_at = _ts and _id is not null and e.id < _id))
        and e.actor_id <> _uid
        and (e.actor_id in (select fid from fr) or (e.kind = 'friends' and e.ref_id in (select fid from fr)))
        and public.is_active_user(e.actor_id)
        and public._event_visible(e, _uid)
      order by e.created_at desc, e.id desc
      limit 20
    )
    select jsonb_build_object(
      'items', coalesce(jsonb_agg(public._event_json(ev.r, _uid, p_lang) order by ev.created_at desc, ev.id desc), '[]'::jsonb),
      'next', case when count(*) = 20 then
        (array_agg(ev.created_at::text || '|' || ev.id::text order by ev.created_at, ev.id))[1] end)
    from ev);
end
$function$;

-- «У друзей» на главной: одна открытая поездка друга со свободными местами и
-- до двух событий ленты. Ничего нет — пустой объект (секции нет).
create or replace function public.home_social_strip(p_lang text default 'ru')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _trip jsonb;
  _events jsonb;
begin
  select jsonb_build_object('id', g.id, 'code', g.code, 'status', g.status,
      'tour', public._social_tour(g.tour_id, p_lang), 'host', public._person(g.host_id),
      'seats', g.seats, 'taken', public._trip_taken(g.id), 'desired_date', g.desired_date,
      'my_status', (select m.status from public.group_trip_members m where m.trip_id = g.id and m.user_id = _uid))
  into _trip
  from public.group_trips g
  where g.host_id in (select fid from public._friend_ids(_uid) fid where not public._blocked_pair(_uid, fid))
    and public._trip_open(g) and public.tour_is_visible(g.tour_id)
    and public._trip_taken(g.id) < g.seats
    and public.can_see(_uid, g.host_id, public._item_visibility(g.host_id, 'upcoming', g.id))
    and not exists (select 1 from public.group_trip_members m
      where m.trip_id = g.id and m.user_id = _uid and m.status in ('joined', 'requested', 'removed'))
  order by g.created_at desc
  limit 1;

  select coalesce(jsonb_agg(x.e), '[]'::jsonb) into _events
  from (
    select e from jsonb_array_elements(public.friends_feed(null, p_lang) -> 'items') e
    where _trip is null or e -> 'trip' ->> 'id' is distinct from _trip ->> 'id'
    limit 2
  ) x;

  return jsonb_build_object('trip', _trip, 'events', _events);
end
$function$;

-- ---------- 11) уведомления ----------

drop function if exists public.my_notifications(timestamptz, text);
create or replace function public.my_notifications(p_before text default null, p_lang text default 'ru')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _ts timestamptz;
  _id uuid;
begin
  if nullif(btrim(coalesce(p_before, '')), '') is not null then
    begin
      _ts := split_part(p_before, '|', 1)::timestamptz;
      _id := nullif(split_part(p_before, '|', 2), '')::uuid;
    exception when others then
      _ts := null;
      _id := null;
    end;
  end if;
  return (
    with n as (
      select n.* from public.social_notifications n
      where n.recipient_id = _uid
        and (_ts is null or n.created_at < _ts or (n.created_at = _ts and _id is not null and n.id < _id))
        and (n.actor_id is null or (public.is_active_user(n.actor_id) and not public._blocked_pair(_uid, n.actor_id)))
      order by n.created_at desc, n.id desc
      limit 30
    )
    select jsonb_build_object(
      'items', coalesce(jsonb_agg(jsonb_build_object(
          'id', n.id, 'kind', n.kind, 'created_at', n.created_at, 'read_at', n.read_at,
          'actor', public._person(n.actor_id),
          'tour', case when n.tour_id is not null then public._social_tour(n.tour_id, p_lang) end,
          'trip', (select jsonb_build_object('id', g.id, 'code', g.code, 'status', g.status)
            from public.group_trips g where g.id = n.trip_id),
          'data', n.data)
        order by n.created_at desc, n.id desc), '[]'::jsonb),
      'next', case when count(*) = 30 then
        (array_agg(n.created_at::text || '|' || n.id::text order by n.created_at, n.id))[1] end)
    from n);
end
$function$;

-- Прочитать отмеченные или все.
create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _n integer;
begin
  update public.social_notifications n set read_at = now()
  where n.recipient_id = _uid and n.read_at is null and (p_ids is null or n.id = any (p_ids));
  get diagnostics _n = row_count;
  return _n;
end
$function$;

-- Счётчики колокольчика, «Друзей», вкладки «Поездки» и признаки для сайта.
create or replace function public.social_badge_counts()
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
    'unread', (select count(*) from public.social_notifications n
      where n.recipient_id = _uid and n.read_at is null
        and (n.actor_id is null or (public.is_active_user(n.actor_id) and not public._blocked_pair(_uid, n.actor_id)))),
    'requests', (select count(*) from public.friendships f
      where (f.user_low = _uid or f.user_high = _uid) and f.status = 'pending' and f.requested_by <> _uid
        and f.created_at > now() - interval '60 days'
        and public.is_active_user(f.requested_by) and not public._blocked_pair(_uid, f.requested_by)),
    'invites', (select count(*) from public.group_trip_members m
      join public.group_trips g on g.id = m.trip_id
      where m.user_id = _uid and m.status = 'invited' and public._trip_open(g)
        and public.is_active_user(g.host_id) and not public._blocked_pair(_uid, g.host_id)),
    'friends', (select count(*) from public._friend_ids(_uid) fid where not public._blocked_pair(_uid, fid)),
    'trips', (select count(*) from public.group_trip_members m
      join public.group_trips g on g.id = m.trip_id
      where m.user_id = _uid and m.status in ('joined', 'invited', 'requested') and public._trip_open(g)),
    'onboarded', (select p.social_onboarded_at is not null from public.profiles p where p.id = _uid),
    'username', (select p.username from public.profiles p where p.id = _uid));
end
$function$;

-- ---------- 12) статусы заявок → поездки и лента ----------

-- Поездка повторяет статус своей главной заявки (и при смене админом);
-- участникам — trip_status. «Прошёл тур» в ленту — тому, чья заявка, и
-- участникам поездки.
create or replace function public._bookings_social()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  _g public.group_trips%rowtype;
  _st text;
  _m uuid;
  _a uuid;
  _r record;
begin
  if new.status is not distinct from old.status then
    return new;
  end if;
  -- Отклонённая или отменённая заявка больше никого не везёт. Кого везло
  -- «Дополнение к группе», узнают, что их место не подтверждено, — кроме случая,
  -- когда закрыта вся поездка: тогда придёт «Отклонена» или «Отменена».
  if new.status in ('rejected', 'cancelled') then
    for _r in
      select m.user_id, g.id as trip_id, g.host_id, g.tour_id
      from public.group_trip_members m
      join public.group_trips g on g.id = m.trip_id
      where m.covered_by = new.id and m.status = 'joined' and g.booking_id is distinct from new.id
        and not exists (select 1 from public.bookings mb
          where mb.id = g.booking_id and mb.status in ('rejected', 'cancelled'))
    loop
      perform public._social_notify(_r.user_id, 'trip_status', _r.host_id, _r.tour_id, _r.trip_id,
        jsonb_build_object('status', 'dropped'));
    end loop;
    update public.group_trip_members m set covered_by = null, updated_at = now() where m.covered_by = new.id;
  end if;
  -- Принятое дополнение: «Подтверждена» тем, кого оно везёт.
  if new.status = 'accepted' then
    for _r in
      select m.user_id, g.id as trip_id, g.host_id, g.tour_id
      from public.group_trip_members m
      join public.group_trips g on g.id = m.trip_id
      where m.covered_by = new.id and m.status = 'joined' and g.booking_id is distinct from new.id
    loop
      perform public._social_notify(_r.user_id, 'trip_status', _r.host_id, _r.tour_id, _r.trip_id,
        jsonb_build_object('status', 'accepted'));
    end loop;
  end if;
  -- Главная заявка поездки закрыта или тур проведён: её открытые дополнения
  -- отменяются (от имени собирающего), чтобы не висели у организатора и не
  -- мешали новой заявке. По id — тот же порядок блокировок, что у собирающего.
  if new.status in ('rejected', 'cancelled', 'completed') then
    for _a in
      select b.id from public.group_trips g
      join public.bookings b on b.group_trip_id = g.id and b.id <> new.id and b.status = 'new'
      where g.booking_id = new.id
      order by b.id
    loop
      perform public._change_booking_status(new.tourist_id, _a, 'cancelled',
        case when new.status = 'completed' then 'Тур уже проведён' else 'Главная заявка поездки закрыта' end);
    end loop;
  end if;
  for _g in select * from public.group_trips g where g.booking_id = new.id loop
    _st := case new.status when 'new' then 'requested' else new.status end;
    continue when _g.status is not distinct from _st;
    update public.group_trips g set status = _st, updated_at = now() where g.id = _g.id;
    if new.status in ('accepted', 'rejected', 'completed', 'cancelled') then
      -- «Подтверждена» — тем, кого везёт заявка; «Состоялась, оставьте отзыв» —
      -- тем, кто был в туре; «Отклонена», «Отменена» — всем в поездке.
      for _m in
        select m.user_id from public.group_trip_members m
        where m.trip_id = _g.id and m.status = 'joined' and m.user_id is distinct from new.tourist_id
          and case new.status
            when 'accepted' then public._member_covered(_g.id, m.user_id)
            when 'completed' then public._member_went(_g.id, m.user_id)
            else true end
      loop
        perform public._social_notify(_m, 'trip_status', _g.host_id, _g.tour_id, _g.id,
          jsonb_build_object('status', new.status));
      end loop;
    end if;
  end loop;

  if new.status = 'completed' then
    if new.tourist_id is not null and (new.group_trip_id is null or exists (
      select 1 from public.group_trips g where g.id = new.group_trip_id and g.booking_id = new.id)) then
      insert into public.social_events (actor_id, kind, tour_id, ref_id)
      values (new.tourist_id, 'completed', new.tour_id, new.id)
      on conflict (actor_id, kind, ref_id) where ref_id is not null do nothing;
    end if;
    insert into public.social_events (actor_id, kind, tour_id, ref_id)
    select m.user_id, 'completed', new.tour_id, g.id
    from public.group_trips g
    join public.group_trip_members m on m.trip_id = g.id and m.status = 'joined'
    where g.booking_id = new.id and m.user_id is distinct from new.tourist_id and m.user_id <> g.host_id
      and public._member_went(g.id, m.user_id)
    on conflict (actor_id, kind, ref_id) where ref_id is not null do nothing;
  end if;
  return new;
end
$function$;

drop trigger if exists bookings_social on public.bookings;
create trigger bookings_social after update of status on public.bookings
  for each row execute function public._bookings_social();

create or replace function public._reviews_social()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if new.status = 'published' and new.tourist_id is not null then
    insert into public.social_events (actor_id, kind, tour_id, ref_id)
    values (new.tourist_id, 'review', new.tour_id, new.id)
    on conflict (actor_id, kind, ref_id) where ref_id is not null do nothing;
  end if;
  return new;
end
$function$;

drop trigger if exists reviews_social on public.reviews;
create trigger reviews_social after insert on public.reviews
  for each row execute function public._reviews_social();

-- ---------- 13) Telegram: «Друзья и поездки» ----------

-- Сообщения о друзьях и поездках вместе — по правилам общей очереди
-- (telegram_notifications_claim / _mark, drizzle/migrations/0027_cc_telegram.sql):
-- зависшие 15 минут уходят на повтор, 5 попыток. Каждое отмечено 'social': true —
-- telegram-notify отмечает отправку через telegram_social_mark.
create or replace function public.telegram_social_claim(p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _site text;
  _batch jsonb;
begin
  update public.telegram_social_notifications set status = 'pending', locked_at = null
  where status = 'sending' and locked_at < now() - interval '15 minutes';

  select s.site_url into _site from public.telegram_settings s where s.id;
  with batch as (
    select m.id from public.telegram_social_notifications m
    where m.status = 'pending'
    order by m.created_at, m.id
    limit greatest(coalesce(p_limit, 20), 1)
    for update skip locked
  ), claimed as (
    update public.telegram_social_notifications m
    set status = 'sending', attempts = m.attempts + 1, locked_at = now()
    from batch
    where m.id = batch.id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'dedupe_key', c.dedupe_key,
      'chat_id', c.chat_id, 'lang', c.lang, 'user_id', c.user_id, 'data', c.data, 'site_url', _site,
      'social', true)
    order by c.created_at, c.id), '[]'::jsonb)
  into _batch
  from claimed c;
  return _batch;
end
$function$;

create or replace function public.telegram_social_mark(
  p_id uuid, p_ok boolean, p_error text default null, p_message_id bigint default null, p_final boolean default false)
returns void
language sql
security definer
set search_path = public
as $$
  update public.telegram_social_notifications set
    status = case when p_ok then 'sent' when p_final or attempts >= 5 then 'failed' else 'pending' end,
    sent_at = case when p_ok then now() end,
    last_error = case when p_ok then null else left(coalesce(p_error, 'error'), 500) end,
    telegram_message_id = coalesce(p_message_id, telegram_message_id),
    locked_at = null
  where id = p_id and status = 'sending'
$$;

-- telegram_set_notify (drizzle/migrations/0027_cc_telegram.sql): /stop в боте
-- выключает оба вида уведомлений; включают их обратно переключатели в профиле.
create or replace function public.telegram_set_notify(_telegram_id bigint, _enabled boolean)
returns void
language sql
security definer
set search_path = public
as $$
  update public.telegram_accounts set notify_bookings = _enabled, notify_social = _enabled where telegram_id = _telegram_id
$$;

-- my_telegram_status (supabase/migrations/20261105230000_cc_whatsapp_login.sql): плюс notify_social.
CREATE OR REPLACE FUNCTION public.my_telegram_status()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'linked', a.user_id is not null,
    'telegram_username', a.telegram_username,
    'bot_can_message', coalesce(a.bot_can_message, false),
    'bot_blocked', a.bot_blocked_at is not null,
    'notify_bookings', coalesce(a.notify_bookings, true),
    'notify_social', coalesce(a.notify_social, true),
    'notify_email', p.notify_email,
    'telegram_only_login', public.is_synthetic_email((select u.email::text from auth.users u where u.id = auth.uid()))
      and not exists (select 1 from public.whatsapp_accounts w where w.user_id = auth.uid()),
    'bot_username', (select s.bot_username from public.telegram_settings s where s.id)
  )
  from public.profiles p
  left join public.telegram_accounts a on a.user_id = p.id
  where p.id = auth.uid()
$function$;

-- «Друзья и поездки в Telegram» — рядом с переключателем заявок.
create or replace function public.set_telegram_social_notifications(enabled boolean)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
begin
  update public.telegram_accounts set notify_social = coalesce(enabled, true) where user_id = _uid;
  if not found then
    raise exception 'telegram_not_connected: Сначала подключите Telegram' using errcode = 'P0002', hint = 'telegram_not_connected';
  end if;
end
$function$;

-- ---------- 14) права ----------

-- Внутренние: только из других функций и триггеров.
do $$
declare
  _f text;
begin
  foreach _f in array array[
    'public._bishkek_today()',
    'public._are_friends(uuid, uuid)',
    'public._blocked_pair(uuid, uuid)',
    'public._friend_ids(uuid)',
    'public._vis_rank(text)',
    'public._stricter(text, text)',
    'public._section_visibility(uuid, text)',
    'public._item_visibility(uuid, text, uuid)',
    'public.can_see(uuid, uuid, text)',
    'public._person(uuid)',
    'public._social_tour(uuid, text)',
    'public._trip_taken(uuid)',
    'public._member_covered(uuid, uuid)',
    'public._member_went(uuid, uuid)',
    'public._trip_cover(uuid, uuid)',
    'public._rate_count(uuid, text, interval)',
    'public._social_notify(uuid, text, uuid, uuid, uuid, jsonb)',
    'public._friends_accepted(uuid, uuid)',
    'public._may_add(uuid, uuid)',
    'public._mutual_count(uuid, uuid)',
    'public._relation(uuid, uuid)',
    'public._privacy_json(uuid)',
    'public._tp_completed(uuid, uuid, boolean, text, integer, integer)',
    'public._tp_upcoming(uuid, uuid, boolean, text, integer, integer)',
    'public._open_hosted_trip(uuid, uuid)',
    'public._tp_wishlist(uuid, uuid, boolean, text, integer, integer)',
    'public._tp_reviews(uuid, text, integer, integer)',
    'public._tp_friends(uuid, uuid, integer, integer)',
    'public._create_booking(uuid, uuid, text, text, text, date, integer, text, uuid)',
    'public._trip_open(public.group_trips)',
    'public._trip_booked(public.group_trips)',
    'public._booking_group(uuid)',
    'public._trip_for_host(uuid, uuid)',
    'public._trip_seat_range(uuid)',
    'public._trip_join(public.group_trips, uuid)',
    'public._trip_members_json(public.group_trips, uuid)',
    'public._matches_today(uuid)',
    'public._tour_likes_social()',
    'public._event_visible(public.social_events, uuid)',
    'public._event_json(public.social_events, uuid, text)',
    'public._bookings_social()',
    'public._reviews_social()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', _f);
  end loop;
end $$;

-- Для RLS поездок: свой статус в поездке.
revoke all on function public._my_trip_status(uuid) from public, anon;
grant execute on function public._my_trip_status(uuid) to authenticated;

-- Сайт, только вошедший.
do $$
declare
  _f text;
begin
  foreach _f in array array[
    'public.send_friend_request(uuid)',
    'public.respond_friend_request(uuid, boolean)',
    'public.cancel_friend_request(uuid)',
    'public.remove_friend(uuid)',
    'public.block_user(uuid)',
    'public.unblock_user(uuid)',
    'public.my_friends(text)',
    'public.my_friend_requests()',
    'public.friend_suggestions(text)',
    'public.search_travellers(text)',
    'public.my_blocked_users()',
    'public.save_profile_privacy(text, text, text, text, text, text)',
    'public.complete_social_onboarding(text, text, text, text, text, text)',
    'public.set_item_visibility(text, uuid, text)',
    'public.save_my_profile(text, text, text, text, text, text, text)',
    'public.get_traveller_section(text, text, text, text)',
    'public.report_profile(text, text, text)',
    'public.staff_profile_reports(text)',
    'public.staff_resolve_profile_report(uuid)',
    'public.create_booking(uuid, text, text, text, date, integer, text)',
    'public.create_review(uuid, integer, text)',
    'public.create_group_trip(uuid, date, integer, text, uuid)',
    'public.update_group_trip(uuid, date, integer, text)',
    'public.invite_to_trip(uuid, uuid[])',
    'public.trip_link_join(text)',
    'public.want_to_join(uuid, text, uuid)',
    'public.respond_trip(uuid, boolean)',
    'public.set_trip_seats(uuid, integer)',
    'public.approve_trip_member(uuid, uuid, boolean)',
    'public.remove_trip_member(uuid, uuid)',
    'public.leave_trip(uuid)',
    'public.send_trip_booking(uuid, text, text, text, text)',
    'public.cancel_group_trip(uuid, text)',
    'public.my_group_trips(text)',
    'public.organizer_group_bookings(uuid[])',
    'public.toggle_go_with(uuid, uuid)',
    'public.my_wish_matches(uuid)',
    'public.friends_wanting(uuid[])',
    'public.friends_feed(text, text)',
    'public.home_social_strip(text)',
    'public.my_notifications(text, text)',
    'public.mark_notifications_read(uuid[])',
    'public.social_badge_counts()',
    'public.my_telegram_status()',
    'public.set_telegram_social_notifications(boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon', _f);
    execute format('grant execute on function %s to authenticated', _f);
  end loop;
end $$;

-- Публичные: профиль путешественника и страница поездки (и гостю).
revoke all on function public.get_traveller_profile(text, text, boolean) from public;
grant execute on function public.get_traveller_profile(text, text, boolean) to anon, authenticated;
revoke all on function public.get_group_trip(text, text) from public;
grant execute on function public.get_group_trip(text, text) to anon, authenticated;

-- Только функции на сервере (service role).
revoke all on function public.telegram_social_claim(integer) from public, anon, authenticated;
grant execute on function public.telegram_social_claim(integer) to service_role;
revoke all on function public.telegram_social_mark(uuid, boolean, text, bigint, boolean) from public, anon, authenticated;
grant execute on function public.telegram_social_mark(uuid, boolean, text, bigint, boolean) to service_role;
revoke all on function public.telegram_set_notify(bigint, boolean) from public, anon, authenticated;
grant execute on function public.telegram_set_notify(bigint, boolean) to service_role;
