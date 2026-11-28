-- Tests for the open form «Стать продавцом» —
-- supabase/migrations/20261127130000_cc_shop_applications_open.sql
-- (docs/shop.md, «Как магазин появляется»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_shop_applications_open_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

-- The later word on the address of a new shop and on the count of uploads
-- (health audit HA-0030, HA-0031); applying it twice changes nothing.
\ir ../migrations/20261128200000_cc_shop_application_fixes.sql
\ir ../migrations/20261128200000_cc_shop_application_fixes.sql


create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if not coalesce(_ok, false) then
    raise exception 'FAIL %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.act_as(_uid uuid, _role text default 'authenticated') returns void language plpgsql as $$
begin
  perform set_config('role', _role, true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', _role)::text end, true);
end $$;

create function pg_temp.owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- Runs a statement and tells whether it failed with this code at the start of the message.
create function pg_temp.fails(_sql text, _code text) returns boolean language plpgsql as $$
begin
  execute _sql;
  return false;
exception when others then
  return sqlerrm like _code || ':%' or sqlstate = _code;
end $$;

-- Runs a statement and tells whether it went through.
create function pg_temp.ok(_sql text) returns boolean language plpgsql as $$
begin
  execute _sql;
  return true;
exception when others then
  raise notice 'not ok: %', sqlerrm;
  return false;
end $$;

create function pg_temp.error_of(_sql text) returns text language plpgsql as $$
begin
  execute _sql;
  return null;
exception when others then
  return sqlerrm;
end $$;

-- …01 an admin, …02 a moderator, …03 «Перевал» (applies), …04 a traveller,
-- …05 blocked.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7e500000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.doc(_n integer, _file integer, _ext text default 'pdf') returns text language sql immutable as $$
  select pg_temp.u(_n)::text || '/7e600000-0000-4000-8000-' || lpad(_file::text, 12, '0') || '.' || _ext $$;
-- An upload as the storage API makes it, by the signed-in person.
create function pg_temp.upload(_n integer, _file integer, _ext text default 'pdf') returns text language sql as $$
  select format('insert into storage.objects (bucket_id, name, owner, metadata) values (%L, %L, %L, %L)',
    'shop-documents', pg_temp.doc(_n, _file, _ext), pg_temp.u(_n),
    jsonb_build_object('mimetype', case _ext when 'pdf' then 'application/pdf' when 'jpg' then 'image/jpeg' else 'image/' || _ext end,
      'size', 1000)) $$;
create function pg_temp.form(_doc text, _patch jsonb default '{}') returns text language sql immutable as $$
  select format('select public.submit_shop_seller_application(%L)', jsonb_build_object(
    'name', 'Перевал', 'kind', 'rental', 'city', 'Бишкек', 'address', 'ул. Киевская, 77',
    'hours', '10:00–19:00', 'whatsapp', '0555 000 003', 'about', 'Палатки, спальники и рюкзаки напрокат.',
    'consent', true, 'document', _doc, 'lang', 'ky') || _patch) $$;
create function pg_temp.notes(_kind text) returns bigint language sql as $$
  select count(*) from public.telegram_shop_notifications where kind = _kind $$;

delete from public.telegram_shop_notifications;
delete from public.shop_seller_applications;
delete from public.shop_sellers where user_id is not null;
update public.site_flags set is_on = true where key = 'shop';

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'sao-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 5) n;
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id = pg_temp.u(2);
update public.profiles set username = 'pereval_kg' where id = pg_temp.u(3);
update public.profiles set status = 'blocked' where id = pg_temp.u(5);
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
  (pg_temp.u(1), 890001, 890001, true),
  (pg_temp.u(2), 890002, 890002, true),
  (pg_temp.u(3), 890003, 890003, true);

-- ====================================================================
-- 1) The form is open to a signed-in person, not to a guest
-- ====================================================================
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.fails(pg_temp.form(pg_temp.doc(3, 1)), '42501'), '1) a guest cannot apply');
select pg_temp.check(pg_temp.fails(pg_temp.upload(3, 1), '42501'), '1) … nor upload a document');

select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.error_of('select public.seller_shop_overview()')
    = 'shop_seller_only: Только для магазинов. Подайте заявку «Стать продавцом»',
  '4) no shop yet: the cabinet sends to the form');
select pg_temp.check(pg_temp.ok(pg_temp.upload(3, 1)), '1) the applicant uploads a document to their folder');
select pg_temp.check(pg_temp.ok(pg_temp.form(pg_temp.doc(3, 1))), '1) … and sends the form');
select pg_temp.check(
  (select s -> 'application' ->> 'status' = 'new' and s -> 'application' ->> 'name' = 'Перевал'
      and s -> 'seller' = 'null'::jsonb
    from public.my_shop_state() s),
  '1) the application waits: «new», no shop yet');
select pg_temp.check(pg_temp.fails(pg_temp.form(pg_temp.doc(3, 1)), 'shop_application_open'),
  '1) one application at a time');

-- ====================================================================
-- 5) The team learns of it in Telegram
-- ====================================================================
select pg_temp.owner();
select pg_temp.check(pg_temp.notes('shop_application_new') = 2, '5) the admin and the moderator get a message');
select pg_temp.check(
  (select bool_and(n.lang = 'ru' and n.data ->> 'name' = 'Перевал' and n.data ->> 'account' = '@pereval_kg'
      and n.data ->> 'city' = 'Бишкек' and n.data ->> 'kind' = 'rental')
   from public.telegram_shop_notifications n where n.kind = 'shop_application_new'),
  '5) in Russian: the shop''s name, its kind and city, the account');
select pg_temp.check(
  not exists (select 1 from public.telegram_shop_notifications n
    where n.kind = 'shop_application_new' and n.user_id = pg_temp.u(3)),
  '5) not to the applicant');
select pg_temp.check(
  (select jsonb_array_length(public.telegram_shop_claim(20, array['shop_application_new'])) = 2),
  '5) a bot that knows the message takes it');
select pg_temp.check(
  (select jsonb_array_length(public.telegram_shop_claim(20)) = 0),
  '5) an older bot does not');

-- ====================================================================
-- 3) Uploads: one's own folder, within limits
-- ====================================================================
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.fails(pg_temp.upload(3, 2), '42501'),
  '3) no upload while one''s application waits');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.fails(
  format('insert into storage.objects (bucket_id, name, owner) values (%L, %L, %L)',
    'shop-documents', pg_temp.doc(3, 9), pg_temp.u(4)), '42501'),
  '3) not into someone else''s folder');
select pg_temp.check(pg_temp.fails(
  format('insert into storage.objects (bucket_id, name, owner, metadata) values (%L, %L, %L, %L)',
    'shop-documents', pg_temp.doc(4, 9), pg_temp.u(4), '{"mimetype": "text/html"}'), '42501'),
  '3) not a .pdf that is really HTML');
select pg_temp.check(pg_temp.fails(pg_temp.upload(4, 9, 'docx'), '42501'), '3) not a Word file');
select pg_temp.check(
  pg_temp.ok(pg_temp.upload(4, 1))
    and pg_temp.ok(pg_temp.upload(4, 2, 'jpg'))
    and pg_temp.ok(pg_temp.upload(4, 3, 'png')),
  '3) three documents no application carries');
select pg_temp.check(pg_temp.fails(pg_temp.upload(4, 4), '42501'), '3) … a fourth is refused');
delete from storage.objects where bucket_id = 'shop-documents' and name = pg_temp.doc(4, 1);
select pg_temp.check(pg_temp.ok(pg_temp.upload(4, 4)),
  '3) one removed: there is room again');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(pg_temp.fails(pg_temp.upload(5, 1), '42501'), '3) a blocked account uploads nothing');

-- ====================================================================
-- 2) The section hidden: no applications, no uploads
-- ====================================================================
select pg_temp.owner();
update public.site_flags set is_on = false where key = 'shop';
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.fails(pg_temp.form(pg_temp.doc(4, 2, 'jpg')), 'shop_closed'),
  '2) the section hidden: the form is not taken');
delete from storage.objects where bucket_id = 'shop-documents' and name = pg_temp.doc(4, 4);
select pg_temp.check(pg_temp.fails(pg_temp.upload(4, 5), '42501'), '2) … nor a document');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.ok(pg_temp.upload(2, 1))
    and pg_temp.ok(pg_temp.form(pg_temp.doc(2, 1))),
  '2) the team sees the section and may try it');
select pg_temp.owner();
update public.site_flags set is_on = true where key = 'shop';
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.ok(pg_temp.form(pg_temp.doc(4, 2, 'jpg'))),
  '2) open again: the form is taken');
select pg_temp.owner();
select pg_temp.check(pg_temp.notes('shop_application_new') = 2 + 1 + 2,
  '5) the moderator''s own application goes to the admin only');

-- ====================================================================
-- The team decides; a rejected applicant tries again
-- ====================================================================
-- The open application of account _n (read as the owner: the table is closed to clients).
create function pg_temp.open_app(_n integer) returns uuid language sql security definer as $$
  select id from public.shop_seller_applications where user_id = pg_temp.u(_n) and status = 'new' $$;
select pg_temp.act_as(pg_temp.u(2));
select public.staff_review_shop_application(pg_temp.open_app(3), false, 'Документ не читается');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select s -> 'application' ->> 'status' = 'rejected'
      and s -> 'application' ->> 'reject_reason' = 'Документ не читается'
    from public.my_shop_state() s),
  'rejected: the applicant sees the reason');
select pg_temp.check(pg_temp.ok(pg_temp.upload(3, 2))
    and pg_temp.ok(pg_temp.form(pg_temp.doc(3, 2))),
  'rejected: a new document and a new form');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (public.staff_review_shop_application(pg_temp.open_app(3), true) ->> 'slug') is not null,
  'approved: the account has a shop');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(public.my_shop_state() -> 'seller' ->> 'name' = 'Перевал', 'approved: «Мой магазин»');
select pg_temp.check(pg_temp.fails(pg_temp.upload(3, 3), '42501'), 'a shop uploads no more documents');
select pg_temp.check(pg_temp.fails(pg_temp.form(pg_temp.doc(3, 3)), 'shop_seller_exists'),
  '… and sends no form');

-- ====================================================================
-- HA-0030: a name that would give a «demo-» address
-- ====================================================================
select pg_temp.owner();
select pg_temp.check(
  public.shop_seller_slug('Демо-спорт') = 'shop-demo-sport'
    and public.shop_seller_slug('Demo Sport') = 'shop-demo-sport'
    and public.shop_seller_slug('ДЕМО прокат') like 'shop-demo-%'
    and public.shop_seller_slug('Demo') = 'shop-demo'
    and public.shop_seller_slug('Демократия вкуса') not like 'demo-%'
    and public.shop_seller_slug('Перевал Демо') not like 'shop-%',
  'HA-0030: the address of a new shop never starts with «demo-»');
-- The traveller's open application (sent above) is of a shop named «Демо-спорт».
update public.shop_seller_applications set name = 'Демо-спорт' where user_id = pg_temp.u(4) and status = 'new';
select pg_temp.check(pg_temp.open_app(4) is not null, 'HA-0030: «Демо-спорт» waits for a decision');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  public.staff_review_shop_application(pg_temp.open_app(4), true) ->> 'slug' = 'shop-demo-sport',
  'HA-0030: …and is approved, at «shop-demo-sport»');
select pg_temp.owner();
select pg_temp.check(
  (select not is_sample and name = 'Демо-спорт' from public.shop_sellers where user_id = pg_temp.u(4)),
  'HA-0030: an ordinary shop, not a sample');
select pg_temp.check(
  pg_temp.fails($$update public.shop_sellers set slug = 'demo-sport' where slug = 'shop-demo-sport'$$, 'shop_sample_slug'),
  'HA-0030: «demo-» stays the address of samples only');

-- ====================================================================
-- HA-0031: one account's uploads go one after another
-- ====================================================================
-- Two sessions at once are in e2e/shop-documents.spec.ts; here — that the
-- check takes the account's lock for the rest of the transaction.
select pg_temp.check(
  (select p.provolatile = 'v' from pg_proc p where p.oid = 'public.shop_document_upload_allowed()'::regprocedure),
  'HA-0031: the check is not «stable»: it counts the files after waiting');
select pg_temp.act_as(pg_temp.u(4));
select public.shop_document_upload_allowed();
select pg_temp.owner();
select pg_temp.check(
  exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.pid = pg_backend_pid() and l.granted
            and (l.classid::bigint << 32 | l.objid::bigint)
              = hashtextextended('shop-documents:' || pg_temp.u(4)::text, 0)),
  'HA-0031: an upload holds the account''s lock until the transaction ends');
select pg_temp.check(
  not exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.pid = pg_backend_pid()
            and (l.classid::bigint << 32 | l.objid::bigint)
              = hashtextextended('shop-documents:' || pg_temp.u(5)::text, 0)),
  'HA-0031: …and nobody else''s');
select pg_temp.check(
  has_function_privilege('authenticated', 'public.shop_document_upload_allowed()', 'execute')
    and not has_function_privilege('anon', 'public.shop_document_upload_allowed()', 'execute')
    and not has_function_privilege('authenticated', 'public.shop_seller_slug(text, uuid)', 'execute'),
  'the functions');

rollback;
