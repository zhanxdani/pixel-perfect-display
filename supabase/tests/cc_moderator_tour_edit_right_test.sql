-- Tests for the moderator's right to edit tours —
-- supabase/migrations/20261116090000_cc_moderator_tour_edit_right.sql
-- (docs/moderators.md, «Право править туры»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_moderator_tour_edit_right_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …». The
-- migration runs here: first on a database without the column (as on the day
-- it was applied), then again.

begin;

create function pg_temp.act_as(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', 'authenticated')::text end, true);
end $$;

create function pg_temp.act_as_system() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.act_as_service() returns void language plpgsql as $$
begin
  perform set_config('role', 'service_role', true);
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

-- 1 admin, 2 and 3 moderators before the migration, 4 organizer, 5 tourist,
-- 6 a moderator made after it.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('ae000000-0000-0000-0000-00000000000' || _n)::uuid
$$;

-- ---------- the database before the migration ----------
drop trigger if exists profiles_tour_editor_follows_role on public.profiles;
alter table public.profiles drop column if exists can_edit_tours;

insert into public.categories (name_ru, name_en, slug, sort_order, is_active)
select 'Пешие', 'Hiking', 'hiking', 10, true
where not exists (select 1 from public.categories c where c.slug = 'hiking');

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  (pg_temp.u(1), 'right-admin@test.kg', '{"name": "Админ"}', now()),
  (pg_temp.u(2), 'right-moderator@test.kg', '{"name": "Модератор"}', now()),
  (pg_temp.u(3), 'right-moderator-2@test.kg', '{"name": "Второй модератор"}', now()),
  (pg_temp.u(4), 'right-organizer@test.kg', '{"name": "Гид"}', now()),
  (pg_temp.u(5), 'right-tourist@test.kg', '{"name": "Турист"}', now()),
  (pg_temp.u(6), 'right-new-moderator@test.kg', '{"name": "Новый модератор"}', now());
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id in (pg_temp.u(2), pg_temp.u(3));
insert into public.organizer_profiles (id, user_id, display_name) values
  ('ae300000-0000-0000-0000-000000000004', pg_temp.u(4), 'Гид права');
-- A tour goes to moderation only with the bot connected (docs/telegram.md).
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
values (pg_temp.u(4), 9900061, 9900061, true);
insert into public.regions (id, name_ru, name_en, slug) values
  ('ae400000-0000-0000-0000-000000000001', 'Регион права', 'Right region', 'cc-right-region');
insert into public.locations (id, region_id, name_ru, name_en, slug) values
  ('ae500000-0000-0000-0000-000000000001', 'ae400000-0000-0000-0000-000000000001', 'Место', 'Place', 'cc-right-loc');

\ir ../migrations/20261116090000_cc_moderator_tour_edit_right.sql

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated, anon, service_role;
create function pg_temp.id(_name text) returns uuid language sql stable as $$
  select id from ids where name = _name
$$;
create function pg_temp.form(_title text) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'title', _title,
    'short_description', 'Коротко',
    'description', 'Подробно',
    'format', 'group',
    'duration_hours', 8,
    'max_participants', 10,
    'price_kgs', 3000,
    'difficulty', 'easy',
    'days', jsonb_build_array(jsonb_build_object('title', 'День 1', 'description', 'Идём')),
    'photos', jsonb_build_array(
      'https://x.supabase.co/storage/v1/object/public/tour-media/' || pg_temp.u(4) || '/a.webp',
      'https://x.supabase.co/storage/v1/object/public/tour-media/' || pg_temp.u(4) || '/b.webp'),
    'category_ids', jsonb_build_array((select id from public.categories where slug = 'hiking')),
    'location_ids', jsonb_build_array('ae500000-0000-0000-0000-000000000001'))
$$;

-- The organizer's tour, waiting for moderation: this is where spam is caught.
select pg_temp.act_as(pg_temp.u(4));
insert into ids values ('tour', public.save_tour(null, pg_temp.form('Тур на проверке')));
select public.submit_tour_for_review(pg_temp.id('tour'));

-- ---------- 1) the column: today's moderators keep the right ----------
select pg_temp.act_as_system();
select pg_temp.check(
  (select can_edit_tours from public.profiles where id = pg_temp.u(2))
    and (select can_edit_tours from public.profiles where id = pg_temp.u(3)),
  '1) moderators from before the migration keep the right');
select pg_temp.check(
  not (select can_edit_tours from public.profiles where id = pg_temp.u(1))
    and not (select can_edit_tours from public.profiles where id = pg_temp.u(5)),
  '1) nobody else gets it (an admin needs no flag)');
update public.profiles set can_edit_tours = true where id = pg_temp.u(5);
select pg_temp.check(
  not (select can_edit_tours from public.profiles where id = pg_temp.u(5)),
  '1) the right cannot sit on an account that is not a moderator');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check_error(
  format($q$update public.profiles set can_edit_tours = true where id = %L$q$, pg_temp.u(5)),
  'permission denied', '1) a user cannot give it to themselves');
select pg_temp.check(
  (select can_edit_tours is false from public.profiles where id = pg_temp.u(5)),
  '1) and reads it with their own row');

-- ---------- 2) who is a tour editor ----------
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.is_tour_editor(), '2) an admin is');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.is_tour_editor(), '2) a moderator with the right is');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(not public.is_tour_editor(), '2) an organizer is not');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(not public.is_tour_editor(), '2) a tourist is not');
select pg_temp.act_as(null);
select pg_temp.check(not has_function_privilege('anon', 'public.is_tour_editor()', 'execute')
    and not has_function_privilege('anon', 'public.admin_set_tour_editor(uuid, boolean)', 'execute')
    and not has_function_privilege('anon', 'public.staff_tour_editors()', 'execute')
    and not has_function_privilege('anon', 'public.admin_save_tour(uuid, jsonb, text)', 'execute')
    and not has_function_privilege('authenticated', 'public._profiles_tour_editor_follows_role()', 'execute'),
  '2) guests call none of it');

-- ---------- 3) the admin gives and takes the right ----------
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error(
  format($q$select public.admin_set_tour_editor(%L, false)$q$, pg_temp.u(3)),
  'admin_only', '3) a moderator cannot take it from another moderator');
select pg_temp.check_error(
  format($q$select public.admin_set_tour_editor(%L, true)$q$, pg_temp.u(2)),
  'admin_only', '3) nor give it to themselves');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error(
  format($q$select public.admin_set_tour_editor(%L, true)$q$, pg_temp.u(5)),
  'tour_editor_needs_moderator', '3) a tourist cannot get it');
select pg_temp.check_error(
  $q$select public.admin_set_tour_editor('ae000000-0000-0000-0000-0000000000ff', true)$q$,
  'user_not_found', '3) an unknown account: refused');
select pg_temp.check_error(
  format($q$select public.admin_set_tour_editor(%L, null)$q$, pg_temp.u(3)),
  'admin_value_required', '3) no value: refused');
select public.admin_set_tour_editor(pg_temp.u(3), false);
select public.admin_set_tour_editor(pg_temp.u(3), false);
select pg_temp.act_as_system();
select pg_temp.check(
  not (select can_edit_tours from public.profiles where id = pg_temp.u(3)),
  '3) the admin takes the right');
select pg_temp.check(
  (select count(*) from public.admin_audit_log
    where action = 'user.tour_editor' and entity_id = pg_temp.u(3) and admin_id = pg_temp.u(1)
      and old_value = '{"can_edit_tours": true}' and new_value = '{"can_edit_tours": false}') = 1,
  '3) once in the log, the second identical call writes nothing');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(public.is_moderator() and not public.is_tour_editor(),
  '3) still a moderator, no longer a tour editor');

-- ---------- 4) admin_save_tour asks for the right ----------
select pg_temp.check_error(
  format($q$select public.admin_save_tour(%L, %L::jsonb)$q$, pg_temp.id('tour'), pg_temp.form('Правка без права')),
  'tour_edit_forbidden', '4) a moderator without the right cannot edit');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check_error(
  format($q$select public.admin_save_tour(%L, %L::jsonb)$q$, pg_temp.id('tour'), pg_temp.form('Турист правит')),
  'moderator_only', '4) a tourist is refused as before');
select pg_temp.act_as_system();
select pg_temp.check(
  (select title = 'Тур на проверке' and status = 'pending_review' from public.tours where id = pg_temp.id('tour'))
    and (select count(*) from public.tour_moderation_edits where tour_id = pg_temp.id('tour')) = 0,
  '4) and the tour is untouched');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  public.admin_save_tour(pg_temp.id('tour'),
    pg_temp.form('Тур после правки') || jsonb_build_object('photos', jsonb_build_array(
      'https://x.supabase.co/storage/v1/object/public/tour-media/' || pg_temp.u(4) || '/a.webp')),
    'Убрали лишнее фото') -> 'fields' = '["title", "photos"]'::jsonb,
  '4) a moderator with the right changes the title and removes a photo');
select pg_temp.act_as_system();
select pg_temp.check(
  (select title = 'Тур после правки' and status = 'pending_review' and price_kgs = 3000 from public.tours where id = pg_temp.id('tour'))
    and (select count(*) from public.tour_media where tour_id = pg_temp.id('tour')) = 1
    and (select count(*) from public.tour_moderation_edits
      where tour_id = pg_temp.id('tour') and editor_id = pg_temp.u(2) and note = 'Убрали лишнее фото') = 1,
  '4) the tour keeps waiting for moderation with its price; the organizer has the record of the edit');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  public.admin_save_tour(pg_temp.id('tour'), pg_temp.form('Тур после админа')) -> 'fields' ? 'title',
  '4) an admin edits without any flag');

-- ---------- 5) the right goes with the role ----------
select public.admin_set_moderator(pg_temp.u(2), false);
select pg_temp.act_as_system();
select pg_temp.check(
  not (select can_edit_tours from public.profiles where id = pg_temp.u(2)),
  '5) taking the role takes the right');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_set_moderator(pg_temp.u(2), true);
select public.admin_set_moderator(pg_temp.u(6), true);
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.is_moderator() and not public.is_tour_editor(),
  '5) the role given back does not bring the right back');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(public.is_moderator() and not public.is_tour_editor(),
  '5) a new moderator starts without it');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_set_tour_editor(pg_temp.u(6), true);
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(public.is_tour_editor(), '5) until the admin gives it');
select pg_temp.act_as_system();
update public.profiles set status = 'blocked' where id = pg_temp.u(6);
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(not public.is_tour_editor(), '5) a blocked moderator edits nothing');
select pg_temp.act_as_system();
update public.profiles set status = 'active' where id = pg_temp.u(6);

-- ---------- 6) the list for /admin/users ----------
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select array_agg(e.id order by e.id) from public.staff_tour_editors() e) = array[pg_temp.u(6)],
  '6) the admin sees who has the right');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select count(*) from public.staff_tour_editors()) = 1,
  '6) a moderator sees it too');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check_error($q$select * from public.staff_tour_editors()$q$,
  'moderator_only', '6) a tourist does not');

-- ---------- 7) running the migration again changes nothing ----------
select pg_temp.act_as_system();
\ir ../migrations/20261116090000_cc_moderator_tour_edit_right.sql
select pg_temp.check(
  not (select can_edit_tours from public.profiles where id = pg_temp.u(2))
    and not (select can_edit_tours from public.profiles where id = pg_temp.u(3))
    and (select can_edit_tours from public.profiles where id = pg_temp.u(6)),
  '7) rights taken by the admin stay taken');

rollback;
