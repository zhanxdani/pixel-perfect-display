-- ============ auth: profile row on sign-up ============
-- The role comes from sign-up metadata. Only 'tourist' and 'organizer' are
-- accepted; anything else (including 'admin') falls back to 'tourist'.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _role text := coalesce(new.raw_user_meta_data ->> 'role', 'tourist');
  _name text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'name', '')), '');
begin
  if _role not in ('tourist', 'organizer') then
    _role := 'tourist';
  end if;

  insert into public.profiles (id, role, name)
  values (new.id, _role, left(_name, 120))
  on conflict (id) do nothing;

  return new;
end
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill users created before this trigger existed.
insert into public.profiles (id, role, name)
select
  u.id,
  case when u.raw_user_meta_data ->> 'role' in ('tourist', 'organizer')
    then u.raw_user_meta_data ->> 'role' else 'tourist' end,
  left(nullif(btrim(coalesce(u.raw_user_meta_data ->> 'name', '')), ''), 120)
from auth.users u
on conflict (id) do nothing;

-- ============ profiles: own-row access ============
-- Column-level grants: role and status are readable but never writable by users.
grant select on public.profiles to authenticated;
grant update (name, avatar_url, phone) on public.profiles to authenticated;

create policy "profiles own read" on public.profiles for select to authenticated
  using (id = auth.uid());

create policy "profiles own update" on public.profiles for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());
