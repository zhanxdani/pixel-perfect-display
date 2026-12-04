-- Tests for drizzle/migrations/0008_cc_contests_admin_emails.sql
-- (docs/contests.md: «Админка», «Письма»), 0009_cc_contests_demo_en.sql and
-- drizzle/migrations/0010_cc_contest_photos_only.sql.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_contests_admin_emails_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …»; the
-- first failing check aborts.

begin;

do $$
begin
  execute 'load ''safeupdate''';
  raise notice 'pg-safeupdate is on';
exception when others then
  raise notice 'pg-safeupdate is not installed: DELETE / UPDATE without WHERE are not caught';
end $$;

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

create function pg_temp.check_error(_sql text, _code text, _name text) returns void
language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    if position(_code in sqlerrm) = 0 then
      raise exception 'FAIL: % — unexpected error: %', _name, sqlerrm;
    end if;
    raise notice 'PASS % (%)', _name, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % — no error, expected «%»', _name, _code;
end $$;

-- Users: …01 admin, …02 Айдай (author, English), …03 Бакыт (author),
-- …04 a voter, …05 opted in to news, …06 opted in, email not confirmed.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('c5000000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;
-- Emails of a kind for a contest.
create function pg_temp.queued(_contest uuid, _kind text) returns bigint language sql as $$
  select count(*) from public.contest_emails where contest_id = _contest and kind = _kind
$$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at, created_at)
select pg_temp.u(n), 'mail-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n),
  case when n = 6 then null else now() end, now() - interval '60 days'
from generate_series(1, 6) n;
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set name = 'Айдай', preferred_language = 'en', instagram_handle = 'aidai.now'
where id = pg_temp.u(2);
update public.profiles set name = 'Бакыт' where id = pg_temp.u(3);

-- ---------- 1. news opt-in ----------
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(public.set_contest_news_opt_in(true), '1) opting in');
select pg_temp.check((select contest_news_opt_in from public.profiles where id = pg_temp.u(5)), '1) …is stored');
select pg_temp.act_as(pg_temp.u(6));
select public.set_contest_news_opt_in(true);
select pg_temp.act_as_anon();
select pg_temp.check_error($$select public.set_contest_news_opt_in(true)$$, 'permission denied', '1) guests cannot opt in');
select pg_temp.check_error($$select public.contest_emails_claim(10)$$, 'permission denied', '1) guests cannot read the outbox batch');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error($$select public.contest_emails_claim(10)$$, 'permission denied', '1) users cannot read the outbox batch');
select pg_temp.check_error($$select public.admin_list_contests()$$, 'moderator_only', '1) admin_list_contests is for admins and moderators (docs/moderators.md)');
select pg_temp.check((select count(*) from public.contest_emails) = 0, '1) users do not see the outbox');

-- ---------- 2. a contest: draft → «Открыть приём сейчас» ----------
select pg_temp.act_as(pg_temp.u(1));
create temp table k (name text primary key, id uuid);
grant all on k to authenticated, anon;
insert into k values ('c', public.admin_upsert_contest(jsonb_build_object(
  'slug', 'mail-test', 'title', 'Почтовый конкурс', 'prize_places', 1, 'audience_award', true,
  'entries_open_at', now() + interval '1 day', 'entries_close_at', now() + interval '10 days',
  'voting_open_at', now() + interval '2 days', 'voting_close_at', now() + interval '20 days',
  'translations', jsonb_build_object('en', jsonb_build_object('title', 'Mail contest')))));
select pg_temp.check_error(format($$select public.admin_close_contest_voting(%L)$$, (select id from k where name = 'c')),
  'contest_invalid_status', '2) a draft has no voting to close');
select public.admin_open_contest_entries((select id from k where name = 'c'));
select pg_temp.check((select status = 'accepting' and entries_open_at = now() from public.contests
  where id = (select id from k where name = 'c')), '2) open now: accepting, the entry window starts now');
select pg_temp.check_error(format($$select public.admin_open_contest_entries(%L)$$, (select id from k where name = 'c')),
  'contest_invalid_status', '2) opening twice is refused');
select pg_temp.check_error(format($$select public.admin_close_contest_voting(%L)$$, (select id from k where name = 'c')),
  'contest_invalid_action', '2) voting that has not opened cannot be closed');
select pg_temp.check((select l.entity_label = 'Почтовый конкурс'
  from public.admin_list_audit_log(null, 'contest.open_entries') l limit 1), '2) the audit log names the contest');
select pg_temp.check((select (x ->> 'pending_count')::int = 0 and x ->> 'status' = 'accepting'
  from jsonb_array_elements(public.admin_list_contests()) x where x ->> 'slug' = 'mail-test'), '2) admin_list_contests');

-- Leaving the draft announces the contest to people who opted in.
select pg_temp.act_as_system();
select public.contest_emails_enqueue();
select pg_temp.check(pg_temp.queued((select id from k where name = 'c'), 'contest_announced') = 2,
  '2) the announcement is queued for both people who opted in');

-- ---------- 3. entries: approve and reject send emails ----------
with e as (
  insert into public.contest_entries (contest_id, user_id, photo_url, photo_width, photo_height, title,
    status, instagram_handle_snapshot, instagram_post_url)
  select (select id from k where name = 'c'), pg_temp.u(n), 'https://example.com/' || n || '.jpg', 2400, 1600,
    'Работа ' || n, 'pending', 'old.handle.' || n, 'https://www.instagram.com/p/Cmail' || n || '/'
  from generate_series(2, 3) n
  returning id, title)
insert into k select 'e' || right(title, 1), id from e;
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((select count(*) = 2 and bool_and(x -> 'author' ->> 'email' like 'mail-%@test.kg')
  from jsonb_array_elements(public.admin_contest_entries((select id from k where name = 'c'))) x),
  '3) admin_contest_entries: authors with emails');
select pg_temp.check((select x -> 'author' ->> 'instagram_handle' = 'aidai.now'
    and x ->> 'instagram_handle_snapshot' = 'old.handle.2'
  from jsonb_array_elements(public.admin_contest_entries((select id from k where name = 'c'))) x
  where x ->> 'id' = (select id::text from k where name = 'e2')), '3) …the profile Instagram next to the snapshot');
select public.admin_moderate_entry((select id from k where name = 'e2'), 'approve');
select public.admin_moderate_entry((select id from k where name = 'e3'), 'reject', 'Чужое фото');
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.queued((select id from k where name = 'c'), 'entry_approved') = 1
  and pg_temp.queued((select id from k where name = 'c'), 'entry_rejected') = 1, '3) approved and rejected emails are queued');
with e as (
  insert into public.contest_entries (contest_id, user_id, photo_url, photo_width, photo_height, title, status)
  values ((select id from k where name = 'c'), pg_temp.u(4), 'https://example.com/4.jpg', 2400, 1600, 'Работа 4', 'pending')
  returning id)
insert into k select 'e4', id from e;
select pg_temp.act_as(pg_temp.u(1));
select public.admin_moderate_entry((select id from k where name = 'e4'), 'reject', 'Размытое фото');
select public.admin_moderate_entry((select id from k where name = 'e3'), 'approve');
select public.admin_moderate_entry((select id from k where name = 'e2'), 'disqualify', 'Проверка');
select public.admin_moderate_entry((select id from k where name = 'e2'), 'restore');
select pg_temp.act_as_system();
select pg_temp.check(pg_temp.queued((select id from k where name = 'c'), 'entry_approved') = 2,
  '3) approving after a rejection emails once more; restoring an approved entry does not repeat its email');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((select l.entity_label = 'Работа 2 · Почтовый конкурс'
  from public.admin_list_audit_log(null, 'contest.entry_restore') l limit 1), '3) the audit log names the entry');
select pg_temp.act_as_system();

-- ---------- 4. voters ----------
update public.contests set voting_open_at = now() - interval '1 hour', entries_open_at = now() - interval '2 hours'
where id = (select id from k where name = 'c');
insert into public.contest_votes (contest_id, entry_id, user_id)
values ((select id from k where name = 'c'), (select id from k where name = 'e2'), pg_temp.u(4)),
       ((select id from k where name = 'c'), (select id from k where name = 'e2'), pg_temp.u(5));
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(jsonb_array_length(public.admin_contest_voters((select id from k where name = 'c'),
  null, (select id from k where name = 'e2'))) = 2, '4) voters of an entry');
select public.admin_annul_votes((select id from k where name = 'c'), pg_temp.u(4), null, 'Накрутка');
select pg_temp.check((select x ->> 'user_id' = pg_temp.u(4)::text and (x ->> 'annulled')::int = 1
  from jsonb_array_elements(public.admin_contest_voters((select id from k where name = 'c'))) x),
  '4) with no filter: people with annulled likes');
select pg_temp.check((select (x ->> 'votes')::int = 1 and x ->> 'email' = 'mail-5@test.kg'
  from jsonb_array_elements(public.admin_contest_voters((select id from k where name = 'c'), array[pg_temp.u(5)])) x),
  '4) given people, with emails');

-- ---------- 5. comments and reports ----------
select pg_temp.act_as_system();
with m as (
  insert into public.contest_comments (contest_id, entry_id, user_id, text)
  values ((select id from k where name = 'c'), (select id from k where name = 'e2'), pg_temp.u(4), 'Спам-ссылка')
  returning id)
insert into k select 'm', id from m;
insert into public.contest_reports (target_type, target_id, contest_id, reporter_id, reason)
values ('comment', (select id from k where name = 'm'), (select id from k where name = 'c'), pg_temp.u(5), 'spam');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((select jsonb_array_length(x -> 'reports') = 1
    and x -> 'reports' -> 0 -> 'target_comment' ->> 'text' = 'Спам-ссылка'
    and jsonb_array_length(x -> 'comments') = 1
    and (x -> 'comments' -> 0 ->> 'reports_new')::int = 1
  from public.admin_contest_comments((select id from k where name = 'c')) x), '5) reports and reported comments');

-- ---------- 6. voting, results ----------
select public.admin_set_contest_status((select id from k where name = 'c'), 'voting');
select pg_temp.act_as_system();
select public.contest_emails_enqueue();
select pg_temp.check(pg_temp.queued((select id from k where name = 'c'), 'voting_started') = 2,
  '6) voting started: both authors');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_close_contest_voting((select id from k where name = 'c'));
select pg_temp.check((select status = 'judging' and voting_close_at = now() and entries_close_at = now()
  from public.contests where id = (select id from k where name = 'c')), '6) close voting early: judging, windows end now');
select public.admin_publish_results((select id from k where name = 'c'));
select pg_temp.act_as_system();
select public.contest_emails_enqueue();
select pg_temp.check(pg_temp.queued((select id from k where name = 'c'), 'results') = 2, '6) results: every author');
select pg_temp.check(pg_temp.queued((select id from k where name = 'c'), 'winner') = 2,
  '6) winners: the 1st place and the audience award');

-- Idempotent: the same event again, or a second run, queues nothing.
insert into public.contest_events (contest_id, type, payload)
values ((select id from k where name = 'c'), 'finished', '{"from": "judging", "to": "finished"}');
select pg_temp.check(public.contest_emails_enqueue() = 0, '6) a repeated event queues nothing');
select pg_temp.check((select count(*) = count(distinct dedupe_key) from public.contest_emails), '6) no duplicates');

-- Demo contests send nothing.
insert into public.contests (slug, title, status, is_demo) values ('mail-demo', 'Демо', 'draft', true);
update public.contests set status = 'announced' where slug = 'mail-demo';
select public.contest_emails_enqueue();
select pg_temp.check((select count(*) from public.contest_emails e join public.contests c on c.id = e.contest_id
  where c.is_demo) = 0, '6) demo contests send nothing');

-- ---------- 7. the sender: claim, mark ----------
create temp table batch as select x from jsonb_array_elements(public.contest_emails_claim(100)) x;
select pg_temp.check((select status = 'skipped' and last_error = 'no recipient' from public.contest_emails
  where user_id = pg_temp.u(6)), '7) an unconfirmed email is skipped');
select pg_temp.check((select count(*) from batch) = (select count(*) from public.contest_emails where status = 'sending'),
  '7) the batch is locked');
select pg_temp.check((select count(*) from batch) = 10, '7) 10 emails in the batch');
select pg_temp.check((select x -> 'contest' ->> 'title' = 'Mail contest' and x ->> 'lang' = 'en'
  from batch where x ->> 'kind' = 'entry_approved' and x ->> 'to' = 'mail-2@test.kg'), '7) English recipient: English texts');
select pg_temp.check((select x -> 'contest' ->> 'title' = 'Почтовый конкурс' and x -> 'entry' ->> 'rejection_reason' = 'Размытое фото'
  from batch where x ->> 'kind' = 'entry_rejected'), '7) the rejection reason');
select pg_temp.check((select status = 'skipped' and last_error = 'outdated' from public.contest_emails
  where dedupe_key = 'entry_rejected:' || (select id from k where name = 'e3')),
  '7) rejected, then approved before the send: the rejection email is skipped');
select pg_temp.check((select jsonb_array_length(x -> 'winners') = 2 and x -> 'winners' -> 0 ->> 'place' = '1'
  from batch where x ->> 'kind' = 'results' and x ->> 'to' = 'mail-3@test.kg'), '7) results list the winners');
select pg_temp.check((select x ->> 'unsubscribe_token' is not null and x ->> 'site_url' = 'https://tourricon.com'
  from batch where x ->> 'kind' = 'contest_announced'), '7) the announcement has an unsubscribe token');
select pg_temp.check(public.contest_emails_claim(100) = '[]'::jsonb, '7) a second claim gets nothing');

select public.contest_emails_mark((x ->> 'id')::uuid, true, null, 'resend-1') from batch where x ->> 'kind' = 'winner';
select public.contest_emails_mark((x ->> 'id')::uuid, false, 'Resend 500') from batch where x ->> 'kind' = 'results';
select pg_temp.check((select count(*) = 2 and bool_and(sent_at is not null and provider_id = 'resend-1')
  from public.contest_emails where kind = 'winner' and status = 'sent'), '7) sent');
select pg_temp.check((select count(*) = 2 and bool_and(last_error = 'Resend 500')
  from public.contest_emails where kind = 'results' and status = 'pending'), '7) an error puts it back in the queue');
select pg_temp.check(jsonb_array_length(public.contest_emails_claim(100)) = 2, '7) …and the next batch retries it');
update public.contest_emails set locked_at = now() - interval '20 minutes'
where kind = 'voting_started' and status = 'sending';
select pg_temp.check((select count(*) = 2 from jsonb_array_elements(public.contest_emails_claim(100)) x
  where x ->> 'kind' = 'voting_started'), '7) a send stuck for 15 minutes is retried');
update public.contest_emails set attempts = 5, status = 'pending' where kind = 'voting_started';
select public.contest_emails_claim(100);
select pg_temp.check((select bool_and(status = 'failed') from public.contest_emails where kind = 'voting_started'),
  '7) after 5 attempts: failed');
select public.contest_emails_kick();
select pg_temp.check(true, '7) the cron step runs without pg_net');

-- ---------- 8. unsubscribe ----------
insert into k select 'token', token from public.contest_news_tokens where user_id = pg_temp.u(5);
select pg_temp.act_as_anon();
select pg_temp.check_error($$select token from public.contest_news_tokens$$, 'permission denied',
  '8) tokens cannot be read');
select pg_temp.check(public.contest_news_unsubscribe((select id from k where name = 'token')),
  '8) the link unsubscribes');
select pg_temp.check(not public.contest_news_unsubscribe(gen_random_uuid()), '8) an unknown token does nothing');
select pg_temp.act_as_system();
select pg_temp.check(not (select contest_news_opt_in from public.profiles where id = pg_temp.u(5)), '8) …opted out');
select pg_temp.act_as(pg_temp.u(5));
select public.set_contest_news_opt_in(true);
select pg_temp.act_as(pg_temp.u(1));
insert into k values ('c2', public.admin_upsert_contest(jsonb_build_object(
  'slug', 'mail-test-2', 'title', 'Второй почтовый конкурс',
  'entries_open_at', now() + interval '1 day', 'entries_close_at', now() + interval '10 days',
  'voting_open_at', now() + interval '2 days', 'voting_close_at', now() + interval '20 days')));
select public.admin_set_contest_status((select id from k where name = 'c2'), 'announced');
select pg_temp.act_as_system();
select public.contest_emails_enqueue();
select pg_temp.act_as_anon();
select public.contest_news_unsubscribe((select id from k where name = 'token'));
select pg_temp.act_as_system();
select public.contest_emails_claim(100);
select pg_temp.check((select status = 'skipped' and last_error = 'unsubscribed' from public.contest_emails
  where contest_id = (select id from k where name = 'c2') and user_id = pg_temp.u(5)),
  '8) unsubscribing before the send skips the email');

-- ---------- 9. the finished demo contest in English (0009_cc_contests_demo_en.sql) ----------
select pg_temp.act_as_system();
insert into public.contests (slug, title, status, is_demo)
values ('demo-autumn-in-the-mountains', 'Осень в горах', 'draft', true)
on conflict (slug) do nothing;
select pg_temp.check((select t.title = 'Autumn in the mountains' and t.is_demo
  from public.contest_translations t join public.contests c on c.id = t.contest_id
  where c.slug = 'demo-autumn-in-the-mountains' and t.lang = 'en'),
  '9) the finished demo contest gets its English version');

-- ---------- 10. only photos in contest-entries (0010_cc_contest_photos_only.sql) ----------
select pg_temp.act_as(pg_temp.u(1));
insert into k values ('c3', public.admin_upsert_contest(jsonb_build_object(
  'slug', 'photos-only', 'title', 'Только фото',
  'entries_open_at', now() + interval '1 hour', 'entries_close_at', now() + interval '10 days',
  'voting_open_at', now() + interval '2 days', 'voting_close_at', now() + interval '20 days')));
select public.admin_open_contest_entries((select id from k where name = 'c3'));
-- The upload rule: the recorded content type must be a photo (null: the check before the upload).
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error(format($$insert into storage.objects (bucket_id, name, owner, metadata)
  values ('contest-entries', %L, auth.uid(), '{"mimetype": "text/html"}')$$,
  (select id from k where name = 'c3') || '/' || pg_temp.u(2) || '/d1000000-0000-0000-0000-000000000001.jpg'),
  'row-level security', '10) an upload that is not a photo is refused, whatever its extension');
insert into storage.objects (bucket_id, name, owner, metadata)
values ('contest-entries', (select id from k where name = 'c3') || '/' || pg_temp.u(2) || '/d1000000-0000-0000-0000-000000000002.jpg',
  auth.uid(), '{"mimetype": "image/jpeg"}');
insert into storage.objects (bucket_id, name, owner)
values ('contest-entries', (select id from k where name = 'c3') || '/' || pg_temp.u(2) || '/d1000000-0000-0000-0000-000000000003.png',
  auth.uid());
select pg_temp.check((select count(*) = 2 from storage.objects where name like (select id from k where name = 'c3') || '/%'),
  '10) a photo, and the check before the upload (no metadata yet), pass');
-- The submission: a file recorded as something else is not an entry photo.
select pg_temp.act_as_system();
insert into storage.objects (bucket_id, name, owner, metadata)
values ('contest-entries', (select id from k where name = 'c3') || '/' || pg_temp.u(2) || '/d1000000-0000-0000-0000-000000000004.jpg',
  pg_temp.u(2), '{"mimetype": "application/pdf"}');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error(format($$select public.submit_contest_entry(%L, %L, 2000, 1500, 'PDF', null, null, null, true, true, true)$$,
  (select id from k where name = 'c3'),
  (select id from k where name = 'c3') || '/' || pg_temp.u(2) || '/d1000000-0000-0000-0000-000000000004.jpg'),
  'contest_photo_invalid', '10) a file recorded as PDF cannot be an entry');
select pg_temp.check(public.submit_contest_entry((select id from k where name = 'c3'),
  (select id from k where name = 'c3') || '/' || pg_temp.u(2) || '/d1000000-0000-0000-0000-000000000002.jpg',
  2000, 1500, 'Фото', null, null, null, true, true, true) is not null, '10) a JPEG is accepted');

rollback;
