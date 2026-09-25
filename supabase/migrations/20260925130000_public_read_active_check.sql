-- Public read policies on organizer_profiles and tours check that the owner's
-- profile is active. Inline subqueries on profiles run with the caller's
-- rights: anon has no grant on profiles (permission denied) and authenticated
-- only sees its own row (everyone else looks inactive). These security definer
-- helpers expose only the boolean.

create or replace function public.is_active_user(_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = _user_id and p.status = 'active'
  )
$$;

create or replace function public.is_active_organizer(_organizer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.organizer_profiles o
    join public.profiles p on p.id = o.user_id
    where o.id = _organizer_id and p.status = 'active'
  )
$$;

revoke all on function public.is_active_user(uuid) from public;
revoke all on function public.is_active_organizer(uuid) from public;
grant execute on function public.is_active_user(uuid) to anon, authenticated, service_role;
grant execute on function public.is_active_organizer(uuid) to anon, authenticated, service_role;

drop policy "organizers public read" on public.organizer_profiles;
create policy "organizers public read" on public.organizer_profiles for select to anon, authenticated
  using (public.is_active_user(user_id));

drop policy "tours public read" on public.tours;
create policy "tours public read" on public.tours for select to anon, authenticated
  using (
    status = 'published'
    and deleted_at is null
    and public.is_active_organizer(organizer_id)
  );
