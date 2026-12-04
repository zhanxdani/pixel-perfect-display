-- Tests for the «О нас» page: drizzle/migrations/0028_cc_about.sql
-- (docs/about.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_about_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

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

create function pg_temp.media(_path text) returns text language sql immutable as $$
  select 'https://example.supabase.co/storage/v1/object/public/site-media/' || _path
$$;
create function pg_temp.upload(_path text, _mime text default 'image/webp', _size bigint default 40000)
returns void language sql as $$
  insert into storage.objects (bucket_id, name, owner, metadata)
  values ('site-media', _path, 'ab000000-0000-0000-0000-000000000001',
    jsonb_build_object('mimetype', _mime, 'size', _size))
$$;
-- A team member with a name and an uploaded photo, plus extra fields.
create function pg_temp.member(_id uuid, _name text, _photo text, _extra jsonb default '{}') returns uuid
language sql as $$
  select public.admin_save_about_member(_id,
    jsonb_build_object('name_ru', _name, 'photo_url', case when _photo is null then null else pg_temp.media(_photo) end) || _extra)
$$;
-- A roadmap item: title, status, target (date + precision), completed, extras.
create function pg_temp.item(_id uuid, _title text, _status text, _target date, _precision text,
  _completed date default null, _extra jsonb default '{}') returns uuid
language sql as $$
  select public.admin_save_about_roadmap_item(_id,
    jsonb_build_object('title_ru', _title, 'status', _status, 'target_date', _target,
      'target_precision', _precision, 'completed_on', _completed) || _extra)
$$;
create function pg_temp.kept() returns integer language sql as $$ select kept from public.about_promises() $$;
create function pg_temp.total() returns integer language sql as $$ select total from public.about_promises() $$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('ab000000-0000-0000-0000-000000000001', 'about-admin@test.kg', '{"name": "Админ"}', now()),
  ('ab000000-0000-0000-0000-000000000002', 'about-user@test.kg', '{"name": "Турист"}', now()),
  ('ab000000-0000-0000-0000-000000000003', 'about-organizer@test.kg', '{"name": "Гид"}', now()),
  ('ab000000-0000-0000-0000-000000000004', 'about-demo@test.kg', '{"name": "Демо"}', now());
update public.profiles set is_admin = true where id = 'ab000000-0000-0000-0000-000000000001';
select pg_temp.upload('about/founder.webp');
select pg_temp.upload('about/member-2.png', 'image/png');
select pg_temp.upload('about/hero.webp');
select pg_temp.upload('about/deck.pdf', 'application/pdf', 3 * 1024 * 1024);
select pg_temp.upload('about/huge.pdf', 'application/pdf', 21 * 1024 * 1024);
select pg_temp.upload('about/notes.txt', 'text/plain');
select pg_temp.upload('partners/logo.webp');
-- The seed left the roadmap with done items only; the meter starts empty.
update public.about_roadmap_items set is_active = false where true;

-- ---------- 1. rights ----------
select pg_temp.act_as_anon();
select pg_temp.check((select count(*) from public.about_settings) = 0, '1) a guest does not read the settings table (20261102190000_cc_about_settings_private.sql)');
select pg_temp.check((select count(*) from public.about_public_settings()) = 1, '1) a guest reads the settings through about_public_settings()');
select pg_temp.check((select count(*) from public.about_roadmap_items) = 0, '1) a guest sees no hidden roadmap items');
select pg_temp.check((select kept = 0 and total = 0 from public.about_promises()), '1) a guest reads the promise meter');
select pg_temp.check((select tours = 0 from public.about_public_stats()), '1) a guest reads the public stats');
select pg_temp.check_error(
  $q$insert into public.about_team_members (name_ru) values ('X')$q$,
  'permission denied', '1) a guest cannot write the team');
select pg_temp.check_error(
  $q$select public.admin_save_about_settings('{}')$q$,
  'permission denied', '1) a guest cannot call admin_save_about_settings');

select pg_temp.act_as('ab000000-0000-0000-0000-000000000002');
select pg_temp.check_error($q$select public.admin_save_about_settings('{"mission_ru": "x"}')$q$,
  'admin_only', '1) a non-admin cannot save the settings');
select pg_temp.check_error($q$select pg_temp.member(null, 'X', 'about/founder.webp')$q$,
  'admin_only', '1) a non-admin cannot save a member');
select pg_temp.check_error($q$select public.admin_delete_about_member('ab100000-0000-0000-0000-000000000001')$q$,
  'admin_only', '1) a non-admin cannot delete a member');
select pg_temp.check_error($q$select public.admin_reorder_about_members('{}')$q$,
  'admin_only', '1) a non-admin cannot reorder the team');
select pg_temp.check_error($q$select pg_temp.item(null, 'X', 'planned', null, null)$q$,
  'admin_only', '1) a non-admin cannot save a roadmap item');
select pg_temp.check_error($q$select public.admin_delete_about_roadmap_item('ab100000-0000-0000-0000-000000000001')$q$,
  'admin_only', '1) a non-admin cannot delete a roadmap item');
select pg_temp.check_error($q$update public.about_settings set mission_ru = 'x' where id$q$,
  'permission denied', '1) a signed-in user cannot update the settings directly');
select pg_temp.check((select count(*) from public.about_roadmap_items) = 0, '1) a user sees no hidden roadmap items');

-- ---------- 2. team ----------
select pg_temp.act_as('ab000000-0000-0000-0000-000000000001');
create temp table ids (n integer primary key, id uuid);
grant all on ids to authenticated, anon;
insert into ids values (1, pg_temp.member(null, '  Жантай  ', 'about/founder.webp', jsonb_build_object(
  'role_ru', 'Основатель', 'role_en', '', 'bio_ky', 'Негиздөөчү', 'fun_fact_ru', 'Ходил на Ленина',
  'linkedin_url', 'https://www.linkedin.com/in/zhantai/', 'telegram_url', 'https://t.me/zhantai',
  'instagram_url', 'https://www.instagram.com/zhantai', 'website_url', 'https://tourricon.com')));
insert into ids values (2, pg_temp.member(null, 'Айгуль', 'about/member-2.png', '{"is_active": false}'));
insert into ids values (3, pg_temp.member(null, 'Советник', null, '{"member_group": "advisor"}'));

select pg_temp.check(
  (select name_ru = 'Жантай' and role_ru = 'Основатель' and role_en is null and bio_ky = 'Негиздөөчү'
     and linkedin_url = 'https://www.linkedin.com/in/zhantai/' and telegram_url = 'https://t.me/zhantai'
     and instagram_url = 'https://www.instagram.com/zhantai' and website_url = 'https://tourricon.com'
     and member_group = 'team' and is_active and sort_order = 1
   from public.about_team_members where id = (select id from ids where n = 1)),
  '2) member fields trimmed, empty → null, shown by default');
select pg_temp.check(
  (select sort_order from public.about_team_members where id = (select id from ids where n = 2)) = 2
  and (select sort_order from public.about_team_members where id = (select id from ids where n = 3)) = 1,
  '2) new members go to the end of their group');
select pg_temp.check(
  (select photo_url is null and member_group = 'advisor' from public.about_team_members where id = (select id from ids where n = 3)),
  '2) an advisor may have no photo');

select pg_temp.check_error($q$select pg_temp.member(null, '', 'about/founder.webp')$q$,
  'about_member_invalid_name', '2) a name is required');
select pg_temp.check_error($q$select pg_temp.member(null, 'X', null)$q$,
  'about_member_photo_required', '2) a team member needs a photo');
select pg_temp.check_error($q$select pg_temp.member(null, 'X', 'partners/logo.webp')$q$,
  'site_media_invalid_file', '2) a photo must be in site-media/about/');
select pg_temp.check_error($q$select pg_temp.member(null, 'X', 'about/missing.webp')$q$,
  'site_media_invalid_file', '2) a photo must be an uploaded file');
select pg_temp.check_error($q$select pg_temp.member(null, 'X', 'about/notes.txt')$q$,
  'site_media_invalid_type', '2) a photo must be an image');
select pg_temp.check_error($q$select pg_temp.member(null, 'X', 'about/founder.webp', '{"member_group": "boss"}')$q$,
  'about_member_invalid_group', '2) the group is team or advisor');
select pg_temp.check_error($q$select pg_temp.member(null, 'X', 'about/founder.webp', '{"linkedin_url": "https://linkedin.com/company/x"}')$q$,
  'about_invalid_linkedin', '2) LinkedIn must be /in/…');
select pg_temp.check_error($q$select pg_temp.member(null, 'X', 'about/founder.webp', '{"telegram_url": "https://telegram.org/x"}')$q$,
  'about_invalid_telegram', '2) Telegram must be t.me');
select pg_temp.check_error($q$select pg_temp.member(null, 'X', 'about/founder.webp', '{"instagram_url": "https://instagram.com/x/y"}')$q$,
  'about_invalid_instagram', '2) Instagram must be a profile');
select pg_temp.check_error($q$select pg_temp.member(null, 'X', 'about/founder.webp', '{"website_url": "javascript:alert(1)"}')$q$,
  'about_invalid_website', '2) a website must be http(s)');
select pg_temp.check_error($q$select pg_temp.member(null, 'X', 'about/founder.webp', jsonb_build_object('bio_ru', repeat('я', 301)))$q$,
  'about_text_too_long', '2) a bio is limited');
select pg_temp.check_error($q$select pg_temp.member('ab100000-0000-0000-0000-000000000001', 'X', 'about/founder.webp')$q$,
  'about_member_not_found', '2) editing a missing member');

-- Reading.
select pg_temp.act_as_anon();
select pg_temp.check((select count(*) from public.about_team_members) = 2, '2) a guest sees the shown members only');
select pg_temp.act_as('ab000000-0000-0000-0000-000000000002');
select pg_temp.check((select count(*) from public.about_team_members) = 2, '2) a user sees the shown members only');
select pg_temp.act_as('ab000000-0000-0000-0000-000000000001');
select pg_temp.check((select count(*) from public.about_team_members) = 3, '2) an admin sees the hidden ones too');

-- Order: both groups in one list.
select public.admin_reorder_about_members(array[
  (select id from ids where n = 2), (select id from ids where n = 1), (select id from ids where n = 3)]);
select pg_temp.check(
  (select array_agg(m.name_ru order by m.sort_order) from public.about_team_members m) = array['Айгуль', 'Жантай', 'Советник'],
  '2) reordering saves the new order');
select pg_temp.check_error(
  $q$select public.admin_reorder_about_members(array[(select id from ids where n = 1)])$q$,
  'about_member_invalid_order', '2) a partial order is refused');

-- Editing keeps an unchanged photo without re-checking it.
select pg_temp.act_as_system();
delete from storage.objects where bucket_id = 'site-media' and name = 'about/founder.webp';
select pg_temp.act_as('ab000000-0000-0000-0000-000000000001');
select pg_temp.member((select id from ids where n = 1), 'Жантай Д.', 'about/founder.webp');
select pg_temp.check((select name_ru = 'Жантай Д.' from public.about_team_members where id = (select id from ids where n = 1)),
  '2) an edit with the same photo passes');

-- ---------- 3. settings ----------
select public.admin_save_about_settings(jsonb_build_object(
  'hero_image_url', pg_temp.media('about/hero.webp'),
  'hero_title_ru', '  Мы — Tourricon  ', 'hero_title_en', '',
  'founder_member_id', (select id from ids where n = 1),
  'founder_quote_ru', 'Горы ближе, чем кажется',
  'founder_story_ru', E'Абзац один.\n\nАбзац два.',
  'values', jsonb_build_array(
    jsonb_build_object('icon', 'handshake', 'title_ru', 'Напрямую', 'text_ru', 'Без комиссии'),
    jsonb_build_object('icon', '', 'title_ru', 'Честно', 'title_en', 'Honest')),
  'investor_enabled', true, 'investor_title_ru', 'Инвесторам',
  'investor_metrics', jsonb_build_array(jsonb_build_object('value', '120', 'label_ru', 'туров')),
  'investor_email', 'invest@tourricon.com',
  'investor_deck_url', pg_temp.media('about/deck.pdf'),
  'stats_min', 3, 'hiring_enabled', true, 'hiring_text_ru', 'Ищем разработчика', 'hiring_url', 'mailto:jobs@tourricon.com'));
select pg_temp.check(
  (select hero_image_url = pg_temp.media('about/hero.webp') and hero_title_ru = 'Мы — Tourricon' and hero_title_en is null
     and founder_member_id = (select id from ids where n = 1) and founder_quote_ru = 'Горы ближе, чем кажется'
     and founder_story_ru like 'Абзац один.%' and jsonb_array_length(value_cards) = 2
     and value_cards -> 1 ->> 'icon' = 'sparkles' and value_cards -> 0 ->> 'text_ru' = 'Без комиссии'
     and investor_enabled and investor_metrics -> 0 ->> 'value' = '120' and investor_email = 'invest@tourricon.com'
     and investor_deck_url = pg_temp.media('about/deck.pdf') and not investor_deck_public
     and stats_min = 3 and hiring_enabled and hiring_url = 'mailto:jobs@tourricon.com'
     -- Untouched texts come from the seed.
     and mission_ru is null
   from public.about_settings),
  '3) the settings row is saved: texts trimmed, values and metrics normalised, defaults kept');
-- What the site sees: the email with the investor block on, the deck only when public, the hiring link.
select pg_temp.check(
  (select investor_email = 'invest@tourricon.com' and investor_deck_url is null and hiring_url = 'mailto:jobs@tourricon.com'
   from public.about_public_settings()),
  '3) about_public_settings: the email, no private deck, the hiring link');
select public.admin_save_about_settings(jsonb_build_object('investor_deck_public', true, 'investor_enabled', false, 'hiring_enabled', false,
  'investor_email', 'invest@tourricon.com', 'investor_deck_url', pg_temp.media('about/deck.pdf'), 'hiring_url', 'mailto:jobs@tourricon.com'));
select pg_temp.check(
  (select investor_email is null and investor_deck_url is null and hiring_url is null from public.about_public_settings())
  and (select investor_email = 'invest@tourricon.com' from public.about_settings),
  '3) about_public_settings: nothing of the switched-off blocks, while the admin still reads the table');
select public.admin_save_about_settings(jsonb_build_object('investor_enabled', true, 'hiring_enabled', true, 'investor_deck_public', true,
  'investor_email', 'invest@tourricon.com', 'investor_deck_url', pg_temp.media('about/deck.pdf'), 'hiring_url', 'mailto:jobs@tourricon.com'));
select pg_temp.check(
  (select investor_deck_url = pg_temp.media('about/deck.pdf') from public.about_public_settings()),
  '3) about_public_settings: a public deck is shown');

-- A later save without `values` keeps the saved ones; booleans default to the saved ones.
select public.admin_save_about_settings(jsonb_build_object('mission_ru', 'Миссия'));
select pg_temp.check(
  (select jsonb_array_length(value_cards) = 2 and investor_enabled and hiring_enabled and mission_ru = 'Миссия'
     and hero_image_url is null
   from public.about_settings),
  '3) a save without values keeps them; omitted texts are cleared');

select pg_temp.check_error($q$select public.admin_save_about_settings(jsonb_build_object('founder_member_id', (select id from ids where n = 3)))$q$,
  'about_invalid_founder', '3) the founder must be a team member');
select pg_temp.check_error($q$select public.admin_save_about_settings(jsonb_build_object('founder_member_id', (select id from ids where n = 2)))$q$,
  'about_invalid_founder', '3) the founder must be shown');
select pg_temp.check_error($q$select public.admin_save_about_settings(jsonb_build_object('founder_member_id', 'nope'))$q$,
  'about_invalid_founder', '3) the founder must be an id');
select pg_temp.check_error($q$select public.admin_save_about_settings(jsonb_build_object('values', jsonb_build_array(1,2,3,4,5,6,7)))$q$,
  'about_invalid_values', '3) at most 6 values');
select pg_temp.check_error($q$select public.admin_save_about_settings(jsonb_build_object('values', jsonb_build_array(jsonb_build_object('icon', 'Bad Icon', 'title_ru', 'x'))))$q$,
  'about_invalid_values', '3) an icon is a lucide key');
select pg_temp.check_error($q$select public.admin_save_about_settings(jsonb_build_object('values', jsonb_build_array(jsonb_build_object('icon', 'star'))))$q$,
  'about_invalid_values', '3) a value needs a Russian title');
select pg_temp.check_error($q$select public.admin_save_about_settings(jsonb_build_object('investor_metrics', jsonb_build_array(jsonb_build_object('value', '1'))))$q$,
  'about_invalid_metrics', '3) a metric needs a Russian label');
select pg_temp.check_error($q$select public.admin_save_about_settings(jsonb_build_object('investor_email', 'not an email'))$q$,
  'about_invalid_email', '3) the investor email is checked');
select pg_temp.check_error($q$select public.admin_save_about_settings(jsonb_build_object('investor_deck_url', pg_temp.media('about/notes.txt')))$q$,
  'site_media_invalid_type', '3) the deck must be a PDF');
select pg_temp.check_error($q$select public.admin_save_about_settings(jsonb_build_object('investor_deck_url', pg_temp.media('about/huge.pdf')))$q$,
  'site_media_too_large', '3) the deck is limited to 20 MB');
select pg_temp.check_error($q$select public.admin_save_about_settings(jsonb_build_object('investor_deck_url', 'ftp://x.kg/deck.pdf'))$q$,
  'about_invalid_url', '3) an outside deck is an https link');
select public.admin_save_about_settings(jsonb_build_object('investor_deck_url', 'https://docs.example.com/deck'));
select pg_temp.check((select investor_deck_url = 'https://docs.example.com/deck' from public.about_settings),
  '3) an outside https deck link is accepted');
select pg_temp.check_error($q$select public.admin_save_about_settings(jsonb_build_object('hiring_url', 'tel:+996'))$q$,
  'about_invalid_url', '3) the hiring link is https or mailto');
select pg_temp.check_error($q$select public.admin_save_about_settings(jsonb_build_object('stats_min', 20000))$q$,
  'about_invalid_stats_min', '3) the stats threshold is limited');
select pg_temp.check_error($q$select public.admin_save_about_settings(jsonb_build_object('hero_title_ru', repeat('я', 121)))$q$,
  'about_text_too_long', '3) a text limit is enforced');
select pg_temp.check_error($q$select public.admin_save_about_settings(jsonb_build_object('hero_image_url', pg_temp.media('partners/logo.webp')))$q$,
  'site_media_invalid_file', '3) the hero photo must be in about/');
select pg_temp.check_error($q$select public.admin_save_about_settings('[]')$q$,
  'about_invalid_data', '3) the data must be an object');

-- Deleting the founder clears the link and returns the photo to remove.
select public.admin_save_about_settings(jsonb_build_object('founder_member_id', (select id from ids where n = 1)));
select pg_temp.check(
  public.admin_delete_about_member((select id from ids where n = 1)) = pg_temp.media('about/founder.webp'),
  '3) deleting a member returns its photo');
select pg_temp.check((select founder_member_id is null from public.about_settings), '3) the founder link is cleared');
select pg_temp.check(public.admin_delete_about_member((select id from ids where n = 3)) is null,
  '3) deleting a member without a photo returns null');

-- ---------- 4. roadmap and the promise meter ----------
-- A hidden draft: no promise yet.
insert into ids values (10, pg_temp.item(null, 'Черновик', 'planned', '2027-03-01', 'quarter', null, '{"is_active": false}'));
select pg_temp.check(
  (select promised_on is null and first_published_at is null from public.about_roadmap_items where id = (select id from ids where n = 10)),
  '4) a hidden item is not a promise');
-- Shown with a date: promised today, published now.
select pg_temp.item((select id from ids where n = 10), 'Черновик', 'planned', '2027-03-01', 'quarter', null, '{"is_active": true}');
select pg_temp.check(
  (select promised_on = current_date and first_published_at is not null and target_precision = 'quarter'
   from public.about_roadmap_items where id = (select id from ids where n = 10)),
  '4) showing an item with a date makes it a promise');
-- Hiding it again keeps both dates.
select pg_temp.item((select id from ids where n = 10), 'Черновик', 'planned', '2027-03-01', 'quarter', null, '{"is_active": false, "promised_on": null}');
select pg_temp.check(
  (select promised_on = current_date and first_published_at is not null
   from public.about_roadmap_items where id = (select id from ids where n = 10)),
  '4) once public, the promise dates stay');
select pg_temp.check_error(
  $q$select public.admin_delete_about_roadmap_item((select id from ids where n = 10))$q$,
  'about_roadmap_promised', '4) a published promise cannot be deleted');
-- A never-public item may carry a backdated promise and may be deleted.
insert into ids values (11, pg_temp.item(null, 'Старое обещание', 'planned', '2026-01-01', 'month', null, '{"is_active": false, "promised_on": "2025-12-01"}'));
select pg_temp.check(
  (select promised_on = '2025-12-01' from public.about_roadmap_items where id = (select id from ids where n = 11)),
  '4) a backdated promise is kept while the item was never public');
select public.admin_delete_about_roadmap_item((select id from ids where n = 11));
select pg_temp.check(not exists (select 1 from public.about_roadmap_items where id = (select id from ids where n = 11)),
  '4) a never-public item can be deleted');

-- The meter: on time, late, overdue, changed, not yet due.
insert into ids values (12, pg_temp.item(null, 'Вовремя', 'done', '2026-06-01', 'quarter', '2026-06-30', '{"promised_on": "2026-01-10"}'));
insert into ids values (13, pg_temp.item(null, 'С опозданием', 'done', '2026-06-01', 'month', '2026-07-02', '{"promised_on": "2026-01-10"}'));
insert into ids values (14, pg_temp.item(null, 'Просрочено', 'in_progress', '2026-03-01', 'half', null, '{"promised_on": "2026-01-10", "progress": 40}'));
insert into ids values (15, pg_temp.item(null, 'Изменилось', 'changed', '2099-01-01', 'year', null, '{"promised_on": "2026-01-10", "change_note_ru": "Передумали"}'));
insert into ids values (16, pg_temp.item(null, 'Ещё не срок', 'planned', '2099-01-01', 'year', null, '{"promised_on": "2026-01-10"}'));
insert into ids values (17, pg_temp.item(null, 'Без срока', 'planned', null, null));
insert into ids values (18, pg_temp.item(null, 'Сделано без обещания', 'done', null, null, '2026-02-01'));
select pg_temp.check(pg_temp.kept() = 1 and pg_temp.total() = 4,
  '4) the meter: 1 kept of 4 (late, overdue and changed count; not due and unpromised do not)');
select pg_temp.check(
  (select progress = 40 from public.about_roadmap_items where id = (select id from ids where n = 14)),
  '4) progress is kept for an item in progress');
select pg_temp.check(
  (select completed_on = '2026-02-01' and promised_on is null from public.about_roadmap_items where id = (select id from ids where n = 18)),
  '4) a done item without a date is not a promise');
-- Hidden items leave the meter.
select pg_temp.item((select id from ids where n = 13), 'С опозданием', 'done', '2026-06-01', 'month', '2026-07-02', '{"is_active": false}');
select pg_temp.check(pg_temp.kept() = 1 and pg_temp.total() = 3, '4) a hidden item leaves the meter');
-- Deadlines by precision.
select pg_temp.check(
  public.about_deadline('2026-02-10', 'month') = '2026-02-28' and public.about_deadline('2026-02-10', 'quarter') = '2026-03-31'
  and public.about_deadline('2026-08-10', 'half') = '2026-12-31' and public.about_deadline('2026-02-10', 'half') = '2026-06-30'
  and public.about_deadline('2026-02-10', 'year') = '2026-12-31',
  '4) deadlines are the end of the period');

-- Validation.
select pg_temp.check_error($q$select pg_temp.item(null, '', 'planned', null, null)$q$,
  'about_roadmap_invalid_title', '4) a title is required');
select pg_temp.check_error($q$select pg_temp.item(null, 'X', 'maybe', null, null)$q$,
  'about_roadmap_invalid_status', '4) the status is checked');
select pg_temp.check_error($q$select pg_temp.item(null, 'X', 'planned', null, null, null, '{"category": "other"}')$q$,
  'about_roadmap_invalid_category', '4) the category is checked');
select pg_temp.check_error($q$select pg_temp.item(null, 'X', 'done', null, null)$q$,
  'about_roadmap_completed_required', '4) a done item needs its date');
select pg_temp.check_error($q$select pg_temp.item(null, 'X', 'done', null, null, '2099-01-01')$q$,
  'about_roadmap_invalid_date', '4) a completion date is not in the future');
select pg_temp.check_error($q$select pg_temp.item(null, 'X', 'changed', null, null)$q$,
  'about_roadmap_note_required', '4) a changed item needs a note');
select pg_temp.check_error($q$select pg_temp.item(null, 'X', 'in_progress', null, null, null, '{"progress": 140}')$q$,
  'about_roadmap_invalid_progress', '4) progress is 0–100');
select pg_temp.check_error($q$select public.admin_save_about_roadmap_item(null, '{"title_ru": "X", "target_date": "soon"}')$q$,
  'about_roadmap_invalid_date', '4) a date must parse');
select pg_temp.check_error($q$select pg_temp.item(null, 'X', 'planned', '2027-01-01', 'decade')$q$,
  'about_roadmap_invalid_date', '4) the precision is checked');
select pg_temp.check_error($q$select pg_temp.item('ab100000-0000-0000-0000-000000000001', 'X', 'planned', null, null)$q$,
  'about_roadmap_not_found', '4) editing a missing item');
-- Progress and completed_on are cleared when the status changes.
select pg_temp.item((select id from ids where n = 14), 'Просрочено', 'planned', '2026-03-01', 'half', null, '{"progress": 40}');
select pg_temp.check(
  (select progress is null and completed_on is null from public.about_roadmap_items where id = (select id from ids where n = 14)),
  '4) progress is dropped outside in_progress');

-- Reading as a guest: shown items only.
select pg_temp.act_as_anon();
select pg_temp.check((select count(*) from public.about_roadmap_items) = 6, '4) a guest sees the shown items');
select pg_temp.act_as('ab000000-0000-0000-0000-000000000001');

-- ---------- 5. public stats ----------
select pg_temp.act_as_system();
insert into public.regions (id, name_ru, name_en, slug) values
  ('ab400000-0000-0000-0000-000000000001', 'Чуй (тест)', 'Chui (test)', 'about-test-chui'),
  ('ab400000-0000-0000-0000-000000000002', 'Нарын (тест)', 'Naryn (test)', 'about-test-naryn');
insert into public.locations (id, region_id, name_ru, name_en, slug) values
  ('ab500000-0000-0000-0000-000000000001', 'ab400000-0000-0000-0000-000000000001', 'Ала-Арча (тест)', 'Ala-Archa (test)', 'about-test-ala-archa'),
  ('ab500000-0000-0000-0000-000000000002', 'ab400000-0000-0000-0000-000000000002', 'Сон-Куль (тест)', 'Son-Kul (test)', 'about-test-son-kul');
insert into public.organizer_profiles (id, user_id, slug, display_name, type, region_id, city, phone, is_demo)
values
  ('ab200000-0000-0000-0000-000000000001', 'ab000000-0000-0000-0000-000000000003', 'about-test-guide', 'Гид', 'individual',
    'ab400000-0000-0000-0000-000000000001', 'Бишкек', '+996 555 000 001', false),
  ('ab200000-0000-0000-0000-000000000002', 'ab000000-0000-0000-0000-000000000004', 'about-test-demo', 'Демо', 'individual',
    'ab400000-0000-0000-0000-000000000001', 'Бишкек', '+996 555 000 002', true);
insert into public.tours (id, organizer_id, slug, title, short_description, price_kgs, duration_hours, max_participants, format, status, published_at, is_demo)
values
  ('ab300000-0000-0000-0000-000000000001', 'ab200000-0000-0000-0000-000000000001', 'about-tour-1', 'Тур 1', 'Описание', 1000, 8, 8, 'group', 'published', now(), false),
  ('ab300000-0000-0000-0000-000000000002', 'ab200000-0000-0000-0000-000000000001', 'about-tour-2', 'Тур 2', 'Описание', 1000, 8, 8, 'group', 'published', now(), false),
  ('ab300000-0000-0000-0000-000000000003', 'ab200000-0000-0000-0000-000000000001', 'about-tour-3', 'Черновик', 'Описание', 1000, 8, 8, 'group', 'draft', null, false),
  ('ab300000-0000-0000-0000-000000000004', 'ab200000-0000-0000-0000-000000000001', 'about-tour-4', 'Демо-тур', 'Описание', 1000, 8, 8, 'group', 'published', now(), true),
  ('ab300000-0000-0000-0000-000000000005', 'ab200000-0000-0000-0000-000000000002', 'about-tour-5', 'Тур демо-гида', 'Описание', 1000, 8, 8, 'group', 'published', now(), false);
insert into public.tour_locations (tour_id, location_id) values
  ('ab300000-0000-0000-0000-000000000001', 'ab500000-0000-0000-0000-000000000001'),
  ('ab300000-0000-0000-0000-000000000002', 'ab500000-0000-0000-0000-000000000002'),
  ('ab300000-0000-0000-0000-000000000004', 'ab500000-0000-0000-0000-000000000002');
select pg_temp.act_as_anon();
select pg_temp.check(
  (select tours = 2 and organizers = 1 and regions = 2 from public.about_public_stats()),
  '5) tours: published, non-demo, of non-demo organizers; their organizers; their regions');
select pg_temp.act_as_system();
update public.profiles set status = 'blocked' where id = 'ab000000-0000-0000-0000-000000000003';
select pg_temp.act_as_anon();
select pg_temp.check(
  (select tours = 0 and organizers = 0 and regions = 0 from public.about_public_stats()),
  '5) a blocked organizer''s tours leave the stats');

-- ---------- 6. the admin log ----------
select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) from public.admin_audit_log where action = 'about.member.create' and entity = 'about_member') = 3
  and (select count(*) from public.admin_audit_log where action = 'about.member.update') >= 1
  and (select count(*) from public.admin_audit_log where action = 'about.member.delete') = 2
  and (select count(*) from public.admin_audit_log where action = 'about.member.reorder') = 1
  and (select count(*) from public.admin_audit_log where action = 'about.settings.update') >= 4
  and (select count(*) from public.admin_audit_log where action = 'about.roadmap.create') = 9
  and (select count(*) from public.admin_audit_log where action = 'about.roadmap.update') >= 3
  and (select count(*) from public.admin_audit_log where action = 'about.roadmap.delete') = 1,
  '6) every write is in the admin log');
select pg_temp.check(
  (select old_value ->> 'name_ru' = 'Жантай' and new_value ->> 'name_ru' = 'Жантай Д.'
   from public.admin_audit_log where action = 'about.member.update' order by created_at desc limit 1),
  '6) an update logs the row before and after');

-- ---------- 7. the seed ----------
select pg_temp.check(
  (select count(*) from public.about_roadmap_items where status = 'done' and promised_on is null and title_ru like 'Запуск%') = 1
  and (select count(*) from public.about_roadmap_items where status = 'planned' and not is_active and first_published_at is null and title_ru like 'Мобильное%') = 1,
  '7) the seed: done items are not promises, drafts are hidden');

rollback;
