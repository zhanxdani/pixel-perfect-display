-- ============ dual-mode accounts: access audit fixes ============
-- Found by the access audit (docs/dual-mode.md, «Аудит прав»).

-- 1. Tours change only through the functions.
-- The owner could UPDATE the content columns of a tour directly, and so edit a
-- published tour without sending it back to moderation (save_tour() moves
-- published and hidden tours to pending_review). The interface never updates
-- tours directly: save_tour, submit_tour_for_review, set_tour_hidden and
-- soft_delete_tour are security definer and keep working.
drop policy "tours own update" on public.tours;
revoke update on public.tours from authenticated;

-- 2. Organizer profiles are created only through become_organizer(), which
-- validates the input and switches the account to the organizer mode.
drop policy "organizers own insert" on public.organizer_profiles;
revoke insert on public.organizer_profiles from authenticated;

-- 3. A blocked organizer no longer sees the bookings on their tours (tourists'
-- contacts); the booking status history follows the bookings policies.
drop policy "bookings organizer read" on public.bookings;
create policy "bookings organizer read" on public.bookings for select to authenticated
  using (public.tour_owner_id(tour_id) = auth.uid() and public.is_active_user(auth.uid()));

-- 4. A blocked tourist no longer gets organizers' contacts.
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
    and public.is_active_user(auth.uid())
$$;

-- 5. Files: a blocked account cannot delete either.
drop policy "avatars own delete" on storage.objects;
create policy "avatars own delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid()));

drop policy "organizer logos own delete" on storage.objects;
create policy "organizer logos own delete" on storage.objects for delete to authenticated
  using (bucket_id = 'organizer-logos' and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid()));

drop policy "tour media own delete" on storage.objects;
create policy "tour media own delete" on storage.objects for delete to authenticated
  using (bucket_id = 'tour-media' and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid()));

-- 6. Tour photos: anyone could list the whole tour-media bucket through the
-- Storage API and find the photos of other organizers' drafts. The bucket is
-- public, so photos still open by their public URL; listing is limited to the
-- caller's own folder (the only listing the interface does).
drop policy "tour media public read" on storage.objects;
create policy "tour media own read" on storage.objects for select to authenticated
  using (bucket_id = 'tour-media' and (storage.foldername(name))[1] = auth.uid()::text);
