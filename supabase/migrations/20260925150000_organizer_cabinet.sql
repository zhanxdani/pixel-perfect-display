-- ============ slug helper ============
-- Latin slug from a Russian/Kyrgyz/Latin title: transliterate, lowercase,
-- collapse everything else into single dashes.
create or replace function public.slugify(_value text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  s text := lower(coalesce(_value, ''));
begin
  s := replace(s, 'ё', 'e');
  s := replace(s, 'ж', 'zh');
  s := replace(s, 'х', 'kh');
  s := replace(s, 'ц', 'ts');
  s := replace(s, 'ч', 'ch');
  s := replace(s, 'ш', 'sh');
  s := replace(s, 'щ', 'shch');
  s := replace(s, 'ю', 'yu');
  s := replace(s, 'я', 'ya');
  s := replace(s, 'ң', 'ng');
  s := translate(s, 'абвгдезийклмнопрстуфыэөүъь', 'abvgdeziiklmnoprstufyeou');
  s := regexp_replace(s, '[^a-z0-9]+', '-', 'g');
  s := btrim(s, '-');
  return left(s, 60);
end
$$;

-- ============ organizer_profiles: slug on insert ============
create or replace function public.organizer_profiles_set_slug()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _base text;
  _candidate text;
  _n integer := 1;
begin
  if new.slug is not null and new.slug <> '' then
    return new;
  end if;
  _base := public.slugify(new.display_name);
  if _base = '' then
    _base := 'organizer';
  end if;
  _candidate := _base;
  while exists (select 1 from public.organizer_profiles where slug = _candidate) loop
    _n := _n + 1;
    _candidate := _base || '-' || _n;
  end loop;
  new.slug := _candidate;
  return new;
end
$$;

revoke all on function public.organizer_profiles_set_slug() from public, anon, authenticated;

create trigger organizer_profiles_set_slug before insert on public.organizer_profiles
  for each row execute function public.organizer_profiles_set_slug();

-- ============ organizer_profiles: owner access ============
-- Contacts (phone/whatsapp/telegram) stay out of the public column grant;
-- the owner reads the full row through get_my_organizer_profile().
grant insert (user_id, display_name, type, description, logo_url, region_id, city,
  phone, whatsapp, telegram)
  on public.organizer_profiles to authenticated;
grant update (display_name, type, description, logo_url, region_id, city,
  phone, whatsapp, telegram)
  on public.organizer_profiles to authenticated;

create policy "organizers own insert" on public.organizer_profiles for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'organizer' and p.status = 'active'
    )
  );

create policy "organizers own update" on public.organizer_profiles for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

alter table public.organizer_profiles
  add constraint organizer_profiles_description_len check (char_length(description) <= 1000);

create or replace function public.my_organizer_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.organizer_profiles where user_id = auth.uid()
$$;

create or replace function public.get_my_organizer_profile()
returns setof public.organizer_profiles
language sql
stable
security definer
set search_path = public
as $$
  select * from public.organizer_profiles where user_id = auth.uid()
$$;

-- ============ tours: owner access ============
-- Organizers see all their non-deleted tours in any status and may edit the
-- content columns. status, published_at, rejection_reason, promotion and
-- rating columns are not granted, so an organizer can never publish a tour
-- directly; visibility and soft delete go through the functions below.
create policy "tours own read" on public.tours for select to authenticated
  using (organizer_id = public.my_organizer_id() and deleted_at is null);

grant update (title, short_description, description, format, start_point, end_point,
  duration_hours, min_participants, max_participants, price_kgs, difficulty, min_age,
  included, not_included, what_to_bring, requirements)
  on public.tours to authenticated;

create policy "tours own update" on public.tours for update to authenticated
  using (organizer_id = public.my_organizer_id() and deleted_at is null)
  with check (organizer_id = public.my_organizer_id());

-- Hide a published tour, or show again a tour that moderation already
-- published (published_at is set). Never publishes anything new.
create or replace function public.set_tour_hidden(_tour_id uuid, _hidden boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _org uuid := public.my_organizer_id();
  _tour public.tours%rowtype;
begin
  select * into _tour from public.tours
  where id = _tour_id and organizer_id = _org and deleted_at is null
  for update;
  if not found then
    raise exception 'tour not found' using errcode = 'P0002';
  end if;

  if _hidden then
    if _tour.status <> 'published' then
      raise exception 'only published tours can be hidden' using errcode = '22023';
    end if;
    update public.tours set status = 'hidden' where id = _tour_id;
  else
    if _tour.status <> 'hidden' or _tour.published_at is null or _tour.edited_after_review then
      raise exception 'tour cannot be shown without moderation' using errcode = '22023';
    end if;
    update public.tours set status = 'published' where id = _tour_id;
  end if;
end
$$;

create or replace function public.soft_delete_tour(_tour_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.tours set deleted_at = now()
  where id = _tour_id and organizer_id = public.my_organizer_id() and deleted_at is null;
  if not found then
    raise exception 'tour not found' using errcode = 'P0002';
  end if;
end
$$;

-- ============ organizer dashboard ============
create or replace function public.organizer_dashboard_stats()
returns table (
  total_tours bigint,
  published_tours bigint,
  new_bookings bigint,
  bookings_30d bigint,
  average_rating numeric,
  total_reviews bigint
)
language sql
stable
security definer
set search_path = public
as $$
  with org as (
    select id from public.organizer_profiles where user_id = auth.uid()
  ),
  own_reviews as (
    select r.rating from public.reviews r, org
    where r.organizer_id = org.id and r.status = 'published'
  ),
  own_tours as (
    select t.id, t.status from public.tours t, org
    where t.organizer_id = org.id and t.deleted_at is null
  )
  select
    (select count(*) from own_tours),
    (select count(*) from own_tours where status = 'published'),
    (select count(*) from public.bookings b
      where b.tour_id in (select id from own_tours) and b.status = 'new'),
    (select count(*) from public.bookings b
      where b.tour_id in (select id from own_tours) and b.created_at >= now() - interval '30 days'),
    (select round(avg(rating), 1) from own_reviews),
    (select count(*) from own_reviews)
  from org
$$;

-- Reviews about the caller's tours, newest first, with the tour title and
-- the author's display name (profiles are otherwise private).
create or replace function public.organizer_reviews(_limit integer default 50)
returns table (
  id uuid,
  rating integer,
  text text,
  organizer_reply text,
  created_at timestamptz,
  tour_id uuid,
  tour_title text,
  author_name text
)
language sql
stable
security definer
set search_path = public
as $$
  select r.id, r.rating, r.text, r.organizer_reply, r.created_at,
         t.id, t.title, p.name
  from public.reviews r
  join public.tours t on t.id = r.tour_id
  left join public.profiles p on p.id = r.tourist_id
  where r.organizer_id = public.my_organizer_id()
    and r.status = 'published'
  order by r.created_at desc
  limit least(greatest(coalesce(_limit, 50), 1), 200)
$$;

revoke all on function public.my_organizer_id() from public, anon;
revoke all on function public.get_my_organizer_profile() from public, anon;
revoke all on function public.set_tour_hidden(uuid, boolean) from public, anon;
revoke all on function public.soft_delete_tour(uuid) from public, anon;
revoke all on function public.organizer_dashboard_stats() from public, anon;
revoke all on function public.organizer_reviews(integer) from public, anon;
grant execute on function public.my_organizer_id() to authenticated;
grant execute on function public.get_my_organizer_profile() to authenticated;
grant execute on function public.set_tour_hidden(uuid, boolean) to authenticated;
grant execute on function public.soft_delete_tour(uuid) to authenticated;
grant execute on function public.organizer_dashboard_stats() to authenticated;
grant execute on function public.organizer_reviews(integer) to authenticated;

-- ============ storage: organizer logos ============
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('organizer-logos', 'organizer-logos', true, 5242880,
  array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "organizer logos public read" on storage.objects for select to anon, authenticated
  using (bucket_id = 'organizer-logos');

create policy "organizer logos own insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'organizer-logos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "organizer logos own update" on storage.objects for update to authenticated
  using (bucket_id = 'organizer-logos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'organizer-logos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "organizer logos own delete" on storage.objects for delete to authenticated
  using (bucket_id = 'organizer-logos' and (storage.foldername(name))[1] = auth.uid()::text);
