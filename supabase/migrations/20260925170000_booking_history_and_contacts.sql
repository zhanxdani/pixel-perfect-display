-- ============ booking status history ============
-- Filled by a trigger on bookings, so create_booking() and
-- change_booking_status() stay the only writers and need no changes.
create table public.booking_status_history (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  from_status text,
  to_status text not null,
  reason text,
  changed_by uuid references auth.users(id) on delete set null,
  changed_by_role text check (changed_by_role in ('tourist', 'organizer', 'system')),
  created_at timestamptz not null default now()
);
create index booking_status_history_booking_idx
  on public.booking_status_history(booking_id, created_at);

grant select on public.booking_status_history to authenticated;
grant all on public.booking_status_history to service_role;
alter table public.booking_status_history enable row level security;

-- Visible exactly when the booking itself is visible to the caller
-- (the subquery runs under the bookings RLS policies).
create policy "booking history read" on public.booking_status_history
  for select to authenticated
  using (exists (select 1 from public.bookings b where b.id = booking_status_history.booking_id));

create or replace function public.log_booking_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _role text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;

  _role := case
    when _uid is null then 'system'
    when _uid = new.tourist_id then 'tourist'
    when _uid = public.tour_owner_id(new.tour_id) then 'organizer'
    else 'system'
  end;

  insert into public.booking_status_history
    (booking_id, from_status, to_status, reason, changed_by, changed_by_role)
  values (
    new.id,
    case when tg_op = 'UPDATE' then old.status end,
    new.status,
    case when new.status in ('rejected', 'cancelled') then new.cancel_reason end,
    _uid,
    _role
  );
  return new;
end
$$;

revoke all on function public.log_booking_status() from public, anon, authenticated;

create trigger bookings_log_status
  after insert or update of status on public.bookings
  for each row execute function public.log_booking_status();

-- Backfill: creation entry for every booking, plus its current status if it moved on.
insert into public.booking_status_history
  (booking_id, from_status, to_status, reason, changed_by_role, created_at)
select b.id, null, 'new', null, 'system', b.created_at
from public.bookings b;

insert into public.booking_status_history
  (booking_id, from_status, to_status, reason, changed_by_role, created_at)
select b.id, 'new', b.status,
  case when b.status in ('rejected', 'cancelled') then b.cancel_reason end,
  'system', greatest(b.created_at, coalesce(b.status_changed_at, b.updated_at))
from public.bookings b
where b.status <> 'new';

-- ============ organizer contacts for the tourist ============
-- Contacts (phone / WhatsApp / Telegram) of the organizer, returned only for
-- the caller's own bookings in status accepted or completed.
create or replace function public.my_booking_organizer_contacts()
returns table (
  booking_id uuid,
  organizer_name text,
  phone text,
  whatsapp text,
  telegram text
)
language sql
stable
security definer
set search_path = public
as $$
  select b.id, o.display_name, o.phone, o.whatsapp, o.telegram
  from public.bookings b
  join public.tours t on t.id = b.tour_id
  join public.organizer_profiles o on o.id = t.organizer_id
  where b.tourist_id = auth.uid()
    and b.status in ('accepted', 'completed')
$$;

revoke all on function public.my_booking_organizer_contacts() from public, anon;
grant execute on function public.my_booking_organizer_contacts() to authenticated;
