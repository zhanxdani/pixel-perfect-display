-- Опыт путешественника в интерфейсе (docs/xp.md, «Где видна лига»; задача 9
-- плана «Опыт, лиги, достижения и Батл областей»): лиги людей в списках —
-- отзывы, друзья, чаты, заявка у организатора — одним запросом на список, а не
-- по запросу на человека.
--
-- Только чтение. Отдаётся лига (код), не опыт: итог виден на профиле через
-- get_traveller_xp. Журнал не отдаётся. Видимость — та же, что у
-- get_traveller_xp: активный аккаунт с ником, без блокировки в любую сторону.
-- Организатор видит лигу путешественника в своей заявке и без ника: это
-- награда лиги («значок лиги и «Опытный турист» в заявке», ТЗ 6 и 10.3).

-- Лига по опыту человека (итог из traveller_xp; нет строки — 0, Бронза).
create or replace function public._xp_league_of(p_user uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select public.xp_league_for(coalesce((select t.total from public.traveller_xp t where t.user_id = p_user), 0))
$$;
revoke all on function public._xp_league_of(uuid) from public, anon, authenticated;

-- Видна ли лига человека зрителю — правило get_traveller_xp (без достижений).
create or replace function public._xp_league_visible(p_viewer uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user is not null
    and exists (
      select 1 from public.profiles p
      where p.id = p_user and p.status = 'active'
        and (p.username is not null or p_viewer is not distinct from p_user))
    and (p_viewer is not distinct from p_user or public.can_see(p_viewer, p_user, 'everyone'))
$$;
revoke all on function public._xp_league_visible(uuid, uuid) from public, anon, authenticated;

-- Лиги людей: {"<user_id>": "gold", …} — только тех, чей профиль виден
-- зрителю. До 200 человек за раз; остальные не читаются.
create or replace function public.get_xp_leagues(p_users uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _viewer uuid := auth.uid();
begin
  if _viewer is not null and not public.is_active_user(_viewer) then
    _viewer := null;
  end if;
  return coalesce((
    select jsonb_object_agg(u.id, public._xp_league_of(u.id))
    from (select distinct x.id from unnest(coalesce(p_users, '{}')) with ordinality x(id, n)
          where x.n <= 200 and x.id is not null) u
    where public._xp_league_visible(_viewer, u.id)), '{}'::jsonb);
end
$$;
revoke all on function public.get_xp_leagues(uuid[]) from public;
grant execute on function public.get_xp_leagues(uuid[]) to anon, authenticated;

-- Лиги авторов отзывов: {"<review_id>": "gold", …} — опубликованные отзывы
-- опубликованного тура (как tour_reviews), автор — активный аккаунт с ником.
-- Ответ один для всех, как у гостя: зависимость от блокировок зрителя дала бы
-- узнать автора отзыва (заблокировал человека — лига у отзыва пропала). Id
-- автора не отдаётся. До 200 отзывов.
create or replace function public.get_review_leagues(p_reviews uuid[])
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select jsonb_object_agg(r.id, public._xp_league_of(r.tourist_id))
    from public.reviews r
    join public.tours t on t.id = r.tour_id
    where r.id in (select x.id from unnest(coalesce(p_reviews, '{}')) with ordinality x(id, n) where x.n <= 200)
      and r.status = 'published' and t.status = 'published' and t.deleted_at is null
      and public._xp_league_visible(null, r.tourist_id)), '{}'::jsonb)
$$;
revoke all on function public.get_review_leagues(uuid[]) from public;
grant execute on function public.get_review_leagues(uuid[]) to anon, authenticated;

-- Лиги путешественников в заявках организатора: {"<booking_id>": "gold", …} —
-- только заявки на его туры (персоналу — любые), активный аккаунт автора
-- заявки; ник не нужен. До 200 заявок.
create or replace function public.organizer_booking_leagues(p_bookings uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _staff boolean := public.is_moderator();
begin
  return coalesce((
    select jsonb_object_agg(b.id, public._xp_league_of(b.tourist_id))
    from public.bookings b
    join public.tours t on t.id = b.tour_id
    join public.organizer_profiles o on o.id = t.organizer_id
    join public.profiles p on p.id = b.tourist_id and p.status = 'active'
    where b.id in (select x.id from unnest(coalesce(p_bookings, '{}')) with ordinality x(id, n) where x.n <= 200)
      and (o.user_id = _uid or _staff)), '{}'::jsonb);
end
$$;
revoke all on function public.organizer_booking_leagues(uuid[]) from public, anon;
grant execute on function public.organizer_booking_leagues(uuid[]) to authenticated;

insert into public.cc_migration_marks(name) values ('20261207140000_cc_xp_profile') on conflict do nothing;
