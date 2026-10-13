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