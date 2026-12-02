-- G1. «Погода и сезон» on the tour page (docs/weather.md).
--
--   locations.lat, lng, altitude — where a place is (WGS 84, metres above the
--     sea). Both coordinates or none; the height only with them. Filled here
--     for the places that match the ram's points (src/lib/weather.ts,
--     PLACE_POINTS) by slug; the rest an admin types in /admin/references →
--     «Места».
--   tours.season_months — «Лучший сезон» the organizer ticked (1–12, sorted,
--     no repeats); null — not chosen: the page shows the default of the kind
--     of tour (src/lib/season.ts).
--   admin_set_location_point(_id, _lat, _lng, _altitude) — the admin's form;
--     logged as «location.update» like admin_save_location.
--   set_tour_season(_tour_id, _months) — the organizer's own tour, like
--     set_tour_whatsapp: not a moderated field, saved after save_tour.
--
-- The flag weather_widget is already there (20261129221000_cc_flag_rollout.sql).

-- ---------- where a place is ----------
alter table public.locations
  add column if not exists lat numeric(8, 5),
  add column if not exists lng numeric(8, 5),
  add column if not exists altitude integer;

alter table public.locations drop constraint if exists locations_point_check;
alter table public.locations add constraint locations_point_check check (
  (lat is null) = (lng is null)
  and (lat is null or lat between -90 and 90)
  and (lng is null or lng between -180 and 180)
  and (altitude is null or (lat is not null and altitude between -500 and 9000))
);

-- The ram's seven points (PLACE_POINTS), under the slugs a place of that name
-- gets from its English name (unique_reference_slug). A place that already has
-- coordinates keeps them.
update public.locations l
set lat = p.lat, lng = p.lng, altitude = p.altitude
from (values
  ('son-kul', 41.83, 75.13, 3016),
  ('song-kol', 41.83, 75.13, 3016),
  ('song-kul', 41.83, 75.13, 3016),
  ('son-kol', 41.83, 75.13, 3016),
  ('son-kul-lake', 41.83, 75.13, 3016),
  ('song-kol-lake', 41.83, 75.13, 3016),
  ('issyk-kul', 42.65, 77.08, 1610),
  ('issyk-kul-lake', 42.65, 77.08, 1610),
  ('ysyk-kol', 42.65, 77.08, 1610),
  ('ala-archa', 42.56, 74.48, 2150),
  ('ala-archa-gorge', 42.56, 74.48, 2150),
  ('ala-archa-national-park', 42.56, 74.48, 2150),
  ('karakol', 42.49, 78.39, 1770),
  ('arslanbob', 41.33, 72.94, 1600),
  ('arslanbob-walnut-forest', 41.33, 72.94, 1600),
  ('tash-rabat', 40.82, 75.29, 3200),
  ('tash-rabat-caravanserai', 40.82, 75.29, 3200),
  ('bishkek', 42.87, 74.59, 800),
  ('bishkek-city', 42.87, 74.59, 800)
) as p(slug, lat, lng, altitude)
where l.slug = p.slug and l.lat is null;

-- ---------- the tour's best season ----------
alter table public.tours add column if not exists season_months integer[];

alter table public.tours drop constraint if exists tours_season_months_check;
alter table public.tours add constraint tours_season_months_check check (
  season_months is null
  or (cardinality(season_months) between 1 and 12
    and season_months <@ array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
);

-- ---------- the admin's form: coordinates of a place ----------
create or replace function public.admin_set_location_point(
  _id uuid,
  _lat numeric,
  _lng numeric,
  _altitude integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _old public.locations%rowtype;
  _new public.locations%rowtype;
begin
  perform public.assert_admin();
  if (_lat is null) <> (_lng is null)
    or (_lat is not null and (_lat < -90 or _lat > 90))
    or (_lng is not null and (_lng < -180 or _lng > 180))
    or (_altitude is not null and (_lat is null or _altitude < -500 or _altitude > 9000)) then
    raise exception 'location_invalid_point: Проверьте координаты: широта от −90 до 90, долгота от −180 до 180, высота от −500 до 9000 м'
      using errcode = '22023', hint = 'invalid_point';
  end if;

  select * into _old from public.locations l where l.id = _id for update;
  if not found then
    raise exception 'location_not_found: Место не найдено' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _old.lat is not distinct from round(_lat, 5)
    and _old.lng is not distinct from round(_lng, 5)
    and _old.altitude is not distinct from _altitude then
    return;
  end if;

  update public.locations l
  set lat = round(_lat, 5), lng = round(_lng, 5), altitude = _altitude
  where l.id = _id
  returning * into _new;
  perform public.log_admin_action('location.update', 'location', _id, to_jsonb(_old), to_jsonb(_new));
end
$$;
revoke all on function public.admin_set_location_point(uuid, numeric, numeric, integer) from public, anon;
grant execute on function public.admin_set_location_point(uuid, numeric, numeric, integer) to authenticated;

-- ---------- the organizer's «Лучший сезон» ----------
-- Months 1–12 in any order and with repeats: kept sorted, once each. Empty or
-- null — not chosen. Returns what is kept.
create or replace function public.set_tour_season(_tour_id uuid, _months integer[])
returns integer[]
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  _org uuid := public.my_organizer_id();
  _kept integer[];
begin
  if auth.uid() is null or _org is null then
    raise exception 'organizer_required: Нужен профиль организатора' using errcode = '42501';
  end if;
  if not public.is_active_user(auth.uid()) then
    raise exception 'account_blocked: Аккаунт заблокирован' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(coalesce(_months, '{}')) m where m is null or m < 1 or m > 12) then
    raise exception 'tour_invalid_season: Месяцы сезона — от 1 до 12'
      using errcode = '22023', hint = 'invalid_season';
  end if;
  select nullif(array(select distinct m from unnest(coalesce(_months, '{}')) m order by m), '{}')
  into _kept;
  update public.tours set season_months = _kept
  where id = _tour_id and organizer_id = _org and deleted_at is null
    and season_months is distinct from _kept;
  if not found and not exists (
    select 1 from public.tours
    where id = _tour_id and organizer_id = _org and deleted_at is null
  ) then
    raise exception 'tour_not_found: Тур не найден' using errcode = '42501';
  end if;
  return _kept;
end
$$;
revoke all on function public.set_tour_season(uuid, integer[]) from public, anon;
grant execute on function public.set_tour_season(uuid, integer[]) to authenticated;

insert into public.cc_migration_marks(name) values ('20261202100000_cc_weather_season') on conflict do nothing;
