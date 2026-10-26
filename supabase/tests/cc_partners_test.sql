-- Tests for the partners under the home hero:
-- supabase/migrations/20261026140000_cc_partners.sql (docs/partners.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_partners_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

-- Like Lovable Cloud: with pg-safeupdate a DELETE / UPDATE without WHERE
-- fails. Used when it is installed.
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

-- A public URL of a file in site-media, like the Storage API gives.
create function pg_temp.media(_path text) returns text language sql immutable as $$
  select 'https://example.supabase.co/storage/v1/object/public/site-media/' || _path
$$;
-- A file the admin uploaded (what Storage records).
create function pg_temp.upload(_path text, _mime text default 'image/webp', _size bigint default 40000)
returns void language sql as $$
  insert into storage.objects (bucket_id, name, owner, metadata)
  values ('site-media', _path, 'fa000000-0000-0000-0000-000000000001',
    jsonb_build_object('mimetype', _mime, 'size', _size))
$$;
-- admin_save_partner with a name and an uploaded logo, plus extra fields.
create function pg_temp.save(_id uuid, _name text, _logo text, _extra jsonb default '{}') returns uuid
language sql as $$
  select public.admin_save_partner(_id,
    jsonb_build_object('name', _name, 'logo_url', pg_temp.media(_logo)) || _extra)
$$;
create function pg_temp.slug_of(_id uuid) returns text language sql as $$
  select slug from public.partners where id = _id
$$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('fa000000-0000-0000-0000-000000000001', 'partners-admin@test.kg', '{"name": "Админ"}', now()),
  ('fa000000-0000-0000-0000-000000000002', 'partners-user@test.kg', '{"name": "Турист"}', now());
update public.profiles set is_admin = true where id = 'fa000000-0000-0000-0000-000000000001';
select pg_temp.upload('partners/logo-1.webp');
select pg_temp.upload('partners/logo-2.png', 'image/png');
select pg_temp.upload('partners/logo-3.webp');
select pg_temp.upload('partners/huge.webp', 'image/webp', 11 * 1024 * 1024);
select pg_temp.upload('partners/notes.pdf', 'application/pdf');
select pg_temp.upload('hero/photo.webp');

-- ---------- 1. rights ----------
select pg_temp.act_as_anon();
select pg_temp.check_error(
  $q$insert into public.partners (slug, name, logo_url) values ('x', 'X', '/x.png')$q$,
  'permission denied', '1) a guest cannot write partners');
select pg_temp.check_error(
  $q$select public.admin_save_partner(null, '{"name": "X"}')$q$,
  'permission denied', '1) a guest cannot call admin_save_partner');

select pg_temp.act_as('fa000000-0000-0000-0000-000000000002');
select pg_temp.check_error(
  $q$select pg_temp.save(null, 'X', 'partners/logo-1.webp')$q$,
  'admin_only', '1) a non-admin cannot save a partner');
select pg_temp.check_error(
  $q$select public.admin_delete_partner('fa100000-0000-0000-0000-000000000001')$q$,
  'admin_only', '1) a non-admin cannot delete a partner');
select pg_temp.check_error(
  $q$select public.admin_reorder_partners('{}')$q$,
  'admin_only', '1) a non-admin cannot reorder partners');
select pg_temp.check_error(
  $q$update public.partners set name = 'x' where id is not null$q$,
  'permission denied', '1) a signed-in user cannot update partners directly');

-- ---------- 2. creating ----------
select pg_temp.act_as('fa000000-0000-0000-0000-000000000001');
create temp table ids (n integer primary key, id uuid);
grant all on ids to authenticated, anon;
insert into ids values (1, pg_temp.save(null, '  Ала-Тоо Трек  ', 'partners/logo-1.webp', jsonb_build_object(
  'description_ru', '  Походы в горы  ', 'description_en', '', 'description_ky', 'Тоого жүрүштөр',
  'website_url', 'https://alatoo.kg/about?ref=tourricon', 'instagram_url', 'https://instagram.com/alatoo.trek',
  'telegram_url', 'https://t.me/alatoo_trek', 'slug', '')));
insert into ids values (2, pg_temp.save(null, 'Ала-Тоо Трек', 'partners/logo-2.png', '{"is_active": false}'));
insert into ids values (3, pg_temp.save(null, 'Ала Тоо трек!', 'partners/logo-3.webp', '{"slug": "  "}'));
insert into ids values (4, pg_temp.save(null, 'Свой адрес', 'partners/logo-3.webp', '{"slug": "Kyrgyz-Travel"}'));

select pg_temp.check(
  (select name = 'Ала-Тоо Трек' and slug = 'ala-too-trek' and description_ru = 'Походы в горы'
     and description_en is null and description_ky = 'Тоого жүрүштөр'
     and website_url = 'https://alatoo.kg/about?ref=tourricon' and instagram_url = 'https://instagram.com/alatoo.trek'
     and telegram_url = 'https://t.me/alatoo_trek' and is_active
   from public.partners where id = (select id from ids where n = 1)),
  '2) fields trimmed, empty → null, shown by default');
select pg_temp.check(
  pg_temp.slug_of((select id from ids where n = 2)) = 'ala-too-trek-2'
  and pg_temp.slug_of((select id from ids where n = 3)) = 'ala-too-trek-3',
  '2) an empty slug comes from the name, -2, -3 when taken');
select pg_temp.check(
  pg_temp.slug_of((select id from ids where n = 4)) = 'kyrgyz-travel',
  '2) a given slug is kept (lowercase)');
select pg_temp.check(
  (select array_agg(i.n order by p.sort_order) from ids i join public.partners p on p.id = i.id) = array[1, 2, 3, 4]
  and (select sort_order from public.partners where id = (select id from ids where n = 4))
      = (select max(sort_order) from public.partners),
  '2) a new partner goes to the end of the row');

-- ---------- 3. reading ----------
select pg_temp.act_as_anon();
select pg_temp.check(
  exists (select 1 from public.partners where id = (select id from ids where n = 1))
  and not exists (select 1 from public.partners where id = (select id from ids where n = 2)),
  '3) a guest sees the shown partners only (no is_admin() call)');
select pg_temp.act_as('fa000000-0000-0000-0000-000000000002');
select pg_temp.check(
  not exists (select 1 from public.partners where id = (select id from ids where n = 2)),
  '3) a signed-in user sees the shown partners only');
select pg_temp.act_as('fa000000-0000-0000-0000-000000000001');
select pg_temp.check(
  exists (select 1 from public.partners where id = (select id from ids where n = 2)),
  '3) an admin also sees the hidden ones');

-- ---------- 4. validation ----------
select pg_temp.act_as('fa000000-0000-0000-0000-000000000001');
select pg_temp.check_error($q$select public.admin_save_partner(null, '[]')$q$,
  'partner_invalid_data', '4) data must be an object');
select pg_temp.check_error($q$select pg_temp.save(null, '   ', 'partners/logo-1.webp')$q$,
  'partner_invalid_name', '4) a name is required');
select pg_temp.check_error($q$select pg_temp.save(null, repeat('я', 81), 'partners/logo-1.webp')$q$,
  'partner_invalid_name', '4) a name up to 80 characters');
select pg_temp.check_error($q$select public.admin_save_partner(null, '{"name": "X"}')$q$,
  'partner_logo_required', '4) a logo is required');
select pg_temp.check_error($q$select pg_temp.save(null, 'X', 'hero/photo.webp')$q$,
  'site_media_invalid_file', '4) the logo must be in site-media/partners/');
select pg_temp.check_error($q$select public.admin_save_partner(null, '{"name": "X", "logo_url": "https://evil.example/partners/x.png"}')$q$,
  'site_media_invalid_file', '4) the logo must be a site-media file');
select pg_temp.check_error($q$select pg_temp.save(null, 'X', 'partners/never-uploaded.webp')$q$,
  'site_media_invalid_file', '4) the logo must be uploaded');
select pg_temp.check_error($q$select pg_temp.save(null, 'X', 'partners/notes.pdf')$q$,
  'site_media_invalid_type', '4) the logo is a JPG, PNG or WebP');
select pg_temp.check_error($q$select pg_temp.save(null, 'X', 'partners/huge.webp')$q$,
  'site_media_too_large', '4) the logo is not too large');
select pg_temp.check_error(
  $q$select pg_temp.save(null, 'X', 'partners/logo-1.webp', jsonb_build_object('description_ky', repeat('ы', 3001)))$q$,
  'partner_text_too_long', '4) descriptions up to 3000 characters');
select pg_temp.check_error(
  $q$select pg_temp.save(null, 'X', 'partners/logo-1.webp', '{"website_url": "javascript:alert(1)"}')$q$,
  'partner_invalid_website', '4) website: no javascript:');
select pg_temp.check_error(
  $q$select pg_temp.save(null, 'X', 'partners/logo-1.webp', '{"website_url": "https://user@evil.example"}')$q$,
  'partner_invalid_website', '4) website: no user@ part');
select pg_temp.check_error(
  $q$select pg_temp.save(null, 'X', 'partners/logo-1.webp', '{"website_url": "alatoo.kg"}')$q$,
  'partner_invalid_website', '4) website: http(s):// only');
select pg_temp.check_error(
  $q$select pg_temp.save(null, 'X', 'partners/logo-1.webp', '{"instagram_url": "https://instagram.com.evil.example/x"}')$q$,
  'partner_invalid_instagram', '4) Instagram: instagram.com only');
select pg_temp.check_error(
  $q$select pg_temp.save(null, 'X', 'partners/logo-1.webp', '{"instagram_url": "https://instagram.com/a/b"}')$q$,
  'partner_invalid_instagram', '4) Instagram: a handle, not a path');
select pg_temp.check_error(
  $q$select pg_temp.save(null, 'X', 'partners/logo-1.webp', '{"telegram_url": "http://t.me/tourricon"}')$q$,
  'partner_invalid_telegram', '4) Telegram: https only');
select pg_temp.check_error(
  $q$select pg_temp.save(null, 'X', 'partners/logo-1.webp', '{"telegram_url": "https://telegram.me/tourricon"}')$q$,
  'partner_invalid_telegram', '4) Telegram: t.me only');
select pg_temp.check_error(
  $q$select pg_temp.save(null, 'X', 'partners/logo-1.webp', '{"slug": "-bad"}')$q$,
  'partner_invalid_slug', '4) slug: latin, digits, dash, not starting with a dash');
select pg_temp.check_error(
  $q$select pg_temp.save(null, 'X', 'partners/logo-1.webp', '{"slug": "kyrgyz-travel"}')$q$,
  'partner_slug_taken', '4) slug: unique');
select pg_temp.check_error(
  $q$select pg_temp.save('fa100000-0000-0000-0000-00000000dead', 'X', 'partners/logo-1.webp')$q$,
  'partner_not_found', '4) unknown partner');
select pg_temp.check(
  (select count(*) from public.partners where id in (select id from ids)) = 4,
  '4) failed saves change nothing');

-- The table refuses bad links even without the functions.
select pg_temp.act_as_system();
select pg_temp.check_error(
  $q$insert into public.partners (slug, name, logo_url, website_url) values ('t', 'T', '/t.png', 'javascript:alert(1)')$q$,
  'new row for relation "partners" violates check constraint "partners_website_check"',
  '4) the table checks links too');

-- ---------- 5. updating ----------
select pg_temp.act_as('fa000000-0000-0000-0000-000000000001');
-- The logo file of partner 4 disappears from Storage: saving it unchanged still works.
select pg_temp.act_as_system();
delete from storage.objects where bucket_id = 'site-media' and name = 'partners/logo-3.webp';
select pg_temp.act_as('fa000000-0000-0000-0000-000000000001');
select pg_temp.save((select id from ids where n = 4), 'Kyrgyz Travel', 'partners/logo-3.webp',
  '{"slug": "kyrgyz-travel", "is_active": false}');
select pg_temp.check(
  (select name = 'Kyrgyz Travel' and slug = 'kyrgyz-travel' and not is_active and updated_at >= created_at
   from public.partners where id = (select id from ids where n = 4)),
  '5) an update keeps its own slug and an unchanged logo');
-- Emptying the slug builds it again from the new name.
select pg_temp.save((select id from ids where n = 4), 'Kyrgyz Travel', 'partners/logo-3.webp', '{"slug": ""}');
select pg_temp.check(pg_temp.slug_of((select id from ids where n = 4)) = 'kyrgyz-travel',
  '5) an empty slug on update: from the name, its own slug is not «taken»');
select pg_temp.check_error(
  $q$select pg_temp.save((select id from ids where n = 4), 'Kyrgyz Travel', 'partners/gone.webp')$q$,
  'site_media_invalid_file', '5) a new logo must be uploaded');

-- ---------- 6. order ----------
select pg_temp.act_as('fa000000-0000-0000-0000-000000000001');
select public.admin_reorder_partners(array(
  select id from public.partners order by sort_order desc, name desc));
select pg_temp.check(
  (select array_agg(i.n order by p.sort_order) from ids i join public.partners p on p.id = i.id) = array[4, 3, 2, 1],
  '6) the new order');
select pg_temp.check_error(
  $q$select public.admin_reorder_partners(array(select id from public.partners where id <> (select id from ids where n = 1)))$q$,
  'partner_invalid_order', '6) every partner must be in the list');
select pg_temp.check_error(
  $q$select public.admin_reorder_partners(array(select id from public.partners) || (select id from ids where n = 1))$q$,
  'partner_invalid_order', '6) each partner once');
select pg_temp.check_error(
  $q$select public.admin_reorder_partners(array(select id from public.partners where id <> (select id from ids where n = 1))
       || 'fa100000-0000-0000-0000-00000000dead'::uuid)$q$,
  'partner_invalid_order', '6) unknown ids are refused');
select pg_temp.check_error(
  $q$select public.admin_reorder_partners(null)$q$,
  'partner_invalid_order', '6) null is refused');

-- ---------- 7. deleting ----------
select pg_temp.act_as('fa000000-0000-0000-0000-000000000001');
-- Partner 3 and 4 share logo-3: deleting 4 keeps the file (null), deleting 3 returns it.
select pg_temp.check(
  public.admin_delete_partner((select id from ids where n = 4)) is null,
  '7) a logo another partner shows is not returned');
select pg_temp.check(
  public.admin_delete_partner((select id from ids where n = 3)) = pg_temp.media('partners/logo-3.webp'),
  '7) delete returns the logo URL to remove');
select pg_temp.check(
  not exists (select 1 from public.partners where id in (select id from ids where n in (3, 4))),
  '7) the partners are gone');
select pg_temp.check_error(
  $q$select public.admin_delete_partner((select id from ids where n = 3))$q$,
  'partner_not_found', '7) deleting twice');

-- ---------- 8. admin log ----------
select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) from public.admin_audit_log where action = 'partner.create' and entity = 'partner'
     and entity_id in (select id from ids) and old_value is null and new_value ->> 'name' is not null) = 4,
  '8) partner.create with the new row');
select pg_temp.check(
  exists (select 1 from public.admin_audit_log where action = 'partner.update' and entity_id = (select id from ids where n = 4)
          and old_value ->> 'name' = 'Свой адрес' and new_value ->> 'name' = 'Kyrgyz Travel'),
  '8) partner.update with the old and new row');
select pg_temp.check(
  exists (select 1 from public.admin_audit_log where action = 'partner.reorder' and entity = 'partner' and entity_id is null
          and jsonb_typeof(old_value -> 'order') = 'array' and jsonb_typeof(new_value -> 'order') = 'array'),
  '8) partner.reorder with the old and new order of names');
select pg_temp.check(
  (select count(*) from public.admin_audit_log where action = 'partner.delete'
     and entity_id in (select id from ids where n in (3, 4)) and new_value is null) = 2,
  '8) partner.delete with the deleted row');
select pg_temp.check(
  (select count(*) from public.admin_audit_log where action like 'partner.%'
     and admin_id is distinct from 'fa000000-0000-0000-0000-000000000001') = 0,
  '8) every entry names the admin');

rollback;
