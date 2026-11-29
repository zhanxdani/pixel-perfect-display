-- The site's error log (docs/errors.md): errors from browsers and from the
-- server's rendering land in one table of the project's own database. Nothing
-- goes to an outside service (AGENTS.md: the code is proprietary).
--
--   * app_errors — one row per reported error: where it came from (client,
--     ssr, edge), a fingerprint that groups the same error, the message and
--     the stack (tokens replaced by «[token]»), the path without its query
--     string, the build (VITE_RELEASE), the signed-in user if any (the rows
--     go with a deleted account), the browser and the page's language. Nobody reads or writes it through the
--     API: an administrator reads it in the SQL editor.
--   * report_client_error — what a browser calls (guests too). It clips the
--     fields, cleans them again, and drops the report silently when the same
--     fingerprint came 20 times in the last 10 minutes or the table got 300
--     rows in the last 10 minutes: a loop in one tab or a flood cannot fill
--     the table.
--   * report_server_error — the same for the server (service_role only).
--   * app_errors_purge — removes rows older than 30 days; pg_cron runs it
--     once a day as «app-errors-purge» where pg_cron is installed (not on the
--     e2e stand). trash_daily() is protected and stays as it is.
--
-- Running this again changes nothing.

create table if not exists public.app_errors (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  source text not null check (source in ('client', 'ssr', 'edge')),
  fingerprint text not null,
  message text not null default '' check (char_length(message) <= 500),
  stack text check (char_length(stack) <= 4000),
  path text check (char_length(path) <= 500),
  release text check (char_length(release) <= 40),
  -- The errors of a deleted account go with it (docs/account-deletion.md).
  user_id uuid references auth.users (id) on delete cascade,
  user_agent text check (char_length(user_agent) <= 300),
  lang text check (char_length(lang) <= 8)
);
create index if not exists app_errors_created_idx on public.app_errors (created_at desc);
create index if not exists app_errors_fingerprint_idx on public.app_errors (fingerprint, created_at desc);
create index if not exists app_errors_user_idx on public.app_errors (user_id) where user_id is not null;
alter table public.app_errors enable row level security;
revoke all on public.app_errors from public, anon, authenticated;
revoke all on sequence public.app_errors_id_seq from public, anon, authenticated;

-- Replaces what looks like a secret with «[token]»: a JWT (eyJ…), a Supabase
-- key (sb_…), a long hex string, a long base64/base64url string with letters
-- and digits. The same rules as scrubSecrets in src/lib/errorReport.ts — the
-- browser cleans first, this is the second line.
create or replace function public._app_error_scrub(_text text)
returns text
language sql
immutable
set search_path = public
as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(_text,
    'eyJ[A-Za-z0-9_-]{8,}(\.[A-Za-z0-9_-]+){0,2}', '[token]', 'g'),
    'sb_[A-Za-z0-9_-]{8,}', '[token]', 'g'),
    '[0-9a-fA-F]{32,}', '[token]', 'g'),
    '(?=[A-Za-z0-9+_-]*[0-9])(?=[A-Za-z0-9+_-]*[A-Za-z])[A-Za-z0-9+_-]{40,}={0,2}', '[token]', 'g')
$$;

-- One write for both callers: clip, clean, limit, insert.
create or replace function public._app_error_write(
  _source text, _fingerprint text, _message text, _stack text, _path text,
  _release text, _lang text, _user_agent text, _user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _msg text := left(public._app_error_scrub(coalesce(_message, '')), 500);
  _fp text := left(nullif(btrim(coalesce(_fingerprint, '')), ''), 64);
begin
  if _source is null or _source not in ('client', 'ssr', 'edge') then
    return;
  end if;
  -- A fingerprint the sender did not give: the source and the message's first line.
  if _fp is null or _fp !~ '^[A-Za-z0-9_-]+$' then
    _fp := md5(_source || ':' || split_part(_msg, E'\n', 1));
  end if;
  -- One writer at a time, so the limits are exact; the writes are few by design.
  perform pg_advisory_xact_lock(hashtext('public.app_errors'));
  if (select count(*) from public.app_errors
      where fingerprint = _fp and created_at > now() - interval '10 minutes') >= 20 then
    return;
  end if;
  if (select count(*) from public.app_errors where created_at > now() - interval '10 minutes') >= 300 then
    return;
  end if;
  insert into public.app_errors (source, fingerprint, message, stack, path, release, user_id, user_agent, lang)
  values (
    _source,
    _fp,
    _msg,
    left(public._app_error_scrub(nullif(_stack, '')), 4000),
    -- The path only: no query string, no hash.
    nullif(left(split_part(split_part(coalesce(_path, ''), '?', 1), '#', 1), 500), ''),
    nullif(left(btrim(coalesce(_release, '')), 40), ''),
    _user_id,
    nullif(left(coalesce(_user_agent, ''), 300), ''),
    nullif(left(btrim(coalesce(_lang, '')), 8), '')
  );
exception
  -- The account was deleted while its session lived on: the error is kept without it.
  when foreign_key_violation then
    insert into public.app_errors (source, fingerprint, message, path, release)
    values (_source, _fp, _msg,
      nullif(left(split_part(split_part(coalesce(_path, ''), '?', 1), '#', 1), 500), ''),
      nullif(left(btrim(coalesce(_release, '')), 40), ''));
end
$$;

create or replace function public.report_client_error(
  p_fingerprint text, p_message text, p_stack text, p_path text,
  p_release text, p_lang text, p_user_agent text)
returns void
language sql
security definer
set search_path = public
as $$
  select public._app_error_write('client', p_fingerprint, p_message, p_stack, p_path,
    p_release, p_lang, p_user_agent, auth.uid())
$$;

create or replace function public.report_server_error(
  p_source text, p_fingerprint text, p_message text, p_stack text, p_path text,
  p_release text, p_lang text, p_user_agent text)
returns void
language sql
security definer
set search_path = public
as $$
  select public._app_error_write(p_source, p_fingerprint, p_message, p_stack, p_path,
    p_release, p_lang, p_user_agent, null)
$$;

create or replace function public.app_errors_purge()
returns integer
language sql
security definer
set search_path = public
as $$
  with gone as (
    delete from public.app_errors where created_at < now() - interval '30 days' returning 1
  )
  select count(*)::integer from gone
$$;

-- 10:40 in Bishkek (04:40 UTC), where pg_cron is installed (not on the e2e stand).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'app-errors-purge') then
      perform cron.unschedule('app-errors-purge');
    end if;
    execute $cron$ select cron.schedule('app-errors-purge', '40 4 * * *', 'select public.app_errors_purge()') $cron$;
  end if;
end
$$;

-- ---------- rights ----------
revoke all on function public._app_error_scrub(text) from public, anon, authenticated;
revoke all on function public._app_error_write(text, text, text, text, text, text, text, text, uuid)
  from public, anon, authenticated;
revoke all on function public.report_client_error(text, text, text, text, text, text, text) from public;
grant execute on function public.report_client_error(text, text, text, text, text, text, text)
  to anon, authenticated;
revoke all on function public.report_server_error(text, text, text, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.report_server_error(text, text, text, text, text, text, text, text)
  to service_role;
revoke all on function public.app_errors_purge() from public, anon, authenticated;
grant execute on function public.app_errors_purge() to service_role;
