-- Tests for the trash and account deletion fixes of the 2026-11-28 health
-- audit — supabase/migrations/20261128180000_cc_trash_fixes.sql
-- (docs/trash.md, docs/account-deletion.md): HA-0027, HA-0028, HA-0029,
-- HA-0038, HA-0039, HA-0040.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_trash_fixes_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if not coalesce(_ok, false) then
    raise exception 'FAIL %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.act_as(_uid uuid, _role text default 'authenticated') returns void language plpgsql as $$
begin
  perform set_config('role', _role, true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', _role)::text end, true);
end $$;

create function pg_temp.owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- The error of a statement: its code («tour_open_bookings») and its text.
create function pg_temp.error_of(_sql text) returns text language plpgsql as $$
begin
  execute _sql;
  return null;
exception when others then
  return sqlerrm;
end $$;
create function pg_temp.fails(_sql text, _code text) returns boolean language sql as $$
  select coalesce(pg_temp.error_of(_sql) like _code || ':%', false) $$;

-- …01 an admin, …02 an organizer, …03 a traveller who gathers a trip, …04 her
-- friend, …05 a shop's first account, …06 its new account, …07 a moderator,
-- …08 a person the team was told about.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7b000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
-- Tours: …11 with an open request, …12 a trip is gathering for it, …13 deleted
-- before the trash (an open request and a gathering trip left on it), …14 deleted by the team.
create function pg_temp.t(_n integer) returns uuid language sql immutable as $$
  select ('7b100000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.g(_n integer) returns uuid language sql immutable as $$
  select ('7b500000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.trash_id(_entity uuid) returns uuid language sql security definer as $$
  select id from public.trash where entity_id = _entity $$;
create function pg_temp.mine(_entity uuid) returns jsonb language sql as $$
  select x from jsonb_array_elements(public.my_trash()) x where x ->> 'entity_id' = _entity::text $$;
create function pg_temp.told(_n integer, _trip uuid) returns bigint language sql security definer as $$
  select count(*) from public.social_notifications n
  where n.recipient_id = pg_temp.u(_n) and n.kind = 'trip_status' and n.trip_id = _trip
    and n.data ->> 'status' = 'cancelled' $$;

delete from public.telegram_notifications;
delete from public.telegram_shop_notifications;
delete from public.telegram_social_notifications;
delete from public.telegram_chat_notifications;
delete from public.trash;
delete from public.storage_purge;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'tfix-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 8) n;
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id = pg_temp.u(7);
update public.profiles set username = 'tfix_' || right(id::text, 1) where id in (select pg_temp.u(n) from generate_series(1, 8) n);
insert into public.organizer_profiles (id, user_id, display_name, type)
values ('7b300000-0000-4000-8000-000000000002', pg_temp.u(2), 'Тур Ала-Арча', 'company');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status)
select pg_temp.t(n), '7b300000-0000-4000-8000-000000000002', 'tfix-' || n, 'Тур ' || n, 9000, 'published'
from generate_series(11, 14) n;
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
  (pg_temp.u(2), 860002, 860002, true),
  (pg_temp.u(4), 860004, 860004, true),
  (pg_temp.u(6), 860006, 860006, true),
  (pg_temp.u(7), 860007, 860007, true);
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at) values
  ('7b600000-0000-4000-8000-000000000011', pg_temp.t(11), pg_temp.u(3), 'Айжан', '+996555000003', current_date + 10, 'new', now()),
  ('7b600000-0000-4000-8000-000000000013', pg_temp.t(13), pg_temp.u(3), 'Айжан', '+996555000003', current_date + 10, 'accepted', now());
insert into public.group_trips (id, code, tour_id, host_id, desired_date, seats) values
  (pg_temp.g(12), 'aaaaaaaaaaaaaaaaaa12', pg_temp.t(12), pg_temp.u(3), current_date + 20, 3),
  (pg_temp.g(13), 'aaaaaaaaaaaaaaaaaa13', pg_temp.t(13), pg_temp.u(3), current_date + 20, 3);
insert into public.group_trip_members (trip_id, user_id, status) values
  (pg_temp.g(12), pg_temp.u(3), 'joined'), (pg_temp.g(12), pg_temp.u(4), 'joined'),
  (pg_temp.g(13), pg_temp.u(3), 'joined'), (pg_temp.g(13), pg_temp.u(4), 'invited');

-- ====================================================================
-- 0) What was deleted before this migration; applying it twice changes nothing
-- ====================================================================
-- Tour …13 as the trash's migration left it: deleted, nobody knows by whom.
alter table public.tours disable trigger tours_trash;
update public.tours set deleted_at = now() - interval '3 days' where id = pg_temp.t(13);
alter table public.tours enable trigger tours_trash;
insert into public.trash (kind, entity_id, title, owner_id, deleted_at)
values ('tour', pg_temp.t(13), 'Тур 13', pg_temp.u(2), now() - interval '3 days');

-- The migration's one-time step («Туры, уже лежащие в корзине»), twice. The
-- file itself is not applied again: 20261129013000_cc_shop_delete.sql replaced
-- some of its functions (scripts/sql-tests-guard.mjs).
do $$
declare
  _g public.group_trips;
begin
  for _g in
    select g.* from public.group_trips g join public.tours t on t.id = g.tour_id
    where t.deleted_at is not null and g.status = 'gathering' for update of g
  loop
    perform public._trash_close_trip(_g);
  end loop;
end
$$;
do $$
declare
  _g public.group_trips;
begin
  for _g in
    select g.* from public.group_trips g join public.tours t on t.id = g.tour_id
    where t.deleted_at is not null and g.status = 'gathering' for update of g
  loop
    perform public._trash_close_trip(_g);
  end loop;
end
$$;

select pg_temp.check(
  (select status = 'cancelled' from public.group_trips where id = pg_temp.g(13))
    and pg_temp.told(3, pg_temp.g(13)) = 1 and pg_temp.told(4, pg_temp.g(13)) = 1,
  '0) HA-0027: a trip gathering for a tour already in the trash is closed, its people are told once');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select x ->> 'by' = 'unknown' and (x ->> 'open_bookings')::int = 1 and not (x ->> 'by_owner')::boolean
   from pg_temp.mine(pg_temp.t(13)) x),
  '0) HA-0040, HA-0028: deleted before the trash — by nobody known; its open request is counted');
select pg_temp.check(
  pg_temp.error_of(format('select public.trash_restore(%L)', pg_temp.trash_id(pg_temp.t(13))))
    = 'trash_not_yours: Чтобы вернуть это, напишите нам',
  '0) HA-0040: the organizer is not told «the team deleted it»');
select pg_temp.act_as(pg_temp.u(7));
select public.trash_restore(pg_temp.trash_id(pg_temp.t(13)));
select pg_temp.owner();
select pg_temp.check((select deleted_at is null from public.tours where id = pg_temp.t(13)),
  '0) the team restores it: the organizer answers the request');

-- ====================================================================
-- 1) HA-0028: a tour with open requests is not deleted
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails(format('select public.soft_delete_tour(%L)', pg_temp.t(11)), 'tour_open_bookings'),
  '1) the organizer: a new request holds the tour');
select pg_temp.check(pg_temp.fails(format('select public.soft_delete_tour(%L)', pg_temp.t(13)), 'tour_open_bookings'),
  '1) …and an accepted one');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.fails(format('select public.admin_delete_tour(%L)', pg_temp.t(11)), 'tour_open_bookings'),
  '1) the team neither');
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 2 from public.tours where id in (pg_temp.t(11), pg_temp.t(13)) and deleted_at is null)
    and not exists (select 1 from public.trash where entity_id in (pg_temp.t(11), pg_temp.t(13))),
  '1) nothing changed: on the site, not in the trash');
update public.bookings set status = 'rejected', cancel_reason = 'Нет мест', status_changed_at = now()
where id = '7b600000-0000-4000-8000-000000000011';
select pg_temp.act_as(pg_temp.u(2));
select public.soft_delete_tour(pg_temp.t(11));
select pg_temp.check(
  (select x ->> 'by' = 'owner' and (x ->> 'open_bookings')::int = 0 and (x ->> 'kept')::boolean
   from pg_temp.mine(pg_temp.t(11)) x),
  '1) the request answered: the tour is deleted (and kept for the traveller''s history)');

-- ====================================================================
-- 2) HA-0027: a trip gathering for the tour is closed when the tour is deleted
-- ====================================================================
select pg_temp.owner();
insert into public.tour_departures (id, tour_id, starts_on, seats)
values ('7b700000-0000-4000-8000-000000000012', pg_temp.t(12), current_date + 30, 4);
insert into public.departure_waitlist (departure_id, user_id) values ('7b700000-0000-4000-8000-000000000012', pg_temp.u(4));
select pg_temp.act_as(pg_temp.u(2));
select public.soft_delete_tour(pg_temp.t(12));
select pg_temp.owner();
select pg_temp.check((select status = 'cancelled' from public.group_trips where id = pg_temp.g(12)),
  '2) the tour deleted: the trip is cancelled');
select pg_temp.check(
  pg_temp.told(3, pg_temp.g(12)) = 1 and pg_temp.told(4, pg_temp.g(12)) = 1
    and (select (data ->> 'tour_deleted')::boolean and actor_id is null from public.social_notifications
         where recipient_id = pg_temp.u(3) and trip_id = pg_temp.g(12)),
  '2) the one who gathered it and her friend are told in the bell');
select pg_temp.check(
  (select count(*) = 1 and bool_and(data ->> 'status' = 'cancelled' and data ->> 'tour_title' = 'Тур 12')
   from public.telegram_social_notifications
   where user_id = pg_temp.u(4) and kind = 'trip_status' and data ->> 'trip_code' = 'aaaaaaaaaaaaaaaaaa12'),
  '2) …and in Telegram: «Поездка отменена», with the tour''s name');
select pg_temp.check(
  exists (select 1 from public.departure_waitlist where departure_id = '7b700000-0000-4000-8000-000000000012'),
  '2) the waiting list stays while the tour may come back');
update public.trash set purge_after = now() - interval '1 hour' where entity_id = pg_temp.t(12);
select pg_temp.check((public.trash_daily() ->> 'purged')::int = 1, '2) in 14 days the tour is wiped out');
select pg_temp.check(not exists (select 1 from public.tours where id = pg_temp.t(12))
    and not exists (select 1 from public.group_trips where id = pg_temp.g(12))
    and not exists (select 1 from public.departure_waitlist where departure_id = '7b700000-0000-4000-8000-000000000012'),
  '2) …with the trip and the waiting list: nobody is left waiting for it');

-- ====================================================================
-- 3) HA-0040: who deleted it
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select public.admin_delete_tour(pg_temp.t(14));
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select x ->> 'by' = 'staff' from pg_temp.mine(pg_temp.t(14)) x), '3) deleted by the team: «staff»');
select pg_temp.check(
  pg_temp.error_of(format('select public.trash_restore(%L)', pg_temp.trash_id(pg_temp.t(14))))
    = 'trash_not_yours: Это удалила команда Tourricon. Чтобы вернуть, напишите нам',
  '3) …and the organizer is told so');
select pg_temp.owner();
update public.trash set purge_after = now() + interval '1 day', deleted_by = null where entity_id = pg_temp.t(14);
select public.trash_daily();
select pg_temp.check(
  (select data ->> 'by' = 'unknown' and not (data ->> 'by_owner')::boolean
   from public.telegram_notifications where kind = 'tour_purge_soon' and data ->> 'tour_id' = pg_temp.t(14)::text),
  '3) the warning in Telegram carries who deleted it: unknown once the one who did is gone');

-- ====================================================================
-- 4) HA-0039: the shop changed hands — its present account restores
-- ====================================================================
insert into public.shop_sellers (id, slug, name, kind, city, user_id, is_active)
values ('7b400000-0000-4000-8000-000000000005', 'tfix-shop', 'Перевал', 'rental', 'Бишкек', pg_temp.u(5), true);
insert into public.shop_items (id, seller_id, category_id, slug, title_ru, sale_price, is_active, status)
values ('7b200000-0000-4000-8000-000000000001', '7b400000-0000-4000-8000-000000000005',
  (select id from public.shop_categories order by sort_order limit 1), 'lamp', 'Фонарь', 1200, true, 'published');
select pg_temp.act_as(pg_temp.u(5));
select public.seller_delete_shop_item('7b200000-0000-4000-8000-000000000001');
select pg_temp.owner();
update public.shop_sellers set user_id = pg_temp.u(6) where id = '7b400000-0000-4000-8000-000000000005';
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(jsonb_array_length(public.my_trash()) = 0
    and pg_temp.fails(format('select public.trash_restore(%L)', pg_temp.trash_id('7b200000-0000-4000-8000-000000000001')), 'trash_not_found'),
  '4) the former account neither sees nor restores it');
select pg_temp.owner();
update public.trash set purge_after = now() + interval '1 day' where entity_id = '7b200000-0000-4000-8000-000000000001';
select public.trash_daily();
select pg_temp.check(
  (select count(*) = 1 from public.telegram_shop_notifications where kind = 'shop_item_purge_soon' and chat_id = 860006),
  '4) the warning goes to the shop''s present account');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check((select (x ->> 'by_owner')::boolean from pg_temp.mine('7b200000-0000-4000-8000-000000000001') x),
  '4) the present account sees it with «Восстановить»');
select public.trash_restore(pg_temp.trash_id('7b200000-0000-4000-8000-000000000001'));
select pg_temp.owner();
select pg_temp.check(exists (select 1 from public.shop_items where id = '7b200000-0000-4000-8000-000000000001'),
  '4) …and it works: the thing is back');

-- ====================================================================
-- 5) HA-0029: an account deleted — its documents of «Стать продавцом» are removed
-- ====================================================================
insert into storage.objects (bucket_id, name, owner) values
  ('shop-documents', pg_temp.u(8) || '/patent.pdf', pg_temp.u(8)),
  ('shop-documents', pg_temp.u(8) || '/passport.jpg', pg_temp.u(8)),
  ('shop-documents', pg_temp.u(3) || '/patent.pdf', pg_temp.u(3)),
  ('avatars', pg_temp.u(8) || '/me.webp', pg_temp.u(8));
-- HA-0038: the team was told about a report on …08 and about the filter's signal.
insert into public.chat_reports (id, kind, reporter_id, target_id, reporter_name, target_name, reason)
values ('7b800000-0000-4000-8000-000000000001', 'friend', pg_temp.u(3), pg_temp.u(8), 'Айжан', 'Человек 8 (@tfix_8)', 'spam'),
       ('7b800000-0000-4000-8000-000000000002', 'friend', pg_temp.u(8), pg_temp.u(4), 'Человек 8', 'Человек 4 (@tfix_4)', 'spam');
insert into public.chat_signals (id, user_id, kind) values ('7b900000-0000-4000-8000-000000000001', pg_temp.u(8), 'mass');
insert into public.telegram_chat_notifications (dedupe_key, kind, user_id, chat_id, lang, data, status) values
  ('tfix:r1', 'chat_report_new', pg_temp.u(7), 860007, 'ru',
    '{"report_id": "7b800000-0000-4000-8000-000000000001", "target_name": "Человек 8 (@tfix_8)"}', 'sent'),
  ('tfix:r2', 'chat_report_new', pg_temp.u(7), 860007, 'ru',
    '{"report_id": "7b800000-0000-4000-8000-000000000002", "target_name": "Человек 4 (@tfix_4)"}', 'sent'),
  ('tfix:s1', 'chat_signal', pg_temp.u(7), 860007, 'ru',
    '{"signal_id": "7b900000-0000-4000-8000-000000000001", "target_name": "Человек 8 (@tfix_8)"}', 'sent');
select pg_temp.act_as(pg_temp.u(8));
select public.delete_own_account();
select pg_temp.owner();
select pg_temp.check(
  (select array_agg(bucket || ':' || path order by path) from public.storage_purge where bucket = 'shop-documents')
    = array['shop-documents:' || pg_temp.u(8) || '/passport.jpg', 'shop-documents:' || pg_temp.u(8) || '/patent.pdf'],
  '5) the files of the account''s folder are queued for removal — nobody else''s, no other bucket');
select pg_temp.check(
  (select jsonb_agg(f -> 'path' order by f ->> 'path') from jsonb_array_elements(public.trash_files_claim(100)) f
   where f ->> 'bucket' = 'shop-documents')
    = jsonb_build_array(pg_temp.u(8) || '/passport.jpg', pg_temp.u(8) || '/patent.pdf'),
  '5) the bot takes them');

-- ====================================================================
-- 6) HA-0038: …and the team's messages with their name
-- ====================================================================
select pg_temp.check(
  (select array_agg(dedupe_key order by dedupe_key) from public.telegram_chat_notifications where dedupe_key like 'tfix:%')
    = array['tfix:r2'],
  '6) the messages about the report on them and their signal are gone; another person''s stays');
select pg_temp.check(
  not exists (select 1 from public.telegram_chat_notifications where data::text like '%tfix_8%'),
  '6) the name and the @nickname are nowhere in the queue');

-- ====================================================================
-- 7) Rights
-- ====================================================================
select pg_temp.check(
  not has_function_privilege('authenticated', 'public._trash_owner(public.trash)', 'execute')
    and not has_function_privilege('authenticated', 'public._trash_close_trip(public.group_trips)', 'execute')
    and not has_function_privilege('authenticated', 'public._profiles_forget()', 'execute')
    and has_function_privilege('authenticated', 'public.trash_restore(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.trash_restore(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public._trash_warn(public.trash)', 'execute'),
  '7) the functions');

rollback;
