-- Read-only check of a live database after the dual-mode migrations
-- (cc_dual_mode, cc_dual_mode_cleanup, cc_dual_mode_audit_fixes): the legacy
-- role is gone and existing organizers and admins keep their access.
-- Everything is rolled back. Run it right after applying the migrations:
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_dual_mode_migration_check.sql

begin;

do $$
declare
  _n integer;
  _u record;
  _ok boolean;
begin
  -- The legacy role is gone.
  if exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'role') then
    raise exception 'FAIL: profiles.role still exists';
  end if;
  if exists (select 1 from pg_proc where proname = 'admin_set_user_role') then
    raise exception 'FAIL: admin_set_user_role still exists';
  end if;
  raise notice 'PASS profiles.role and admin_set_user_role are removed';

  -- At least one active admin is left.
  select count(*) into _n from public.profiles where is_admin and status = 'active';
  if _n = 0 then raise exception 'FAIL: no active admin'; end if;
  raise notice 'PASS % active admin(s)', _n;

  -- The organizer mode is only possible with an organizer profile... except
  -- for accounts that signed up as organizers and have not finished the setup.
  select count(*) into _n from public.profiles p
  where p.active_mode = 'organizer'
    and not exists (select 1 from public.organizer_profiles o where o.user_id = p.id)
    and p.created_at < now() - interval '30 days';
  raise notice 'INFO % old accounts in the organizer mode without an organizer profile', _n;

  -- Access, checked as each user (auth.uid() reads the JWT subject).
  for _u in
    select p.id, p.is_admin, p.status,
      exists (select 1 from public.organizer_profiles o where o.user_id = p.id) as has_org
    from public.profiles p
    where p.is_admin or exists (select 1 from public.organizer_profiles o where o.user_id = p.id)
  loop
    perform set_config('request.jwt.claim.sub', _u.id::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', _u.id)::text, true);
    if _u.is_admin then
      _ok := public.is_admin() = (_u.status = 'active');
      if not _ok then raise exception 'FAIL: admin % lost admin access', _u.id; end if;
    end if;
    if _u.has_org then
      _ok := public.is_organizer() and public.current_organizer_id() is not null
        and (public.my_organizer_id() is not null) = (_u.status = 'active');
      if not _ok then raise exception 'FAIL: organizer % lost organizer access', _u.id; end if;
    end if;
  end loop;
  raise notice 'PASS former admins and organizers keep their access';

  -- Tours of active organizers stay public.
  select count(*) into _n from public.tours t
  join public.organizer_profiles o on o.id = t.organizer_id
  join public.profiles p on p.id = o.user_id
  where t.status = 'published' and t.deleted_at is null and p.status = 'active'
    and not public.is_active_organizer(t.organizer_id);
  if _n > 0 then raise exception 'FAIL: % published tours dropped out of the catalog', _n; end if;
  raise notice 'PASS published tours of active organizers stay in the catalog';
end
$$;

rollback;
