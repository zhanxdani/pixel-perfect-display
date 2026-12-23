-- What a guest (role anon) may run among the security definer functions —
-- the exact list (health audit HA-0008).
--
-- Supabase gives every new function to everybody: a migration that forgets
-- «revoke … from public, anon» opens it to guests, and a security definer
-- function runs past RLS. cc_dual_mode_test.sql checks that the dual-mode
-- helpers are open and that no admin_, staff_, moderator_ or assert_ function
-- is; a seller_, my_ or submit_ function would pass there. Here the whole set
-- is compared with the list below, with the arguments, so that a new function
-- open to guests, or a new overload of an open one, is a line someone adds on
-- purpose — and a function that stops being open is a line someone removes.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_guest_functions_test.sql
--
-- One transaction, rolled back at the end. It runs on a database with every
-- migration (scripts/sql-tests.sh) and applies none.

begin;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if not coalesce(_ok, false) then
    raise exception 'FAIL %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create temp table expected (sig text primary key);
insert into expected values
  -- «О нас», главная, подборки, поиск, страницы туров и организаторов
  ('about_public_settings()'),
  ('about_public_stats()'),
  ('get_featured()'),
  ('get_hero_data(p_lang text)'),
  ('get_home_feed(p_lang text)'),
  ('get_live_feed(p_lang text, p_limit integer)'),
  ('get_organizer_page(p_slug text, p_lang text, p_reviews_limit integer)'),
  ('get_similar_tours(p_tour_id uuid, p_limit integer, p_lang text)'),
  ('get_tour_cards(p_ids uuid[], p_lang text)'),
  ('get_tour_departures(p_tour_id uuid)'),
  ('get_tour_page(p_slug text, p_lang text)'),
  ('get_traveller_profile(p_username text, p_lang text, p_preview boolean)'),
  ('get_world_collections(p_lang text)'),
  ('get_world_reference(p_lang text)'),
  ('search_tours(p_query text, p_lang text, p_limit integer)'),
  ('tour_like_state(p_tour_id uuid)'),
  ('tour_reviews(_tour_id uuid, _limit integer)'),
  ('tour_reviews_by_slug(_slug text, _limit integer)'),
  ('track_tour(p_tour_id uuid, p_kind text)'),
  ('submit_tour_request(p_category uuid, p_duration text, p_price_max integer, p_format text, p_month integer, p_lang text)'),
  ('sitemap_entries(p_kind text, p_slug text)'),
  -- поездка с друзьями по ссылке
  ('get_group_trip(p_code text, p_lang text)'),
  -- опыт и лиги (docs/xp.md): опыт человека по видимости профиля, каталог
  ('get_traveller_xp(p_user uuid)'),
  ('get_xp_catalog()'),
  -- страница достижения /u/<ник>/a/<код> (20261207190000_cc_xp_invites_notify.sql):
  -- только раздел «Достижения», открытый всем
  ('get_achievement_page(p_username text, p_code text, p_lang text)'),
  -- лиги в списках (отзывы, друзья, чаты) — по той же видимости
  ('get_xp_leagues(p_users uuid[])'),
  ('get_review_leagues(p_reviews uuid[])'),
  -- «Батл областей» (docs/battle.md): карта, рейтинг областей и людей, без скрытых
  ('get_battle(p_season_id uuid, p_region text)'),
  -- лента батла: события видимых участников, обгоны и места областей (docs/battle.md, «Лента и обгоны»)
  ('get_battle_feed()'),
  -- скидка лиги на странице тура (docs/xp.md, «Награды»)
  ('get_tour_league_discount(p_tour uuid)'),
  -- конкурсы
  ('contest_is_admin()'),
  ('contest_is_visible(_contest_id uuid)'),
  ('contest_news_unsubscribe(p_token uuid)'),
  ('get_active_contest_banner(p_lang text)'),
  ('get_contest_entries(p_contest_id uuid, p_sort text, p_seed integer, p_limit integer, p_offset integer, p_lang text)'),
  ('get_contest_entry(p_entry_id uuid, p_lang text, p_sort text, p_seed integer)'),
  ('get_contest_page(p_slug text, p_lang text)'),
  ('get_contests(p_lang text, p_filter text)'),
  ('get_entry_comments(p_entry_id uuid, p_limit integer, p_offset integer)'),
  -- магазин
  ('get_shop_home(p_lang text)'),
  ('get_shop_item(p_seller_slug text, p_item_slug text, p_lang text)'),
  ('get_shop_seller(p_slug text, p_lang text)'),
  ('search_shop_items(p_lang text, p_category text, p_mode text, p_city text, p_query text, p_limit integer, p_offset integer, p_seller text)'),
  ('shop_sitemap()'),
  ('track_shop(p_item_id uuid, p_kind text)'),
  -- «Отели» (docs/hotels-plan.md)
  ('get_hotel(p_slug text, p_lang text, p_check_in date, p_check_out date)'),
  ('get_hotels(p_lang text, p_region uuid, p_kind text, p_guests integer, p_max_price integer, p_check_in date, p_check_out date, p_limit integer, p_offset integer)'),
  ('hotel_unit_calendar(p_unit uuid, p_from date, p_to date)'),
  ('hotels_sitemap()'),
  -- статьи «В походе» (docs/hike-guides.md)
  ('get_hike_guides(p_lang text, p_since timestamp with time zone)'),
  -- eSIM
  ('esim_destinations()'),
  ('esim_packages_for(p_code text)'),
  -- журнал ошибок сайта (docs/errors.md): браузер гостя тоже сообщает об ошибке
  ('report_client_error(p_fingerprint text, p_message text, p_stack text, p_path text, p_release text, p_lang text, p_user_agent text)'),
  -- выключатели сайта, вход через Telegram
  ('get_site_flags()'),
  ('telegram_bot_username()'),
  -- проверки, на которые опираются политики RLS
  ('is_active_organizer(_organizer_id uuid)'),
  ('is_active_user(_user_id uuid)');

create temp table actual as
select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as sig
from pg_proc p
where p.pronamespace = 'public'::regnamespace and p.prosecdef
  and has_function_privilege('anon', p.oid, 'execute');

do $$
declare
  _extra text := (select string_agg(sig, E'\n  ' order by sig) from actual where sig not in (select sig from expected));
  _gone text := (select string_agg(sig, E'\n  ' order by sig) from expected where sig not in (select sig from actual));
begin
  if _extra is not null then
    raise exception E'FAIL guests can run security definer functions that are not on the list:\n  %\n'
      'If a guest is meant to run one, add it to supabase/tests/cc_guest_functions_test.sql; '
      'otherwise its migration needs «revoke all on function … from public, anon».', _extra;
  end if;
  if _gone is not null then
    raise exception E'FAIL functions on the list that guests can no longer run:\n  %\n'
      'If that is meant, remove them from supabase/tests/cc_guest_functions_test.sql.', _gone;
  end if;
  perform pg_temp.check(true, format('guests run exactly the %s security definer functions on the list',
    (select count(*) from expected)));
end $$;

rollback;
