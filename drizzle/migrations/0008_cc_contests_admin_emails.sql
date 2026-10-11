-- ============ contests: admin screens and emails ============
-- The second step of contests (docs/contests.md):
--   * read functions for the admin screens (list, entries with authors,
--     comments and reports, voters), two stage shortcuts, labels for contest
--     actions in the audit log;
--   * emails: an outbox (contest_emails) filled from entry status changes and
--     from contest_events, sent by the Edge Function contest-emails (Resend);
--     every email has a unique key, so none is ever queued twice;
--   * profiles.contest_news_opt_in: news about new contests, with a one-click
--     unsubscribe link.

-- ============ news opt-in ============
alter table public.profiles
  add column contest_news_opt_in boolean not null default false;

create or replace function public.set_contest_news_opt_in(p_value boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  update public.profiles set contest_news_opt_in = coalesce(p_value, false) where id = _uid;
  return coalesce(p_value, false);
end
$$;
revoke all on function public.set_contest_news_opt_in(boolean) from public, anon;
grant execute on function public.set_contest_news_opt_in(boolean) to authenticated;

-- One token per person for the unsubscribe link (made when the first news email goes out).
create table public.contest_news_tokens (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.contest_news_tokens enable row level security;
revoke all on public.contest_news_tokens from anon, authenticated;
grant all on public.contest_news_tokens to service_role;

-- The link in the email: /unsubscribe/contests?token=… (and List-Unsubscribe).
create or replace function public.contest_news_unsubscribe(p_token uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles p set contest_news_opt_in = false
  from public.contest_news_tokens t
  where t.token = p_token and p.id = t.user_id and p.contest_news_opt_in;
  return exists (select 1 from public.contest_news_tokens t where t.token = p_token);
end
$$;
revoke all on function public.contest_news_unsubscribe(uuid) from public;
grant execute on function public.contest_news_unsubscribe(uuid) to anon, authenticated;

-- ============ admin: read ============

-- Every contest with what waits for the admin.
create or replace function public.admin_list_contests()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'slug', c.slug, 'status', c.status, 'title', c.title, 'cover_url', c.cover_url,
      'announced_at', c.announced_at, 'entries_open_at', c.entries_open_at,
      'entries_close_at', c.entries_close_at, 'voting_open_at', c.voting_open_at,
      'voting_close_at', c.voting_close_at, 'results_due_at', c.results_due_at,
      'results_published_at', c.results_published_at, 'is_demo', c.is_demo, 'created_at', c.created_at,
      'entries_count', e.approved, 'pending_count', e.pending, 'entries_total', e.total,
      'votes_count', v.n, 'reports_new', r.n, 'comments_pending', m.n)
      order by c.created_at desc, c.id)
    from public.contests c
    cross join lateral (
      select count(*) filter (where x.status = 'approved') as approved,
        count(*) filter (where x.status = 'pending') as pending, count(*) as total
      from public.contest_entries x where x.contest_id = c.id) e
    cross join lateral (
      select count(*) as n from public.contest_votes x where x.contest_id = c.id and not x.is_annulled) v
    cross join lateral (
      select count(*) as n from public.contest_reports x where x.contest_id = c.id and x.status = 'new') r
    cross join lateral (
      select count(*) as n from public.contest_comments x where x.contest_id = c.id and x.status = 'pending') m
  ), '[]'::jsonb);
end
$$;

-- All entries of a contest with counters and the author (email, profile
-- Instagram next to the one the entry was sent with), oldest first.
create or replace function public.admin_contest_entries(p_contest_id uuid)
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
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id, 'contest_id', e.contest_id, 'status', e.status, 'title', e.title, 'story', e.story,
      'photo_path', e.photo_path, 'photo_url', e.photo_url,
      'photo_width', e.photo_width, 'photo_height', e.photo_height,
      'location', case when l.id is null then null
                  else jsonb_build_object('id', l.id, 'name', l.name_ru) end,
      'instagram_post_url', e.instagram_post_url,
      'instagram_handle_snapshot', e.instagram_handle_snapshot,
      'rejection_reason', e.rejection_reason, 'is_pinned', e.is_pinned,
      'likes_count', e.likes_count,
      'annulled_votes', (select count(*) from public.contest_votes v where v.entry_id = e.id and v.is_annulled),
      'counted_comments_count', e.counted_comments_count,
      'comments_count', (select count(*) from public.contest_comments m
                         where m.entry_id = e.id and m.status = 'published'),
      'jury_score', e.jury_score, 'score', e.score, 'place', e.place,
      'is_audience_award', e.is_audience_award, 'created_at', e.created_at,
      'approved_at', e.approved_at, 'is_demo', e.is_demo,
      'author', jsonb_build_object(
        'id', e.user_id, 'name', p.name, 'email', u.email::text, 'avatar_url', p.avatar_url,
        'instagram_handle', p.instagram_handle, 'status', p.status,
        'account_created_at', u.created_at, 'contests_banned_until', p.contests_banned_until))
      order by e.created_at, e.id)
    from public.contest_entries e
    left join public.profiles p on p.id = e.user_id
    left join auth.users u on u.id = e.user_id
    left join public.locations l on l.id = e.location_id
    where e.contest_id = p_contest_id
  ), '[]'::jsonb);
end
$$;

-- Reports (new first) and the comments that need a look: waiting for
-- approval, hidden, or reported.
create or replace function public.admin_contest_comments(p_contest_id uuid)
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
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'target_type', r.target_type, 'target_id', r.target_id, 'reason', r.reason,
        'comment', r.comment, 'status', r.status, 'created_at', r.created_at,
        'reporter', jsonb_build_object('id', r.reporter_id, 'name', rp.name),
        'entry', case when e.id is null then null else jsonb_build_object(
          'id', e.id, 'title', e.title, 'status', e.status, 'photo_path', e.photo_path,
          'photo_url', e.photo_url, 'author_name', ep.name) end,
        'target_comment', case when m.id is null then null else jsonb_build_object(
          'id', m.id, 'text', m.text, 'status', m.status,
          'author', jsonb_build_object('id', m.user_id, 'name', mp.name)) end)
        order by (r.status = 'new') desc, r.created_at desc)
      from public.contest_reports r
      left join public.profiles rp on rp.id = r.reporter_id
      left join public.contest_comments m on r.target_type = 'comment' and m.id = r.target_id
      left join public.profiles mp on mp.id = m.user_id
      left join public.contest_entries e
        on e.id = case when r.target_type = 'entry' then r.target_id else m.entry_id end
      left join public.profiles ep on ep.id = e.user_id
      where r.contest_id = p_contest_id), '[]'::jsonb),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'entry_id', m.entry_id, 'entry_title', e.title, 'text', m.text,
        'status', m.status, 'is_counted', m.is_counted, 'created_at', m.created_at,
        'edited_at', m.edited_at,
        'author', jsonb_build_object('id', m.user_id, 'name', p.name, 'email', u.email::text),
        'reports_new', (select count(*) from public.contest_reports r
                        where r.target_type = 'comment' and r.target_id = m.id and r.status = 'new'))
        order by (m.status = 'pending') desc, m.created_at desc)
      from public.contest_comments m
      join public.contest_entries e on e.id = m.entry_id
      left join public.profiles p on p.id = m.user_id
      left join auth.users u on u.id = m.user_id
      where m.contest_id = p_contest_id
        and (m.status in ('pending', 'hidden')
             or exists (select 1 from public.contest_reports r
                        where r.target_type = 'comment' and r.target_id = m.id))), '[]'::jsonb)
  );
end
$$;

-- Voters of a contest: the given people, the voters of one entry, or (both
-- null) everyone with annulled likes. Up to 500, most likes first.
create or replace function public.admin_contest_voters(
  p_contest_id uuid, p_user_ids uuid[] default null, p_entry_id uuid default null)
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
  return coalesce((
    select jsonb_agg(x.j order by x.votes desc, x.annulled desc, x.name nulls last)
    from (
      select jsonb_build_object(
          'user_id', s.user_id, 'name', p.name, 'email', u.email::text,
          'account_created_at', u.created_at, 'contests_banned_until', p.contests_banned_until,
          'status', p.status, 'votes', s.votes, 'annulled', s.annulled,
          'voted_at', s.voted_at, 'vote_annulled', s.vote_annulled) as j,
        s.votes, s.annulled, p.name
      from (
        select v.user_id,
          count(*) filter (where not v.is_annulled) as votes,
          count(*) filter (where v.is_annulled) as annulled,
          max(v.created_at) filter (where v.entry_id = p_entry_id) as voted_at,
          bool_or(v.is_annulled) filter (where v.entry_id = p_entry_id) as vote_annulled
        from public.contest_votes v
        where v.contest_id = p_contest_id
        group by v.user_id
      ) s
      left join public.profiles p on p.id = s.user_id
      left join auth.users u on u.id = s.user_id
      where case
        when p_user_ids is not null then s.user_id = any (p_user_ids)
        when p_entry_id is not null then s.voted_at is not null
        else s.annulled > 0
      end
      order by s.votes desc
      limit 500
    ) x
  ), '[]'::jsonb);
end
$$;

revoke all on function public.admin_list_contests() from public, anon;
revoke all on function public.admin_contest_entries(uuid) from public, anon;
revoke all on function public.admin_contest_comments(uuid) from public, anon;
revoke all on function public.admin_contest_voters(uuid, uuid[], uuid) from public, anon;
grant execute on function public.admin_list_contests() to authenticated;
grant execute on function public.admin_contest_entries(uuid) to authenticated;
grant execute on function public.admin_contest_comments(uuid) to authenticated;
grant execute on function public.admin_contest_voters(uuid, uuid[], uuid) to authenticated;

-- ============ admin: stage shortcuts ============

-- «Открыть приём сейчас»: from a draft or an announcement; the entry window
-- starts now if it was to start later.
create or replace function public.admin_open_contest_entries(p_contest_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _c public.contests%rowtype;
begin
  select * into _c from public.contests where id = p_contest_id for update;
  if not found then
    perform public.contest_raise('contest_not_found');
  end if;
  if _c.status not in ('draft', 'announced') then
    perform public.contest_raise('contest_invalid_status');
  end if;
  if _c.entries_open_at is null or _c.entries_close_at is null
    or _c.voting_open_at is null or _c.voting_close_at is null
    or _c.entries_close_at <= now() then
    perform public.contest_raise('contest_invalid_dates');
  end if;
  update public.contests set
    entries_open_at = least(entries_open_at, now()),
    announced_at = coalesce(announced_at, now()),
    status = 'accepting'
  where id = _c.id;
  perform public.log_admin_action('contest.open_entries', 'contest', _c.id,
    jsonb_build_object('status', _c.status, 'entries_open_at', _c.entries_open_at),
    jsonb_build_object('status', 'accepting', 'entries_open_at', least(_c.entries_open_at, now())));
end
$$;

-- «Закрыть голосование досрочно»: voting (and entries) end now, the contest
-- moves to judging.
create or replace function public.admin_close_contest_voting(p_contest_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _c public.contests%rowtype;
begin
  select * into _c from public.contests where id = p_contest_id for update;
  if not found then
    perform public.contest_raise('contest_not_found');
  end if;
  if _c.status not in ('accepting', 'voting') then
    perform public.contest_raise('contest_invalid_status');
  end if;
  if _c.voting_open_at is null or _c.voting_open_at >= now() then
    perform public.contest_raise('contest_invalid_action');
  end if;
  update public.contests set
    entries_close_at = case when entries_close_at > now() and entries_open_at < now()
                            then now() else entries_close_at end,
    voting_close_at = least(voting_close_at, now()),
    status = 'judging'
  where id = _c.id;
  perform public.log_admin_action('contest.close_voting', 'contest', _c.id,
    jsonb_build_object('status', _c.status, 'voting_close_at', _c.voting_close_at),
    jsonb_build_object('status', 'judging', 'voting_close_at', least(_c.voting_close_at, now())));
end
$$;

revoke all on function public.admin_open_contest_entries(uuid) from public, anon;
revoke all on function public.admin_close_contest_voting(uuid) from public, anon;
grant execute on function public.admin_open_contest_entries(uuid) to authenticated;
grant execute on function public.admin_close_contest_voting(uuid) to authenticated;

-- ============ audit log: contest objects ============
-- Same as before, plus readable labels for contests, entries, comments and reports.
create or replace function public.admin_list_audit_log(
  _admin_id uuid default null,
  _action text default null,
  _date_from date default null,
  _date_to date default null,
  _limit integer default 50,
  _offset integer default 0
)
returns table (
  id uuid,
  admin_id uuid,
  admin_name text,
  admin_email text,
  action text,
  entity text,
  entity_id uuid,
  entity_label text,
  old_value jsonb,
  new_value jsonb,
  created_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  perform public.assert_admin();
  return query
  select l.id, l.admin_id, ap.name, au.email::text, l.action, l.entity, l.entity_id,
    case l.entity
      when 'tour' then (select t.title from public.tours t where t.id = l.entity_id)
      when 'user' then (select coalesce(nullif(p.name, ''), u.email::text)
        from public.profiles p left join auth.users u on u.id = p.id where p.id = l.entity_id)
      when 'booking' then (select b.contact_name || ' · ' || t.title
        from public.bookings b join public.tours t on t.id = b.tour_id where b.id = l.entity_id)
      when 'review' then (select left(coalesce(r.text, ''), 80) from public.reviews r where r.id = l.entity_id)
      when 'report' then (select left(coalesce(r.text, ''), 80)
        from public.review_reports rr join public.reviews r on r.id = rr.review_id where rr.id = l.entity_id)
      when 'category' then (select c.name_ru from public.categories c where c.id = l.entity_id)
      when 'region' then (select r.name_ru from public.regions r where r.id = l.entity_id)
      when 'location' then (select lo.name_ru from public.locations lo where lo.id = l.entity_id)
      when 'contest' then (select c.title from public.contests c where c.id = l.entity_id)
      when 'contest_entry' then (select coalesce(nullif(e.title, ''), 'Без названия') || ' · ' || c.title
        from public.contest_entries e join public.contests c on c.id = e.contest_id where e.id = l.entity_id)
      when 'contest_comment' then (select left(m.text, 80) from public.contest_comments m where m.id = l.entity_id)
      when 'contest_report' then (select coalesce(left(m.text, 80), e.title, r.reason)
        from public.contest_reports r
        left join public.contest_comments m on r.target_type = 'comment' and m.id = r.target_id
        left join public.contest_entries e on r.target_type = 'entry' and e.id = r.target_id
        where r.id = l.entity_id)
    end,
    l.old_value, l.new_value, l.created_at,
    count(*) over ()
  from public.admin_audit_log l
  left join public.profiles ap on ap.id = l.admin_id
  left join auth.users au on au.id = l.admin_id
  where (_admin_id is null or l.admin_id = _admin_id)
    and (_action is null or l.action = _action or l.action like _action || '.%')
    and (_date_from is null or l.created_at >= (_date_from::timestamp at time zone 'Asia/Bishkek'))
    and (_date_to is null or l.created_at < ((_date_to + 1)::timestamp at time zone 'Asia/Bishkek'))
  order by l.created_at desc, l.id
  limit least(greatest(coalesce(_limit, 50), 1), 100)
  offset greatest(coalesce(_offset, 0), 0);
end
$$;

-- ============ emails ============

-- Where links point and where the cron job calls the function. cron_secret
-- authenticates the cron job to the function; nobody but the service role reads it.
create table public.contest_email_settings (
  id boolean primary key default true check (id),
  site_url text not null,
  function_url text,
  cron_secret uuid not null default gen_random_uuid()
);
alter table public.contest_email_settings enable row level security;
revoke all on public.contest_email_settings from anon, authenticated;
grant all on public.contest_email_settings to service_role;
insert into public.contest_email_settings (id, site_url, function_url)
values (true, 'https://tourricon.lovable.app',
        'https://kjerylrrcryvcqzlcpac.supabase.co/functions/v1/contest-emails');

-- The outbox. dedupe_key is unique, so the same email is never queued twice:
--   entry_approved:<entry>       entry_rejected:<entry>
--   voting_started:<contest>:<user>
--   results:<contest>:<user>     winner:<contest>:<user>
--   contest_announced:<contest>:<user>
create table public.contest_emails (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null unique,
  kind text not null check (kind in ('entry_approved', 'entry_rejected', 'voting_started',
    'results', 'winner', 'contest_announced')),
  contest_id uuid not null references public.contests (id) on delete cascade,
  entry_id uuid references public.contest_entries (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts integer not null default 0,
  last_error text,
  provider_id text,
  created_at timestamptz not null default now(),
  locked_at timestamptz,
  sent_at timestamptz
);
create index contest_emails_queue_idx on public.contest_emails (created_at)
  where status in ('pending', 'sending');
create index contest_emails_contest_idx on public.contest_emails (contest_id, kind);
alter table public.contest_emails enable row level security;
revoke all on public.contest_emails from anon, authenticated;
grant all on public.contest_emails to service_role;
grant select on public.contest_emails to authenticated;
create policy "contest emails admin read" on public.contest_emails for select to authenticated
  using ((select public.is_admin()));

-- Approved or rejected by an admin: an email to the author (not for demo entries).
create or replace function public.contest_entries_queue_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_demo then
    return null;
  end if;
  if new.status = 'approved' and old.status in ('pending', 'rejected') then
    insert into public.contest_emails (dedupe_key, kind, contest_id, entry_id, user_id)
    values ('entry_approved:' || new.id, 'entry_approved', new.contest_id, new.id, new.user_id)
    on conflict (dedupe_key) do nothing;
  elsif new.status = 'rejected' and old.status = 'pending' then
    insert into public.contest_emails (dedupe_key, kind, contest_id, entry_id, user_id)
    values ('entry_rejected:' || new.id, 'entry_rejected', new.contest_id, new.id, new.user_id)
    on conflict (dedupe_key) do nothing;
  end if;
  return null;
end
$$;
revoke all on function public.contest_entries_queue_email() from public, anon, authenticated;
create trigger contest_entries_emails after update of status on public.contest_entries
  for each row when (new.status is distinct from old.status)
  execute function public.contest_entries_queue_email();

-- Turns new contest_events into emails (one statement per list, so large
-- lists cost one insert) and marks them processed. Demo contests send nothing.
--   leaving the draft (announced, or straight to accepting) → people who opted in;
--   finished → authors of approved entries, and winners (a place or the audience award).
-- Plus, while voting is open: «voting started» to authors of approved entries.
create or replace function public.contest_emails_enqueue()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _ev public.contest_events%rowtype;
  _c public.contests%rowtype;
  _n integer := 0;
  _k integer;
begin
  for _ev in
    select * from public.contest_events where processed_at is null
    order by created_at, id
    for update skip locked
  loop
    select * into _c from public.contests where id = _ev.contest_id;
    if found and not _c.is_demo then
      if _ev.payload ->> 'from' = 'draft' and _ev.type in ('announced', 'accepting', 'voting') then
        insert into public.contest_emails (dedupe_key, kind, contest_id, user_id)
        select 'contest_announced:' || _c.id || ':' || p.id, 'contest_announced', _c.id, p.id
        from public.profiles p
        where p.contest_news_opt_in and p.status = 'active'
        on conflict (dedupe_key) do nothing;
        get diagnostics _k = row_count;
        _n := _n + _k;
      end if;
      if _ev.type = 'finished' then
        insert into public.contest_emails (dedupe_key, kind, contest_id, entry_id, user_id)
        select distinct on (e.user_id)
          'results:' || _c.id || ':' || e.user_id, 'results', _c.id, e.id, e.user_id
        from public.contest_entries e
        where e.contest_id = _c.id and e.status = 'approved' and not e.is_demo
        order by e.user_id, e.place nulls last, e.created_at
        on conflict (dedupe_key) do nothing;
        get diagnostics _k = row_count;
        _n := _n + _k;
        insert into public.contest_emails (dedupe_key, kind, contest_id, entry_id, user_id)
        select distinct on (e.user_id)
          'winner:' || _c.id || ':' || e.user_id, 'winner', _c.id, e.id, e.user_id
        from public.contest_entries e
        where e.contest_id = _c.id and e.status = 'approved' and not e.is_demo
          and (e.place is not null or e.is_audience_award)
        order by e.user_id, e.place nulls last, e.created_at
        on conflict (dedupe_key) do nothing;
        get diagnostics _k = row_count;
        _n := _n + _k;
      end if;
    end if;
    update public.contest_events set processed_at = now() where id = _ev.id;
  end loop;

  -- Voting is open (it may open while entries are still accepted): authors
  -- of approved entries, including entries approved later.
  insert into public.contest_emails (dedupe_key, kind, contest_id, entry_id, user_id)
  select distinct on (c.id, e.user_id)
    'voting_started:' || c.id || ':' || e.user_id, 'voting_started', c.id, e.id, e.user_id
  from public.contests c
  join public.contest_entries e on e.contest_id = c.id and e.status = 'approved' and not e.is_demo
  where not c.is_demo and public.contest_voting_open(c)
  order by c.id, e.user_id, e.created_at
  on conflict (dedupe_key) do nothing;
  get diagnostics _k = row_count;
  _n := _n + _k;
  return _n;
end
$$;

-- A batch for the sender (the Edge Function, service role): queues new events,
-- skips people who cannot get the email and outdated entry emails, locks up to p_limit emails and
-- returns everything a template needs, in the recipient's language.
-- An email stuck in «sending» for 15 minutes goes back to the queue; after 5
-- attempts it is «failed». The function sends with Resend's Idempotency-Key =
-- dedupe_key, so a retry after a crash does not send twice.
create or replace function public.contest_emails_claim(p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _ids uuid[];
  _site text;
begin
  perform public.contest_emails_enqueue();

  update public.contest_emails set status = 'pending', locked_at = null
  where status = 'sending' and locked_at < now() - interval '15 minutes';
  update public.contest_emails set status = 'failed'
  where status = 'pending' and attempts >= 5;

  update public.contest_emails m set status = 'skipped', last_error = 'no recipient'
  where m.status = 'pending' and not exists (
    select 1 from auth.users u join public.profiles p on p.id = u.id
    where u.id = m.user_id and u.email is not null and u.email_confirmed_at is not null
      and p.status = 'active');
  update public.contest_emails m set status = 'skipped', last_error = 'unsubscribed'
  from public.profiles p
  where m.status = 'pending' and m.kind = 'contest_announced' and p.id = m.user_id
    and not p.contest_news_opt_in;
  -- Approved, then rejected before the send (or the other way round): only the current state is emailed.
  update public.contest_emails m set status = 'skipped', last_error = 'outdated'
  from public.contest_entries e
  where m.status = 'pending' and e.id = m.entry_id
    and ((m.kind = 'entry_approved' and e.status <> 'approved')
         or (m.kind = 'entry_rejected' and e.status <> 'rejected'));

  with picked as (
    select id from public.contest_emails
    where status = 'pending'
    order by created_at, id
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
    for update skip locked
  ), claimed as (
    update public.contest_emails m set status = 'sending', attempts = m.attempts + 1, locked_at = now()
    from picked where m.id = picked.id
    returning m.id
  )
  select coalesce(array_agg(id), '{}') into _ids from claimed;

  if cardinality(_ids) = 0 then
    return '[]'::jsonb;
  end if;

  insert into public.contest_news_tokens (user_id)
  select distinct m.user_id from public.contest_emails m
  where m.id = any (_ids) and m.kind = 'contest_announced'
  on conflict (user_id) do nothing;

  select s.site_url into _site from public.contest_email_settings s where s.id;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id, 'kind', m.kind, 'dedupe_key', m.dedupe_key, 'attempts', m.attempts,
      'to', u.email::text, 'name', p.name, 'lang', x.lang, 'site_url', _site,
      'contest', jsonb_build_object(
        'id', c.id, 'slug', c.slug, 'title', tx ->> 'title',
        'short_description', tx ->> 'short_description', 'prizes', tx ->> 'prizes',
        'entries_open_at', c.entries_open_at, 'entries_close_at', c.entries_close_at,
        'voting_open_at', c.voting_open_at, 'voting_close_at', c.voting_close_at),
      'entry', case when e.id is null then null else jsonb_build_object(
        'id', e.id, 'title', e.title, 'rejection_reason', e.rejection_reason,
        'place', e.place, 'is_audience_award', e.is_audience_award) end,
      'winners', case when m.kind in ('results', 'winner') then coalesce((
        select jsonb_agg(jsonb_build_object(
            'entry_id', w.id, 'title', w.title, 'author_name', wp.name,
            'place', w.place, 'is_audience_award', w.is_audience_award)
          order by w.place nulls last)
        from public.contest_entries w
        left join public.profiles wp on wp.id = w.user_id
        where w.contest_id = c.id and w.status = 'approved'
          and (w.place is not null or w.is_audience_award)), '[]'::jsonb) end,
      'unsubscribe_token', t.token)
      order by m.created_at, m.id)
    from public.contest_emails m
    join public.contests c on c.id = m.contest_id
    join public.profiles p on p.id = m.user_id
    join auth.users u on u.id = m.user_id
    left join public.contest_entries e on e.id = m.entry_id
    left join public.contest_news_tokens t on m.kind = 'contest_announced' and t.user_id = m.user_id
    cross join lateral (select case when p.preferred_language = 'en' then 'en' else 'ru' end as lang) x
    cross join lateral (select public.contest_texts(c, x.lang) as tx) y
    where m.id = any (_ids)
  ), '[]'::jsonb);
end
$$;

-- The sender's report for one email: sent, or an error (back to the queue).
create or replace function public.contest_emails_mark(
  p_id uuid, p_ok boolean, p_error text default null, p_provider_id text default null)
returns void
language sql
security definer
set search_path = public
as $$
  update public.contest_emails set
    status = case when p_ok then 'sent' when attempts >= 5 then 'failed' else 'pending' end,
    sent_at = case when p_ok then now() end,
    last_error = case when p_ok then null else left(coalesce(p_error, 'error'), 500) end,
    provider_id = coalesce(p_provider_id, provider_id),
    locked_at = null
  where id = p_id and status = 'sending'
$$;

-- pg_cron, every minute: queue new events and, when something waits, call
-- the function (pg_net). Without pg_net the queue still fills; the function
-- can then be called on a schedule from outside (docs/contests.md).
create or replace function public.contest_emails_kick()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.contest_email_settings%rowtype;
begin
  perform public.contest_emails_enqueue();
  if not exists (select 1 from public.contest_emails where status = 'pending') then
    return;
  end if;
  select * into _s from public.contest_email_settings where id;
  if _s.function_url is null or not exists (select 1 from pg_extension where extname = 'pg_net') then
    return;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 10000)'
    using _s.function_url, '{}'::jsonb,
      jsonb_build_object('content-type', 'application/json', 'x-cron-secret', _s.cron_secret::text);
end
$$;

revoke all on function public.contest_emails_enqueue() from public, anon, authenticated;
revoke all on function public.contest_emails_claim(integer) from public, anon, authenticated;
revoke all on function public.contest_emails_mark(uuid, boolean, text, text) from public, anon, authenticated;
revoke all on function public.contest_emails_kick() from public, anon, authenticated;
grant execute on function public.contest_emails_enqueue() to service_role;
grant execute on function public.contest_emails_claim(integer) to service_role;
grant execute on function public.contest_emails_mark(uuid, boolean, text, text) to service_role;
grant execute on function public.contest_emails_kick() to service_role;

-- Events written before this migration (demo contests, tests) are not emailed.
update public.contest_events set processed_at = now() where processed_at is null;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
    and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    begin
      create extension if not exists pg_cron;
      create extension if not exists pg_net;
      execute $cron$
        select cron.schedule('contest-emails', '* * * * *', 'select public.contest_emails_kick()')
      $cron$;
    exception when others then
      raise notice 'contest emails: the schedule was not created (%). See docs/contests.md.', sqlerrm;
    end;
  else
    raise notice 'pg_cron or pg_net is not available: schedule the contest emails by hand (docs/contests.md)';
  end if;
end
$$;
