-- Tests for contests: drizzle/migrations/0007_cc_contests.sql (docs/contests.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_contests_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …»; the
-- first failing check aborts. now() is the same for the whole transaction,
-- so windows are set relative to it and rate limits see every action as
-- "this minute"; earlier actions are moved back in time where a test needs it.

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
    if position(_code in sqlerrm) <> 1 then
      raise exception 'FAIL: % — unexpected error: %', _name, sqlerrm;
    end if;
    raise notice 'PASS % (%)', _name, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % — no error, expected «%»', _name, _code;
end $$;

-- Users: c1…01 admin, …02 Айдай (author), …03 Бакыт (author, no Instagram),
-- …04–…08 voters, …09 a new account, …10 unconfirmed email, …11 banned from contests.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('c1000000-0000-0000-0000-' || lpad(_n::text, 12, '0'))::uuid
$$;
-- A photo uploaded by a user for a contest (the storage object exists).
create function pg_temp.photo(_contest uuid, _user uuid, _n integer) returns text language plpgsql as $$
declare
  _path text := _contest || '/' || _user || '/' || ('d0000000-0000-0000-0000-' || lpad(_n::text, 12, '0')) || '.jpg';
begin
  perform set_config('role', 'postgres', true);
  insert into storage.objects (bucket_id, name, owner) values ('contest-entries', _path, _user);
  return _path;
end $$;
-- An approved entry inserted directly (as the owner of the database).
create function pg_temp.entry(_contest uuid, _user uuid, _title text, _created timestamptz default now())
returns uuid language plpgsql as $$
declare _id uuid;
begin
  insert into public.contest_entries (contest_id, user_id, photo_url, photo_width, photo_height, title,
    status, approved_at, created_at)
  values (_contest, _user, 'https://example.com/' || _title || '.jpg', 2400, 1600, _title, 'approved', _created, _created)
  returning id into _id;
  return _id;
end $$;
-- The order of entry titles as get_contest_entries returns them.
create function pg_temp.titles(_contest uuid, _sort text, _seed integer default 0) returns text[] language sql as $$
  select array_agg(x ->> 'title' order by o)
  from jsonb_array_elements(public.get_contest_entries(_contest, _sort, _seed, 100, 0) -> 'entries') with ordinality as t(x, o)
$$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at, created_at)
select pg_temp.u(n), 'contest-' || n || '@test.kg', jsonb_build_object('name', 'Участник ' || n),
  case when n = 10 then null else now() end,
  case when n = 9 then now() - interval '1 day' else now() - interval '60 days' end
from generate_series(1, 11) n;
-- Twenty more voters for the rate limit and the anti-fraud report: …21–…40.
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at, created_at)
select pg_temp.u(n), 'contest-' || n || '@test.kg', jsonb_build_object('name', 'Голосующий ' || n), now(),
  case when n between 31 and 36 then date_trunc('hour', now()) - interval '2 days' + make_interval(mins => n)
       else now() - interval '60 days' end
from generate_series(21, 40) n;
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set name = 'Айдай' where id = pg_temp.u(2);
update public.profiles set name = 'Бакыт' where id = pg_temp.u(3);
update public.profiles set contests_banned_until = now() + interval '30 days' where id = pg_temp.u(11);
insert into public.regions (id, name_ru, name_en, slug)
values ('c2000000-0000-0000-0000-000000000001', 'Нарынская область (тест)', 'Naryn Region (test)', 'contest-test-naryn');
insert into public.locations (id, region_id, name_ru, name_en, slug)
values ('c3000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'Сон-Куль (тест)', 'Son-Kul (test)', 'contest-test-son-kul');

-- ---------- 1. Instagram handle ----------
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.set_instagram_handle('@Aidai.Photo') = 'aidai.photo', '1) "@Name" is stored lowercase without @');
select pg_temp.check(public.set_instagram_handle('https://www.instagram.com/aidai_kg/?igsh=abc') = 'aidai_kg', '1) a profile link gives the handle');
select pg_temp.check_error($$select public.set_instagram_handle('no spaces allowed')$$, 'instagram_invalid', '1) instagram_invalid');
select pg_temp.check_error($$select public.set_instagram_handle('https://instagram.com/p/Cabc123/')$$, 'instagram_invalid', '1) a post link is not a handle');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error($$select public.set_instagram_handle('AIDAI_KG')$$, 'instagram_taken', '1) instagram_taken (case-insensitive)');
select pg_temp.check(public.set_instagram_handle('voter.four') = 'voter.four', '1) another handle is fine');
select pg_temp.check(public.set_instagram_handle(null) is null, '1) null clears the handle');
select pg_temp.check((select instagram_handle from public.profiles where id = pg_temp.u(4)) is null, '1) …and it is gone');
select pg_temp.check_error($$update public.profiles set instagram_handle = 'x', contests_banned_until = null where id = auth.uid()$$,
  'permission denied', '1) the handle and the ban cannot be written directly');
select pg_temp.act_as(pg_temp.u(11));
select public.set_instagram_handle('banned.one');
select pg_temp.act_as(pg_temp.u(10));
select public.set_instagram_handle('unconfirmed.one');

-- ---------- 2. contests: admin creates, visibility of drafts ----------
select pg_temp.act_as(pg_temp.u(1));
create temp table k (name text primary key, id uuid);
grant all on k to authenticated, anon;
insert into k values ('main', public.admin_upsert_contest(jsonb_build_object(
  'slug', 'nature-test', 'title', 'Лучшее фото природы (тест)', 'short_description', 'Тестовый конкурс',
  'prizes', E'Тур на двоих\nПечать фото',
  'entries_open_at', now() - interval '2 days', 'entries_close_at', now() + interval '2 days',
  'voting_open_at', now() - interval '1 day', 'voting_close_at', now() + interval '5 days',
  'comment_weight', 0.5, 'min_comment_length', 20, 'audience_award', true,
  'translations', jsonb_build_object('en', jsonb_build_object('title', 'Best nature photo (test)', 'prizes', 'A tour for two'))
)));
select pg_temp.check((select status from public.contests where id = (select id from k where name = 'main')) = 'draft',
  '2) a new contest is a draft');
select pg_temp.check_error($$select public.admin_upsert_contest('{"slug": "bad-dates", "title": "Даты", "entries_open_at": "2026-01-10", "entries_close_at": "2026-01-01"}')$$,
  'contest_invalid_dates', '2) entries_open_at < entries_close_at');
select pg_temp.check_error($$select public.admin_upsert_contest('{"slug": "bad-dates2", "title": "Даты", "entries_open_at": "2026-01-10", "entries_close_at": "2026-02-01", "voting_open_at": "2026-01-05", "voting_close_at": "2026-02-10"}')$$,
  'contest_invalid_dates', '2) voting_open_at >= entries_open_at');
select pg_temp.check_error($$select public.admin_upsert_contest('{"slug": "nature-test", "title": "Повтор"}')$$,
  'contest_slug_taken', '2) contest_slug_taken');
select pg_temp.act_as_anon();
select pg_temp.check(not exists (select 1 from public.contests where slug = 'nature-test')
  and public.get_contest_page('nature-test') is null, '2) guests do not see drafts');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_set_contest_status((select id from k where name = 'main'), 'accepting');
select pg_temp.act_as_anon();
select pg_temp.check(exists (select 1 from public.contests where slug = 'nature-test'), '2) guests see it once it is accepting');
select pg_temp.check((public.get_contest_page('nature-test', 'en') -> 'contest' ->> 'title') = 'Best nature photo (test)'
  and (public.get_contest_page('nature-test', 'en') -> 'contest' ->> 'prizes_summary') = 'A tour for two'
  and (public.get_contest_page('nature-test', 'en') -> 'contest' ->> 'short_description') = 'Тестовый конкурс',
  '2) the English page: translated fields, the rest from the original');
select pg_temp.check(public.get_contest_page('nature-test') -> 'me' ->> 'submit_reason' = 'auth_required',
  '2) a guest cannot submit: auth_required');
select pg_temp.act_as_system();
select pg_temp.check((select type from public.contest_events where contest_id = (select id from k where name = 'main')) = 'accepting',
  '2) the status change is in contest_events');

-- ---------- 3. submitting ----------
create temp table p (name text primary key, path text);
grant all on p to authenticated, anon;
insert into p values
  ('aidai1', pg_temp.photo((select id from k where name = 'main'), pg_temp.u(2), 1)),
  ('aidai2', pg_temp.photo((select id from k where name = 'main'), pg_temp.u(2), 2)),
  ('bakyt1', pg_temp.photo((select id from k where name = 'main'), pg_temp.u(3), 3)),
  ('voter5', pg_temp.photo((select id from k where name = 'main'), pg_temp.u(5), 5));

-- submit(contest, path, width, height, title, story, location, post, rules, license, adult)
select pg_temp.act_as(null);
select pg_temp.check_error($$select public.submit_contest_entry((select id from k where name = 'main'), (select path from p where name = 'aidai1'), 2400, 1600, 'x', null, null, null, true, true, true)$$,
  'auth_required', '3) auth_required');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error($$select public.submit_contest_entry(gen_random_uuid(), (select path from p where name = 'aidai1'), 2400, 1600, 'x', null, null, null, true, true, true)$$,
  'contest_not_found', '3) contest_not_found');
select pg_temp.act_as(pg_temp.u(10));
select pg_temp.check_error($$select public.submit_contest_entry((select id from k where name = 'main'), (select path from p where name = 'aidai1'), 2400, 1600, 'x', null, null, null, true, true, true)$$,
  'email_not_confirmed', '3) email_not_confirmed');
select pg_temp.act_as(pg_temp.u(11));
select pg_temp.check_error($$select public.submit_contest_entry((select id from k where name = 'main'), (select path from p where name = 'aidai1'), 2400, 1600, 'x', null, null, null, true, true, true)$$,
  'contest_banned', '3) contest_banned');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error($$select public.submit_contest_entry((select id from k where name = 'main'), (select path from p where name = 'bakyt1'), 2400, 1600, 'x', null, null, null, true, true, true)$$,
  'contest_instagram_required', '3) contest_instagram_required');
select pg_temp.check(public.get_contest_page('nature-test') -> 'me' ->> 'submit_reason' = 'contest_instagram_required'
  and not (public.get_contest_page('nature-test') -> 'me' ->> 'can_submit')::boolean,
  '3) the page says why: contest_instagram_required');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error($$select public.submit_contest_entry((select id from k where name = 'main'), (select path from p where name = 'bakyt1'), 2400, 1600, 'x', null, null, null, true, true, true)$$,
  'contest_photo_invalid', '3) contest_photo_invalid: someone else''s file');
select pg_temp.check_error($$select public.submit_contest_entry((select id from k where name = 'main'), (select id from k where name = 'main') || '/' || auth.uid() || '/d0000000-0000-0000-0000-000000000099.jpg', 2400, 1600, 'x', null, null, null, true, true, true)$$,
  'contest_photo_invalid', '3) contest_photo_invalid: not uploaded');
select pg_temp.check_error($$select public.submit_contest_entry((select id from k where name = 'main'), (select path from p where name = 'aidai1'), 1200, 800, 'x', null, null, null, true, true, true)$$,
  'contest_photo_too_small', '3) contest_photo_too_small');
select pg_temp.check_error($$select public.submit_contest_entry((select id from k where name = 'main'), (select path from p where name = 'aidai1'), 2400, 1600, 'x', null, null, 'https://example.com/post', true, true, true)$$,
  'contest_post_invalid', '3) contest_post_invalid');
select pg_temp.check_error($$select public.submit_contest_entry((select id from k where name = 'main'), (select path from p where name = 'aidai1'), 2400, 1600, 'x', null, null, null, true, false, true)$$,
  'contest_consent_required', '3) contest_consent_required');
select pg_temp.check_error($$select public.submit_contest_entry((select id from k where name = 'main'), (select path from p where name = 'aidai1'), 2400, 1600, 'x', null, null, null, true, true, false)$$,
  'contest_adult_required', '3) contest_adult_required');
select pg_temp.check_error($$select public.submit_contest_entry((select id from k where name = 'main'), (select path from p where name = 'aidai1'), 2400, 1600, repeat('я', 81), null, null, null, true, true, true)$$,
  'contest_invalid_text', '3) title up to 80 characters');
select pg_temp.act_as_system();
update public.contests set require_instagram_post = true where id = (select id from k where name = 'main');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error($$select public.submit_contest_entry((select id from k where name = 'main'), (select path from p where name = 'aidai1'), 2400, 1600, 'x', null, null, null, true, true, true)$$,
  'contest_post_required', '3) contest_post_required');

create temp table e (name text primary key, id uuid);
grant all on e to authenticated, anon;
insert into e values ('aidai', public.submit_contest_entry((select id from k where name = 'main'), (select path from p where name = 'aidai1'),
  2400, 1600, 'Утро на Сон-Куле', 'Туман над водой', 'c3000000-0000-0000-0000-000000000001',
  'instagram.com/p/Cabc_123-x/?igsh=xyz', true, true, true));
select pg_temp.act_as_system();
select pg_temp.check((select status = 'pending' and instagram_handle_snapshot = 'aidai_kg'
    and instagram_post_url = 'https://www.instagram.com/p/Cabc_123-x/' and consent_license_at is not null
  from public.contest_entries where id = (select id from e where name = 'aidai')),
  '3) premoderated: pending, handle snapshot and a normalized post link');
update public.contests set require_instagram_post = false where id = (select id from k where name = 'main');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error($$select public.submit_contest_entry((select id from k where name = 'main'), (select path from p where name = 'aidai2'), 2400, 1600, 'x', null, null, null, true, true, true)$$,
  'contest_entry_limit', '3) contest_entry_limit');
select pg_temp.check(public.get_contest_page('nature-test') -> 'me' ->> 'submit_reason' = 'contest_entry_limit'
  and jsonb_array_length(public.get_contest_page('nature-test') -> 'me' -> 'entries') = 1
  and public.get_contest_page('nature-test') -> 'me' -> 'entries' -> 0 ->> 'status' = 'pending',
  '3) the page: my entry (pending) and the reason');

-- Pending entries are visible to the owner and admins only.
select pg_temp.act_as_anon();
select pg_temp.check(not exists (select 1 from public.contest_entries where id = (select id from e where name = 'aidai'))
  and (public.get_contest_entries((select id from k where name = 'main')) ->> 'total')::int = 0
  and public.get_contest_entry((select id from e where name = 'aidai')) is null,
  '3) RLS: guests do not see pending entries');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(not exists (select 1 from public.contest_entries where id = (select id from e where name = 'aidai')),
  '3) RLS: other users do not see pending entries');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(exists (select 1 from public.contest_entries where id = (select id from e where name = 'aidai'))
  and jsonb_array_length(public.get_my_contest_entries()) = 1, '3) the owner sees their pending entry');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error($$select public.admin_moderate_entry((select id from e where name = 'aidai'), 'reject')$$,
  'contest_reason_required', '3) rejecting needs a reason');
select public.admin_moderate_entry((select id from e where name = 'aidai'), 'approve');
select pg_temp.act_as_anon();
select pg_temp.check((public.get_contest_entries((select id from k where name = 'main')) ->> 'total')::int = 1
  and public.get_contest_entry((select id from e where name = 'aidai')) -> 'entry' -> 'location' ->> 'name' = 'Сон-Куль (тест)'
  and public.get_contest_entry((select id from e where name = 'aidai'), 'en') -> 'entry' -> 'location' ->> 'name' = 'Son-Kul (test)',
  '3) approved: visible, with the place in the page language');

-- Without premoderation an entry is approved at once.
select pg_temp.act_as_system();
update public.contests set premoderate_entries = false where id = (select id from k where name = 'main');
select pg_temp.act_as(pg_temp.u(5));
select public.set_instagram_handle('voter.five');
insert into e values ('voter5', public.submit_contest_entry((select id from k where name = 'main'), (select path from p where name = 'voter5'),
  2000, 1500, 'Пики Ала-Арчи', null, null, null, true, true, true));
select pg_temp.check((select status from public.contest_entries where id = (select id from e where name = 'voter5')) = 'approved',
  '3) without premoderation: approved at once');
select public.update_contest_entry((select id from e where name = 'voter5'), 'Пики Ала-Арчи утром', 'С тропы', null,
  'https://www.instagram.com/reel/DEF456gh/');
select pg_temp.check((select title = 'Пики Ала-Арчи утром' and instagram_post_url = 'https://www.instagram.com/reel/DEF456gh/'
  from public.contest_entries where id = (select id from e where name = 'voter5')), '3) the owner edits while entries are open');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error($$select public.update_contest_entry((select id from e where name = 'voter5'), 'чужое')$$,
  'contest_entry_not_found', '3) someone else''s entry cannot be edited');

-- Entries closed.
select pg_temp.act_as_system();
update public.contests set entries_close_at = now() - interval '1 hour' where id = (select id from k where name = 'main');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error($$select public.submit_contest_entry((select id from k where name = 'main'), (select path from p where name = 'aidai2'), 2400, 1600, 'x', null, null, null, true, true, true)$$,
  'contest_not_accepting', '3) contest_not_accepting');
select pg_temp.check_error($$select public.update_contest_entry((select id from e where name = 'aidai'), 'поздно')$$,
  'contest_entry_not_editable', '3) no edits once entries are closed');
select pg_temp.act_as_system();
update public.contests set entries_close_at = now() + interval '2 days' where id = (select id from k where name = 'main');

-- ---------- 4. likes ----------
-- More approved entries by Бакыт and voters.
select pg_temp.act_as_system();
insert into e values
  ('bakyt', pg_temp.entry((select id from k where name = 'main'), pg_temp.u(3), 'Табун у озера', now() - interval '3 hours')),
  ('six', pg_temp.entry((select id from k where name = 'main'), pg_temp.u(6), 'Каньон Сказка', now() - interval '2 hours'));

select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error($$select public.toggle_contest_like((select id from e where name = 'aidai'))$$,
  'contest_own_entry', '4) contest_own_entry');
select pg_temp.act_as(pg_temp.u(9));
select pg_temp.check_error($$select public.toggle_contest_like((select id from e where name = 'aidai'))$$,
  'contest_account_too_new', '4) contest_account_too_new (1 day < 3 days)');
select pg_temp.act_as(pg_temp.u(10));
select pg_temp.check_error($$select public.toggle_contest_like((select id from e where name = 'aidai'))$$,
  'email_not_confirmed', '4) email_not_confirmed');
select pg_temp.act_as(pg_temp.u(11));
select pg_temp.check_error($$select public.toggle_contest_like((select id from e where name = 'aidai'))$$,
  'contest_banned', '4) contest_banned');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(public.toggle_contest_like((select id from e where name = 'aidai')) = '{"liked": true, "likes_count": 1}'::jsonb,
  '4) like: liked, count 1');
select pg_temp.check(public.toggle_contest_like((select id from e where name = 'aidai')) = '{"liked": false, "likes_count": 0}'::jsonb,
  '4) unlike: count 0');
select public.toggle_contest_like((select id from e where name = 'aidai'));
select pg_temp.act_as(pg_temp.u(5));
select public.toggle_contest_like((select id from e where name = 'aidai'));
select pg_temp.act_as(pg_temp.u(6));
select public.toggle_contest_like((select id from e where name = 'aidai'));
select public.toggle_contest_like((select id from e where name = 'bakyt'));
select pg_temp.act_as(pg_temp.u(7));
select public.toggle_contest_like((select id from e where name = 'bakyt'));
select pg_temp.act_as_system();
select pg_temp.check((select likes_count from public.contest_entries where id = (select id from e where name = 'aidai')) = 3
  and (select likes_count from public.contest_entries where id = (select id from e where name = 'bakyt')) = 2,
  '4) likes_count follows the likes');
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check(public.get_contest_entry((select id from e where name = 'bakyt')) -> 'entry' ->> 'liked_by_me' = 'true'
  and public.get_contest_entry((select id from e where name = 'aidai')) -> 'entry' ->> 'liked_by_me' = 'false',
  '4) liked_by_me');

-- The like limit.
select pg_temp.act_as_system();
update public.contests set max_likes_per_user = 1 where id = (select id from k where name = 'main');
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check((public.get_contest_page('nature-test') -> 'me' ->> 'likes_left')::int = 0, '4) likes_left = 0');
select pg_temp.check_error($$select public.toggle_contest_like((select id from e where name = 'aidai'))$$,
  'contest_like_limit', '4) contest_like_limit');
select pg_temp.check((public.toggle_contest_like((select id from e where name = 'bakyt')) ->> 'liked')::boolean = false,
  '4) unliking works at the limit');
select public.toggle_contest_like((select id from e where name = 'bakyt'));
select pg_temp.act_as_system();
update public.contests set max_likes_per_user = 0 where id = (select id from k where name = 'main');
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check(public.get_contest_page('nature-test') -> 'me' -> 'likes_left' = 'null'::jsonb, '4) unlimited: likes_left is null');

-- Rate limit: 20 likes a minute.
select pg_temp.act_as_system();
create temp table many as
  select n, pg_temp.entry((select id from k where name = 'main'), pg_temp.u(3), 'Работа ' || n, now() - make_interval(mins => 30 + n)) as id
  from generate_series(1, 21) n;
grant all on many to authenticated;
select pg_temp.act_as(pg_temp.u(8));
select public.toggle_contest_like(id) from many where n <= 20;
select pg_temp.check_error($$select public.toggle_contest_like((select id from many where n = 21))$$,
  'contest_rate_limited', '4) the 21st like within a minute: contest_rate_limited');

-- Voting closed.
select pg_temp.act_as_system();
update public.contests set voting_open_at = now() + interval '1 hour' where id = (select id from k where name = 'main');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error($$select public.toggle_contest_like((select id from e where name = 'bakyt'))$$,
  'contest_voting_closed', '4) contest_voting_closed before the voting window');
select pg_temp.act_as_system();
update public.contests set voting_open_at = now() - interval '1 day' where id = (select id from k where name = 'main');

-- ---------- 5. comments and counting ----------
select pg_temp.act_as(pg_temp.u(4));
create temp table m (name text primary key, id uuid);
grant all on m to authenticated, anon;
insert into m values ('long1', public.add_contest_comment((select id from e where name = 'aidai'),
  'Потрясающий свет, сразу захотелось туда поехать!'));
select pg_temp.check_error($$select public.add_contest_comment((select id from e where name = 'aidai'), 'Второй через секунду')$$,
  'contest_rate_limited', '5) one comment per 10 seconds');
select pg_temp.act_as_system();
update public.contest_comments set created_at = now() - interval '5 minutes' where id = (select id from m where name = 'long1');
select pg_temp.act_as(pg_temp.u(4));
insert into m values ('long2', public.add_contest_comment((select id from e where name = 'aidai'),
  'И второй длинный комментарий от того же человека.'));
select pg_temp.act_as_system();
update public.contest_comments set created_at = now() - interval '4 minutes' where id = (select id from m where name = 'long2');
select pg_temp.act_as(pg_temp.u(5));
insert into m values ('short', public.add_contest_comment((select id from e where name = 'aidai'), 'Класс!'));
select pg_temp.act_as(pg_temp.u(2));
insert into m values ('own', public.add_contest_comment((select id from e where name = 'aidai'),
  'Спасибо всем за тёплые слова и поддержку!'));
select pg_temp.act_as_system();
select pg_temp.check((select array_agg(x.name order by x.name) from m x join public.contest_comments c on c.id = x.id where c.is_counted)
  = array['long1'], '5) counted: only the first long comment; not the second, the short one or the owner''s');
select pg_temp.check((select counted_comments_count from public.contest_entries where id = (select id from e where name = 'aidai')) = 1,
  '5) counted_comments_count = 1');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_moderate_comment((select id from m where name = 'long1'), 'hide');
select pg_temp.act_as_system();
select pg_temp.check((select is_counted from public.contest_comments where id = (select id from m where name = 'long2'))
  and not (select is_counted from public.contest_comments where id = (select id from m where name = 'long1'))
  and (select counted_comments_count from public.contest_entries where id = (select id from e where name = 'aidai')) = 1,
  '5) the first one hidden: the next qualifying comment counts');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_moderate_comment((select id from m where name = 'long1'), 'restore');
select pg_temp.act_as_system();
select pg_temp.check((select is_counted from public.contest_comments where id = (select id from m where name = 'long1'))
  and not (select is_counted from public.contest_comments where id = (select id from m where name = 'long2')),
  '5) restored: the first one counts again');
-- Editing within 15 minutes; a short text stops counting.
select pg_temp.act_as(pg_temp.u(4));
select public.edit_contest_comment((select id from m where name = 'long1'), 'Коротко');
select pg_temp.act_as_system();
select pg_temp.check((select is_counted from public.contest_comments where id = (select id from m where name = 'long2'))
  and (select edited_at is not null from public.contest_comments where id = (select id from m where name = 'long1')),
  '5) edited to a short text: the next one counts');
update public.contest_comments set created_at = now() - interval '20 minutes' where id = (select id from m where name = 'long1');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error($$select public.edit_contest_comment((select id from m where name = 'long1'), 'Снова длинный текст комментария')$$,
  'contest_comment_edit_too_late', '5) contest_comment_edit_too_late');
select public.delete_contest_comment((select id from m where name = 'long2'));
select pg_temp.act_as_system();
select pg_temp.check((select counted_comments_count from public.contest_entries where id = (select id from e where name = 'aidai')) = 0,
  '5) deleted: nothing counted for this author any more');
-- Ten an hour.
insert into public.contest_comments (contest_id, entry_id, user_id, text, created_at)
select (select id from k where name = 'main'), (select id from e where name = 'bakyt'), pg_temp.u(6),
  'Коммент №' || n, now() - make_interval(mins => 5 + n)
from generate_series(1, 10) n;
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check_error($$select public.add_contest_comment((select id from e where name = 'bakyt'), 'Одиннадцатый за час комментарий')$$,
  'contest_rate_limited', '5) ten comments an hour');
select pg_temp.act_as_system();
select pg_temp.check((select counted_comments_count from public.contest_entries where id = (select id from e where name = 'bakyt')) = 0,
  '5) "Коммент №N" is shorter than 20: not counted');
-- Premoderated comments wait and do not count.
update public.contests set premoderate_comments = true where id = (select id from k where name = 'main');
select pg_temp.act_as(pg_temp.u(7));
insert into m values ('pending', public.add_contest_comment((select id from e where name = 'bakyt'),
  'Очень атмосферно, особенно туман на дальнем плане.'));
select pg_temp.act_as_anon();
select pg_temp.check(not exists (select 1 from public.contest_comments where id = (select id from m where name = 'pending'))
  and (public.get_entry_comments((select id from e where name = 'bakyt')) ->> 'total')::int = 10,
  '5) a pending comment is hidden from guests');
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check((public.get_entry_comments((select id from e where name = 'bakyt')) ->> 'total')::int = 11,
  '5) the author sees their pending comment');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_moderate_comment((select id from m where name = 'pending'), 'approve');
select pg_temp.act_as_system();
select pg_temp.check((select counted_comments_count from public.contest_entries where id = (select id from e where name = 'bakyt')) = 1,
  '5) approved: it counts');
update public.contests set premoderate_comments = false, comments_enabled = false where id = (select id from k where name = 'main');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check_error($$select public.add_contest_comment((select id from e where name = 'bakyt'), 'Комментарии закрыты?')$$,
  'contest_comments_disabled', '5) contest_comments_disabled');
select pg_temp.act_as_system();
update public.contests set comments_enabled = true where id = (select id from k where name = 'main');

-- ---------- 6. score ----------
-- aidai: 3 likes (u4, u5, u6), no counted comments; bakyt: 2 likes (u6, u7), 1 counted comment.
select pg_temp.act_as_system();
select pg_temp.check((select score from public.contest_entries where id = (select id from e where name = 'bakyt')) = 2.5,
  '6) score = likes × 1 + counted × 0.5');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.admin_annul_votes((select id from k where name = 'main'), pg_temp.u(6), null, 'накрутка') = 2,
  '6) annulled both likes of u6');
select pg_temp.act_as_system();
select pg_temp.check((select likes_count = 2 and score = 2 from public.contest_entries where id = (select id from e where name = 'aidai'))
  and (select likes_count = 1 and score = 1.5 from public.contest_entries where id = (select id from e where name = 'bakyt')),
  '6) after the annulment: counts and scores drop');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(public.toggle_contest_like((select id from e where name = 'aidai')) ->> 'liked' = 'true',
  '6) toggling an annulled like keeps it (no unlike, no fresh like)');
select pg_temp.act_as_system();
select pg_temp.check((select likes_count from public.contest_entries where id = (select id from e where name = 'aidai')) = 2
  and (select is_annulled from public.contest_votes where entry_id = (select id from e where name = 'aidai') and user_id = pg_temp.u(6)),
  '6) …the like stays annulled');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_set_jury_score((select id from e where name = 'aidai'), 8);
select pg_temp.check_error($$select public.admin_set_jury_score((select id from e where name = 'aidai'), 11)$$,
  'contest_invalid_score', '6) contest_invalid_score');
select public.admin_upsert_contest(jsonb_build_object('id', (select id from k where name = 'main'),
  'like_weight', 2, 'comment_weight', 1, 'jury_weight', 0.5));
select pg_temp.act_as_system();
select pg_temp.check((select score from public.contest_entries where id = (select id from e where name = 'aidai')) = 2 * 2 + 0 + 8 * 0.5
  and (select score from public.contest_entries where id = (select id from e where name = 'bakyt')) = 1 * 2 + 1 * 1,
  '6) new weights recalculate the contest');
-- Blocking a voter removes their likes from the counts.
update public.profiles set status = 'blocked' where id = pg_temp.u(5);
select pg_temp.check((select likes_count from public.contest_entries where id = (select id from e where name = 'aidai')) = 1,
  '6) a blocked voter''s like does not count');
update public.profiles set status = 'active' where id = pg_temp.u(5);
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.admin_restore_votes((select id from k where name = 'main'), pg_temp.u(6)) = 2, '6) likes restored');
select pg_temp.act_as_system();
select pg_temp.check((select likes_count from public.contest_entries where id = (select id from e where name = 'aidai')) = 3,
  '6) back to 3 likes');

-- ---------- 7. hidden counts ----------
update public.contests set show_counts_during_voting = false where id = (select id from k where name = 'main');
select pg_temp.act_as_anon();
select pg_temp.check(public.get_contest_entry((select id from e where name = 'aidai')) -> 'entry' -> 'likes_count' = 'null'::jsonb
  and public.get_contest_entry((select id from e where name = 'aidai')) -> 'entry' -> 'score' = 'null'::jsonb,
  '7) guests: counts hidden');
select pg_temp.check_error($$select likes_count from public.contest_entries limit 1$$, 'permission denied', '7) the counter column is not readable directly');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((public.get_contest_entry((select id from e where name = 'aidai')) -> 'entry' ->> 'likes_count')::int = 3
  and public.get_contest_entry((select id from e where name = 'bakyt')) -> 'entry' -> 'likes_count' = 'null'::jsonb,
  '7) the owner sees their own counts only');
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check(public.toggle_contest_like((select id from e where name = 'six')) -> 'likes_count' = 'null'::jsonb,
  '7) toggle_contest_like returns no count while hidden');
select pg_temp.check(pg_temp.titles((select id from k where name = 'main'), 'popular')
  = pg_temp.titles((select id from k where name = 'main'), 'new'),
  '7) "popular" falls back to "new" while counts are hidden');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((public.get_contest_entry((select id from e where name = 'bakyt')) -> 'entry' ->> 'likes_count')::int = 2,
  '7) admins see every count');
select pg_temp.act_as_system();
update public.contests set show_counts_during_voting = true where id = (select id from k where name = 'main');

-- ---------- 8. order ----------
select pg_temp.act_as_anon();
select pg_temp.check(pg_temp.titles((select id from k where name = 'main'), 'random', 42)
  = pg_temp.titles((select id from k where name = 'main'), 'random', 42), '8) random: the same seed, the same order');
select pg_temp.check(pg_temp.titles((select id from k where name = 'main'), 'random', 42)
  <> pg_temp.titles((select id from k where name = 'main'), 'random', 7), '8) random: another seed, another order');
select pg_temp.check((pg_temp.titles((select id from k where name = 'main'), 'popular'))[1:2] = array['Утро на Сон-Куле', 'Табун у озера'],
  '8) popular: most likes first');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_moderate_entry((select id from e where name = 'six'), 'pin');
select pg_temp.act_as_anon();
select pg_temp.check((pg_temp.titles((select id from k where name = 'main'), 'popular'))[1] = 'Каньон Сказка', '8) pinned first');
select pg_temp.check(public.get_contest_entry((select id from e where name = 'aidai'), 'ru', 'popular') ->> 'prev_id'
  = (select id from e where name = 'six')::text, '8) prev/next follow the same order');
select pg_temp.check(jsonb_array_length(public.get_contest_entries((select id from k where name = 'main'), 'new', 0, 5, 0) -> 'entries') = 5
  and (public.get_contest_entries((select id from k where name = 'main'), 'new', 0, 5, 0) ->> 'total')::int = 25,
  '8) paging: limit and total');

-- ---------- 9. reports, withdrawal ----------
select pg_temp.act_as(pg_temp.u(7));
select public.report_contest_content('entry', (select id from e where name = 'six'), 'stolen_photo', 'Это фото из интернета');
select pg_temp.check_error($$select public.report_contest_content('entry', (select id from e where name = 'six'), 'spam')$$,
  'contest_report_duplicate', '9) contest_report_duplicate');
select pg_temp.check_error($$select public.report_contest_content('entry', (select id from e where name = 'bakyt'), 'other')$$,
  'contest_report_invalid', '9) "other" needs a comment');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_resolve_report((select id from public.contest_reports where reporter_id = pg_temp.u(7)));
select pg_temp.act_as(pg_temp.u(5));
select public.withdraw_contest_entry((select id from e where name = 'voter5'));
select pg_temp.act_as_anon();
select pg_temp.check(public.get_contest_entry((select id from e where name = 'voter5')) is null, '9) a withdrawn entry leaves the gallery');

-- ---------- 9a. the file of a photo that takes part stays (health audit HA-0085) ----------
-- An application whose answer was lost deletes «its unsent photo»; the entry is in.
create function pg_temp.delete_photo(_path text) returns integer language plpgsql as $$
declare _n integer;
begin
  delete from storage.objects where bucket_id = 'contest-entries' and name = _path;
  get diagnostics _n = row_count;
  return _n;
end $$;
select pg_temp.act_as_system();
create temp table photos as
  select (select e.photo_path from public.contest_entries e where e.user_id = pg_temp.u(2) and e.photo_path is not null limit 1) as used,
    pg_temp.photo((select id from k where name = 'main'), pg_temp.u(2), 901) as unsent,
    pg_temp.photo((select id from k where name = 'main'), pg_temp.u(2), 902) as unsent2;
grant select on photos to authenticated;
select pg_temp.check((select used is not null from photos), '9a) Айдай has an entry with an uploaded photo');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.delete_photo((select used from photos)) = 0, '9a) the author does not delete the photo of an entry');
select pg_temp.check(pg_temp.delete_photo((select unsent from photos)) = 1, '9a) …but an upload that was never sent');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.delete_photo((select unsent2 from photos)) = 0, '9a) nobody else''s');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.delete_photo((select used from photos)) = 0, '9a) nor does an administrator delete the photo of an entry');
select pg_temp.check(pg_temp.delete_photo((select unsent2 from photos)) = 1, '9a) …an unsent one they do');

-- ---------- 10. stages (cron) ----------
select pg_temp.act_as(pg_temp.u(1));
insert into k values
  ('c_announced', public.admin_upsert_contest(jsonb_build_object('slug', 'cron-a', 'title', 'Анонс',
    'entries_open_at', now() - interval '1 hour', 'entries_close_at', now() + interval '3 days',
    'voting_open_at', now() + interval '1 day', 'voting_close_at', now() + interval '6 days'))),
  ('c_to_voting', public.admin_upsert_contest(jsonb_build_object('slug', 'cron-b', 'title', 'Приём',
    'entries_open_at', now() - interval '5 days', 'entries_close_at', now() - interval '1 hour',
    'voting_open_at', now() - interval '2 days', 'voting_close_at', now() + interval '6 days'))),
  ('c_overlap', public.admin_upsert_contest(jsonb_build_object('slug', 'cron-c', 'title', 'Пересечение',
    'entries_open_at', now() - interval '5 days', 'entries_close_at', now() + interval '1 day',
    'voting_open_at', now() - interval '2 days', 'voting_close_at', now() + interval '6 days'))),
  ('c_to_judging', public.admin_upsert_contest(jsonb_build_object('slug', 'cron-d', 'title', 'Голосование',
    'entries_open_at', now() - interval '9 days', 'entries_close_at', now() - interval '5 days',
    'voting_open_at', now() - interval '5 days', 'voting_close_at', now() - interval '1 minute')));
select public.admin_set_contest_status((select id from k where name = 'c_announced'), 'announced');
select public.admin_set_contest_status((select id from k where name = 'c_to_voting'), 'accepting');
select public.admin_set_contest_status((select id from k where name = 'c_overlap'), 'accepting');
select public.admin_set_contest_status((select id from k where name = 'c_to_judging'), 'voting');
select pg_temp.act_as_system();
select pg_temp.check(public.contest_advance_stages() = 3, '10) three changes');
select pg_temp.check((select array_agg(c.status order by k.name) from k join public.contests c on c.id = k.id
    where k.name like 'c\_%') = array['accepting', 'accepting', 'judging', 'voting'],
  '10) announced → accepting, overlap stays accepting, → voting, → judging; never finished');
select pg_temp.check((select count(*) from public.contest_events ev join k on k.id = ev.contest_id
    where k.name like 'c\_%' and ev.payload ->> 'by' is null) = 3, '10) each change is in contest_events');
select pg_temp.check(public.contest_advance_stages() = 0, '10) a second run changes nothing');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error($$select public.contest_advance_stages()$$, 'admin_only', '10) users cannot run it');

-- ---------- 11. results ----------
-- Score mode with ties: equal score → more likes; equal likes → earlier entry.
select pg_temp.act_as(pg_temp.u(1));
insert into k values ('r_score', public.admin_upsert_contest(jsonb_build_object('slug', 'res-score', 'title', 'Итоги по баллам',
  'entries_open_at', now() - interval '9 days', 'entries_close_at', now() - interval '5 days',
  'voting_open_at', now() - interval '5 days', 'voting_close_at', now() - interval '1 day',
  'like_weight', 1, 'jury_weight', 1, 'prize_places', 2, 'audience_award', true)));
select pg_temp.act_as_system();
update public.contests set status = 'judging' where id = (select id from k where name = 'r_score');
insert into e values
  ('s_a', pg_temp.entry((select id from k where name = 'r_score'), pg_temp.u(2), 'A', now() - interval '8 days')),
  ('s_b', pg_temp.entry((select id from k where name = 'r_score'), pg_temp.u(3), 'B', now() - interval '7 days')),
  ('s_c', pg_temp.entry((select id from k where name = 'r_score'), pg_temp.u(4), 'C', now() - interval '6 days')),
  ('s_d', pg_temp.entry((select id from k where name = 'r_score'), pg_temp.u(5), 'D', now() - interval '5 days'));
-- A: 2 likes + jury 1 = 3; B: 3 likes = 3; C: 1 like + jury 2 = 3 (earlier than D); D: 2 likes = 2.
insert into public.contest_votes (contest_id, entry_id, user_id, created_at)
select (select id from k where name = 'r_score'), (select id from e where name = x.e), pg_temp.u(x.u), now() - interval '3 days'
from (values ('s_a', 21), ('s_a', 22), ('s_b', 21), ('s_b', 22), ('s_b', 23), ('s_c', 24), ('s_d', 21), ('s_d', 22)) x(e, u);
update public.contest_entries set jury_score = 1 where id = (select id from e where name = 's_a');
update public.contest_entries set jury_score = 2 where id = (select id from e where name = 's_c');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((select array_agg(r ->> 'entry_id' order by (r ->> 'place')::int nulls last)
    from jsonb_array_elements(public.admin_preview_results((select id from k where name = 'r_score')) -> 'results') r)
  = array[(select id from e where name = 's_b')::text, (select id from e where name = 's_a')::text,
          (select id from e where name = 's_d')::text],
  '11) score: ties by likes, then the earlier entry; audience award: most likes without a place (D before C)');
select pg_temp.check((select place from public.contest_entries where id = (select id from e where name = 's_b')) is null,
  '11) the preview saves nothing');
select pg_temp.act_as_anon();
select pg_temp.check(public.get_contest_page('res-score') -> 'winners' = 'null'::jsonb, '11) no winners before publishing');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_publish_results((select id from k where name = 'r_score'));
select pg_temp.act_as_anon();
select pg_temp.check((select string_agg(coalesce(x ->> 'place', 'audience') || ':' || (x ->> 'title'), ',')
    from jsonb_array_elements(public.get_contest_page('res-score') -> 'winners') x) = '1:B,2:A,audience:D'
  and public.get_contest_page('res-score') -> 'contest' ->> 'status' = 'finished',
  '11) published: winners on the page, status finished');
select pg_temp.check(pg_temp.titles((select id from k where name = 'r_score'), 'new') = array['B', 'A', 'D', 'C'],
  '11) after publishing, places come first in the gallery');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error($$select public.admin_publish_results((select id from k where name = 'r_score'))$$,
  'contest_not_judging', '11) publishing twice: contest_not_judging');

-- Jury mode.
insert into k values ('r_jury', public.admin_upsert_contest(jsonb_build_object('slug', 'res-jury', 'title', 'Итоги жюри',
  'entries_open_at', now() - interval '9 days', 'entries_close_at', now() - interval '5 days',
  'voting_open_at', now() - interval '5 days', 'voting_close_at', now() - interval '1 day',
  'winner_mode', 'jury', 'prize_places', 2)));
select pg_temp.act_as_system();
update public.contests set status = 'judging' where id = (select id from k where name = 'r_jury');
insert into e values
  ('j_a', pg_temp.entry((select id from k where name = 'r_jury'), pg_temp.u(2), 'JA')),
  ('j_b', pg_temp.entry((select id from k where name = 'r_jury'), pg_temp.u(3), 'JB')),
  ('j_c', pg_temp.entry((select id from k where name = 'r_jury'), pg_temp.u(4), 'JC'));
insert into public.contest_votes (contest_id, entry_id, user_id, created_at)
select (select id from k where name = 'r_jury'), (select id from e where name = 'j_a'), pg_temp.u(n), now() - interval '2 days'
from generate_series(21, 25) n;
update public.contest_entries set jury_score = 9 where id = (select id from e where name = 'j_c');
update public.contest_entries set jury_score = 7 where id = (select id from e where name = 'j_b');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_publish_results((select id from k where name = 'r_jury'));
select pg_temp.check((select array_agg(title order by place) from public.contest_entries
    where contest_id = (select id from k where name = 'r_jury') and place is not null) = array['JC', 'JB'],
  '11) jury: the jury score decides, likes do not');

-- Manual mode.
insert into k values ('r_manual', public.admin_upsert_contest(jsonb_build_object('slug', 'res-manual', 'title', 'Итоги вручную',
  'entries_open_at', now() - interval '9 days', 'entries_close_at', now() - interval '5 days',
  'voting_open_at', now() - interval '5 days', 'voting_close_at', now() - interval '1 day',
  'winner_mode', 'manual', 'prize_places', 2, 'audience_award', true)));
select pg_temp.act_as_system();
update public.contests set status = 'judging' where id = (select id from k where name = 'r_manual');
insert into e values
  ('m_a', pg_temp.entry((select id from k where name = 'r_manual'), pg_temp.u(2), 'MA')),
  ('m_b', pg_temp.entry((select id from k where name = 'r_manual'), pg_temp.u(3), 'MB')),
  ('m_c', pg_temp.entry((select id from k where name = 'r_manual'), pg_temp.u(4), 'MC'));
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error($$select public.admin_publish_results((select id from k where name = 'r_manual'))$$,
  'contest_places_required', '11) manual: contest_places_required');
select pg_temp.check_error($$select public.admin_set_places((select id from k where name = 'r_manual'),
    jsonb_build_array(jsonb_build_object('entry_id', (select id from e where name = 'm_a'), 'place', 3)))$$,
  'contest_invalid_places', '11) a place beyond prize_places');
select pg_temp.check_error($$select public.admin_set_places((select id from k where name = 'r_manual'),
    jsonb_build_array(jsonb_build_object('entry_id', (select id from e where name = 'm_a'), 'place', 1),
                      jsonb_build_object('entry_id', (select id from e where name = 'm_b'), 'place', 1)))$$,
  'contest_invalid_places', '11) the same place twice');
select public.admin_set_places((select id from k where name = 'r_manual'),
  jsonb_build_array(jsonb_build_object('entry_id', (select id from e where name = 'm_c'), 'place', 1),
                    jsonb_build_object('entry_id', (select id from e where name = 'm_a'), 'place', 2)),
  (select id from e where name = 'm_b'));
select public.admin_publish_results((select id from k where name = 'r_manual'));
select pg_temp.check((select string_agg(title || ':' || coalesce(place::text, '-') || ':' || is_audience_award, ',' order by title)
    from public.contest_entries where contest_id = (select id from k where name = 'r_manual'))
  = 'MA:2:false,MB:-:true,MC:1:false', '11) manual: places and the audience award as set');
select pg_temp.check((select count(*) from public.admin_audit_log where action in ('contest.places', 'contest.publish_results')) = 4,
  '11) places and publishing are in the admin log');

-- ---------- 12. anti-fraud ----------
-- Burst: 10 likes for one entry within 10 minutes; a fast voter: 15 likes within a minute;
-- cluster: 6 accounts created within the same hour (…31–…36) liking the same entry;
-- those also make more than 30% young likes? No — they are 2 days old at the time of liking:
-- young voters come from u9 (1 day old) instead.
select pg_temp.act_as_system();
insert into public.contest_votes (contest_id, entry_id, user_id, created_at)
select (select id from k where name = 'main'), (select id from e where name = 'six'), pg_temp.u(n),
  now() - interval '3 hours' + make_interval(secs => n * 20)
from generate_series(21, 36) n
on conflict (entry_id, user_id) do nothing;
insert into public.contest_votes (contest_id, entry_id, user_id, created_at)
select (select id from k where name = 'main'), m.id, pg_temp.u(40), now() - interval '2 hours' + make_interval(secs => m.n * 3)
from many m where m.n <= 16;
insert into e values ('young', pg_temp.entry((select id from k where name = 'main'), pg_temp.u(39), 'Юная'));
insert into public.contest_votes (contest_id, entry_id, user_id, created_at) values
  ((select id from k where name = 'main'), (select id from e where name = 'young'), pg_temp.u(9), now() - interval '1 hour'),
  ((select id from k where name = 'main'), (select id from e where name = 'young'), pg_temp.u(4), now() - interval '1 hour');
select pg_temp.act_as(pg_temp.u(1));
create temp table sus as select public.admin_contest_suspicious((select id from k where name = 'main')) as j;
select pg_temp.check(exists (select 1 from sus, jsonb_array_elements(j -> 'bursts') b
    where b ->> 'entry_id' = (select id from e where name = 'six')::text and (b ->> 'votes')::int >= 10),
  '12) bursts: 10+ likes for one entry within 10 minutes');
select pg_temp.check(exists (select 1 from sus, jsonb_array_elements(j -> 'fast_voters') f
    where f ->> 'user_id' = pg_temp.u(40)::text and (f ->> 'likes')::int >= 15),
  '12) fast voters: 15+ likes within a minute');
select pg_temp.check(exists (select 1 from sus, jsonb_array_elements(j -> 'clusters') c
    where c ->> 'entry_id' = (select id from e where name = 'six')::text and (c ->> 'accounts')::int = 6),
  '12) clusters: 6 accounts from the same hour on one entry');
select pg_temp.check(exists (select 1 from sus, jsonb_array_elements(j -> 'young_voters') y
    where y ->> 'entry_id' = (select id from e where name = 'young')::text and (y ->> 'share')::numeric = 0.5)
  and not exists (select 1 from sus, jsonb_array_elements(j -> 'young_voters') y
    where y ->> 'entry_id' = (select id from e where name = 'aidai')::text),
  '12) young voters: more than 30% of likes from accounts younger than 7 days');
select pg_temp.check((select count(*) from public.admin_contest_export((select id from k where name = 'main'))) = 26
  and exists (select 1 from public.admin_contest_export((select id from k where name = 'main'))
              where email = 'contest-2@test.kg' and instagram_handle = 'aidai_kg'),
  '12) the export: every entry, with email and Instagram');
select public.admin_ban_from_contests(pg_temp.u(40), now() + interval '1 year', 'накрутка');
select pg_temp.check_error($$select public.admin_ban_from_contests(pg_temp.u(40), now() + interval '1 year')$$,
  'contest_reason_required', '12) a ban needs a reason');

-- ---------- 13. RLS ----------
select pg_temp.act_as_anon();
select pg_temp.check_error($$select count(*) from public.contest_votes$$, 'permission denied', '13) guests cannot read likes');
select pg_temp.check_error($$select count(*) from public.contest_reports$$, 'permission denied', '13) guests cannot read reports');
select pg_temp.check_error($$insert into public.contest_comments (contest_id, entry_id, user_id, text) values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'x')$$,
  'permission denied', '13) no direct writes');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check((select count(*) from public.contest_votes) = (select count(*) from public.contest_votes where user_id = pg_temp.u(4))
  and (select count(*) from public.contest_votes) > 0, '13) users read only their own likes');
select pg_temp.check_error($$update public.contest_entries set place = 1 where true$$, 'permission denied', '13) users cannot write entries');
select pg_temp.check((select count(*) from public.contest_events) = 0, '13) users see no events');

-- ---------- 14. lists and the banner ----------
select pg_temp.act_as_anon();
select pg_temp.check(jsonb_array_length(public.get_contests('ru', 'finished')) = 3
  and (select bool_and(x ->> 'status' = 'finished') from jsonb_array_elements(public.get_contests('ru', 'finished')) x),
  '14) finished contests');
select pg_temp.check((select bool_and(x ->> 'status' in ('accepting', 'voting', 'judging')) from jsonb_array_elements(public.get_contests('ru', 'active')) x)
  and not exists (select 1 from jsonb_array_elements(public.get_contests('ru', 'active')) x where x ->> 'slug' like 'res-%'),
  '14) active contests');
select pg_temp.check(public.get_active_contest_banner('ru') ->> 'slug' in ('nature-test', 'cron-b', 'cron-c'),
  '14) the banner: a contest that accepts entries or votes');
select pg_temp.check((select (x ->> 'participants_count')::int from jsonb_array_elements(public.get_contests('ru', 'active')) x
    where x ->> 'slug' = 'nature-test') = 4, '14) participants: authors of approved entries (the withdrawn one is not)');

-- ---------- 15. demo data ----------
select pg_temp.act_as_system();
insert into public.organizer_profiles (user_id, slug, display_name, is_demo)
select pg_temp.u(n), 'contest-demo-' || n, 'Демо ' || n, true from generate_series(21, 28) n;
select pg_temp.check((public.contests_seed_demo() ->> 'contests')::int = 2, '15) demo contests created');
select pg_temp.check(
  (select count(*) from public.contest_entries e join public.contests c on c.id = e.contest_id
   where c.slug = 'demo-best-nature-photo-kyrgyzstan' and e.status = 'approved') = 12
  and (select count(*) from public.contest_entries e join public.contests c on c.id = e.contest_id
       where c.slug = 'demo-best-nature-photo-kyrgyzstan' and e.status = 'pending') = 1
  and (select count(*) from public.contest_votes v join public.contests c on c.id = v.contest_id
       where c.slug = 'demo-best-nature-photo-kyrgyzstan') = 57
  and (select count(*) from public.contest_comments m join public.contests c on c.id = m.contest_id
       where c.slug = 'demo-best-nature-photo-kyrgyzstan') = 25
  and exists (select 1 from public.contest_translations t join public.contests c on c.id = t.contest_id
              where c.slug = 'demo-best-nature-photo-kyrgyzstan' and t.lang = 'en')
  and (select status from public.contests where slug = 'demo-best-nature-photo-kyrgyzstan') = 'voting',
  '15) «Лучшее фото природы»: voting, 12 + 1 entries, 57 likes (8 demo users: at most 7 per entry), 25 comments, English');
select pg_temp.check((select count(*) from public.contest_entries e join public.contests c on c.id = e.contest_id
    where c.slug = 'demo-autumn-in-the-mountains' and e.place is not null) = 3
  and (select count(*) from public.contest_entries e join public.contests c on c.id = e.contest_id
       where c.slug = 'demo-autumn-in-the-mountains' and e.is_audience_award) = 1
  and (select results_published_at is not null and status = 'finished' from public.contests where slug = 'demo-autumn-in-the-mountains'),
  '15) «Осень в горах»: finished, 3 places and the audience award');
select pg_temp.check((select sum(counted_comments_count) from public.contest_entries e join public.contests c on c.id = e.contest_id
    where c.slug = 'demo-best-nature-photo-kyrgyzstan') between 10 and 25, '15) long demo comments count');
select pg_temp.check(public.contests_seed_demo() ->> 'skipped' = 'exists', '15) seeding twice does nothing');
select pg_temp.check((public.purge_demo_data() ->> 'contests')::int = 2, '15) purge_demo_data: 2 contests');
select pg_temp.check(not exists (select 1 from public.contests where is_demo)
  and not exists (select 1 from public.contest_entries where is_demo)
  and not exists (select 1 from public.contest_comments where is_demo)
  and not exists (select 1 from public.contest_translations t where t.is_demo)
  and exists (select 1 from public.contests where slug = 'nature-test'),
  '15) purge_demo_data removes the demo contests and nothing else');

rollback;
