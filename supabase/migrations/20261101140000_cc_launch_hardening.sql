-- ============ launch hardening: file types in user buckets, organizer account deletion ============
--
-- 1) The public buckets avatars, organizer-logos and tour-media accepted any
--    file type from a signed-in user (only the folder had to be their own):
--    an SVG or HTML put there is served from the project's storage origin.
--    The site itself uploads only JPG, PNG and WebP (ProfilePage,
--    OrganizerProfileForm, uploadTourPhoto). As for contest-entries
--    (0010_cc_contest_photos_only.sql), Lovable Cloud cannot limit the bucket
--    itself, so the upload rules check the file name's extension and the
--    content type Storage records in metadata.mimetype (null before the
--    upload, set when the file is saved). Updates follow the same rule.
--    site-media is admin-only and holds videos too: unchanged.
--
-- 2) delete_own_account() failed for every organizer whose tours ever had a
--    booking: auth.users → profiles → organizer_profiles → tours cascade,
--    and bookings.tour_id is «on delete restrict». Now:
--    * an organizer with open bookings (new, accepted) on their tours cannot
--      leave: tourists would be left without an answer. The error names it
--      (organizer_open_bookings), the page shows how to proceed;
--    * closed bookings (completed, rejected, cancelled) of the organizer's
--      tours are deleted with the account, and with them the reviews they
--      carried: the tours and the organizer page disappear anyway. The
--      tourist's trips keep only the trips of organizers who are still here.
--    Everything else cascades or is set null as before.

-- ---------- 1) file types ----------
drop policy if exists "avatars own insert" on storage.objects;
create policy "avatars own insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid())
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
    and (metadata is null
         or lower(metadata ->> 'mimetype') in ('image/jpeg', 'image/png', 'image/webp'))
  );

drop policy if exists "avatars own update" on storage.objects;
create policy "avatars own update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid()))
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid())
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
    and (metadata is null
         or lower(metadata ->> 'mimetype') in ('image/jpeg', 'image/png', 'image/webp'))
  );

drop policy if exists "organizer logos own insert" on storage.objects;
create policy "organizer logos own insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'organizer-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid())
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
    and (metadata is null
         or lower(metadata ->> 'mimetype') in ('image/jpeg', 'image/png', 'image/webp'))
  );

drop policy if exists "organizer logos own update" on storage.objects;
create policy "organizer logos own update" on storage.objects for update to authenticated
  using (bucket_id = 'organizer-logos' and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid()))
  with check (
    bucket_id = 'organizer-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid())
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
    and (metadata is null
         or lower(metadata ->> 'mimetype') in ('image/jpeg', 'image/png', 'image/webp'))
  );

drop policy if exists "tour media own insert" on storage.objects;
create policy "tour media own insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'tour-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid())
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
    and (metadata is null
         or lower(metadata ->> 'mimetype') in ('image/jpeg', 'image/png', 'image/webp'))
  );

drop policy if exists "tour media own update" on storage.objects;
create policy "tour media own update" on storage.objects for update to authenticated
  using (bucket_id = 'tour-media' and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid()))
  with check (
    bucket_id = 'tour-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid())
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
    and (metadata is null
         or lower(metadata ->> 'mimetype') in ('image/jpeg', 'image/png', 'image/webp'))
  );

-- ---------- 2) account deletion ----------
create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _organizer_id uuid;
begin
  if exists (select 1 from public.profiles p where p.id = _uid and p.is_admin) then
    raise exception 'admin_account_delete: Аккаунт администратора здесь удалить нельзя'
      using errcode = '42501', hint = 'admin';
  end if;

  select o.id into _organizer_id from public.organizer_profiles o where o.user_id = _uid;
  if _organizer_id is not null then
    -- Nobody is left waiting: open requests on the organizer's tours block the deletion.
    if exists (
      select 1 from public.bookings b
      join public.tours t on t.id = b.tour_id
      where t.organizer_id = _organizer_id and b.status in ('new', 'accepted')
    ) then
      raise exception 'organizer_open_bookings: Сначала закройте открытые заявки на ваши туры: ответьте на новые и завершите или отмените подтверждённые'
        using errcode = '42501', hint = 'organizer_open_bookings';
    end if;
    -- Closed requests go with the tours (bookings.tour_id is «on delete restrict»);
    -- their reviews follow by cascade.
    delete from public.bookings b
    where b.tour_id in (select t.id from public.tours t where t.organizer_id = _organizer_id);
  end if;

  delete from auth.users where id = _uid;
end
$$;
revoke all on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;
