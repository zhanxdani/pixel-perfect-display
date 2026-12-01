-- Tests for the risk card of a person —
-- supabase/migrations/20261201120000_cc_staff_user_card.sql
-- (docs/moderators.md, «Карточка пользователя»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_staff_user_card_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

-- Applying the migration again is safe.
\ir ../migrations/20261201120000_cc_staff_user_card.sql

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if not coalesce(_ok, false) then
    raise exception 'FAIL %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.check_error(_sql text, _expected text, _name text) returns void
language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    if position(lower(_expected) in lower(sqlerrm)) = 0 then
      raise exception 'FAIL % — unexpected error: %', _name, sqlerrm;
    end if;
    raise notice 'PASS % (%)', _name, sqlerrm;
    return;
  end;
  raise exception 'FAIL % — no error', _name;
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

create function pg_temp.id(_n integer) returns uuid language sql immutable as $$
  select ('a4000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;

-- …1 a moderator, …2 an ordinary user, …3 the person of the card (an
-- organizer and a traveller, registered 3 days ago, Telegram linked), …4 a
-- quiet old account, …5…7 reporters, …8 an admin.
insert into auth.users (id, email, email_confirmed_at) values
  (pg_temp.id(1), 'mod-card@test.kg', now()),
  (pg_temp.id(2), 'user-card@test.kg', now()),
  (pg_temp.id(3), 'risk-card@test.kg', null),
  (pg_temp.id(4), 'quiet-card@test.kg', now()),
  (pg_temp.id(5), 'rep1-card@test.kg', now()),
  (pg_temp.id(6), 'rep2-card@test.kg', now()),
  (pg_temp.id(7), 'rep3-card@test.kg', now()),
  (pg_temp.id(8), 'admin-card@test.kg', now());
update public.profiles set is_moderator = true, name = 'Модератор Айбек' where id = pg_temp.id(1);
update public.profiles set is_admin = true, name = 'Админ Нурлан' where id = pg_temp.id(8);
update public.profiles set name = 'Рисковый Человек', created_at = now() - interval '3 days'
where id = pg_temp.id(3);
update public.profiles set created_at = now() - interval '400 days' where id = pg_temp.id(4);
update public.profiles set name = 'Жалобщик ' || right(id::text, 1) where id in (pg_temp.id(5), pg_temp.id(6), pg_temp.id(7));
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
values (pg_temp.id(3), 994003, 994003, true);

-- The person organizes: four tours, three of them rejected once (two still
-- rejected, one published after the fix), one published and never rejected.
insert into public.organizer_profiles (id, user_id, display_name, type, average_rating, total_reviews)
values (pg_temp.id(11), pg_temp.id(3), 'Тоо Риск', 'company', 4.2, 5);
insert into public.tours (id, organizer_id, slug, title, price_kgs, duration_hours, format, status)
values
  (pg_temp.id(21), pg_temp.id(11), 'card-test-1', 'Тур один', 3000, 8, 'group', 'rejected'),
  (pg_temp.id(22), pg_temp.id(11), 'card-test-2', 'Тур два', 3000, 8, 'group', 'rejected'),
  (pg_temp.id(23), pg_temp.id(11), 'card-test-3', 'Тур три', 3000, 8, 'group', 'published'),
  (pg_temp.id(24), pg_temp.id(11), 'card-test-4', 'Тур четыре', 3000, 8, 'group', 'published');
insert into public.admin_audit_log (admin_id, action, entity, entity_id, old_value, new_value) values
  (pg_temp.id(1), 'tour.reject', 'tour', pg_temp.id(21), '{"status":"pending_review"}', '{"status":"rejected","reason":"нет программы"}'),
  (pg_temp.id(1), 'tour.reject', 'tour', pg_temp.id(21), '{"status":"pending_review"}', '{"status":"rejected","reason":"снова"}'),
  (pg_temp.id(1), 'tour.reject', 'tour', pg_temp.id(23), '{"status":"pending_review"}', '{"status":"rejected","reason":"фото"}');

-- Requests to the person's tours (guests): answered after 2 h and after 4 h,
-- one still waiting. The answer goes through the status change, so
-- booking_status_history gets it as on the site.
insert into public.bookings (id, tour_id, contact_name, contact_phone, desired_date, status, language, created_at)
values
  (pg_temp.id(31), pg_temp.id(23), 'Гость 1', '+996 700 100 001', current_date + 10, 'new', 'ru', now() - interval '5 hours'),
  (pg_temp.id(32), pg_temp.id(23), 'Гость 2', '+996 700 100 002', current_date + 10, 'new', 'ru', now() - interval '6 hours'),
  (pg_temp.id(33), pg_temp.id(24), 'Гость 3', '+996 700 100 003', current_date + 10, 'new', 'ru', now() - interval '1 hour');
update public.bookings set status = 'accepted' where id = pg_temp.id(31);
update public.bookings set status = 'rejected' where id = pg_temp.id(32);
update public.booking_status_history set created_at = now() - interval '3 hours'
where booking_id = pg_temp.id(31) and to_status = 'accepted';
update public.booking_status_history set created_at = now() - interval '2 hours'
where booking_id = pg_temp.id(32) and to_status = 'rejected';

-- The person travels: requests to a tour of another organizer (…4).
insert into public.organizer_profiles (id, user_id, display_name, type)
values (pg_temp.id(12), pg_temp.id(4), 'Тоо Тихий', 'company');
insert into public.tours (id, organizer_id, slug, title, price_kgs, duration_hours, format, status, published_at)
values (pg_temp.id(25), pg_temp.id(12), 'card-test-5', 'Чужой тур', 3000, 8, 'group', 'published', now());
-- One request in «new» per traveller and tour (bookings_one_new_per_tourist_tour):
-- each request is made and then cancelled by whoever _by is, so that
-- log_booking_status() writes «tourist» for the traveller and «organizer»
-- for the tour's owner.
create function pg_temp.cancelled_trip(_n integer, _by uuid, _demo boolean default false) returns void
language plpgsql as $$
begin
  perform pg_temp.owner();
  insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, language, is_demo)
  values (pg_temp.id(_n), pg_temp.id(25), pg_temp.id(3), 'Рисковый', '+996 700 200 0' || _n, current_date + _n,
    'new', 'ru', _demo);
  -- The owner's rights with _by as auth.uid(): clients change status through functions.
  perform pg_temp.act_as(_by, 'postgres');
  update public.bookings set status = 'cancelled' where id = pg_temp.id(_n);
  perform pg_temp.owner();
end $$;
-- Three cancelled by the traveller, one by the organizer, and a demo request
-- the traveller cancelled that counts nowhere.
select pg_temp.cancelled_trip(41, pg_temp.id(3));
select pg_temp.cancelled_trip(42, pg_temp.id(3));
select pg_temp.cancelled_trip(43, pg_temp.id(3));
select pg_temp.cancelled_trip(44, pg_temp.id(3), true);
select pg_temp.cancelled_trip(45, pg_temp.id(4));
select pg_temp.owner();

-- Reports about the person: two about chats (one resolved with a warning) and
-- one about the profile, all within 30 days; one old profile report.
insert into public.chat_reports (id, kind, reporter_id, target_id, reporter_name, target_name, context, reason,
  comment, messages, status, resolution, note, created_at, resolved_at)
values
  (pg_temp.id(51), 'friend', pg_temp.id(5), pg_temp.id(3), 'Жалобщик 5', 'Рисковый', 'Друзья', 'fraud',
   'просит перевести деньги', '[{"from":"target","body":"СЕКРЕТНЫЙ ТЕКСТ ПЕРЕПИСКИ","created_at":"2026-11-30T10:00:00Z","flags":["card"]}]',
   'new', null, null, now() - interval '1 day', null),
  (pg_temp.id(52), 'friend', pg_temp.id(6), pg_temp.id(3), 'Жалобщик 6', 'Рисковый', 'Друзья', 'spam',
   null, '[]', 'resolved', 'warned', 'первое предупреждение', now() - interval '10 days', now() - interval '9 days');
insert into public.profile_reports (reporter_id, target_id, reason, comment, status, created_at) values
  (pg_temp.id(7), pg_temp.id(3), 'fake', 'чужие фото', 'new', now() - interval '2 days'),
  (pg_temp.id(5), pg_temp.id(3), 'spam', null, 'resolved', now() - interval '60 days');

insert into public.chat_restrictions (user_id, muted_until, auto, warned_at, reason)
values (pg_temp.id(3), now() + interval '7 days', false, now() - interval '9 days', 'первое предупреждение');
insert into public.user_blocks (blocker_id, blocked_id) values (pg_temp.id(5), pg_temp.id(3)), (pg_temp.id(6), pg_temp.id(3));
insert into public.chat_signals (user_id, kind, categories, count) values (pg_temp.id(3), 'suspicious', '{fraud}', 4);
insert into public.chat_filter_hits (user_id, kind, category) values
  (pg_temp.id(3), 'suspicious', 'fraud'), (pg_temp.id(3), 'suspicious', 'fraud'), (pg_temp.id(3), 'banned', 'drugs');

-- The journal about the person: 22 entries; the card keeps the last 20.
insert into public.admin_audit_log (admin_id, action, entity, entity_id, old_value, new_value, created_at)
select pg_temp.id(8), 'user.role', 'user', pg_temp.id(3), '{"role":"tourist"}', '{"role":"tourist"}',
  now() - make_interval(days => 30 + g)
from generate_series(1, 21) g;
insert into public.admin_audit_log (admin_id, action, entity, entity_id, old_value, new_value, created_at)
values (pg_temp.id(1), 'user.block', 'user', pg_temp.id(3), '{"status":"active"}',
  '{"status":"blocked","reason":"мошенничество"}', now() - interval '1 hour');
-- …and an entry about someone else, never in this card.
insert into public.admin_audit_log (admin_id, action, entity, entity_id, old_value, new_value)
values (pg_temp.id(1), 'user.block', 'user', pg_temp.id(4), '{"status":"active"}', '{"status":"blocked"}');

-- ---------- 1) who may open it ----------
select pg_temp.act_as(null, 'anon');
select pg_temp.check_error($$ select public.staff_user_card('a4000000-0000-4000-8000-000000000003') $$,
  'permission denied', '1) a guest: refused');
select pg_temp.act_as(pg_temp.id(2));
select pg_temp.check_error($$ select public.staff_user_card('a4000000-0000-4000-8000-000000000003') $$,
  'moderator_only', '1) an ordinary user: refused');
select pg_temp.act_as(pg_temp.id(3));
select pg_temp.check_error($$ select public.staff_user_card('a4000000-0000-4000-8000-000000000003') $$,
  'moderator_only', '1) the person themselves: refused');
select pg_temp.act_as(pg_temp.id(1));
select pg_temp.check_error($$ select public.staff_user_card('a4000000-0000-4000-8000-000000000999') $$,
  'user_not_found', '1) an unknown person: user_not_found');
select pg_temp.act_as(pg_temp.id(8));
select pg_temp.check(public.staff_user_card(pg_temp.id(3)) ? 'account', '1) an admin opens it');

-- ---------- 2) the card of the risky person, as the moderator ----------
select pg_temp.act_as(pg_temp.id(1));
create temp table card on commit drop as select public.staff_user_card(pg_temp.id(3)) as c;
select pg_temp.owner();

select pg_temp.check(
  (select c #>> '{account,email}' = 'risk-card@test.kg'
      and c #>> '{account,name}' = 'Рисковый Человек'
      and (c #>> '{account,email_confirmed}')::boolean = false
      and (c #>> '{account,telegram}')::boolean
      and (c #>> '{account,is_organizer}')::boolean
      and c #>> '{account,status}' = 'active'
      and not (c #>> '{account,is_moderator}')::boolean
   from card),
  '2) account: email, name, unconfirmed, Telegram, organizer, active');

select pg_temp.check(
  (select (c #>> '{tourist,requests}')::int = 4
      and (c #>> '{tourist,cancelled_by_self}')::int = 3
      and (c #>> '{tourist,cancel_share}')::numeric = 0.75
      and (c #>> '{tourist,by_status,cancelled}')::int = 4
      and c -> 'tourist' -> 'no_shows' = 'null'::jsonb
   from card),
  '2) traveller: four requests without the demo, three of four cancellations their own, no no-shows yet');

select pg_temp.check(
  (select (c #>> '{organizer,tours}')::int = 4
      and (c #>> '{organizer,tours_by_status,rejected}')::int = 2
      and (c #>> '{organizer,tours_by_status,published}')::int = 2
      and (c #>> '{organizer,rejections}')::int = 3
      and (c #>> '{organizer,rejected_tours}')::int = 3
      and (c #>> '{organizer,requests_by_status,accepted}')::int = 1
      and (c #>> '{organizer,requests_by_status,rejected}')::int = 1
      and (c #>> '{organizer,requests_by_status,new}')::int = 1
      and (c #>> '{organizer,average_rating}')::numeric = 4.2
      and (c #>> '{organizer,total_reviews}')::int = 5
   from card),
  '2) organizer: tours by status, three rejections of three tours (journal and status), requests, rating');

select pg_temp.check(
  (select (c #>> '{organizer,response,answered}')::int = 2
      and (c #>> '{organizer,response,median_minutes}')::int = 180
   from card),
  '2) organizer: the median time to answer of _organizer_response_stats (2 h and 4 h → 3 h)');

select pg_temp.check(
  (select (c #>> '{safety,reports_30d}')::int = 3
      and (c #>> '{safety,chat_reports,total}')::int = 2
      and (c #>> '{safety,chat_reports,open}')::int = 1
      and (c #>> '{safety,chat_reports,by_reason,fraud}')::int = 1
      and (c #>> '{safety,chat_reports,by_resolution,warned}')::int = 1
      and (c #>> '{safety,chat_reports,by_resolution,open}')::int = 1
      and (c #>> '{safety,profile_reports,total}')::int = 2
      and (c #>> '{safety,profile_reports,open}')::int = 1
      and (c #>> '{safety,profile_reports,by_reason,fake}')::int = 1
      and (c #>> '{safety,blocked_by}')::int = 2
      and c #>> '{safety,restriction,reason}' = 'первое предупреждение'
      and (c #>> '{safety,restriction,muted_until}') is not null
      and jsonb_array_length(c #> '{safety,signals}') = 1
      and (c #>> '{safety,signals,0,count}')::int = 4
      and (c #>> '{safety,filter_hits_30d,suspicious}')::int = 2
      and (c #>> '{safety,filter_hits_30d,banned}')::int = 1
   from card),
  '2) safety: reports by reason and decision, the restriction, two blocks, the signal, the filter''s marks');

select pg_temp.check(
  (select c #>> '{safety,chat_reports,recent,0,comment}' = 'просит перевести деньги'
      and c #>> '{safety,profile_reports,recent,0,comment}' = 'чужие фото'
      and c #>> '{safety,profile_reports,recent,0,reporter_name}' like 'Жалобщик 7%'
   from card),
  '2) the reports'' own words are there');
select pg_temp.check(
  (select position('СЕКРЕТНЫЙ ТЕКСТ' in c::text) = 0
      and not (c #> '{safety,chat_reports,recent,0}') ? 'messages'
   from card),
  '2) no message of the chat is in the card');

select pg_temp.check(
  (select jsonb_array_length(c -> 'history') = 20
      and c #>> '{history,0,action}' = 'user.block'
      and c #>> '{history,0,new_value,reason}' = 'мошенничество'
      and c #>> '{history,0,by}' = 'Модератор Айбек'
      and not exists (select 1 from jsonb_array_elements(c -> 'history') h
                      where h ->> 'action' = 'tour.reject')
   from card),
  '2) history: the last 20 entries about the person, the newest first with its reason and author');

select pg_temp.check(
  (select c -> 'flags' = '{"reports_30d": true, "new_account": true, "rejected_tours": true, "cancels": true}'::jsonb
   from card),
  '2) all four hints are up');

-- ---------- 3) a quiet person ----------
select pg_temp.act_as(pg_temp.id(1));
select pg_temp.check(
  (select c -> 'flags' = '{"reports_30d": false, "new_account": false, "rejected_tours": false, "cancels": false}'::jsonb
      and (c #>> '{organizer,rejected_tours}')::int = 0
      and (c #>> '{tourist,requests}')::int = 0
      and c -> 'tourist' -> 'cancel_share' = 'null'::jsonb
      and (c #>> '{safety,chat_reports,total}')::int = 0
      and c -> 'safety' -> 'restriction' = 'null'::jsonb
      and jsonb_array_length(c -> 'history') = 1
   from (select public.staff_user_card(pg_temp.id(4)) as c) x),
  '3) a quiet old account: no hints, empty counts');
select pg_temp.check(
  (select c -> 'organizer' = 'null'::jsonb from (select public.staff_user_card(pg_temp.id(2)) as c) x),
  '3) not an organizer: organizer is null');

-- One cancellation of one request is not a hint: it takes two requests.
select pg_temp.owner();
insert into public.bookings (tour_id, tourist_id, contact_name, contact_phone, desired_date, status, language)
values (pg_temp.id(25), pg_temp.id(2), 'Юзер', '+996 700 300 001', current_date + 5, 'new', 'ru');
select pg_temp.act_as(pg_temp.id(2), 'postgres');
update public.bookings set status = 'cancelled' where tourist_id = pg_temp.id(2);
select pg_temp.act_as(pg_temp.id(1));
select pg_temp.check(
  (select not (c #>> '{flags,cancels}')::boolean and (c #>> '{tourist,cancel_share}')::numeric = 1
   from (select public.staff_user_card(pg_temp.id(2)) as c) x),
  '3) one request, cancelled: share 100 %, no hint');

-- ---------- 4) rights ----------
select pg_temp.owner();
select pg_temp.check(
  not has_function_privilege('anon', 'public.staff_user_card(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.staff_user_card(uuid)', 'execute'),
  '4) staff_user_card: signed-in users (the function checks the moderator)');

rollback;
