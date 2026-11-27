-- Tests for the trash — supabase/migrations/20261127160000_cc_trash.sql
-- (docs/trash.md): deleted tours and things wait 14 days, may be restored,
-- are warned of in Telegram 2 days before and then wiped out with their files;
-- a tour travellers sent requests for is kept.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_trash_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

\ir ../migrations/20261127160000_cc_trash.sql
\ir ../migrations/20261127160000_cc_trash.sql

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

create function pg_temp.fails(_sql text, _code text) returns boolean language plpgsql as $$
begin
  execute _sql;
  return false;
exception when others then
  return sqlerrm like _code || ':%' or sqlstate = _code;
end $$;

-- …01 an admin, …02 a moderator, …03 an organizer, …04 a shop's account,
-- …05 a traveller, …06 another organizer.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7a000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
-- Tours: …11 no requests (deleted by its organizer), …12 with a request, …13
-- deleted by an admin, …14 another organizer's, …15 not deleted.
create function pg_temp.t(_n integer) returns uuid language sql immutable as $$
  select ('7a100000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.i(_n integer) returns uuid language sql immutable as $$
  select ('7a200000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.media(_user integer, _file text) returns text language sql immutable as $$
  select 'https://files.test/storage/v1/object/public/tour-media/' || pg_temp.u(_user) || '/' || _file $$;
create function pg_temp.pic(_file text) returns text language sql immutable as $$
  select 'https://files.test/storage/v1/object/public/shop-media/' || pg_temp.u(4) || '/' || _file $$;
create function pg_temp.trash_id(_entity uuid) returns uuid language sql security definer as $$
  select id from public.trash where entity_id = _entity $$;
-- Moves the clock of an entry: its purge date is _days from now.
create function pg_temp.due(_entity uuid, _days numeric) returns void language sql security definer as $$
  update public.trash set purge_after = now() + make_interval(secs => _days * 86400) where entity_id = _entity $$;

delete from public.telegram_notifications;
delete from public.telegram_shop_notifications;
delete from public.trash;
delete from public.storage_purge;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'trash-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 6) n;
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id = pg_temp.u(2);
update public.profiles set preferred_language = 'en' where id = pg_temp.u(3);
insert into public.organizer_profiles (id, user_id, display_name, type) values
  ('7a300000-0000-4000-8000-000000000003', pg_temp.u(3), 'Тур Ала-Арча', 'company'),
  ('7a300000-0000-4000-8000-000000000006', pg_temp.u(6), 'Другой', 'company');
insert into public.tours (id, organizer_id, slug, title, price_kgs, status) values
  (pg_temp.t(11), '7a300000-0000-4000-8000-000000000003', 'trash-a', 'Озеро Ала-Куль', 9000, 'published'),
  (pg_temp.t(12), '7a300000-0000-4000-8000-000000000003', 'trash-b', 'Сон-Куль', 7000, 'published'),
  (pg_temp.t(13), '7a300000-0000-4000-8000-000000000003', 'trash-c', 'Нарушение', 5000, 'published'),
  (pg_temp.t(14), '7a300000-0000-4000-8000-000000000006', 'trash-d', 'Чужой', 5000, 'published'),
  (pg_temp.t(15), '7a300000-0000-4000-8000-000000000003', 'trash-e', 'Копия Ала-Куля', 9000, 'published');
insert into public.tour_media (tour_id, url, is_cover, sort_order) values
  (pg_temp.t(11), pg_temp.media(3, 'cover.jpg'), true, 0),
  (pg_temp.t(11), pg_temp.media(3, 'shared.jpg'), false, 1),
  (pg_temp.t(11), '/demo/kyrgyzstan.jpg', false, 2),
  (pg_temp.t(15), pg_temp.media(3, 'shared.jpg'), true, 0);
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at)
values (gen_random_uuid(), pg_temp.t(12), pg_temp.u(5), 'Айжан', '+996555000005', current_date + 10, 'new', now());
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
  (pg_temp.u(3), 870003, 870003, true),
  (pg_temp.u(4), 870004, 870004, true);
insert into public.shop_sellers (id, slug, name, kind, city, user_id, is_active) values
  ('7a400000-0000-4000-8000-000000000004', 'trash-shop', 'Перевал', 'rental', 'Бишкек', pg_temp.u(4), true);
insert into public.shop_items (id, seller_id, category_id, slug, title_ru, sale_price, photos, is_active, status) values
  (pg_temp.i(1), '7a400000-0000-4000-8000-000000000004', (select id from public.shop_categories order by sort_order limit 1),
    'lamp', 'Фонарь', 1200, array[pg_temp.pic('lamp.webp')], true, 'published'),
  (pg_temp.i(2), '7a400000-0000-4000-8000-000000000004', (select id from public.shop_categories order by sort_order limit 1),
    'tent', 'Палатка', 9000, array[pg_temp.pic('tent.webp')], true, 'published');

-- ====================================================================
-- 1) A tour goes to the trash, with 14 days and who deleted it
-- ====================================================================
select pg_temp.act_as(pg_temp.u(3));
select public.soft_delete_tour(pg_temp.t(11));
select public.soft_delete_tour(pg_temp.t(12));
select pg_temp.act_as(pg_temp.u(1));
select public.admin_delete_tour(pg_temp.t(13));
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 3 and bool_and(purge_after between now() + interval '13 days 23 hours' and now() + interval '14 days 1 hour')
   from public.trash where kind = 'tour'),
  '1) three deleted tours wait 14 days');
select pg_temp.check(
  (select by_owner and owner_id = pg_temp.u(3) and title = 'Озеро Ала-Куль' from public.trash where entity_id = pg_temp.t(11))
    and (select not by_owner and deleted_by = pg_temp.u(1) from public.trash where entity_id = pg_temp.t(13)),
  '1) deleted by the organizer or by an admin');

-- ====================================================================
-- 2) A thing goes to the trash whole; its photo stays in use
-- ====================================================================
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(public.seller_delete_shop_item(pg_temp.i(1)) = '{}'::text[],
  '2) the shop deletes a thing: no files to remove now');
select pg_temp.act_as(pg_temp.u(2));
select public.admin_delete_shop_item(pg_temp.i(2));
select pg_temp.owner();
select pg_temp.check(
  not exists (select 1 from public.shop_items where id in (pg_temp.i(1), pg_temp.i(2)))
    and (select data ->> 'title_ru' = 'Фонарь' and by_owner and seller_id = '7a400000-0000-4000-8000-000000000004'
         from public.trash where entity_id = pg_temp.i(1)),
  '2) the thing left the shop and waits in the trash as it was');
select pg_temp.check(public.shop_media_used(pg_temp.u(4) || '/lamp.webp'),
  '2) its photo counts as used: nobody deletes the file meanwhile');

-- ====================================================================
-- 3) Lists: the team sees all; an author sees their own
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select jsonb_array_length(public.staff_trash()) = 5),
  '3) the team sees the whole trash');
select pg_temp.check(
  (select (x ->> 'kept')::boolean and x ->> 'place' = 'Тур Ала-Арча'
   from jsonb_array_elements(public.staff_trash()) x where x ->> 'entity_id' = pg_temp.t(12)::text),
  '3) a tour with a request is marked kept');
select pg_temp.check(
  (select x ->> 'photo' = pg_temp.media(3, 'cover.jpg') and x ->> 'owner' = 'Человек 3'
   from jsonb_array_elements(public.staff_trash()) x where x ->> 'entity_id' = pg_temp.t(11)::text),
  '3) the cover and the owner');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select array_agg(x ->> 'entity_id' order by x ->> 'entity_id')
   from jsonb_array_elements(public.my_trash()) x)
    = array[pg_temp.t(11)::text, pg_temp.t(12)::text, pg_temp.t(13)::text],
  '3) the organizer sees their three tours');
select pg_temp.check(pg_temp.fails('select public.staff_trash()', 'moderator_only'),
  '3) …not the whole trash');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(jsonb_array_length(public.my_trash()) = 2, '3) the shop sees its two things');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(jsonb_array_length(public.my_trash()) = 0, '3) a traveller sees nothing');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.fails('select public.my_trash()', '42501'), '3) a guest cannot ask');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(pg_temp.fails('select count(*) from public.trash', '42501'), '3) the table is closed');

-- ====================================================================
-- 4) Restore: the author — what they deleted; the team — anything
-- ====================================================================
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.fails(format('select public.trash_restore(%L)', pg_temp.trash_id(pg_temp.t(13))), 'trash_not_yours'),
  '4) the organizer cannot restore a tour an admin deleted');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(pg_temp.fails(format('select public.trash_restore(%L)', pg_temp.trash_id(pg_temp.t(11))), 'trash_not_found'),
  '4) nor another organizer this one''s');
select pg_temp.act_as(pg_temp.u(3));
select public.trash_restore(pg_temp.trash_id(pg_temp.t(12)));
select pg_temp.owner();
select pg_temp.check(
  (select deleted_at is null and status = 'published' from public.tours where id = pg_temp.t(12))
    and not exists (select 1 from public.trash where entity_id = pg_temp.t(12)),
  '4) the organizer restores their tour: on the site again, out of the trash');
select pg_temp.act_as(pg_temp.u(3));
select public.soft_delete_tour(pg_temp.t(12));
select pg_temp.act_as(pg_temp.u(4));
select public.trash_restore(pg_temp.trash_id(pg_temp.i(1)));
select pg_temp.owner();
select pg_temp.check(
  (select title_ru = 'Фонарь' and is_active and status = 'published' and photos = array[pg_temp.pic('lamp.webp')]
   from public.shop_items where id = pg_temp.i(1)),
  '4) the shop restores its thing as it was, with the same id');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.fails(format('select public.trash_restore(%L)', pg_temp.trash_id(pg_temp.i(2))), 'trash_not_yours'),
  '4) …but not one the team deleted');
-- A new thing took the address meanwhile.
select pg_temp.owner();
insert into public.shop_items (seller_id, category_id, slug, title_ru, sale_price, is_active)
values ('7a400000-0000-4000-8000-000000000004', (select id from public.shop_categories order by sort_order limit 1),
  'tent', 'Новая палатка', 8000, true);
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails(format('select public.trash_restore(%L)', pg_temp.trash_id(pg_temp.i(2))), 'trash_slug_taken'),
  '4) the address is taken: said so, nothing changes');
select pg_temp.owner();
delete from public.shop_items where slug = 'tent';
select pg_temp.act_as(pg_temp.u(2));
select public.trash_restore(pg_temp.trash_id(pg_temp.i(2)));
select pg_temp.owner();
select pg_temp.check(exists (select 1 from public.shop_items where id = pg_temp.i(2))
    and exists (select 1 from public.admin_audit_log where action = 'trash.restore' and entity_id = pg_temp.i(2)),
  '4) the moderator restores it; the journal has it');
select pg_temp.act_as(pg_temp.u(4));
select public.seller_delete_shop_item(pg_temp.i(1));

-- ====================================================================
-- 5) Two days before: a message in Telegram, once
-- ====================================================================
select pg_temp.owner();
select pg_temp.due(pg_temp.t(11), 1.5);
select pg_temp.due(pg_temp.t(12), 1.5);
select pg_temp.due(pg_temp.i(1), 1.9);
select pg_temp.check(public.trash_daily() = '{"warned": 2, "purged": 0}'::jsonb,
  '5) two warnings, nothing wiped out yet');
select pg_temp.check(
  (select lang = 'en' and chat_id = 870003 and data ->> 'title' = 'Озеро Ала-Куль' and (data ->> 'by_owner')::boolean
   from public.telegram_notifications where kind = 'tour_purge_soon'),
  '5) the organizer: «tour_purge_soon» in their language');
select pg_temp.check(
  (select count(*) = 1 from public.telegram_notifications where kind = 'tour_purge_soon'),
  '5) not for the kept tour with a request');
select pg_temp.check(
  (select data ->> 'title' = 'Фонарь' and data ->> 'seller_name' = 'Перевал'
   from public.telegram_shop_notifications where kind = 'shop_item_purge_soon'),
  '5) the shop: «shop_item_purge_soon»');
select pg_temp.check(public.trash_daily() = '{"warned": 0, "purged": 0}'::jsonb, '5) not twice');
select pg_temp.check(
  (select jsonb_array_length(public.telegram_notifications_claim(100, true, true, true, true)) = 0),
  '5) an older bot does not take it');
select pg_temp.check(
  (select jsonb_array_length(public.telegram_notifications_claim(100, true, true, true, true, true)) = 1),
  '5) a bot that knows the message takes it');

-- ====================================================================
-- 6) In time: wiped out with the files; the kept tour stays
-- ====================================================================
select pg_temp.due(pg_temp.t(11), -0.1);
select pg_temp.due(pg_temp.t(12), -0.1);
select pg_temp.due(pg_temp.i(1), -0.1);
select pg_temp.check(public.trash_daily() = '{"warned": 0, "purged": 2}'::jsonb, '6) two wiped out');
select pg_temp.check(
  not exists (select 1 from public.tours where id = pg_temp.t(11))
    and not exists (select 1 from public.tour_media where tour_id = pg_temp.t(11))
    and not exists (select 1 from public.trash where entity_id in (pg_temp.t(11), pg_temp.i(1))),
  '6) the tour and the thing are gone, with the tour''s photos');
select pg_temp.check(
  (select array_agg(bucket || ':' || path order by bucket, path) from public.storage_purge)
    = array['shop-media:' || pg_temp.u(4) || '/lamp.webp', 'tour-media:' || pg_temp.u(3) || '/cover.jpg'],
  '6) their files are queued — not a photo another tour shows, not a demo picture');
select pg_temp.check(
  exists (select 1 from public.tours where id = pg_temp.t(12) and deleted_at is not null)
    and exists (select 1 from public.trash where entity_id = pg_temp.t(12)),
  '6) a tour with a request is kept: the traveller''s history stays');
select pg_temp.check(
  (select jsonb_array_length(public.trash_files_claim(100)) = 2),
  '6) the bot takes the files');
select public.trash_files_done((select array_agg(id) from public.storage_purge));
select pg_temp.check(not exists (select 1 from public.storage_purge), '6) …and marks them removed');

-- ====================================================================
-- 7) An admin wipes out at once; a moderator cannot
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails(format('select public.trash_purge_now(%L)', pg_temp.trash_id(pg_temp.t(13))), 'admin_only'),
  '7) a moderator cannot wipe out');
select pg_temp.act_as(pg_temp.u(1));
select public.trash_purge_now(pg_temp.trash_id(pg_temp.t(13)));
select pg_temp.check(pg_temp.fails(format('select public.trash_purge_now(%L)', pg_temp.trash_id(pg_temp.t(12))), 'trash_kept'),
  '7) not a tour with a request');
select pg_temp.owner();
select pg_temp.check(not exists (select 1 from public.tours where id = pg_temp.t(13))
    and exists (select 1 from public.admin_audit_log where action = 'trash.purge' and entity_id = pg_temp.t(13)),
  '7) the admin wiped it out; the journal has it');

-- ====================================================================
-- 8) Rights
-- ====================================================================
select pg_temp.check(
  not has_function_privilege('authenticated', 'public.trash_daily()', 'execute')
    and not has_function_privilege('authenticated', 'public.trash_files_claim(integer)', 'execute')
    and has_function_privilege('service_role', 'public.trash_files_claim(integer)', 'execute')
    and not has_function_privilege('anon', 'public.trash_restore(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean, boolean)', 'execute')
    and has_function_privilege('service_role', 'public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean, boolean)', 'execute'),
  '8) the daily run, the files and the queue are the server''s');

rollback;
