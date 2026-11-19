-- Tests for the shop mode of «Всё для туристов» —
-- supabase/migrations/20261120100000_cc_shop_sellers.sql and
-- 20261120100100_cc_shop_sellers_storage.sql (docs/shop.md, «Режим магазина»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_shop_sellers_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

\ir ../migrations/20261119180000_cc_shop.sql
\ir ../migrations/20261120100000_cc_shop_sellers.sql
\ir ../migrations/20261120100000_cc_shop_sellers.sql
\ir ../migrations/20261120100100_cc_shop_sellers_storage.sql
\ir ../migrations/20261120100100_cc_shop_sellers_storage.sql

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

-- Runs a statement and tells whether it failed with this code at the start of the message.
create function pg_temp.fails(_sql text, _code text) returns boolean language plpgsql as $$
begin
  execute _sql;
  return false;
exception when others then
  return sqlerrm like _code || ':%' or sqlstate = _code;
end $$;

create function pg_temp.owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
end $$;

-- …01 an admin, …02 a moderator (not an admin), …03 «Перевал» (applies, then
-- sells), …04 another shop's account, …05 a traveller, …06 blocked.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('5e000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
-- A document of account _n in shop-documents.
create function pg_temp.doc(_n integer, _file integer, _ext text default 'pdf') returns text language sql immutable as $$
  select pg_temp.u(_n)::text || '/5d000000-0000-4000-8000-' || lpad(_file::text, 12, '0') || '.' || _ext $$;
-- A photo of account _n in shop-media: its name in the bucket and its public URL.
create function pg_temp.pic(_n integer, _file integer) returns text language sql immutable as $$
  select pg_temp.u(_n)::text || '/5f000000-0000-4000-8000-' || lpad(_file::text, 12, '0') || '.webp' $$;
create function pg_temp.url(_n integer, _file integer) returns text language sql immutable as $$
  select 'https://files.test/storage/v1/object/public/shop-media/' || pg_temp.pic(_n, _file) $$;
-- The form of «Стать продавцом» with this document.
create function pg_temp.form(_doc text, _patch jsonb default '{}') returns jsonb language sql immutable as $$
  select jsonb_build_object('name', 'Перевал', 'kind', 'rental', 'city', 'Бишкек', 'address', 'ул. Киевская, 77',
    'hours', '10:00–19:00', 'whatsapp', '0555 000 003', 'about', 'Палатки, спальники и рюкзаки напрокат.',
    'consent', true, 'document', _doc, 'lang', 'en') || _patch $$;

delete from public.telegram_shop_notifications;
delete from public.shop_requests;
delete from public.shop_items;
delete from public.shop_seller_applications;
delete from public.shop_sellers;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'ss-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 6) n;
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id = pg_temp.u(2);
update public.profiles set username = 'pereval_kg' where id = pg_temp.u(3);
update public.profiles set status = 'blocked' where id = pg_temp.u(6);
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
  (pg_temp.u(3), 880003, 880003, false),
  (pg_temp.u(5), 880005, 880005, true);

insert into storage.objects (bucket_id, name, owner, metadata) values
  ('shop-documents', pg_temp.doc(3, 1), pg_temp.u(3), '{"mimetype": "application/pdf", "size": 120000}'),
  ('shop-documents', pg_temp.doc(3, 2, 'jpg'), pg_temp.u(3), '{"mimetype": "image/jpeg", "size": 90000}'),
  ('shop-documents', pg_temp.doc(3, 3), pg_temp.u(3), '{"mimetype": "text/html", "size": 100}'),
  ('shop-documents', pg_temp.doc(3, 4), pg_temp.u(3), '{"mimetype": "application/pdf", "size": 20000000}'),
  ('shop-documents', pg_temp.doc(4, 1), pg_temp.u(4), '{"mimetype": "application/pdf", "size": 1000}'),
  ('shop-documents', pg_temp.doc(5, 1), pg_temp.u(5), '{"mimetype": "application/pdf", "size": 1000}'),
  ('shop-documents', pg_temp.doc(6, 1), pg_temp.u(6), '{"mimetype": "application/pdf", "size": 1000}'),
  ('shop-media', pg_temp.pic(3, 1), pg_temp.u(3), '{"mimetype": "image/webp", "size": 50000}'),
  ('shop-media', pg_temp.pic(3, 2), pg_temp.u(3), '{"mimetype": "image/webp", "size": 50000}'),
  ('shop-media', pg_temp.pic(3, 3), pg_temp.u(3), '{"mimetype": "application/pdf", "size": 50000}'),
  ('shop-media', pg_temp.pic(4, 1), pg_temp.u(4), '{"mimetype": "image/webp", "size": 50000}');

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated, anon;
insert into ids select 'cat-' || slug, id from public.shop_categories;

-- ====================================================================
-- 1) «Стать продавцом»
-- ====================================================================
select pg_temp.act_as(null, 'anon');
do $$
begin
  perform public.submit_shop_seller_application('{}');
  raise exception 'no error';
exception when insufficient_privilege then
  perform pg_temp.check(true, '1) a guest cannot apply');
end $$;
do $$
begin
  perform 1 from public.shop_seller_applications limit 1;
  raise exception 'no error';
exception when insufficient_privilege then
  perform pg_temp.check(true, '1) a guest cannot read the applications');
end $$;
select pg_temp.check(pg_temp.fails($$select public.my_shop_state()$$, '42501'), '1) … nor ask for «Мой магазин»');

select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_seller_application(%L)',
  pg_temp.form(pg_temp.doc(6, 1))), 'account_blocked'), '1) a blocked account cannot apply');

select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(public.my_shop_state() = '{"seller": null, "application": null}'::jsonb,
  '1) a person has no shop and no application yet');
do $$
begin
  perform 1 from public.shop_seller_applications limit 1;
  raise exception 'no error';
exception when insufficient_privilege then
  perform pg_temp.check(true, '1) a signed-in person cannot read the table either');
end $$;
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_seller_application(%L)',
  pg_temp.form(pg_temp.doc(3, 1), '{"name": " "}')), 'shop_invalid_seller_name'), '1) no name: refused');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_seller_application(%L)',
  pg_temp.form(pg_temp.doc(3, 1), '{"kind": "person"}')), 'shop_invalid_kind'), '1) a private person is not a kind');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_seller_application(%L)',
  pg_temp.form(pg_temp.doc(3, 1), '{"city": ""}')), 'shop_invalid_city'), '1) no city: refused');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_seller_application(%L)',
  pg_temp.form(pg_temp.doc(3, 1), '{"address": ""}')), 'shop_invalid_address'), '1) no address: refused');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_seller_application(%L)',
  pg_temp.form(pg_temp.doc(3, 1), '{"hours": ""}')), 'shop_invalid_hours'), '1) no hours: refused');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_seller_application(%L)',
  pg_temp.form(pg_temp.doc(3, 1), '{"whatsapp": "12"}')), 'shop_invalid_whatsapp'), '1) a wrong WhatsApp: refused');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_seller_application(%L)',
  pg_temp.form(pg_temp.doc(3, 1), '{"about": "Вещи"}')), 'shop_invalid_about'), '1) a too short «about»: refused');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_seller_application(%L)',
  pg_temp.form(pg_temp.doc(3, 1), '{"consent": false}')), 'shop_consent_required'), '1) no consent: refused');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_seller_application(%L)',
  pg_temp.form('')), 'shop_invalid_document'), '1) no document: refused');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_seller_application(%L)',
  pg_temp.form(pg_temp.doc(4, 1))), 'shop_invalid_document'), '1) another account''s document: refused');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_seller_application(%L)',
  pg_temp.form(pg_temp.doc(3, 9))), 'shop_invalid_document'), '1) a document that was not uploaded: refused');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_seller_application(%L)',
  pg_temp.form(pg_temp.doc(3, 3))), 'shop_invalid_document'), '1) a .pdf that is really HTML: refused');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_seller_application(%L)',
  pg_temp.form(pg_temp.doc(3, 4))), 'shop_invalid_document'), '1) a document over 10 MB: refused');
select pg_temp.check(pg_temp.fails($$select public.seller_shop_overview()$$, 'shop_seller_only'),
  '1) no shop yet: the cabinet refuses');

insert into ids values ('app1', public.submit_shop_seller_application(pg_temp.form(pg_temp.doc(3, 1))));
select pg_temp.check(
  (select s -> 'seller' = 'null'::jsonb and s -> 'application' ->> 'status' = 'new'
      and s -> 'application' ->> 'name' = 'Перевал'
    from public.my_shop_state() s),
  '1) the application is sent: «new», no shop yet');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_seller_application(%L)',
  pg_temp.form(pg_temp.doc(3, 2, 'jpg'))), 'shop_application_open'), '1) one open application an account');
select pg_temp.check(pg_temp.fails($$select public.seller_shop_overview()$$, 'shop_seller_only'),
  '1) an application is not a shop: the cabinet refuses');
select pg_temp.check(pg_temp.fails($$select public.seller_save_shop_item(null, '{}')$$, 'shop_seller_only'),
  '1) … and so does adding a thing');

-- ---------- the document: only the applicant and the staff ----------
select pg_temp.check(
  (select count(*) = 1 from storage.objects where bucket_id = 'shop-documents' and name = pg_temp.doc(3, 1)),
  '1) the applicant reads their own document');
delete from storage.objects where bucket_id = 'shop-documents' and name = pg_temp.doc(3, 1);
select pg_temp.owner();
select pg_temp.check(
  exists (select 1 from storage.objects where bucket_id = 'shop-documents' and name = pg_temp.doc(3, 1)),
  '1) a document an application carries is not deleted by the applicant');
select pg_temp.act_as(null, 'anon');
select pg_temp.check((select count(*) = 0 from storage.objects where bucket_id = 'shop-documents'),
  '1) a guest reads no document');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(
  (select count(*) = 0 from storage.objects where bucket_id = 'shop-documents' and name = pg_temp.doc(3, 1)),
  '1) another person does not read the document');
select pg_temp.check(pg_temp.fails($$select public.staff_shop_applications()$$, 'moderator_only'),
  '1) another person does not read the applications');
select pg_temp.check(pg_temp.fails(format('select public.staff_review_shop_application(%L, true)',
  (select id from ids where name = 'app1')), 'moderator_only'), '1) … and does not approve them');
select pg_temp.check(public.staff_shop_counts() = '{"requests": 0, "applications": 0, "items": 0}'::jsonb,
  '1) a traveller gets no counts');
-- Uploads: own folder, a document type.
insert into storage.objects (bucket_id, name, owner, metadata)
values ('shop-documents', pg_temp.doc(5, 2, 'png'), pg_temp.u(5), '{"mimetype": "image/png", "size": 100}');
select pg_temp.check(true, '1) a person uploads a document to their own folder');
select pg_temp.check(pg_temp.fails(format(
  'insert into storage.objects (bucket_id, name, owner) values (%L, %L, %L)',
  'shop-documents', pg_temp.doc(3, 20), pg_temp.u(5)), '42501'), '1) not into someone else''s folder');
select pg_temp.check(pg_temp.fails(format(
  'insert into storage.objects (bucket_id, name, owner, metadata) values (%L, %L, %L, %L)',
  'shop-documents', pg_temp.doc(5, 3), pg_temp.u(5), '{"mimetype": "text/html"}'), '42501'),
  '1) not a .pdf that is really HTML');
select pg_temp.check(pg_temp.fails(format(
  'insert into storage.objects (bucket_id, name, owner) values (%L, %L, %L)',
  'shop-documents', pg_temp.doc(5, 4, 'docx'), pg_temp.u(5)), '42501'), '1) not a Word file');
delete from storage.objects where bucket_id = 'shop-documents' and name = pg_temp.doc(5, 2, 'png');
select pg_temp.owner();
select pg_temp.check(
  not exists (select 1 from storage.objects where bucket_id = 'shop-documents' and name = pg_temp.doc(5, 2, 'png')),
  '1) a document no application carries is deleted by its owner');

-- ---------- the staff: a moderator without admin rights ----------
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select count(*) = 1 from storage.objects where bucket_id = 'shop-documents' and name = pg_temp.doc(3, 1)),
  '1) the moderator reads the document');
select pg_temp.check(
  (select jsonb_array_length(a) = 1 and a -> 0 ->> 'account' = '@pereval_kg' and a -> 0 ->> 'whatsapp' = '996555000003'
      and (a -> 0 ->> 'document_exists')::boolean and a -> 0 ->> 'document_path' = pg_temp.doc(3, 1)
    from public.staff_shop_applications('new') a),
  '1) the moderator sees the application with its account and document');
select pg_temp.check((public.staff_shop_counts() ->> 'applications')::int = 1, '1) the application is counted');
delete from storage.objects where bucket_id = 'shop-documents' and name = pg_temp.doc(3, 1);
select pg_temp.owner();
select pg_temp.check(
  exists (select 1 from storage.objects where bucket_id = 'shop-documents' and name = pg_temp.doc(3, 1)),
  '1) the document of an open application is not deleted by the staff');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails(format('select public.staff_review_shop_application(%L, false, %L)',
  (select id from ids where name = 'app1'), ' '), 'shop_reason_required'), '1) a rejection needs a reason');
select pg_temp.check(
  public.staff_review_shop_application((select id from ids where name = 'app1'), false, 'Документ не читается')
    = jsonb_build_object('document', pg_temp.doc(3, 1)),
  '1) rejected: the panel gets the document to remove');
delete from storage.objects where bucket_id = 'shop-documents' and name = pg_temp.doc(3, 1);
select pg_temp.owner();
select pg_temp.check(
  not exists (select 1 from storage.objects where bucket_id = 'shop-documents' and name = pg_temp.doc(3, 1)),
  '1) the document of a rejected application is deleted by the staff');
select pg_temp.check(
  (select count(*) = 0 from public.telegram_shop_notifications),
  '1) no Telegram, no message');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select not (a -> 0 ->> 'document_exists')::boolean and a -> 0 ->> 'reviewer' is not null
    from public.staff_shop_applications('rejected') a),
  '1) the rejected application: no document any more, who reviewed it');
select pg_temp.check(pg_temp.fails(format('select public.staff_review_shop_application(%L, true)',
  (select id from ids where name = 'app1')), 'shop_application_transition'), '1) a reviewed application is not reviewed again');

select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select s -> 'application' ->> 'status' = 'rejected' and s -> 'application' ->> 'reject_reason' = 'Документ не читается'
    from public.my_shop_state() s),
  '1) the applicant sees the rejection and its reason');
select pg_temp.owner();
update public.telegram_accounts set bot_can_message = true where user_id = pg_temp.u(3);
-- Everything here happens in one transaction (one now()): the first application is made older.
update public.shop_seller_applications set created_at = now() - interval '2 hours'
where id = (select id from ids where name = 'app1');
select pg_temp.act_as(pg_temp.u(3));
insert into ids values ('app2', public.submit_shop_seller_application(pg_temp.form(pg_temp.doc(3, 2, 'jpg'))));

select pg_temp.act_as(pg_temp.u(2));
insert into ids values ('pereval',
  (public.staff_review_shop_application((select id from ids where name = 'app2'), true) ->> 'seller_id')::uuid);
select pg_temp.owner();
select pg_temp.check(
  (select s.slug = 'pereval' and s.name = 'Перевал' and s.kind = 'rental' and s.city = 'Бишкек'
      and s.whatsapp = '996555000003' and s.hours = '10:00–19:00' and s.user_id = pg_temp.u(3) and s.is_active
    from public.shop_sellers s where s.id = (select id from ids where name = 'pereval')),
  '1) approved: the applicant''s account has a shop with the form''s data');
select pg_temp.check(
  (select count(*) = 1 from public.telegram_shop_notifications
    where kind = 'shop_application_result' and chat_id = 880003 and lang = 'en'
      and (data ->> 'approved')::boolean and data ->> 'seller_slug' = 'pereval'),
  '1) the applicant learns it in Telegram, in the language of the form');
select pg_temp.check(
  (select count(*) filter (where action = 'shop.application.reject') = 1
      and count(*) filter (where action = 'shop.application.approve') = 1
      and bool_and(admin_id = pg_temp.u(2))
    from public.admin_audit_log where action like 'shop.application.%'),
  '1) both decisions are in the log under the moderator');
select pg_temp.act_as(pg_temp.u(2));
delete from storage.objects where bucket_id = 'shop-documents' and name = pg_temp.doc(3, 2, 'jpg');
select pg_temp.owner();
select pg_temp.check(
  exists (select 1 from storage.objects where bucket_id = 'shop-documents' and name = pg_temp.doc(3, 2, 'jpg')),
  '1) the document of an approved application stays');

select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select s -> 'seller' ->> 'slug' = 'pereval' and (s -> 'seller' ->> 'is_active')::boolean
      and s -> 'application' ->> 'status' = 'approved'
    from public.my_shop_state() s),
  '1) «Мой магазин» appears');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_seller_application(%L)',
  pg_temp.form(pg_temp.doc(3, 1))), 'shop_seller_exists'), '1) an account with a shop does not apply again');

-- Three applications a day.
select pg_temp.owner();
insert into public.shop_seller_applications (user_id, name, kind, city, address, hours, whatsapp, about, status)
select pg_temp.u(5), 'Проба', 'shop', 'Ош', 'ул. Ленина, 1', '9–18', '996555000005', 'Что-то продаём туристам.', 'rejected'
from generate_series(1, 3);
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_seller_application(%L)',
  pg_temp.form(pg_temp.doc(5, 1))), 'shop_application_rate_limited'), '1) the fourth application in a day: refused');

-- ====================================================================
-- 2) «Мой магазин»: things and their moderation
-- ====================================================================
-- Photos: a shop uploads to its own folder; a person without a shop does not.
select pg_temp.act_as(pg_temp.u(3));
insert into storage.objects (bucket_id, name, owner, metadata)
values ('shop-media', pg_temp.pic(3, 4), pg_temp.u(3), '{"mimetype": "image/webp", "size": 1000}');
select pg_temp.check(true, '2) a shop uploads a photo to its own folder');
select pg_temp.check(pg_temp.fails(format(
  'insert into storage.objects (bucket_id, name, owner) values (%L, %L, %L)',
  'shop-media', pg_temp.pic(4, 20), pg_temp.u(3)), '42501'), '2) not into another account''s folder');
select pg_temp.check(pg_temp.fails(format(
  'insert into storage.objects (bucket_id, name, owner, metadata) values (%L, %L, %L, %L)',
  'shop-media', pg_temp.pic(3, 21), pg_temp.u(3), '{"mimetype": "image/svg+xml"}'), '42501'),
  '2) not a file that is not a JPG, PNG or WebP');
select pg_temp.check(
  (select count(*) = 0 from storage.objects where bucket_id = 'shop-media' and name = pg_temp.pic(4, 1)),
  '2) a shop does not list another account''s folder');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(pg_temp.fails(format(
  'insert into storage.objects (bucket_id, name, owner) values (%L, %L, %L)',
  'shop-media', pg_temp.pic(5, 1), pg_temp.u(5)), '42501'), '2) a person without a shop uploads no photo');

select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select o -> 'seller' ->> 'slug' = 'pereval' and o -> 'seller' ->> 'username' = 'pereval_kg'
      and o -> 'items' = '[]'::jsonb and (o ->> 'telegram_ready')::boolean
      and jsonb_array_length(o -> 'categories') >= 11 and o::text not like '%telegram_chat_id%'
    from public.seller_shop_overview() o),
  '2) the cabinet: the shop, its nickname, no things yet, the categories');
select pg_temp.check(pg_temp.fails(format('select public.seller_save_shop_item(null, %L)', jsonb_build_object(
  'category_id', (select id from ids where name = 'cat-sleeping'), 'title_ru', 'Спальник', 'rent_price_day', '300',
  'photos', jsonb_build_array(pg_temp.url(4, 1)))), 'shop_invalid_photo'), '2) another account''s photo: refused');
select pg_temp.check(pg_temp.fails(format('select public.seller_save_shop_item(null, %L)', jsonb_build_object(
  'category_id', (select id from ids where name = 'cat-sleeping'), 'title_ru', 'Спальник', 'rent_price_day', '300',
  'photos', jsonb_build_array(pg_temp.url(3, 30)))), 'shop_invalid_photo'), '2) a photo that was not uploaded: refused');
select pg_temp.check(pg_temp.fails(format('select public.seller_save_shop_item(null, %L)', jsonb_build_object(
  'category_id', (select id from ids where name = 'cat-sleeping'), 'title_ru', 'Спальник', 'rent_price_day', '300',
  'photos', jsonb_build_array(pg_temp.url(3, 3)))), 'shop_invalid_photo'), '2) a «photo» that is a PDF: refused');
select pg_temp.check(pg_temp.fails(format('select public.seller_save_shop_item(null, %L)', jsonb_build_object(
  'category_id', (select id from ids where name = 'cat-sleeping'), 'title_ru', 'Спальник',
  'photos', jsonb_build_array())), 'shop_price_required'), '2) the same rules as in the panel: a price is needed');

insert into ids values ('bag', (public.seller_save_shop_item(null, jsonb_build_object(
  'category_id', (select id from ids where name = 'cat-sleeping'), 'title_ru', 'Спальник −10°',
  'title_en', 'Sleeping bag −10°', 'description_ru', 'Тёплый.', 'rent_price_day', '300', 'rent_deposit', '5000',
  'rent_min_days', '2', 'photos', jsonb_build_array(), 'match_words', jsonb_build_array('спальник'),
  'is_active', true)) ->> 'id')::uuid);
select pg_temp.owner();
select pg_temp.check(
  (select i.status = 'draft' and not i.is_active and i.slug = 'sleeping-bag-10' and i.seller_id = (select id from ids where name = 'pereval')
    from public.shop_items i where i.id = (select id from ids where name = 'bag')),
  '2) a new thing is a draft, not on the site');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.fails(format('select public.seller_set_shop_item_active(%L, true)',
  (select id from ids where name = 'bag')), 'shop_item_not_published'), '2) a draft cannot be shown');
select pg_temp.check(pg_temp.fails(format('select public.seller_submit_shop_item(%L)',
  (select id from ids where name = 'bag')), 'shop_photo_required'), '2) a thing without a photo is not sent');
select pg_temp.check(
  (select r ->> 'status' = 'draft' and r -> 'removed' = '[]'::jsonb
    from public.seller_save_shop_item((select id from ids where name = 'bag'), jsonb_build_object(
      'category_id', (select id from ids where name = 'cat-sleeping'), 'title_ru', 'Спальник −10°',
      'title_en', 'Sleeping bag −10°', 'description_ru', 'Тёплый.', 'rent_price_day', '300', 'rent_deposit', '5000',
      'rent_min_days', '2', 'photos', jsonb_build_array(pg_temp.url(3, 1)),
      'match_words', jsonb_build_array('спальник'))) r),
  '2) the draft is rewritten with a photo');
select pg_temp.owner();
update public.telegram_accounts set bot_can_message = false where user_id = pg_temp.u(3);
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.fails(format('select public.seller_submit_shop_item(%L)',
  (select id from ids where name = 'bag')), 'telegram_not_connected'), '2) without the Telegram bot a thing is not sent');
select pg_temp.owner();
update public.telegram_accounts set bot_can_message = true where user_id = pg_temp.u(3);
select pg_temp.act_as(pg_temp.u(3));
select public.seller_submit_shop_item((select id from ids where name = 'bag'));
select pg_temp.check(pg_temp.fails(format('select public.seller_submit_shop_item(%L)',
  (select id from ids where name = 'bag')), 'shop_item_transition'), '2) a thing that waits is not sent again');
select pg_temp.check(
  (select o -> 'items' -> 0 ->> 'status' = 'pending' and (o -> 'items' -> 0 ->> 'is_active') = 'false'
    from public.seller_shop_overview() o),
  '2) the cabinet shows «на модерации»');
select pg_temp.check(
  (select (i ->> 'hidden')::boolean and i ->> 'status' = 'pending'
    from public.get_shop_item('pereval', 'sleeping-bag-10', 'ru') i),
  '2) the shop previews its own thing');

-- Not on the site until approved.
select pg_temp.act_as(null, 'anon');
select pg_temp.check(public.get_shop_item('pereval', 'sleeping-bag-10', 'ru') is null, '2) a guest: no page yet');
select pg_temp.check(
  (select (h ->> 'total')::int = 0 and h -> 'sellers' = '[]'::jsonb from public.get_shop_home('ru') h)
    and (select (r ->> 'total')::int = 0 from public.search_shop_items('ru') r)
    and (select m::text not like '%sleeping-bag-10%' from public.shop_sitemap() m),
  '2) not in the section, the search or the sitemap; a shop with nothing to show is not listed');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(public.get_shop_item('pereval', 'sleeping-bag-10', 'ru') is null, '2) another person: no page');
select pg_temp.check(pg_temp.fails(format(
  $$select public.submit_shop_request(%L, 'rent', current_date + 5, current_date + 7, 1, null, 'Айгуль', '+996555111222')$$,
  (select id from ids where name = 'bag')), 'shop_item_unavailable'), '2) … and no request for it');
select pg_temp.check(pg_temp.fails($$select public.staff_shop_moderation()$$, 'moderator_only'),
  '2) a traveller does not read the moderation queue');
select pg_temp.check(pg_temp.fails(format('select public.staff_review_shop_item(%L, true)',
  (select id from ids where name = 'bag')), 'moderator_only'), '2) … and approves nothing');

-- The moderator.
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select jsonb_array_length(m) = 1 and m -> 0 ->> 'title_ru' = 'Спальник −10°' and m -> 0 ->> 'seller_name' = 'Перевал'
      and m -> 0 ->> 'seller_username' = 'pereval_kg' and m -> 0 ->> 'status' = 'pending'
    from public.staff_shop_moderation() m),
  '2) the moderator sees the new thing');
select pg_temp.check((public.staff_shop_counts() ->> 'items')::int = 1, '2) … and it is counted');
insert into ids values ('seen', gen_random_uuid());
create temp table seen (at timestamptz);
grant all on seen to authenticated;
insert into seen select clock_timestamp();
-- The shop changes the thing while the moderator looks at it.
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select r ->> 'status' = 'pending'
    from public.seller_save_shop_item((select id from ids where name = 'bag'), jsonb_build_object(
      'category_id', (select id from ids where name = 'cat-sleeping'), 'title_ru', 'Спальник −10° (лучший)',
      'title_en', 'Sleeping bag −10°', 'description_ru', 'Тёплый.', 'rent_price_day', '300', 'rent_deposit', '5000',
      'rent_min_days', '2', 'photos', jsonb_build_array(pg_temp.url(3, 1)),
      'match_words', jsonb_build_array('спальник'))) r),
  '2) a thing that waits can still be changed; it keeps waiting');
select pg_temp.owner();
-- One transaction has one now(): the change is made later than the look.
update public.shop_items set updated_at = clock_timestamp() + interval '1 second'
where id = (select id from ids where name = 'bag');
-- The time the page sends back went through JSON: milliseconds are all that is left of it.
create temp table seen_now as
  select date_trunc('milliseconds', i.updated_at) as at from public.shop_items i
  where i.id = (select id from ids where name = 'bag');
grant all on seen_now to authenticated;
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails(format('select public.staff_review_shop_item(%L, true, null, %L)',
  (select id from ids where name = 'bag'), (select at from seen)), 'shop_item_changed'),
  '2) a thing changed since the moderator looked is not judged unseen');
select pg_temp.check(pg_temp.fails(format('select public.staff_review_shop_item(%L, false, null, %L)',
  (select id from ids where name = 'bag'), (select at from seen_now)),
  'shop_reason_required'), '2) the thing as the moderator saw it (to the millisecond) is judged; a rejection needs a reason');
select public.staff_review_shop_item((select id from ids where name = 'bag'), false, 'Уберите «лучший» из названия');
select pg_temp.owner();
select pg_temp.check(
  (select i.status = 'rejected' and i.reject_reason = 'Уберите «лучший» из названия' and not i.is_active
      and i.reviewed_by = pg_temp.u(2)
    from public.shop_items i where i.id = (select id from ids where name = 'bag')),
  '2) rejected with the reason');
select pg_temp.check(
  (select count(*) = 1 from public.telegram_shop_notifications
    where kind = 'shop_item_reviewed' and chat_id = 880003 and not (data ->> 'approved')::boolean
      and not (data ->> 'edit')::boolean and data ->> 'reason' = 'Уберите «лучший» из названия'),
  '2) the shop learns it in Telegram');

select pg_temp.act_as(pg_temp.u(3));
select public.seller_save_shop_item((select id from ids where name = 'bag'), jsonb_build_object(
  'category_id', (select id from ids where name = 'cat-sleeping'), 'title_ru', 'Спальник −10°',
  'title_en', 'Sleeping bag −10°', 'description_ru', 'Тёплый.', 'rent_price_day', '300', 'rent_deposit', '5000',
  'rent_min_days', '2', 'photos', jsonb_build_array(pg_temp.url(3, 1)),
  'match_words', jsonb_build_array('спальник')));
select public.seller_submit_shop_item((select id from ids where name = 'bag'));
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  public.staff_review_shop_item((select id from ids where name = 'bag'), true) = '{"removed": []}'::jsonb,
  '2) fixed, sent again and approved');
select pg_temp.check(pg_temp.fails(format('select public.staff_review_shop_item(%L, true)',
  (select id from ids where name = 'bag')), 'shop_item_transition'), '2) an approved thing is not approved again');

select pg_temp.act_as(null, 'anon');
select pg_temp.check(
  (select i ->> 'title' = 'Спальник −10°' and not (i ->> 'hidden')::boolean
      and i -> 'seller' ->> 'username' = 'pereval_kg' and i::text not like '%880003%'
    from public.get_shop_item('pereval', 'sleeping-bag-10', 'ru') i),
  '2) approved: the page is there, with the shop''s @nickname');
select pg_temp.check(
  (select (h ->> 'total')::int = 1 and jsonb_array_length(h -> 'sellers') = 1
      and h -> 'sellers' -> 0 ->> 'username' = 'pereval_kg'
    from public.get_shop_home('ru') h)
    and (select (r ->> 'total')::int = 1 and r -> 'items' -> 0 ->> 'seller_username' = 'pereval_kg'
      from public.search_shop_items('ru', null, null, null, 'спальник') r)
    and (select m::text like '%/shop/pereval/sleeping-bag-10%' from public.shop_sitemap() m),
  '2) … in the section, the search (the card carries the @nickname) and the sitemap');

-- A price changes at once.
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select r ->> 'status' = 'published' and r ->> 'edit_status' is null
    from public.seller_save_shop_item((select id from ids where name = 'bag'), jsonb_build_object(
      'category_id', (select id from ids where name = 'cat-sleeping'), 'title_ru', 'Спальник −10°',
      'title_en', 'Sleeping bag −10°', 'description_ru', 'Тёплый.', 'rent_price_day', '350', 'rent_deposit', '4000',
      'rent_min_days', '1', 'sizes', jsonb_build_array('L'), 'quantity', '3',
      'photos', jsonb_build_array(pg_temp.url(3, 1)), 'match_words', jsonb_build_array('спальник'))) r),
  '2) a new price is no change for the staff');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(
  (select (i ->> 'rent_price_day')::int = 350 and (i ->> 'rent_deposit')::int = 4000 and (i ->> 'rent_min_days')::int = 1
      and i -> 'sizes' = '["L"]'::jsonb and (i ->> 'quantity')::int = 3
    from public.get_shop_item('pereval', 'sleeping-bag-10', 'ru') i),
  '2) the price, the deposit, the term, sizes and the stock are new on the site at once');

-- A title waits.
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select r ->> 'status' = 'published' and r ->> 'edit_status' = 'pending' and r -> 'removed' = '[]'::jsonb
    from public.seller_save_shop_item((select id from ids where name = 'bag'), jsonb_build_object(
      'category_id', (select id from ids where name = 'cat-sleeping'), 'title_ru', 'Спальник зимний −10°',
      'title_en', 'Sleeping bag −10°', 'description_ru', 'Тёплый.', 'rent_price_day', '350', 'rent_deposit', '4000',
      'rent_min_days', '1', 'sizes', jsonb_build_array('L'), 'quantity', '3',
      'photos', jsonb_build_array(pg_temp.url(3, 2)), 'match_words', jsonb_build_array('спальник'))) r),
  '2) a new title and photo wait for the staff; the old photo is still needed');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(
  (select i ->> 'title' = 'Спальник −10°' and i -> 'photos' = jsonb_build_array(pg_temp.url(3, 1))
    from public.get_shop_item('pereval', 'sleeping-bag-10', 'ru') i),
  '2) the site shows the thing as it was');
-- Neither photo can be deleted now: the site shows one, the staff look at the other.
select pg_temp.act_as(pg_temp.u(3));
delete from storage.objects where bucket_id = 'shop-media' and name in (pg_temp.pic(3, 1), pg_temp.pic(3, 2));
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 2 from storage.objects where bucket_id = 'shop-media' and name in (pg_temp.pic(3, 1), pg_temp.pic(3, 2))),
  '2) a photo in use is not deleted, even by its shop');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select jsonb_array_length(m) = 1 and m -> 0 ->> 'title_ru' = 'Спальник −10°'
      and m -> 0 -> 'pending_edit' ->> 'title_ru' = 'Спальник зимний −10°' and m -> 0 ->> 'edit_status' = 'pending'
    from public.staff_shop_moderation() m),
  '2) the moderator sees «было / стало»');
select pg_temp.check(
  public.staff_review_shop_item((select id from ids where name = 'bag'), true)
    = jsonb_build_object('removed', jsonb_build_array(pg_temp.url(3, 1))),
  '2) the changes are approved; the panel gets the photo that is not needed any more');
delete from storage.objects where bucket_id = 'shop-media' and name = pg_temp.pic(3, 1);
select pg_temp.owner();
select pg_temp.check(
  not exists (select 1 from storage.objects where bucket_id = 'shop-media' and name = pg_temp.pic(3, 1)),
  '2) … and the staff delete it');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(
  (select i ->> 'title' = 'Спальник зимний −10°' and i -> 'photos' = jsonb_build_array(pg_temp.url(3, 2))
      and i ->> 'slug' = 'sleeping-bag-10'
    from public.get_shop_item('pereval', 'sleeping-bag-10', 'ru') i),
  '2) now the site shows the new title and photo, at the same address');

-- Rejected changes: the site keeps the thing; the shop may fix them or take them back.
select pg_temp.act_as(pg_temp.u(3));
select public.seller_save_shop_item((select id from ids where name = 'bag'), jsonb_build_object(
  'category_id', (select id from ids where name = 'cat-sleeping'), 'title_ru', 'Спальник зимний −10°',
  'title_en', 'Sleeping bag −10°', 'description_ru', 'Самый тёплый в городе!', 'rent_price_day', '350',
  'rent_deposit', '4000', 'rent_min_days', '1', 'sizes', jsonb_build_array('L'), 'quantity', '3',
  'photos', jsonb_build_array(pg_temp.url(3, 2)), 'match_words', jsonb_build_array('спальник')));
select pg_temp.act_as(pg_temp.u(2));
select public.staff_review_shop_item((select id from ids where name = 'bag'), false, 'Без «самый»');
select pg_temp.owner();
select pg_temp.check(
  (select i.status = 'published' and i.is_active and i.edit_status = 'rejected' and i.reject_reason = 'Без «самый»'
      and i.description_ru = 'Тёплый.' and i.pending_edit ->> 'description_ru' = 'Самый тёплый в городе!'
    from public.shop_items i where i.id = (select id from ids where name = 'bag')),
  '2) rejected changes: the thing stays on the site as it was, the changes are kept for the shop');
select pg_temp.check(
  (select count(*) = 1 from public.telegram_shop_notifications
    where kind = 'shop_item_reviewed' and (data ->> 'edit')::boolean and not (data ->> 'approved')::boolean),
  '2) … and the shop learns it');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.staff_shop_moderation() = '[]'::jsonb, '2) nothing waits any more');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select r ->> 'edit_status' is null
    from public.seller_save_shop_item((select id from ids where name = 'bag'), jsonb_build_object(
      'category_id', (select id from ids where name = 'cat-sleeping'), 'title_ru', 'Спальник зимний −10°',
      'title_en', 'Sleeping bag −10°', 'description_ru', 'Тёплый.', 'rent_price_day', '350',
      'rent_deposit', '4000', 'rent_min_days', '1', 'sizes', jsonb_build_array('L'), 'quantity', '3',
      'photos', jsonb_build_array(pg_temp.url(3, 2)), 'match_words', jsonb_build_array('спальник'))) r),
  '2) saving the thing as it is on the site takes the changes back');

-- Show / hide.
select public.seller_set_shop_item_active((select id from ids where name = 'bag'), false);
select pg_temp.act_as(null, 'anon');
select pg_temp.check(public.get_shop_item('pereval', 'sleeping-bag-10', 'ru') is null, '2) hidden by the shop: no page');
select pg_temp.act_as(pg_temp.u(3));
select public.seller_set_shop_item_active((select id from ids where name = 'bag'), true);
select pg_temp.act_as(null, 'anon');
select pg_temp.check(public.get_shop_item('pereval', 'sleeping-bag-10', 'ru') is not null, '2) shown again');

-- The profile.
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.fails($$select public.seller_save_shop_profile(
  '{"city": "Бишкек", "address": "ул. Киевская, 77", "whatsapp": "12"}')$$, 'shop_invalid_whatsapp'),
  '2) the profile: a wrong WhatsApp is refused');
select pg_temp.check(pg_temp.fails(format('select public.seller_save_shop_profile(%L)', jsonb_build_object(
  'city', 'Бишкек', 'address', 'ул. Киевская, 77', 'whatsapp', '0555 000 003', 'logo_url', pg_temp.url(4, 1))),
  'shop_invalid_photo'), '2) the profile: another account''s file is not a logo');
select pg_temp.check(
  public.seller_save_shop_profile(jsonb_build_object('city', 'Бишкек', 'address', 'ул. Киевская, 79',
    'hours', '9:00–20:00', 'whatsapp', '0555 000 033', 'description_ru', 'Прокат снаряжения.',
    'logo_url', pg_temp.url(3, 4), 'name', 'Другое имя', 'slug', 'other')) = '{"removed": []}'::jsonb,
  '2) the profile is saved');
select pg_temp.owner();
select pg_temp.check(
  (select s.address = 'ул. Киевская, 79' and s.hours = '9:00–20:00' and s.whatsapp = '996555000033'
      and s.description_ru = 'Прокат снаряжения.' and s.logo_url = pg_temp.url(3, 4)
      and s.name = 'Перевал' and s.slug = 'pereval'
    from public.shop_sellers s where s.id = (select id from ids where name = 'pereval')),
  '2) … but the name and the page''s address are the staff''s to change');

-- ====================================================================
-- 3) A shop sees and changes only its own
-- ====================================================================
-- The moderator adds another shop with its account and a thing: published at once.
select pg_temp.act_as(pg_temp.u(2));
insert into storage.objects (bucket_id, name, owner, metadata)
values ('shop-media', pg_temp.pic(2, 1), pg_temp.u(2), '{"mimetype": "image/webp", "size": 1000}');
insert into ids values ('tunduk', public.admin_save_shop_seller(null, jsonb_build_object(
  'name', 'Тундук', 'kind', 'shop', 'city', 'Каракол', 'whatsapp', '0555 000 004', 'account', 'ss-4@test.kg',
  'logo_url', pg_temp.url(2, 1))));
select pg_temp.check(pg_temp.fails($$select public.admin_save_shop_seller(null, '{"name": "Ещё один", "account": "@pereval_kg"}')$$,
  'shop_account_taken'), '3) one account — one shop');
insert into ids values ('tent', public.admin_save_shop_item(null, jsonb_build_object(
  'seller_id', (select id from ids where name = 'tunduk'),
  'category_id', (select id from ids where name = 'cat-tents'), 'title_ru', 'Палатка', 'sale_price', '12000',
  'photos', jsonb_build_array(pg_temp.url(2, 1), pg_temp.url(4, 1)))));
select pg_temp.check(pg_temp.fails(format('select public.admin_save_shop_item(null, %L)', jsonb_build_object(
  'seller_id', (select id from ids where name = 'tunduk'),
  'category_id', (select id from ids where name = 'cat-tents'), 'title_ru', 'Палатка 2', 'sale_price', '12000',
  'photos', jsonb_build_array(pg_temp.url(3, 2)))), 'shop_invalid_photo'),
  '3) the staff: a photo of a third account is refused');
select pg_temp.owner();
select pg_temp.check(
  (select i.status = 'published' and i.is_active and i.reviewed_by = pg_temp.u(2)
    from public.shop_items i where i.id = (select id from ids where name = 'tent')),
  '3) a thing the staff add is published at once (their own photo and the shop''s)');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(public.get_shop_item('tunduk', 'palatka', 'ru') is not null, '3) … and is on the site');

-- Two requests from a traveller: one to each shop.
select pg_temp.act_as(pg_temp.u(5));
insert into ids values ('req-bag', public.submit_shop_request((select id from ids where name = 'bag'),
  'rent', current_date + 5, current_date + 7, 1, 'L', 'Айгуль', '+996 555 111 222'));
insert into ids values ('req-tent', public.submit_shop_request((select id from ids where name = 'tent'),
  'buy', null, null, 1, null, 'Айгуль', '+996 555 111 222'));

select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select jsonb_array_length(o -> 'items') = 1 and (o ->> 'new_requests')::int = 1
      and (o -> 'items' -> 0 ->> 'requests_30')::int = 1
    from public.seller_shop_overview() o),
  '3) the cabinet: only the shop''s own things, with their numbers');
select pg_temp.check(
  (select jsonb_array_length(r) = 1 and r -> 0 ->> 'name' = 'Айгуль' and r -> 0 ->> 'phone' = '+996 555 111 222'
      and r -> 0 -> 'item' ->> 'title' = 'Спальник зимний −10°'
    from public.seller_shop_requests() r),
  '3) the shop sees its own request with the traveller''s contacts');
select pg_temp.check(pg_temp.fails(format('select public.seller_save_shop_item(%L, %L)',
  (select id from ids where name = 'tent'), jsonb_build_object(
    'category_id', (select id from ids where name = 'cat-tents'), 'title_ru', 'Чужая палатка', 'sale_price', '1')),
  'shop_item_not_found'), '3) another shop''s thing cannot be changed');
select pg_temp.check(pg_temp.fails(format('select public.seller_delete_shop_item(%L)',
  (select id from ids where name = 'tent')), 'shop_item_not_found'), '3) … nor deleted');
select pg_temp.check(pg_temp.fails(format('select public.seller_set_shop_item_active(%L, false)',
  (select id from ids where name = 'tent')), 'shop_item_not_found'), '3) … nor hidden');
select pg_temp.check(pg_temp.fails(format('select public.seller_submit_shop_item(%L)',
  (select id from ids where name = 'tent')), 'shop_item_not_found'), '3) … nor sent');
select pg_temp.check(pg_temp.fails(format('select public.seller_set_shop_request_status(%L, %L)',
  (select id from ids where name = 'req-tent'), 'accepted'), 'shop_request_not_found'),
  '3) another shop''s request cannot be answered');
select pg_temp.check(pg_temp.fails($$select public.admin_shop_overview()$$, 'moderator_only'),
  '3) a shop is not the staff');
select pg_temp.check(pg_temp.fails($$select public.admin_shop_requests()$$, 'moderator_only'),
  '3) … and does not read all the requests');
select pg_temp.owner();
select pg_temp.check(
  (select i.title_ru = 'Палатка' and i.is_active from public.shop_items i where i.id = (select id from ids where name = 'tent'))
    and (select r.status = 'new' from public.shop_requests r where r.id = (select id from ids where name = 'req-tent')),
  '3) the other shop''s thing and request are untouched');

-- The shop answers its own request.
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.fails(format('select public.seller_set_shop_request_status(%L, %L)',
  (select id from ids where name = 'req-bag'), 'rejected'), 'shop_reason_required'),
  '3) the shop rejects only with a reason');
select pg_temp.check(pg_temp.fails(format('select public.seller_set_shop_request_status(%L, %L)',
  (select id from ids where name = 'req-bag'), 'done'), 'shop_request_transition'), '3) new → done: refused');
select public.seller_set_shop_request_status((select id from ids where name = 'req-bag'), 'accepted', 'Заберите до 18:00');
select public.seller_set_shop_request_status((select id from ids where name = 'req-bag'), 'done');
select pg_temp.owner();
select pg_temp.check(
  (select r.status = 'done' and r.seller_note = 'Заберите до 18:00' and r.status_at is not null
    from public.shop_requests r where r.id = (select id from ids where name = 'req-bag')),
  '3) confirmed, then «Выдано»; the time of the last change is kept');
select pg_temp.check(
  (select count(*) = 2 from public.telegram_shop_notifications
    where kind = 'shop_request_status' and chat_id = 880005 and data ->> 'status' in ('accepted', 'done')),
  '3) the traveller learns both in Telegram');
select pg_temp.check(
  (select count(*) = 0 from public.admin_audit_log where action like 'shop.request.%'),
  '3) a shop''s own answers are not the staff''s log');

-- A shop the staff switched off: the cabinet is for reading.
select pg_temp.act_as(pg_temp.u(1));
select public.admin_save_shop_seller((select id from ids where name = 'pereval'), jsonb_build_object(
  'name', 'Перевал', 'kind', 'rental', 'city', 'Бишкек', 'address', 'ул. Киевская, 79', 'whatsapp', '996555000033',
  'hours', '9:00–20:00', 'logo_url', pg_temp.url(3, 4), 'account', '@pereval_kg', 'slug', 'pereval',
  'is_active', false));
select pg_temp.act_as(null, 'anon');
select pg_temp.check(public.get_shop_item('pereval', 'sleeping-bag-10', 'ru') is null
  and public.get_shop_seller('pereval', 'ru') is null, '3) switched off: its things and its page leave the site');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select not (o -> 'seller' ->> 'is_active')::boolean and jsonb_array_length(o -> 'items') = 1
    from public.seller_shop_overview() o)
    and jsonb_array_length(public.seller_shop_requests()) = 1
    and (select (s ->> 'hidden')::boolean from public.get_shop_seller('pereval', 'ru') s),
  '3) … the cabinet still opens for reading');
select pg_temp.check(pg_temp.fails(format('select public.seller_set_shop_item_active(%L, false)',
  (select id from ids where name = 'bag')), 'shop_seller_inactive'), '3) … but nothing is changed');
select pg_temp.check(pg_temp.fails($$select public.seller_save_shop_item(null, '{}')$$, 'shop_seller_inactive'),
  '3) … and nothing is added');
select pg_temp.check(pg_temp.fails($$select public.seller_save_shop_profile('{}')$$, 'shop_seller_inactive'),
  '3) … the profile too');
select pg_temp.check(pg_temp.fails(format(
  'insert into storage.objects (bucket_id, name, owner) values (%L, %L, %L)',
  'shop-media', pg_temp.pic(3, 40), pg_temp.u(3)), '42501'), '3) … and no photo is uploaded');

-- ====================================================================
-- 4) A moderator does in /admin/shop all an administrator does
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select jsonb_array_length(o -> 'sellers') = 2 and jsonb_array_length(o -> 'items') = 2
      and (o ->> 'new_requests')::int = 1 and (o ->> 'new_applications')::int = 0 and (o ->> 'pending_items')::int = 0
      and (select s ->> 'account' from jsonb_array_elements(o -> 'sellers') s where s ->> 'slug' = 'pereval') = '@pereval_kg'
      and (select i ->> 'status' from jsonb_array_elements(o -> 'items') i where i ->> 'slug' = 'palatka') = 'published'
    from public.admin_shop_overview() o),
  '4) the overview: shops, things with their status, what waits');
select pg_temp.check(
  (select jsonb_array_length(r) = 1 and r -> 0 ->> 'phone' = '+996 555 111 222' from public.admin_shop_requests('new') r),
  '4) the requests with the travellers'' contacts');
select public.admin_set_shop_request_status((select id from ids where name = 'req-tent'), 'accepted');
insert into ids values ('category', public.admin_save_shop_category(null, '{"name_ru": "Велосипеды", "icon": "bike"}'));
select public.admin_save_shop_seller((select id from ids where name = 'pereval'), jsonb_build_object(
  'name', 'Перевал', 'kind', 'rental', 'city', 'Бишкек', 'address', 'ул. Киевская, 79', 'whatsapp', '996555000033',
  'hours', '9:00–20:00', 'logo_url', pg_temp.url(3, 4), 'account', '@pereval_kg', 'slug', 'pereval',
  'is_active', true));
-- The staff change a shop's thing as it is on the site, without moderation.
select public.admin_save_shop_item((select id from ids where name = 'bag'), jsonb_build_object(
  'seller_id', (select id from ids where name = 'pereval'),
  'category_id', (select id from ids where name = 'cat-sleeping'), 'title_ru', 'Спальник зимний −10 °C',
  'rent_price_day', '350', 'photos', jsonb_build_array(pg_temp.url(3, 2)), 'slug', 'sleeping-bag-10'));
select pg_temp.act_as(null, 'anon');
select pg_temp.check(
  (select i ->> 'title' = 'Спальник зимний −10 °C' from public.get_shop_item('pereval', 'sleeping-bag-10', 'ru') i),
  '4) the moderator switches a shop on again and corrects its thing: on the site at once');
-- A thing that is not published stays off the site whatever the form says.
select pg_temp.act_as(pg_temp.u(3));
insert into ids values ('mat', (public.seller_save_shop_item(null, jsonb_build_object(
  'category_id', (select id from ids where name = 'cat-sleeping'), 'title_ru', 'Коврик', 'sale_price', '900',
  'photos', jsonb_build_array(pg_temp.url(3, 2)))) ->> 'id')::uuid);
select pg_temp.act_as(pg_temp.u(2));
select public.admin_save_shop_item((select id from ids where name = 'mat'), jsonb_build_object(
  'seller_id', (select id from ids where name = 'pereval'),
  'category_id', (select id from ids where name = 'cat-sleeping'), 'title_ru', 'Коврик туристический',
  'sale_price', '900', 'photos', jsonb_build_array(pg_temp.url(3, 2)), 'is_active', true));
select pg_temp.owner();
select pg_temp.check(
  (select i.status = 'draft' and not i.is_active and i.title_ru = 'Коврик туристический'
    from public.shop_items i where i.id = (select id from ids where name = 'mat')),
  '4) the staff may correct a draft; it stays a draft');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  public.admin_delete_shop_item((select id from ids where name = 'mat')) = array[pg_temp.url(3, 2)],
  '4) the moderator deletes a thing');
select pg_temp.owner();
select pg_temp.check(
  (select count(*) filter (where action = 'shop.request.accepted') = 1
      and count(*) filter (where action = 'shop.category.create') = 1
      and count(*) filter (where action = 'shop.seller.create') = 1
      and count(*) filter (where action = 'shop.seller.update') = 1
      and count(*) filter (where action = 'shop.item.create') = 1
      and count(*) filter (where action = 'shop.item.update') = 2
      and count(*) filter (where action = 'shop.item.delete') = 1
      and count(*) filter (where action = 'shop.item.approve') = 1
      and count(*) filter (where action = 'shop.item.reject') = 1
      and count(*) filter (where action = 'shop.item.edit_approve') = 1
      and count(*) filter (where action = 'shop.item.edit_reject') = 1
    from public.admin_audit_log where admin_id = pg_temp.u(2) and action like 'shop.%' and action not like 'shop.application.%'),
  '4) everything the moderator did is in the log');

-- ====================================================================
-- 5) The Telegram queue: an old telegram-notify gets only what it can write
-- ====================================================================
select pg_temp.act_as(null, 'service_role');
select pg_temp.check(
  (select jsonb_array_length(b) > 0
      and (select bool_and(j ->> 'kind' in ('shop_request_new', 'shop_request_status')) from jsonb_array_elements(b) j)
    from public.telegram_shop_claim(50) b),
  '5) without the list of kinds: only the requests'' messages');
select pg_temp.check(
  (select jsonb_array_length(b) = 5
      and (select count(*) from jsonb_array_elements(b) j where j ->> 'kind' = 'shop_application_result') = 1
      and (select count(*) from jsonb_array_elements(b) j where j ->> 'kind' = 'shop_item_reviewed') = 4
      and (select bool_and((j ->> 'shop')::boolean) from jsonb_array_elements(b) j)
    from public.telegram_shop_claim(50, array['shop_request_new', 'shop_request_status',
      'shop_application_result', 'shop_item_reviewed']) b),
  '5) with it: the application''s result and the four moderation results');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.fails($$select public.telegram_shop_claim(20, null)$$, '42501'), '5) a shop cannot take the queue');

rollback;
