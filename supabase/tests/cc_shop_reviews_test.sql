-- Tests for the rating of a shop in «Всё для туристов» —
-- supabase/migrations/20261120140000_cc_shop_reviews.sql (docs/shop.md,
-- «Рейтинг и отзывы»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_shop_reviews_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

\ir ../migrations/20261120140000_cc_shop_reviews.sql
\ir ../migrations/20261120140000_cc_shop_reviews.sql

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

-- …01 an admin, …02 a moderator (not an admin), …03 the shop «Перевал»,
-- …04 another shop, …05 and …06 travellers, …07 a passer-by.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('5a000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
-- A request of traveller _n: …r(5, 1).
create function pg_temp.r(_n integer, _k integer) returns uuid language sql immutable as $$
  select ('5b00000' || _n || '-0000-4000-8000-' || lpad(_k::text, 12, '0'))::uuid $$;

delete from public.telegram_shop_notifications;
delete from public.shop_requests;
delete from public.shop_items;
delete from public.shop_seller_applications;
delete from public.shop_sellers;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'sr-' || n || '@test.kg',
  jsonb_build_object('name', (array['Админ', 'Модератор', 'Бакыт Асанов', 'Нурлан', 'Айжан Тестова', 'Эрмек', 'Прохожий'])[n]), now()
from generate_series(1, 7) n;
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id = pg_temp.u(2);
update public.profiles set username = 'pereval_kg' where id = pg_temp.u(3);
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
  (pg_temp.u(3), 890003, 890003, true);

insert into public.shop_sellers (id, slug, name, kind, city, whatsapp, user_id, is_active, sort_order) values
  ('5c000000-0000-4000-8000-000000000001', 'pereval', 'Перевал', 'rental', 'Бишкек', '996555000003', pg_temp.u(3), true, 1),
  ('5c000000-0000-4000-8000-000000000002', 'tunduk', 'Тундук', 'shop', 'Каракол', '996555000004', pg_temp.u(4), true, 2);
insert into public.shop_items (id, seller_id, category_id, slug, title_ru, rent_price_day, sale_price, is_active) values
  ('5d000000-0000-4000-8000-000000000001', '5c000000-0000-4000-8000-000000000001',
    (select id from public.shop_categories where slug = 'sleeping'), 'bag', 'Спальник −10°', 300, null, true),
  ('5d000000-0000-4000-8000-000000000002', '5c000000-0000-4000-8000-000000000002',
    (select id from public.shop_categories where slug = 'tents'), 'tent', 'Палатка', null, 12000, true);

-- Requests: handed over (two travellers and one long ago), accepted only, the shop's own, another shop's.
insert into public.shop_requests (id, item_id, seller_id, user_id, item_title, mode, quantity, name, phone,
  price, total, status, status_at) values
  (pg_temp.r(5, 1), '5d000000-0000-4000-8000-000000000001', '5c000000-0000-4000-8000-000000000001', pg_temp.u(5),
    'Спальник −10°', 'buy', 1, 'Айжан', '+996555000005', 300, 300, 'done', now() - interval '2 days'),
  (pg_temp.r(5, 2), '5d000000-0000-4000-8000-000000000001', '5c000000-0000-4000-8000-000000000001', pg_temp.u(5),
    'Спальник −10°', 'buy', 1, 'Айжан', '+996555000005', 300, 300, 'accepted', now() - interval '1 day'),
  (pg_temp.r(5, 3), '5d000000-0000-4000-8000-000000000001', '5c000000-0000-4000-8000-000000000001', pg_temp.u(5),
    'Спальник −10°', 'buy', 1, 'Айжан', '+996555000005', 300, 300, 'done', now() - interval '61 days'),
  (pg_temp.r(5, 4), '5d000000-0000-4000-8000-000000000002', '5c000000-0000-4000-8000-000000000002', pg_temp.u(5),
    'Палатка', 'buy', 1, 'Айжан', '+996555000005', 12000, 12000, 'done', now() - interval '3 days'),
  (pg_temp.r(6, 1), '5d000000-0000-4000-8000-000000000001', '5c000000-0000-4000-8000-000000000001', pg_temp.u(6),
    'Спальник −10°', 'buy', 1, 'Эрмек', '+996555000006', 300, 300, 'done', now() - interval '5 days'),
  (pg_temp.r(3, 1), '5d000000-0000-4000-8000-000000000001', '5c000000-0000-4000-8000-000000000001', pg_temp.u(3),
    'Спальник −10°', 'buy', 1, 'Бакыт', '+996555000003', 300, 300, 'done', now() - interval '1 day');

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated, anon;

-- ====================================================================
-- 1) A review: who, when, how
-- ====================================================================
select pg_temp.act_as(null, 'anon');
do $$
declare
  _t text;
begin
  foreach _t in array array['shop_reviews', 'shop_review_reports'] loop
    begin
      execute format('select 1 from public.%I limit 1', _t);
      raise exception 'no error';
    exception when insufficient_privilege then
      perform pg_temp.check(true, '1) a guest cannot read ' || _t);
    end;
  end loop;
end $$;
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_review(%L, 5)', pg_temp.r(5, 1)), '42501'),
  '1) a guest cannot leave a review');
select pg_temp.check(
  (select (s ->> 'rating_count')::int = 0 and (s ->> 'rating_avg')::numeric = 0 and s -> 'reviews' = '[]'::jsonb
    from public.get_shop_seller('pereval', 'ru') s),
  '1) a shop with no reviews: zero, an empty list');

select pg_temp.act_as(pg_temp.u(5));
do $$
begin
  perform 1 from public.shop_reviews limit 1;
  raise exception 'no error';
exception when insufficient_privilege then
  perform pg_temp.check(true, '1) a signed-in person cannot read the table either');
end $$;
select pg_temp.check(
  (select (m -> 0 ->> 'can_review')::boolean is false and m -> 0 -> 'review' = 'null'::jsonb
    from (select jsonb_path_query_array(public.my_shop_requests('ru'), '$[*] ? (@.status == "accepted")') as m) x),
  '1) a request that is only accepted: no review yet');
select pg_temp.check(
  (select count(*) = 2 from jsonb_array_elements(public.my_shop_requests('ru')) q where (q ->> 'can_review')::boolean),
  '1) «Оставить отзыв» is offered for the two things handed over within 60 days');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_review(%L, 5)', pg_temp.r(5, 2)),
  'shop_review_not_done'), '1) not handed over yet: refused');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_review(%L, 5)', pg_temp.r(5, 3)),
  'shop_review_too_late'), '1) handed over more than 60 days ago: refused');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_review(%L, 5)', pg_temp.r(6, 1)),
  'shop_review_request_not_found'), '1) another traveller''s request: refused');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_review(%L, 0)', pg_temp.r(5, 1)),
  'shop_review_invalid_rating'), '1) no stars: refused');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_review(%L, 6)', pg_temp.r(5, 1)),
  'shop_review_invalid_rating'), '1) six stars: refused');
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_review(%L, 5, %L)', pg_temp.r(5, 1), 'Хорошо'),
  'shop_review_invalid_text'), '1) a text shorter than 20 characters: refused');

insert into ids values ('a', public.submit_shop_review(pg_temp.r(5, 1), 5, '  Спальник тёплый и чистый, выдали быстро.  ', 'en'));
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_review(%L, 4)', pg_temp.r(5, 1)),
  'shop_review_duplicate'), '1) one review a request');
select pg_temp.check(
  (select m -> 'review' ->> 'rating' = '5' and (m -> 'review' ->> 'can_edit')::boolean
      and not (m ->> 'can_review')::boolean and m -> 'review' ->> 'text' = 'Спальник тёплый и чистый, выдали быстро.'
    from jsonb_array_elements(public.my_shop_requests('ru')) m where m ->> 'id' = pg_temp.r(5, 1)::text),
  '1) the traveller sees their review by the request; the text is trimmed');

-- The shop's own account cannot rate its shop.
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.fails(format('select public.submit_shop_review(%L, 5)', pg_temp.r(3, 1)),
  'shop_review_own'), '1) a shop cannot rate itself');
select pg_temp.check(
  (select not (m ->> 'can_review')::boolean from jsonb_array_elements(public.my_shop_requests('ru')) m
    where m ->> 'id' = pg_temp.r(3, 1)::text),
  '1) … and is not offered to');

-- Stars only, no text.
select pg_temp.act_as(pg_temp.u(6));
insert into ids values ('b', public.submit_shop_review(pg_temp.r(6, 1), 2));
select pg_temp.owner();
select pg_temp.check(
  (select v.text is null and v.rating = 2 and v.lang = 'ru' and v.item_title = 'Спальник −10°'
    from public.shop_reviews v where v.id = (select id from ids where name = 'b')),
  '1) stars without a text are a review');

-- ====================================================================
-- 2) The rating and the site
-- ====================================================================
select pg_temp.check(
  (select s.rating_avg = 3.5 and s.rating_count = 2 from public.shop_sellers s where s.slug = 'pereval')
    and (select s.rating_count = 0 from public.shop_sellers s where s.slug = 'tunduk'),
  '2) the shop''s average and count are kept; the other shop is untouched');
select pg_temp.check(
  (select count(*) = 2
      and count(*) filter (where chat_id = 890003 and data ->> 'rating' = '5'
        and data ->> 'text' = 'Спальник тёплый и чистый, выдали быстро.' and data ->> 'item_title' = 'Спальник −10°') = 1
    from public.telegram_shop_notifications where kind = 'shop_review_new'),
  '2) the shop learns of each review in Telegram');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(
  (select (s ->> 'rating_avg')::numeric = 3.5 and (s ->> 'rating_count')::int = 2
      and jsonb_array_length(s -> 'reviews') = 2
      and (select count(*) from jsonb_array_elements(s -> 'reviews') v
        where v ->> 'author' = 'Айжан' and v ->> 'item_title' = 'Спальник −10°' and v ->> 'lang' = 'en') = 1
      and s::text not like '%Тестова%' and s::text not like '%sr-5@%' and s::text not like '%user_id%'
    from public.get_shop_seller('pereval', 'ru') s),
  '2) the shop''s page: the rating and the reviews, the author by the first name only');
select pg_temp.check(
  (select (r -> 'items' -> 0 ->> 'seller_rating')::numeric = 3.5 and (r -> 'items' -> 0 ->> 'seller_reviews')::int = 2
    from public.search_shop_items('ru', 'sleeping') r)
    and (select (i -> 'seller' ->> 'rating_avg')::numeric = 3.5 from public.get_shop_item('pereval', 'bag', 'ru') i)
    and (select (h -> 'sellers' -> 0 ->> 'rating_count')::int = 2 from public.get_shop_home('ru') h),
  '2) a card, a thing''s page and the list of shops carry the rating');

-- The author changes the review within 7 days.
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(pg_temp.fails(format('select public.update_shop_review(%L, 5)', (select id from ids where name = 'a')),
  'shop_review_not_found'), '2) another traveller''s review cannot be changed');
select public.update_shop_review((select id from ids where name = 'b'), 4, 'Всё в порядке, но молния заедает.');
select pg_temp.owner();
select pg_temp.check(
  (select s.rating_avg = 4.5 and s.rating_count = 2 from public.shop_sellers s where s.slug = 'pereval'),
  '2) a changed rating changes the average');
update public.shop_reviews set created_at = now() - interval '8 days' where id = (select id from ids where name = 'b');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(pg_temp.fails(format('select public.update_shop_review(%L, 1)', (select id from ids where name = 'b')),
  'shop_review_edit_too_late'), '2) after 7 days a review is not changed');
select pg_temp.check(
  (select not (m -> 'review' ->> 'can_edit')::boolean from jsonb_array_elements(public.my_shop_requests('ru')) m
    where m ->> 'id' = pg_temp.r(6, 1)::text),
  '2) … and «Изменить» is not offered');

-- ====================================================================
-- 3) The shop answers once
-- ====================================================================
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(pg_temp.fails($$select public.seller_shop_reviews()$$, 'shop_seller_only'),
  '3) a traveller has no shop''s reviews');
select pg_temp.check(pg_temp.fails(format('select public.seller_reply_shop_review(%L, %L)',
  (select id from ids where name = 'a'), 'Спасибо!'), 'shop_seller_only'), '3) … and answers none');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.fails(format('select public.seller_reply_shop_review(%L, %L)',
  (select id from ids where name = 'a'), 'Спасибо!'), 'shop_review_not_found'), '3) another shop cannot answer the review');
select pg_temp.check((select o -> 'reviews' = '[]'::jsonb from public.seller_shop_reviews() o),
  '3) … and does not see it in its cabinet');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select (o ->> 'rating_avg')::numeric = 4.5 and jsonb_array_length(o -> 'reviews') = 2
      and not (o -> 'reviews' -> 0 ->> 'reported')::boolean
    from public.seller_shop_reviews() o),
  '3) the shop sees its reviews and its rating');
select pg_temp.check(pg_temp.fails(format('select public.seller_reply_shop_review(%L, %L)',
  (select id from ids where name = 'a'), ' '), 'shop_reply_invalid_text'), '3) an empty answer: refused');
select public.seller_reply_shop_review((select id from ids where name = 'a'), ' Спасибо, приходите ещё! ');
select pg_temp.check(pg_temp.fails(format('select public.seller_reply_shop_review(%L, %L)',
  (select id from ids where name = 'a'), 'Ещё раз спасибо'), 'shop_reply_duplicate'), '3) the answer is written once');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(
  (select count(*) = 1 from jsonb_array_elements(public.get_shop_seller('pereval', 'ru') -> 'reviews') v
    where v ->> 'reply' = 'Спасибо, приходите ещё!' and v ->> 'replied_at' is not null),
  '3) the answer is on the shop''s page');

-- ====================================================================
-- 4) Reports and the staff
-- ====================================================================
select pg_temp.check(pg_temp.fails(format('select public.report_shop_review(%L, %L)',
  (select id from ids where name = 'b'), 'spam'), '42501'), '4) a guest cannot report');
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check(pg_temp.fails(format('select public.report_shop_review(%L, %L)',
  (select id from ids where name = 'b'), 'rude'), 'shop_report_invalid_reason'), '4) an unknown reason: refused');
select pg_temp.check(pg_temp.fails(format('select public.report_shop_review(%L, %L)',
  (select id from ids where name = 'b'), 'other'), 'shop_report_comment_required'), '4) «other» needs a comment');
select public.report_shop_review((select id from ids where name = 'b'), 'off_topic', 'Не про этот магазин');
select pg_temp.check(pg_temp.fails(format('select public.report_shop_review(%L, %L)',
  (select id from ids where name = 'b'), 'spam'), 'shop_report_duplicate'), '4) one report a person');
select pg_temp.check(pg_temp.fails($$select public.staff_shop_review_reports()$$, 'moderator_only'),
  '4) a passer-by does not read the reports');
select pg_temp.check(pg_temp.fails(format('select public.staff_set_shop_review_hidden(%L, true)',
  (select id from ids where name = 'b')), 'moderator_only'), '4) … and hides nothing');
-- The shop reports too.
select pg_temp.act_as(pg_temp.u(3));
select public.report_shop_review((select id from ids where name = 'b'), 'insult');
select pg_temp.check(
  (select count(*) = 1 from jsonb_array_elements(public.seller_shop_reviews() -> 'reviews') v
    where (v ->> 'reported')::boolean and v ->> 'id' = (select id::text from ids where name = 'b')),
  '4) the shop sees which review it has reported');

-- A moderator without admin rights.
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((public.staff_shop_counts() ->> 'reports')::int = 2
  and (public.admin_shop_overview() ->> 'new_reports')::int = 2, '4) the reports are counted');
select pg_temp.check(
  (select jsonb_array_length(p) = 2 and p -> 0 ->> 'seller_name' = 'Перевал' and p -> 0 -> 'review' ->> 'rating' = '4'
      and p -> 0 -> 'review' ->> 'status' = 'published'
      and (select count(*) from jsonb_array_elements(p) x where x ->> 'reason' = 'off_topic'
        and x ->> 'comment' = 'Не про этот магазин' and x ->> 'reporter' = 'Прохожий') = 1
    from public.staff_shop_review_reports('new') p),
  '4) the moderator sees the reports with the review, the shop and who reported');
insert into ids select 'report-shop', (p ->> 'id')::uuid
from jsonb_array_elements(public.staff_shop_review_reports('new')) p where p ->> 'reason' = 'insult';
select public.staff_dismiss_shop_review_report((select id from ids where name = 'report-shop'));
select pg_temp.check(pg_temp.fails(format('select public.staff_dismiss_shop_review_report(%L)',
  (select id from ids where name = 'report-shop')), 'shop_report_handled'), '4) a dismissed report is not dismissed again');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(jsonb_array_length(public.get_shop_seller('pereval', 'ru') -> 'reviews') = 2,
  '4) a dismissed report: the review stays on the site');

select pg_temp.act_as(pg_temp.u(2));
select public.staff_set_shop_review_hidden((select id from ids where name = 'b'), true, 'Не про магазин');
select pg_temp.check(pg_temp.fails(format('select public.staff_set_shop_review_hidden(%L, true)',
  (select id from ids where name = 'b')), 'shop_review_same_status'), '4) a hidden review is not hidden again');
select pg_temp.owner();
select pg_temp.check(
  (select s.rating_avg = 5.0 and s.rating_count = 1 from public.shop_sellers s where s.slug = 'pereval'),
  '4) a hidden review leaves the rating');
select pg_temp.check(
  (select count(*) filter (where status = 'resolved' and resolved_by = pg_temp.u(2)) = 1
      and count(*) filter (where status = 'dismissed') = 1
    from public.shop_review_reports),
  '4) hiding resolves the review''s open report');
select pg_temp.check(
  (select count(*) filter (where action = 'shop.review.hide') = 1
      and count(*) filter (where action = 'shop.report.dismiss') = 1
      and bool_and(admin_id = pg_temp.u(2))
    from public.admin_audit_log where action in ('shop.review.hide', 'shop.review.show', 'shop.report.dismiss')),
  '4) both decisions are in the log under the moderator');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(
  (select jsonb_array_length(s -> 'reviews') = 1 and (s ->> 'rating_count')::int = 1
    from public.get_shop_seller('pereval', 'ru') s),
  '4) … and the site');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(jsonb_array_length(public.seller_shop_reviews() -> 'reviews') = 1,
  '4) … and the shop''s cabinet');
select pg_temp.check(pg_temp.fails(format('select public.seller_reply_shop_review(%L, %L)',
  (select id from ids where name = 'b'), 'Ответ'), 'shop_review_not_found'), '4) a hidden review is not answered');
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check(pg_temp.fails(format('select public.report_shop_review(%L, %L)',
  (select id from ids where name = 'b'), 'spam'), 'shop_review_not_found'), '4) … nor reported');
-- The author still sees it by the request, marked as hidden.
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(
  (select m -> 'review' ->> 'status' = 'hidden' from jsonb_array_elements(public.my_shop_requests('ru')) m
    where m ->> 'id' = pg_temp.r(6, 1)::text),
  '4) the author sees that the review is hidden');

-- Shown again by an administrator.
select pg_temp.act_as(pg_temp.u(1));
select public.staff_set_shop_review_hidden((select id from ids where name = 'b'), false);
select pg_temp.owner();
select pg_temp.check(
  (select s.rating_avg = 4.5 and s.rating_count = 2 from public.shop_sellers s where s.slug = 'pereval'),
  '4) shown again: back in the rating');

-- A deleted account: the request and its review stay without the person, and
-- the rating with them (20261126180000_cc_account_deletion.sql; before it the
-- request went by cascade and took the review and the rating along).
delete from auth.users where id = pg_temp.u(6);
select pg_temp.check(
  (select s.rating_avg = 4.5 and s.rating_count = 2 from public.shop_sellers s where s.slug = 'pereval'),
  '4) a deleted account''s review stays in the rating');
select pg_temp.check(
  (select count(*) = 1 and bool_and(v.user_id is null) from public.shop_reviews v
   where v.id = (select id from ids where name = 'b')),
  '4) …without its author');

-- ====================================================================
-- 5) The Telegram queue
-- ====================================================================
select pg_temp.act_as(null, 'service_role');
select pg_temp.check(
  (select jsonb_array_length(b) = 0 from public.telegram_shop_claim(50) b),
  '5) an old telegram-notify does not get «Новый отзыв»');
select pg_temp.check(
  (select jsonb_array_length(b) >= 1 and (select bool_and(j ->> 'kind' = 'shop_review_new') from jsonb_array_elements(b) j)
    from public.telegram_shop_claim(50, array['shop_request_new', 'shop_request_status',
      'shop_application_result', 'shop_item_reviewed', 'shop_review_new']) b),
  '5) the new one does');

rollback;
