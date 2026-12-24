-- Tests for deleting a whole shop — supabase/migrations/20261129013000_cc_shop_delete.sql
-- and 20261201162000_cc_shop_restore_owner.sql (docs/shop.md, «Удалить
-- магазин»; docs/trash.md; health audit HA-0045).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_shop_delete_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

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

create function pg_temp.fails(_sql text, _code text) returns boolean language plpgsql as $$
begin
  execute _sql;
  return false;
exception when others then
  return sqlerrm like _code || ':%' or sqlstate = _code;
end $$;

-- …01 an admin, …02 a moderator, …03 the shop's account (with the bot), …04 a
-- traveller, …05 the second shop's account.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7f000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
-- Shops: …01 «Перевал» (requests), …02 «Тундук» (none).
create function pg_temp.s(_n integer) returns uuid language sql immutable as $$
  select ('7f100000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.i(_n integer) returns uuid language sql immutable as $$
  select ('7f200000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.r(_n integer) returns uuid language sql immutable as $$
  select ('7f300000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.pic(_file text) returns text language sql immutable as $$
  select 'https://files.test/storage/v1/object/public/shop-media/' || pg_temp.u(3) || '/' || _file $$;
create function pg_temp.trash_of(_shop uuid) returns uuid language sql security definer as $$
  select id from public.trash where kind = 'shop' and entity_id = _shop $$;
create function pg_temp.shop_messages(_kind text) returns bigint language sql security definer as $$
  select count(*) from public.telegram_shop_notifications where kind = _kind $$;

delete from public.telegram_shop_notifications;
delete from public.storage_purge;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'shopdel-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 5) n;
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id = pg_temp.u(2);
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
  (pg_temp.u(3), 880003, 880003, true),
  (pg_temp.u(4), 880004, 880004, true);
insert into public.shop_sellers (id, slug, name, kind, city, address, phone, whatsapp, logo_url, user_id, is_active) values
  (pg_temp.s(1), 'shopdel-pereval', 'Перевал', 'rental', 'Бишкек', 'ул. Киевская, 77', '+996555000003',
    '996555000003', pg_temp.pic('logo.webp'), pg_temp.u(3), true),
  (pg_temp.s(2), 'shopdel-tunduk', 'Тундук', 'shop', 'Ош', null, null, null, null, pg_temp.u(5), true);
insert into public.shop_items (id, seller_id, category_id, slug, title_ru, sale_price, photos, is_active, status) values
  (pg_temp.i(1), pg_temp.s(1), (select id from public.shop_categories order by sort_order limit 1),
    'lamp', 'Фонарь', 1200, array[pg_temp.pic('lamp.webp')], true, 'published'),
  (pg_temp.i(2), pg_temp.s(1), (select id from public.shop_categories order by sort_order limit 1),
    'tent', 'Палатка', 9000, array[pg_temp.pic('tent.webp')], true, 'published'),
  (pg_temp.i(3), pg_temp.s(2), (select id from public.shop_categories order by sort_order limit 1),
    'mug', 'Кружка', 300, '{}', true, 'published');
insert into public.shop_requests (id, item_id, seller_id, user_id, item_title, mode, quantity, name, phone,
  price, total, status, status_at) values
  (pg_temp.r(1), pg_temp.i(1), pg_temp.s(1), pg_temp.u(4), 'Фонарь', 'buy', 1, 'Айжан', '+996555000004', 1200, 1200,
    'new', now()),
  (pg_temp.r(2), pg_temp.i(2), pg_temp.s(1), pg_temp.u(4), 'Палатка', 'buy', 1, 'Айжан', '+996555000004', 9000, 9000,
    'accepted', now()),
  (pg_temp.r(3), pg_temp.i(1), pg_temp.s(1), pg_temp.u(4), 'Фонарь', 'buy', 1, 'Айжан', '+996555000004', 1200, 1200,
    'done', now() - interval '1 day'),
  (pg_temp.r(4), pg_temp.i(1), pg_temp.s(1), pg_temp.u(4), 'Фонарь', 'buy', 1, 'Айжан', '+996555000004', 1200, 1200,
    'done', now() - interval '1 day');
insert into public.shop_reviews (seller_id, request_id, user_id, item_title, rating, text)
values (pg_temp.s(1), pg_temp.r(3), pg_temp.u(4), 'Фонарь', 5, 'Хороший фонарь, всё честно.');
-- A thing of the shop already in the trash.
select pg_temp.act_as(pg_temp.u(1));
select public.admin_delete_shop_item(pg_temp.i(2));
select pg_temp.owner();
delete from public.telegram_shop_notifications;

-- ====================================================================
-- 1) Who may delete
-- ====================================================================
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.fails(format('select public.staff_delete_shop(%L, %L)', pg_temp.s(1), 'Обман'), '42501'),
  '1) a traveller cannot');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.fails(format('select public.staff_delete_shop(%L, %L)', pg_temp.s(1), 'Обман'), '42501'),
  '1) nor the shop itself');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.fails(format('select public.staff_delete_shop(%L, %L)', pg_temp.s(1), 'Обман'), '42501'),
  '1) nor a guest');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails(format('select public.staff_delete_shop(%L, %L)', pg_temp.s(1), ' a '), 'shop_reason_required'),
  '1) a reason is needed');

-- ====================================================================
-- 2) A moderator deletes: hidden, requests closed, the owner told
-- ====================================================================
select pg_temp.check(public.staff_delete_shop(pg_temp.s(1), 'Продавал подделки под видом брендов') = 2,
  '2) the moderator deletes the shop: two open requests closed');
select pg_temp.check(pg_temp.fails(format('select public.staff_delete_shop(%L, %L)', pg_temp.s(1), 'Ещё раз'), 'shop_already_deleted'),
  '2) not twice');
select pg_temp.owner();
select pg_temp.check(
  (select not s.is_active and s.deleted_at is not null and s.deleted_reason = 'Продавал подделки под видом брендов'
   from public.shop_sellers s where s.id = pg_temp.s(1)),
  '2) the shop is hidden, with the reason');
select pg_temp.check(
  (select t.purge_after > now() + interval '13 days' and not t.by_owner and t.deleted_by = pg_temp.u(2)
     and t.owner_id = pg_temp.u(3) and (t.data ->> 'is_active')::boolean
   from public.trash t where t.kind = 'shop' and t.entity_id = pg_temp.s(1)),
  '2) in the trash for 14 days, deleted by the team');
select pg_temp.check(
  (select string_agg(r.status, ',' order by r.id) = 'rejected,rejected,done,done'
     and bool_and(r.status = 'done' or r.seller_note like 'Магазин удалён%')
   from public.shop_requests r where r.seller_id = pg_temp.s(1)),
  '2) open requests are rejected with a note; the done ones stay');
select pg_temp.check(pg_temp.shop_messages('shop_request_status') = 2, '2) the traveller is told of each');
select pg_temp.check(
  (select count(*) = 1 and bool_and(n.data ->> 'reason' = 'Продавал подделки под видом брендов'
     and n.data ->> 'seller_name' = 'Перевал')
   from public.telegram_shop_notifications n where n.kind = 'shop_deleted' and n.user_id = pg_temp.u(3)),
  '2) the shop''s account is told why');
update public.shop_sellers set is_active = true where id = pg_temp.s(1);
select pg_temp.check((select not is_active from public.shop_sellers where id = pg_temp.s(1)),
  '2) it cannot be switched on while deleted');
select pg_temp.check(
  not exists (select 1 from public.shop_items i join public.shop_sellers s on s.id = i.seller_id
              where s.id = pg_temp.s(1) and s.is_active),
  '2) its things are off the site with it');

-- What the shop and the traveller see.
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select d ->> 'reason' = 'Продавал подделки под видом брендов' and (d ->> 'purge_after') is not null
   from public.my_shop_deleted() d),
  '2) the cabinet knows it was deleted and when it is wiped out');
select pg_temp.check(pg_temp.fails(format('select public.trash_restore(%L)', pg_temp.trash_of(pg_temp.s(1))), 'trash_not_yours'),
  '2) the shop cannot bring itself back');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(public.my_shop_deleted() is null, '2) another shop is not deleted');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(
  (select bool_and((x -> 'seller' ->> 'deleted')::boolean) and not bool_or((x ->> 'can_review')::boolean)
   from jsonb_array_elements(public.my_shop_requests('ru')) x where x -> 'seller' ->> 'name' = 'Перевал'),
  '2) the traveller''s requests say the shop is deleted; no review on it');
-- The base says the same as can_review and can_edit (health audit HA-0051).
select pg_temp.check((select bool_and(not (x -> 'review' ->> 'can_edit')::boolean)
    from jsonb_array_elements(public.my_shop_requests('ru')) x where jsonb_typeof(x -> 'review') = 'object'),
  '2) …and the review left before is not edited');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_review(%L, 1, %L)', pg_temp.r(4), 'Уже закрылись, а жаль'),
  'shop_review_shop_deleted'), '2) a review of a deleted shop is refused by the base too');
select pg_temp.check(pg_temp.fails(format('select public.update_shop_review(%L, 1, %L)',
    (select x -> 'review' ->> 'id' from jsonb_array_elements(public.my_shop_requests('ru')) x where x ->> 'id' = pg_temp.r(3)::text),
    'Передумал: всё плохо'), 'shop_review_shop_deleted'), '2) …and so is a change of the review left before');

-- ====================================================================
-- 3) The team brings it back
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select (t ->> 'reason') = 'Продавал подделки под видом брендов' and (t ->> 'items')::int = 1
   from jsonb_array_elements(public.staff_trash()) t where t ->> 'kind' = 'shop'),
  '3) the trash shows the shop with its reason and things');
select public.trash_restore(pg_temp.trash_of(pg_temp.s(1)));
select pg_temp.owner();
select pg_temp.check(
  (select s.is_active and s.deleted_at is null and s.deleted_reason is null from public.shop_sellers s where s.id = pg_temp.s(1))
    and pg_temp.trash_of(pg_temp.s(1)) is null,
  '3) restored as it was');
select pg_temp.check(
  (select count(*) = 2 from public.shop_requests r where r.seller_id = pg_temp.s(1) and r.status = 'rejected'),
  '3) the closed requests stay closed');

-- ====================================================================
-- 4) Wiped out: things, reviews, files; with requests — only the name
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select public.staff_delete_shop(pg_temp.s(1), 'Повторное нарушение');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails(format('select public.trash_purge_now(%L)', pg_temp.trash_of(pg_temp.s(1))), '42501'),
  '4) a moderator cannot wipe it out at once');
select pg_temp.act_as(pg_temp.u(1));
select public.trash_purge_now(pg_temp.trash_of(pg_temp.s(1)));
select pg_temp.owner();
select pg_temp.check(
  (select s.name = 'Перевал' and s.purged_at is not null and s.user_id is null and s.phone is null
     and s.whatsapp is null and s.address is null and s.logo_url is null and not s.is_active
   from public.shop_sellers s where s.id = pg_temp.s(1)),
  '4) with requests: only the name is left, nobody''s account, no contacts');
select pg_temp.check(
  not exists (select 1 from public.shop_items where seller_id = pg_temp.s(1))
    and not exists (select 1 from public.shop_reviews where seller_id = pg_temp.s(1))
    and not exists (select 1 from public.trash where seller_id = pg_temp.s(1)),
  '4) its things, the thing in the trash and the reviews are gone');
select pg_temp.check(
  (select array_agg(path order by path) = array[pg_temp.u(3) || '/lamp.webp', pg_temp.u(3) || '/logo.webp',
     pg_temp.u(3) || '/tent.webp']
   from public.storage_purge where bucket = 'shop-media'),
  '4) the logo and the photos go to the files'' queue');
select pg_temp.check(
  (select count(*) = 4 from public.shop_requests r where r.seller_id = pg_temp.s(1)),
  '4) the traveller''s requests stay');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select s -> 'seller' = 'null'::jsonb from public.my_shop_state() s) and public.my_shop_deleted() is null,
  '4) the account is not a shop any more');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails(format('select public.staff_delete_shop(%L, %L)', pg_temp.s(1), 'Снова'), 'shop_seller_not_found'),
  '4) what is left cannot be deleted again');

-- Without requests: the row is gone, after 14 days by trash_daily.
select public.staff_delete_shop(pg_temp.s(2), 'Пустой магазин-дубль');
select pg_temp.owner();
update public.trash set purge_after = now() - interval '1 minute' where kind = 'shop' and entity_id = pg_temp.s(2);
select public.trash_daily();
select pg_temp.check(not exists (select 1 from public.shop_sellers where id = pg_temp.s(2))
    and not exists (select 1 from public.shop_items where id = pg_temp.i(3)),
  '4) without requests the shop is gone entirely, in time');

-- ====================================================================
-- 5) Two days before: the shop is warned
-- ====================================================================
insert into public.shop_sellers (id, slug, name, kind, user_id, is_active)
values (pg_temp.s(3), 'shopdel-third', 'Третий', 'shop', pg_temp.u(3), true);
select pg_temp.act_as(pg_temp.u(1));
select public.staff_delete_shop(pg_temp.s(3), 'Проверка предупреждения');
select pg_temp.owner();
update public.trash set purge_after = now() + interval '1 day' where kind = 'shop' and entity_id = pg_temp.s(3);
select public.trash_daily();
select pg_temp.check(
  (select count(*) = 1 and bool_and(n.data ->> 'title' = 'Третий' and n.data ->> 'by' = 'staff')
   from public.telegram_shop_notifications n where n.kind = 'shop_purge_soon'),
  '5) «будет стёрт через 2 дня» to the shop');

-- ====================================================================
-- 6) Rights
-- ====================================================================
select pg_temp.check(
  not has_function_privilege('anon', 'public.staff_delete_shop(uuid, text)', 'execute')
    and has_function_privilege('authenticated', 'public.staff_delete_shop(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'public.my_shop_deleted()', 'execute')
    and not has_function_privilege('authenticated', 'public._trash_purge(public.trash)', 'execute'),
  '6) who may call what');

-- ====================================================================
-- 7) «Вернуть» looks at the shop's account as it is now (HA-0045)
-- ====================================================================
-- …06 blocked while its shop is in the trash, …07 deletes the account then,
-- …08 blocked before the shop was deleted and unblocked after, …09 a shop the
-- team had switched off; shop …10 has no account.
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'shopdel-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(6, 9) n;
insert into public.shop_sellers (id, slug, name, kind, user_id, is_active) values
  (pg_temp.s(6), 'shopdel-six', 'Шестой', 'shop', pg_temp.u(6), true),
  (pg_temp.s(7), 'shopdel-seven', 'Седьмой', 'shop', pg_temp.u(7), true),
  (pg_temp.s(8), 'shopdel-eight', 'Восьмой', 'shop', pg_temp.u(8), true),
  (pg_temp.s(9), 'shopdel-nine', 'Девятый', 'shop', pg_temp.u(9), false),
  (pg_temp.s(10), 'shopdel-ten', 'Десятый', 'shop', null, true);
insert into public.shop_items (id, seller_id, category_id, slug, title_ru, sale_price, photos, is_active, status)
select pg_temp.i(n), pg_temp.s(n), (select id from public.shop_categories order by sort_order limit 1),
  'thing-' || n, 'Вещь ' || n, 500, '{}', true, 'published'
from generate_series(6, 10) n;
create function pg_temp.shop(_n integer) returns public.shop_sellers language sql security definer as $$
  select s from public.shop_sellers s where s.id = pg_temp.s(_n) $$;
create function pg_temp.restore(_n integer) returns jsonb language plpgsql as $$
declare
  _r jsonb;
begin
  perform pg_temp.act_as(pg_temp.u(2));
  select public.trash_restore(pg_temp.trash_of(pg_temp.s(_n))) into _r;
  perform pg_temp.owner();
  return _r;
end $$;
-- What a guest sees of the shop: its page and its things in the search.
create function pg_temp.on_site(_slug text) returns boolean language plpgsql as $$
declare
  _seen boolean;
begin
  perform pg_temp.act_as(null, 'anon');
  select public.get_shop_seller(_slug) is not null into _seen;
  perform pg_temp.owner();
  return _seen;
end $$;

-- The eighth: blocked first — its shop is off because of the block.
update public.profiles set status = 'blocked' where id = pg_temp.u(8);
select pg_temp.check((pg_temp.shop(8)).is_active = false and (pg_temp.shop(8)).blocked_off,
  '7) a blocked account''s shop is off with blocked_off (as before)');

select pg_temp.act_as(pg_temp.u(2));
select public.staff_delete_shop(pg_temp.s(n), 'Проверка возврата') from generate_series(6, 10) n;
select pg_temp.owner();
select pg_temp.check(
  (select data ->> 'is_active' = 'true' and data ->> 'blocked_off' = 'false' and data ->> 'had_owner' = 'true'
   from public.trash where kind = 'shop' and entity_id = pg_temp.s(6))
  and (select data ->> 'is_active' = 'false' and data ->> 'blocked_off' = 'true'
   from public.trash where kind = 'shop' and entity_id = pg_temp.s(8))
  and (select data ->> 'had_owner' = 'false' from public.trash where kind = 'shop' and entity_id = pg_temp.s(10)),
  '7) the trash remembers «shown», blocked_off and whether the shop had an account');

-- While the shops lie in the trash: one account is blocked, one deleted, one unblocked.
update public.profiles set status = 'blocked' where id = pg_temp.u(6);
select pg_temp.act_as(pg_temp.u(7));
select public.delete_own_account();
select pg_temp.owner();
update public.profiles set status = 'active' where id = pg_temp.u(8);
select pg_temp.check(
  (pg_temp.shop(6)).blocked_off = false and (pg_temp.shop(7)).user_id is null
    and not (pg_temp.shop(6)).is_active and not (pg_temp.shop(7)).is_active and not (pg_temp.shop(8)).is_active,
  '7) in the trash the block and the deletion leave no note on the shop: «Вернуть» must look itself');

-- The account is blocked now.
select pg_temp.check(pg_temp.restore(6) ->> 'hidden' = 'owner_blocked', '7) blocked account: the answer says why the shop is hidden');
select pg_temp.check((pg_temp.shop(6)).deleted_at is null and not (pg_temp.shop(6)).is_active and (pg_temp.shop(6)).blocked_off,
  '7) …the shop is back, off, with blocked_off');
select pg_temp.check(not pg_temp.on_site('shopdel-six'), '7) …and not on the site');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.fails(format(
  $q$select public.submit_shop_request(%L, 'buy', null, null, 1, null, 'Айжан', '+996555000004', null, null, 'ru')$q$,
  pg_temp.i(6)), 'shop_item_unavailable'), '7) …and takes no request');
select pg_temp.owner();
select pg_temp.check(
  (select new_value ->> 'hidden' = 'owner_blocked' from public.admin_audit_log
   where action = 'trash.restore' and entity_id = pg_temp.s(6) order by created_at desc limit 1),
  '7) …the journal says so too');
update public.profiles set status = 'active' where id = pg_temp.u(6);
select pg_temp.check((pg_temp.shop(6)).is_active and not (pg_temp.shop(6)).blocked_off and pg_temp.on_site('shopdel-six'),
  '7) unblocking the account switches the restored shop on');

-- The account was deleted.
select pg_temp.check(pg_temp.restore(7) ->> 'hidden' = 'owner_deleted', '7) deleted account: the answer says why');
select pg_temp.check((pg_temp.shop(7)).deleted_at is null and not (pg_temp.shop(7)).is_active
    and not (pg_temp.shop(7)).blocked_off and not pg_temp.on_site('shopdel-seven'),
  '7) …the shop is back without an account and off, as delete_own_account leaves a shop');

-- Blocked, deleted, unblocked, restored: nothing keeps it hidden.
select pg_temp.check(pg_temp.restore(8) -> 'hidden' is null, '7) unblocked meanwhile: nothing to say');
select pg_temp.check((pg_temp.shop(8)).is_active and not (pg_temp.shop(8)).blocked_off and pg_temp.on_site('shopdel-eight'),
  '7) …a shop that was off only because of the block is shown again');

-- Switched off by the team before it was deleted: stays off.
select pg_temp.check(pg_temp.restore(9) -> 'hidden' is null and not (pg_temp.shop(9)).is_active
    and not (pg_temp.shop(9)).blocked_off, '7) a shop the team had switched off comes back off');

-- A shop without an account comes back as it was.
select pg_temp.check(pg_temp.restore(10) -> 'hidden' is null and (pg_temp.shop(10)).is_active
    and pg_temp.on_site('shopdel-ten'), '7) a shop that never had an account comes back shown');

-- A shop deleted before this migration: the note is added by the migration.
select pg_temp.act_as(pg_temp.u(2));
select public.staff_delete_shop(pg_temp.s(6), 'Ещё раз');
select pg_temp.owner();
update public.trash set data = data - 'blocked_off' - 'had_owner' where kind = 'shop' and entity_id = pg_temp.s(6);
\ir ../migrations/20261201162000_cc_shop_restore_owner.sql
select pg_temp.check(
  (select data ->> 'blocked_off' = 'false' and data ->> 'had_owner' = 'true' and data ->> 'is_active' = 'true'
   from public.trash where kind = 'shop' and entity_id = pg_temp.s(6)),
  '7) the migration notes blocked_off and had_owner on the shops already in the trash');
select pg_temp.check(pg_temp.restore(6) -> 'hidden' is null and (pg_temp.shop(6)).is_active,
  '7) …and such a shop of an active account comes back shown');

rollback;
