-- The part of a Supabase database the migrations and the app rely on:
-- API roles, auth.users with auth.uid(), storage.objects, and the default
-- privileges new objects in public get.
-- Only for the local e2e database, never for a real project.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then
    create role authenticator login noinherit password 'authenticator';
  end if;
end $$;
grant anon, authenticated, service_role to authenticator;

create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  encrypted_password text,
  raw_user_meta_data jsonb default '{}',
  email_confirmed_at timestamptz,
  banned_until timestamptz,
  last_sign_in_at timestamptz,
  created_at timestamptz not null default now()
);
-- Same as Supabase: the subject of the JWT that PostgREST puts in request.jwt.claims.
-- An empty request.jwt.claim.sub falls through to the claims, as in Supabase: a
-- function that set it with set_config(…, true) (telegram_change_booking_status)
-- leaves '' on that pooled connection after its transaction, and the next
-- request on it must still be its own user.
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated;

create schema storage;
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text,
  name text,
  owner uuid,
  -- Storage records the uploaded file here: {mimetype, size, …}.
  metadata jsonb,
  created_at timestamptz default now()
);
create function storage.foldername(name text) returns text[] language sql as
  $$ select string_to_array(name, '/') $$;
create function storage.extension(name text) returns text language sql as
  $$ select reverse(split_part(reverse(name), '.', 1)) $$;
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.objects to anon, authenticated, service_role;

grant usage on schema public to anon, authenticated, service_role;
-- The default privileges of Supabase (Lovable Cloud), as pg_default_acl shows
-- them on the project: every table, function and sequence a migration creates
-- in public is granted in full to the API roles, anon included. A migration
-- that wants less has to revoke it. Without these lines the local database
-- hid a missing revoke: column grants looked enforced here while the project
-- still had the table-wide ones (20261106200000_cc_grants_hardening.sql).
-- They apply to objects of the role that runs the migrations, as on the project.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
