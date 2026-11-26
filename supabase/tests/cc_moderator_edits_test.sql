-- Tests for the moderator's edit of a tour — everything but the price —
-- supabase/migrations/20261105180000_cc_moderator_edits.sql (docs/moderators.md,
-- «Правка тура модератором»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_moderator_edits_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …». The
-- migration runs here (twice), so the database may have it or not.

begin;

\ir ../migrations/20261105180000_cc_moderator_edits.sql
\ir ../migrations/20261105180000_cc_moderator_edits.sql

-- A database that already has 20261106090000_cc_whatsapp_message_login.sql:
-- its three-argument telegram_notifications_claim() would stand next to the
-- one this migration brings back, and a call could not choose between them.
-- These checks are about this migration's version.
drop function if exists public.telegram_notifications_claim(integer, boolean, boolean);
-- …and 20261118120000_cc_telegram_trip_reminder.sql's four-argument one.
drop function if exists public.telegram_notifications_claim(integer, boolean, boolean, boolean);
-- …and 20261126100000_cc_tour_departures.sql's five-argument one.
drop function if exists public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean);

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

-- 1 admin, 2 moderator, 3 tourist, 4 organizer, 5 another organizer.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('ad000000-0000-0000-0000-00000000000' || _n)::uuid
$$;
create function pg_temp.photo(_n integer, _file text) returns text language sql immutable as $$
  select 'https://x.supabase.co/storage/v1/object/public/tour-media/' || pg_temp.u(_n) || '/' || _file
$$;

-- ---------- fixtures ----------
insert into public.categories (name_ru, name_en, slug, sort_order, is_active)
select v.name_ru, v.name_en, v.slug, v.sort_order, true
from (values ('Вокруг света', 'Around the world', 'type-agencies', 130),
             ('Пешие', 'Hiking', 'hiking', 10),
             ('Вода', 'Water', 'lakes', 30)) v(name_ru, name_en, slug, sort_order)
where not exists (select 1 from public.categories c where c.slug = v.slug);
create function pg_temp.cat(_slug text) returns uuid language sql stable as $$
  select id from public.categories where slug = _slug
$$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  (pg_temp.u(1), 'edit-admin@test.kg', '{"name": "Админ"}', now()),
  (pg_temp.u(2), 'edit-moderator@test.kg', '{"name": "Модератор"}', now()),
  (pg_temp.u(3), 'edit-tourist@test.kg', '{"name": "Турист"}', now()),
  (pg_temp.u(4), 'edit-organizer@test.kg', '{"name": "Гид"}', now()),
  (pg_temp.u(5), 'edit-other@test.kg', '{"name": "Другой гид"}', now());
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id = pg_temp.u(2);
update public.profiles set preferred_language = 'ky' where id = pg_temp.u(4);
insert into public.organizer_profiles (id, user_id, display_name) values
  ('ad300000-0000-0000-0000-000000000004', pg_temp.u(4), 'Гид правок'),
  ('ad300000-0000-0000-0000-000000000005', pg_temp.u(5), 'Другой гид');
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
values (pg_temp.u(4), 9900051, 9900051, true);

insert into public.regions (id, name_ru, name_en, slug) values
  ('ad400000-0000-0000-0000-000000000001', 'Регион правок', 'Edits region', 'cc-edit-region');
insert into public.locations (id, region_id, name_ru, name_en, slug) values
  ('ad500000-0000-0000-0000-000000000001', 'ad400000-0000-0000-0000-000000000001', 'Место 1', 'Place 1', 'cc-edit-loc-1');

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated, anon, service_role;
create function pg_temp.id(_name text) returns uuid language sql stable as $$
  select id from ids where name = _name
$$;

-- A tour as the form sends it.
create function pg_temp.draft(_title text, _kind text, _price integer, _photos jsonb) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'title', _title,
    'short_description', 'Коротко',
    'description', 'Подробно',
    'format', 'group',
    'duration_hours', 8,
    'max_participants', 10,
    'price_kgs', _price,
    'difficulty', 'easy',
    'days', jsonb_build_array(jsonb_build_object('title', 'День 1', 'description', 'Идём')),
    'photos', _photos,
    'category_ids', jsonb_build_array(pg_temp.cat(_kind)),
    'location_ids', jsonb_build_array('ad500000-0000-0000-0000-000000000001'))
$$;
create function pg_temp.own_photo() returns jsonb language sql immutable as $$
  select jsonb_build_array(pg_temp.photo(4, 'a.webp'))
$$;

-- The organizer's tour, published by the admin.
select pg_temp.act_as(pg_temp.u(4));
insert into ids values ('tour', public.save_tour(null, pg_temp.draft('Тур до правки', 'hiking', 3000, pg_temp.own_photo())));
insert into ids values ('draft', public.save_tour(null, pg_temp.draft('Черновик гида', 'hiking', 1000, pg_temp.own_photo())));
select public.submit_tour_for_review(pg_temp.id('tour'));
select pg_temp.act_as(pg_temp.u(1));
select public.admin_publish_tour(pg_temp.id('tour'));

-- ---------- 1) save_tour works as before ----------
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error(
  format($q$select public.save_tour(null, %L::jsonb)$q$, pg_temp.draft('ab', 'hiking', 100, '[]'::jsonb)),
  'tour_invalid_title', '1) a new tour with a short title: refused');
select pg_temp.check_error(
  format($q$select public.save_tour(null, %L::jsonb)$q$, pg_temp.draft('Без цены', 'hiking', null, '[]'::jsonb)),
  'tour_invalid_price', '1) without a price: refused');
select pg_temp.check_error(
  format($q$select public.save_tour(null, %L::jsonb)$q$,
    pg_temp.draft('Чужое фото', 'hiking', 100, jsonb_build_array(pg_temp.photo(5, 'x.webp')))),
  'tour_invalid_photos', '1) another person''s photo: refused');
select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) from public.tours t join public.organizer_profiles o on o.id = t.organizer_id
    where o.user_id = pg_temp.u(4)) = 2,
  '1) and nothing is created');
select pg_temp.check(
  (select status = 'published' and price_kgs = 3000 and title = 'Тур до правки' from public.tours where id = pg_temp.id('tour'))
    and (select count(*) from public.tour_days where tour_id = pg_temp.id('tour')) = 1
    and (select count(*) from public.tour_media where tour_id = pg_temp.id('tour')) = 1
    and (select count(*) from public.tour_locations where tour_id = pg_temp.id('tour')) = 1,
  '1) a saved tour has its texts, price, program, photo and place');

-- ---------- 2) who edits, and what ----------
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error(
  format($q$select public.admin_save_tour(%L, %L::jsonb)$q$, pg_temp.id('tour'),
    pg_temp.draft('Турист правит', 'hiking', 3000, pg_temp.own_photo())),
  'moderator_only', '2) a tourist cannot');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error(
  format($q$select public.admin_save_tour(%L, %L::jsonb)$q$, pg_temp.id('tour'),
    pg_temp.draft('Гид через админку', 'hiking', 9000, pg_temp.own_photo())),
  'moderator_only', '2) the organizer cannot (they use their own form)');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error(
  format($q$select public.admin_save_tour(%L, %L::jsonb)$q$, pg_temp.id('draft'),
    pg_temp.draft('Черновик гида', 'hiking', 1000, pg_temp.own_photo())),
  'tour_edit_not_allowed', '2) a draft is the organizer''s own');
select pg_temp.check_error(
  format($q$select public.admin_save_tour(%L, %L::jsonb)$q$, pg_temp.id('tour'),
    pg_temp.draft('Новая цена', 'hiking', 2500, pg_temp.own_photo())),
  'tour_price_locked', '2) another price: refused');
select pg_temp.check_error(
  format($q$select public.admin_save_tour(%L, %L::jsonb)$q$, pg_temp.id('tour'),
    pg_temp.draft('Два вида', 'hiking', 3000, pg_temp.own_photo())
      || jsonb_build_object('category_ids', jsonb_build_array(pg_temp.cat('hiking'), pg_temp.cat('lakes')))),
  'tour_one_category', '2) the same checks as the organizer''s: two kinds refused');
select pg_temp.check_error(
  format($q$select public.admin_save_tour(%L, %L::jsonb)$q$, pg_temp.id('tour'),
    pg_temp.draft('Чужое фото', 'hiking', 3000, jsonb_build_array(pg_temp.photo(5, 'x.webp')))),
  'tour_invalid_photos', '2) a third person''s photo: refused');
select pg_temp.check_error(
  format($q$select public.admin_save_tour(%L, %L::jsonb, %L)$q$, pg_temp.id('tour'),
    pg_temp.draft('Длинный комментарий', 'hiking', 3000, pg_temp.own_photo()), repeat('я', 501)),
  'admin_note_too_long', '2) a comment over 500 characters: refused');

-- The edit: another title, another kind, the moderator's own photo added.
create temp table result as
select public.admin_save_tour(pg_temp.id('tour'),
  pg_temp.draft('Тур после правки', 'lakes', 3000,
    pg_temp.own_photo() || jsonb_build_array(pg_temp.photo(2, 'b.webp'))),
  '  Вид — «Вода»: тур у озера.  ') as r;
grant all on result to authenticated, service_role;
select pg_temp.act_as_system();
select pg_temp.check(
  (select r -> 'fields' = '["title", "kind", "photos"]'::jsonb and (r ->> 'notified')::boolean from result),
  '2) the answer: what changed, in the form''s order, and that the organizer was told');
select pg_temp.check(
  (select title = 'Тур после правки' and status = 'published' and price_kgs = 3000 and not edited_after_review
     from public.tours where id = pg_temp.id('tour'))
    and (select string_agg(c.slug, ',') from public.tour_categories tc join public.categories c on c.id = tc.category_id
          where tc.tour_id = pg_temp.id('tour')) = 'lakes'
    and (select count(*) from public.tour_media where tour_id = pg_temp.id('tour')) = 2,
  '2) saved; the tour stays published, the price stays');
select pg_temp.check(
  (select count(*) = 1 and bool_and(e.fields = array['title', 'kind', 'photos'] and e.editor_id = pg_temp.u(2)
     and e.note = 'Вид — «Вода»: тур у озера.' and e.seen_at is null)
   from public.tour_moderation_edits e where e.tour_id = pg_temp.id('tour')),
  '2) the edit is kept for the organizer, the comment trimmed');
select pg_temp.check(
  (select count(*) = 1
     and bool_and(l.admin_id = pg_temp.u(2) and l.old_value ->> 'title' = 'Тур до правки'
       and l.new_value ->> 'title' = 'Тур после правки' and l.new_value ->> 'note' = 'Вид — «Вода»: тур у озера.'
       and l.old_value ? 'kind' and not l.old_value ? 'details')
   from public.admin_audit_log l where l.action = 'tour.edit' and l.entity_id = pg_temp.id('tour')),
  '2) the audit log: who, the old and the new values of what changed, the comment');
select pg_temp.check(
  (select count(*) = 1
     and bool_and(n.chat_id = 9900051 and n.lang = 'ky' and n.user_id = pg_temp.u(4) and n.status = 'pending'
       and n.data ->> 'tour_title' = 'Тур после правки' and n.data -> 'fields' = '["title", "kind", "photos"]'::jsonb
       and (n.data ->> 'tour_id')::uuid = pg_temp.id('tour'))
   from public.telegram_notifications n where n.kind = 'tour_edited'),
  '2) a Telegram message to the organizer, in their language');

-- The same data again: nothing changed — no record, no message.
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select public.admin_save_tour(pg_temp.id('tour'),
     pg_temp.draft('Тур после правки', 'lakes', 3000,
       pg_temp.own_photo() || jsonb_build_array(pg_temp.photo(2, 'b.webp')))) -> 'fields') = '[]'::jsonb,
  '2) the same data again: nothing changed');
-- Without the price at all: the price stays.
select public.admin_save_tour(pg_temp.id('tour'),
  (pg_temp.draft('Тур после правки', 'lakes', 3000, pg_temp.own_photo()) - 'price_kgs')
    || jsonb_build_object('max_participants', 12));
select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) from public.tour_moderation_edits where tour_id = pg_temp.id('tour')) = 2
    and (select fields from public.tour_moderation_edits where tour_id = pg_temp.id('tour')
         order by created_at desc, id limit 1) = array['photos', 'details']
    and (select price_kgs = 3000 and max_participants = 12 from public.tours where id = pg_temp.id('tour')),
  '2) without a price: it stays; the details and the photos are recorded');

-- An admin edits a tour waiting for moderation: it keeps waiting. A blocked bot gets nothing.
select pg_temp.act_as_system();
update public.telegram_accounts set bot_blocked_at = now() where user_id = pg_temp.u(4);
update public.tours set status = 'pending_review' where id = pg_temp.id('tour');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select (public.admin_save_tour(pg_temp.id('tour'),
     pg_temp.draft('Тур на модерации', 'lakes', 3000, pg_temp.own_photo())) ->> 'notified')::boolean) = false,
  '2) the bot blocked: no message');
select pg_temp.act_as_system();
select pg_temp.check(
  (select status from public.tours where id = pg_temp.id('tour')) = 'pending_review'
    -- The two edits before the block: two messages.
    and (select count(*) from public.telegram_notifications where kind = 'tour_edited') = 2,
  '2) a tour waiting for moderation keeps waiting');

-- ---------- 3) the organizer's side ----------
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(
  (select count(*) from public.my_tour_moderation_edits()) = 0,
  '3) another organizer sees none of it');
select public.mark_tour_moderation_edits_seen(pg_temp.id('tour'));
select pg_temp.check(
  (select count(*) from public.tour_moderation_edits) = 0,
  '3) …and cannot read the table');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(
  (select count(*) from public.tour_moderation_edits) = 0,
  '3) the organizer cannot read the table either');
select pg_temp.check(
  (select count(*) = 3 and bool_and(tour_id = pg_temp.id('tour')) from public.my_tour_moderation_edits()),
  '3) the organizer: the edits of their tour, all not seen yet (another organizer''s «Понятно» did nothing)');
select pg_temp.check(
  (select fields from public.my_tour_moderation_edits() limit 1) = array['title', 'details'],
  '3) the newest first');
select public.mark_tour_moderation_edits_seen(pg_temp.id('tour'));
select pg_temp.check(
  (select count(*) from public.my_tour_moderation_edits()) = 0,
  '3) «Понятно»: seen');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select count(*) = 3 and bool_and(seen_at is not null) from public.tour_moderation_edits
    where tour_id = pg_temp.id('tour')),
  '3) the moderator reads every edit and sees that the organizer saw them');

-- ---------- 4) Telegram: only a telegram-notify that knows the message takes it ----------
select pg_temp.act_as_service();
select pg_temp.check(
  (select count(*) from jsonb_array_elements(public.telegram_notifications_claim(100)) e
    where e ->> 'kind' = 'tour_edited') = 0,
  '4) an older telegram-notify (no p_tour_edits) leaves tour_edited waiting');
select pg_temp.check(
  (select count(*) from jsonb_array_elements(public.telegram_notifications_claim(100, true)) e
    where e ->> 'kind' = 'tour_edited') = 2,
  '4) the new one takes them');
select pg_temp.act_as_system();
select pg_temp.check(
  not has_function_privilege('authenticated', 'public.telegram_notifications_claim(integer, boolean)', 'execute')
    and has_function_privilege('service_role', 'public.telegram_notifications_claim(integer, boolean)', 'execute')
    and not has_function_privilege('authenticated', 'public._tour_data_check(jsonb, uuid[], boolean)', 'execute')
    and not has_function_privilege('authenticated', 'public._tour_data_write(uuid, jsonb, boolean)', 'execute')
    and not has_function_privilege('authenticated', 'public._tour_snapshot(uuid)', 'execute'),
  '4) the queue is the service''s; the inner parts of the save are nobody''s');

rollback;
