drop policy "tour_categories public read" on public.tour_categories;
drop policy "tour_locations public read" on public.tour_locations;
drop policy "tour_days public read" on public.tour_days;
drop policy "tour_media public read" on public.tour_media;
drop function if exists public.tour_is_public(uuid);

create policy "tour_categories public read" on public.tour_categories for select to anon, authenticated
  using (exists (select 1 from public.tours t where t.id = tour_categories.tour_id));
create policy "tour_locations public read" on public.tour_locations for select to anon, authenticated
  using (exists (select 1 from public.tours t where t.id = tour_locations.tour_id));
create policy "tour_days public read" on public.tour_days for select to anon, authenticated
  using (exists (select 1 from public.tours t where t.id = tour_days.tour_id));
create policy "tour_media public read" on public.tour_media for select to anon, authenticated
  using (exists (select 1 from public.tours t where t.id = tour_media.tour_id));
