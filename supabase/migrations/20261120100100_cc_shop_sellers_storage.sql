-- «Всё для туристов», the shop mode (docs/shop.md, «Режим магазина»): the
-- files. A file of its own, so that the tables and functions of
-- 20261120100000_cc_shop_sellers.sql do not depend on the rights to change
-- storage policies.
--
--   * shop-media — PUBLIC: photos of things and logos. A shop (and the staff)
--     upload to their own folder, «<user id>/<uuid>.<ext>»: JPG, PNG or WebP,
--     10 MB. Nobody lists another account's folder; the staff may. A file a
--     thing or a shop carries cannot be deleted (shop_media_used) — the site
--     would show a hole; any other is deleted by its owner or by the staff.
--   * shop-documents — PRIVATE: the document of «Стать продавцом», personal
--     data. The applicant uploads to their own folder (JPG, PNG or PDF, 10 MB)
--     and may delete a file no application carries yet. The staff open a
--     document by a signed link and delete the one of a rejected application.
--     Nobody else reads the bucket.
--
-- No policy lets anyone overwrite a file. Running this again changes nothing.

-- The buckets: here where the database lets a migration make them (the
-- project's own Supabase); the local stand of e2e has no storage.buckets.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
      ('shop-media', 'shop-media', true, 10485760, array['image/jpeg', 'image/png', 'image/webp']),
      ('shop-documents', 'shop-documents', false, 10485760, array['image/jpeg', 'image/png', 'application/pdf'])
    on conflict (id) do nothing;
  end if;
end
$$;

-- ---------- shop-media ----------
drop policy if exists "shop media own insert" on storage.objects;
create policy "shop media own insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'shop-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (public.shop_is_seller() or public.is_moderator())
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
    and (metadata is null
         or lower(metadata ->> 'mimetype') in ('image/jpeg', 'image/png', 'image/webp'))
  );

drop policy if exists "shop media read" on storage.objects;
create policy "shop media read" on storage.objects for select to authenticated
  using (
    bucket_id = 'shop-media'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_moderator())
  );

drop policy if exists "shop media delete" on storage.objects;
create policy "shop media delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'shop-media'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_moderator())
    and not public.shop_media_used(name)
  );

-- ---------- shop-documents ----------
drop policy if exists "shop documents own insert" on storage.objects;
create policy "shop documents own insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'shop-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid())
    and public.shop_document_type(storage.extension(name)) is not null
    and (metadata is null
         or lower(metadata ->> 'mimetype') = public.shop_document_type(storage.extension(name)))
  );

drop policy if exists "shop documents read" on storage.objects;
create policy "shop documents read" on storage.objects for select to authenticated
  using (
    bucket_id = 'shop-documents'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_moderator())
  );

drop policy if exists "shop documents delete" on storage.objects;
create policy "shop documents delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'shop-documents'
    and (
      ((storage.foldername(name))[1] = auth.uid()::text and public.shop_document_state(name) is null)
      or (public.is_moderator() and coalesce(public.shop_document_state(name), 'rejected') = 'rejected')
    )
  );
