-- ============ security: who can read stored files and hidden hero slides ============
-- Lovable's security scan, 13.10.2026: «file storage rules don't tie files to
-- their owner» (4 rules) and «access rules let everyone through».
--
-- The public buckets avatars, organizer-logos, contest-entries and site-media
-- are shown on the site through public URLs, and public URLs do not check
-- these rules. A SELECT rule for everyone only let anyone LIST every file of
-- a bucket through the storage API: photos of rejected or never-submitted
-- contest entries, and user ids in the paths. Now (like tour-media already):
--   * avatars, organizer-logos — a person reads their own folder;
--   * contest-entries — their own folder ({contest}/{user}/…), admins all;
--   * site-media — admins (they manage it).
-- The app lists only the person's own folder (old avatar / logo files), and
-- deleting one's own files keeps working (a delete needs SELECT on the file).
--
-- Home hero slides: everyone could read hidden (draft) slides too. Now
-- everyone reads the active ones, admins all; the home page shows only
-- active slides anyway. Categories, regions, locations and the hero settings
-- stay readable by everyone: public reference data of the catalog, read-only.

drop policy if exists "avatars public read" on storage.objects;
create policy "avatars own read" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "organizer logos public read" on storage.objects;
create policy "organizer logos own read" on storage.objects for select to authenticated
  using (bucket_id = 'organizer-logos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "contest entries public read" on storage.objects;
create policy "contest entries own read" on storage.objects for select to authenticated
  using (
    bucket_id = 'contest-entries'
    and ((storage.foldername(name))[2] = auth.uid()::text or public.contest_is_admin())
  );

drop policy if exists "site media public read" on storage.objects;
create policy "site media admin read" on storage.objects for select to authenticated
  using (bucket_id = 'site-media' and public.is_admin());

-- Two rules (they add up): guests may not call is_admin(), so theirs has no call.
drop policy if exists "home hero slides read" on public.home_hero_slides;
create policy "home hero slides read" on public.home_hero_slides for select to anon, authenticated
  using (is_active);
create policy "home hero slides admin read" on public.home_hero_slides for select to authenticated
  using (public.is_admin());
