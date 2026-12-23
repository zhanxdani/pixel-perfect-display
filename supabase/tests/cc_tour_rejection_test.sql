-- Tests for the reasons a tour is rejected and the organizer's notifications —
-- supabase/migrations/20261201100000_cc_tour_rejection.sql
-- (docs/moderators.md, «Причины отказа»; docs/telegram.md; docs/booking-emails.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_tour_rejection_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».
--
-- The notifications come from a trigger deferred to the commit; the test
-- fires it where a commit would be with «set constraints … immediate».

begin;

-- The migration is not applied again here: 20261207130000_cc_xp_auto.sql replaced its
-- claim functions and kind checks (scripts/sql-tests-guard.mjs).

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
  select ('a3100000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;

-- The organizer's messages and emails about one tour.
create function pg_temp.tg(_tour integer, _kind text) returns bigint language sql as $$
  select count(*) from public.telegram_notifications
  where kind = _kind and data ->> 'tour_id' = pg_temp.id(_tour)::text $$;
create function pg_temp.mail(_tour integer, _kind text) returns bigint language sql as $$
  select count(*) from public.booking_emails where kind = _kind and tour_id = pg_temp.id(_tour) $$;

-- …1 a moderator, …2 an organizer with Telegram and email (English), …3 an
-- organizer with neither (emails off, no bot), …4 a regular user.
insert into auth.users (id, email) values
  (pg_temp.id(1), 'mod-reject@test.kg'),
  (pg_temp.id(2), 'org-reject@test.kg'),
  (pg_temp.id(3), 'org2-reject@test.kg'),
  (pg_temp.id(4), 'user-reject@test.kg');
update public.profiles set is_moderator = true where id = pg_temp.id(1);
update public.profiles set preferred_language = 'en' where id = pg_temp.id(2);
update public.profiles set notify_email = false where id = pg_temp.id(3);
insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message, notify_bookings)
values (pg_temp.id(2), 991101, 991101, true, true);
insert into public.organizer_profiles (id, user_id, display_name, type) values
  (pg_temp.id(11), pg_temp.id(2), 'Тоо Жол', 'company'),
  (pg_temp.id(12), pg_temp.id(3), 'Кок Жайлоо', 'company');
insert into public.regions (id, name_ru, name_en, slug)
values (pg_temp.id(5), 'Область отказов', 'Reject region', 'reject-region');
insert into public.locations (id, region_id, name_ru, name_en, slug)
values (pg_temp.id(6), pg_temp.id(5), 'Отказовск', 'Rejecttown', 'reject-town');

-- 21, 22, 24 wait for moderation (organizer …2); 23 waits too (organizer …3);
-- 25 is a demo tour; 26 is a draft.
insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
  duration_hours, max_participants, format, status)
values
  (pg_temp.id(21), pg_temp.id(11), 'reject-test-1', 'Поход к водопаду', 'Коротко.', 'Подробно.', 3000, 8, 10, 'group', 'pending_review'),
  (pg_temp.id(22), pg_temp.id(11), 'reject-test-2', 'Ночь в юрте', 'Коротко.', 'Подробно.', 5000, 24, 10, 'group', 'pending_review'),
  (pg_temp.id(23), pg_temp.id(12), 'reject-test-3', 'Конный тур', 'Коротко.', 'Подробно.', 7000, 48, 10, 'group', 'pending_review'),
  (pg_temp.id(24), pg_temp.id(11), 'reject-test-4', 'Озеро', 'Коротко.', 'Подробно.', 4000, 8, 10, 'group', 'pending_review'),
  (pg_temp.id(25), pg_temp.id(11), 'reject-test-5', 'Демо', 'Коротко.', 'Подробно.', 4000, 8, 10, 'group', 'pending_review'),
  (pg_temp.id(26), pg_temp.id(11), 'reject-test-6', 'Черновик', 'Коротко.', 'Подробно.', 4000, 8, 10, 'group', 'draft');
update public.tours set is_demo = true where id = pg_temp.id(25);
insert into public.tour_media (tour_id, url, is_cover, sort_order)
select t, 'https://example.com/' || t || '.jpg', true, 0 from unnest(array[pg_temp.id(22), pg_temp.id(24)]) t;
insert into public.tour_locations (tour_id, location_id)
select t, pg_temp.id(6) from unnest(array[pg_temp.id(22), pg_temp.id(24)]) t;

-- ---------- 0) the migration ----------
select pg_temp.check(
  (select data_type = 'ARRAY' and is_nullable = 'NO' from information_schema.columns
   where table_schema = 'public' and table_name = 'tours' and column_name = 'rejection_codes')
    and (select bool_and(rejection_codes = '{}') from public.tours where id = pg_temp.id(21)),
  '0) tours.rejection_codes: text[], empty by default');
select pg_temp.check(cardinality(public._tour_rejection_codes()) between 10 and 12
    and 'other' = any (public._tour_rejection_codes()),
  '0) 10–12 reasons, «other» among them');
select pg_temp.check(
  not has_function_privilege('anon', 'public.admin_reject_tour_v2(uuid, text[], text)', 'execute')
    and has_function_privilege('authenticated', 'public.admin_reject_tour_v2(uuid, text[], text)', 'execute')
    and not has_function_privilege('authenticated', 'public._tour_moderation_notify()', 'execute')
    and not has_function_privilege('authenticated', 'public._tour_rejection_codes()', 'execute'),
  '0) admin_reject_tour_v2 for signed-in users, the helpers for nobody');
select pg_temp.check(
  not has_function_privilege('authenticated', 'public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean)', 'execute')
    and has_function_privilege('service_role', 'public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean)', 'execute')
    and not has_function_privilege('authenticated', 'public.booking_emails_claim(integer, boolean, boolean, boolean, boolean)', 'execute')
    and has_function_privilege('service_role', 'public.booking_emails_claim(integer, boolean, boolean, boolean, boolean)', 'execute'),
  '0) the claims: service_role only');
select pg_temp.check(exists (select 1 from public.cc_migration_marks where name = '20261201100000_cc_tour_rejection'),
  '0) the migration mark');

-- ---------- 1) who may reject, and with what ----------
select pg_temp.act_as(pg_temp.id(4));
select pg_temp.check_error($$select public.admin_reject_tour_v2(pg_temp.id(21), array['photos'], null)$$,
  'moderator_only', '1) a regular user cannot reject');
select pg_temp.act_as(pg_temp.id(1));
select pg_temp.check_error($$select public.admin_reject_tour_v2(pg_temp.id(21), array[]::text[], 'Текст')$$,
  'rejection_codes_required', '1) at least one reason');
select pg_temp.check_error($$select public.admin_reject_tour_v2(pg_temp.id(21), null, 'Текст')$$,
  'rejection_codes_required', '1) null codes: at least one reason');
select pg_temp.check_error($$select public.admin_reject_tour_v2(pg_temp.id(21), array['photos', 'bad'], null)$$,
  'rejection_code_unknown', '1) an unknown code');
select pg_temp.check_error($$select public.admin_reject_tour_v2(pg_temp.id(21), array['other'], '  ')$$,
  'admin_reason_required', '1) «other» needs an explanation');
select pg_temp.check_error($$select public.admin_reject_tour_v2(pg_temp.id(21), array['photos'], repeat('я', 501))$$,
  'admin_reason_too_long', '1) the explanation is 500 characters at most');
select pg_temp.check_error($$select public.admin_reject_tour_v2(pg_temp.id(26), array['photos'], null)$$,
  'tour_not_pending', '1) a draft cannot be rejected (the protected function checks)');
select pg_temp.owner();
select pg_temp.check((select status = 'pending_review' and rejection_codes = '{}' from public.tours where id = pg_temp.id(21)),
  '1) the refused calls changed nothing');

-- ---------- 2) two reasons and an explanation ----------
select pg_temp.act_as(pg_temp.id(1));
select public.admin_reject_tour_v2(pg_temp.id(21), array['photos', 'no_program', 'photos'], '  Добавьте фото юрт.  ');
select pg_temp.owner();
select pg_temp.check(
  (select status = 'rejected' and rejection_codes = array['no_program', 'photos']
      and rejection_reason = 'Добавьте фото юрт.'
   from public.tours where id = pg_temp.id(21)),
  '2) the codes, each once, in the list''s order, and the explanation');
select pg_temp.check(
  (select count(*) = 1 and bool_and(l.admin_id = pg_temp.id(1)
      and l.new_value -> 'codes' = '["no_program", "photos"]'::jsonb
      and l.new_value ->> 'reason' = 'Добавьте фото юрт.'
      and l.new_value ->> 'status' = 'rejected')
   from public.admin_audit_log l where l.action = 'tour.reject' and l.entity_id = pg_temp.id(21)),
  '2) one journal entry with the codes and the explanation');
-- Before the commit nothing is queued: the trigger waits for it.
select pg_temp.check(pg_temp.tg(21, 'tour_rejected') + pg_temp.mail(21, 'tour_rejected') = 0,
  '2) nothing queued before the commit');
set constraints public.tours_moderation_notify immediate;
set constraints public.tours_moderation_notify deferred;
select pg_temp.check(pg_temp.tg(21, 'tour_rejected') = 1 and pg_temp.mail(21, 'tour_rejected') = 1,
  '2) at the commit: one Telegram message and one email');
select pg_temp.check(
  (select n.chat_id = 991101 and n.lang = 'en' and n.user_id = pg_temp.id(2) and n.booking_id is null
      and n.dedupe_key like 'tour_rejected:' || pg_temp.id(21) || ':%'
      and n.data ->> 'tour_title' = 'Поход к водопаду'
      and n.data ->> 'tour_slug' = 'reject-test-1'
      and n.data -> 'codes' = '["no_program", "photos"]'::jsonb
      and n.data ->> 'reason' = 'Добавьте фото юрт.'
   from public.telegram_notifications n where n.kind = 'tour_rejected' and n.data ->> 'tour_id' = pg_temp.id(21)::text),
  '2) the message: the organizer''s chat and language, the tour, the codes, the explanation');
select pg_temp.check(
  (select e.to_email = 'org-reject@test.kg' and e.lang = 'en' and e.booking_id is null
      and e.data -> 'codes' = '["no_program", "photos"]'::jsonb
   from public.booking_emails e where e.kind = 'tour_rejected' and e.tour_id = pg_temp.id(21)),
  '2) the email: the organizer''s address and language, no booking');

-- ---------- 3) without an explanation ----------
select pg_temp.act_as(pg_temp.id(1));
select public.admin_reject_tour_v2(pg_temp.id(23), array['duplicate'], null);
select pg_temp.owner();
set constraints public.tours_moderation_notify immediate;
set constraints public.tours_moderation_notify deferred;
select pg_temp.check(
  (select status = 'rejected' and rejection_codes = array['duplicate'] and rejection_reason is null
   from public.tours where id = pg_temp.id(23)),
  '3) the codes alone: no explanation is kept');
select pg_temp.check(pg_temp.tg(23, 'tour_rejected') + pg_temp.mail(23, 'tour_rejected') = 0,
  '3) an organizer without Telegram and with emails off gets nothing');

-- ---------- 4) the old function: a text only ----------
select pg_temp.act_as(pg_temp.id(1));
select public.admin_reject_tour(pg_temp.id(25), 'Старый диалог');
select pg_temp.owner();
set constraints public.tours_moderation_notify immediate;
set constraints public.tours_moderation_notify deferred;
select pg_temp.check(pg_temp.tg(25, 'tour_rejected') + pg_temp.mail(25, 'tour_rejected') = 0,
  '4) a demo tour sends nothing');

-- ---------- 5) resubmitted and rejected again: a new message ----------
update public.tours set status = 'draft' where id = pg_temp.id(21);
update public.tours set status = 'pending_review' where id = pg_temp.id(21);
select pg_temp.check((select rejection_codes = array['no_program', 'photos'] from public.tours where id = pg_temp.id(21)),
  '5) the codes stay while the tour waits again');
-- A second moderation: the time it entered the queue differs.
update public.tours set submitted_at = submitted_at + interval '1 second' where id = pg_temp.id(21);
select pg_temp.act_as(pg_temp.id(1));
select public.admin_reject_tour(pg_temp.id(21), 'Только текст');
select pg_temp.owner();
select pg_temp.check((select rejection_codes = '{}' and rejection_reason = 'Только текст' from public.tours where id = pg_temp.id(21)),
  '5) rejected again by the old function: the old codes go');
set constraints public.tours_moderation_notify immediate;
set constraints public.tours_moderation_notify deferred;
select pg_temp.check(pg_temp.tg(21, 'tour_rejected') = 2 and pg_temp.mail(21, 'tour_rejected') = 2,
  '5) a second moderation, a second message and email');
select pg_temp.check(
  exists (select 1 from public.telegram_notifications n
    where n.kind = 'tour_rejected' and n.data ->> 'tour_id' = pg_temp.id(21)::text
      and n.data -> 'codes' = '[]'::jsonb and n.data ->> 'reason' = 'Только текст'),
  '5) the second message: the text, no codes');

-- ---------- 6) the same moderation is queued once ----------
-- The status flips back and forth inside one transaction: still one message.
update public.tours set status = 'rejected' where id = pg_temp.id(22);
update public.tours set status = 'pending_review' where id = pg_temp.id(22);
update public.tours set status = 'rejected' where id = pg_temp.id(22);
set constraints public.tours_moderation_notify immediate;
set constraints public.tours_moderation_notify deferred;
select pg_temp.check(pg_temp.tg(22, 'tour_rejected') = 1 and pg_temp.mail(22, 'tour_rejected') = 1,
  '6) one moderation, one message and one email');
-- Back in the queue and rejected in the same transaction later: the last
-- status counts, a moved-on row sends nothing.
update public.tours set status = 'pending_review' where id = pg_temp.id(26);
update public.tours set status = 'rejected' where id = pg_temp.id(26);
update public.tours set status = 'draft' where id = pg_temp.id(26);
set constraints public.tours_moderation_notify immediate;
set constraints public.tours_moderation_notify deferred;
select pg_temp.check(pg_temp.tg(26, 'tour_rejected') + pg_temp.mail(26, 'tour_rejected') = 0,
  '6) a tour that moved on before the commit sends nothing');

-- ---------- 7) publication ----------
select pg_temp.act_as(pg_temp.id(1));
select public.admin_publish_tour(pg_temp.id(24));
select pg_temp.owner();
set constraints public.tours_moderation_notify immediate;
set constraints public.tours_moderation_notify deferred;
select pg_temp.check(pg_temp.tg(24, 'tour_published') = 1 and pg_temp.mail(24, 'tour_published') = 1,
  '7) published: one message and one email');
select pg_temp.check(
  (select n.data ->> 'tour_slug' = 'reject-test-4' and n.data -> 'codes' = '[]'::jsonb
      and n.data -> 'reason' = 'null'::jsonb
   from public.telegram_notifications n where n.kind = 'tour_published' and n.data ->> 'tour_id' = pg_temp.id(24)::text),
  '7) the message: the tour''s page, no reasons');
-- Published after a rejection: the codes go, as rejection_reason does.
update public.tours set rejection_codes = array['photos'] where id = pg_temp.id(22);
update public.tours set status = 'pending_review' where id = pg_temp.id(22);
select pg_temp.act_as(pg_temp.id(1));
select public.admin_publish_tour(pg_temp.id(22));
select pg_temp.owner();
select pg_temp.check((select rejection_codes = '{}' and rejection_reason is null from public.tours where id = pg_temp.id(22)),
  '7) a published tour has no reasons left');
-- Hidden and shown again is not a moderation.
update public.tours set status = 'hidden' where id = pg_temp.id(24);
update public.tours set status = 'published' where id = pg_temp.id(24);
set constraints public.tours_moderation_notify immediate;
set constraints public.tours_moderation_notify deferred;
select pg_temp.check(pg_temp.tg(24, 'tour_published') = 1,
  '7) hidden and shown again: no new message');

-- ---------- 8) the claims ----------
select pg_temp.check(
  (select count(*) from jsonb_array_elements(public.telegram_notifications_claim(100, true, true, true, true, true, true)) j
   where j ->> 'kind' in ('tour_published', 'tour_rejected')) = 0,
  '8) an older telegram-notify does not get them');
select pg_temp.check(
  (select count(*) from jsonb_array_elements(public.booking_emails_claim(100, true)) j
   where j ->> 'kind' in ('tour_published', 'tour_rejected')) = 0,
  '8) an older booking-emails does not get them');
select pg_temp.check(
  (select count(*) from jsonb_array_elements(public.telegram_notifications_claim(100, true, true, true, true, true, true, true)) j
   where j ->> 'kind' in ('tour_published', 'tour_rejected')) = 5,
  '8) the new telegram-notify gets them');
create temp table mails as select public.booking_emails_claim(100, true, true) as b;
select pg_temp.check(
  (select count(*) from mails, jsonb_array_elements(b) j where j ->> 'kind' in ('tour_published', 'tour_rejected')) = 5
    and (select bool_and(j ->> 'tour_id' is not null and j ->> 'to' = 'org-reject@test.kg')
         from mails, jsonb_array_elements(b) j where j ->> 'kind' in ('tour_published', 'tour_rejected')),
  '8) the new booking-emails gets them, with the tour');

-- ---------- 9) an email about a tour needs the tour ----------
select pg_temp.check_error($$insert into public.booking_emails (dedupe_key, kind, to_email) values ('x', 'tour_published', 'a@b.kg')$$,
  'booking_emails_subject_check', '9) a tour email without a tour is refused');
select pg_temp.check_error($$insert into public.booking_emails (dedupe_key, kind, to_email, tour_id) values ('y', 'booking_new', 'a@b.kg', pg_temp.id(21))$$,
  'booking_emails_subject_check', '9) a booking email still needs its booking');
-- The tour goes, its emails go.
delete from public.tours where id = pg_temp.id(24);
select pg_temp.check(pg_temp.mail(24, 'tour_published') = 0, '9) the emails go with the tour');

rollback;
