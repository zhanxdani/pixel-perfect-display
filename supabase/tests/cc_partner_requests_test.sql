-- Tests for 20261112120000_cc_partner_requests.sql: requests to become a
-- partner (docs/partners.md, «Стать партнёром»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_partner_requests_test.sql
--
-- On a local database built like e2e/run.sh builds one, or a staging copy —
-- not production. One transaction, rolled back at the end. Each check prints
-- «PASS …»; the first failing check aborts.

begin;

-- ---------- helpers ----------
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

-- Runs _sql and requires it to fail with a message containing _expected.
create function pg_temp.check_error(_sql text, _expected text, _name text) returns void
language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    if position(lower(_expected) in lower(sqlerrm)) = 0 then
      raise exception 'FAIL: % — unexpected error: %', _name, sqlerrm;
    end if;
    raise notice 'PASS % (%)', _name, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % — no error, expected «%»', _name, _expected;
end $$;

-- …01 a company, …02 another person, …03 a moderator, …04 an admin, …05 blocked.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('9b000000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;

-- A valid request, with _patch on top.
create function pg_temp.req(_patch jsonb default '{}') returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'kind', 'placement', 'company', 'Nomad Yurt Stay', 'contact_name', 'Айгерим',
    'email', 'Hello@Nomad.KG', 'phone', '+996 700 123 456', 'website', 'nomad.kg',
    'message', 'Хотим разместить логотип в ленте партнёров.', 'consent', true, 'lang', 'ru') || _patch
$$;

-- A file path in a person's folder.
create function pg_temp.fp(_n integer, _file integer, _ext text default 'pdf') returns text
language sql immutable as $$
  select pg_temp.u(_n)::text || '/9b100000-0000-0000-0000-' || lpad(_file::text, 12, '0') || '.' || _ext
$$;

-- ---------- fixtures (as the migration owner) ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'pr-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 5) n;
update public.profiles set is_moderator = true where id = pg_temp.u(3);
update public.profiles set is_admin = true where id = pg_temp.u(4);
update public.profiles set status = 'blocked' where id = pg_temp.u(5);

-- Files «uploaded» to the bucket (what Storage records: the type and the size).
insert into storage.objects (bucket_id, name, owner, metadata) values
  ('partner-requests', pg_temp.fp(1, 1), pg_temp.u(1), '{"mimetype": "application/pdf", "size": 120000}'),
  ('partner-requests', pg_temp.fp(1, 2, 'png'), pg_temp.u(1), '{"mimetype": "image/png", "size": 50000}'),
  ('partner-requests', pg_temp.fp(1, 3, 'pdf'), pg_temp.u(1), '{"mimetype": "text/html", "size": 100}'),
  ('partner-requests', pg_temp.fp(1, 4, 'pdf'), pg_temp.u(1), '{"mimetype": "application/pdf", "size": 11000000}'),
  ('partner-requests', pg_temp.fp(1, 5, 'docx'), pg_temp.u(1),
    '{"mimetype": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "size": 9000}'),
  ('partner-requests', pg_temp.fp(2, 1), pg_temp.u(2), '{"mimetype": "application/pdf", "size": 1000}'),
  ('avatars', pg_temp.fp(1, 9), pg_temp.u(1), '{"mimetype": "application/pdf", "size": 1000}');

-- ---------- 0) rights: the table is closed, the functions are for signed-in people ----------
select pg_temp.check(
  not exists (
    select 1 from (values ('anon'), ('authenticated')) r(role),
      (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(priv)
    where has_table_privilege(r.role, 'public.partner_requests', p.priv)),
  '0) anon and authenticated have no rights on partner_requests');
select pg_temp.check(
  not exists (
    select 1 from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('submit_partner_request', 'my_partner_requests', 'staff_partner_requests',
                        'staff_partner_requests_new', 'staff_set_partner_request',
                        'partner_request_file_used', 'partner_request_raise', 'partner_request_file_type')
      and has_function_privilege('anon', p.oid, 'execute')),
  '0) a guest can call none of the functions');
select pg_temp.check(
  has_function_privilege('authenticated', 'public.submit_partner_request(jsonb)', 'execute')
  and has_function_privilege('authenticated', 'public.staff_partner_requests(text, integer, integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.partner_request_raise(text)', 'execute'),
  '0) signed-in people call the API, not the helpers');

select pg_temp.act_as_anon();
select pg_temp.check_error($$select public.submit_partner_request(pg_temp.req())$$,
  'permission denied', '0) a guest cannot send a request');

-- ---------- 1) sending ----------
select pg_temp.act_as(pg_temp.u(1));
create temp table first_id as select public.submit_partner_request(pg_temp.req(jsonb_build_object(
  'files', jsonb_build_array(
    jsonb_build_object('path', pg_temp.fp(1, 1), 'name', 'Презентация.pdf'),
    jsonb_build_object('path', pg_temp.fp(1, 2, 'png'), 'name', E'../../logo\u0007.png'))))) as id;
grant select on first_id to authenticated, anon;

select pg_temp.act_as_system();
select pg_temp.check(
  (select r.user_id = pg_temp.u(1) and r.status = 'new' and r.email = 'hello@nomad.kg'
     and r.website = 'https://nomad.kg' and r.phone = '+996 700 123 456' and r.lang = 'ru'
     and r.kind = 'placement' and r.staff_note is null
   from public.partner_requests r where r.id = (select id from first_id)),
  '1) the request is saved: new, email in lower case, the site gets https://');
select pg_temp.check(
  (select r.attachments = jsonb_build_array(
      jsonb_build_object('path', pg_temp.fp(1, 1), 'name', 'Презентация.pdf', 'size', 120000,
                         'type', 'application/pdf'),
      jsonb_build_object('path', pg_temp.fp(1, 2, 'png'), 'name', '....logo.png', 'size', 50000,
                         'type', 'image/png'))
   from public.partner_requests r where r.id = (select id from first_id)),
  '1) the files: their names (no slashes or control characters), sizes and types from Storage');

select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select jsonb_array_length(public.my_partner_requests()) = 1
     and public.my_partner_requests() -> 0 ->> 'status' = 'new'
     and (public.my_partner_requests() -> 0 ->> 'files')::int = 2
     and not (public.my_partner_requests() -> 0 ? 'staff_note')),
  '1) the sender sees their request and its status, not the staff note');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.my_partner_requests() = '[]'::jsonb, '1) …and nobody else does');

-- ---------- 2) what a request must have ----------
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error($$select public.submit_partner_request(null)$$,
  'partner_request_invalid_data', '2) no data');
select pg_temp.check_error($$select public.submit_partner_request(pg_temp.req('{"kind": "franchise"}'))$$,
  'partner_request_invalid_kind', '2) an unknown kind');
select pg_temp.check_error($$select public.submit_partner_request(pg_temp.req('{"company": "  "}'))$$,
  'partner_request_invalid_company', '2) no company');
select pg_temp.check_error(format('select public.submit_partner_request(pg_temp.req(%L))',
    jsonb_build_object('company', repeat('x', 121))),
  'partner_request_invalid_company', '2) a company name over 120 characters');
select pg_temp.check_error($$select public.submit_partner_request(pg_temp.req('{"contact_name": ""}'))$$,
  'partner_request_invalid_name', '2) no contact');
select pg_temp.check_error($$select public.submit_partner_request(pg_temp.req('{"email": "nomad.kg"}'))$$,
  'partner_request_invalid_email', '2) an email without @');
select pg_temp.check_error($$select public.submit_partner_request(pg_temp.req('{"phone": "call me"}'))$$,
  'partner_request_invalid_phone', '2) a phone with letters');
select pg_temp.check_error($$select public.submit_partner_request(pg_temp.req('{"phone": "123"}'))$$,
  'partner_request_invalid_phone', '2) a phone too short');
select pg_temp.check_error($$select public.submit_partner_request(pg_temp.req('{"website": "javascript:alert(1)"}'))$$,
  'partner_request_invalid_website', '2) a script instead of a site');
select pg_temp.check_error($$select public.submit_partner_request(pg_temp.req('{"website": "https://user@evil.kg"}'))$$,
  'partner_request_invalid_website', '2) a site with user@');
select pg_temp.check_error($$select public.submit_partner_request(pg_temp.req('{"message": "Привет"}'))$$,
  'partner_request_invalid_message', '2) a message under 10 characters');
select pg_temp.check_error(format('select public.submit_partner_request(pg_temp.req(%L))',
    jsonb_build_object('message', repeat('x', 4001))),
  'partner_request_invalid_message', '2) a message over 4000 characters');
select pg_temp.check_error($$select public.submit_partner_request(pg_temp.req('{"consent": false}'))$$,
  'partner_request_consent_required', '2) no consent');
select pg_temp.check_error($$select public.submit_partner_request(pg_temp.req() - 'consent')$$,
  'partner_request_consent_required', '2) no consent at all');

-- ---------- 3) files ----------
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error(format('select public.submit_partner_request(pg_temp.req(%L))',
    jsonb_build_object('files', jsonb_build_array(jsonb_build_object('path', pg_temp.fp(1, 1))))),
  'partner_request_invalid_file', '3) a file another request carries');
select pg_temp.check_error(format('select public.submit_partner_request(pg_temp.req(%L))',
    jsonb_build_object('files', jsonb_build_array(jsonb_build_object('path', pg_temp.fp(2, 1))))),
  'partner_request_invalid_file', '3) a file in someone else''s folder');
select pg_temp.check_error(format('select public.submit_partner_request(pg_temp.req(%L))',
    jsonb_build_object('files', jsonb_build_array(jsonb_build_object('path', pg_temp.fp(1, 7))))),
  'partner_request_invalid_file', '3) a file that was never uploaded');
select pg_temp.check_error(format('select public.submit_partner_request(pg_temp.req(%L))',
    jsonb_build_object('files', jsonb_build_array(jsonb_build_object('path', pg_temp.fp(1, 9))))),
  'partner_request_invalid_file', '3) a file of the same name in another bucket');
select pg_temp.check_error(format('select public.submit_partner_request(pg_temp.req(%L))',
    jsonb_build_object('files', jsonb_build_array(jsonb_build_object('path', pg_temp.fp(1, 3))))),
  'partner_request_invalid_file', '3) a .pdf Storage recorded as HTML');
select pg_temp.check_error(format('select public.submit_partner_request(pg_temp.req(%L))',
    jsonb_build_object('files', jsonb_build_array(jsonb_build_object('path', pg_temp.fp(1, 4))))),
  'partner_request_invalid_file', '3) a file over 10 MB');
select pg_temp.check_error(format('select public.submit_partner_request(pg_temp.req(%L))',
    jsonb_build_object('files', jsonb_build_array(jsonb_build_object('path', pg_temp.fp(1, 5, 'exe'))))),
  'partner_request_invalid_file', '3) an .exe');
select pg_temp.check_error(format('select public.submit_partner_request(pg_temp.req(%L))',
    jsonb_build_object('files', jsonb_build_array(
      jsonb_build_object('path', pg_temp.fp(1, 5, 'docx')),
      jsonb_build_object('path', pg_temp.fp(1, 5, 'docx'))))),
  'partner_request_invalid_file', '3) the same file twice');
select pg_temp.check_error(format('select public.submit_partner_request(pg_temp.req(%L))',
    jsonb_build_object('files', (select jsonb_agg(jsonb_build_object('path', pg_temp.fp(1, n)))
                                 from generate_series(10, 15) n))),
  'partner_request_too_many_files', '3) six files');
select pg_temp.check_error($$select public.submit_partner_request(pg_temp.req('{"files": "x"}'))$$,
  'partner_request_invalid_file', '3) files that are not a list');

-- ---------- 4) the daily limit and blocked accounts ----------
select pg_temp.act_as(pg_temp.u(1));
select public.submit_partner_request(pg_temp.req(jsonb_build_object('kind', 'ad',
  'files', jsonb_build_array(jsonb_build_object('path', pg_temp.fp(1, 5, 'docx'), 'name', 'Прайс.docx')))));
select public.submit_partner_request(pg_temp.req('{"kind": "tours", "website": ""}'));
select pg_temp.check(jsonb_array_length(public.my_partner_requests()) = 3, '4) three requests a day');
select pg_temp.check_error($$select public.submit_partner_request(pg_temp.req())$$,
  'partner_request_rate_limited', '4) the fourth one waits until tomorrow');
select pg_temp.act_as_system();
update public.partner_requests set created_at = now() - interval '25 hours' where id = (select id from first_id);
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.submit_partner_request(pg_temp.req('{"kind": "other", "website": "сайт.кг/о-нас"}')) is not null,
  '4) a day later there is room again');
select pg_temp.act_as_system();
select pg_temp.check(
  exists (select 1 from public.partner_requests where kind = 'other' and website = 'https://сайт.кг/о-нас'),
  '4) a Cyrillic domain is a site too');
select pg_temp.act_as(pg_temp.u(1));

select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check_error($$select public.submit_partner_request(pg_temp.req())$$,
  'account_blocked', '4) a blocked account cannot send');

-- ---------- 5) staff: admins and moderators ----------
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error($$select public.staff_partner_requests()$$, 'moderator_only',
  '5) a regular user cannot read the requests');
select pg_temp.check_error($$select public.staff_partner_requests_new()$$, 'moderator_only',
  '5) …nor count them');
select pg_temp.check_error(format('select public.staff_set_partner_request(%L, %L)', (select id from first_id), 'spam'),
  'moderator_only', '5) …nor change them');

select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(public.staff_partner_requests_new() = 4, '5) the moderator''s badge: 4 new requests');
select pg_temp.check(
  (select (s -> 'counts' ->> 'new')::int = 4 and (s -> 'counts' ->> 'all')::int = 4
     and jsonb_array_length(s -> 'items') = 4
     and s -> 'items' -> 3 ->> 'id' = (select id::text from first_id)
     and s -> 'items' -> 3 ->> 'sender_name' = 'Человек 1'
     and s -> 'items' -> 3 ->> 'email' = 'hello@nomad.kg'
     and jsonb_array_length(s -> 'items' -> 3 -> 'attachments') = 2
   from (select public.staff_partner_requests() as s) x),
  '5) the moderator reads every request, oldest last, with the sender and the files');
select pg_temp.check(jsonb_array_length(public.staff_partner_requests('accepted') -> 'items') = 0,
  '5) a status filter');
select pg_temp.check_error($$select public.staff_partner_requests('lost')$$,
  'partner_request_invalid_status', '5) an unknown filter');

select public.staff_set_partner_request((select id from first_id), 'in_progress', '  Позвонить в пятницу  ');
select pg_temp.act_as_system();
select pg_temp.check(
  (select r.status = 'in_progress' and r.staff_note = 'Позвонить в пятницу'
     and r.handled_by = pg_temp.u(3) and r.handled_at is not null
   from public.partner_requests r where r.id = (select id from first_id)),
  '5) the moderator takes it into work with a note');
select pg_temp.check(
  (select count(*) = 1 from public.admin_audit_log l
   where l.action = 'partner_request.update' and l.entity_id = (select id from first_id)
     and l.admin_id = pg_temp.u(3)
     and l.old_value ->> 'status' = 'new' and l.new_value ->> 'status' = 'in_progress'
     and l.new_value ->> 'staff_note' = 'Позвонить в пятницу'
     and l.new_value ->> 'company' = 'Nomad Yurt Stay'),
  '5) the journal keeps the status and the note');

select pg_temp.act_as(pg_temp.u(3));
select public.staff_set_partner_request((select id from first_id), 'in_progress', 'Позвонить в пятницу');
select pg_temp.act_as_system();
select pg_temp.check(
  (select count(*) = 1 from public.admin_audit_log l
   where l.action = 'partner_request.update' and l.entity_id = (select id from first_id)),
  '5) saving the same again writes nothing');

select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(public.staff_partner_requests_new() = 3, '5) the admin''s badge: 3 new');
select public.staff_set_partner_request((select id from first_id), 'spam', null);
select pg_temp.check(
  (select (s -> 'counts' ->> 'spam')::int = 1 and s -> 'items' -> 0 ->> 'staff_note' is null
     and s -> 'items' -> 0 ->> 'handled_by_name' = 'Человек 4'
   from (select public.staff_partner_requests('spam') as s) x),
  '5) the admin marks it spam; an empty note clears it');
select pg_temp.check_error(format('select public.staff_set_partner_request(%L, %L)', (select id from first_id), 'done'),
  'partner_request_invalid_status', '5) an unknown status');
select pg_temp.check_error(format('select public.staff_set_partner_request(%L, %L, %L)',
    (select id from first_id), 'accepted', repeat('x', 2001)),
  'partner_request_note_too_long', '5) a note over 2000 characters');
select pg_temp.check_error(format('select public.staff_set_partner_request(%L, %L)', gen_random_uuid(), 'accepted'),
  'partner_request_not_found', '5) a request that does not exist');

select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select bool_or(x ->> 'status' = 'declined') and not bool_or(x ->> 'status' = 'spam')
   from jsonb_array_elements(public.my_partner_requests()) x),
  '5) the sender sees «declined», never «spam»');

select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check_error($$select public.staff_partner_requests()$$, 'moderator_only',
  '5) a blocked account is not staff');

-- ---------- 6) storage: the private partner-requests bucket ----------
select pg_temp.act_as(pg_temp.u(2));
insert into storage.objects (bucket_id, name, owner, metadata)
values ('partner-requests', pg_temp.fp(2, 2), pg_temp.u(2), null);
select pg_temp.check(true, '6) a person uploads a PDF to their own folder');
insert into storage.objects (bucket_id, name, owner, metadata)
values ('partner-requests', pg_temp.fp(2, 3, 'pptx'), pg_temp.u(2),
  '{"mimetype": "application/vnd.openxmlformats-officedocument.presentationml.presentation"}');
select pg_temp.check(true, '6) …and a PPTX with its type');
select pg_temp.check_error(format(
    'insert into storage.objects (bucket_id, name, owner) values (%L, %L, %L)',
    'partner-requests', pg_temp.fp(1, 20), pg_temp.u(2)),
  'row-level security', '6) not into someone else''s folder');
select pg_temp.check_error(format(
    'insert into storage.objects (bucket_id, name, owner) values (%L, %L, %L)',
    'partner-requests', pg_temp.fp(2, 21, 'html'), pg_temp.u(2)),
  'row-level security', '6) not an HTML page');
select pg_temp.check_error(format(
    'insert into storage.objects (bucket_id, name, owner, metadata) values (%L, %L, %L, %L)',
    'partner-requests', pg_temp.fp(2, 22), pg_temp.u(2), '{"mimetype": "text/html"}'),
  'row-level security', '6) not a .pdf that is really HTML');
select pg_temp.check(
  (select count(*) = 0 from storage.objects
   where bucket_id = 'partner-requests' and name like pg_temp.u(1)::text || '/%'),
  '6) a person does not see someone else''s files');
select pg_temp.check(
  (select count(*) = 3 from storage.objects
   where bucket_id = 'partner-requests' and name like pg_temp.u(2)::text || '/%'),
  '6) …but sees their own');

select pg_temp.act_as_anon();
select pg_temp.check(
  (select count(*) = 0 from storage.objects where bucket_id = 'partner-requests'),
  '6) a guest sees no files');
select pg_temp.check_error(format(
    'insert into storage.objects (bucket_id, name) values (%L, %L)', 'partner-requests', 'guest/x.pdf'),
  'row-level security', '6) a guest uploads nothing');

select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select count(*) >= 7 from storage.objects where bucket_id = 'partner-requests'),
  '6) a moderator sees the files (to open them by a signed link)');

select pg_temp.act_as(pg_temp.u(1));
delete from storage.objects where bucket_id = 'partner-requests' and name = pg_temp.fp(1, 1);
select pg_temp.act_as_system();
select pg_temp.check(
  exists (select 1 from storage.objects where bucket_id = 'partner-requests' and name = pg_temp.fp(1, 1)),
  '6) a file a request carries is not deleted by its owner');
select pg_temp.act_as(pg_temp.u(1));
delete from storage.objects where bucket_id = 'partner-requests' and name = pg_temp.fp(1, 3);
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from storage.objects where bucket_id = 'partner-requests' and name = pg_temp.fp(1, 3)),
  '6) a file no request uses is (removed from the form before sending)');
select pg_temp.act_as(pg_temp.u(2));
delete from storage.objects where bucket_id = 'partner-requests' and name = pg_temp.fp(1, 2, 'png');
select pg_temp.act_as_system();
select pg_temp.check(
  exists (select 1 from storage.objects where bucket_id = 'partner-requests' and name = pg_temp.fp(1, 2, 'png')),
  '6) nobody deletes someone else''s file');

-- ---------- 7) a deleted account takes its requests with it (health audit HA-0122) ----------
-- Another person's request, and a note of the team on both.
select pg_temp.act_as(pg_temp.u(2));
create temp table other_id on commit drop as
  select public.submit_partner_request(pg_temp.req(jsonb_build_object(
    'company', 'Ош Тур', 'files', jsonb_build_array(jsonb_build_object('path', pg_temp.fp(2, 1), 'name', 'osh.pdf'))))) as id;
select pg_temp.act_as_system();
grant select on other_id to authenticated;
select pg_temp.act_as(pg_temp.u(4));
select public.staff_set_partner_request((select id from first_id), 'accepted', 'Айгерим, звонить после шести');
select public.staff_set_partner_request((select id from other_id), 'accepted', 'Договор в пятницу');
select pg_temp.act_as_system();
create temp table log_before on commit drop as
  select count(*) as n from public.admin_audit_log l where l.entity_id = (select id from first_id);

-- The team deletes the account: a row of auth.users (docs/account-deletion.md).
delete from public.storage_purge;
delete from auth.users where id = pg_temp.u(1);
select pg_temp.check(
  not exists (select 1 from public.partner_requests where user_id is null or company = 'Nomad Yurt Stay'),
  '7) the requests go with the sender''s account');
select pg_temp.check(
  (select array_agg(path order by path) from public.storage_purge where bucket = 'partner-requests')
    = array[pg_temp.fp(1, 1), pg_temp.fp(1, 2, 'png'), pg_temp.fp(1, 4), pg_temp.fp(1, 5, 'docx')],
  '7) …and every file of their folder waits to be deleted, sent or not');
select pg_temp.check(
  (select count(*) = (select n from log_before)
     and bool_and(not (l.old_value ?| array['company', 'staff_note']) and not (l.new_value ?| array['company', 'staff_note']))
     and bool_or(l.new_value ->> 'status' = 'accepted')
   from public.admin_audit_log l where l.entity_id = (select id from first_id)),
  '7) the journal keeps who changed the status, without the company and the note');
select pg_temp.check(
  (select r.company = 'Ош Тур' and r.staff_note = 'Договор в пятницу' and jsonb_array_length(r.attachments) = 1
   from public.partner_requests r where r.id = (select id from other_id))
  and (select bool_and(l.new_value ->> 'company' = 'Ош Тур') from public.admin_audit_log l
       where l.entity_id = (select id from other_id)),
  '7) another person''s request, its file and its journal stay');

-- A request the team deletes by hand, when its sender asks for it alone.
select pg_temp.act_as(pg_temp.u(2));
create temp table hand_id on commit drop as
  select public.submit_partner_request(pg_temp.req('{"company": "Лишняя компания"}')) as id;
select pg_temp.act_as_system();
grant select on hand_id to authenticated;
select pg_temp.act_as(pg_temp.u(4));
select public.staff_set_partner_request((select id from hand_id), 'declined', 'Просит удалить');
select pg_temp.act_as_system();
delete from public.partner_requests where id = (select id from hand_id);
select pg_temp.check(
  (select count(*) = 1 and not bool_or(l.new_value ?| array['company', 'staff_note'] or l.old_value ?| array['company', 'staff_note'])
   from public.admin_audit_log l where l.entity_id = (select id from hand_id)),
  '7) …and the journal forgets a request deleted by hand');

-- The person deletes it themselves.
select pg_temp.act_as(pg_temp.u(2));
select public.delete_own_account();
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from public.partner_requests where id = (select id from other_id))
  and exists (select 1 from public.storage_purge where bucket = 'partner-requests' and path = pg_temp.fp(2, 1)),
  '7) …the same when the person deletes the account');

-- Accounts deleted before the migration: it erases what they left.
insert into public.partner_requests (user_id, kind, company, contact_name, email, message, attachments)
values (null, 'other', 'Ушедшая компания', 'Асан', 'asan@test.kg', 'Хотим сотрудничать с вами.',
  jsonb_build_array(jsonb_build_object('path', pg_temp.fp(9, 1), 'name', 'a.pdf')));
insert into storage.objects (bucket_id, name) values ('partner-requests', pg_temp.fp(9, 1));
insert into public.admin_audit_log (admin_id, action, entity, entity_id, old_value, new_value)
select pg_temp.u(4), 'partner_request.update', 'partner_request', r.id,
  '{"company": "Ушедшая компания", "status": "new"}', '{"company": "Ушедшая компания", "status": "spam"}'
from public.partner_requests r where r.company = 'Ушедшая компания';
-- …and the journal of a request deleted by hand before.
insert into public.admin_audit_log (admin_id, action, entity, entity_id, old_value, new_value)
values (pg_temp.u(4), 'partner_request.update', 'partner_request', gen_random_uuid(),
  '{"status": "new"}', '{"company": "Стёртая компания", "staff_note": "Звонить Асану", "status": "spam"}');
\ir ../migrations/20270102120000_cc_health_small.sql
select pg_temp.check(
  not exists (select 1 from public.partner_requests where user_id is null)
  and exists (select 1 from public.storage_purge where bucket = 'partner-requests' and path = pg_temp.fp(9, 1))
  and not exists (select 1 from public.admin_audit_log l where l.entity = 'partner_request' and l.new_value ->> 'company' in ('Ушедшая компания', 'Стёртая компания')),
  '7) requests left by accounts deleted before go too, and the journal of those already gone');

rollback;
