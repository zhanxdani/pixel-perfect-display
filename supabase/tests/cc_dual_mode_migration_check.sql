-- Checks the data transfer of the cc_dual_mode migration (20260929215259_9fb03889-a7ae-4ece-8827-10ce57aa1ba2.sql) on existing
-- accounts (scenario 7: former organizers and admins keep their access).
-- Read-only (rolled back). Run it right after applying the migration:
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_dual_mode_migration_check.sql
--
-- The active_mode check holds only until users start switching modes.

begin;

do $$
declare
  _n integer;
  _u record;
  _ok boolean;
begin
  -- Former admins carry the flag.
  select count(*) into _n from public.profiles where role = 'admin' and not is_admin;
  if _n > 0 then raise exception 'FAIL: % admins without is_admin', _n; end if;
  raise notice 'PASS every role = admin has is_admin = true';

  -- Accounts with an organizer profile start in the organizer mode.
  select count(*) into _n from public.profiles p
  where exists (select 1 from public.organizer_profiles o where o.user_id = p.id)
    and p.active_mode <> 'organizer';
  if _n > 0 then raise exception 'FAIL: % organizers not in organizer mode', _n; end if;
  raise notice 'PASS every organizer profile owner has active_mode = organizer';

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
