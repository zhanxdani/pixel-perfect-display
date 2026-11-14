-- «Подборки за границей» on the home page: a country gets its own tile by
-- itself (docs/world-tours.md, «Главная»).
--
-- Until now the block showed only the collections a moderator made in
-- /admin/world, so a published tour to a country nobody had made a collection
-- for (Таиланд) was missing from the block while Турция, which had one, was
-- there. Now get_world_collections() returns, after the moderator's
-- collections, one tile per country of the published «Вокруг света» tours:
--   - the country's flag and name in the page's language, its number of tours
--     and the photo of its best-rated tour (as a collection's);
--   - it opens the catalog with «Вокруг света» and that country;
--   - a country named in a collection that is shown gets no tile of its own
--     (a switched-off collection or one without tours does not count);
--   - the countries come after the moderator's collections, the most tours
--     first, then by name.
-- The id of such a tile is «country-<code>», not a uuid: nothing reads it but
-- the page (the list's key). staff_world() is unchanged: /admin/world lists
-- the moderator's collections only.
--
-- Idempotent: create or replace; the grants are stated again.

create or replace function public.get_world_collections(p_lang text default 'ru')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with lang as (
    select public.i18n_lang(p_lang) as code
  ),
  -- The moderator's collections that have tours.
  shown as (
    select c.id::text as id,
      public.i18n_ref_name(c.name_ru, c.name_en, c.names, lang.code) as name,
      c.emoji, c.countries, c.continents, c.activities, c.flight, c.all_inclusive,
      array(select public.collection_tour_ids(
        c.countries, c.continents, c.activities, c.flight, c.all_inclusive)) as ids,
      0 as grp, c.sort_order, c.created_at
    from public.tour_collections c
    cross join lang
    where c.is_active
  ),
  -- The countries of the published «Вокруг света» tours that no shown
  -- collection names.
  open_countries as (
    select distinct s.country_code as code
    from public.collection_tour_ids('{}'::text[], '{}'::text[], '{}'::text[], false, false) w(id)
    join public.tour_stops s on s.tour_id = w.id
    where not exists (
      select 1 from shown m
      where cardinality(m.ids) > 0 and s.country_code = any (m.countries))
  ),
  by_country as (
    select 'country-' || lower(wc.code) as id,
      public.i18n_ref_name(wc.name_ru, wc.name_en, wc.names, lang.code) as name,
      -- The flag: the code's two letters as regional indicator symbols.
      chr(127397 + ascii(substr(wc.code, 1, 1))) || chr(127397 + ascii(substr(wc.code, 2, 1))) as emoji,
      array[wc.code] as countries, '{}'::text[] as continents, '{}'::text[] as activities,
      false as flight, false as all_inclusive,
      array(select public.collection_tour_ids(
        array[wc.code], '{}'::text[], '{}'::text[], false, false)) as ids,
      1 as grp, 0 as sort_order, null::timestamptz as created_at
    from open_countries x
    join public.world_countries wc on wc.code = x.code
    cross join lang
  ),
  list as (
    select * from shown where cardinality(ids) > 0
    union all
    select * from by_country where cardinality(ids) > 0
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', l.id,
      'category_id', (select c.id from public.categories c where c.slug = 'type-agencies'),
      'name', l.name,
      'emoji', l.emoji,
      'countries', to_jsonb(l.countries),
      'continents', to_jsonb(l.continents),
      'activities', to_jsonb(l.activities),
      'flight', l.flight,
      'all_inclusive', l.all_inclusive,
      'tours_count', cardinality(l.ids),
      'cover_url', (
        select m.url
        from public.tours t
        join public.tour_media m on m.tour_id = t.id
        where t.id = any (l.ids)
        order by t.average_rating desc, t.total_reviews desc, t.published_at desc nulls last,
          m.is_cover desc, m.sort_order, m.id
        limit 1))
    order by l.grp, l.sort_order, l.created_at, cardinality(l.ids) desc, l.name, l.id), '[]'::jsonb)
  from list l
$$;

revoke all on function public.get_world_collections(text) from public;
grant execute on function public.get_world_collections(text) to anon, authenticated, service_role;
