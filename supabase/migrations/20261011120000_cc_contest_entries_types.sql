-- ============ contests: only photos in the contest-entries bucket ============
-- The storage tool created contest-entries (public, 15 MB) without a type
-- restriction, and the upload policy checks only the file extension. Here the
-- bucket itself accepts only JPG, PNG and WebP (Storage rejects other
-- content types on upload), up to 15 MB. Where storage.buckets cannot be
-- changed (a local database without Storage), the migration still applies.
do $$
begin
  update storage.buckets
  set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'],
      file_size_limit = 15728640
  where id = 'contest-entries';
  if not found then
    raise notice 'contest-entries: the bucket does not exist yet; set its types when it is created (docs/contests.md)';
  end if;
exception when undefined_table or undefined_column or insufficient_privilege then
  raise notice 'contest-entries: the bucket types were not set (%). See docs/contests.md.', sqlerrm;
end
$$;
