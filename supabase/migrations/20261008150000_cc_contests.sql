-- Contests: photo contests run by admins (docs/contests.md).
--
-- An admin creates a contest; signed-in people with an Instagram handle
-- upload a photo (optionally with a link to their Instagram post — nothing is
-- fetched from Instagram); others like and comment; likes and qualifying
-- comments make the score; the admin publishes the winners.
--
-- All writes go through functions (security definer); clients only read,
-- and like counts reach the public only through the read functions.
-- Storage: public bucket "contest-entries" (create it with the storage tool:
-- public, up to 15 MB; image/jpeg, image/png, image/webp where the tool
-- allows); files live at {contest_id}/{user_id}/{uuid}.{jpg|jpeg|png|webp}.
--
-- Errors: "code: Русский текст" (docs/i18n.md, «Коды ошибок»); a DELETE or
-- UPDATE always has a WHERE (pg-safeupdate in Lovable Cloud).

-- ============ profiles ============

alter table public.profiles
  add column instagram_handle text
    constraint profiles_instagram_handle_check check (instagram_handle ~ '^[a-z0-9._]{1,30}$'),
  add column contests_banned_until timestamptz;
-- Handles are stored lowercase; one account per handle.
create unique index profiles_instagram_handle_key on public.profiles (lower(instagram_handle))
  where instagram_handle is not null;
-- Not in the column grants for authenticated: people change their handle
-- through set_instagram_handle(), bans come from admins only.

-- ============ contests ============

create table public.contests (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,79}$'),
  status text not null default 'draft'
    check (status in ('draft', 'announced', 'accepting', 'voting', 'judging', 'finished', 'cancelled')),
  original_language text not null default 'ru' check (original_language in ('ru', 'en', 'ky')),
  cover_url text check (char_length(cover_url) <= 1000),
  title text not null check (char_length(btrim(title)) between 3 and 120),
  short_description text check (char_length(short_description) <= 300),
  rules text check (char_length(rules) <= 10000),
  prizes text check (char_length(prizes) <= 3000),
  announced_at timestamptz,
  entries_open_at timestamptz,
  entries_close_at timestamptz,
  voting_open_at timestamptz,
  voting_close_at timestamptz,
  results_due_at timestamptz,
  results_published_at timestamptz,
  -- Entries
  require_instagram_handle boolean not null default true,
  require_instagram_post boolean not null default false,
  max_entries_per_user integer not null default 1 check (max_entries_per_user between 1 and 20),
  min_photo_width integer not null default 1600 check (min_photo_width between 0 and 10000),
  require_adult boolean not null default true,
  premoderate_entries boolean not null default true,
  -- Voting
  min_voter_account_age_days integer not null default 3 check (min_voter_account_age_days between 0 and 365),
  max_likes_per_user integer not null default 0 check (max_likes_per_user >= 0),
  show_counts_during_voting boolean not null default true,
  -- Scoring and winners
  like_weight numeric not null default 1 check (like_weight >= 0),
  comment_weight numeric not null default 0 check (comment_weight >= 0),
  min_comment_length integer not null default 20 check (min_comment_length between 0 and 1000),
  jury_weight numeric not null default 0 check (jury_weight >= 0),
  winner_mode text not null default 'score' check (winner_mode in ('score', 'jury', 'manual')),
  prize_places integer not null default 3 check (prize_places between 1 and 20),
  audience_award boolean not null default false,
  -- Comments
  comments_enabled boolean not null default true,
  premoderate_comments boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint contests_entries_window check (entries_open_at is null or entries_close_at is null or entries_open_at < entries_close_at),
  constraint contests_voting_window check (voting_open_at is null or voting_close_at is null or voting_open_at < voting_close_at),
  constraint contests_voting_after_entries check (voting_open_at is null or entries_open_at is null or voting_open_at >= entries_open_at)
);
create index contests_status_idx on public.contests (status);
create trigger contests_set_updated_at before update on public.contests
  for each row execute function public.set_updated_at();

create table public.contest_translations (
  id uuid primary key default gen_random_uuid(),
  contest_id uuid not null references public.contests (id) on delete cascade,
  lang text not null check (lang in ('ru', 'en', 'ky')),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  short_description text check (char_length(short_description) <= 300),
  rules text check (char_length(rules) <= 10000),
  prizes text check (char_length(prizes) <= 3000),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (contest_id, lang)
);
create trigger contest_translations_set_updated_at before update on public.contest_translations
  for each row execute function public.set_updated_at();

create table public.contest_entries (
  id uuid primary key default gen_random_uuid(),
  contest_id uuid not null references public.contests (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- An upload: the object name in the contest-entries bucket (the client
  -- builds the public URL). photo_url: an external picture (demo content).
  photo_path text unique check (char_length(photo_path) <= 300),
  photo_url text check (char_length(photo_url) <= 1000),
  photo_width integer not null check (photo_width between 1 and 20000),
  photo_height integer not null check (photo_height between 1 and 20000),
  title text check (char_length(title) <= 80),
  story text check (char_length(story) <= 500),
  location_id uuid references public.locations (id) on delete set null,
  instagram_post_url text check (char_length(instagram_post_url) <= 300),
  instagram_handle_snapshot text,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'disqualified', 'withdrawn')),
  rejection_reason text check (char_length(rejection_reason) <= 500),
  is_pinned boolean not null default false,
  likes_count integer not null default 0,
  counted_comments_count integer not null default 0,
  jury_score numeric check (jury_score between 0 and 10),
  score numeric not null default 0,
  place integer check (place >= 1),
  is_audience_award boolean not null default false,
  consent_rules_at timestamptz,
  consent_license_at timestamptz,
  adult_confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  approved_at timestamptz,
  is_demo boolean not null default false,
  constraint contest_entries_photo check (photo_path is not null or photo_url is not null)
);
create index contest_entries_contest_idx on public.contest_entries (contest_id, status);
create index contest_entries_user_idx on public.contest_entries (user_id);
create trigger contest_entries_set_updated_at before update on public.contest_entries
  for each row execute function public.set_updated_at();

create table public.contest_votes (
  id uuid primary key default gen_random_uuid(),
  contest_id uuid not null references public.contests (id) on delete cascade,
  entry_id uuid not null references public.contest_entries (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  is_annulled boolean not null default false,
  annulled_reason text check (char_length(annulled_reason) <= 500),
  annulled_by uuid references auth.users (id) on delete set null,
  unique (entry_id, user_id)
);
create index contest_votes_contest_user_idx on public.contest_votes (contest_id, user_id);
create index contest_votes_user_time_idx on public.contest_votes (user_id, created_at);

create table public.contest_comments (
  id uuid primary key default gen_random_uuid(),
  contest_id uuid not null references public.contests (id) on delete cascade,
  entry_id uuid not null references public.contest_entries (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  text text not null check (char_length(btrim(text)) between 1 and 1000),
  status text not null default 'published' check (status in ('published', 'pending', 'hidden')),
  is_counted boolean not null default false,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  is_demo boolean not null default false
);
create index contest_comments_entry_idx on public.contest_comments (entry_id, created_at);
create index contest_comments_user_time_idx on public.contest_comments (user_id, created_at);

create table public.contest_reports (
  id uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('entry', 'comment')),
  target_id uuid not null,
  contest_id uuid not null references public.contests (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null check (reason in ('spam', 'offensive', 'stolen_photo', 'fake_votes', 'other')),
  comment text check (char_length(comment) <= 1000),
  status text not null default 'new' check (status in ('new', 'resolved')),
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (target_type, target_id, reporter_id)
);
create index contest_reports_status_idx on public.contest_reports (status, created_at);

-- Status changes for later steps (emails): written by a trigger on contests.
create table public.contest_events (
  id uuid primary key default gen_random_uuid(),
  contest_id uuid not null references public.contests (id) on delete cascade,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
create index contest_events_unprocessed_idx on public.contest_events (created_at) where processed_at is null;

-- ============ visibility ============

alter table public.contests enable row level security;
alter table public.contest_translations enable row level security;
alter table public.contest_entries enable row level security;
alter table public.contest_votes enable row level security;
alter table public.contest_comments enable row level security;
alter table public.contest_reports enable row level security;
alter table public.contest_events enable row level security;

-- Clients read only; every write goes through the functions below.
revoke all on public.contests, public.contest_translations, public.contest_entries,
  public.contest_votes, public.contest_comments, public.contest_reports, public.contest_events
  from anon, authenticated;
grant all on public.contests, public.contest_translations, public.contest_entries,
  public.contest_votes, public.contest_comments, public.contest_reports, public.contest_events
  to service_role;

grant select on public.contests, public.contest_translations to anon, authenticated;
-- No counters, score, jury score or consents: those come through the read functions.
grant select (id, contest_id, user_id, photo_path, photo_url, photo_width, photo_height, title,
  story, location_id, instagram_post_url, instagram_handle_snapshot, status, rejection_reason,
  is_pinned, place, is_audience_award, created_at, approved_at, is_demo)
  on public.contest_entries to anon, authenticated;
grant select (id, contest_id, entry_id, user_id, created_at, is_annulled) on public.contest_votes to authenticated;
grant select (id, contest_id, entry_id, user_id, text, status, created_at, edited_at, is_demo)
  on public.contest_comments to anon, authenticated;
grant select on public.contest_reports, public.contest_events to authenticated;

-- is_admin() for policies that guests read too (is_admin itself is not granted to anon).
create or replace function public.contest_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin()
$$;
revoke all on function public.contest_is_admin() from public;
grant execute on function public.contest_is_admin() to anon, authenticated;

-- A contest is visible once it leaves the draft (admins see drafts).
create or replace function public.contest_is_visible(_contest_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.contests c
    where c.id = _contest_id and (c.status <> 'draft' or public.is_admin())
  )
$$;
revoke all on function public.contest_is_visible(uuid) from public;
grant execute on function public.contest_is_visible(uuid) to anon, authenticated;

create policy "contests read" on public.contests for select to anon, authenticated
  using (status <> 'draft' or (select public.contest_is_admin()));
create policy "contest translations read" on public.contest_translations for select to anon, authenticated
  using (public.contest_is_visible(contest_id));
create policy "contest entries read" on public.contest_entries for select to anon, authenticated
  using (
    (status = 'approved' and public.contest_is_visible(contest_id))
    or user_id = (select auth.uid())
    or (select public.contest_is_admin())
  );
create policy "contest votes read own" on public.contest_votes for select to authenticated
  using (user_id = (select auth.uid()) or (select public.contest_is_admin()));
create policy "contest comments read" on public.contest_comments for select to anon, authenticated
  using (
    (status = 'published' and exists (
      select 1 from public.contest_entries e
      where e.id = contest_comments.entry_id and e.status = 'approved'
        and public.contest_is_visible(e.contest_id)))
    or user_id = (select auth.uid())
    or (select public.contest_is_admin())
  );
create policy "contest reports read" on public.contest_reports for select to authenticated
  using (reporter_id = (select auth.uid()) or (select public.contest_is_admin()));
create policy "contest events admin read" on public.contest_events for select to authenticated
  using ((select public.contest_is_admin()));

-- ============ storage: contest-entries bucket ============
-- Owners upload into {contest_id}/{their user id}/…; JPG, PNG or WebP.
create policy "contest entries public read" on storage.objects for select to anon, authenticated
  using (bucket_id = 'contest-entries');
create policy "contest entries own insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'contest-entries'
    and (storage.foldername(name))[2] = auth.uid()::text
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
  );
create policy "contest entries own delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'contest-entries'
    and ((storage.foldername(name))[2] = auth.uid()::text or public.contest_is_admin())
  );

-- ============ errors ============
-- Every error a person can see, in one place: "code: Русский текст".
create or replace function public.contest_raise(_code text, _detail text default null)
returns void
language plpgsql
set search_path = public
as $$
begin
  case _code
    when 'auth_required' then raise exception 'auth_required: Нужно войти в аккаунт' using errcode = '42501', hint = _code;
    when 'account_blocked' then raise exception 'account_blocked: Аккаунт заблокирован' using errcode = '42501', hint = _code;
    when 'email_not_confirmed' then raise exception 'email_not_confirmed: Сначала подтвердите email' using errcode = '42501', hint = _code;
    when 'contest_not_found' then raise exception 'contest_not_found: Конкурс не найден' using errcode = 'P0002', hint = _code;
    when 'contest_entry_not_found' then raise exception 'contest_entry_not_found: Работа не найдена' using errcode = 'P0002', hint = _code;
    when 'contest_comment_not_found' then raise exception 'contest_comment_not_found: Комментарий не найден' using errcode = 'P0002', hint = _code;
    when 'contest_report_not_found' then raise exception 'contest_report_not_found: Жалоба не найдена' using errcode = 'P0002', hint = _code;
    when 'contest_not_accepting' then raise exception 'contest_not_accepting: Приём работ сейчас закрыт' using errcode = '42501', hint = _code;
    when 'contest_voting_closed' then raise exception 'contest_voting_closed: Голосование сейчас закрыто' using errcode = '42501', hint = _code;
    when 'contest_entry_limit' then raise exception 'contest_entry_limit: Вы уже отправили максимум работ на этот конкурс' using errcode = '42501', hint = _code;
    when 'contest_instagram_required' then raise exception 'contest_instagram_required: Укажите ник в Instagram в профиле' using errcode = '42501', hint = _code;
    when 'contest_post_required' then raise exception 'contest_post_required: Добавьте ссылку на пост в Instagram' using errcode = '22023', hint = _code;
    when 'contest_post_invalid' then raise exception 'contest_post_invalid: Ссылка должна вести на пост или Reels в Instagram' using errcode = '22023', hint = _code;
    when 'contest_photo_invalid' then raise exception 'contest_photo_invalid: Фото не найдено — загрузите его ещё раз' using errcode = '22023', hint = _code;
    when 'contest_photo_too_small' then raise exception 'contest_photo_too_small: Фото слишком маленькое для этого конкурса' using errcode = '22023', hint = _code;
    when 'contest_consent_required' then raise exception 'contest_consent_required: Примите правила конкурса и условия использования фото' using errcode = '22023', hint = _code;
    when 'contest_adult_required' then raise exception 'contest_adult_required: Подтвердите, что вам есть 18 лет' using errcode = '22023', hint = _code;
    when 'contest_location_invalid' then raise exception 'contest_location_invalid: Место не найдено' using errcode = '22023', hint = _code;
    when 'contest_invalid_text' then raise exception 'contest_invalid_text: Проверьте длину текста' using errcode = '22023', hint = _code;
    when 'contest_entry_not_editable' then raise exception 'contest_entry_not_editable: Эту работу сейчас нельзя изменить' using errcode = '42501', hint = _code;
    when 'contest_own_entry' then raise exception 'contest_own_entry: Нельзя голосовать за свою работу' using errcode = '42501', hint = _code;
    when 'contest_account_too_new' then raise exception 'contest_account_too_new: Аккаунт слишком новый, чтобы голосовать в этом конкурсе' using errcode = '42501', hint = _code;
    when 'contest_like_limit' then raise exception 'contest_like_limit: Вы использовали все голоса в этом конкурсе' using errcode = '42501', hint = _code;
    when 'contest_rate_limited' then raise exception 'contest_rate_limited: Слишком часто — попробуйте чуть позже' using errcode = '42501', hint = _code;
    when 'contest_banned' then raise exception 'contest_banned: Вам закрыто участие в конкурсах' using errcode = '42501', hint = _code;
    when 'contest_comments_disabled' then raise exception 'contest_comments_disabled: Комментарии здесь закрыты' using errcode = '42501', hint = _code;
    when 'contest_comment_edit_too_late' then raise exception 'contest_comment_edit_too_late: Комментарий можно изменить только в течение 15 минут' using errcode = '42501', hint = _code;
    when 'contest_report_invalid' then raise exception 'contest_report_invalid: Выберите причину жалобы' using errcode = '22023', hint = _code;
    when 'contest_report_duplicate' then raise exception 'contest_report_duplicate: Вы уже пожаловались на это' using errcode = '23505', hint = _code;
    when 'contest_invalid_data' then raise exception 'contest_invalid_data: Проверьте данные конкурса' using errcode = '22023', hint = _code;
    when 'contest_invalid_dates' then raise exception 'contest_invalid_dates: Проверьте даты конкурса' using errcode = '22023', hint = _code;
    when 'contest_slug_taken' then raise exception 'contest_slug_taken: Такой адрес конкурса уже занят' using errcode = '23505', hint = _code;
    when 'contest_invalid_status' then raise exception 'contest_invalid_status: Такой статус сейчас поставить нельзя' using errcode = '22023', hint = _code;
    when 'contest_invalid_action' then raise exception 'contest_invalid_action: Это действие сейчас недоступно' using errcode = '22023', hint = _code;
    when 'contest_reason_required' then raise exception 'contest_reason_required: Укажите причину' using errcode = '22023', hint = _code;
    when 'contest_invalid_score' then raise exception 'contest_invalid_score: Оценка жюри — от 0 до 10' using errcode = '22023', hint = _code;
    when 'contest_invalid_places' then raise exception 'contest_invalid_places: Проверьте места победителей' using errcode = '22023', hint = _code;
    when 'contest_places_required' then raise exception 'contest_places_required: Для этого конкурса места расставляются вручную' using errcode = '22023', hint = _code;
    when 'contest_not_judging' then raise exception 'contest_not_judging: Итоги публикуются после голосования (статус «Подведение итогов»)' using errcode = '42501', hint = _code;
    when 'instagram_invalid' then raise exception 'instagram_invalid: Проверьте ник в Instagram' using errcode = '22023', hint = _code;
    when 'instagram_taken' then raise exception 'instagram_taken: Этот ник Instagram уже указан в другом аккаунте' using errcode = '23505', hint = _code;
    when 'user_not_found' then raise exception 'user_not_found: Пользователь не найден' using errcode = 'P0002', hint = _code;
    else raise exception 'contest_invalid_action: Это действие сейчас недоступно (%)', _code using errcode = '22023', hint = 'contest_invalid_action';
  end case;
end
$$;
revoke all on function public.contest_raise(text, text) from public, anon, authenticated;

-- ============ helpers ============

-- Entries are accepted: status «accepting» and now inside the entries window.
create or replace function public.contest_entries_open(_c public.contests)
returns boolean
language sql
stable
set search_path = public
as $$
  select _c.status = 'accepting'
    and _c.entries_open_at is not null and _c.entries_close_at is not null
    and now() >= _c.entries_open_at and now() < _c.entries_close_at
$$;

-- Likes are accepted: status «accepting» or «voting» and now inside the voting window.
create or replace function public.contest_voting_open(_c public.contests)
returns boolean
language sql
stable
set search_path = public
as $$
  select _c.status in ('accepting', 'voting')
    and _c.voting_open_at is not null and _c.voting_close_at is not null
    and now() >= _c.voting_open_at and now() < _c.voting_close_at
$$;

-- Counts may be shown to everyone.
create or replace function public.contest_counts_public(_c public.contests)
returns boolean
language sql
stable
set search_path = public
as $$
  select _c.show_counts_during_voting or _c.results_published_at is not null
$$;

-- "@name", "name" or a profile link → "name"; null when it is not a handle.
create or replace function public.instagram_normalize_handle(_v text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  _h text := btrim(coalesce(_v, ''));
begin
  _h := regexp_replace(_h, '^https?://', '', 'i');
  _h := regexp_replace(_h, '^(www\.|m\.)?instagram\.com/', '', 'i');
  _h := regexp_replace(_h, '^@', '');
  _h := split_part(split_part(split_part(_h, '?', 1), '#', 1), '/', 1);
  _h := lower(_h);
  if _h !~ '^[a-z0-9._]{1,30}$' or _h in ('p', 'reel', 'reels', 'explore', 'stories', 'accounts', 'tv') then
    return null;
  end if;
  return _h;
end
$$;

-- A post or Reels link → "https://www.instagram.com/p|reel/<code>/"; null otherwise.
create or replace function public.instagram_normalize_post_url(_v text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  _m text[];
begin
  _m := regexp_match(btrim(coalesce(_v, '')),
    '^(?:https?://)?(?:www\.|m\.)?instagram\.com/(p|reel)/([A-Za-z0-9_-]{5,40})/?(?:[?#].*)?$', 'i');
  if _m is null then
    return null;
  end if;
  return 'https://www.instagram.com/' || lower(_m[1]) || '/' || _m[2] || '/';
end
$$;
grant execute on function public.instagram_normalize_handle(text) to anon, authenticated;
grant execute on function public.instagram_normalize_post_url(text) to anon, authenticated;

-- Why the user cannot send an entry now (an error code), or null. Shared by
-- submit_contest_entry() and get_contest_page() → me.can_submit.
create or replace function public.contest_submit_block_reason(_c public.contests, _uid uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _p public.profiles%rowtype;
begin
  if _uid is null then
    return 'auth_required';
  end if;
  select * into _p from public.profiles where id = _uid;
  if not found or _p.status <> 'active' then
    return 'account_blocked';
  end if;
  if not exists (select 1 from auth.users u where u.id = _uid and u.email_confirmed_at is not null) then
    return 'email_not_confirmed';
  end if;
  if _p.contests_banned_until is not null and _p.contests_banned_until > now() then
    return 'contest_banned';
  end if;
  if not public.contest_entries_open(_c) then
    return 'contest_not_accepting';
  end if;
  if (select count(*) from public.contest_entries e
      where e.contest_id = _c.id and e.user_id = _uid
        and e.status in ('pending', 'approved', 'disqualified')) >= _c.max_entries_per_user then
    return 'contest_entry_limit';
  end if;
  if _c.require_instagram_handle and _p.instagram_handle is null then
    return 'contest_instagram_required';
  end if;
  return null;
end
$$;
revoke all on function public.contest_submit_block_reason(public.contests, uuid) from public, anon, authenticated;

-- ============ scoring ============
-- Counters are recalculated in the same transaction by triggers, so every
-- path (user functions, admin functions, the SQL editor, purges) keeps them
-- right:
--   * votes: statement-level triggers with transition tables — one bulk
--     annulment recalculates each touched entry once;
--   * comments: row-level (comments are rate-limited) — the author's
--     "counted" comment on that entry is chosen again, then the entry;
--   * entries: the score is computed before every write of a row;
--   * contests: changed weights, min_comment_length or voting dates
--     recalculate the whole contest;
--   * profiles: blocking or unblocking a voter recalculates the entries they liked.

-- score = likes × like_weight + counted comments × comment_weight + jury × jury_weight
create or replace function public.contest_entry_before_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _c public.contests%rowtype;
begin
  select * into _c from public.contests where id = new.contest_id;
  new.score := new.likes_count * _c.like_weight
    + new.counted_comments_count * _c.comment_weight
    + coalesce(new.jury_score, 0) * _c.jury_weight;
  return new;
end
$$;
create trigger contest_entries_score before insert or update on public.contest_entries
  for each row execute function public.contest_entry_before_write();

-- Likes (non-annulled, from active accounts) and counted comments of entries.
create or replace function public.contest_recalc_entries(_entry_ids uuid[])
returns void
language sql
security definer
set search_path = public
as $$
  update public.contest_entries e set
    likes_count = (
      select count(*) from public.contest_votes v
      join public.profiles p on p.id = v.user_id
      where v.entry_id = e.id and not v.is_annulled and p.status = 'active'),
    counted_comments_count = (
      select count(*) from public.contest_comments c where c.entry_id = e.id and c.is_counted)
  where e.id = any(_entry_ids)
$$;

-- A comment is counted when it is published, long enough, not by the entry's
-- author, written inside the voting window, and the author's first such
-- comment on that entry. Chosen again for the given entries (and authors).
create or replace function public.contest_recount_comments(_entry_ids uuid[], _user_id uuid default null)
returns void
language sql
security definer
set search_path = public
as $$
  with firsts as (
    select distinct on (c.entry_id, c.user_id) c.id
    from public.contest_comments c
    join public.contest_entries e on e.id = c.entry_id
    join public.contests k on k.id = c.contest_id
    where c.entry_id = any(_entry_ids)
      and (_user_id is null or c.user_id = _user_id)
      and c.status = 'published'
      and char_length(btrim(c.text)) >= k.min_comment_length
      and c.user_id <> e.user_id
      and k.voting_open_at is not null and k.voting_close_at is not null
      and c.created_at >= k.voting_open_at and c.created_at < k.voting_close_at
    order by c.entry_id, c.user_id, c.created_at, c.id
  )
  update public.contest_comments c
  set is_counted = (c.id in (select id from firsts))
  where c.entry_id = any(_entry_ids)
    and (_user_id is null or c.user_id = _user_id)
    and c.is_counted is distinct from (c.id in (select id from firsts))
$$;

-- The whole contest: counted comments, counters, scores.
create or replace function public.contest_recalculate(_contest_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _ids uuid[];
begin
  select coalesce(array_agg(id), '{}') into _ids from public.contest_entries where contest_id = _contest_id;
  perform public.contest_recount_comments(_ids);
  perform public.contest_recalc_entries(_ids);
end
$$;

create or replace function public.contest_votes_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.contest_recalc_entries(array(select distinct entry_id from new_rows));
  return null;
end $$;
create or replace function public.contest_votes_after_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.contest_recalc_entries(array(
    select entry_id from new_rows union select entry_id from old_rows));
  return null;
end $$;
create or replace function public.contest_votes_after_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.contest_recalc_entries(array(select distinct entry_id from old_rows));
  return null;
end $$;
create trigger contest_votes_recalc_insert after insert on public.contest_votes
  referencing new table as new_rows for each statement execute function public.contest_votes_after_insert();
create trigger contest_votes_recalc_update after update on public.contest_votes
  referencing old table as old_rows new table as new_rows for each statement execute function public.contest_votes_after_update();
create trigger contest_votes_recalc_delete after delete on public.contest_votes
  referencing old table as old_rows for each statement execute function public.contest_votes_after_delete();

create or replace function public.contest_comments_after_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _row public.contest_comments%rowtype := case when tg_op = 'DELETE' then old else new end;
begin
  -- The entry may be going away with its contest (cascade).
  if not exists (select 1 from public.contest_entries where id = _row.entry_id) then
    return null;
  end if;
  perform public.contest_recount_comments(array[_row.entry_id], _row.user_id);
  perform public.contest_recalc_entries(array[_row.entry_id]);
  return null;
end
$$;
-- Not on is_counted: contest_recount_comments() writes it.
create trigger contest_comments_recount after insert or delete or update of text, status, created_at
  on public.contest_comments for each row execute function public.contest_comments_after_write();

create or replace function public.contests_after_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.like_weight is distinct from old.like_weight
    or new.comment_weight is distinct from old.comment_weight
    or new.jury_weight is distinct from old.jury_weight
    or new.min_comment_length is distinct from old.min_comment_length
    or new.voting_open_at is distinct from old.voting_open_at
    or new.voting_close_at is distinct from old.voting_close_at then
    perform public.contest_recalculate(new.id);
  end if;
  if new.status is distinct from old.status then
    insert into public.contest_events (contest_id, type, payload)
    values (new.id, new.status, jsonb_build_object('from', old.status, 'to', new.status, 'by', auth.uid()));
  end if;
  return null;
end
$$;
create trigger contests_recalc_and_events after update on public.contests
  for each row execute function public.contests_after_update();

create or replace function public.contest_profiles_after_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.contest_recalc_entries(array(
    select distinct entry_id from public.contest_votes where user_id = new.id));
  return null;
end
$$;
create trigger profiles_contest_votes_recalc after update of status on public.profiles
  for each row when (old.status is distinct from new.status)
  execute function public.contest_profiles_after_status();

-- Trigger and internal functions are not for clients.
revoke all on function public.contest_entries_open(public.contests) from public, anon, authenticated;
revoke all on function public.contest_voting_open(public.contests) from public, anon, authenticated;
revoke all on function public.contest_counts_public(public.contests) from public, anon, authenticated;
revoke all on function public.contest_entry_before_write() from public, anon, authenticated;
revoke all on function public.contest_recalc_entries(uuid[]) from public, anon, authenticated;
revoke all on function public.contest_recount_comments(uuid[], uuid) from public, anon, authenticated;
revoke all on function public.contest_recalculate(uuid) from public, anon, authenticated;
revoke all on function public.contest_votes_after_insert() from public, anon, authenticated;
revoke all on function public.contest_votes_after_update() from public, anon, authenticated;
revoke all on function public.contest_votes_after_delete() from public, anon, authenticated;
revoke all on function public.contest_comments_after_write() from public, anon, authenticated;
revoke all on function public.contests_after_update() from public, anon, authenticated;
revoke all on function public.contest_profiles_after_status() from public, anon, authenticated;

-- Places: score desc, likes desc, created asc (jury mode: jury score first).
-- Approved entries only; rank 1 is the best.
create or replace function public.contest_ranking(_contest_id uuid, _mode text)
returns table (entry_id uuid, rank integer)
language sql
stable
security definer
set search_path = public
as $$
  select e.id, (row_number() over (order by
      case when _mode = 'jury' then coalesce(e.jury_score, -1) end desc nulls last,
      e.score desc, e.likes_count desc, e.created_at asc, e.id asc))::integer
  from public.contest_entries e
  where e.contest_id = _contest_id and e.status = 'approved'
$$;
revoke all on function public.contest_ranking(uuid, text) from public, anon, authenticated;

-- ============ user functions ============

-- The signed-in user's Instagram handle: "@name", "name" or a profile link;
-- empty or null removes it. Returns the stored handle.
create or replace function public.set_instagram_handle(p_handle text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _h text;
begin
  if nullif(btrim(coalesce(p_handle, '')), '') is null then
    update public.profiles set instagram_handle = null where id = _uid;
    return null;
  end if;
  _h := public.instagram_normalize_handle(p_handle);
  if _h is null then
    perform public.contest_raise('instagram_invalid');
  end if;
  if exists (select 1 from public.profiles p where lower(p.instagram_handle) = _h and p.id <> _uid) then
    perform public.contest_raise('instagram_taken');
  end if;
  begin
    update public.profiles set instagram_handle = _h where id = _uid;
  exception when unique_violation then
    perform public.contest_raise('instagram_taken');
  end;
  return _h;
end
$$;

-- An entry: the photo is already uploaded to contest-entries/{contest}/{me}/{uuid}.{ext}.
create or replace function public.submit_contest_entry(
  p_contest_id uuid,
  p_photo_path text,
  p_width integer,
  p_height integer,
  p_title text default null,
  p_story text default null,
  p_location_id uuid default null,
  p_instagram_post_url text default null,
  p_accept_rules boolean default false,
  p_accept_license boolean default false,
  p_confirm_adult boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _c public.contests%rowtype;
  _reason text;
  _post text;
  _path text := btrim(coalesce(p_photo_path, ''));
  _title text := nullif(btrim(coalesce(p_title, '')), '');
  _story text := nullif(btrim(coalesce(p_story, '')), '');
  _id uuid;
begin
  select * into _c from public.contests where id = p_contest_id;
  if not found or (_c.status = 'draft' and not public.is_admin()) then
    perform public.contest_raise('contest_not_found');
  end if;
  -- One submission at a time per person and contest (the entry limit).
  perform pg_advisory_xact_lock(hashtextextended('contest-entry:' || p_contest_id || ':' || _uid, 0));

  _reason := public.contest_submit_block_reason(_c, _uid);
  if _reason is not null then
    perform public.contest_raise(_reason);
  end if;

  if nullif(btrim(coalesce(p_instagram_post_url, '')), '') is null then
    if _c.require_instagram_post then
      perform public.contest_raise('contest_post_required');
    end if;
  else
    _post := public.instagram_normalize_post_url(p_instagram_post_url);
    if _post is null then
      perform public.contest_raise('contest_post_invalid');
    end if;
  end if;

  if _path !~ ('^' || p_contest_id::text || '/' || _uid::text
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$')
    or not exists (select 1 from storage.objects o where o.bucket_id = 'contest-entries' and o.name = _path)
    or exists (select 1 from public.contest_entries e where e.photo_path = _path) then
    perform public.contest_raise('contest_photo_invalid');
  end if;
  if p_width is null or p_height is null or p_width < 1 or p_height < 1
    or p_width > 20000 or p_height > 20000 then
    perform public.contest_raise('contest_photo_invalid');
  end if;
  if p_width < _c.min_photo_width then
    perform public.contest_raise('contest_photo_too_small');
  end if;

  if not coalesce(p_accept_rules, false) or not coalesce(p_accept_license, false) then
    perform public.contest_raise('contest_consent_required');
  end if;
  if _c.require_adult and not coalesce(p_confirm_adult, false) then
    perform public.contest_raise('contest_adult_required');
  end if;
  if char_length(coalesce(_title, '')) > 80 or char_length(coalesce(_story, '')) > 500 then
    perform public.contest_raise('contest_invalid_text');
  end if;
  if p_location_id is not null and not exists (select 1 from public.locations l where l.id = p_location_id) then
    perform public.contest_raise('contest_location_invalid');
  end if;

  insert into public.contest_entries (
    contest_id, user_id, photo_path, photo_width, photo_height, title, story, location_id,
    instagram_post_url, instagram_handle_snapshot, status, consent_rules_at, consent_license_at,
    adult_confirmed_at, approved_at
  ) values (
    _c.id, _uid, _path, p_width, p_height, _title, _story, p_location_id,
    _post, (select instagram_handle from public.profiles where id = _uid),
    case when _c.premoderate_entries then 'pending' else 'approved' end,
    now(), now(),
    case when coalesce(p_confirm_adult, false) then now() end,
    case when _c.premoderate_entries then null else now() end
  )
  returning id into _id;
  return _id;
end
$$;

-- The owner edits the texts while entries are accepted.
create or replace function public.update_contest_entry(
  p_entry_id uuid,
  p_title text default null,
  p_story text default null,
  p_location_id uuid default null,
  p_instagram_post_url text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _e public.contest_entries%rowtype;
  _c public.contests%rowtype;
  _post text;
  _title text := nullif(btrim(coalesce(p_title, '')), '');
  _story text := nullif(btrim(coalesce(p_story, '')), '');
begin
  select * into _e from public.contest_entries where id = p_entry_id and user_id = _uid for update;
  if not found then
    perform public.contest_raise('contest_entry_not_found');
  end if;
  select * into _c from public.contests where id = _e.contest_id;
  if not public.contest_entries_open(_c) or _e.status not in ('pending', 'approved') then
    perform public.contest_raise('contest_entry_not_editable');
  end if;
  if nullif(btrim(coalesce(p_instagram_post_url, '')), '') is null then
    if _c.require_instagram_post then
      perform public.contest_raise('contest_post_required');
    end if;
  else
    _post := public.instagram_normalize_post_url(p_instagram_post_url);
    if _post is null then
      perform public.contest_raise('contest_post_invalid');
    end if;
  end if;
  if char_length(coalesce(_title, '')) > 80 or char_length(coalesce(_story, '')) > 500 then
    perform public.contest_raise('contest_invalid_text');
  end if;
  if p_location_id is not null and not exists (select 1 from public.locations l where l.id = p_location_id) then
    perform public.contest_raise('contest_location_invalid');
  end if;
  update public.contest_entries set
    title = _title, story = _story, location_id = p_location_id, instagram_post_url = _post
  where id = _e.id;
end
$$;

-- The owner takes the entry back, until voting closes.
create or replace function public.withdraw_contest_entry(p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _e public.contest_entries%rowtype;
  _c public.contests%rowtype;
begin
  select * into _e from public.contest_entries where id = p_entry_id and user_id = _uid for update;
  if not found then
    perform public.contest_raise('contest_entry_not_found');
  end if;
  select * into _c from public.contests where id = _e.contest_id;
  if _e.status not in ('pending', 'approved')
    or _c.status in ('judging', 'finished', 'cancelled')
    or (_c.voting_close_at is not null and now() >= _c.voting_close_at) then
    perform public.contest_raise('contest_entry_not_editable');
  end if;
  update public.contest_entries set status = 'withdrawn', is_pinned = false where id = _e.id;
end
$$;

-- Like or unlike. { liked, likes_count } — likes_count is null while counts
-- are hidden. An annulled like stays as it is (unliking it is a no-op).
create or replace function public.toggle_contest_like(p_entry_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _e public.contest_entries%rowtype;
  _c public.contests%rowtype;
  _p public.profiles%rowtype;
  _v public.contest_votes%rowtype;
  _liked boolean;
  _count integer;
begin
  select * into _e from public.contest_entries where id = p_entry_id;
  if not found or _e.status <> 'approved' or not public.contest_is_visible(_e.contest_id) then
    perform public.contest_raise('contest_entry_not_found');
  end if;
  select * into _c from public.contests where id = _e.contest_id;
  if not public.contest_voting_open(_c) then
    perform public.contest_raise('contest_voting_closed');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('contest-like:' || _uid, 0));

  select * into _v from public.contest_votes where entry_id = _e.id and user_id = _uid;
  if found then
    if _v.is_annulled then
      _liked := true;
    else
      delete from public.contest_votes where id = _v.id;
      _liked := false;
    end if;
  else
    if _e.user_id = _uid then
      perform public.contest_raise('contest_own_entry');
    end if;
    if not exists (select 1 from auth.users u where u.id = _uid and u.email_confirmed_at is not null) then
      perform public.contest_raise('email_not_confirmed');
    end if;
    select * into _p from public.profiles where id = _uid;
    if _p.contests_banned_until is not null and _p.contests_banned_until > now() then
      perform public.contest_raise('contest_banned');
    end if;
    if exists (select 1 from auth.users u where u.id = _uid
               and u.created_at > now() - make_interval(days => _c.min_voter_account_age_days)) then
      perform public.contest_raise('contest_account_too_new');
    end if;
    if _c.max_likes_per_user > 0 and (
        select count(*) from public.contest_votes v
        where v.contest_id = _c.id and v.user_id = _uid and not v.is_annulled) >= _c.max_likes_per_user then
      perform public.contest_raise('contest_like_limit');
    end if;
    if (select count(*) from public.contest_votes v
        where v.user_id = _uid and v.created_at > now() - interval '1 minute') >= 20 then
      perform public.contest_raise('contest_rate_limited');
    end if;
    insert into public.contest_votes (contest_id, entry_id, user_id) values (_c.id, _e.id, _uid);
    _liked := true;
  end if;

  select likes_count into _count from public.contest_entries where id = _e.id;
  return jsonb_build_object(
    'liked', _liked,
    'likes_count', case when public.contest_counts_public(_c) or public.is_admin() then _count end
  );
end
$$;

-- Comments: while the contest accepts entries, votes, is judged or finished.
create or replace function public.add_contest_comment(p_entry_id uuid, p_text text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _e public.contest_entries%rowtype;
  _c public.contests%rowtype;
  _p public.profiles%rowtype;
  _text text := btrim(coalesce(p_text, ''));
  _id uuid;
begin
  select * into _e from public.contest_entries where id = p_entry_id;
  if not found or _e.status <> 'approved' or not public.contest_is_visible(_e.contest_id) then
    perform public.contest_raise('contest_entry_not_found');
  end if;
  select * into _c from public.contests where id = _e.contest_id;
  if not _c.comments_enabled or _c.status not in ('accepting', 'voting', 'judging', 'finished') then
    perform public.contest_raise('contest_comments_disabled');
  end if;
  if not exists (select 1 from auth.users u where u.id = _uid and u.email_confirmed_at is not null) then
    perform public.contest_raise('email_not_confirmed');
  end if;
  select * into _p from public.profiles where id = _uid;
  if _p.contests_banned_until is not null and _p.contests_banned_until > now() then
    perform public.contest_raise('contest_banned');
  end if;
  if char_length(_text) < 1 or char_length(_text) > 1000 then
    perform public.contest_raise('contest_invalid_text');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('contest-comment:' || _uid, 0));
  if exists (select 1 from public.contest_comments c
             where c.user_id = _uid and c.created_at > now() - interval '10 seconds')
    or (select count(*) from public.contest_comments c
        where c.user_id = _uid and c.created_at > now() - interval '1 hour') >= 10 then
    perform public.contest_raise('contest_rate_limited');
  end if;
  insert into public.contest_comments (contest_id, entry_id, user_id, text, status)
  values (_c.id, _e.id, _uid, _text, case when _c.premoderate_comments then 'pending' else 'published' end)
  returning id into _id;
  return _id;
end
$$;

-- The author edits a comment within 15 minutes; under premoderation it is checked again.
create or replace function public.edit_contest_comment(p_comment_id uuid, p_text text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _m public.contest_comments%rowtype;
  _c public.contests%rowtype;
  _text text := btrim(coalesce(p_text, ''));
begin
  select * into _m from public.contest_comments where id = p_comment_id and user_id = _uid for update;
  if not found then
    perform public.contest_raise('contest_comment_not_found');
  end if;
  if now() - _m.created_at > interval '15 minutes' then
    perform public.contest_raise('contest_comment_edit_too_late');
  end if;
  if char_length(_text) < 1 or char_length(_text) > 1000 then
    perform public.contest_raise('contest_invalid_text');
  end if;
  select * into _c from public.contests where id = _m.contest_id;
  update public.contest_comments set
    text = _text,
    edited_at = now(),
    status = case when _c.premoderate_comments and _m.status = 'published' then 'pending' else _m.status end
  where id = _m.id;
end
$$;

-- The author or an admin removes a comment.
create or replace function public.delete_contest_comment(p_comment_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _m public.contest_comments%rowtype;
begin
  select * into _m from public.contest_comments where id = p_comment_id;
  if not found or (_m.user_id <> _uid and not public.is_admin()) then
    perform public.contest_raise('contest_comment_not_found');
  end if;
  delete from public.contest_comments where id = _m.id;
  if _m.user_id <> _uid then
    perform public.log_admin_action('contest.comment_delete', 'contest_comment', _m.id, to_jsonb(_m), null);
  end if;
end
$$;

-- A complaint about an entry or a comment; one per person and target.
create or replace function public.report_contest_content(
  p_target_type text,
  p_target_id uuid,
  p_reason text,
  p_comment text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _contest uuid;
  _comment text := nullif(btrim(coalesce(p_comment, '')), '');
  _id uuid;
begin
  if p_target_type = 'entry' then
    select e.contest_id into _contest from public.contest_entries e
    where e.id = p_target_id and e.status = 'approved' and public.contest_is_visible(e.contest_id);
  elsif p_target_type = 'comment' then
    select m.contest_id into _contest from public.contest_comments m
    where m.id = p_target_id and m.status = 'published' and public.contest_is_visible(m.contest_id);
  else
    perform public.contest_raise('contest_report_invalid');
  end if;
  if _contest is null then
    perform public.contest_raise(case when p_target_type = 'entry' then 'contest_entry_not_found'
                                       else 'contest_comment_not_found' end);
  end if;
  if coalesce(p_reason, '') not in ('spam', 'offensive', 'stolen_photo', 'fake_votes', 'other')
    or (p_reason = 'other' and _comment is null) then
    perform public.contest_raise('contest_report_invalid');
  end if;
  if char_length(coalesce(_comment, '')) > 1000 then
    perform public.contest_raise('contest_invalid_text');
  end if;
  begin
    insert into public.contest_reports (target_type, target_id, contest_id, reporter_id, reason, comment)
    values (p_target_type, p_target_id, _contest, _uid, p_reason, _comment)
    returning id into _id;
  exception when unique_violation then
    perform public.contest_raise('contest_report_duplicate');
  end;
  return _id;
end
$$;

revoke all on function public.set_instagram_handle(text) from public, anon;
revoke all on function public.submit_contest_entry(uuid, text, integer, integer, text, text, uuid, text, boolean, boolean, boolean) from public, anon;
revoke all on function public.update_contest_entry(uuid, text, text, uuid, text) from public, anon;
revoke all on function public.withdraw_contest_entry(uuid) from public, anon;
revoke all on function public.toggle_contest_like(uuid) from public, anon;
revoke all on function public.add_contest_comment(uuid, text) from public, anon;
revoke all on function public.edit_contest_comment(uuid, text) from public, anon;
revoke all on function public.delete_contest_comment(uuid) from public, anon;
revoke all on function public.report_contest_content(text, uuid, text, text) from public, anon;
grant execute on function public.set_instagram_handle(text) to authenticated;
grant execute on function public.submit_contest_entry(uuid, text, integer, integer, text, text, uuid, text, boolean, boolean, boolean) to authenticated;
grant execute on function public.update_contest_entry(uuid, text, text, uuid, text) to authenticated;
grant execute on function public.withdraw_contest_entry(uuid) to authenticated;
grant execute on function public.toggle_contest_like(uuid) to authenticated;
grant execute on function public.add_contest_comment(uuid, text) to authenticated;
grant execute on function public.edit_contest_comment(uuid, text) to authenticated;
grant execute on function public.delete_contest_comment(uuid) to authenticated;
grant execute on function public.report_contest_content(text, uuid, text, text) to authenticated;

-- ============ reading ============

-- Contest texts in a language, field by field: the translation, else the original.
create or replace function public.contest_texts(_c public.contests, _lang text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'title', coalesce(nullif(btrim(t.title), ''), _c.title),
    'short_description', coalesce(nullif(btrim(t.short_description), ''), _c.short_description),
    'rules', coalesce(nullif(btrim(t.rules), ''), _c.rules),
    'prizes', coalesce(nullif(btrim(t.prizes), ''), _c.prizes),
    'is_translated', t.id is not null,
    'original_language', _c.original_language,
    'content_language', case when t.id is not null then public.i18n_lang(_lang) else _c.original_language end
  )
  from (select 1) one
  left join public.contest_translations t
    on t.contest_id = _c.id and t.lang = public.i18n_lang(_lang) and public.i18n_lang(_lang) <> _c.original_language
$$;

-- A contest card (lists, the banner).
create or replace function public.contest_card(_c public.contests, _lang text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', _c.id,
    'slug', _c.slug,
    'status', _c.status,
    'cover_url', _c.cover_url,
    'title', tx ->> 'title',
    'short_description', tx ->> 'short_description',
    'prizes_summary', nullif(btrim(split_part(coalesce(tx ->> 'prizes', ''), E'\n', 1)), ''),
    'is_translated', (tx ->> 'is_translated')::boolean,
    'announced_at', _c.announced_at,
    'entries_open_at', _c.entries_open_at,
    'entries_close_at', _c.entries_close_at,
    'voting_open_at', _c.voting_open_at,
    'voting_close_at', _c.voting_close_at,
    'results_due_at', _c.results_due_at,
    'results_published_at', _c.results_published_at,
    'entries_count', (select count(*) from public.contest_entries e
                      where e.contest_id = _c.id and e.status = 'approved'),
    'participants_count', (select count(distinct e.user_id) from public.contest_entries e
                           where e.contest_id = _c.id and e.status = 'approved'),
    'is_demo', _c.is_demo
  )
  from (select public.contest_texts(_c, _lang) as tx) x
$$;

-- An entry as everyone sees it. Counters (and the score) are null while the
-- contest hides them, except for admins and the entry's owner; places, the
-- audience award and the jury score appear once results are published.
create or replace function public.contest_entry_json(_e public.contest_entries, _c public.contests, _lang text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', _e.id,
    'contest_id', _e.contest_id,
    'photo_path', _e.photo_path,
    'photo_url', _e.photo_url,
    'photo_width', _e.photo_width,
    'photo_height', _e.photo_height,
    'title', _e.title,
    'story', _e.story,
    'location', case when l.id is not null then jsonb_build_object(
      'id', l.id,
      'name', public.i18n_ref_name(l.name_ru, l.name_en, l.names, _lang),
      'region_name', public.i18n_ref_name(r.name_ru, r.name_en, r.names, _lang)) end,
    'instagram_post_url', _e.instagram_post_url,
    'instagram_handle', _e.instagram_handle_snapshot,
    'author', jsonb_build_object('id', p.id, 'name', p.name, 'avatar_url', p.avatar_url),
    'status', _e.status,
    'rejection_reason', case when v.see_own then _e.rejection_reason end,
    'is_pinned', _e.is_pinned,
    'likes_count', case when v.see_counts then _e.likes_count end,
    'counted_comments_count', case when v.see_counts then _e.counted_comments_count end,
    'score', case when v.see_counts then _e.score end,
    'jury_score', case when v.see_results then _e.jury_score end,
    'place', case when v.see_results then _e.place end,
    'is_audience_award', case when v.see_results then _e.is_audience_award else false end,
    'liked_by_me', exists (select 1 from public.contest_votes cv where cv.entry_id = _e.id and cv.user_id = auth.uid()),
    'is_mine', _e.user_id is not distinct from auth.uid(),
    'created_at', _e.created_at,
    'approved_at', _e.approved_at
  )
  from (select
          public.is_admin() or _e.user_id is not distinct from auth.uid() as see_own,
          public.contest_counts_public(_c) or public.is_admin() or _e.user_id is not distinct from auth.uid() as see_counts,
          _c.results_published_at is not null or public.is_admin() as see_results) v
  left join public.profiles p on p.id = _e.user_id
  left join public.locations l on l.id = _e.location_id
  left join public.regions r on r.id = l.region_id
$$;

-- The gallery order of a contest's approved entries (1 = first), the same
-- for a page and for prev/next. Published results put places first; then
-- pinned; then the sort: random (stable for the seed), popular, new.
-- "popular" while counts are hidden (not for admins) falls back to "new".
create or replace function public.contest_entry_order(_c public.contests, _sort text, _seed integer)
returns table (entry_id uuid, pos bigint)
language sql
stable
security definer
set search_path = public
as $$
  select e.id, row_number() over (order by
      case when _c.results_published_at is not null then coalesce(e.place, 2147483647) end,
      e.is_pinned desc,
      case when _sort = 'random' then md5(e.id::text || coalesce(_seed, 0)::text) end,
      case when _sort = 'popular' and (public.contest_counts_public(_c) or public.is_admin())
        then e.likes_count end desc nulls last,
      case when _sort = 'popular' and (public.contest_counts_public(_c) or public.is_admin())
        then e.created_at end asc,
      coalesce(e.approved_at, e.created_at) desc,
      e.id)
  from public.contest_entries e
  where e.contest_id = _c.id and e.status = 'approved'
$$;

-- Contest cards: 'active' (accepting, voting, judging), 'upcoming' (announced), 'finished'.
create or replace function public.get_contests(p_lang text default 'ru', p_filter text default 'active')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(public.contest_card(c, p_lang) order by
      case when p_filter = 'finished' then c.results_published_at end desc nulls last,
      case when p_filter = 'upcoming' then c.entries_open_at end asc nulls last,
      case when c.status = 'voting' or (c.status = 'accepting' and now() >= c.voting_open_at) then 0
           when c.status = 'accepting' then 1 else 2 end,
      coalesce(c.voting_close_at, c.entries_close_at) asc nulls last,
      c.created_at desc), '[]'::jsonb)
  from public.contests c
  where case coalesce(p_filter, 'active')
      when 'active' then c.status in ('accepting', 'voting', 'judging')
      when 'upcoming' then c.status = 'announced'
      when 'finished' then c.status = 'finished'
      else false end
$$;

-- The contest to advertise now: voting first (closing soonest), then accepting.
create or replace function public.get_active_contest_banner(p_lang text default 'ru')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select public.contest_card(c, p_lang)
  from public.contests c
  where c.status in ('accepting', 'voting')
  order by public.contest_voting_open(c) desc,
    case when public.contest_voting_open(c) then c.voting_close_at else c.entries_close_at end asc nulls last,
    c.created_at desc
  limit 1
$$;

-- Everything for the contest page, null when there is no such (visible) contest.
-- "me": what the signed-in user can do.
create or replace function public.get_contest_page(p_slug text, p_lang text default 'ru')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _c public.contests%rowtype;
  _uid uuid := auth.uid();
  _p public.profiles%rowtype;
  _tx jsonb;
  _me jsonb;
  _reason text;
  _used integer;
begin
  select * into _c from public.contests where slug = p_slug;
  if not found or (_c.status = 'draft' and not public.is_admin()) then
    return null;
  end if;
  _tx := public.contest_texts(_c, p_lang);

  if _uid is null then
    _me := jsonb_build_object('signed_in', false, 'can_submit', false, 'submit_reason', 'auth_required',
      'entries', '[]'::jsonb, 'likes_left', null, 'has_instagram', false, 'instagram_handle', null,
      'banned_until', null);
  else
    select * into _p from public.profiles where id = _uid;
    _reason := public.contest_submit_block_reason(_c, _uid);
    select count(*) into _used from public.contest_votes v
    where v.contest_id = _c.id and v.user_id = _uid and not v.is_annulled;
    _me := jsonb_build_object(
      'signed_in', true,
      'can_submit', _reason is null,
      'submit_reason', _reason,
      'entries', coalesce((
        select jsonb_agg(public.contest_entry_json(e, _c, p_lang) order by e.created_at)
        from public.contest_entries e where e.contest_id = _c.id and e.user_id = _uid), '[]'::jsonb),
      'likes_left', case when _c.max_likes_per_user > 0 then greatest(_c.max_likes_per_user - _used, 0) end,
      'has_instagram', _p.instagram_handle is not null,
      'instagram_handle', _p.instagram_handle,
      'banned_until', case when _p.contests_banned_until > now() then _p.contests_banned_until end
    );
  end if;

  return jsonb_build_object(
    'lang', public.i18n_lang(p_lang),
    'contest', public.contest_card(_c, p_lang) || jsonb_build_object(
      'rules', _tx ->> 'rules',
      'prizes', _tx ->> 'prizes',
      'original_language', _c.original_language,
      'content_language', _tx ->> 'content_language',
      'require_instagram_handle', _c.require_instagram_handle,
      'require_instagram_post', _c.require_instagram_post,
      'max_entries_per_user', _c.max_entries_per_user,
      'min_photo_width', _c.min_photo_width,
      'require_adult', _c.require_adult,
      'premoderate_entries', _c.premoderate_entries,
      'min_voter_account_age_days', _c.min_voter_account_age_days,
      'max_likes_per_user', _c.max_likes_per_user,
      'show_counts_during_voting', _c.show_counts_during_voting,
      'like_weight', _c.like_weight,
      'comment_weight', _c.comment_weight,
      'min_comment_length', _c.min_comment_length,
      'jury_weight', _c.jury_weight,
      'winner_mode', _c.winner_mode,
      'prize_places', _c.prize_places,
      'audience_award', _c.audience_award,
      'comments_enabled', _c.comments_enabled,
      'premoderate_comments', _c.premoderate_comments,
      'entries_open', public.contest_entries_open(_c),
      'voting_open', public.contest_voting_open(_c),
      'counts_visible', public.contest_counts_public(_c)),
    'winners', case when _c.results_published_at is not null then coalesce((
      select jsonb_agg(public.contest_entry_json(e, _c, p_lang) order by e.place nulls last, e.is_audience_award desc)
      from public.contest_entries e
      where e.contest_id = _c.id and e.status = 'approved' and (e.place is not null or e.is_audience_award)), '[]'::jsonb)
      end,
    'me', _me
  );
end
$$;

-- A page of approved entries: { total, entries: [...] }.
create or replace function public.get_contest_entries(
  p_contest_id uuid,
  p_sort text default 'random',
  p_seed integer default 0,
  p_limit integer default 24,
  p_offset integer default 0,
  p_lang text default 'ru'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _c public.contests%rowtype;
begin
  select * into _c from public.contests where id = p_contest_id;
  if not found or (_c.status = 'draft' and not public.is_admin()) then
    return null;
  end if;
  return jsonb_build_object(
    'total', (select count(*) from public.contest_entries e where e.contest_id = _c.id and e.status = 'approved'),
    'entries', coalesce((
      select jsonb_agg(public.contest_entry_json(e, _c, p_lang) order by o.pos)
      from (
        select entry_id, pos from public.contest_entry_order(_c, p_sort, p_seed)
        order by pos
        limit least(greatest(coalesce(p_limit, 24), 1), 100) offset greatest(coalesce(p_offset, 0), 0)
      ) o
      join public.contest_entries e on e.id = o.entry_id), '[]'::jsonb)
  );
end
$$;

-- One entry with its contest and the neighbours in the same order; null
-- when it cannot be seen (others' entries are seen once approved).
create or replace function public.get_contest_entry(
  p_entry_id uuid,
  p_lang text default 'ru',
  p_sort text default 'new',
  p_seed integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _e public.contest_entries%rowtype;
  _c public.contests%rowtype;
  _prev uuid;
  _next uuid;
begin
  select * into _e from public.contest_entries where id = p_entry_id;
  if not found then
    return null;
  end if;
  select * into _c from public.contests where id = _e.contest_id;
  if not ((_e.status = 'approved' and (_c.status <> 'draft' or public.is_admin()))
          or _e.user_id is not distinct from auth.uid() or public.is_admin()) then
    return null;
  end if;
  select o.prev, o.next into _prev, _next
  from (
    select entry_id, lag(entry_id) over (order by pos) as prev, lead(entry_id) over (order by pos) as next
    from public.contest_entry_order(_c, p_sort, p_seed)
  ) o
  where o.entry_id = _e.id;
  return jsonb_build_object(
    'entry', public.contest_entry_json(_e, _c, p_lang),
    'contest', public.contest_card(_c, p_lang) || jsonb_build_object(
      'voting_open', public.contest_voting_open(_c),
      'comments_enabled', _c.comments_enabled,
      'counts_visible', public.contest_counts_public(_c)),
    'prev_id', _prev,
    'next_id', _next
  );
end
$$;

-- Comments of an entry, oldest first: published ones, plus the reader's own
-- pending ones (admins see all). { total, comments: [...] }.
create or replace function public.get_entry_comments(
  p_entry_id uuid,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with e as (
    select e.* from public.contest_entries e
    join public.contests c on c.id = e.contest_id
    where e.id = p_entry_id
      and ((e.status = 'approved' and (c.status <> 'draft' or public.is_admin()))
           or e.user_id is not distinct from auth.uid() or public.is_admin())
  ),
  m as (
    select m.* from public.contest_comments m, e
    where m.entry_id = e.id
      and (m.status = 'published' or m.user_id is not distinct from auth.uid() or public.is_admin())
  )
  select case when not exists (select 1 from e) then null else jsonb_build_object(
    'total', (select count(*) from m),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id,
        'text', x.text,
        'status', x.status,
        'created_at', x.created_at,
        'edited_at', x.edited_at,
        'author', jsonb_build_object('id', p.id, 'name', p.name, 'avatar_url', p.avatar_url),
        'is_mine', x.user_id is not distinct from auth.uid(),
        'can_edit', x.user_id is not distinct from auth.uid() and now() - x.created_at <= interval '15 minutes'
      ) order by x.created_at, x.id)
      from (select * from m order by created_at, id
            limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) x
      left join public.profiles p on p.id = x.user_id), '[]'::jsonb)
  ) end
$$;

-- The signed-in user's entries in every contest, newest first (cabinet).
create or replace function public.get_my_contest_entries(p_lang text default 'ru')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(
      public.contest_entry_json(e, c, p_lang) || jsonb_build_object(
        'contest', jsonb_build_object(
          'id', c.id, 'slug', c.slug, 'status', c.status,
          'title', public.contest_texts(c, p_lang) ->> 'title',
          'voting_close_at', c.voting_close_at,
          'results_published_at', c.results_published_at))
      order by e.created_at desc), '[]'::jsonb)
  from public.contest_entries e
  join public.contests c on c.id = e.contest_id
  where e.user_id = auth.uid()
$$;

revoke all on function public.contest_texts(public.contests, text) from public, anon, authenticated;
revoke all on function public.contest_card(public.contests, text) from public, anon, authenticated;
revoke all on function public.contest_entry_json(public.contest_entries, public.contests, text) from public, anon, authenticated;
revoke all on function public.contest_entry_order(public.contests, text, integer) from public, anon, authenticated;
grant execute on function public.get_contests(text, text) to anon, authenticated;
grant execute on function public.get_active_contest_banner(text) to anon, authenticated;
grant execute on function public.get_contest_page(text, text) to anon, authenticated;
grant execute on function public.get_contest_entries(uuid, text, integer, integer, integer, text) to anon, authenticated;
grant execute on function public.get_contest_entry(uuid, text, text, integer) to anon, authenticated;
grant execute on function public.get_entry_comments(uuid, integer, integer) to anon, authenticated;
revoke all on function public.get_my_contest_entries(text) from public, anon;
grant execute on function public.get_my_contest_entries(text) to authenticated;

-- ============ admin ============
-- Admins only (assert_admin), every change written to admin_audit_log.

-- Create (no "id") or update a contest. Keys not sent keep their value.
-- Not set here: status (admin_set_contest_status), results, created_by, is_demo.
--   p_data = { slug, title, short_description, rules, prizes, cover_url, original_language,
--              announced_at, entries_open_at, entries_close_at, voting_open_at, voting_close_at,
--              results_due_at, <settings…>,
--              translations: { "en": { title, short_description, rules, prizes } } }
-- A translation with an empty title is removed.
create or replace function public.admin_upsert_contest(p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.contests%rowtype;
  _r public.contests%rowtype;
  _id uuid;
  _lang text;
  _t jsonb;
  _constraint text;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    perform public.contest_raise('contest_invalid_data');
  end if;

  if p_data ? 'id' and nullif(p_data ->> 'id', '') is not null then
    begin
      _id := (p_data ->> 'id')::uuid;
    exception when others then
      perform public.contest_raise('contest_not_found');
    end;
    select * into _old from public.contests where id = _id for update;
    if not found then
      perform public.contest_raise('contest_not_found');
    end if;
  end if;

  begin
    _r := jsonb_populate_record(_old,
      p_data - 'id' - 'status' - 'created_by' - 'created_at' - 'updated_at'
        - 'results_published_at' - 'is_demo' - 'translations');
  exception when invalid_datetime_format or datetime_field_overflow then
    perform public.contest_raise('contest_invalid_dates');
  when others then
    perform public.contest_raise('contest_invalid_data');
  end;
  _r.slug := lower(btrim(coalesce(_r.slug, '')));
  _r.title := btrim(coalesce(_r.title, ''));
  _r.short_description := nullif(btrim(coalesce(_r.short_description, '')), '');
  _r.rules := nullif(btrim(coalesce(_r.rules, '')), '');
  _r.prizes := nullif(btrim(coalesce(_r.prizes, '')), '');
  _r.cover_url := nullif(btrim(coalesce(_r.cover_url, '')), '');
  if _r.slug !~ '^[a-z0-9][a-z0-9-]{1,79}$' or char_length(_r.title) not between 3 and 120 then
    perform public.contest_raise('contest_invalid_data');
  end if;
  if _r.cover_url is not null and _r.cover_url !~ '^(https?://|/)' then
    perform public.contest_raise('contest_invalid_data');
  end if;
  if _old.id is not null and _old.status not in ('draft', 'cancelled')
    and (_r.entries_open_at is null or _r.entries_close_at is null
         or _r.voting_open_at is null or _r.voting_close_at is null) then
    perform public.contest_raise('contest_invalid_dates');
  end if;

  begin
    if _old.id is null then
      insert into public.contests (slug, title, created_by) values (_r.slug, _r.title, _uid)
      returning id into _id;
    end if;
    update public.contests set
      slug = _r.slug, title = _r.title, short_description = _r.short_description, rules = _r.rules,
      prizes = _r.prizes, cover_url = _r.cover_url, original_language = coalesce(_r.original_language, 'ru'),
      announced_at = _r.announced_at, entries_open_at = _r.entries_open_at,
      entries_close_at = _r.entries_close_at, voting_open_at = _r.voting_open_at,
      voting_close_at = _r.voting_close_at, results_due_at = _r.results_due_at,
      require_instagram_handle = coalesce(_r.require_instagram_handle, true),
      require_instagram_post = coalesce(_r.require_instagram_post, false),
      max_entries_per_user = coalesce(_r.max_entries_per_user, 1),
      min_photo_width = coalesce(_r.min_photo_width, 1600),
      require_adult = coalesce(_r.require_adult, true),
      premoderate_entries = coalesce(_r.premoderate_entries, true),
      min_voter_account_age_days = coalesce(_r.min_voter_account_age_days, 3),
      max_likes_per_user = coalesce(_r.max_likes_per_user, 0),
      show_counts_during_voting = coalesce(_r.show_counts_during_voting, true),
      like_weight = coalesce(_r.like_weight, 1),
      comment_weight = coalesce(_r.comment_weight, 0),
      min_comment_length = coalesce(_r.min_comment_length, 20),
      jury_weight = coalesce(_r.jury_weight, 0),
      winner_mode = coalesce(_r.winner_mode, 'score'),
      prize_places = coalesce(_r.prize_places, 3),
      audience_award = coalesce(_r.audience_award, false),
      comments_enabled = coalesce(_r.comments_enabled, true),
      premoderate_comments = coalesce(_r.premoderate_comments, false)
    where id = _id;
  exception
    when unique_violation then
      perform public.contest_raise('contest_slug_taken');
    when check_violation then
      get stacked diagnostics _constraint = constraint_name;
      if _constraint in ('contests_entries_window', 'contests_voting_window', 'contests_voting_after_entries') then
        perform public.contest_raise('contest_invalid_dates');
      end if;
      perform public.contest_raise('contest_invalid_data');
  end;

  -- Translations.
  if jsonb_typeof(p_data -> 'translations') = 'object' then
    for _lang, _t in select key, value from jsonb_each(p_data -> 'translations') loop
      if _lang not in ('ru', 'en', 'ky') or _lang = coalesce(_r.original_language, 'ru')
        or jsonb_typeof(_t) <> 'object' then
        perform public.contest_raise('contest_invalid_data');
      end if;
      if nullif(btrim(coalesce(_t ->> 'title', '')), '') is null then
        delete from public.contest_translations where contest_id = _id and lang = _lang;
      else
        begin
          insert into public.contest_translations as ct (contest_id, lang, title, short_description, rules, prizes)
          values (_id, _lang, btrim(_t ->> 'title'),
            nullif(btrim(coalesce(_t ->> 'short_description', '')), ''),
            nullif(btrim(coalesce(_t ->> 'rules', '')), ''),
            nullif(btrim(coalesce(_t ->> 'prizes', '')), ''))
          on conflict (contest_id, lang) do update set
            title = excluded.title, short_description = excluded.short_description,
            rules = excluded.rules, prizes = excluded.prizes, is_demo = false;
        exception when check_violation then
          perform public.contest_raise('contest_invalid_data');
        end;
      end if;
    end loop;
  end if;

  perform public.log_admin_action(case when _old.id is null then 'contest.create' else 'contest.update' end,
    'contest', _id, case when _old.id is null then null else to_jsonb(_old) end,
    (select to_jsonb(c) from public.contests c where c.id = _id)
      || jsonb_build_object('translations', coalesce(p_data -> 'translations', 'null'::jsonb)));
  return _id;
end
$$;

-- Status by hand: draft, announced, accepting, voting, judging, cancelled
-- ("finished" only through admin_publish_results). Cancelling needs a reason.
create or replace function public.admin_set_contest_status(p_contest_id uuid, p_status text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _c public.contests%rowtype;
  _reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into _c from public.contests where id = p_contest_id for update;
  if not found then
    perform public.contest_raise('contest_not_found');
  end if;
  if coalesce(p_status, '') not in ('draft', 'announced', 'accepting', 'voting', 'judging', 'cancelled')
    or _c.status = 'finished' or p_status = _c.status then
    perform public.contest_raise('contest_invalid_status');
  end if;
  if p_status in ('announced', 'accepting', 'voting', 'judging')
    and (_c.entries_open_at is null or _c.entries_close_at is null
         or _c.voting_open_at is null or _c.voting_close_at is null) then
    perform public.contest_raise('contest_invalid_dates');
  end if;
  if p_status = 'cancelled' and _reason is null then
    perform public.contest_raise('contest_reason_required');
  end if;
  update public.contests set
    status = p_status,
    announced_at = case when p_status <> 'draft' then coalesce(announced_at, now()) else announced_at end
  where id = _c.id;
  perform public.log_admin_action('contest.status', 'contest', _c.id,
    jsonb_build_object('status', _c.status),
    jsonb_build_object('status', p_status, 'reason', _reason));
end
$$;

-- approve | reject | disqualify | restore | pin | unpin. reject and disqualify need a reason.
create or replace function public.admin_moderate_entry(p_entry_id uuid, p_action text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _e public.contest_entries%rowtype;
  _reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into _e from public.contest_entries where id = p_entry_id for update;
  if not found then
    perform public.contest_raise('contest_entry_not_found');
  end if;
  if p_action in ('reject', 'disqualify') and _reason is null then
    perform public.contest_raise('contest_reason_required');
  end if;
  case p_action
    when 'approve' then
      if _e.status not in ('pending', 'rejected') then perform public.contest_raise('contest_invalid_action'); end if;
      update public.contest_entries set status = 'approved', rejection_reason = null,
        approved_at = coalesce(approved_at, now()) where id = _e.id;
    when 'reject' then
      if _e.status <> 'pending' then perform public.contest_raise('contest_invalid_action'); end if;
      update public.contest_entries set status = 'rejected', rejection_reason = _reason where id = _e.id;
    when 'disqualify' then
      if _e.status not in ('pending', 'approved') then perform public.contest_raise('contest_invalid_action'); end if;
      update public.contest_entries set status = 'disqualified', rejection_reason = _reason,
        is_pinned = false, place = null, is_audience_award = false where id = _e.id;
    when 'restore' then
      if _e.status not in ('rejected', 'disqualified') then perform public.contest_raise('contest_invalid_action'); end if;
      update public.contest_entries set status = 'approved', rejection_reason = null,
        approved_at = coalesce(approved_at, now()) where id = _e.id;
    when 'pin' then
      if _e.status <> 'approved' then perform public.contest_raise('contest_invalid_action'); end if;
      update public.contest_entries set is_pinned = true where id = _e.id;
    when 'unpin' then
      update public.contest_entries set is_pinned = false where id = _e.id;
    else
      perform public.contest_raise('contest_invalid_action');
  end case;
  perform public.log_admin_action('contest.entry_' || p_action, 'contest_entry', _e.id,
    jsonb_build_object('status', _e.status, 'is_pinned', _e.is_pinned),
    jsonb_build_object('status', (select status from public.contest_entries where id = _e.id),
                       'is_pinned', (select is_pinned from public.contest_entries where id = _e.id),
                       'reason', _reason));
end
$$;

-- approve (pending → published) | hide | restore (hidden → published) | delete.
create or replace function public.admin_moderate_comment(p_comment_id uuid, p_action text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _m public.contest_comments%rowtype;
begin
  select * into _m from public.contest_comments where id = p_comment_id for update;
  if not found then
    perform public.contest_raise('contest_comment_not_found');
  end if;
  case p_action
    when 'approve' then
      if _m.status <> 'pending' then perform public.contest_raise('contest_invalid_action'); end if;
      update public.contest_comments set status = 'published' where id = _m.id;
    when 'hide' then
      if _m.status = 'hidden' then perform public.contest_raise('contest_invalid_action'); end if;
      update public.contest_comments set status = 'hidden' where id = _m.id;
    when 'restore' then
      if _m.status <> 'hidden' then perform public.contest_raise('contest_invalid_action'); end if;
      update public.contest_comments set status = 'published' where id = _m.id;
    when 'delete' then
      delete from public.contest_comments where id = _m.id;
    else
      perform public.contest_raise('contest_invalid_action');
  end case;
  perform public.log_admin_action('contest.comment_' || p_action, 'contest_comment', _m.id,
    to_jsonb(_m), (select to_jsonb(c) from public.contest_comments c where c.id = _m.id));
end
$$;

create or replace function public.admin_resolve_report(p_report_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _r public.contest_reports%rowtype;
begin
  select * into _r from public.contest_reports where id = p_report_id for update;
  if not found then
    perform public.contest_raise('contest_report_not_found');
  end if;
  if _r.status = 'resolved' then
    perform public.contest_raise('contest_invalid_action');
  end if;
  update public.contest_reports set status = 'resolved', resolved_by = _uid, resolved_at = now() where id = _r.id;
  perform public.log_admin_action('contest.report_resolve', 'contest_report', _r.id,
    jsonb_build_object('status', _r.status), jsonb_build_object('status', 'resolved'));
end
$$;

-- Annul (or restore) the likes of a voter and/or for an entry in a contest.
-- At least one of p_user_id, p_entry_id. Returns how many likes changed.
create or replace function public.admin_annul_votes(
  p_contest_id uuid, p_user_id uuid default null, p_entry_id uuid default null, p_reason text default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _reason text := nullif(btrim(coalesce(p_reason, '')), '');
  _n integer;
begin
  if not exists (select 1 from public.contests where id = p_contest_id) then
    perform public.contest_raise('contest_not_found');
  end if;
  if p_user_id is null and p_entry_id is null then
    perform public.contest_raise('contest_invalid_action');
  end if;
  if _reason is null then
    perform public.contest_raise('contest_reason_required');
  end if;
  update public.contest_votes v set is_annulled = true, annulled_reason = _reason, annulled_by = _uid
  where v.contest_id = p_contest_id and not v.is_annulled
    and (p_user_id is null or v.user_id = p_user_id)
    and (p_entry_id is null or v.entry_id = p_entry_id);
  get diagnostics _n = row_count;
  perform public.log_admin_action('contest.votes_annul', 'contest', p_contest_id, null,
    jsonb_build_object('user_id', p_user_id, 'entry_id', p_entry_id, 'reason', _reason, 'count', _n));
  return _n;
end
$$;

create or replace function public.admin_restore_votes(
  p_contest_id uuid, p_user_id uuid default null, p_entry_id uuid default null, p_reason text default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _n integer;
begin
  if not exists (select 1 from public.contests where id = p_contest_id) then
    perform public.contest_raise('contest_not_found');
  end if;
  if p_user_id is null and p_entry_id is null then
    perform public.contest_raise('contest_invalid_action');
  end if;
  update public.contest_votes v set is_annulled = false, annulled_reason = null, annulled_by = null
  where v.contest_id = p_contest_id and v.is_annulled
    and (p_user_id is null or v.user_id = p_user_id)
    and (p_entry_id is null or v.entry_id = p_entry_id);
  get diagnostics _n = row_count;
  perform public.log_admin_action('contest.votes_restore', 'contest', p_contest_id, null,
    jsonb_build_object('user_id', p_user_id, 'entry_id', p_entry_id,
                       'reason', nullif(btrim(coalesce(p_reason, '')), ''), 'count', _n));
  return _n;
end
$$;

-- Jury score 0–10; null clears it.
create or replace function public.admin_set_jury_score(p_entry_id uuid, p_score numeric)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _e public.contest_entries%rowtype;
begin
  select * into _e from public.contest_entries where id = p_entry_id for update;
  if not found then
    perform public.contest_raise('contest_entry_not_found');
  end if;
  if p_score is not null and (p_score < 0 or p_score > 10) then
    perform public.contest_raise('contest_invalid_score');
  end if;
  update public.contest_entries set jury_score = p_score where id = _e.id;
  perform public.log_admin_action('contest.jury_score', 'contest_entry', _e.id,
    jsonb_build_object('jury_score', _e.jury_score), jsonb_build_object('jury_score', p_score));
end
$$;

create or replace function public.admin_recalculate_contest(p_contest_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
begin
  if not exists (select 1 from public.contests where id = p_contest_id) then
    perform public.contest_raise('contest_not_found');
  end if;
  perform public.contest_recalculate(p_contest_id);
  perform public.log_admin_action('contest.recalculate', 'contest', p_contest_id, null, null);
end
$$;

-- The results as they would be published: places set by hand (admin_set_places)
-- when there are any — the only way for winner_mode "manual" — else the top
-- prize_places of the ranking (score, or jury for "jury"); the audience award:
-- the one set by hand, else the most likes among entries without a place.
create or replace function public.contest_compute_results(_c public.contests)
returns table (entry_id uuid, place integer, is_audience_award boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _manual boolean;
begin
  _manual := exists (select 1 from public.contest_entries e
                     where e.contest_id = _c.id and e.status = 'approved' and e.place is not null);
  if not _manual and _c.winner_mode = 'manual' then
    perform public.contest_raise('contest_places_required');
  end if;
  return query
  with placed as (
    select e.id, e.place from public.contest_entries e
    where _manual and e.contest_id = _c.id and e.status = 'approved' and e.place is not null
    union all
    select r.entry_id, r.rank from public.contest_ranking(_c.id, _c.winner_mode) r
    where not _manual and r.rank <= _c.prize_places
  ),
  audience as (
    select e.id from public.contest_entries e
    where _c.audience_award and e.contest_id = _c.id and e.status = 'approved'
      and e.id not in (select id from placed)
    order by e.is_audience_award desc, e.likes_count desc, e.created_at asc, e.id
    limit 1
  )
  select p.id, p.place, false from placed p
  union all
  select a.id, null::integer, true from audience a;
end
$$;
revoke all on function public.contest_compute_results(public.contests) from public, anon, authenticated;

create or replace function public.contest_results_json(_c public.contests)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'winner_mode', _c.winner_mode,
    'manual', exists (select 1 from public.contest_entries e
                      where e.contest_id = _c.id and e.status = 'approved' and e.place is not null),
    'results', coalesce(jsonb_agg(jsonb_build_object(
        'entry_id', r.entry_id, 'place', r.place, 'is_audience_award', r.is_audience_award,
        'title', e.title, 'author_name', p.name, 'likes_count', e.likes_count,
        'counted_comments_count', e.counted_comments_count, 'jury_score', e.jury_score, 'score', e.score)
      order by r.place nulls last), '[]'::jsonb))
  from public.contest_compute_results(_c) r
  join public.contest_entries e on e.id = r.entry_id
  left join public.profiles p on p.id = e.user_id
$$;
revoke all on function public.contest_results_json(public.contests) from public, anon, authenticated;

create or replace function public.admin_preview_results(p_contest_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _c public.contests%rowtype;
begin
  perform public.assert_admin();
  select * into _c from public.contests where id = p_contest_id;
  if not found then
    perform public.contest_raise('contest_not_found');
  end if;
  return public.contest_results_json(_c);
end
$$;

-- Places by hand: p_places = [{ "entry_id": …, "place": 1 }, …] (an empty
-- list clears them: the ranking decides again), plus the audience award.
create or replace function public.admin_set_places(p_contest_id uuid, p_places jsonb, p_audience_entry_id uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _c public.contests%rowtype;
  _rows jsonb := coalesce(p_places, '[]'::jsonb);
  _x jsonb;
  _ids uuid[] := '{}';
  _places integer[] := '{}';
  _entry uuid;
  _place integer;
begin
  select * into _c from public.contests where id = p_contest_id for update;
  if not found then
    perform public.contest_raise('contest_not_found');
  end if;
  if _c.status <> 'judging' then
    perform public.contest_raise('contest_not_judging');
  end if;
  if jsonb_typeof(_rows) <> 'array' then
    perform public.contest_raise('contest_invalid_places');
  end if;
  for _x in select * from jsonb_array_elements(_rows) loop
    begin
      _entry := (_x ->> 'entry_id')::uuid;
      _place := (_x ->> 'place')::integer;
    exception when others then
      perform public.contest_raise('contest_invalid_places');
    end;
    if _entry is null or _place is null or _place < 1 or _place > _c.prize_places
      or _entry = any(_ids) or _place = any(_places)
      or not exists (select 1 from public.contest_entries e
                     where e.id = _entry and e.contest_id = _c.id and e.status = 'approved') then
      perform public.contest_raise('contest_invalid_places');
    end if;
    _ids := _ids || _entry;
    _places := _places || _place;
  end loop;
  if p_audience_entry_id is not null and (
      p_audience_entry_id = any(_ids)
      or not exists (select 1 from public.contest_entries e
                     where e.id = p_audience_entry_id and e.contest_id = _c.id and e.status = 'approved')) then
    perform public.contest_raise('contest_invalid_places');
  end if;

  update public.contest_entries e set
    place = (select (x ->> 'place')::integer from jsonb_array_elements(_rows) x where (x ->> 'entry_id')::uuid = e.id),
    is_audience_award = (e.id = p_audience_entry_id)
  where e.contest_id = _c.id;
  perform public.log_admin_action('contest.places', 'contest', _c.id, null,
    jsonb_build_object('places', _rows, 'audience_entry_id', p_audience_entry_id));
end
$$;

-- Publishes the winners: status judging → finished.
create or replace function public.admin_publish_results(p_contest_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _c public.contests%rowtype;
  _res jsonb;
begin
  select * into _c from public.contests where id = p_contest_id for update;
  if not found then
    perform public.contest_raise('contest_not_found');
  end if;
  if _c.status <> 'judging' then
    perform public.contest_raise('contest_not_judging');
  end if;
  perform public.contest_recalculate(_c.id);
  _res := public.contest_results_json(_c);

  update public.contest_entries e set
    place = r.place,
    is_audience_award = coalesce(r.is_audience_award, false)
  from (select e2.id, cr.place, cr.is_audience_award
        from public.contest_entries e2
        left join public.contest_compute_results(_c) cr on cr.entry_id = e2.id
        where e2.contest_id = _c.id) r
  where e.id = r.id and e.contest_id = _c.id;
  update public.contests set status = 'finished', results_published_at = now() where id = _c.id;
  perform public.log_admin_action('contest.publish_results', 'contest', _c.id,
    jsonb_build_object('status', _c.status), _res);
  return _res;
end
$$;

-- Closes contests to a person until p_until (null lifts the ban).
create or replace function public.admin_ban_from_contests(p_user_id uuid, p_until timestamptz, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old timestamptz;
  _reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select contests_banned_until into _old from public.profiles where id = p_user_id for update;
  if not found then
    perform public.contest_raise('user_not_found');
  end if;
  if p_until is not null and _reason is null then
    perform public.contest_raise('contest_reason_required');
  end if;
  update public.profiles set contests_banned_until = p_until where id = p_user_id;
  perform public.log_admin_action('user.contests_ban', 'user', p_user_id,
    jsonb_build_object('contests_banned_until', _old),
    jsonb_build_object('contests_banned_until', p_until, 'reason', _reason));
end
$$;

-- Rows for a CSV of a contest's entries (with emails: the export is logged).
create or replace function public.admin_contest_export(p_contest_id uuid)
returns table (
  entry_id uuid, status text, title text, author_id uuid, author_name text, email text,
  instagram_handle text, instagram_post_url text, photo text, location text, likes_count integer,
  counted_comments_count integer, jury_score numeric, score numeric, place integer,
  is_audience_award boolean, created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  if not exists (select 1 from public.contests where id = p_contest_id) then
    perform public.contest_raise('contest_not_found');
  end if;
  perform public.log_admin_action('contest.export', 'contest', p_contest_id, null, null);
  return query
  select e.id, e.status, e.title, e.user_id, p.name, u.email::text, e.instagram_handle_snapshot,
    e.instagram_post_url, coalesce(e.photo_url, e.photo_path), l.name_ru, e.likes_count,
    e.counted_comments_count, e.jury_score, e.score, e.place, e.is_audience_award, e.created_at
  from public.contest_entries e
  left join public.profiles p on p.id = e.user_id
  left join auth.users u on u.id = e.user_id
  left join public.locations l on l.id = e.location_id
  where e.contest_id = p_contest_id
  order by e.place nulls last, (e.status = 'approved') desc, e.score desc, e.likes_count desc, e.created_at;
end
$$;

-- Signs of fake votes (non-annulled likes):
--   young_voters: entries where more than 30% of likes come from accounts
--     younger than 7 days at the time of the like;
--   bursts: 10+ likes for one entry within 10 minutes;
--   fast_voters: people who liked 15+ entries within 1 minute;
--   clusters: 5+ accounts created within the same hour that all liked the same entry.
create or replace function public.admin_contest_suspicious(p_contest_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  if not exists (select 1 from public.contests where id = p_contest_id) then
    perform public.contest_raise('contest_not_found');
  end if;
  return jsonb_build_object(
    'young_voters', coalesce((
      select jsonb_agg(jsonb_build_object('entry_id', s.entry_id, 'votes', s.votes,
               'young_votes', s.young, 'share', round(s.young::numeric / s.votes, 2))
             order by s.young::numeric / s.votes desc)
      from (
        select v.entry_id, count(*) as votes,
          count(*) filter (where u.created_at > v.created_at - interval '7 days') as young
        from public.contest_votes v join auth.users u on u.id = v.user_id
        where v.contest_id = p_contest_id and not v.is_annulled
        group by v.entry_id
      ) s
      where s.young::numeric / s.votes > 0.3), '[]'::jsonb),
    'bursts', coalesce((
      select jsonb_agg(jsonb_build_object('entry_id', b.entry_id, 'window_start', b.created_at, 'votes', b.n)
             order by b.n desc)
      from (
        select distinct on (w.entry_id) w.entry_id, w.created_at, w.n
        from (
          select v.entry_id, v.created_at, count(*) over (
            partition by v.entry_id order by v.created_at
            range between current row and interval '10 minutes' following) as n
          from public.contest_votes v
          where v.contest_id = p_contest_id and not v.is_annulled
        ) w
        where w.n >= 10
        order by w.entry_id, w.n desc, w.created_at
      ) b), '[]'::jsonb),
    'fast_voters', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', f.user_id, 'name', p.name, 'window_start', f.created_at,
               'likes', f.n) order by f.n desc)
      from (
        select distinct on (w.user_id) w.user_id, w.created_at, w.n
        from (
          select v.user_id, v.created_at, count(*) over (
            partition by v.user_id order by v.created_at
            range between current row and interval '1 minute' following) as n
          from public.contest_votes v
          where v.contest_id = p_contest_id and not v.is_annulled
        ) w
        where w.n >= 15
        order by w.user_id, w.n desc, w.created_at
      ) f
      left join public.profiles p on p.id = f.user_id), '[]'::jsonb),
    'clusters', coalesce((
      select jsonb_agg(jsonb_build_object('entry_id', c.entry_id, 'created_hour', c.hour,
               'accounts', c.accounts, 'user_ids', c.user_ids) order by c.accounts desc)
      from (
        select v.entry_id, date_trunc('hour', u.created_at) as hour,
          count(distinct v.user_id) as accounts, jsonb_agg(distinct v.user_id) as user_ids
        from public.contest_votes v join auth.users u on u.id = v.user_id
        where v.contest_id = p_contest_id and not v.is_annulled
        group by v.entry_id, date_trunc('hour', u.created_at)
        having count(distinct v.user_id) >= 5
      ) c), '[]'::jsonb)
  );
end
$$;

revoke all on function public.admin_upsert_contest(jsonb) from public, anon;
revoke all on function public.admin_set_contest_status(uuid, text, text) from public, anon;
revoke all on function public.admin_moderate_entry(uuid, text, text) from public, anon;
revoke all on function public.admin_moderate_comment(uuid, text) from public, anon;
revoke all on function public.admin_resolve_report(uuid) from public, anon;
revoke all on function public.admin_annul_votes(uuid, uuid, uuid, text) from public, anon;
revoke all on function public.admin_restore_votes(uuid, uuid, uuid, text) from public, anon;
revoke all on function public.admin_set_jury_score(uuid, numeric) from public, anon;
revoke all on function public.admin_recalculate_contest(uuid) from public, anon;
revoke all on function public.admin_preview_results(uuid) from public, anon;
revoke all on function public.admin_set_places(uuid, jsonb, uuid) from public, anon;
revoke all on function public.admin_publish_results(uuid) from public, anon;
revoke all on function public.admin_ban_from_contests(uuid, timestamptz, text) from public, anon;
revoke all on function public.admin_contest_export(uuid) from public, anon;
revoke all on function public.admin_contest_suspicious(uuid) from public, anon;
grant execute on function public.admin_upsert_contest(jsonb) to authenticated;
grant execute on function public.admin_set_contest_status(uuid, text, text) to authenticated;
grant execute on function public.admin_moderate_entry(uuid, text, text) to authenticated;
grant execute on function public.admin_moderate_comment(uuid, text) to authenticated;
grant execute on function public.admin_resolve_report(uuid) to authenticated;
grant execute on function public.admin_annul_votes(uuid, uuid, uuid, text) to authenticated;
grant execute on function public.admin_restore_votes(uuid, uuid, uuid, text) to authenticated;
grant execute on function public.admin_set_jury_score(uuid, numeric) to authenticated;
grant execute on function public.admin_recalculate_contest(uuid) to authenticated;
grant execute on function public.admin_preview_results(uuid) to authenticated;
grant execute on function public.admin_set_places(uuid, jsonb, uuid) to authenticated;
grant execute on function public.admin_publish_results(uuid) to authenticated;
grant execute on function public.admin_ban_from_contests(uuid, timestamptz, text) to authenticated;
grant execute on function public.admin_contest_export(uuid) to authenticated;
grant execute on function public.admin_contest_suspicious(uuid) to authenticated;

-- ============ automatic stages ============
-- Every 5 minutes (pg_cron): announced → accepting at entries_open_at;
-- accepting → voting once voting has opened and entries have closed;
-- accepting / voting → judging at voting_close_at. Never «finished»: the
-- admin publishes the results. Each change lands in contest_events (trigger
-- on contests). Returns the number of changes. pg_cron runs it as the
-- database owner; admins may run it by hand.
create or replace function public.contest_advance_stages()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _c public.contests%rowtype;
  _next text;
  _n integer := 0;
begin
  if auth.uid() is not null then
    perform public.assert_admin();
  end if;
  for _c in
    select * from public.contests
    where status in ('announced', 'accepting', 'voting')
    order by created_at
    for update skip locked
  loop
    loop
      _next := case
        when _c.status = 'announced' and _c.entries_open_at is not null and now() >= _c.entries_open_at
          then 'accepting'
        when _c.status in ('accepting', 'voting') and _c.voting_close_at is not null and now() >= _c.voting_close_at
          then 'judging'
        when _c.status = 'accepting' and _c.voting_open_at is not null and _c.entries_close_at is not null
          and now() >= _c.voting_open_at and now() >= _c.entries_close_at
          then 'voting'
      end;
      exit when _next is null;
      update public.contests set status = _next where id = _c.id;
      _c.status := _next;
      _n := _n + 1;
    end loop;
  end loop;
  return _n;
end
$$;
revoke all on function public.contest_advance_stages() from public, anon;
grant execute on function public.contest_advance_stages() to authenticated;

-- The schedule, where pg_cron is available (Supabase: Database → Extensions).
-- Without it the migration still applies; then run once, as the owner:
--   create extension if not exists pg_cron;
--   select cron.schedule('contests-advance-stages', '*/5 * * * *', 'select public.contest_advance_stages()');
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      execute $cron$
        select cron.schedule('contests-advance-stages', '*/5 * * * *', 'select public.contest_advance_stages()')
      $cron$;
    exception when others then
      raise notice 'pg_cron: the schedule was not created (%). See docs/contests.md.', sqlerrm;
    end;
  else
    raise notice 'pg_cron is not available: schedule contest_advance_stages() by hand (docs/contests.md)';
  end if;
end
$$;

-- ============ demo data ============
-- Two demo contests (is_demo) made of what demo content already exists:
-- authors and voters are the demo users (owners of demo organizer profiles
-- and authors of demo reviews), photos and places come from the demo tours
-- (their photos and locations), then from the built-in hero photos.
--   «Лучшее фото природы Кыргызстана» — voting, with an English translation:
--     12 approved entries, 1 pending, up to 60 likes, 25 comments;
--   «Осень в горах» — finished, winners published.
-- Needs at least 4 demo users; otherwise nothing is created. Runs once
-- (skips when the demo contests exist). Admins or the owner (SQL editor).
create or replace function public.contests_seed_demo()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _users uuid[];
  _photos text[];
  _locs uuid[];
  _n integer;
  _np integer;
  _c1 uuid;
  _c2 uuid;
  _e uuid[] := '{}';
  _e2 uuid[] := '{}';
  _id uuid;
  _i integer;
  _j integer;
  _k integer;
  _votes integer := 0;
  _author uuid;
  _voter uuid;
  _vopen timestamptz := now() - interval '7 days';
  _titles text[] := array[
    'Утро на Сон-Куле', 'Пики Ала-Арчи', 'Табун у озера', 'Каньон Сказка на закате',
    'Тянь-Шань после дождя', 'Юрты в долине', 'Зеркало Иссык-Куля', 'Первый снег на перевале',
    'Ущелье Джеты-Огуз', 'Тропа к леднику', 'Облака над Нарыном', 'Звёзды над юртами',
    'Туман в ельнике'];
  _stories text[] := array[
    'Встал в пять утра, чтобы поймать туман над водой. Через полчаса его не стало.',
    'Снимал с тропы к альплагерю, когда облака на минуту открыли вершины.',
    'Кони сами вышли к берегу, пока мы ставили лагерь.',
    'Красные скалы горят всего несколько минут перед закатом.',
    'Гроза прошла за десять минут, а потом на склонах загорелась трава.',
    'Летнее пастбище: дым из юрт и запах кымыза.',
    'Безветренный вечер, вода как стекло — редкость для Иссык-Куля.',
    'В сентябре на перевале уже лежит снег, а внизу ещё лето.',
    'Красные скалы «Разбитое сердце» с другой стороны реки.',
    'Шли шесть часов, чтобы увидеть край ледника.',
    'Облака текли через гребень, как река.',
    'Выдержка 25 секунд, Млечный Путь прямо над юртами.',
    'Тянь-шаньские ели в утреннем тумане.'];
  _comments text[] := array[
    'Потрясающий свет! Сразу захотелось поехать туда этим летом.',
    'Какая глубина цвета, будто картина маслом. Браво!',
    'Красота!',
    'Я был там в прошлом году, но такого вида не застал. Вам повезло с погодой.',
    'Очень атмосферно, особенно туман на дальнем плане.',
    'Класс',
    'Композиция отличная, линия гор ведёт взгляд прямо к центру.',
    'Подскажите, это с какой стороны озера снято? Хочу повторить маршрут.',
    'Мой фаворит в конкурсе, голос отдан!',
    'Невероятно, даже не верится, что это не обработка.',
    'Сохранил себе на заставку, спасибо за кадр.',
    'Супер',
    'Снято с душой — видно, что автор любит эти места.',
    'Цвета немного пересвечены, но сама сцена великолепная.',
    'Это лучшее, что я видел из Кыргызстана в этом году.',
    'Ого!',
    'Прекрасное чувство момента, животные в кадре добавляют жизни.',
    'Хочу на эту тропу! Сколько идти от последнего села?',
    'Очень спокойная и тёплая фотография, спасибо.',
    'Небо просто фантастическое, звёзды как россыпь соли.',
    'Огонь',
    'Отличная работа с экспозицией в такой сложный свет.',
    'Напоминает мне детство у бабушки на джайлоо.',
    'Удачи в конкурсе, кадр того стоит!',
    'Идеальный баланс между горами и небом.'];
  _likes integer[] := array[9, 8, 7, 7, 6, 6, 5, 4, 3, 2, 2, 1];
begin
  if auth.uid() is not null then
    perform public.assert_admin();
  end if;
  if exists (select 1 from public.contests where slug in ('demo-best-nature-photo-kyrgyzstan', 'demo-autumn-in-the-mountains')) then
    return jsonb_build_object('skipped', 'exists');
  end if;

  select coalesce(array_agg(u.id order by u.id), '{}') into _users
  from (
    select o.user_id as id from public.organizer_profiles o where o.is_demo
    union
    select r.tourist_id from public.reviews r where r.is_demo and r.tourist_id is not null
  ) u
  join public.profiles p on p.id = u.id and p.status = 'active';
  _n := coalesce(array_length(_users, 1), 0);
  if _n < 4 then
    return jsonb_build_object('skipped', 'not enough demo users', 'demo_users', _n);
  end if;

  -- Photos (and their places) from the demo tours, then the built-in hero photos.
  select coalesce(array_agg(x.url order by x.ord), '{}'), coalesce(array_agg(x.location_id order by x.ord), '{}')
  into _photos, _locs
  from (
    select distinct on (m.url) m.url,
      (select tl.location_id from public.tour_locations tl where tl.tour_id = t.id order by tl.location_id limit 1) as location_id,
      t.created_at as ord
    from public.tour_media m join public.tours t on t.id = m.tour_id
    where t.is_demo and m.url ~ '^https://'
    order by m.url, m.is_cover desc
  ) x;
  _photos := _photos || array[
    'https://images.unsplash.com/photo-1484507842654-d54de2d07723?auto=format&fit=crop&w=2400&q=80',
    'https://images.unsplash.com/photo-1727460458279-0d0392190b1f?auto=format&fit=crop&w=2400&q=80',
    'https://images.unsplash.com/photo-1568648523033-eee84d92a0f8?auto=format&fit=crop&w=2400&q=80',
    'https://images.unsplash.com/photo-1691219571875-edbc9ae22c50?auto=format&fit=crop&w=2400&q=80'];
  _locs := _locs || array[
    (select id from public.locations where slug in ('ala-archa', 'ala-archa-gorge') limit 1),
    (select id from public.locations where slug in ('son-kul', 'song-kol', 'son-kol') limit 1),
    (select id from public.locations where slug in ('son-kul', 'song-kol', 'son-kol') limit 1),
    (select id from public.locations where slug in ('skazka', 'skazka-canyon') limit 1)];
  _np := array_length(_photos, 1);

  -- «Лучшее фото природы Кыргызстана»: voting.
  insert into public.contests (
    slug, status, title, short_description, rules, prizes, cover_url,
    announced_at, entries_open_at, entries_close_at, voting_open_at, voting_close_at, results_due_at,
    max_entries_per_user, min_photo_width, like_weight, comment_weight, min_comment_length,
    prize_places, audience_award, min_voter_account_age_days, is_demo)
  values (
    'demo-best-nature-photo-kyrgyzstan', 'voting', 'Лучшее фото природы Кыргызстана',
    'Покажите горы, озёра и долины Кыргызстана такими, какими их видели вы.',
    E'1. Одна-две работы от участника, только собственные фото.\n2. Фото — не меньше 1600 px по ширине.\n3. Голосовать можно с аккаунта старше 3 дней.\n4. Победителей определяют лайки и содержательные комментарии.',
    E'1 место — тур на Сон-Куль на двоих\n2 место — однодневный тур в Ала-Арчу\n3 место — фотопечать работы 50×70',
    _photos[1],
    now() - interval '30 days', now() - interval '21 days', now() - interval '7 days',
    _vopen, now() + interval '14 days', now() + interval '21 days',
    2, 1600, 1, 0.5, 20, 3, true, 3, true)
  returning id into _c1;
  insert into public.contest_translations (contest_id, lang, title, short_description, rules, prizes, is_demo)
  values (_c1, 'en', 'Best nature photo of Kyrgyzstan',
    'Show the mountains, lakes and valleys of Kyrgyzstan the way you saw them.',
    E'1. One or two entries per person, your own photos only.\n2. Photos at least 1600 px wide.\n3. Accounts older than 3 days can vote.\n4. Likes and thoughtful comments decide the winners.',
    E'1st place — a Son-Kul tour for two\n2nd place — a day trip to Ala-Archa\n3rd place — a 50×70 print of your photo',
    true);

  for _i in 1 .. 13 loop
    _author := _users[1 + (_i - 1) % _n];
    insert into public.contest_entries (
      contest_id, user_id, photo_url, photo_width, photo_height, title, story, location_id,
      instagram_handle_snapshot, status, consent_rules_at, consent_license_at, adult_confirmed_at,
      created_at, approved_at, is_demo)
    values (
      _c1, _author, _photos[1 + (_i - 1) % _np], 2400, 1600, _titles[_i], _stories[_i],
      _locs[1 + (_i - 1) % _np],
      'kg.nature.' || _i, case when _i = 13 then 'pending' else 'approved' end,
      now() - interval '20 days' + make_interval(hours => _i * 7), now() - interval '20 days',
      now() - interval '20 days',
      now() - interval '20 days' + make_interval(hours => _i * 7),
      case when _i = 13 then null else now() - interval '19 days' + make_interval(hours => _i * 7) end, true)
    returning id into _id;
    _e := _e || _id;
  end loop;

  -- Likes: up to 60, more for the first entries, never your own.
  for _i in 1 .. 12 loop
    _author := _users[1 + (_i - 1) % _n];
    _k := 0;
    for _j in 0 .. _n - 1 loop
      exit when _k >= _likes[_i];
      _voter := _users[1 + (_i + _j) % _n];
      continue when _voter = _author;
      insert into public.contest_votes (contest_id, entry_id, user_id, created_at)
      values (_c1, _e[_i], _voter, _vopen + make_interval(hours => (_i * 11 + _j * 17) % 160))
      on conflict (entry_id, user_id) do nothing;
      _k := _k + 1;
      _votes := _votes + 1;
    end loop;
  end loop;

  -- 25 comments: long ones count, short ones do not.
  for _i in 1 .. 25 loop
    _j := 1 + (_i * 5) % 12;
    _voter := _users[1 + (_i * 3) % _n];
    if _voter = _users[1 + (_j - 1) % _n] then
      _voter := _users[1 + (_i * 3 + 1) % _n];
    end if;
    insert into public.contest_comments (contest_id, entry_id, user_id, text, created_at, is_demo)
    values (_c1, _e[_j], _voter, _comments[_i], _vopen + make_interval(hours => _i * 5), true);
  end loop;

  -- «Осень в горах»: finished, results published.
  insert into public.contests (
    slug, status, title, short_description, rules, prizes, cover_url,
    announced_at, entries_open_at, entries_close_at, voting_open_at, voting_close_at, results_due_at,
    results_published_at, max_entries_per_user, like_weight, comment_weight, prize_places,
    audience_award, is_demo)
  values (
    'demo-autumn-in-the-mountains', 'finished', 'Осень в горах',
    'Золотые склоны, первый снег и последние дни на джайлоо.',
    E'Одна работа от участника. Победители — по сумме лайков.',
    E'1 место — сертификат на тур\n2–3 места — фотопечать работы',
    _photos[1 + 5 % _np],
    now() - interval '100 days', now() - interval '90 days', now() - interval '65 days',
    now() - interval '65 days', now() - interval '45 days', now() - interval '40 days',
    now() - interval '38 days', 1, 1, 0, 3, true, true)
  returning id into _c2;
  for _i in 1 .. 6 loop
    insert into public.contest_entries (
      contest_id, user_id, photo_url, photo_width, photo_height, title, story, location_id,
      instagram_handle_snapshot, status, consent_rules_at, consent_license_at, adult_confirmed_at,
      created_at, approved_at, is_demo)
    values (
      _c2, _users[1 + (_i - 1) % _n], _photos[1 + (_i + 3) % _np], 2400, 1600,
      (array['Золото Чон-Кемина', 'Первый снег', 'Последний день на джайлоо', 'Осенний перевал',
             'Берёзы у Каракола', 'Туман над рекой'])[_i],
      null, _locs[1 + (_i + 3) % _np], 'kg.autumn.' || _i, 'approved',
      now() - interval '80 days', now() - interval '80 days', now() - interval '80 days',
      now() - interval '80 days' + make_interval(hours => _i), now() - interval '79 days', true)
    returning id into _id;
    _e2 := _e2 || _id;
  end loop;
  for _i in 1 .. 6 loop
    _k := 0;
    for _j in 0 .. _n - 1 loop
      exit when _k >= 7 - _i;
      _voter := _users[1 + (_i + _j) % _n];
      continue when _voter = _users[1 + (_i - 1) % _n];
      insert into public.contest_votes (contest_id, entry_id, user_id, created_at)
      values (_c2, _e2[_i], _voter, now() - interval '60 days' + make_interval(hours => _i + _j))
      on conflict (entry_id, user_id) do nothing;
      _k := _k + 1;
    end loop;
  end loop;
  update public.contest_entries e set place = r.rank
  from public.contest_ranking(_c2, 'score') r
  where e.id = r.entry_id and e.contest_id = _c2 and r.rank <= 3;
  update public.contest_entries set is_audience_award = true
  where id = (select e.id from public.contest_entries e
              where e.contest_id = _c2 and e.place is null
              order by e.likes_count desc, e.created_at limit 1);

  return jsonb_build_object('contests', 2, 'entries', 19, 'votes', _votes, 'comments', 25, 'demo_users', _n);
end
$$;
revoke all on function public.contests_seed_demo() from public, anon;
grant execute on function public.contests_seed_demo() to authenticated;

select public.contests_seed_demo();

-- purge_demo_data(): as before (0001_cc_i18n.sql), plus the contests.
create or replace function public.purge_demo_data()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _r jsonb := '{}'::jsonb;
  _n integer;
begin
  -- Called through the API: admins only. The database owner (no user) may too.
  if auth.uid() is not null then
    perform public.assert_admin();
  end if;

  -- Contests: demo contests go with everything in them; demo entries and
  -- comments in real contests go too.
  delete from public.contest_reports r
  where r.contest_id in (select id from public.contests where is_demo)
     or (r.target_type = 'entry' and r.target_id in (select id from public.contest_entries where is_demo))
     or (r.target_type = 'comment' and r.target_id in (select id from public.contest_comments where is_demo));
  delete from public.contest_comments
  where is_demo or contest_id in (select id from public.contests where is_demo)
     or entry_id in (select id from public.contest_entries where is_demo);
  get diagnostics _n = row_count; _r := _r || jsonb_build_object('contest_comments', _n);
  delete from public.contest_entries
  where is_demo or contest_id in (select id from public.contests where is_demo);
  get diagnostics _n = row_count; _r := _r || jsonb_build_object('contest_entries', _n);
  delete from public.contests where is_demo;
  get diagnostics _n = row_count; _r := _r || jsonb_build_object('contests', _n);

  delete from public.tour_day_translations where is_demo;
  get diagnostics _n = row_count; _r := _r || jsonb_build_object('tour_day_translations', _n);
  delete from public.tour_translations where is_demo;
  get diagnostics _n = row_count; _r := _r || jsonb_build_object('tour_translations', _n);
  delete from public.organizer_translations where is_demo;
  get diagnostics _n = row_count; _r := _r || jsonb_build_object('organizer_translations', _n);

  delete from public.reviews
  where is_demo or tour_id in (select id from public.tours where is_demo);
  get diagnostics _n = row_count; _r := _r || jsonb_build_object('reviews', _n);
  delete from public.bookings
  where is_demo or tour_id in (select id from public.tours where is_demo);
  get diagnostics _n = row_count; _r := _r || jsonb_build_object('bookings', _n);
  delete from public.tours where is_demo;
  get diagnostics _n = row_count; _r := _r || jsonb_build_object('tours', _n);

  -- Deleting an organizer deletes its tours: only demo organizers without tours.
  delete from public.organizer_profiles o
  where o.is_demo and not exists (select 1 from public.tours t where t.organizer_id = o.id);
  get diagnostics _n = row_count; _r := _r || jsonb_build_object('organizer_profiles', _n);

  return _r;
end
$$;
revoke all on function public.purge_demo_data() from public, anon;
grant execute on function public.purge_demo_data() to authenticated;
