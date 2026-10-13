-- Tests for the home hero edited in the admin panel:
-- drizzle/migrations/0005_cc_home_hero.sql and
-- drizzle/migrations/0006_cc_home_hero_safe_delete.sql (docs/home-hero.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_home_hero_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

-- Like Lovable Cloud: with pg-safeupdate a DELETE / UPDATE without WHERE
-- fails (it broke admin_save_home_hero once). Used when it is installed.
do $$
begin
  execute 'load ''safeupdate''';
  raise notice 'pg-safeupdate is on';
exception when others then
  raise notice 'pg-safeupdate is not installed: DELETE / UPDATE without WHERE are not caught';
end $$;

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

-- A slide for p_data: label and photo, plus extra fields.
create function pg_temp.slide(_label text, _extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('label_ru', _label, 'image_url', '/demo/' || _label || '.jpg') || _extra
$$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('f9000000-0000-0000-0000-000000000001', 'hero-admin@test.kg', '{"name": "Админ"}', now()),
  ('f9000000-0000-0000-0000-000000000002', 'hero-user@test.kg', '{"name": "Турист"}', now());
update public.profiles set is_admin = true where id = 'f9000000-0000-0000-0000-000000000001';
insert into public.categories (id, name_ru, name_en, slug)
values ('f9100000-0000-0000-0000-000000000001', 'Горы (тест)', 'Mountains (test)', 'hero-test-mountains');

-- ---------- 1. reading and rights ----------
select pg_temp.act_as_anon();
select pg_temp.check(
  (select count(*) from public.home_hero_slides) = 0
  and (select count(*) from public.home_hero_settings) = 0,
  '1) nothing seeded: the site shows its built-in hero');
select pg_temp.check_error(
  $q$insert into public.home_hero_slides (key, sort_order, image_url, label_ru) values ('x', 1, '/x.jpg', 'X')$q$,
  'permission denied', '1) a guest cannot write slides');

select pg_temp.act_as('f9000000-0000-0000-0000-000000000002');
select pg_temp.check_error(
  $q$select public.admin_save_home_hero('{"slides": []}')$q$,
  'admin_only', '1) a non-admin cannot save the hero');
select pg_temp.check_error(
  $q$update public.home_hero_settings set title_ru = 'x' where id = 1$q$,
  'permission denied', '1) a non-admin cannot update settings directly');

-- ---------- 2. saving ----------
select pg_temp.act_as('f9000000-0000-0000-0000-000000000001');
select public.admin_save_home_hero(jsonb_build_object(
  'title_ru', '  Туры по Кыргызстану  ',
  'title_en', '',
  'subtitle_ru', 'Подзаголовок',
  'autoplay_seconds', 5,
  'slides', jsonb_build_array(
    pg_temp.slide('Горы', jsonb_build_object(
      'key', 'mountains', 'label_en', 'Mountains', 'subtitle_ru', 'Пики',
      'place_label_ru', 'Ала-Арча', 'place_query_ru', 'Ала-Арча', 'place_query_en', 'Ala-Archa',
      'link_category_id', 'f9100000-0000-0000-0000-000000000001')),
    pg_temp.slide('Один день', jsonb_build_object('link_max_hours', 24, 'is_active', false)),
    pg_temp.slide('Озёра', jsonb_build_object('key', 'lakes', 'link_query', 'Иссык-Куль')))
));

select pg_temp.act_as_anon();
select pg_temp.check(
  (select title_ru = 'Туры по Кыргызстану' and title_en is null and autoplay_seconds = 5
   from public.home_hero_settings),
  '2) settings: trimmed, empty → null, autoplay saved');
-- Guests read only the active slides (20261013200000_cc_security_owner_reads.sql).
select pg_temp.check(
  (select array_agg(label_ru order by sort_order) from public.home_hero_slides)
    = array['Горы', 'Озёра'],
  '2) guests see the active slides only');
select pg_temp.act_as('f9000000-0000-0000-0000-000000000001');
select pg_temp.check(
  (select array_agg(label_ru order by sort_order) from public.home_hero_slides)
    = array['Горы', 'Один день', 'Озёра'],
  '2) slides in the given order');
select pg_temp.check(
  (select link_category_id = 'f9100000-0000-0000-0000-000000000001' and place_query_en = 'Ala-Archa'
     and label_en = 'Mountains' and key = 'mountains'
   from public.home_hero_slides where sort_order = 1)
  and (select link_max_hours = 24 and not is_active and key ~ '^slide-[0-9a-f]{8}$'
       from public.home_hero_slides where sort_order = 2)
  and (select link_query = 'Иссык-Куль' and is_active from public.home_hero_slides where sort_order = 3),
  '2) slide fields, a generated key, inactive slide');

-- Saving again replaces the slides.
select pg_temp.act_as('f9000000-0000-0000-0000-000000000001');
select public.admin_save_home_hero(jsonb_build_object(
  'slides', jsonb_build_array(pg_temp.slide('Озёра', '{"key": "lakes"}'), pg_temp.slide('Горы', '{"key": "mountains"}'))));
select pg_temp.check(
  (select array_agg(key order by sort_order) from public.home_hero_slides) = array['lakes', 'mountains']
  and (select title_ru is null and autoplay_seconds = 7 from public.home_hero_settings),
  '2) a second save replaces everything (titles back to default)');

select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) from public.admin_audit_log where action = 'hero.update' and entity = 'home_hero') = 2
  -- One transaction: both rows have the same time, so look for the second save by content.
  and exists (select 1 from public.admin_audit_log where action = 'hero.update'
              and jsonb_array_length(old_value -> 'slides') = 3
              and jsonb_array_length(new_value -> 'slides') = 2),
  '2) each save is in the admin log with the old and new hero');

-- ---------- 3. validation ----------
select pg_temp.act_as('f9000000-0000-0000-0000-000000000001');
select pg_temp.check_error(
  $q$select public.admin_save_home_hero(jsonb_build_object('slides', jsonb_build_array(
    pg_temp.slide('1'), pg_temp.slide('2'), pg_temp.slide('3'), pg_temp.slide('4'), pg_temp.slide('5'), pg_temp.slide('6'))))$q$,
  'hero_too_many_slides', '3) at most 5 slides');
select pg_temp.check_error(
  $q$select public.admin_save_home_hero('{"slides": [{"label_ru": "Горы"}]}')$q$,
  'hero_invalid_image', '3) a slide needs a photo');
select pg_temp.check_error(
  $q$select public.admin_save_home_hero('{"slides": [{"label_ru": "Горы", "image_url": "javascript:alert(1)"}]}')$q$,
  'hero_invalid_image', '3) the photo is a web or site URL');
select pg_temp.check_error(
  $q$select public.admin_save_home_hero('{"slides": [{"label_ru": " ", "image_url": "/x.jpg"}]}')$q$,
  'hero_invalid_label', '3) a slide needs a button label');
select pg_temp.check_error(
  $q$select public.admin_save_home_hero(jsonb_build_object('slides', jsonb_build_array(
    pg_temp.slide('Горы', '{"link_category_id": "f9100000-0000-0000-0000-00000000dead"}'))))$q$,
  'hero_invalid_link', '3) an unknown category');
select pg_temp.check_error(
  $q$select public.admin_save_home_hero(jsonb_build_object('slides', jsonb_build_array(
    pg_temp.slide('Горы', '{"link_max_hours": 0}'))))$q$,
  'hero_invalid_link', '3) hours from 1');
select pg_temp.check_error(
  $q$select public.admin_save_home_hero(jsonb_build_object('slides', jsonb_build_array(
    pg_temp.slide('Горы', '{"key": "same"}'), pg_temp.slide('Озёра', '{"key": "same"}'))))$q$,
  'hero_invalid_slide', '3) keys are unique');
select pg_temp.check_error(
  $q$select public.admin_save_home_hero('{"autoplay_seconds": 1}')$q$,
  'hero_invalid_autoplay', '3) autoplay from 3 seconds');
select pg_temp.check_error(
  $q$select public.admin_save_home_hero(jsonb_build_object('title_ru', repeat('я', 121)))$q$,
  'hero_text_too_long', '3) title up to 120 characters');
select pg_temp.check_error(
  $q$select public.admin_save_home_hero('[]')$q$,
  'hero_invalid_data', '3) data must be an object');
-- A failed save changes nothing.
select pg_temp.check(
  (select array_agg(key order by sort_order) from public.home_hero_slides) = array['lakes', 'mountains'],
  '3) a failed save leaves the hero as it was');

-- A deleted category clears the link, the slide stays.
select pg_temp.act_as('f9000000-0000-0000-0000-000000000001');
select public.admin_save_home_hero(jsonb_build_object('slides', jsonb_build_array(
  pg_temp.slide('Горы', '{"link_category_id": "f9100000-0000-0000-0000-000000000001"}'))));
select pg_temp.act_as_system();
delete from public.categories where id = 'f9100000-0000-0000-0000-000000000001';
select pg_temp.check(
  (select link_category_id is null from public.home_hero_slides where label_ru = 'Горы'),
  '3) a deleted category clears the link');

rollback;
