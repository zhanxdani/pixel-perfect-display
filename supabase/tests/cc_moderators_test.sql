-- Tests for the moderator role: supabase/migrations/20261102160000_cc_moderators.sql
-- (docs/moderators.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_moderators_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».
-- Every row of the permission matrix is checked both ways: what the moderator
-- can do, and the exact error for what stays with the admin.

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

-- Fixed ids: 1 admin, 2 moderator, 3 second moderator, 4 tourist, 5 organizer, 6 reporter.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('ae000000-0000-0000-0000-00000000000' || _n)::uuid
$$;
-- Reads past RLS (profiles are «own read» only, the log is admins only): the
-- checks look at the data, not at who may see it.
create function pg_temp.logged(_action text, _by uuid) returns bigint language sql security definer as $$
  select count(*) from public.admin_audit_log where action = _action and admin_id = _by
$$;
create function pg_temp.prof(_id uuid) returns public.profiles language sql security definer as $$
  select * from public.profiles where id = _id
$$;
create function pg_temp.review_status(_id uuid) returns text language sql security definer as $$
  select status from public.reviews where id = _id
$$;
create function pg_temp.report_status(_id uuid) returns text language sql security definer as $$
  select status from public.review_reports where id = _id
$$;
create function pg_temp.log_row(_action text) returns public.admin_audit_log language sql security definer as $$
  select * from public.admin_audit_log where action = _action order by created_at desc limit 1
$$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  (pg_temp.u(1), 'mod-admin@test.kg', '{"name": "Админ"}', now()),
  (pg_temp.u(2), 'mod-moderator@test.kg', '{"name": "Модератор"}', now()),
  (pg_temp.u(3), 'mod-second@test.kg', '{"name": "Второй модератор"}', now()),
  (pg_temp.u(4), 'mod-tourist@test.kg', '{"name": "Турист"}', now()),
  (pg_temp.u(5), 'mod-organizer@test.kg', '{"name": "Гид"}', now()),
  (pg_temp.u(6), 'mod-reporter@test.kg', '{"name": "Жалобщик"}', now());
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id in (pg_temp.u(2), pg_temp.u(3));

insert into public.regions (id, name_ru, name_en, slug)
values ('ae100000-0000-0000-0000-000000000001', 'Модераторская область', 'Mod region', 'mod-region');
insert into public.locations (id, region_id, name_ru, name_en, slug)
values ('ae200000-0000-0000-0000-000000000001', 'ae100000-0000-0000-0000-000000000001', 'Модераторск', 'Modtown', 'mod-town');
insert into public.organizer_profiles (id, user_id, display_name)
values ('ae300000-0000-0000-0000-000000000005', pg_temp.u(5), 'Организатор модерации');

-- A published tour and two pending ones (complete enough to publish).
insert into public.tours (id, organizer_id, slug, title, price_kgs, status, published_at, max_participants,
  short_description, description, duration_hours, submitted_at)
values
  ('ae400000-0000-0000-0000-000000000001', 'ae300000-0000-0000-0000-000000000005', 'mod-published', 'Опубликованный тур',
    5000, 'published', now() - interval '1 day', 10, 'Коротко', 'Подробно', 8, now() - interval '2 days'),
  ('ae400000-0000-0000-0000-000000000002', 'ae300000-0000-0000-0000-000000000005', 'mod-pending', 'Тур на модерации',
    6000, 'pending_review', null, 10, 'Коротко', 'Подробно', 8, now() - interval '1 hour'),
  ('ae400000-0000-0000-0000-000000000003', 'ae300000-0000-0000-0000-000000000005', 'mod-pending-2', 'Второй тур на модерации',
    7000, 'pending_review', null, 10, 'Коротко', 'Подробно', 8, now());
update public.tours set edited_after_review = true where id = 'ae400000-0000-0000-0000-000000000003';
insert into public.tour_media (tour_id, url, is_cover, sort_order)
select id, 'https://example.com/' || slug || '.jpg', true, 0 from public.tours where slug like 'mod-%';
insert into public.tour_locations (tour_id, location_id)
select id, 'ae200000-0000-0000-0000-000000000001' from public.tours where slug like 'mod-%';
insert into public.tour_translations (tour_id, lang, title, source)
values ('ae400000-0000-0000-0000-000000000002', 'en', 'Tour under review', 'organizer');

-- A completed booking, a review and two reports on it.
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, status_changed_at)
values ('ae500000-0000-0000-0000-000000000001', 'ae400000-0000-0000-0000-000000000001', pg_temp.u(4),
  'Турист', '+996 555 000 000', current_date - 10, 'completed', now());
insert into public.reviews (id, booking_id, tour_id, organizer_id, tourist_id, rating, text)
values ('ae600000-0000-0000-0000-000000000001', 'ae500000-0000-0000-0000-000000000001',
  'ae400000-0000-0000-0000-000000000001', 'ae300000-0000-0000-0000-000000000005', pg_temp.u(4), 2,
  'Отзыв, на который пожаловались: достаточно длинный текст для проверки.');
insert into public.review_reports (id, review_id, reporter_id, reason, status)
values ('ae700000-0000-0000-0000-000000000001', 'ae600000-0000-0000-0000-000000000001', pg_temp.u(6), 'spam', 'new'),
       ('ae700000-0000-0000-0000-000000000002', 'ae600000-0000-0000-0000-000000000001', pg_temp.u(5), 'insult', 'new');

-- A contest with pending entries, a pending comment and a new report.
insert into public.contests (id, slug, title, status, entries_open_at, entries_close_at, voting_open_at, voting_close_at)
values ('ae800000-0000-0000-0000-000000000001', 'mod-contest', 'Конкурс модерации', 'accepting',
  now() - interval '1 day', now() + interval '10 days', now() + interval '2 days', now() + interval '20 days');
insert into public.contest_entries (id, contest_id, user_id, photo_url, photo_width, photo_height, title, status)
values
  ('ae900000-0000-0000-0000-000000000001', 'ae800000-0000-0000-0000-000000000001', pg_temp.u(4), 'https://example.com/e1.jpg', 2400, 1600, 'Работа 1', 'pending'),
  ('ae900000-0000-0000-0000-000000000002', 'ae800000-0000-0000-0000-000000000001', pg_temp.u(6), 'https://example.com/e2.jpg', 2400, 1600, 'Работа 2', 'pending'),
  ('ae900000-0000-0000-0000-000000000003', 'ae800000-0000-0000-0000-000000000001', pg_temp.u(4), 'https://example.com/e3.jpg', 2400, 1600, 'Работа 3', 'approved');
insert into public.contest_comments (id, contest_id, entry_id, user_id, text, status)
values ('aea00000-0000-0000-0000-000000000001', 'ae800000-0000-0000-0000-000000000001',
  'ae900000-0000-0000-0000-000000000003', pg_temp.u(6), 'Комментарий на модерации', 'pending'),
  ('aea00000-0000-0000-0000-000000000002', 'ae800000-0000-0000-0000-000000000001',
  'ae900000-0000-0000-0000-000000000003', pg_temp.u(6), 'Комментарий, который удалят', 'published');
insert into public.contest_reports (id, target_type, target_id, contest_id, reporter_id, reason)
values ('aeb00000-0000-0000-0000-000000000001', 'comment', 'aea00000-0000-0000-0000-000000000001',
  'ae800000-0000-0000-0000-000000000001', pg_temp.u(4), 'spam');

-- ---------- 1. who is a moderator ----------
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.is_moderator(), '1) a moderator: is_moderator()');
select pg_temp.check(not public.is_admin(), '1) a moderator is not an admin');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.is_moderator(), '1) an admin is a moderator too');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(not public.is_moderator(), '1) a tourist is not a moderator');
select pg_temp.check_error($$select public.assert_moderator()$$, 'permission denied', '1) assert_moderator() is not callable by clients');
select pg_temp.act_as_anon();
select pg_temp.check_error($$select public.is_moderator()$$, 'permission denied', '1) a guest cannot execute is_moderator()');
select pg_temp.check_error($$select * from public.moderator_queue_counts()$$, 'permission denied', '1) a guest cannot execute moderator_queue_counts()');
select pg_temp.check_error($$select * from public.admin_list_tours()$$, 'permission denied', '1) a guest cannot execute admin_list_tours()');
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('is_moderator', 'assert_moderator', 'moderator_queue_counts', 'admin_set_moderator')
    and has_function_privilege('anon', p.oid, 'execute')),
  '1) none of the new functions is granted to anon');

-- ---------- 2. granting and revoking the role ----------
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error(format($$select public.admin_set_moderator(%L, true)$$, pg_temp.u(4)), 'admin_only', '2) a tourist cannot make themselves a moderator');
select pg_temp.check_error($$update public.profiles set is_moderator = true where id = auth.uid()$$, 'permission denied', '2) is_moderator is not writable directly');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error(format($$select public.admin_set_moderator(%L, true)$$, pg_temp.u(4)), 'admin_only', '2) a moderator cannot grant the role');
select pg_temp.check_error(format($$select public.admin_set_admin(%L, true)$$, pg_temp.u(4)), 'admin_only', '2) a moderator cannot grant admin rights');
select pg_temp.check_error($$update public.profiles set is_moderator = false where id = auth.uid()$$, 'permission denied', '2) a moderator cannot touch the column either');
select pg_temp.check((select is_moderator from public.profiles where id = auth.uid()), '2) a moderator reads their own flag');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error(format($$select public.admin_set_moderator(%L, null)$$, pg_temp.u(4)), 'admin_value_required', '2) a value is required');
select pg_temp.check_error($$select public.admin_set_moderator(gen_random_uuid(), true)$$, 'user_not_found', '2) an unknown user');
select public.admin_set_moderator(pg_temp.u(4), true);
select public.admin_set_moderator(pg_temp.u(4), true);
select pg_temp.check(
  (pg_temp.prof(pg_temp.u(4))).is_moderator and pg_temp.logged('user.moderator', pg_temp.u(1)) = 1,
  '2) the admin grants the role; repeating it is a no-op without a second log entry');
select pg_temp.check(
  (select l.old_value = '{"is_moderator": false}' and l.new_value = '{"is_moderator": true}' and l.entity_id = pg_temp.u(4)
   from pg_temp.log_row('user.moderator') l),
  '2) the log keeps the flag before and after');
select public.admin_set_moderator(pg_temp.u(4), false);
select pg_temp.check(not (pg_temp.prof(pg_temp.u(4))).is_moderator, '2) …and revokes it');

-- ---------- 3. tours ----------
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select count(*) from public.admin_list_tours('pending_review', null, 'ae300000-0000-0000-0000-000000000005')) = 2, '3) the moderator lists the pending tours');
select pg_temp.check(
  (select count(*) from public.tours where slug like 'mod-%') = 3
  and (select count(*) from public.organizer_profiles where id = 'ae300000-0000-0000-0000-000000000005') = 1
  and (select count(*) from public.tour_translations where tour_id = 'ae400000-0000-0000-0000-000000000002') = 1
  and (select count(*) from public.tour_media where tour_id = 'ae400000-0000-0000-0000-000000000002') = 1,
  '3) RLS: the moderator reads pending tours, their organizer, translations and media');
select pg_temp.check(public.get_tour_page('mod-pending') is not null, '3) get_tour_page previews a pending tour for the moderator');
select pg_temp.check_error($$insert into public.tour_translations (tour_id, lang, title, source) values ('ae400000-0000-0000-0000-000000000001', 'ky', 'x', 'organizer')$$,
  'new row violates row-level security', '3) RLS: the moderator does not write translations');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check((select count(*) from public.tours where slug like 'mod-%') = 1, '3) RLS: a tourist sees only the published tour');
select pg_temp.check(public.get_tour_page('mod-pending') is null, '3) get_tour_page hides a pending tour from a tourist');
select pg_temp.check_error($$select * from public.admin_list_tours()$$, 'moderator_only', '3) a tourist cannot list tours');
select pg_temp.check_error($$select public.admin_publish_tour('ae400000-0000-0000-0000-000000000002')$$, 'moderator_only', '3) a tourist cannot publish');

select pg_temp.act_as(pg_temp.u(2));
select public.admin_publish_tour('ae400000-0000-0000-0000-000000000002');
select pg_temp.check((select status = 'published' from public.tours where slug = 'mod-pending'), '3) the moderator publishes a pending tour');
select pg_temp.check_error($$select public.admin_reject_tour('ae400000-0000-0000-0000-000000000003', ' ')$$, 'admin_reason_required', '3) rejecting still needs a reason');
select public.admin_reject_tour('ae400000-0000-0000-0000-000000000003', 'Нет программы');
select pg_temp.check((select status = 'rejected' and rejection_reason = 'Нет программы' from public.tours where slug = 'mod-pending-2'), '3) the moderator rejects with a reason');
select pg_temp.check_error($$select public.admin_set_tour_hidden('ae400000-0000-0000-0000-000000000001', true)$$, 'admin_reason_required', '3) hiding needs a reason');
select public.admin_set_tour_hidden('ae400000-0000-0000-0000-000000000001', true, 'Жалобы туристов');
select pg_temp.check((select status = 'hidden' from public.tours where slug = 'mod-published'), '3) the moderator hides a published tour');
select public.admin_set_tour_hidden('ae400000-0000-0000-0000-000000000001', false);
select pg_temp.check((select status = 'published' and admin_hidden_reason is null from public.tours where slug = 'mod-published'), '3) …and shows it again');
select pg_temp.act_as_system();
update public.tours set edited_after_review = true where slug = 'mod-published';
select pg_temp.act_as(pg_temp.u(2));
select public.admin_mark_tour_reviewed('ae400000-0000-0000-0000-000000000001');
select pg_temp.check((select not edited_after_review from public.tours where slug = 'mod-published'), '3) the moderator marks an edited tour as reviewed');
select pg_temp.check_error($$select public.admin_delete_tour('ae400000-0000-0000-0000-000000000001')$$, 'admin_only', '3) deleting a tour stays with the admin');
select pg_temp.check(
  pg_temp.logged('tour.publish', pg_temp.u(2)) = 1 and pg_temp.logged('tour.reject', pg_temp.u(2)) = 1
  and pg_temp.logged('tour.hide', pg_temp.u(2)) = 1 and pg_temp.logged('tour.show', pg_temp.u(2)) = 1
  and pg_temp.logged('tour.reviewed', pg_temp.u(2)) = 1,
  '3) every tour action is in the log under the moderator''s id');

-- ---------- 4. reviews and reports ----------
select pg_temp.check((select count(*) from public.admin_list_reviews()) >= 1, '4) the moderator lists reviews');
select pg_temp.check((select count(*) from public.admin_list_review_reports('new')) = 2, '4) the moderator lists new reports');
select public.admin_dismiss_report('ae700000-0000-0000-0000-000000000002');
select pg_temp.check(pg_temp.report_status('ae700000-0000-0000-0000-000000000002') = 'dismissed', '4) the moderator dismisses a report');
select public.admin_set_review_hidden('ae600000-0000-0000-0000-000000000001', true, 'Оскорбления');
select pg_temp.check(
  pg_temp.review_status('ae600000-0000-0000-0000-000000000001') = 'hidden'
  and pg_temp.report_status('ae700000-0000-0000-0000-000000000001') = 'resolved',
  '4) the moderator hides a review; its new report is resolved');
select public.admin_set_review_hidden('ae600000-0000-0000-0000-000000000001', false);
select pg_temp.check(pg_temp.review_status('ae600000-0000-0000-0000-000000000001') = 'published', '4) …and shows it again');
select pg_temp.check(
  pg_temp.logged('review.hide', pg_temp.u(2)) = 1 and pg_temp.logged('review.show', pg_temp.u(2)) = 1
  and pg_temp.logged('report.dismiss', pg_temp.u(2)) = 1,
  '4) review actions are in the log under the moderator''s id');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error($$select * from public.admin_list_review_reports()$$, 'moderator_only', '4) a tourist cannot list reports');

-- ---------- 5. contests ----------
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select (x ->> 'pending_count')::int = 2 and (x ->> 'comments_pending')::int = 1 and (x ->> 'reports_new')::int = 1
   from jsonb_array_elements(public.admin_list_contests()) x where x ->> 'slug' = 'mod-contest'),
  '5) the moderator lists contests with the waiting counters');
select pg_temp.check(jsonb_array_length(public.admin_contest_entries('ae800000-0000-0000-0000-000000000001')) = 3, '5) …and the entries');
select pg_temp.check(
  (select jsonb_array_length(x -> 'reports') = 1 and jsonb_array_length(x -> 'comments') = 1
   from public.admin_contest_comments('ae800000-0000-0000-0000-000000000001') x),
  '5) …and the comments and reports');
select pg_temp.check(
  (select count(*) from public.contest_entries where contest_id = 'ae800000-0000-0000-0000-000000000001') = 3
  and (select count(*) from public.contest_comments where contest_id = 'ae800000-0000-0000-0000-000000000001') = 2
  and (select count(*) from public.contest_reports where contest_id = 'ae800000-0000-0000-0000-000000000001') = 1,
  '5) RLS: the moderator reads pending entries, pending comments and reports');
select pg_temp.check(
  (public.get_entry_comments('ae900000-0000-0000-0000-000000000003') ->> 'total')::int = 2,
  '5) get_entry_comments shows the moderator the pending comment too');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(
  (select count(*) from public.contest_entries where contest_id = 'ae800000-0000-0000-0000-000000000001') = 1
  and (select count(*) from public.contest_reports where contest_id = 'ae800000-0000-0000-0000-000000000001') = 0,
  '5) RLS: a user sees only approved entries and no reports');
select pg_temp.check((public.get_entry_comments('ae900000-0000-0000-0000-000000000003') ->> 'total')::int = 1,
  '5) get_entry_comments shows a user only published comments');

select pg_temp.act_as(pg_temp.u(2));
select public.admin_moderate_entry('ae900000-0000-0000-0000-000000000001', 'approve');
select pg_temp.check((select status = 'approved' from public.contest_entries where id = 'ae900000-0000-0000-0000-000000000001'), '5) approve');
select public.admin_moderate_entry('ae900000-0000-0000-0000-000000000002', 'reject', 'Не по теме');
select pg_temp.check((select status = 'rejected' from public.contest_entries where id = 'ae900000-0000-0000-0000-000000000002'), '5) reject');
select public.admin_moderate_entry('ae900000-0000-0000-0000-000000000002', 'restore');
select pg_temp.check((select status = 'approved' from public.contest_entries where id = 'ae900000-0000-0000-0000-000000000002'), '5) restore');
select public.admin_moderate_entry('ae900000-0000-0000-0000-000000000002', 'disqualify', 'Накрутка');
select pg_temp.check((select status = 'disqualified' from public.contest_entries where id = 'ae900000-0000-0000-0000-000000000002'), '5) disqualify');
select pg_temp.check_error($$select public.admin_moderate_entry('ae900000-0000-0000-0000-000000000001', 'pin')$$, 'admin_only', '5) pin stays with the admin');
select pg_temp.check_error($$select public.admin_moderate_entry('ae900000-0000-0000-0000-000000000001', 'unpin')$$, 'admin_only', '5) unpin stays with the admin');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_moderate_entry('ae900000-0000-0000-0000-000000000001', 'pin');
select pg_temp.check((select is_pinned from public.contest_entries where id = 'ae900000-0000-0000-0000-000000000001'), '5) the admin still pins');
select pg_temp.act_as(pg_temp.u(2));
select public.admin_moderate_comment('aea00000-0000-0000-0000-000000000001', 'approve');
select public.admin_moderate_comment('aea00000-0000-0000-0000-000000000001', 'hide');
select public.admin_moderate_comment('aea00000-0000-0000-0000-000000000001', 'restore');
select pg_temp.check((select status = 'published' from public.contest_comments where id = 'aea00000-0000-0000-0000-000000000001'), '5) comment: approve, hide, restore');
select public.admin_moderate_comment('aea00000-0000-0000-0000-000000000002', 'delete');
select pg_temp.check(not exists (select 1 from public.contest_comments where id = 'aea00000-0000-0000-0000-000000000002'), '5) comment: delete');
select public.admin_resolve_report('aeb00000-0000-0000-0000-000000000001');
select pg_temp.check((select status = 'resolved' and resolved_by = pg_temp.u(2) from public.contest_reports where id = 'aeb00000-0000-0000-0000-000000000001'),
  '5) the moderator resolves a report and is recorded as resolver');
select public.admin_ban_from_contests(pg_temp.u(6), now() + interval '30 days', 'Спам');
select pg_temp.check((pg_temp.prof(pg_temp.u(6))).contests_banned_until > now(), '5) the moderator bans from contests');
select public.admin_ban_from_contests(pg_temp.u(6), null);
select pg_temp.check_error($$select public.admin_upsert_contest('{"title": "x"}')$$, 'admin_only', '5) contest settings stay with the admin');
select pg_temp.check_error($$select public.admin_set_contest_status('ae800000-0000-0000-0000-000000000001', 'voting', null)$$, 'admin_only', '5) status stays with the admin');
select pg_temp.check_error($$select public.admin_set_jury_score('ae900000-0000-0000-0000-000000000001', 5)$$, 'admin_only', '5) jury stays with the admin');
select pg_temp.check_error($$select public.admin_set_places('ae800000-0000-0000-0000-000000000001', '[]', null)$$, 'admin_only', '5) places stay with the admin');
select pg_temp.check_error($$select public.admin_publish_results('ae800000-0000-0000-0000-000000000001')$$, 'admin_only', '5) results stay with the admin');
select pg_temp.check_error($$select public.admin_annul_votes('ae800000-0000-0000-0000-000000000001', null, 'ae900000-0000-0000-0000-000000000001', 'x')$$, 'admin_only', '5) votes stay with the admin');
select pg_temp.check_error($$select * from public.admin_contest_export('ae800000-0000-0000-0000-000000000001')$$, 'admin_only', '5) export stays with the admin');
select pg_temp.check_error($$select public.admin_contest_suspicious('ae800000-0000-0000-0000-000000000001')$$, 'admin_only', '5) suspicious stays with the admin');
select pg_temp.check_error($$select public.admin_recalculate_contest('ae800000-0000-0000-0000-000000000001')$$, 'admin_only', '5) recalculate stays with the admin');
select pg_temp.check(
  pg_temp.logged('contest.entry_approve', pg_temp.u(2)) = 1 and pg_temp.logged('contest.entry_reject', pg_temp.u(2)) = 1
  and pg_temp.logged('contest.entry_disqualify', pg_temp.u(2)) = 1 and pg_temp.logged('contest.comment_delete', pg_temp.u(2)) = 1
  and pg_temp.logged('contest.report_resolve', pg_temp.u(2)) = 1 and pg_temp.logged('user.contests_ban', pg_temp.u(2)) = 2
  and pg_temp.logged('contest.entry_pin', pg_temp.u(1)) = 1,
  '5) contest actions are in the log under the moderator''s id (the pin under the admin''s)');

-- ---------- 6. users ----------
select pg_temp.check(
  (select count(*) from public.admin_list_users(null, 'moderator')) = 2
  and (select bool_and(u.is_moderator) from public.admin_list_users(null, 'moderator') u)
  and (select u.is_moderator from public.admin_list_users('mod-tourist') u) = false
  and (select u.role from public.admin_list_users('mod-moderator') u) = 'tourist',
  '6) admin_list_users: the is_moderator column and the «moderator» filter; the type stays tourist / organizer / admin');
select pg_temp.check((select count(*) from public.admin_list_users(null, 'admin')) >= 1, '6) the admin filter still works');
select pg_temp.check_error(format($$select public.admin_set_user_status(%L, 'blocked')$$, pg_temp.u(4)), 'admin_reason_required', '6) a moderator blocks only with a reason');
select pg_temp.check_error(format($$select public.admin_set_user_status(%L, 'blocked', 'Спам')$$, pg_temp.u(1)), 'moderator_target_forbidden', '6) a moderator cannot block an admin');
select pg_temp.check_error(format($$select public.admin_set_user_status(%L, 'blocked', 'Спам')$$, pg_temp.u(3)), 'moderator_target_forbidden', '6) a moderator cannot block another moderator');
select pg_temp.check_error(format($$select public.admin_set_user_status(%L, 'blocked', 'Спам')$$, pg_temp.u(2)), 'admin_self_status', '6) …nor themselves');
select public.admin_set_user_status(pg_temp.u(4), 'blocked', 'Спам в отзывах');
select pg_temp.check((pg_temp.prof(pg_temp.u(4))).status = 'blocked', '6) a moderator blocks a tourist with a reason');
select pg_temp.check_error(format($$select public.admin_set_user_status(%L, 'active')$$, pg_temp.u(4)), 'admin_reason_required', '6) unblocking needs a reason too');
select public.admin_set_user_status(pg_temp.u(4), 'active', 'Разобрались');
select pg_temp.check((pg_temp.prof(pg_temp.u(4))).status = 'active', '6) …and unblocks');
select pg_temp.check(
  (select l.new_value ->> 'reason' = 'Спам в отзывах' and l.admin_id = pg_temp.u(2) from pg_temp.log_row('user.block') l),
  '6) the block is in the log with the reason under the moderator''s id');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_set_user_status(pg_temp.u(4), 'blocked');
select public.admin_set_user_status(pg_temp.u(4), 'active');
select pg_temp.check((pg_temp.prof(pg_temp.u(4))).status = 'active', '6) the admin still blocks without a reason');
select public.admin_set_user_status(pg_temp.u(3), 'blocked', 'Проверка');
select pg_temp.check((pg_temp.prof(pg_temp.u(3))).status = 'blocked', '6) the admin blocks a moderator');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(not public.is_moderator(), '6) a blocked moderator is no moderator');
select pg_temp.check_error($$select * from public.admin_list_tours()$$, 'moderator_only', '6) …and cannot use the panel');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_set_user_status(pg_temp.u(3), 'active');

-- ---------- 7. everything else stays with the admin ----------
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error($$select * from public.admin_overview_stats()$$, 'admin_only', '7) overview stats');
select pg_temp.check_error($$select * from public.admin_list_bookings()$$, 'admin_only', '7) bookings');
select pg_temp.check_error($$select public.admin_change_booking_status('ae500000-0000-0000-0000-000000000001', 'cancelled', 'x')$$, 'admin_only', '7) booking status');
select pg_temp.check_error($$select public.admin_save_category(null, 'x', 'x', null, 1, true)$$, 'admin_only', '7) references');
select pg_temp.check_error($$select public.admin_save_partner(null, '{"name": "x"}')$$, 'admin_only', '7) partners');
select pg_temp.check_error($$select public.admin_save_home_hero('{}')$$, 'admin_only', '7) hero');
select pg_temp.check_error($$select public.admin_save_about_settings('{}')$$, 'admin_only', '7) about');
select pg_temp.check_error($$select public.admin_save_tutorial(null, '{"title_ru": "x"}')$$, 'admin_only', '7) tutorials');
select pg_temp.check_error($$select * from public.admin_esim_orders(null, null, 10, 0)$$, 'admin_only', '7) eSIM orders');
select pg_temp.check_error($$select public.admin_esim_overview()$$, 'admin_only', '7) eSIM overview');
select pg_temp.check_error($$select * from public.admin_list_audit_log()$$, 'admin_only', '7) the audit log');
select pg_temp.check_error($$select * from public.admin_audit_admins()$$, 'admin_only', '7) the actor list of the audit log');
select pg_temp.check_error($$select public.admin_set_admin(auth.uid(), true)$$, 'admin_only', '7) admin rights');
select pg_temp.check_error($$select public.admin_set_moderator(auth.uid(), false)$$, 'admin_only', '7) the moderator role');
select pg_temp.check((select count(*) from public.admin_audit_log) = 0, '7) RLS: the moderator does not read the audit log');
select pg_temp.check((select count(*) from public.bookings) = 0, '7) RLS: the moderator does not read bookings');

-- The whole matrix: every admin_* function, called by the moderator with
-- nulls. The ones the moderator may call never answer «admin_only»; every
-- other one answers exactly that.
do $$
declare
  _f record;
  _allowed text[] := array['admin_list_tours', 'admin_publish_tour', 'admin_reject_tour', 'admin_mark_tour_reviewed',
    'admin_set_tour_hidden', 'admin_list_reviews', 'admin_list_review_reports', 'admin_set_review_hidden',
    'admin_dismiss_report', 'admin_list_contests', 'admin_contest_entries', 'admin_contest_comments',
    'admin_moderate_entry', 'admin_moderate_comment', 'admin_resolve_report', 'admin_ban_from_contests',
    'admin_list_users', 'admin_set_user_status',
    -- Edits an organizer's tour but the price (20261105180000_cc_moderator_edits.sql).
    'admin_save_tour',
    -- «Всё для туристов»: the staff are administrators and moderators (20261120100000_cc_shop_sellers.sql).
    'admin_shop_overview', 'admin_save_shop_seller', 'admin_save_shop_category', 'admin_save_shop_item',
    'admin_delete_shop_item', 'admin_shop_requests', 'admin_set_shop_request_status',
    -- Rejects with reasons from the list (20261201100000_cc_tour_rejection.sql).
    'admin_reject_tour_v2'];
  -- Answer 0 instead of an error to anyone who is not an admin: the eSIM badge (0022_cc_esim_functions.sql)
  -- and the shop's first badge (20261119180000_cc_shop.sql; the panel now asks staff_shop_counts()).
  _silent text[] := array['admin_esim_waiting', 'admin_shop_new_count'];
  _msg text;
  _n integer := 0;
begin
  for _f in
    select p.oid::regprocedure as sig, p.proname, p.pronargs, p.proretset
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%'
  loop
    _msg := null;
    begin
      execute format('select %s %s.%I(%s)',
        case when _f.proretset then '* from' else '' end, 'public', _f.proname,
        (select coalesce(string_agg('null', ', '), '') from generate_series(1, _f.pronargs)));
    exception when others then
      _msg := sqlerrm;
    end;
    if _f.proname = any (_silent) then
      if _msg is not null then
        raise exception 'FAIL: % — unexpected error: %', _f.sig, _msg;
      end if;
    elsif _f.proname = any (_allowed) then
      if _msg = 'admin_only: Только для администратора' then
        raise exception 'FAIL: % refuses the moderator', _f.sig;
      end if;
    elsif _msg is distinct from 'admin_only: Только для администратора' then
      raise exception 'FAIL: % is open to the moderator (%)', _f.sig, coalesce(_msg, 'no error');
    end if;
    _n := _n + 1;
  end loop;
  raise notice 'PASS 7) the matrix: % admin_* functions — % open to the moderator, the rest admin only', _n, cardinality(_allowed);
end $$;

-- ---------- 8. queues and the actor list ----------
select pg_temp.act_as(pg_temp.u(2));
create temp table q as select * from public.moderator_queue_counts();
select pg_temp.act_as_system();
select pg_temp.check(
  (select q.pending_tours = (select count(*) from public.tours t where t.status = 'pending_review' and t.deleted_at is null)
     and q.edited_tours = (select count(*) from public.tours t where t.status = 'pending_review' and t.edited_after_review and t.deleted_at is null)
     and q.reports_new = (select count(*) from public.review_reports where status = 'new')
     and q.contest_entries_pending = (select count(*) from public.contest_entries where status = 'pending')
     and q.contest_comments_pending = (select count(*) from public.contest_comments where status = 'pending')
     and q.contest_reports_new = (select count(*) from public.contest_reports where status = 'new')
   from q),
  '8) the queues count what the tables hold (nothing of ours is waiting after the moderation above)');
select pg_temp.check(
  (select q.contest_comments_pending = 0 and q.contest_reports_new = 0 from q)
  or exists (select 1 from public.contest_comments where status = 'pending' and contest_id <> 'ae800000-0000-0000-0000-000000000001')
  or exists (select 1 from public.contest_reports where status = 'new' and contest_id <> 'ae800000-0000-0000-0000-000000000001'),
  '8) our contest queues are empty');
drop table q;
update public.tours set status = 'pending_review', edited_after_review = true where slug = 'mod-pending-2';
insert into public.review_reports (review_id, reporter_id, reason, status)
values ('ae600000-0000-0000-0000-000000000001', pg_temp.u(3), 'spam', 'new');
update public.contest_entries set status = 'pending' where id = 'ae900000-0000-0000-0000-000000000002';
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select q.pending_tours = s.pending_tours and q.edited_tours = s.edited_tours and q.reports_new = s.reports_new
     and q.pending_tours >= 1 and q.edited_tours >= 1 and q.reports_new >= 1 and q.contest_entries_pending >= 1
   from public.moderator_queue_counts() q, public.admin_overview_stats() s),
  '8) the queues match admin_overview_stats; the admin reads them too');
select pg_temp.check(
  (select count(*) from public.admin_audit_admins() a where a.id in (pg_temp.u(1), pg_temp.u(2), pg_temp.u(3))) = 3
  and (select a.is_moderator and not a.is_admin from public.admin_audit_admins() a where a.id = pg_temp.u(2))
  and (select a.is_admin from public.admin_audit_admins() a where a.id = pg_temp.u(1))
  and (select a.is_moderator from public.admin_audit_admins() a where a.id = pg_temp.u(3)),
  '8) admin_audit_admins lists the admin, the moderator who acted and the moderator who did not, with flags');

-- ---------- 9. revoking removes the rights at once ----------
select public.admin_set_moderator(pg_temp.u(3), false);
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(not public.is_moderator(), '9) a revoked moderator is no moderator');
select pg_temp.check_error($$select * from public.admin_list_tours()$$, 'moderator_only', '9) …and cannot list tours');
select pg_temp.check((select count(*) from public.tours where slug like 'mod-%' and status <> 'published') = 0, '9) …and no longer reads pending tours');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  not exists (select 1 from public.admin_audit_admins() a where a.id = pg_temp.u(3)),
  '9) a former moderator who never acted leaves the actor list');

rollback;
