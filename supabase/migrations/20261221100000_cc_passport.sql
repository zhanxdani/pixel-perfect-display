-- «Паспорт путешественника» (docs/ios-passport.md): a stamp for each place the
-- caller has been to, and the battle regions those places are in.
--
-- A place counts when it is one of the places of a tour whose booking is
-- «completed», or the place of an approved hike check-in (xp_claims). A
-- check-in without a place from the list gives a stamp of its own text in its
-- region. Nothing new is stored: the passport is read from what is there.
--
--   my_passport(p_lang) → {
--     stamps: [{key, location_id, name, region, first_at, visits, tours, hikes, kind}],
--     regions: [{code, stamps, first_at}]
--   }
--
-- stamps go newest first; region is a battle_regions.code (null when the
-- place's region is not one of them); kind is the kind of the first approved
-- check-in there (peak, lake, …), null for tours only.

create or replace function public.my_passport(p_lang text default 'ru')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _lang text := public.i18n_lang(p_lang);
begin
  return (
    with visits as (
      -- Completed tours: every place of the tour, on the trip's date.
      select 'loc:' || l.id::text as key, l.id as location_id,
        case when _lang = 'en' then l.name_en else l.name_ru end as name,
        br.code as region, b.desired_date as day, 'tour' as source, null::text as kind
      from public.bookings b
      join public.tour_locations tl on tl.tour_id = b.tour_id
      join public.locations l on l.id = tl.location_id
      left join public.battle_regions br on br.region_id = l.region_id
      where b.tourist_id = _uid and b.status = 'completed'
      union all
      -- Approved check-ins: the place from the list, or the text typed in.
      select case when c.location_id is not null then 'loc:' || c.location_id::text
          else 'place:' || coalesce(c.region_code, '') || ':' || lower(btrim(c.place_text)) end,
        c.location_id,
        case when l.id is null then btrim(c.place_text)
          when _lang = 'en' then l.name_en else l.name_ru end,
        coalesce(c.region_code, br.code), c.hike_date, 'hike', c.kind
      from public.xp_claims c
      left join public.locations l on l.id = c.location_id
      left join public.battle_regions br on br.region_id = l.region_id
      where c.user_id = _uid and c.status = 'approved'
    ),
    stamps as (
      select key,
        (array_agg(location_id) filter (where location_id is not null))[1] as location_id,
        (array_agg(name order by day, source))[1] as name,
        (array_agg(region order by day, source) filter (where region is not null))[1] as region,
        min(day) as first_at,
        count(*) as visits,
        count(*) filter (where source = 'tour') as tours,
        count(*) filter (where source = 'hike') as hikes,
        (array_agg(kind order by day) filter (where kind is not null))[1] as kind
      from visits
      group by key
    )
    select jsonb_build_object(
      'stamps', coalesce((
        select jsonb_agg(jsonb_build_object(
            'key', s.key, 'location_id', s.location_id, 'name', s.name, 'region', s.region,
            'first_at', s.first_at, 'visits', s.visits, 'tours', s.tours, 'hikes', s.hikes,
            'kind', s.kind)
          order by s.first_at desc, s.name)
        from stamps s), '[]'::jsonb),
      'regions', coalesce((
        select jsonb_agg(jsonb_build_object('code', r.region, 'stamps', r.n, 'first_at', r.first_at)
          order by r.first_at)
        from (
          select region, count(*) as n, min(first_at) as first_at
          from stamps where region is not null group by region
        ) r), '[]'::jsonb)
    )
  );
end
$$;
revoke all on function public.my_passport(text) from public, anon;
grant execute on function public.my_passport(text) to authenticated;

insert into public.cc_migration_marks(name) values ('20261221100000_cc_passport') on conflict do nothing;
