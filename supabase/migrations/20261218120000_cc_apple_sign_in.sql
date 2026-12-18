-- «Вход через Apple» (docs/apple-sign-in.md): what the server keeps for it.
--
-- The sign-in itself needs no table: the iOS app hands Apple's identity token
-- to Supabase Auth (signInWithIdToken), and the account is an ordinary one.
-- Two things Supabase Auth does not do:
--
--   1. The name. Apple gives it to the app once, on the first sign-in, and
--      never puts it into the token, so handle_new_user() makes the profile
--      without one. set_my_name_once() lets the app write what Apple gave —
--      only into the fields that are still empty: an account that already has
--      a name (the Apple email matched an existing account) keeps it.
--   2. Deleting the account. Apple requires the app to revoke its tokens when
--      an account made with Apple is deleted (App Review 5.1.1(v)). The
--      refresh token the app's authorization code is exchanged for is kept in
--      apple_tokens (the function apple-auth writes it); when the account
--      goes — delete_own_account() or any other way — the row goes by cascade
--      and a trigger leaves the token in apple_token_revocations, a queue
--      without a link to the person. apple-auth revokes at Apple what waits
--      there: pg_cron wakes it (apple_revoke_kick) while the queue has work.
--
-- Nothing here is readable by the site's visitors: the tables are for the
-- service role only. Running the file again changes nothing.

-- ---------- 1) the name Apple gives once ----------
create or replace function public.set_my_name_once(p_first_name text, p_last_name text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _first text := nullif(left(btrim(regexp_replace(coalesce(p_first_name, ''), '\s+', ' ', 'g')), 60), '');
  _last text := nullif(left(btrim(regexp_replace(coalesce(p_last_name, ''), '\s+', ' ', 'g')), 60), '');
  _name text := nullif(btrim(concat_ws(' ', _first, _last)), '');
begin
  if _name is null then
    return;
  end if;
  update public.profiles p set
    name = coalesce(nullif(btrim(p.name), ''), _name),
    first_name = coalesce(nullif(btrim(p.first_name), ''), _first),
    last_name = coalesce(nullif(btrim(p.last_name), ''), _last)
  where p.id = _uid
    -- A profile that has any of the three already was filled in by its owner
    -- or by another sign-in: nothing is added next to it.
    and nullif(btrim(p.name), '') is null
    and nullif(btrim(p.first_name), '') is null
    and nullif(btrim(p.last_name), '') is null;
end
$$;

revoke all on function public.set_my_name_once(text, text) from public, anon;
grant execute on function public.set_my_name_once(text, text) to authenticated;

-- ---------- 2) settings ----------
create table if not exists public.apple_settings (
  id boolean primary key default true constraint apple_settings_singleton check (id),
  -- The address apple_revoke_kick() calls: apple-auth, its «revoke» route.
  function_url text,
  cron_secret uuid not null default gen_random_uuid(),
  last_run_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.apple_settings enable row level security;
revoke all on public.apple_settings from public, anon, authenticated;
grant all on public.apple_settings to service_role;
insert into public.apple_settings (id, function_url)
values (true, 'https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/apple-auth/revoke')
on conflict (id) do nothing;

-- ---------- 3) the tokens ----------
-- One per account: the newest sign-in's. Revoking any refresh token of a
-- person ends the app's whole authorization at Apple, so the older ones need
-- not be kept. client_id is the app's bundle id the token was issued to: the
-- revocation must name the same one.
create table if not exists public.apple_tokens (
  user_id uuid primary key references auth.users (id) on delete cascade,
  client_id text not null check (char_length(client_id) between 1 and 200),
  refresh_token text not null check (char_length(refresh_token) between 1 and 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.apple_tokens enable row level security;
revoke all on public.apple_tokens from public, anon, authenticated;
grant all on public.apple_tokens to service_role;

-- The queue: no account in it, only what Apple needs to end the authorization.
create table if not exists public.apple_token_revocations (
  id bigint generated always as identity primary key,
  client_id text not null,
  refresh_token text not null,
  attempts integer not null default 0,
  last_error text,
  next_attempt_at timestamptz not null default now(),
  queued_at timestamptz not null default now()
);
alter table public.apple_token_revocations enable row level security;
revoke all on public.apple_token_revocations from public, anon, authenticated;
grant all on public.apple_token_revocations to service_role;
revoke all on sequence public.apple_token_revocations_id_seq from public, anon, authenticated;
create index if not exists apple_token_revocations_due_idx
  on public.apple_token_revocations (next_attempt_at) where attempts < 8;

create or replace function public._apple_tokens_forget()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.apple_token_revocations (client_id, refresh_token)
  values (old.client_id, old.refresh_token);
  return old;
end
$$;

drop trigger if exists apple_tokens_forget on public.apple_tokens;
create trigger apple_tokens_forget
  before delete on public.apple_tokens
  for each row execute function public._apple_tokens_forget();

-- ---------- 4) what apple-auth calls (the service role) ----------
create or replace function public.apple_token_save(p_user_id uuid, p_client_id text, p_refresh_token text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.apple_tokens (user_id, client_id, refresh_token)
  values (p_user_id, p_client_id, p_refresh_token)
  on conflict (user_id) do update
    set client_id = excluded.client_id, refresh_token = excluded.refresh_token, updated_at = now()
$$;

-- The next tokens to revoke. A token taken is not offered again for a while
-- (longer after each attempt), so two runs do not send the same one and a
-- failing one does not take every run; after 8 attempts it stays in the table
-- for a person to look at (docs/apple-sign-in.md, «Если отзыв не прошёл»).
create or replace function public.apple_revocations_claim(p_limit integer default 20)
returns table (id bigint, client_id text, refresh_token text)
language sql
security definer
set search_path = public
as $$
  update public.apple_token_revocations r
  set attempts = r.attempts + 1,
      next_attempt_at = now() + make_interval(mins => 5 * (r.attempts + 1) * (r.attempts + 1))
  where r.id in (
    select q.id from public.apple_token_revocations q
    where q.attempts < 8 and q.next_attempt_at <= now()
    order by q.id
    limit greatest(1, least(coalesce(p_limit, 20), 100))
    for update skip locked
  )
  returning r.id, r.client_id, r.refresh_token
$$;

create or replace function public.apple_revocations_mark(p_id bigint, p_ok boolean, p_error text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_ok then
    -- Revoked: the token is worth nothing now and is not kept.
    delete from public.apple_token_revocations r where r.id = p_id;
  else
    update public.apple_token_revocations r set last_error = left(coalesce(p_error, ''), 300)
    where r.id = p_id;
  end if;
  update public.apple_settings set last_run_at = now() where id;
end
$$;

-- As booking_emails_kick(): 'idle' — nothing to do, 'not_configured' — work
-- waits but there is no function_url or no pg_net, 'sent' — the request is queued.
create or replace function public.apple_revoke_kick()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.apple_settings%rowtype;
begin
  if not exists (
    select 1 from public.apple_token_revocations r
    where r.attempts < 8 and r.next_attempt_at <= now()
  ) then
    return 'idle';
  end if;
  select * into _s from public.apple_settings where id;
  if coalesce(btrim(_s.function_url), '') = ''
     or not exists (select 1 from pg_extension where extname = 'pg_net') then
    return 'not_configured';
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 60000)'
    using _s.function_url, '{}'::jsonb,
      jsonb_build_object('content-type', 'application/json', 'x-cron-secret', _s.cron_secret::text);
  return 'sent';
end
$$;

revoke all on function public._apple_tokens_forget() from public, anon, authenticated;
revoke all on function public.apple_token_save(uuid, text, text) from public, anon, authenticated;
revoke all on function public.apple_revocations_claim(integer) from public, anon, authenticated;
revoke all on function public.apple_revocations_mark(bigint, boolean, text) from public, anon, authenticated;
revoke all on function public.apple_revoke_kick() from public, anon, authenticated;
grant execute on function public.apple_token_save(uuid, text, text) to service_role;
grant execute on function public.apple_revocations_claim(integer) to service_role;
grant execute on function public.apple_revocations_mark(bigint, boolean, text) to service_role;
grant execute on function public.apple_revoke_kick() to service_role;

-- Every five minutes while the queue has work: a deleted account's token is
-- revoked within minutes, and nothing is called when nobody left. Where
-- pg_cron and pg_net are installed (not on the e2e and SQL-test databases).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
    and exists (select 1 from pg_extension where extname = 'pg_net') then
    execute 'select cron.unschedule(jobid) from cron.job where jobname = $1' using 'apple-revoke-kick';
    execute $cron$ select cron.schedule('apple-revoke-kick', '*/5 * * * *', 'select public.apple_revoke_kick()') $cron$;
  else
    raise notice 'pg_cron or pg_net is not installed: apple-auth revokes only when it is called (docs/apple-sign-in.md)';
  end if;
end
$$;

insert into public.cc_migration_marks(name) values ('20261218120000_cc_apple_sign_in') on conflict do nothing;
