-- The error log's limits, one set per kind of sender (docs/errors.md, «Лимиты»;
-- health audit HA-0041).
--
-- 20261129210000_cc_app_errors.sql had one counter for everybody: 20 rows per
-- fingerprint and 300 rows in the table per 10 minutes. report_client_error is
-- open to guests and the fingerprint is the sender's, so one script with the
-- public key took the whole limit: the errors of real browsers and of the
-- server were dropped while it ran, and the table grew by megabytes.
--
-- Now a report is counted with its own kind only:
--
--   * the server (ssr, edge) — 20 rows per fingerprint and 300 rows per 10
--     minutes among the server's rows. Nobody else can spend them;
--   * a signed-in user — 20 rows per account, 20 per fingerprint and 300 in
--     all per 10 minutes among the rows of signed-in users;
--   * a guest — counted by who sends, not by what is sent: 10 rows per 10
--     minutes and 50 per day from one address, whatever the fingerprint and
--     the text; 60 rows per 10 minutes and 2000 per day from all guests
--     together. A guest's row is shorter (message 300, stack 1500, path 300,
--     user agent 200) and is kept 7 days, not 30.
--
-- The address is the one Cloudflare gives PostgREST (request.headers:
-- cf-connecting-ip; x-real-ip or x-forwarded-for where there is no
-- Cloudflare), an IPv6 address by its /64. It is not stored: app_errors.sender
-- keeps its md5. A request without such a header (psql, a test) is the sender
-- «unknown».
--
-- report_client_error and report_server_error stay as they are: both write
-- through _app_error_write. Running this again changes nothing.

alter table public.app_errors add column if not exists sender text
  check (char_length(sender) <= 32);
create index if not exists app_errors_sender_idx on public.app_errors (sender, created_at desc)
  where sender is not null;

-- Who sends this request, as a short hash; «unknown» without an address.
create or replace function public._app_error_sender()
returns text
language plpgsql
stable
set search_path = public
as $$
declare
  _h jsonb;
  _ip text;
  _net inet;
begin
  begin
    _h := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    _h := null;
  end;
  _ip := coalesce(
    nullif(btrim(_h ->> 'cf-connecting-ip'), ''),
    nullif(btrim(_h ->> 'x-real-ip'), ''),
    nullif(btrim(split_part(_h ->> 'x-forwarded-for', ',', 1)), ''));
  if _ip is null then
    return 'unknown';
  end if;
  -- One subscriber's IPv6 addresses are a whole /64: counted as one sender.
  begin
    _net := _ip::inet;
    _ip := host(network(set_masklen(_net, case when family(_net) = 4 then 32 else 64 end)));
  exception when others then
    _ip := left(lower(_ip), 64);
  end;
  return md5('app_errors:' || _ip);
end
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
  -- 'server', 'user' or 'guest': each has its own limits and its own lock.
  _kind text := case when _source in ('ssr', 'edge') then 'server'
                     when _user_id is not null then 'user' else 'guest' end;
  _guest boolean := _kind = 'guest';
  _msg text := left(public._app_error_scrub(coalesce(_message, '')), case when _guest then 300 else 500 end);
  _fp text := left(nullif(btrim(coalesce(_fingerprint, '')), ''), 64);
  _path_clean text := nullif(left(split_part(split_part(coalesce(_path, ''), '?', 1), '#', 1),
    case when _guest then 300 else 500 end), '');
  _sender text;
  _recent timestamptz := now() - interval '10 minutes';
  _day timestamptz := now() - interval '24 hours';
begin
  if _source is null or _source not in ('client', 'ssr', 'edge') then
    return;
  end if;
  -- A fingerprint the sender did not give: the source and the message's first line.
  if _fp is null or _fp !~ '^[A-Za-z0-9_-]+$' then
    _fp := md5(_source || ':' || split_part(_msg, E'\n', 1));
  end if;
  -- One writer of a kind at a time, so its limits are exact; a flood of guests
  -- does not make the server's reports wait.
  perform pg_advisory_xact_lock(hashtext('public.app_errors:' || _kind));

  if _kind = 'server' then
    if (select count(*) from public.app_errors e
        where e.source in ('ssr', 'edge') and e.fingerprint = _fp and e.created_at > _recent) >= 20
      or (select count(*) from public.app_errors e
          where e.source in ('ssr', 'edge') and e.created_at > _recent) >= 300 then
      return;
    end if;
  elsif _kind = 'user' then
    if (select count(*) from public.app_errors e
        where e.user_id = _user_id and e.created_at > _recent) >= 20
      or (select count(*) from public.app_errors e
          where e.source = 'client' and e.user_id is not null and e.fingerprint = _fp
            and e.created_at > _recent) >= 20
      or (select count(*) from public.app_errors e
          where e.source = 'client' and e.user_id is not null and e.created_at > _recent) >= 300 then
      return;
    end if;
  else
    _sender := public._app_error_sender();
    if (select count(*) from public.app_errors e
        where e.sender = _sender and e.created_at > _recent) >= 10
      or (select count(*) from public.app_errors e
          where e.sender = _sender and e.created_at > _day) >= 50
      or (select count(*) from public.app_errors e
          where e.source = 'client' and e.user_id is null and e.created_at > _recent) >= 60
      or (select count(*) from public.app_errors e
          where e.source = 'client' and e.user_id is null and e.created_at > _day) >= 2000 then
      return;
    end if;
  end if;

  insert into public.app_errors (source, fingerprint, message, stack, path, release, user_id, user_agent, lang, sender)
  values (
    _source,
    _fp,
    _msg,
    left(public._app_error_scrub(nullif(_stack, '')), case when _guest then 1500 else 4000 end),
    -- The path only: no query string, no hash.
    _path_clean,
    nullif(left(btrim(coalesce(_release, '')), 40), ''),
    _user_id,
    nullif(left(coalesce(_user_agent, ''), case when _guest then 200 else 300 end), ''),
    nullif(left(btrim(coalesce(_lang, '')), 8), ''),
    _sender
  );
exception
  -- The account was deleted while its session lived on: the error is kept without it.
  when foreign_key_violation then
    insert into public.app_errors (source, fingerprint, message, path, release)
    values (_source, _fp, _msg, _path_clean, nullif(left(btrim(coalesce(_release, '')), 40), ''));
end
$$;

-- Rows older than 30 days; a guest's — older than 7 days.
create or replace function public.app_errors_purge()
returns integer
language sql
security definer
set search_path = public
as $$
  with gone as (
    delete from public.app_errors
    where created_at < now() - interval '30 days'
       or (source = 'client' and user_id is null and created_at < now() - interval '7 days')
    returning 1
  )
  select count(*)::integer from gone
$$;

-- ---------- rights ----------
revoke all on function public._app_error_sender() from public, anon, authenticated;
revoke all on function public._app_error_write(text, text, text, text, text, text, text, text, uuid)
  from public, anon, authenticated;
revoke all on function public.app_errors_purge() from public, anon, authenticated;
grant execute on function public.app_errors_purge() to service_role;

insert into public.cc_migration_marks(name) values ('20261201160000_cc_app_errors_limits') on conflict do nothing;
