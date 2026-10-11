-- ============ contests: only photos in contest-entries ============
-- Lovable Cloud does not let migrations change bucket settings
-- (storage.buckets.allowed_mime_types), and its storage tool cannot limit
-- file types, so the bucket itself accepts any type (15 MB is set with the
-- tool). Two checks instead:
--   * the upload rule also checks the content type Storage records for the
--     file (metadata.mimetype): JPG, PNG or WebP. Storage first checks the
--     rule without metadata (before the upload), then with it when it saves
--     the uploaded file, so null passes the first check only;
--   * submit_contest_entry() accepts only a file whose recorded type is
--     JPG, PNG or WebP (null: files created without Storage, e.g. in tests).
-- The same as 0007_cc_contests.sql otherwise; the policy and the function
-- are replaced, nothing else changes.

drop policy if exists "contest entries own insert" on storage.objects;
create policy "contest entries own insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'contest-entries'
    and (storage.foldername(name))[2] = auth.uid()::text
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
    and (metadata is null
         or lower(metadata ->> 'mimetype') in ('image/jpeg', 'image/png', 'image/webp'))
  );

-- An entry: the photo is already uploaded to contest-entries/{contest}/{me}/{uuid}.{ext}
-- (as in 0007_cc_contests.sql, plus the recorded file type).
create or replace function public.submit_contest_entry(
  p_contest_id uuid,
  p_photo_path text,
  p_width integer,
  p_height integer,
  p_title text default null,
  p_story text default null,
  p_location_id uuid default null,
  p_instagram_post_url text default null,
  p_accept_rules boolean default false,
  p_accept_license boolean default false,
  p_confirm_adult boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _c public.contests%rowtype;
  _reason text;
  _post text;
  _path text := btrim(coalesce(p_photo_path, ''));
  _title text := nullif(btrim(coalesce(p_title, '')), '');
  _story text := nullif(btrim(coalesce(p_story, '')), '');
  _id uuid;
begin
  select * into _c from public.contests where id = p_contest_id;
  if not found or (_c.status = 'draft' and not public.is_admin()) then
    perform public.contest_raise('contest_not_found');
  end if;
  -- One submission at a time per person and contest (the entry limit).
  perform pg_advisory_xact_lock(hashtextextended('contest-entry:' || p_contest_id || ':' || _uid, 0));

  _reason := public.contest_submit_block_reason(_c, _uid);
  if _reason is not null then
    perform public.contest_raise(_reason);
  end if;

  if nullif(btrim(coalesce(p_instagram_post_url, '')), '') is null then
    if _c.require_instagram_post then
      perform public.contest_raise('contest_post_required');
    end if;
  else
    _post := public.instagram_normalize_post_url(p_instagram_post_url);
    if _post is null then
      perform public.contest_raise('contest_post_invalid');
    end if;
  end if;

  if _path !~ ('^' || p_contest_id::text || '/' || _uid::text
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$')
    or not exists (select 1 from storage.objects o where o.bucket_id = 'contest-entries' and o.name = _path
                   and (o.metadata is null
                        or lower(o.metadata ->> 'mimetype') in ('image/jpeg', 'image/png', 'image/webp')))
    or exists (select 1 from public.contest_entries e where e.photo_path = _path) then
    perform public.contest_raise('contest_photo_invalid');
  end if;
  if p_width is null or p_height is null or p_width < 1 or p_height < 1
    or p_width > 20000 or p_height > 20000 then
    perform public.contest_raise('contest_photo_invalid');
  end if;
  if p_width < _c.min_photo_width then
    perform public.contest_raise('contest_photo_too_small');
  end if;

  if not coalesce(p_accept_rules, false) or not coalesce(p_accept_license, false) then
    perform public.contest_raise('contest_consent_required');
  end if;
  if _c.require_adult and not coalesce(p_confirm_adult, false) then
    perform public.contest_raise('contest_adult_required');
  end if;
  if char_length(coalesce(_title, '')) > 80 or char_length(coalesce(_story, '')) > 500 then
    perform public.contest_raise('contest_invalid_text');
  end if;
  if p_location_id is not null and not exists (select 1 from public.locations l where l.id = p_location_id) then
    perform public.contest_raise('contest_location_invalid');
  end if;

  insert into public.contest_entries (
    contest_id, user_id, photo_path, photo_width, photo_height, title, story, location_id,
    instagram_post_url, instagram_handle_snapshot, status, consent_rules_at, consent_license_at,
    adult_confirmed_at, approved_at
  ) values (
    _c.id, _uid, _path, p_width, p_height, _title, _story, p_location_id,
    _post, (select instagram_handle from public.profiles where id = _uid),
    case when _c.premoderate_entries then 'pending' else 'approved' end,
    now(), now(),
    case when coalesce(p_confirm_adult, false) then now() end,
    case when _c.premoderate_entries then null else now() end
  )
  returning id into _id;
  return _id;
end
$$;
