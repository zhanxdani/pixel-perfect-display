-- Tests for the hike guide articles:
-- supabase/migrations/20261217120000_cc_hike_guides.sql (docs/hike-guides.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_hike_guides_test.sql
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
create function pg_temp.upload(_path text, _mime text default 'image/jpeg', _size bigint default 300000)
returns void language sql as $$
  insert into storage.objects (bucket_id, name, owner, metadata)
  values ('site-media', _path, 'ad000000-0000-0000-0000-0000000000a1',
    jsonb_build_object('mimetype', _mime, 'size', _size))
$$;
-- A paragraph as a body.
create function pg_temp.body(_text text) returns jsonb language sql immutable as $$
  select jsonb_build_array(jsonb_build_object('type', 'paragraph', 'text', _text))
$$;
-- An article with a Russian title and body in a category, plus extra fields.
create function pg_temp.save(_id uuid, _title text, _category text, _extra jsonb default '{}') returns uuid
language sql as $$
  select public.admin_save_hike_guide(_id,
    jsonb_build_object('title_ru', _title, 'category', _category, 'body_ru', pg_temp.body('Текст: ' || _title)) || _extra)
$$;
-- The slugs of the «guides» of an answer of get_hike_guides, in its order.
create function pg_temp.slugs(_answer jsonb) returns text language sql immutable as $$
  select coalesce(string_agg(g ->> 'slug', ',' order by n), '')
  from jsonb_array_elements(_answer -> 'guides') with ordinality as t(g, n)
$$;

create temp table ids (key text primary key, id uuid);
create temp table marks (key text primary key, at timestamptz);
grant all on ids, marks to authenticated, anon;
-- The table is closed to the site's roles: the checks read it through these.
create function pg_temp.g(_key text) returns public.hike_guides language sql security definer as $$
  select g.* from public.hike_guides g where g.id = (select id from ids where key = _key)
$$;
create function pg_temp.by_slug(_slug text) returns public.hike_guides language sql security definer as $$
  select g.* from public.hike_guides g where g.slug = _slug
$$;
-- The slugs of a category in its order.
create function pg_temp.cat(_category text) returns text language sql security definer as $$
  select coalesce(string_agg(g.slug, ',' order by g.sort_order), '') from public.hike_guides g where g.category = _category
$$;
create function pg_temp.all_guides() returns setof public.hike_guides language sql security definer as $$
  select g.* from public.hike_guides g
$$;
create function pg_temp.logged(_action text) returns bigint language sql security definer as $$
  select count(*) from public.admin_audit_log where action = _action
$$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('ad000000-0000-0000-0000-0000000000a1', 'guide-admin@test.kg', '{"name": "Админ"}', now()),
  ('ad000000-0000-0000-0000-0000000000a2', 'guide-user@test.kg', '{"name": "Турист"}', now());
update public.profiles set is_admin = true where id = 'ad000000-0000-0000-0000-0000000000a1';
select pg_temp.upload('guides/cover.jpg');
select pg_temp.upload('guides/cover.gif', 'image/gif');
select pg_temp.upload('tutorials/other.jpg');

-- ---------- 1. the seed: four hidden drafts, the flag off ----------
select pg_temp.check((select count(*) = 4 and bool_and(not is_published) and bool_and(title_ru like 'ЧЕРНОВИК:%')
  and bool_and(jsonb_array_length(body_ru) > 0) and bool_and(reviewed_by is null)
  from public.hike_guides), '1) four drafts, all hidden and marked «ЧЕРНОВИК»');
select pg_temp.check((select array_agg(category order by category) from public.hike_guides)
  = '{clothing,gear,health,safety}', '1) one draft in each of four categories');
select pg_temp.check((select audience = 'off' and not is_on from public.site_flags where key = 'hike_guides'),
  '1) the flag «hike_guides» exists and is off');

-- ---------- 2. the rights ----------
select pg_temp.act_as_anon();
select pg_temp.check_error($$select count(*) from public.hike_guides$$, 'permission denied',
  '2) a guest cannot read the table');
select pg_temp.check((select public.get_hike_guides('ru', null) -> 'guides') = '[]'::jsonb
  and (select public.get_hike_guides('ru', null) -> 'ids') = '[]'::jsonb,
  '2) a guest reads no drafts');
select pg_temp.check_error($$select public.admin_hike_guides()$$, 'permission denied',
  '2) a guest cannot list for the panel');
select pg_temp.check_error($$select public.admin_save_hike_guide(null, '{"title_ru": "x", "category": "tips"}')$$,
  'permission denied', '2) a guest cannot save');

select pg_temp.act_as('ad000000-0000-0000-0000-0000000000a2');
select pg_temp.check_error($$select count(*) from public.hike_guides$$, 'permission denied',
  '2) a signed-in user cannot read the table');
select pg_temp.check_error($$select public.admin_hike_guides()$$, 'admin_only', '2) a non-admin cannot list for the panel');
select pg_temp.check_error($$select public.admin_save_hike_guide(null, '{"title_ru": "x", "category": "tips"}')$$,
  'admin_only', '2) a non-admin cannot save');
select pg_temp.check_error(
  format($$select public.admin_publish_hike_guide(%L, true)$$, (pg_temp.by_slug('what-to-pack')).id),
  'admin_only', '2) a non-admin cannot publish');
select pg_temp.check_error(
  format($$select public.admin_delete_hike_guide(%L)$$, (pg_temp.by_slug('what-to-pack')).id),
  'admin_only', '2) a non-admin cannot delete');
select pg_temp.check_error($$select public.admin_reorder_hike_guides('gear', '{}')$$,
  'admin_only', '2) a non-admin cannot reorder');
select pg_temp.check((select public.get_hike_guides('ru', null) -> 'guides') = '[]'::jsonb,
  '2) a signed-in user reads no drafts either');

-- ---------- 3. the admin saves ----------
select pg_temp.act_as('ad000000-0000-0000-0000-0000000000a1');
select pg_temp.check((select count(*) = 4 from public.admin_hike_guides()), '3) the admin lists the drafts');

select pg_temp.check_error($$select public.admin_save_hike_guide(null, '{"category": "tips"}')$$,
  'hike_guide_invalid_title', '3) no title');
select pg_temp.check_error($$select public.admin_save_hike_guide(null, '{"title_ru": "x", "category": "food"}')$$,
  'hike_guide_invalid_category', '3) an unknown category');
select pg_temp.check_error($$select public.admin_save_hike_guide(null, '{"title_ru": "x", "category": "tips", "slug": "Плохой адрес"}')$$,
  'hike_guide_invalid_slug', '3) a bad slug');
select pg_temp.check_error($$select public.admin_save_hike_guide(null, '{"title_ru": "x", "category": "tips", "slug": "what-to-pack"}')$$,
  'hike_guide_slug_taken', '3) a taken slug');
select pg_temp.check_error($$select public.admin_save_hike_guide(null,
  '{"title_ru": "x", "category": "tips", "body_ru": [{"type": "video", "text": "x"}]}')$$,
  'hike_guide_invalid_block', '3) an unknown block');
select pg_temp.check_error($$select public.admin_save_hike_guide(null,
  '{"title_ru": "x", "category": "tips", "body_ru": {"type": "paragraph"}}')$$,
  'hike_guide_invalid_body', '3) a body that is not a list');
select pg_temp.check_error($$select public.admin_save_hike_guide(null,
  '{"title_ru": "x", "category": "tips", "body_ru": [{"type": "steps", "items": "one"}]}')$$,
  'hike_guide_invalid_body', '3) steps without items');
select pg_temp.check_error(format($$select public.admin_save_hike_guide(null,
  jsonb_build_object('title_ru', 'x', 'category', 'tips', 'body_ru', pg_temp.body(%L)))$$, repeat('я', 2001)),
  'hike_guide_text_too_long', '3) a paragraph over 2000 characters');
select pg_temp.check_error(format($$select public.admin_save_hike_guide(null,
  jsonb_build_object('title_ru', 'x', 'category', 'tips', 'summary_ru', %L))$$, repeat('я', 301)),
  'hike_guide_text_too_long', '3) a summary over 300 characters');
select pg_temp.check_error(format($$select public.admin_save_hike_guide(null,
  jsonb_build_object('title_ru', 'x', 'category', 'tips', 'cover_url', %L))$$, pg_temp.media('tutorials/other.jpg')),
  'site_media_invalid_file', '3) a cover from another folder');
select pg_temp.check_error(format($$select public.admin_save_hike_guide(null,
  jsonb_build_object('title_ru', 'x', 'category', 'tips', 'cover_url', %L))$$, pg_temp.media('guides/cover.gif')),
  'site_media_invalid_type', '3) a cover that is a GIF');
select pg_temp.check_error($$select public.admin_save_hike_guide(null,
  '{"title_ru": "x", "category": "tips", "is_published": true}')$$,
  'hike_guide_empty_body', '3) publishing without a Russian text');
select pg_temp.check_error($$select pg_temp.save(null, 'Гроза в горах', 'safety', '{"is_published": true}')$$,
  'hike_guide_not_reviewed', '3) a safety article is not published without the one who checked it');
select pg_temp.check_error($$select pg_temp.save(null, 'Мозоли', 'health', '{"is_published": true}')$$,
  'hike_guide_not_reviewed', '3) nor a health article');

insert into ids select 'tips1', pg_temp.save(null, 'Как пить воду в походе', 'tips', jsonb_build_object(
  'title_en', 'Water on a hike', 'summary_ru', '  Коротко о воде  ', 'summary_en', '',
  'cover_url', pg_temp.media('guides/cover.jpg'),
  'body_ru', jsonb_build_array(
    jsonb_build_object('type', 'heading', 'text', '  Сколько брать  '),
    jsonb_build_object('type', 'paragraph', 'text', ''),
    jsonb_build_object('type', 'steps', 'items', jsonb_build_array(' Раз ', '', 'Два')),
    jsonb_build_object('type', 'list', 'items', jsonb_build_array('', ' ')),
    jsonb_build_object('type', 'warning', 'text', 'Осторожно', 'extra', 'dropped')),
  'body_en', pg_temp.body('Text in English')));
select pg_temp.check((select g.slug ~ '^[a-z0-9-]+$' and g.slug !~ '-2$' and g.sort_order = 1 and not g.is_published
    and g.summary_ru = 'Коротко о воде' and g.summary_en is null and g.title_ky is null and g.body_ky = '[]'::jsonb
    and g.body_ru = '[{"type": "heading", "text": "Сколько брать"}, {"type": "steps", "items": ["Раз", "Два"]}, {"type": "warning", "text": "Осторожно"}]'::jsonb
  from pg_temp.g('tips1') g),
  '3) created hidden, at the end of its category; texts trimmed, empty blocks and items dropped');
insert into ids select 'tips2', pg_temp.save(null, 'Как пить воду в походе', 'tips');
select pg_temp.check((select g.slug = (pg_temp.g('tips1')).slug || '-2' and g.sort_order = 2 from pg_temp.g('tips2') g),
  '3) the same title: the slug gets -2, the place is next');
insert into ids select 'safe1', pg_temp.save(null, 'Гроза в горах', 'safety',
  '{"slug": "storm", "reviewed_by": "Азамат, горный гид", "is_published": true}');
select pg_temp.check((select g.is_published and g.sort_order = 2 and g.slug = 'storm' from pg_temp.g('safe1') g),
  '3) a checked safety article is published; it stands after the draft of its category');
select pg_temp.check_error(format($$select public.admin_save_hike_guide(%L, '{"title_ru": "Гроза в горах", "category": "safety", "is_published": true}')$$,
  (select id from ids where key = 'safe1')), 'hike_guide_empty_body',
  '3) the form sends everything: a save without the body would empty a published article and is refused');
select pg_temp.check_error($$select public.admin_save_hike_guide('00000000-0000-0000-0000-000000000000', '{"title_ru": "x", "category": "tips"}')$$,
  'hike_guide_not_found', '3) no such article');
select pg_temp.check(pg_temp.logged('hike_guide.create') = 3,
  '3) each creation is in the log');

-- A save that changes nothing is not a new version.
insert into marks select 'safe1', (pg_temp.g('safe1')).updated_at;
select pg_temp.save((select id from ids where key = 'safe1'), 'Гроза в горах', 'safety',
  '{"slug": "storm", "reviewed_by": "Азамат, горный гид", "is_published": true}');
select pg_temp.check((pg_temp.g('safe1')).updated_at = (select at from marks where key = 'safe1')
  and pg_temp.logged('hike_guide.update') = 0,
  '3) the same data again: the version and the log stay');

-- ---------- 4. publishing ----------
select pg_temp.check_error(format($$select public.admin_publish_hike_guide(%L, true)$$,
  (pg_temp.by_slug('if-you-are-lost')).id), 'hike_guide_not_reviewed',
  '4) the safety draft cannot be switched on unchecked');
select pg_temp.check(public.admin_publish_hike_guide((select id from ids where key = 'tips1'), true),
  '4) a tips article is published by the switch');
select pg_temp.check(public.admin_publish_hike_guide((select id from ids where key = 'tips1'), true)
  and pg_temp.logged('hike_guide.publish') = 1,
  '4) switched on twice: one line in the log');
select pg_temp.check_error($$update public.hike_guides set reviewed_by = null where slug = 'storm'$$,
  'permission denied', '4) the admin has no direct write either');

-- ---------- 5. the guest's read ----------
select pg_temp.act_as_anon();
create temp table answer as select public.get_hike_guides('ru', null) as a;
grant all on answer to authenticated, anon;
select pg_temp.check((select pg_temp.slugs(a) = 'storm,' || (pg_temp.g('tips1')).slug from answer),
  '5) a guest gets the two published ones, safety before tips');
select pg_temp.check((select jsonb_array_length(a -> 'ids') = 2
    and a -> 'ids' @> to_jsonb((select id from ids where key = 'tips1'))
    and a -> 'ids' @> to_jsonb((select id from ids where key = 'safe1'))
    and a ->> 'lang' = 'ru' and (a ->> 'version') is not null from answer),
  '5) «ids» lists every published article; a version is given');
select pg_temp.check((select g ->> 'title' = 'Гроза в горах' and g ->> 'category' = 'safety' and g ->> 'lang' = 'ru'
    and g ->> 'reviewed_by' = 'Азамат, горный гид' and g -> 'body' = pg_temp.body('Текст: Гроза в горах')
    and (g ->> 'updated_at') is not null and (g ->> 'cover_url') is null
    and not (g ? 'title_ru') and not (g ? 'is_published')
  from answer, jsonb_array_elements(a -> 'guides') g where g ->> 'slug' = 'storm'),
  '5) an article: its texts in one language, no admin fields');

-- English: translated when it has a title and a body; the summary falls back.
select pg_temp.check((select g ->> 'title' = 'Water on a hike' and g ->> 'lang' = 'en'
    and g ->> 'summary' = 'Коротко о воде' and g -> 'body' = pg_temp.body('Text in English')
    and g ->> 'cover_url' like '%/site-media/guides/cover.jpg'
  from jsonb_array_elements(public.get_hike_guides('en', null) -> 'guides') g
  where g ->> 'id' = (select id::text from ids where key = 'tips1')),
  '5) en: the translated article in English, the empty summary in Russian');
select pg_temp.check((select g ->> 'title' = 'Гроза в горах' and g ->> 'lang' = 'ru'
  from jsonb_array_elements(public.get_hike_guides('en', null) -> 'guides') g where g ->> 'slug' = 'storm'),
  '5) en: an article without a translation is Russian and says so');
select pg_temp.check((select g ->> 'title' = 'Как пить воду в походе' and g ->> 'lang' = 'ru'
  from jsonb_array_elements(public.get_hike_guides('ky', null) -> 'guides') g
  where g ->> 'id' = (select id::text from ids where key = 'tips1')),
  '5) ky: no Kyrgyz text — Russian');
select pg_temp.check(public.get_hike_guides('de', null) ->> 'lang' = 'ru' and public.get_hike_guides() ->> 'lang' = 'ru',
  '5) an unknown language, or none, is Russian');

-- ---------- 6. p_since ----------
select pg_temp.check((select public.get_hike_guides('ru', (a ->> 'version')::timestamptz) -> 'guides' = '[]'::jsonb
    and jsonb_array_length(public.get_hike_guides('ru', (a ->> 'version')::timestamptz) -> 'ids') = 2
    and public.get_hike_guides('ru', (a ->> 'version')::timestamptz) ->> 'version' = a ->> 'version' from answer),
  '6) nothing changed since the version: no guides, the same ids and version');
select pg_temp.check((select pg_temp.slugs(public.get_hike_guides('ru', (select at from marks where key = 'safe1'))) <> ''
    and pg_temp.slugs(public.get_hike_guides('ru', (select at from marks where key = 'safe1'))) not like '%storm%'),
  '6) since the first article''s version: only what changed after it');

-- A change: only the changed article comes.
select pg_temp.act_as('ad000000-0000-0000-0000-0000000000a1');
select pg_temp.save((select id from ids where key = 'safe1'), 'Гроза в горах: что делать', 'safety',
  '{"slug": "storm", "reviewed_by": "Азамат, горный гид", "is_published": true}');
select pg_temp.act_as_anon();
select pg_temp.check((select pg_temp.slugs(public.get_hike_guides('ru', (a ->> 'version')::timestamptz)) = 'storm'
    and (public.get_hike_guides('ru', (a ->> 'version')::timestamptz) ->> 'version')::timestamptz > (a ->> 'version')::timestamptz
  from answer), '6) an edited article comes alone, with a newer version');

-- Hidden: it leaves «ids» and does not come as a guide.
select pg_temp.act_as('ad000000-0000-0000-0000-0000000000a1');
select pg_temp.check(not public.admin_publish_hike_guide((select id from ids where key = 'tips1'), false), '6) hidden by the switch');
select pg_temp.act_as_anon();
select pg_temp.check((select pg_temp.slugs(public.get_hike_guides('ru', (a ->> 'version')::timestamptz)) = 'storm'
    and public.get_hike_guides('ru', (a ->> 'version')::timestamptz) -> 'ids' = jsonb_build_array((select id from ids where key = 'safe1'))
  from answer), '6) a hidden article is gone from «ids» and is not sent');

-- Published again: it comes back as changed.
select pg_temp.act_as('ad000000-0000-0000-0000-0000000000a1');
select public.admin_publish_hike_guide((select id from ids where key = 'tips1'), true);
insert into ids select 'tips3', pg_temp.save(null, 'Солнце и очки', 'tips', '{"slug": "sun", "is_published": true}');
select pg_temp.act_as_anon();
select pg_temp.check((select jsonb_array_length(public.get_hike_guides('ru', (a ->> 'version')::timestamptz) -> 'guides') = 3
    and jsonb_array_length(public.get_hike_guides('ru', (a ->> 'version')::timestamptz) -> 'ids') = 3 from answer),
  '6) published again and a new one: both come');

-- The version has no microseconds: a client that keeps it as a date sends back the same moment.
select pg_temp.check((select bool_and(g.updated_at = date_trunc('milliseconds', g.updated_at)) from pg_temp.all_guides() g)
  and (select (a ->> 'version')::timestamptz = date_trunc('milliseconds', (a ->> 'version')::timestamptz) from answer),
  '6) versions are whole milliseconds');

-- ---------- 7. the order inside a category ----------
select pg_temp.act_as('ad000000-0000-0000-0000-0000000000a1');
select pg_temp.check_error(format($$select public.admin_reorder_hike_guides('tips', array[%L]::uuid[])$$,
  (select id from ids where key = 'tips1')), 'hike_guide_invalid_order', '7) not every article of the category');
select pg_temp.check_error(format($$select public.admin_reorder_hike_guides('tips', array[%L, %L, %L]::uuid[])$$,
  (select id from ids where key = 'tips1'), (select id from ids where key = 'tips2'), (select id from ids where key = 'safe1')),
  'hike_guide_invalid_order', '7) an article of another category');
insert into marks select 'tips2', (pg_temp.g('tips2')).updated_at;
select public.admin_reorder_hike_guides('tips', array[
  (select id from ids where key = 'tips3'), (select id from ids where key = 'tips2'), (select id from ids where key = 'tips1')]);
select pg_temp.check(pg_temp.cat('tips') = 'sun,' || (pg_temp.g('tips2')).slug || ',' || (pg_temp.g('tips1')).slug
  and (pg_temp.g('tips3')).sort_order = 1 and (pg_temp.g('tips2')).sort_order = 2 and (pg_temp.g('tips1')).sort_order = 3,
  '7) the new order, places 1–3');
select pg_temp.check((pg_temp.g('tips2')).updated_at = (select at from marks where key = 'tips2')
  and (pg_temp.g('tips3')).updated_at > (select at from marks where key = 'tips2'),
  '7) only the moved articles get a new version');
select pg_temp.check((select pg_temp.slugs(public.get_hike_guides('ru', null)) like 'storm,sun,%'),
  '7) the read follows the order: categories, then places');
select pg_temp.check(pg_temp.logged('hike_guide.reorder') = 1,
  '7) the reorder is in the log');

-- Moved to another category: the end of it.
select pg_temp.save((select id from ids where key = 'tips2'), 'Как пить воду в походе', 'gear');
select pg_temp.check((select g.category = 'gear' and g.sort_order = 2 from pg_temp.g('tips2') g),
  '7) an article moved to another category goes to its end');

-- ---------- 8. deleting ----------
select pg_temp.check(public.admin_delete_hike_guide((select id from ids where key = 'tips1'))
  = array[pg_temp.media('guides/cover.jpg')], '8) deleting returns the cover nobody else uses');
select pg_temp.check(public.admin_delete_hike_guide((select id from ids where key = 'tips2')) = '{}'::text[],
  '8) no cover: nothing to remove');
select pg_temp.check_error(format($$select public.admin_delete_hike_guide(%L)$$, (select id from ids where key = 'tips1')),
  'hike_guide_not_found', '8) deleted twice');
select pg_temp.act_as_anon();
select pg_temp.check((select public.get_hike_guides('ru', (a ->> 'version')::timestamptz) -> 'ids'
    = (select jsonb_agg(i order by i) from (values ((select id from ids where key = 'safe1')), ((select id from ids where key = 'tips3'))) v(i))
  from answer), '8) a deleted article is gone from «ids»');
select pg_temp.check((select (public.get_hike_guides('ru', '2100-01-01'::timestamptz) ->> 'version')::timestamptz = '2100-01-01'::timestamptz),
  '8) the version never goes back behind p_since');

-- ---------- 9. applied once more, the migration keeps the owner's work ----------
select pg_temp.act_as_system();
update public.hike_guides set title_ru = 'Как одеться в поход', is_published = true where slug = 'how-to-dress';
delete from public.hike_guides where slug = 'what-to-pack';
update public.site_flags set audience = 'all' where key = 'hike_guides';
insert into public.hike_guides (slug, category, sort_order, is_published, title_ru, summary_ru, body_ru)
select 'how-to-dress', 'clothing', 1, false, 'ЧЕРНОВИК', null, '[]'::jsonb on conflict (slug) do nothing;
insert into public.site_flags (key, is_on, audience) values ('hike_guides', false, 'off') on conflict (key) do nothing;
select pg_temp.check((select title_ru = 'Как одеться в поход' and is_published from public.hike_guides where slug = 'how-to-dress')
  and (select audience = 'all' from public.site_flags where key = 'hike_guides'),
  '9) the seed''s «on conflict do nothing» leaves an edited draft and an opened flag alone');

rollback;
