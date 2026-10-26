-- Tests for supabase/migrations/20261026140000_cc_partners.sql (docs/partners.md):
-- the partners row under the home hero and the partner pages.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_partners_test.sql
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

create function pg_temp.partner(_name text, _extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('name', _name, 'logo_url', '/demo/' || md5(_name) || '.png') || _extra
$$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('f9200000-0000-0000-0000-000000000001', 'partners-admin@test.kg', '{"name": "Админ"}', now()),
  ('f9200000-0000-0000-0000-000000000002', 'partners-user@test.kg', '{"name": "Турист"}', now());
update public.profiles set is_admin = true where id = 'f9200000-0000-0000-0000-000000000001';
select pg_temp.act_as_system();
delete from public.partners where true;

-- ---------- 1. rights ----------
select pg_temp.act_as_anon();
select pg_temp.check((select count(*) from public.partners) = 0, '1) nothing seeded');
select pg_temp.check_error(
  $q$insert into public.partners (slug, name, logo_url, sort_order) values ('x', 'X', '/x.png', 1)$q$,
  'permission denied', '1) a guest cannot write partners');
select pg_temp.act_as('f9200000-0000-0000-0000-000000000002');
select pg_temp.check_error(
  $q$select public.admin_save_partner(null, '{"name": "X", "logo_url": "/x.png"}')$q$,
  'admin_only', '1) a non-admin cannot save a partner');
select pg_temp.check_error(
  $q$select public.admin_reorder_partners(array[]::uuid[])$q$,
  'admin_only', '1) a non-admin cannot reorder');

-- ---------- 2. saving ----------
select pg_temp.act_as('f9200000-0000-0000-0000-000000000001');
select public.admin_save_partner(null, pg_temp.partner('  Кочкор Тревел  ', jsonb_build_object(
  'description_ru', '  Прокат снаряжения  ', 'description_en', '',
  'website_url', 'https://kochkor.kg', 'instagram_url', 'https://instagram.com/kochkor.travel',
  'telegram_url', 'https://t.me/kochkor_travel')));
select public.admin_save_partner(null, pg_temp.partner('Кочкор Тревел'));
select public.admin_save_partner(null, pg_temp.partner('Hidden', '{"is_active": false, "slug": "hidden"}'));

select pg_temp.check(
  (select name = 'Кочкор Тревел' and slug = 'kochkor-trevel' and description_ru = 'Прокат снаряжения'
     and description_en is null and sort_order = 1 and is_active
   from public.partners where website_url is not null),
  '2) trimmed, empty → null, slug from the name, first in the row');
select pg_temp.check(
  (select array_agg(slug order by sort_order) from public.partners)
    = array['kochkor-trevel', 'kochkor-trevel-2', 'hidden'],
  '2) a taken slug gets -2; new partners go to the end');
select pg_temp.check_error(
  $q$select public.admin_save_partner(null, pg_temp.partner('X', '{"slug": "hidden"}'))$q$,
  'partner_slug_taken', '2) a taken slug given by hand');
select pg_temp.check_error(
  $q$select public.admin_save_partner(null, pg_temp.partner('X', '{"slug": "Не латиница"}'))$q$,
  'partner_invalid_slug', '2) a bad slug');
select pg_temp.check_error(
  $q$select public.admin_save_partner(null, '{"name": "X"}')$q$,
  'partner_invalid_logo', '2) a logo is required');
select pg_temp.check_error(
  $q$select public.admin_save_partner(null, '{"name": " ", "logo_url": "/x.png"}')$q$,
  'partner_invalid_name', '2) a name is required');
select pg_temp.check_error(
  $q$select public.admin_save_partner(null, pg_temp.partner('X', '{"website_url": "javascript:alert(1)"}'))$q$,
  'partner_invalid_link', '2) the website must be http(s)');
select pg_temp.check_error(
  $q$select public.admin_save_partner(null, pg_temp.partner('X', '{"instagram_url": "https://evil.com/x"}'))$q$,
  'partner_invalid_link', '2) Instagram must be instagram.com');
select pg_temp.check_error(
  $q$select public.admin_save_partner(null, pg_temp.partner('X', '{"telegram_url": "https://t.me.evil.com/x"}'))$q$,
  'partner_invalid_link', '2) Telegram must be t.me');

-- Update keeps the place in the row, can clear links.
select public.admin_save_partner(
  (select id from public.partners where slug = 'kochkor-trevel'),
  pg_temp.partner('Kochkor Travel', '{"slug": "kochkor", "description_ky": "Жабдуулар"}'));
select pg_temp.check(
  (select name = 'Kochkor Travel' and slug = 'kochkor' and sort_order = 1 and website_url is null
     and description_ky = 'Жабдуулар' and description_ru is null
   from public.partners where sort_order = 1),
  '2) update: new name and slug, same place, cleared fields');

-- ---------- 3. reading ----------
select pg_temp.act_as_anon();
select pg_temp.check(
  (select array_agg(slug order by sort_order) from public.partners) = array['kochkor', 'kochkor-trevel-2'],
  '3) guests see the shown partners only');
select pg_temp.act_as('f9200000-0000-0000-0000-000000000002');
select pg_temp.check((select count(*) from public.partners) = 2, '3) users see the shown partners only');
select pg_temp.act_as('f9200000-0000-0000-0000-000000000001');
select pg_temp.check((select count(*) from public.partners) = 3, '3) admins see every partner');

-- ---------- 4. order and delete ----------
select public.admin_reorder_partners(
  (select array_agg(id order by sort_order desc) from public.partners));
select pg_temp.check(
  (select array_agg(slug order by sort_order) from public.partners)
    = array['hidden', 'kochkor-trevel-2', 'kochkor'],
  '4) reordered');
select pg_temp.check_error(
  $q$select public.admin_reorder_partners((select array_agg(id) from public.partners where slug <> 'hidden'))$q$,
  'partner_invalid_order', '4) the order must list every partner');
select pg_temp.check_error(
  $q$select public.admin_reorder_partners((select array_agg(id) || array[(select id from public.partners limit 1)] from public.partners))$q$,
  'partner_invalid_order', '4) each partner once');
select pg_temp.check(
  public.admin_delete_partner((select id from public.partners where slug = 'hidden')) like '/demo/%.png',
  '4) delete returns the logo URL');
select pg_temp.check((select count(*) from public.partners) = 2, '4) deleted');
select pg_temp.check_error(
  $q$select public.admin_delete_partner('f9200000-0000-0000-0000-0000000000ff')$q$,
  'partner_not_found', '4) deleting a missing partner');

select pg_temp.act_as_system();
select pg_temp.check(
  (select array_agg(action order by created_at, action) from public.admin_audit_log where entity = 'partner')
    @> array['partner.create', 'partner.update', 'partner.reorder', 'partner.delete'],
  '5) every change is in the admin log');

rollback;
