-- Tests for comparing versions of a tour —
-- supabase/migrations/20261201140000_cc_tour_review_snapshots.sql
-- (docs/moderators.md, «Что изменилось»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_tour_review_snapshots_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …». The
-- migration runs again here: its first snapshots of published tours, twice.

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

-- 1 admin, 2 moderator, 4 organizer, 5 tourist.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('ad000000-0000-0000-0000-00000000000' || _n)::uuid
$$;
-- Tours: 1 waiting for its first review, 2 published before the migration.
create function pg_temp.t(_n integer) returns uuid language sql immutable as $$
  select ('ad100000-0000-0000-0000-00000000000' || _n)::uuid
$$;
create function pg_temp.snaps(_n integer) returns bigint language sql stable as $$
  select count(*) from public.tour_review_snapshots where tour_id = pg_temp.t(_n)
$$;
create function pg_temp.latest(_n integer) returns jsonb language sql stable as $$
  select snapshot from public.tour_review_snapshots where tour_id = pg_temp.t(_n)
  order by created_at desc, id desc limit 1
$$;
-- The organizer's edit of a published tour, as save_tour leaves it.
create function pg_temp.organizer_edit(_n integer, _price integer, _description text) returns void
language sql as $$
  update public.tours set status = 'pending_review', edited_after_review = true,
    price_kgs = _price, description = _description
  where id = pg_temp.t(_n)
$$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  (pg_temp.u(1), 'diff-admin@test.kg', '{"name": "Админ"}', now()),
  (pg_temp.u(2), 'diff-moderator@test.kg', '{"name": "Модератор"}', now()),
  (pg_temp.u(4), 'diff-organizer@test.kg', '{"name": "Гид"}', now()),
  (pg_temp.u(5), 'diff-tourist@test.kg', '{"name": "Турист"}', now());
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id = pg_temp.u(2);
insert into public.organizer_profiles (id, user_id, display_name) values
  ('ad200000-0000-0000-0000-000000000004', pg_temp.u(4), 'Гид сравнения');
insert into public.regions (id, name_ru, name_en, slug) values
  ('ad400000-0000-0000-0000-000000000001', 'Регион сравнения', 'Diff region', 'cc-diff-region');
insert into public.locations (id, region_id, name_ru, name_en, slug) values
  ('ad500000-0000-0000-0000-000000000001', 'ad400000-0000-0000-0000-000000000001', 'Ущелье сравнения', 'Diff gorge', 'cc-diff-loc');
insert into public.categories (id, name_ru, name_en, slug, sort_order, is_active) values
  ('ad600000-0000-0000-0000-000000000001', 'Вид сравнения', 'Diff kind', 'cc-diff-kind', 990, true);

insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
  duration_hours, min_participants, max_participants, format, difficulty, start_point, end_point,
  status, published_at)
select pg_temp.t(n), 'ad200000-0000-0000-0000-000000000004', 'cc-diff-tour-' || n, 'Тур сравнения ' || n,
  'Коротко о туре.', 'Описание тура.', 3000, 8, 1, 10, 'group', 'easy', 'Бишкек', 'Бишкек',
  case when n = 2 then 'published' else 'pending_review' end,
  case when n = 2 then now() - interval '5 days' end
from generate_series(1, 2) n;
insert into public.tour_media (tour_id, url, is_cover, sort_order)
select pg_temp.t(n), '/demo/kyrgyzstan.jpg', true, 0 from generate_series(1, 2) n;
insert into public.tour_locations (tour_id, location_id)
select pg_temp.t(n), 'ad500000-0000-0000-0000-000000000001' from generate_series(1, 2) n;
insert into public.tour_categories (tour_id, category_id)
select pg_temp.t(n), 'ad600000-0000-0000-0000-000000000001' from generate_series(1, 2) n;
insert into public.tour_days (tour_id, day_number, title, description)
values (pg_temp.t(1), 1, 'День первый', 'Дорога в ущелье.');

-- ---------- rights ----------
select pg_temp.check(
  not has_table_privilege('anon', 'public.tour_review_snapshots', 'select')
    and not has_table_privilege('authenticated', 'public.tour_review_snapshots', 'select')
    and not has_table_privilege('authenticated', 'public.tour_review_snapshots', 'insert'),
  '1) the snapshots are closed to the API');
select pg_temp.check(
  not has_function_privilege('anon', 'public.staff_tour_diff(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.staff_tour_diff(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public._tour_review_snapshot(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public._tour_review_snapshot_take(uuid)', 'execute'),
  '1) staff_tour_diff for signed-in people, the helpers internal');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error(format('select public.staff_tour_diff(%L)', pg_temp.t(1)),
  'moderator_only', '1) the organizer cannot read the comparison');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check_error(format('select public.staff_tour_diff(%L)', pg_temp.t(1)),
  'moderator_only', '1) a tourist neither');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error(format('select public.staff_tour_diff(%L)', gen_random_uuid()),
  'tour_not_found', '1) an unknown tour');

-- ---------- the first snapshots of the migration ----------
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.snaps(2) = 0, '2) a tour published before the migration has no snapshot yet');
\ir ../migrations/20261201140000_cc_tour_review_snapshots.sql
select pg_temp.check(pg_temp.snaps(2) = 1 and pg_temp.snaps(1) = 0,
  '2) the migration takes one of a published tour, none of a tour waiting for review');
\ir ../migrations/20261201140000_cc_tour_review_snapshots.sql
select pg_temp.check(pg_temp.snaps(2) = 1, '2) running it again adds nothing');

-- ---------- without a snapshot ----------
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select d -> 'base' = 'null'::jsonb and d -> 'base_at' = 'null'::jsonb
     and d -> 'current' ->> 'title' = 'Тур сравнения 1'
   from public.staff_tour_diff(pg_temp.t(1)) d),
  '3) a tour never published: base is null, current is the tour');

-- ---------- publishing ----------
select public.admin_publish_tour(pg_temp.t(1));
select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) = 1 and bool_and(created_by = pg_temp.u(2))
   from public.tour_review_snapshots where tour_id = pg_temp.t(1)),
  '4) publishing takes a snapshot under the moderator');
select pg_temp.check(
  (select s ->> 'title' = 'Тур сравнения 1' and (s ->> 'price_kgs')::int = 3000
     and s -> 'kind' = '["Вид сравнения"]' and s -> 'places' = '["Ущелье сравнения"]'
     and s -> 'program' = '[{"title": "День первый", "description": "Дорога в ущелье."}]'
     and s -> 'photos' = '["/demo/kyrgyzstan.jpg"]'
     and s -> 'details' ->> 'duration_hours' = '8'
     and s -> 'translations' = '{}'
   from pg_temp.latest(1) s),
  '4) the snapshot: texts, price, names of the kind and the places, program, photos, details');

select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select d -> 'base' = d -> 'current' and d ->> 'base_at' is not null
   from public.staff_tour_diff(pg_temp.t(1)) d),
  '4) right after publishing, nothing changed');

-- ---------- the organizer edits ----------
select pg_temp.act_as_system();
select pg_temp.organizer_edit(1, 4500, 'Новое описание тура.');
select pg_temp.check(pg_temp.snaps(1) = 1, '5) the organizer''s edit takes no snapshot');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select (d -> 'base' ->> 'price_kgs')::int = 3000 and (d -> 'current' ->> 'price_kgs')::int = 4500
     and d -> 'base' ->> 'description' = 'Описание тура.'
     and d -> 'current' ->> 'description' = 'Новое описание тура.'
     and d -> 'base' ->> 'title' = d -> 'current' ->> 'title'
   from public.staff_tour_diff(pg_temp.t(1)) d),
  '5) the comparison shows the old and the new price and description');

select public.admin_publish_tour(pg_temp.t(1));
select pg_temp.act_as_system();
select pg_temp.check(
  pg_temp.snaps(1) = 2 and (pg_temp.latest(1) ->> 'price_kgs')::int = 4500,
  '5) publishing again takes the new version');

-- ---------- the same version is not kept twice ----------
select pg_temp.act_as(pg_temp.u(2));
select public.admin_set_tour_hidden(pg_temp.t(1), true, 'Проверка');
select public.admin_set_tour_hidden(pg_temp.t(1), false);
select pg_temp.act_as_system();
select pg_temp.check(
  (select status = 'published' from public.tours where id = pg_temp.t(1)) and pg_temp.snaps(1) = 2,
  '6) hiding and showing an unchanged tour adds no snapshot');

-- ---------- 5 latest ----------
do $$
declare _i integer;
begin
  for _i in 1..5 loop
    perform pg_temp.act_as_system();
    update public.tours set status = 'pending_review', edited_after_review = true,
      title = 'Тур сравнения 1, версия ' || _i
    where id = pg_temp.t(1);
    perform pg_temp.act_as(pg_temp.u(2));
    perform public.admin_publish_tour(pg_temp.t(1));
  end loop;
end $$;
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.snaps(1) = 5, '7) only the 5 latest are kept');
select pg_temp.check(
  pg_temp.latest(1) ->> 'title' = 'Тур сравнения 1, версия 5'
    and not exists (select 1 from public.tour_review_snapshots
      where tour_id = pg_temp.t(1) and (snapshot ->> 'price_kgs')::int = 3000),
  '7) the oldest went, the latest stayed');

-- ---------- «проверено»: a changed translation ----------
insert into public.tour_translations (tour_id, lang, title, description, source)
values (pg_temp.t(2), 'en', 'Diff tour', 'An English text.', 'organizer');
update public.tours set edited_after_review = true where id = pg_temp.t(2);
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select d -> 'base' -> 'translations' = '{}'
     and d -> 'current' -> 'translations' -> 'en' ->> 'description' = 'An English text.'
   from public.staff_tour_diff(pg_temp.t(2)) d),
  '8) the comparison shows a new translation');
select public.admin_mark_tour_reviewed(pg_temp.t(2));
select pg_temp.act_as_system();
select pg_temp.check(
  pg_temp.snaps(2) = 2 and pg_temp.latest(2) -> 'translations' -> 'en' ->> 'title' = 'Diff tour',
  '8) marking reviewed takes a snapshot with the translation');

-- ---------- a moderator's edit ----------
update public.tours set title = 'Тур сравнения 2, правка модерации' where id = pg_temp.t(2);
insert into public.tour_moderation_edits (tour_id, editor_id, fields) values (pg_temp.t(2), pg_temp.u(2), '{title}');
select pg_temp.check(
  pg_temp.snaps(2) = 3 and pg_temp.latest(2) ->> 'title' = 'Тур сравнения 2, правка модерации',
  '9) a moderator''s edit of a published tour is the new accepted version');
select pg_temp.organizer_edit(2, 9000, 'Описание от организатора.');
update public.tours set title = 'Тур сравнения 2, ещё правка' where id = pg_temp.t(2);
insert into public.tour_moderation_edits (tour_id, editor_id, fields) values (pg_temp.t(2), pg_temp.u(2), '{title}');
select pg_temp.check(pg_temp.snaps(2) = 3,
  '9) on a tour waiting for review it is not: the organizer''s changes stay visible');

-- ---------- a deleted tour takes its snapshots along ----------
delete from public.tours where id = pg_temp.t(1);
select pg_temp.check(pg_temp.snaps(1) = 0, '10) deleting the tour deletes its snapshots');

rollback;
