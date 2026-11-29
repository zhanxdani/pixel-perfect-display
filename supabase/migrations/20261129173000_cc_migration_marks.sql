-- Migration marks: which migrations of this repository the database has
-- (docs/deploy.md, «База»).
--
-- Production got its migrations under other names (0025_…, 0035_cc_social_part1,
-- roadmap.md), so `supabase migration list` cannot be compared with the files.
-- From this migration on, every file in supabase/migrations ends with an insert
-- of its own name here (scripts/migration-marks-guard.mjs checks that in
-- «Checks»). Before `wrangler deploy` the Deploy workflow reads the marks
-- (scripts/migrations-applied.mjs) and stops while one is missing: the site
-- stays on its previous version until the migration it needs is applied.
--
--   * cc_migration_marks — one row per applied migration: its file name without
--     «.sql». Earlier migrations get no mark: the check starts here.
--   * cc_migration_marks() — the names, sorted; for the service key only.
--
-- The mark is the last statement: the SQL editor runs a file as one
-- transaction, so a migration that fails part-way leaves no mark. Running this
-- again changes nothing.

create table if not exists public.cc_migration_marks (
  name text primary key,
  applied_at timestamptz not null default now()
);

alter table public.cc_migration_marks enable row level security;
revoke all on public.cc_migration_marks from anon, authenticated;

create or replace function public.cc_migration_marks()
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(name order by name), '{}') from public.cc_migration_marks
$$;

revoke all on function public.cc_migration_marks() from public, anon, authenticated;
grant execute on function public.cc_migration_marks() to service_role;

insert into public.cc_migration_marks(name) values ('20261129173000_cc_migration_marks') on conflict do nothing;
