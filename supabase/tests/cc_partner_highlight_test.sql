-- Tests for supabase/migrations/20261101200000_cc_partner_highlight.sql: the
-- highlight of a partner in the row (docs/partners.md, «Выделение»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_partner_highlight_test.sql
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

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('fb000000-0000-0000-0000-000000000001', 'highlight-admin@test.kg', '{"name": "Админ"}', now());
update public.profiles set is_admin = true where id = 'fb000000-0000-0000-0000-000000000001';
insert into storage.objects (bucket_id, name, owner, metadata)
values ('site-media', 'partners/hl.webp', 'fb000000-0000-0000-0000-000000000001', '{"mimetype": "image/webp", "size": 40000}');

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated, anon;

select pg_temp.act_as('fb000000-0000-0000-0000-000000000001');
insert into ids select 'plain', public.admin_save_partner(null,
  jsonb_build_object('name', 'Обычный', 'logo_url', pg_temp.media('partners/hl.webp')));
select pg_temp.check((select highlight from public.partners where id = (select id from ids where name = 'plain')) = 'none',
  '1) a new partner without a highlight is plain');
insert into ids select 'gold', public.admin_save_partner(null,
  jsonb_build_object('name', 'Реклама', 'logo_url', pg_temp.media('partners/hl.webp'), 'highlight', 'gold'));
select pg_temp.check((select highlight from public.partners where id = (select id from ids where name = 'gold')) = 'gold',
  '2) «gold» is saved');
select public.admin_save_partner((select id from ids where name = 'gold'),
  jsonb_build_object('name', 'Реклама 2', 'logo_url', pg_temp.media('partners/hl.webp')));
select pg_temp.check((select highlight from public.partners where id = (select id from ids where name = 'gold')) = 'gold',
  '3) an update without the field keeps the highlight');
select public.admin_save_partner((select id from ids where name = 'gold'),
  jsonb_build_object('name', 'Реклама 2', 'logo_url', pg_temp.media('partners/hl.webp'), 'highlight', 'brand'));
select pg_temp.check((select highlight from public.partners where id = (select id from ids where name = 'gold')) = 'brand',
  '4) «brand» replaces it');
select pg_temp.check_error(
  $q$select public.admin_save_partner(null, jsonb_build_object('name', 'X', 'logo_url', pg_temp.media('partners/hl.webp'), 'highlight', 'purple'))$q$,
  'partner_invalid_highlight', '5) an unknown highlight is refused');
select pg_temp.check(
  exists (select 1 from public.admin_audit_log l
   where l.action = 'partner.update' and l.new_value ->> 'highlight' = 'brand' and l.old_value ->> 'highlight' = 'gold'),
  '6) the log keeps the highlight before and after');
select pg_temp.act_as_anon();
select pg_temp.check(
  (select highlight from public.partners where id = (select id from ids where name = 'gold')) = 'brand',
  '7) a guest reads the highlight with the partner');

rollback;
