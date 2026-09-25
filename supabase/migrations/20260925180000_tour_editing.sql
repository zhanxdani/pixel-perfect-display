-- ============ tour creation / editing by organizers ============
-- Organizers never write tours or their child tables directly: save_tour()
-- validates and stores a whole tour (with days, photos, categories and
-- locations) in one transaction, submit_tour_for_review() sends it to
-- moderation. Publishing stays with moderation (admin, stage 3).

create or replace function public.unique_tour_slug(_title text, _exclude uuid default null)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _base text := coalesce(nullif(public.slugify(_title), ''), 'tour');
  _candidate text := _base;
  _n integer := 1;
begin
  while exists (
    select 1 from public.tours t
    where t.slug = _candidate and (_exclude is null or t.id <> _exclude)
  ) loop
    _n := _n + 1;
    _candidate := _base || '-' || _n;
  end loop;
  return _candidate;
end
$$;

revoke all on function public.unique_tour_slug(text, uuid) from public, anon, authenticated;

-- Text array from a jsonb array of strings: trimmed, empties dropped, limits enforced.
create or replace function public.jsonb_text_list(_value jsonb, _max_items integer, _max_len integer, _field text)
returns text[]
language plpgsql
immutable
set search_path = public
as $$
declare
  _result text[] := '{}';
  _item text;
begin
  if _value is null or jsonb_typeof(_value) = 'null' then
    return _result;
  end if;
  if jsonb_typeof(_value) <> 'array' then
    raise exception '% must be a list', _field using errcode = '22023', hint = 'invalid_' || _field;
  end if;
  for _item in select btrim(x) from jsonb_array_elements_text(_value) as x loop
    if _item <> '' then
      if char_length(_item) > _max_len then
        raise exception '% item is too long', _field using errcode = '22023', hint = 'invalid_' || _field;
      end if;
      _result := _result || _item;
    end if;
  end loop;
  if coalesce(array_length(_result, 1), 0) > _max_items then
    raise exception 'too many % items', _field using errcode = '22023', hint = 'invalid_' || _field;
  end if;
  return _result;
end
$$;

revoke all on function public.jsonb_text_list(jsonb, integer, integer, text) from public, anon, authenticated;

-- _data keys: title, short_description, description, format, start_point,
-- end_point, duration_hours, min_participants, max_participants, price_kgs,
-- difficulty, min_age, requirements, included[], not_included[],
-- what_to_bring[], days[{title, description}], photos[url] (first = cover),
-- category_ids[], location_ids[].
create or replace function public.save_tour(_tour_id uuid, _data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _org uuid := public.my_organizer_id();
  _tour public.tours%rowtype;
  _id uuid;
  _title text := btrim(coalesce(_data ->> 'title', ''));
  _short text := nullif(btrim(coalesce(_data ->> 'short_description', '')), '');
  _descr text := nullif(btrim(coalesce(_data ->> 'description', '')), '');
  _format text := coalesce(nullif(_data ->> 'format', ''), 'group');
  _difficulty text := coalesce(nullif(_data ->> 'difficulty', ''), 'easy');
  _start text := nullif(btrim(coalesce(_data ->> 'start_point', '')), '');
  _end text := nullif(btrim(coalesce(_data ->> 'end_point', '')), '');
  _req text := nullif(btrim(coalesce(_data ->> 'requirements', '')), '');
  _duration integer;
  _min integer;
  _max integer;
  _price integer;
  _age integer;
  _included text[];
  _not_included text[];
  _bring text[];
  _photos text[];
  _photo_prefix text;
  _day jsonb;
  _n integer := 0;
  _cat uuid;
  _loc uuid;
  _i integer;
begin
  if _uid is null or _org is null then
    raise exception 'organizer profile required' using errcode = '42501';
  end if;

  begin
    _duration := nullif(_data ->> 'duration_hours', '')::integer;
    _min := nullif(_data ->> 'min_participants', '')::integer;
    _max := nullif(_data ->> 'max_participants', '')::integer;
    _price := nullif(_data ->> 'price_kgs', '')::integer;
    _age := nullif(_data ->> 'min_age', '')::integer;
  exception when others then
    raise exception 'numbers are invalid' using errcode = '22023', hint = 'invalid_number';
  end;

  if char_length(_title) < 3 or char_length(_title) > 120 then
    raise exception 'invalid title' using errcode = '22023', hint = 'invalid_title';
  end if;
  if _short is not null and char_length(_short) > 300 then
    raise exception 'short description is too long' using errcode = '22023', hint = 'invalid_short_description';
  end if;
  if _descr is not null and char_length(_descr) > 5000 then
    raise exception 'description is too long' using errcode = '22023', hint = 'invalid_description';
  end if;
  if _format not in ('individual', 'group') or _difficulty not in ('easy', 'medium', 'hard') then
    raise exception 'invalid format or difficulty' using errcode = '22023', hint = 'invalid_format';
  end if;
  if _price is null or _price < 0 or _price > 10000000 then
    raise exception 'invalid price' using errcode = '22023', hint = 'invalid_price';
  end if;
  if _duration is not null and (_duration < 1 or _duration > 24 * 60) then
    raise exception 'invalid duration' using errcode = '22023', hint = 'invalid_duration';
  end if;
  if (_min is not null and (_min < 1 or _min > 500)) or (_max is not null and (_max < 1 or _max > 500))
    or (_min is not null and _max is not null and _max < _min) then
    raise exception 'invalid participants' using errcode = '22023', hint = 'invalid_participants';
  end if;
  if _age is not null and (_age < 0 or _age > 99) then
    raise exception 'invalid min age' using errcode = '22023', hint = 'invalid_min_age';
  end if;
  if char_length(coalesce(_start, '')) > 200 or char_length(coalesce(_end, '')) > 200
    or char_length(coalesce(_req, '')) > 2000 then
    raise exception 'text is too long' using errcode = '22023', hint = 'invalid_text';
  end if;

  _included := public.jsonb_text_list(_data -> 'included', 30, 200, 'included');
  _not_included := public.jsonb_text_list(_data -> 'not_included', 30, 200, 'not_included');
  _bring := public.jsonb_text_list(_data -> 'what_to_bring', 30, 200, 'what_to_bring');
  _photos := public.jsonb_text_list(_data -> 'photos', 10, 1000, 'photos');

  -- Photos must be the caller's own uploads in the tour-media bucket.
  _photo_prefix := '/storage/v1/object/public/tour-media/' || _uid::text || '/';
  for _i in 1 .. coalesce(array_length(_photos, 1), 0) loop
    if position(_photo_prefix in _photos[_i]) = 0 then
      raise exception 'photo is not an upload of this user' using errcode = '22023', hint = 'invalid_photos';
    end if;
  end loop;

  if _data -> 'days' is not null and jsonb_typeof(_data -> 'days') not in ('array', 'null') then
    raise exception 'days must be a list' using errcode = '22023', hint = 'invalid_days';
  end if;
  if jsonb_array_length(coalesce(nullif(_data -> 'days', 'null'::jsonb), '[]'::jsonb)) > 30 then
    raise exception 'too many days' using errcode = '22023', hint = 'invalid_days';
  end if;

  if _tour_id is null then
    insert into public.tours (organizer_id, slug, title, price_kgs, status)
    values (_org, public.unique_tour_slug(_title), _title, _price, 'draft')
    returning * into _tour;
  else
    select * into _tour from public.tours
    where id = _tour_id and organizer_id = _org and deleted_at is null
    for update;
    if not found then
      raise exception 'tour not found' using errcode = 'P0002';
    end if;
  end if;
  _id := _tour.id;

  update public.tours set
    title = _title,
    short_description = _short,
    description = _descr,
    format = _format,
    start_point = _start,
    end_point = _end,
    duration_hours = _duration,
    min_participants = _min,
    max_participants = _max,
    price_kgs = _price,
    difficulty = _difficulty,
    min_age = _age,
    included = _included,
    not_included = _not_included,
    what_to_bring = _bring,
    requirements = _req,
    -- A moderated tour that is edited goes back to moderation.
    status = case when _tour.status in ('published', 'hidden') then 'pending_review' else _tour.status end,
    edited_after_review = case
      when _tour.status in ('published', 'hidden') then true
      else _tour.edited_after_review end
  where id = _id;

  delete from public.tour_days where tour_id = _id;
  for _day in select * from jsonb_array_elements(coalesce(nullif(_data -> 'days', 'null'::jsonb), '[]'::jsonb)) loop
    if nullif(btrim(coalesce(_day ->> 'title', '')), '') is null
      and nullif(btrim(coalesce(_day ->> 'description', '')), '') is null then
      continue;
    end if;
    if char_length(coalesce(_day ->> 'title', '')) > 200
      or char_length(coalesce(_day ->> 'description', '')) > 3000 then
      raise exception 'day text is too long' using errcode = '22023', hint = 'invalid_days';
    end if;
    _n := _n + 1;
    insert into public.tour_days (tour_id, day_number, title, description)
    values (_id, _n,
      nullif(btrim(coalesce(_day ->> 'title', '')), ''),
      nullif(btrim(coalesce(_day ->> 'description', '')), ''));
  end loop;

  delete from public.tour_media where tour_id = _id;
  for _i in 1 .. coalesce(array_length(_photos, 1), 0) loop
    insert into public.tour_media (tour_id, url, is_cover, sort_order)
    values (_id, _photos[_i], _i = 1, _i - 1);
  end loop;

  delete from public.tour_categories where tour_id = _id;
  for _cat in
    select distinct c.id
    from jsonb_array_elements_text(coalesce(nullif(_data -> 'category_ids', 'null'::jsonb), '[]'::jsonb)) as x(v)
    join public.categories c on c.id::text = x.v and c.is_active
  loop
    insert into public.tour_categories (tour_id, category_id) values (_id, _cat);
  end loop;

  delete from public.tour_locations where tour_id = _id;
  for _loc in
    select distinct l.id
    from jsonb_array_elements_text(coalesce(nullif(_data -> 'location_ids', 'null'::jsonb), '[]'::jsonb)) as x(v)
    join public.locations l on l.id::text = x.v
  loop
    insert into public.tour_locations (tour_id, location_id) values (_id, _loc);
  end loop;

  return _id;
end
$$;

revoke all on function public.save_tour(uuid, jsonb) from public, anon;
grant execute on function public.save_tour(uuid, jsonb) to authenticated;

-- Draft or rejected tour -> pending_review, once it is complete enough.
create or replace function public.submit_tour_for_review(_tour_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _tour public.tours%rowtype;
begin
  select * into _tour from public.tours
  where id = _tour_id and organizer_id = public.my_organizer_id() and deleted_at is null
  for update;
  if not found then
    raise exception 'tour not found' using errcode = 'P0002';
  end if;
  if _tour.status not in ('draft', 'rejected') then
    raise exception 'tour cannot be submitted from status %', _tour.status
      using errcode = '42501', hint = 'transition_not_allowed';
  end if;
  if _tour.short_description is null or _tour.description is null
    or _tour.duration_hours is null or _tour.max_participants is null then
    raise exception 'tour is incomplete' using errcode = '22023', hint = 'incomplete';
  end if;
  if not exists (select 1 from public.tour_media m where m.tour_id = _tour.id) then
    raise exception 'tour needs a photo' using errcode = '22023', hint = 'no_photos';
  end if;
  if not exists (select 1 from public.tour_locations l where l.tour_id = _tour.id) then
    raise exception 'tour needs a location' using errcode = '22023', hint = 'no_locations';
  end if;

  update public.tours set status = 'pending_review', rejection_reason = null where id = _tour.id;
end
$$;

revoke all on function public.submit_tour_for_review(uuid) from public, anon;
grant execute on function public.submit_tour_for_review(uuid) to authenticated;

-- ============ storage: tour photos ============
-- The bucket itself is created with Lovable's storage tool (public, 5 MB,
-- image/jpeg, image/png, image/webp); files live under "<user id>/...".
create policy "tour media public read" on storage.objects for select to anon, authenticated
  using (bucket_id = 'tour-media');

create policy "tour media own insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'tour-media' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "tour media own update" on storage.objects for update to authenticated
  using (bucket_id = 'tour-media' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'tour-media' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "tour media own delete" on storage.objects for delete to authenticated
  using (bucket_id = 'tour-media' and (storage.foldername(name))[1] = auth.uid()::text);
