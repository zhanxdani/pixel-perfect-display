-- Tests for drizzle/migrations/0012_cc_living_home.sql
-- (docs/living-home.md): hero media, category photos, get_hero_data,
-- get_live_feed and the admin functions; section 8 — the «stories» fields of
-- drizzle/migrations/0024_cc_hero_stories.sql.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_living_home_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …»; the
-- first failing check aborts.

begin;

do $$
begin
  execute 'load ''safeupdate''';
  raise notice 'pg-safeupdate is on';
exception when others then
  raise notice 'pg-safeupdate is not installed: DELETE / UPDATE without WHERE are not caught';
end $$;

-- ---------- helpers ----------
create function pg_temp.act_as(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', 'authenticated')::text end, true);
end $$;

create function pg_temp.act_as_anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.act_as_system() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if _ok is distinct from true then
    raise exception 'FAIL: %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.check_error(_sql text, _code text, _name text) returns void
language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    if position(_code in sqlerrm) = 0 then
      raise exception 'FAIL: % — unexpected error: %', _name, sqlerrm;
    end if;
    raise notice 'PASS % (%)', _name, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % — no error, expected «%»', _name, _code;
end $$;

-- Ids: …01 admin, …02 organizer, …03 traveller (Айнура Садыкова), …04 a second traveller.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('c7000000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;
create function pg_temp.id(_n integer) returns uuid language sql immutable as $$
  select ('d7000000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;
-- A public URL of a file in site-media, like the Storage API gives.
create function pg_temp.media(_path text) returns text language sql immutable as $$
  select 'https://example.supabase.co/storage/v1/object/public/site-media/' || _path
$$;
-- A file the admin uploaded (what Storage records).
create function pg_temp.upload(_path text, _mime text, _size bigint) returns void language sql as $$
  insert into storage.objects (bucket_id, name, owner, metadata)
  values ('site-media', _path, 'c7000000-0000-0000-0000-000000000001',
    jsonb_build_object('mimetype', _mime, 'size', _size))
$$;
create function pg_temp.hero(_lang text default 'ru') returns jsonb language sql as $$
  select public.get_hero_data(_lang)
$$;
create function pg_temp.cat(_lang text, _id uuid) returns jsonb language sql as $$
  select c from jsonb_array_elements(public.get_hero_data(_lang) -> 'categories') c where (c ->> 'id')::uuid = _id
$$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at, created_at)
select pg_temp.u(n), 'living-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now(), now() - interval '90 days'
from generate_series(1, 4) n;
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set name = 'Айнура Садыкова', avatar_url = '/demo/a.jpg' where id = pg_temp.u(3);
update public.profiles set name = '' where id = pg_temp.u(4);

insert into public.regions (id, name_ru, name_en, slug) values (pg_temp.id(1), 'Область', 'Region', 'living-region');
insert into public.organizer_profiles (id, user_id, slug, display_name, region_id)
values (pg_temp.id(2), pg_temp.u(2), 'living-org', 'Живой тур', pg_temp.id(1));

-- Categories: A — its own photo; B — tours, no photo; C — no tours; D — hidden.
insert into public.categories (id, name_ru, name_en, slug, sort_order, is_active, cover_url, cover_alt_ru) values
  (pg_temp.id(11), 'Горы', 'Mountains', 'living-a', 1, true, pg_temp.media('categories/a.jpg'), 'Пики'),
  (pg_temp.id(12), 'Озёра', 'Lakes', 'living-b', 2, true, null, null),
  (pg_temp.id(13), 'Кочевники', 'Nomads', 'living-c', 3, true, null, null),
  (pg_temp.id(14), 'Скрытая', 'Hidden', 'living-d', 4, false, null, null);

-- Tours of B: T1 rated higher than T2; T3 a draft. T4 in A.
insert into public.tours (id, organizer_id, slug, title, short_description, price_kgs, duration_hours,
  max_participants, format, status, published_at) values
  (pg_temp.id(21), pg_temp.id(2), 'living-t1', 'Сон-Куль', 'Озеро.', 5000, 48, 10, 'group', 'published', now() - interval '20 days'),
  (pg_temp.id(22), pg_temp.id(2), 'living-t2', 'Иссык-Куль', 'Озеро.', 3000, 24, 10, 'group', 'published', now() - interval '10 days'),
  (pg_temp.id(23), pg_temp.id(2), 'living-t3', 'Черновик', 'Озеро.', 3000, 24, 10, 'group', 'draft', null),
  (pg_temp.id(24), pg_temp.id(2), 'living-t4', 'Ала-Арча', 'Горы.', 2000, 8, 10, 'group', 'published', now() - interval '5 days');
insert into public.tour_categories (tour_id, category_id) values
  (pg_temp.id(21), pg_temp.id(12)), (pg_temp.id(22), pg_temp.id(12)), (pg_temp.id(23), pg_temp.id(12)),
  (pg_temp.id(24), pg_temp.id(11));
insert into public.tour_media (tour_id, url, is_cover, sort_order) values
  (pg_temp.id(21), '/demo/t1-second.jpg', false, 0),
  (pg_temp.id(21), '/demo/t1-cover.jpg', true, 1),
  (pg_temp.id(22), '/demo/t2.jpg', true, 0),
  (pg_temp.id(23), '/demo/t3.jpg', true, 0);

-- Bookings and reviews: three good ones for T1, the rest filtered out.
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status)
select pg_temp.id(30 + n), case when n <= 6 then pg_temp.id(21) else pg_temp.id(22) end,
  case when n % 2 = 0 then pg_temp.u(4) else pg_temp.u(3) end, 'Гость', '+996 555 000 000', current_date - 30, 'completed'
from generate_series(1, 8) n;
insert into public.reviews (id, booking_id, tour_id, organizer_id, tourist_id, rating, text, status, language, created_at)
values
  (pg_temp.id(41), pg_temp.id(31), pg_temp.id(21), pg_temp.id(2), pg_temp.u(3), 5,
   'Прекрасная поездка: юрты, озеро и звёзды. Гид всё показал и рассказал. Пишите мне +996 555 123 456 или aynura@mail.kg, @aynura_travel', 'published', 'ru', now() - interval '5 days'),
  (pg_temp.id(42), pg_temp.id(32), pg_temp.id(21), pg_temp.id(2), pg_temp.u(4), 5,
   repeat('Очень красиво и спокойно, ', 12) || 'спасибо организаторам!', 'published', 'ru', now() - interval '4 days'),
  (pg_temp.id(43), pg_temp.id(33), pg_temp.id(21), pg_temp.id(2), pg_temp.u(3), 4,
   'Третий хороший отзыв к этому туру — в ленте его быть не должно, там не больше двух.', 'published', 'ru', now() - interval '6 days'),
  (pg_temp.id(44), pg_temp.id(34), pg_temp.id(21), pg_temp.id(2), pg_temp.u(4), 5,
   'Скрытый отзыв, длинный, хороший, но администратор его скрыл, поэтому в ленте его нет.', 'hidden', 'ru', now() - interval '1 day'),
  (pg_temp.id(45), pg_temp.id(35), pg_temp.id(21), pg_temp.id(2), pg_temp.u(3), 3,
   'Средне: дорога долгая, кормили не очень, но озеро красивое. Тройка — в ленту не попадает.', 'published', 'ru', now() - interval '1 day'),
  (pg_temp.id(46), pg_temp.id(36), pg_temp.id(21), pg_temp.id(2), pg_temp.u(4), 5,
   'Коротко: супер!', 'published', 'ru', now() - interval '1 day'),
  (pg_temp.id(47), pg_temp.id(37), pg_temp.id(22), pg_temp.id(2), pg_temp.u(3), 5,
   'Great trip around Issyk-Kul with a friendly guide, tasty food and lots of stops for photos.', 'published', 'en', now() - interval '2 days');
-- Ratings as the review triggers would keep them; T1 is in the «top rated» row.
update public.tours set average_rating = 4.8, total_reviews = 5 where id = pg_temp.id(21);
update public.tours set average_rating = 4.2, total_reviews = 1 where id = pg_temp.id(22);

-- Contests: a running one (approved + pending entries), a draft and a cancelled one.
insert into public.contests (id, slug, title, status) values
  (pg_temp.id(51), 'living-running', 'Лучшее фото', 'voting'),
  (pg_temp.id(52), 'living-draft', 'Черновик', 'draft'),
  (pg_temp.id(53), 'living-cancelled', 'Отменён', 'cancelled');
insert into public.contest_entries (id, contest_id, user_id, photo_url, photo_width, photo_height, title, status,
  instagram_handle_snapshot, approved_at) values
  (pg_temp.id(61), pg_temp.id(51), pg_temp.u(3), '/demo/e1.jpg', 2000, 1500, 'Рассвет', 'approved', 'aynura', now() - interval '1 hour'),
  (pg_temp.id(62), pg_temp.id(51), pg_temp.u(4), '/demo/e2.jpg', 2000, 1500, 'На модерации', 'pending', null, null),
  (pg_temp.id(63), pg_temp.id(52), pg_temp.u(3), '/demo/e3.jpg', 2000, 1500, 'Из черновика', 'approved', null, now()),
  (pg_temp.id(64), pg_temp.id(53), pg_temp.u(3), '/demo/e4.jpg', 2000, 1500, 'Из отменённого', 'approved', null, now());

-- Files the admin «uploaded».
select pg_temp.upload('hero/photo.jpg', 'image/jpeg', 2 * 1024 * 1024);
select pg_temp.upload('hero/big.jpg', 'image/jpeg', 11 * 1024 * 1024);
select pg_temp.upload('hero/clip.mp4', 'video/mp4', 9 * 1024 * 1024);
select pg_temp.upload('hero/poster.jpg', 'image/jpeg', 800 * 1024);
select pg_temp.upload('hero/fake.mp4', 'image/png', 1024);
select pg_temp.upload('categories/b.jpg', 'image/webp', 900 * 1024);
select pg_temp.upload('other/x.jpg', 'image/jpeg', 1024);

-- ---------- 1. one active hero; guests read only it ----------
select pg_temp.check((select count(*) = 1 from public.site_hero_media where is_active), '1) the seed is the one active hero');
select pg_temp.check((select kind = 'image' and image_url is not null from public.site_hero_media where is_active),
  '1) …an image (the current first hero photo)');
insert into public.site_hero_media (kind, image_url, alt_ru) values ('image', pg_temp.media('hero/photo.jpg'), 'Неактивный');
select pg_temp.check_error($$insert into public.site_hero_media (kind, image_url, alt_ru, is_active)
  values ('image', '/x.jpg', 'Второй активный', true)$$, 'site_hero_media_one_active', '1) a second active hero is refused');
select pg_temp.act_as_anon();
select pg_temp.check((select count(*) = 1 and bool_and(is_active) from public.site_hero_media), '1) guests read only the active hero row');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check((select count(*) = 1 from public.site_hero_media), '1) …people too');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((select count(*) = 2 from public.site_hero_media), '1) admins read the history');

-- ---------- 2. admin functions are for admins ----------
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error($$select public.admin_upsert_hero_media('{"kind": "image"}')$$, 'admin_only', '2) upsert: admins only');
select pg_temp.check_error(format('select public.admin_set_active_hero_media(%L)', pg_temp.id(1)), 'admin_only', '2) activate: admins only');
select pg_temp.check_error(format('select public.admin_delete_hero_media(%L)', pg_temp.id(1)), 'admin_only', '2) delete: admins only');
select pg_temp.check_error(format('select public.admin_update_category_cover(%L, null, null, null, 50, 50)', pg_temp.id(12)),
  'admin_only', '2) category photo: admins only');
select pg_temp.check_error('select public.admin_list_category_photos()', 'admin_only', '2) category photo list: admins only');
select pg_temp.check_error('select public.admin_unused_site_media(array[''x''])', 'admin_only', '2) unused files: admins only');
select pg_temp.act_as_anon();
select pg_temp.check_error($$select public.admin_upsert_hero_media('{"kind": "image"}')$$, 'permission denied', '2) guests cannot call them at all');

-- ---------- 3. saving a background: files, sizes, texts ----------
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error(format($$select public.admin_upsert_hero_media(jsonb_build_object(
  'kind', 'image', 'image_url', %L, 'image_width', 1600, 'alt_ru', 'Горы'))$$, pg_temp.media('hero/photo.jpg')),
  'hero_media_too_small', '3) a photo narrower than 1920px is refused');
select pg_temp.check_error(format($$select public.admin_upsert_hero_media(jsonb_build_object(
  'kind', 'image', 'image_url', %L, 'image_width', 2400, 'alt_ru', 'Горы'))$$, pg_temp.media('hero/big.jpg')),
  'site_media_too_large', '3) a photo over 10 MB is refused');
select pg_temp.check_error(format($$select public.admin_upsert_hero_media(jsonb_build_object(
  'kind', 'image', 'image_url', %L, 'image_width', 2400, 'alt_ru', 'Горы'))$$, pg_temp.media('other/x.jpg')),
  'site_media_invalid_file', '3) a file outside site-media/hero is refused');
select pg_temp.check_error(format($$select public.admin_upsert_hero_media(jsonb_build_object(
  'kind', 'image', 'image_url', %L, 'image_width', 2400))$$, pg_temp.media('hero/photo.jpg')),
  'hero_media_alt_required', '3) the Russian description is required');
select pg_temp.check_error(format($$select public.admin_upsert_hero_media(jsonb_build_object(
  'kind', 'video', 'video_mp4_url', %L, 'video_duration', 12, 'alt_ru', 'Видео'))$$, pg_temp.media('hero/clip.mp4')),
  'hero_media_poster_required', '3) a video needs a poster');
select pg_temp.check_error(format($$select public.admin_upsert_hero_media(jsonb_build_object(
  'kind', 'video', 'video_mp4_url', %L, 'video_duration', 25, 'poster_url', %L, 'poster_width', 1920, 'alt_ru', 'Видео'))$$,
  pg_temp.media('hero/clip.mp4'), pg_temp.media('hero/poster.jpg')),
  'hero_media_video_too_long', '3) a video over 20 s is refused');
select pg_temp.check_error(format($$select public.admin_upsert_hero_media(jsonb_build_object(
  'kind', 'video', 'video_mp4_url', %L, 'video_duration', 10, 'poster_url', %L, 'poster_width', 1920, 'alt_ru', 'Видео'))$$,
  pg_temp.media('hero/fake.mp4'), pg_temp.media('hero/poster.jpg')),
  'site_media_invalid_type', '3) an MP4 that is not a video is refused');
select pg_temp.check_error(format($$select public.admin_upsert_hero_media(jsonb_build_object(
  'kind', 'image', 'image_url', %L, 'image_width', 2400, 'alt_ru', 'Горы', 'place_href', 'javascript:alert(1)'))$$,
  pg_temp.media('hero/photo.jpg')), 'hero_media_invalid_link', '3) the place link is a site path or https');

create temp table ids (name text primary key, id uuid);
grant all on ids to anon, authenticated;
insert into ids values ('photo', public.admin_upsert_hero_media(jsonb_build_object(
  'kind', 'image', 'image_url', pg_temp.media('hero/photo.jpg'), 'image_width', 2400,
  'alt_ru', '  Горы на закате  ', 'alt_en', '', 'place_label_ru', 'Ала-Арча', 'place_href', '/tours?q=ala',
  'focal_x', 30, 'focal_y', 70)));
insert into ids values ('video', public.admin_upsert_hero_media(jsonb_build_object(
  'kind', 'video', 'video_mp4_url', pg_temp.media('hero/clip.mp4'), 'video_duration', 14.8,
  'poster_url', pg_temp.media('hero/poster.jpg'), 'poster_width', 1920, 'alt_ru', 'Облака над озером')));
select pg_temp.check((select alt_ru = 'Горы на закате' and alt_en is null and focal_x = 30 and focal_y = 70
    and not is_active and created_by = pg_temp.u(1)
  from public.site_hero_media where id = (select id from ids where name = 'photo')),
  '3) a photo is saved trimmed, inactive, with its focal point');
select pg_temp.check((select kind = 'video' and image_url is null and poster_url is not null
  from public.site_hero_media where id = (select id from ids where name = 'video')), '3) a video is saved with its poster');
select pg_temp.check((select count(*) = 2 from public.admin_audit_log where action = 'hero_media.create'),
  '3) both are in the audit log');

-- ---------- 4. activating and deleting ----------
select public.admin_set_active_hero_media((select id from ids where name = 'video'));
select pg_temp.check((select count(*) = 1 from public.site_hero_media where is_active)
    and (select is_active from public.site_hero_media where id = (select id from ids where name = 'video')),
  '4) activating keeps exactly one active hero');
select pg_temp.check((select count(*) = 1 from public.admin_audit_log where action = 'hero_media.activate'),
  '4) …and is logged');
select pg_temp.act_as_anon();
select pg_temp.check((public.get_hero_data('en') -> 'media' ->> 'kind') = 'video'
    and (public.get_hero_data('en') -> 'media' ->> 'alt') = 'Облака над озером',
  '4) get_hero_data gives the active video (no English text → Russian)');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error(format('select public.admin_delete_hero_media(%L)', (select id from ids where name = 'video')),
  'hero_media_active', '4) the active hero cannot be deleted');
select public.admin_set_active_hero_media((select id from ids where name = 'photo'));
select pg_temp.check(
  (select public.admin_delete_hero_media((select id from ids where name = 'video')) -> 'paths')
    = '["hero/clip.mp4", "hero/poster.jpg"]'::jsonb,
  '4) deleting returns its files to remove from Storage');
select pg_temp.check(not exists (select 1 from public.site_hero_media where id = (select id from ids where name = 'video')),
  '4) …and the row is gone');
select pg_temp.check(public.admin_unused_site_media(array[pg_temp.media('hero/photo.jpg'), pg_temp.media('hero/clip.mp4'),
    pg_temp.media('hero/clip.mp4'), 'https://example.com/x.jpg', null]) = array['hero/clip.mp4'],
  '4) unused files: only site-media files nothing uses any more');

-- ---------- 5. get_hero_data: categories and their photos ----------
select pg_temp.act_as_anon();
select pg_temp.check((select array_agg(c ->> 'slug' order by ord) from jsonb_array_elements(pg_temp.hero() -> 'categories')
    with ordinality as x(c, ord) where c ->> 'slug' like 'living-%') = array['living-a', 'living-b', 'living-c'],
  '5) active categories in sort order; the hidden one is not there');
select pg_temp.check((select c ->> 'photo_source' = 'category' and c ->> 'photo_url' = pg_temp.media('categories/a.jpg')
    and c ->> 'photo_alt' = 'Пики' from pg_temp.cat('ru', pg_temp.id(11)) c), '5) A: its own photo');
select pg_temp.check((select c ->> 'photo_source' = 'tour' and c ->> 'photo_url' = '/demo/t1-cover.jpg'
    and c ->> 'photo_alt' = 'Сон-Куль' and (c ->> 'tours_count')::int = 2
  from pg_temp.cat('ru', pg_temp.id(12)) c), '5) B: the cover of its highest-rated tour; drafts are not counted');
select pg_temp.check((select c ->> 'photo_source' is null and c ->> 'photo_url' is null and (c ->> 'tours_count')::int = 0
  from pg_temp.cat('ru', pg_temp.id(13)) c), '5) C: no tours — no photo');
select pg_temp.check((select c ->> 'name' = 'Lakes' and c ->> 'catalog_query' = 'category=' || pg_temp.id(12)
  from pg_temp.cat('en', pg_temp.id(12)) c), '5) names in the page''s language, the catalog link uses category=<id>');
select pg_temp.check(not exists (select 1 from public.categories where id = pg_temp.id(14)), '5) guests cannot read the hidden category');
select pg_temp.act_as_system();
insert into public.categories (id, name_ru, name_en, slug, sort_order) values (pg_temp.id(15), 'Новая', 'New', 'living-e', 5);
select pg_temp.act_as_anon();
select pg_temp.check(pg_temp.cat('ru', pg_temp.id(15)) is not null, '5) a new category is in get_hero_data at once');

-- ---------- 6. category photos ----------
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error(format('select public.admin_update_category_cover(%L, %L, null, null, 50, 50)',
  pg_temp.id(12), pg_temp.media('categories/b.jpg')), 'category_cover_alt_required', '6) the Russian description is required');
select pg_temp.check_error(format('select public.admin_update_category_cover(%L, %L, %L, null, 50, 50)',
  pg_temp.id(12), pg_temp.media('hero/photo.jpg'), 'Озеро'), 'site_media_invalid_file', '6) only files from site-media/categories');
select pg_temp.check((public.admin_update_category_cover(pg_temp.id(12), pg_temp.media('categories/b.jpg'), 'Озеро Сон-Куль',
    'Son-Kul Lake', 20, 80) ->> 'removed_path') is null, '6) a photo is set (nothing to remove)');
select pg_temp.check((select c ->> 'photo_source' = 'category' and c ->> 'photo_alt' = 'Son-Kul Lake'
    and (c ->> 'photo_focal_x')::int = 20 from pg_temp.cat('en', pg_temp.id(12)) c), '6) …it replaces the tour photo');
select pg_temp.check((select jsonb_agg(x -> 'photo_source') from jsonb_array_elements(public.admin_list_category_photos()) x
    where (x ->> 'id')::uuid in (pg_temp.id(12), pg_temp.id(14))) = '["category", null]'::jsonb,
  '6) the admin list has every category, hidden ones too, with the photo source');
select pg_temp.check((public.admin_update_category_cover(pg_temp.id(12), null, null, null, null, null) ->> 'removed_path')
  = 'categories/b.jpg', '6) removing returns the file to delete');
select pg_temp.check((select c ->> 'photo_source' = 'tour' from pg_temp.cat('ru', pg_temp.id(12)) c),
  '6) …and the tour photo is back');
select pg_temp.check((select count(*) = 2 from public.admin_audit_log where action = 'category.cover'), '6) both are logged');

-- ---------- 7. get_live_feed ----------
select pg_temp.act_as_anon();
create temp table feed as select public.get_live_feed('ru', 16) as f;
select pg_temp.check((select array_agg(p ->> 'title') from feed, jsonb_array_elements(f -> 'posts') p
    where p ->> 'contest_slug' like 'living-%') = array['Рассвет'],
  '7) posts: approved entries of running contests only (no pending, draft or cancelled)');
select pg_temp.check((select p ->> 'href' = '/contests/living-running/entries/' || pg_temp.id(61)
    and p ->> 'author_name' = 'Айнура Садыкова' and p ->> 'contest_title' = 'Лучшее фото'
  from feed, jsonb_array_elements(f -> 'posts') p where p ->> 'contest_slug' = 'living-running'), '7) …with the link and the author');
select pg_temp.check((select array_agg((c ->> 'id')::uuid order by ord) from feed,
    jsonb_array_elements(f -> 'comments') with ordinality as x(c, ord)
    where c ->> 'tour_slug' like 'living-%') = array[pg_temp.id(47), pg_temp.id(42), pg_temp.id(41)],
  '7) comments: 4–5 stars, long enough, published, at most 2 per tour, newest first');
select pg_temp.check((select c ->> 'author_display' = 'Айнура С.' and c ->> 'text' !~ '555|mail\.kg|@aynura'
    and c ->> 'text' like 'Прекрасная поездка%'
  from feed, jsonb_array_elements(f -> 'comments') c where (c ->> 'id')::uuid = pg_temp.id(41)),
  '7) a short author name; phones, emails and messenger names are taken out of the text');
select pg_temp.check((select char_length(c ->> 'text') <= 221 and c ->> 'text' like '%…' and c ->> 'author_display' = 'Путешественник'
  from feed, jsonb_array_elements(f -> 'comments') c where (c ->> 'id')::uuid = pg_temp.id(42)),
  '7) long texts are cut at a word with «…»; no name → «Путешественник»');
select pg_temp.check(not exists (
    select 1 from feed, jsonb_array_elements(f -> 'comments') c, jsonb_object_keys(c) k
    where k not in ('id', 'rating', 'text', 'author_display', 'author_avatar_url', 'language', 'tour_title', 'tour_slug', 'created_at'))
  and not exists (
    select 1 from feed, jsonb_array_elements(f -> 'posts') p, jsonb_object_keys(p) k
    where k ~ 'phone|email|whatsapp|telegram|contact'),
  '7) no contact fields');
select pg_temp.check((select array_agg(t ->> 'slug') from feed, jsonb_array_elements(f -> 'tours') t
    where t ->> 'slug' like 'living-%') @> array['living-t2', 'living-t4']
  and not exists (select 1 from feed, jsonb_array_elements(f -> 'tours') t where t ->> 'slug' in ('living-t1', 'living-t3')),
  '7) tours: not the top-rated ones, no drafts');
select pg_temp.check((select t ? 'photos' and t ? 'price_kgs' from feed, jsonb_array_elements(f -> 'tours') t
  where t ->> 'slug' = 'living-t2'), '7) …in the tour card shape');
select pg_temp.check((select f -> 'tours' from feed) = (public.get_live_feed('ru', 16) -> 'tours'),
  '7) the tour order is stable within a day');
select pg_temp.check(jsonb_array_length(public.get_live_feed('ru', 1) -> 'comments') = 1, '7) p_limit limits each list');

-- ---------- 8. get_hero_data: latest_published_at and tours_total ----------
-- B gets three more tours, each newer than T2 but not visible: hidden,
-- deleted, waiting for review. None of them may count.
select pg_temp.act_as_system();
insert into public.tours (id, organizer_id, slug, title, short_description, price_kgs, duration_hours,
  max_participants, format, status, published_at, deleted_at) values
  (pg_temp.id(25), pg_temp.id(2), 'living-t5', 'Скрытый', 'Озеро.', 3000, 24, 10, 'group', 'hidden', now() - interval '1 day', null),
  (pg_temp.id(26), pg_temp.id(2), 'living-t6', 'Удалённый', 'Озеро.', 3000, 24, 10, 'group', 'published', now() - interval '2 days', now()),
  (pg_temp.id(27), pg_temp.id(2), 'living-t7', 'На проверке', 'Озеро.', 3000, 24, 10, 'group', 'pending_review', now() - interval '3 hours', null);
insert into public.tour_categories (tour_id, category_id) values
  (pg_temp.id(25), pg_temp.id(12)), (pg_temp.id(26), pg_temp.id(12)), (pg_temp.id(27), pg_temp.id(12));
create temp table visible_count as select count(*)::int as n from public.living_visible_tours('ru');
grant select on visible_count to anon;

select pg_temp.act_as_anon();
select pg_temp.check((select (c ->> 'latest_published_at')::timestamptz
    = (select published_at from public.tours where id = pg_temp.id(22))
  from pg_temp.cat('ru', pg_temp.id(12)) c),
  '8) B: latest_published_at is its newest visible tour (T2); hidden, deleted, unpublished and draft tours do not count');
select pg_temp.check((select (c ->> 'tours_count')::int = 2 from pg_temp.cat('ru', pg_temp.id(12)) c),
  '8) …and they are not in its count either');
select pg_temp.check((select (c ->> 'latest_published_at')::timestamptz
    = (select published_at from public.tours where id = pg_temp.id(24))
  from pg_temp.cat('ru', pg_temp.id(11)) c), '8) A: its only tour''s date');
select pg_temp.check((select c ? 'latest_published_at' and c -> 'latest_published_at' = 'null'::jsonb
  from pg_temp.cat('ru', pg_temp.id(13)) c), '8) C: no tours — latest_published_at is null');
select pg_temp.check((pg_temp.hero() ->> 'tours_total')::int = (select n from visible_count),
  '8) tours_total is the number of visible tours');
select pg_temp.act_as_system();
insert into public.tour_categories (tour_id, category_id) values (pg_temp.id(22), pg_temp.id(11));
select pg_temp.act_as_anon();
select pg_temp.check((pg_temp.hero() ->> 'tours_total')::int = (select n from visible_count)
    and (select (c ->> 'tours_count')::int = 2 from pg_temp.cat('ru', pg_temp.id(11)) c),
  '8) a tour in two categories counts once in tours_total (and in each category)');
select pg_temp.check((select array_agg(k order by k) from jsonb_object_keys(pg_temp.hero()) k)
    = array['categories', 'media', 'tours_total'],
  '8) the top level: media, categories, tours_total');
select pg_temp.check((select array_agg(k order by k) from jsonb_object_keys(pg_temp.cat('ru', pg_temp.id(12))) k)
    = array['catalog_query', 'icon', 'id', 'latest_published_at', 'name', 'photo_alt', 'photo_focal_x',
      'photo_focal_y', 'photo_source', 'photo_url', 'slug', 'sort_order', 'tours_count', 'views_30d'],
  '8) a category: the fields it had, latest_published_at and views_30d (cc_hero_rows_views)');

rollback;
