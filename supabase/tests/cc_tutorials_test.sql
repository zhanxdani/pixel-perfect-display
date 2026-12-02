-- Tests for the video guides: supabase/migrations/20261102150000_cc_tutorials.sql
-- and the second skeleton, 20261202120000_cc_tutorials_v2.sql (docs/tutorials.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_tutorials_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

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
    if position(_code in sqlerrm) <> 1 then
      raise exception 'FAIL: % — unexpected error: %', _name, sqlerrm;
    end if;
    raise notice 'PASS % (%)', _name, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % — no error, expected «%»', _name, _code;
end $$;

create function pg_temp.media(_path text) returns text language sql immutable as $$
  select 'https://example.supabase.co/storage/v1/object/public/site-media/' || _path
$$;
create function pg_temp.upload(_path text, _mime text default 'video/mp4', _size bigint default 4000000)
returns void language sql as $$
  insert into storage.objects (bucket_id, name, owner, metadata)
  values ('site-media', _path, 'ad000000-0000-0000-0000-000000000001',
    jsonb_build_object('mimetype', _mime, 'size', _size))
$$;
-- A tutorial with a Russian title plus extra fields.
create function pg_temp.slug_of(_title text) returns text language sql as $$
  select rtrim(left(public.slugify(_title), 56), '-')
$$;
create function pg_temp.save(_id uuid, _title text, _extra jsonb default '{}') returns uuid
language sql as $$
  select public.admin_save_tutorial(_id, jsonb_build_object('title_ru', _title) || _extra)
$$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('ad000000-0000-0000-0000-000000000001', 'tut-admin@test.kg', '{"name": "Админ"}', now()),
  ('ad000000-0000-0000-0000-000000000002', 'tut-user@test.kg', '{"name": "Турист"}', now());
update public.profiles set is_admin = true where id = 'ad000000-0000-0000-0000-000000000001';
select pg_temp.upload('tutorials/one.mp4');
select pg_temp.upload('tutorials/two.mp4');
select pg_temp.upload('tutorials/huge.mp4', 'video/mp4', 16 * 1024 * 1024);
select pg_temp.upload('tutorials/clip.webm', 'video/webm');
select pg_temp.upload('tutorials/poster.jpg', 'image/jpeg', 300000);
select pg_temp.upload('tutorials/poster.gif', 'image/gif', 300000);
select pg_temp.upload('hero/other.mp4');

create temp table ids (key text primary key, id uuid);
grant all on ids to authenticated, anon;

-- ---------- 1. the seed and the reads ----------
select pg_temp.act_as_anon();
select pg_temp.check((select count(*) from public.tutorial_videos) = 16, '1) the skeleton: sixteen guides, a guest reads them');
select pg_temp.check(
  (select array_agg(slug order by sort_order) from public.tutorial_videos)
    = '{register,find-tour,tour-page,send-request,my-bookings,telegram,leave-review,trip-with-friends,language-currency,become-organizer,add-tour,moderation,departures,manage-tours,organizer-requests,organizer-profile}',
  '1) the seed order: travellers first, then organizers');
select pg_temp.check(
  (select array_agg(sort_order order by sort_order) from public.tutorial_videos) = (select array_agg(n) from generate_series(1, 16) n)
  and (select count(*) from public.tutorial_videos where audience = 'tourist' and sort_order <= 9) = 9
  and (select count(*) from public.tutorial_videos where audience = 'organizer' and sort_order >= 10) = 7,
  '1) travellers are 1–9, organizers 10–16');
select pg_temp.check(
  (select title_ru from public.tutorial_videos where slug = 'register') = 'Как зарегистрироваться и войти'
  and not exists (select 1 from public.tutorial_videos
    where concat_ws(' ', description_ru, description_en, description_ky) like '%tourricon.app%'),
  '1) the texts of the first skeleton are the new ones');
select pg_temp.check(
  (select count(*) from public.tutorial_videos where video_url is null and youtube_url is null and poster_url is null) = 16,
  '1) the seed has texts only — no files yet');
select pg_temp.check(
  (select count(*) from public.tutorial_videos where title_en is not null and title_ky is not null and description_ru is not null and description_en is not null and description_ky is not null) = 16,
  '1) the seed is written in three languages');

select pg_temp.act_as_system();
update public.tutorial_videos set is_active = false where slug = 'manage-tours';
select pg_temp.act_as_anon();
select pg_temp.check((select count(*) from public.tutorial_videos) = 15, '1) a guest does not see a hidden guide');
select pg_temp.act_as('ad000000-0000-0000-0000-000000000002');
select pg_temp.check((select count(*) from public.tutorial_videos) = 15, '1) a user does not see a hidden guide');
select pg_temp.act_as('ad000000-0000-0000-0000-000000000001');
select pg_temp.check((select count(*) from public.tutorial_videos) = 16, '1) the admin sees the hidden guide too');

-- ---------- 2. rights ----------
select pg_temp.act_as('ad000000-0000-0000-0000-000000000002');
select pg_temp.check_error($$select public.admin_save_tutorial(null, '{"title_ru": "x"}')$$, 'admin_only', '2) a user cannot save a guide');
select pg_temp.check_error($$select public.admin_delete_tutorial(gen_random_uuid())$$, 'admin_only', '2) a user cannot delete a guide');
select pg_temp.check_error($$select public.admin_reorder_tutorials('{}')$$, 'admin_only', '2) a user cannot reorder guides');
select pg_temp.check_error($$insert into public.tutorial_videos (slug, title_ru) values ('hack', 'x')$$, 'permission denied', '2) a user cannot insert directly');
select pg_temp.check_error($$update public.tutorial_videos set title_ru = 'x' where slug = 'register'$$, 'permission denied', '2) a user cannot update directly');
select pg_temp.act_as_anon();
select pg_temp.check_error($$select public.admin_save_tutorial(null, '{"title_ru": "x"}')$$, 'permission denied', '2) a guest cannot call admin_save_tutorial');

-- ---------- 3. create: validation ----------
select pg_temp.act_as('ad000000-0000-0000-0000-000000000001');
select pg_temp.check_error($$select public.admin_save_tutorial(null, null)$$, 'tutorial_invalid_data', '3) no data');
select pg_temp.check_error($$select public.admin_save_tutorial(null, '[]')$$, 'tutorial_invalid_data', '3) not an object');
select pg_temp.check_error($$select pg_temp.save(null, '  ')$$, 'tutorial_invalid_title', '3) an empty title');
select pg_temp.check_error($$select pg_temp.save(null, repeat('а', 121))$$, 'tutorial_text_too_long', '3) a title over 120 characters');
select pg_temp.check_error($$select pg_temp.save(null, 'Урок', '{"description_en": "$$ || repeat('a', 601) || $$"}')$$, 'tutorial_text_too_long', '3) a description over 600 characters');
select pg_temp.check_error($$select pg_temp.save(null, 'Урок', '{"audience": "staff"}')$$, 'tutorial_invalid_audience', '3) an unknown audience');
select pg_temp.check_error($$select pg_temp.save(null, 'Урок', '{"youtube_url": "https://vimeo.com/123456"}')$$, 'tutorial_invalid_youtube', '3) a link that is not YouTube');
select pg_temp.check_error($$select pg_temp.save(null, 'Урок', '{"youtube_url": "javascript:alert(1)"}')$$, 'tutorial_invalid_youtube', '3) a javascript: link');
select pg_temp.check_error($$select pg_temp.save(null, 'Урок', '{"slug": "Bad Slug"}')$$, 'tutorial_invalid_slug', '3) a slug with spaces and capitals');
select pg_temp.check_error($$select pg_temp.save(null, 'Урок', '{"slug": "register"}')$$, 'tutorial_slug_taken', '3) a slug of another guide');
select pg_temp.check_error($$select pg_temp.save(null, 'Урок', '{"duration_seconds": 0}')$$, 'tutorial_invalid_duration', '3) a zero duration');
select pg_temp.check_error($$select pg_temp.save(null, 'Урок', '{"duration_seconds": "abc"}')$$, 'tutorial_invalid_duration', '3) a duration that is not a number');
select pg_temp.check_error($$select pg_temp.save(null, 'Урок', jsonb_build_object('video_url', pg_temp.media('about/clip.mp4')))$$, 'site_media_invalid_file', '3) a video outside tutorials/');
select pg_temp.check_error($$select pg_temp.save(null, 'Урок', jsonb_build_object('video_url', pg_temp.media('tutorials/missing.mp4')))$$, 'site_media_invalid_file', '3) a video that was not uploaded');
select pg_temp.check_error($$select pg_temp.save(null, 'Урок', jsonb_build_object('video_url', pg_temp.media('tutorials/huge.mp4')))$$, 'site_media_too_large', '3) a video over 15 MB');
select pg_temp.check_error($$select pg_temp.save(null, 'Урок', jsonb_build_object('video_url', pg_temp.media('tutorials/clip.webm')))$$, 'site_media_invalid_type', '3) a WebM instead of MP4');
select pg_temp.check_error($$select pg_temp.save(null, 'Урок', jsonb_build_object('poster_url', pg_temp.media('tutorials/poster.gif')))$$, 'site_media_invalid_type', '3) a GIF poster');
select pg_temp.check_error($$select pg_temp.save(null, 'Урок', jsonb_build_object('poster_url', pg_temp.media('tutorials/one.mp4')))$$, 'site_media_invalid_type', '3) a video as the poster');

-- ---------- 4. create and update ----------
insert into ids values ('a', pg_temp.save(null, 'Как сменить язык сайта', jsonb_build_object(
  'audience', 'tourist', 'title_en', 'How to switch the language', 'description_ru', 'Глобус в шапке.',
  'video_url', pg_temp.media('tutorials/one.mp4'), 'poster_url', pg_temp.media('tutorials/poster.jpg'),
  'duration_seconds', 42.4, 'youtube_url', ' https://youtu.be/dQw4w9WgXcQ ')));
select pg_temp.check(
  (select slug = pg_temp.slug_of('Как сменить язык сайта') and sort_order = 17 and is_active and audience = 'tourist'
     and duration_seconds = 42 and youtube_url = 'https://youtu.be/dQw4w9WgXcQ' and title_en = 'How to switch the language'
   from public.tutorial_videos where id = (select id from ids where key = 'a')),
  '4) created: the slug from the title, at the end of the list, the duration rounded, the link trimmed');
insert into ids values ('b', pg_temp.save(null, 'Как сменить язык сайта', '{"audience": "organizer", "youtube_url": "https://www.youtube.com/shorts/dQw4w9WgXcQ"}'));
select pg_temp.check(
  (select slug = pg_temp.slug_of('Как сменить язык сайта') || '-2' and sort_order = 18 from public.tutorial_videos where id = (select id from ids where key = 'b')),
  '4) the same title gets -2');
select pg_temp.check_error($$select pg_temp.save((select id from ids where key = 'b'), 'Урок', jsonb_build_object('slug', pg_temp.slug_of('Как сменить язык сайта')))$$, 'tutorial_slug_taken', '4) cannot take a slug of another guide on update');
select pg_temp.check_error($$select pg_temp.save(gen_random_uuid(), 'Урок')$$, 'tutorial_not_found', '4) updating a guide that does not exist');

-- Update: the texts change, the file stays without a new check, the slug stays when empty.
select pg_temp.save((select id from ids where key = 'a'), 'Как сменить язык', jsonb_build_object(
  'video_url', pg_temp.media('tutorials/one.mp4'), 'poster_url', pg_temp.media('tutorials/poster.jpg'),
  'duration_seconds', 42, 'is_active', false, 'title_ky', 'Тилди кантип алмаштыруу керек'));
select pg_temp.check(
  (select title_ru = 'Как сменить язык' and slug = pg_temp.slug_of('Как сменить язык сайта') and not is_active and title_ky = 'Тилди кантип алмаштыруу керек'
     and title_en is null and youtube_url is null
   from public.tutorial_videos where id = (select id from ids where key = 'a')),
  '4) updated: new texts, fields not sent are cleared, the slug is kept');
-- A new slug on update.
select pg_temp.save((select id from ids where key = 'a'), 'Как сменить язык', '{"slug": "language", "is_active": true}');
select pg_temp.check((select slug = 'language' and video_url is null from public.tutorial_videos where id = (select id from ids where key = 'a')),
  '4) a new slug is saved; a payload without the video removes it');
-- The second file: the check runs for a changed file.
select pg_temp.check_error($$select pg_temp.save((select id from ids where key = 'a'), 'Как сменить язык', jsonb_build_object('video_url', pg_temp.media('tutorials/huge.mp4')))$$,
  'site_media_too_large', '4) a replaced file is checked');
select pg_temp.save((select id from ids where key = 'a'), 'Как сменить язык', jsonb_build_object('video_url', pg_temp.media('tutorials/two.mp4')));

-- ---------- 5. site_media_in_use ----------
select pg_temp.act_as_system();
select pg_temp.check(public.site_media_in_use('tutorials/two.mp4'), '5) a guide''s video is in use');
select pg_temp.check(not public.site_media_in_use('tutorials/one.mp4'), '5) a replaced video is free');
select pg_temp.check(not public.site_media_in_use('tutorials/poster.jpg'), '5) a removed poster is free');
select pg_temp.check(public.site_media_in_use('hero/other.mp4') = false, '5) other folders are untouched by the new branch');

-- ---------- 6. order ----------
select pg_temp.act_as('ad000000-0000-0000-0000-000000000001');
select pg_temp.check_error($$select public.admin_reorder_tutorials(array[(select id from ids where key = 'a')])$$, 'tutorial_invalid_order', '6) not every guide in the order');
select pg_temp.check_error($$select public.admin_reorder_tutorials((select array_agg(id) || (select id from ids where key = 'a') from public.tutorial_videos))$$, 'tutorial_invalid_order', '6) a guide twice');
select public.admin_reorder_tutorials((select array_agg(id order by sort_order desc) from public.tutorial_videos));
select pg_temp.check(
  (select slug from public.tutorial_videos order by sort_order limit 1) = pg_temp.slug_of('Как сменить язык сайта') || '-2'
  and (select slug from public.tutorial_videos order by sort_order desc limit 1) = 'register',
  '6) the order is reversed');

-- ---------- 7. delete ----------
select pg_temp.check(
  public.admin_delete_tutorial((select id from ids where key = 'a')) = array[pg_temp.media('tutorials/two.mp4')],
  '7) delete returns the video to remove');
select pg_temp.check(public.admin_delete_tutorial((select id from ids where key = 'b')) = '{}', '7) delete without files returns an empty list');
select pg_temp.check_error($$select public.admin_delete_tutorial((select id from ids where key = 'a'))$$, 'tutorial_not_found', '7) deleting twice');
select pg_temp.check((select count(*) from public.tutorial_videos) = 16, '7) the skeleton is intact');

-- ---------- 8. the log ----------
select pg_temp.act_as_system();
select pg_temp.check(
  (select array_agg(action order by created_at, action) from public.admin_audit_log
   where admin_id = 'ad000000-0000-0000-0000-000000000001' and entity = 'tutorial_video')
  @> '{tutorial.create,tutorial.update,tutorial.reorder,tutorial.delete}',
  '8) create, update, reorder and delete are in the log');
select pg_temp.check(
  (select count(*) from public.admin_audit_log where action = 'tutorial.update'
     and old_value ->> 'title_ru' = 'Как сменить язык сайта' and new_value ->> 'title_ru' = 'Как сменить язык') = 1,
  '8) the update entry keeps the row before and after');
select pg_temp.check(
  (select count(*) from public.admin_audit_log where action = 'tutorial.reorder'
     and old_value ->> 'order' like 'Как зарегистрироваться%' and new_value ->> 'order' like 'Как сменить язык%') = 1,
  '8) the reorder entry lists the titles before and after');

-- ---------- 9. the second skeleton again ----------
-- As production had it when the migration came: an admin's own title, an
-- admin's own description, a guide of the admin's among the planned ones, a
-- planned guide the admin made first, the order shuffled.
update public.tutorial_videos set title_ru = 'Регистрация за минуту' where slug = 'register';
update public.tutorial_videos set title_ru = 'Как редактировать туры и управлять заявками',
  description_ru = 'Своё описание' where slug = 'manage-tours';
update public.tutorial_videos set title_ru = 'Telegram: свой урок', description_ru = null where slug = 'telegram';
insert into public.tutorial_videos (slug, title_ru, sort_order) values ('own-guide', 'Свой урок', 3), ('own-later', 'Ещё урок', 12);
delete from public.tutorial_videos where slug = 'departures';
update public.tutorial_videos set sort_order = 40 - sort_order where slug not like 'own-%';
\ir ../migrations/20261202120000_cc_tutorials_v2.sql
select pg_temp.check(
  (select title_ru from public.tutorial_videos where slug = 'register') = 'Регистрация за минуту',
  '9) a title the admin changed stays');
select pg_temp.check(
  (select title_ru = 'Мои туры: изменить, скрыть, удалить' and description_ru = 'Своё описание'
   from public.tutorial_videos where slug = 'manage-tours'),
  '9) a field that still has the first skeleton''s text is replaced, the admin''s one next to it is kept');
select pg_temp.check(
  (select title_ru = 'Telegram: свой урок' and description_ru is null from public.tutorial_videos where slug = 'telegram'),
  '9) a planned guide the admin already has is left as it is');
select pg_temp.check(
  (select audience = 'organizer' and video_url is null and is_active from public.tutorial_videos where slug = 'departures'),
  '9) a missing planned guide is added, without files');
select pg_temp.check(
  (select array_agg(slug order by sort_order) from public.tutorial_videos)
    = '{register,find-tour,tour-page,send-request,my-bookings,telegram,leave-review,trip-with-friends,language-currency,become-organizer,add-tour,moderation,departures,manage-tours,organizer-requests,organizer-profile,own-guide,own-later}'
  and (select array_agg(sort_order order by sort_order) from public.tutorial_videos) = (select array_agg(n) from generate_series(1, 18) n),
  '9) the plan''s order, the admin''s own guides after it in their order');
create temp table before_again as select md5(string_agg(t::text, '|' order by t.slug)) as sum from public.tutorial_videos t;
\ir ../migrations/20261202120000_cc_tutorials_v2.sql
select pg_temp.check(
  (select sum from before_again) = (select md5(string_agg(t::text, '|' order by t.slug)) from public.tutorial_videos t),
  '9) applied once more, the migration changes nothing');

rollback;
