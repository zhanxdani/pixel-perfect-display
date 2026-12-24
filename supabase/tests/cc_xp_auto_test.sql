-- Tests for experience from tours, reviews and contests, the achievements
-- they unlock and experience back-dated — supabase/migrations/20261207130000_cc_xp_auto.sql
-- (docs/xp.md, «Опыт за туры, отзывы и конкурсы»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_xp_auto_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …»; the
-- first failing check aborts.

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

-- The error's code (the text before «:»), or null when there is none.
create function pg_temp.error_of(_sql text) returns text language plpgsql as $$
begin
  execute _sql;
  return null;
exception when others then
  return split_part(sqlerrm, ':', 1);
end $$;

-- People: …01 the organizer, …02–…05 travellers, …06 an admin, …07 the host of
-- a trip together, …08 and …09 its members, …10 a traveller abroad, …11 a
-- contest author, …12–…14 travellers of the past (back-dated experience).
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7f500000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.id(_n integer) returns uuid language sql immutable as $$
  select ('7f5a0000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
-- Read as the owner of the test.
create function pg_temp.total(_n integer) returns integer language sql security definer as $$
  select coalesce((select total from public.traveller_xp where user_id = pg_temp.u(_n)), 0) $$;
create function pg_temp.rules(_n integer) returns text[] language sql security definer as $$
  select coalesce(array_agg(l.rule_code || ':' || l.amount order by l.rule_code, l.source_ref), '{}')
  from public.xp_ledger l
  where l.user_id = pg_temp.u(_n) and l.reverses_id is null and l.reversed_by is null $$;
create function pg_temp.has(_n integer, _code text) returns boolean language sql security definer as $$
  select exists (select 1 from public.xp_user_achievements where user_id = pg_temp.u(_n) and code = _code) $$;
create function pg_temp.loud_events() returns bigint language sql security definer as $$
  select count(*) from public.xp_events where not quiet $$;
-- A booking of a tour, accepted (the organizer answered), on a past date.
create function pg_temp.book(_n integer, _tour integer, _tourist integer, _status text default 'accepted')
returns uuid language plpgsql security definer as $$
begin
  insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status)
  values (pg_temp.id(_n), pg_temp.id(_tour), pg_temp.u(_tourist), 'Турист ' || _tourist, '+996555000' || lpad(_tourist::text, 3, '0'),
    date '2025-09-10', _status);
  return pg_temp.id(_n);
end $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'xpauto-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 14) n;
update public.profiles set username = 'xpauto_' || n from generate_series(1, 14) n where id = pg_temp.u(n);
update public.profiles set is_admin = true where id = pg_temp.u(6);

-- Places: a 4100 m pass in Naryn, the shore of Issyk-Kul at 1600 m.
insert into public.regions (id, name_ru, name_en, slug) values
  (pg_temp.id(901), 'Нарынская область', 'Naryn Region', 'xp-naryn'),
  (pg_temp.id(902), 'Иссык-Кульская область', 'Issyk-Kul Region', 'xp-issyk-kul');
update public.battle_regions set region_id = pg_temp.id(901) where code = 'naryn';
update public.battle_regions set region_id = pg_temp.id(902) where code = 'issyk_kul';
insert into public.locations (id, region_id, name_ru, name_en, slug, altitude, lat, lng) values
  (pg_temp.id(911), pg_temp.id(901), 'Перевал Высокий', 'High Pass', 'xp-high-pass', 4100, 41.4, 75.9),
  (pg_temp.id(912), pg_temp.id(902), 'Берег Иссык-Куля', 'Issyk-Kul shore', 'xp-issyk-shore', 1600, 42.6, 77.1);
insert into public.xp_place_tags (location_id, tag) values (pg_temp.id(912), 'issyk_kul') on conflict do nothing;

-- Tours of the organizer: TA two days at 4100 m, TB a day on Issyk-Kul, TC a
-- day without places (trips together), TW «Around the world» abroad.
insert into public.organizer_profiles (id, user_id, display_name, type)
values (pg_temp.id(920), pg_temp.u(1), 'Опыт Трек', 'company');
insert into public.tours (id, organizer_id, slug, title, price_kgs, duration_hours, format, status, published_at, max_participants) values
  (pg_temp.id(921), pg_temp.id(920), 'xp-ta', 'Два дня на перевале', 9000, 48, 'group', 'published', now(), 10),
  (pg_temp.id(922), pg_temp.id(920), 'xp-tb', 'День на Иссык-Куле', 3000, 8, 'group', 'published', now(), 10),
  (pg_temp.id(923), pg_temp.id(920), 'xp-tc', 'Прогулка', 1000, 6, 'group', 'published', now(), 10),
  (pg_temp.id(924), pg_temp.id(920), 'xp-tw', 'Неделя в Стамбуле', 90000, 72, 'group', 'published', now(), 10);
insert into public.tour_locations (tour_id, location_id) values
  (pg_temp.id(921), pg_temp.id(911)),
  (pg_temp.id(922), pg_temp.id(912)),
  (pg_temp.id(924), pg_temp.id(911));
insert into public.tour_categories (tour_id, category_id)
select pg_temp.id(924), c.id from public.categories c where c.slug = 'type-agencies';

-- ====================================================================
-- 0) The migration
-- ====================================================================
select pg_temp.check(exists (select 1 from public.cc_migration_marks where name = '20261207130000_cc_xp_auto'),
  '0) the migration left its mark');
select pg_temp.check(not has_table_privilege('authenticated', 'public.xp_booking_completions', 'select')
  and not has_table_privilege('anon', 'public.xp_booking_completions', 'select'),
  '0) the marks are closed to clients');
select pg_temp.check(not has_function_privilege('authenticated', 'public.xp_award_due()', 'execute')
  and not has_function_privilege('authenticated', 'public._xp_sync_user(uuid, boolean)', 'execute'),
  '0) the job and the sync are not for clients');

-- ====================================================================
-- 1) The organizer marks «took place»: experience at once
-- ====================================================================
select pg_temp.book(1, 921, 2);
select pg_temp.act_as(pg_temp.u(1));
select public.change_booking_status(pg_temp.id(1), 'completed');
select pg_temp.owner();
select pg_temp.check((select marked_by_role from public.xp_booking_completions where booking_id = pg_temp.id(1)) = 'organizer'
  and (select awarded_at is not null from public.xp_booking_completions where booking_id = pg_temp.id(1)),
  '1) the mark is the organizer''s, awarded');
select pg_temp.check(pg_temp.rules(2) = array['achievement:50', 'achievement:150', 'achievement:50', 'achievement:50',
    'new_region:50', 'tour_altitude:100', 'tour_completed:100', 'tour_multiday:50'],
  '1) +100 tour, +50 two days, +100 at 4100 m, +50 new region, achievements: ' || pg_temp.rules(2)::text);
select pg_temp.check(pg_temp.total(2) = 600, '1) the total is 600 (' || pg_temp.total(2) || ')');
select pg_temp.check(pg_temp.has(2, 'first_tour') and pg_temp.has(2, 'alt_3000') and pg_temp.has(2, 'alt_4000')
  and pg_temp.has(2, 'tent') and not pg_temp.has(2, 'alt_5000') and not pg_temp.has(2, 'winter'),
  '1) first_tour, alt_3000, alt_4000, tent — not alt_5000, not winter (September)');
select pg_temp.check(exists (select 1 from public.xp_events where user_id = pg_temp.u(2)
    and kind = 'achievement_unlocked' and payload ->> 'code' = 'first_tour' and not quiet),
  '1) the traveller hears about first_tour');
select pg_temp.check(pg_temp.total(1) = 0, '1) the organizer gets nothing for his tour');

-- ====================================================================
-- 2) Status changed again: as after one pass (Review Focus 1)
-- ====================================================================
select pg_temp.act_as(pg_temp.u(6));
select public.admin_change_booking_status(pg_temp.id(1), 'accepted', 'Тур ещё не прошёл');
select pg_temp.owner();
select pg_temp.check(pg_temp.total(2) = 0 and pg_temp.rules(2) = '{}' and not pg_temp.has(2, 'first_tour'),
  '2) back to accepted: total 0, no active rows, no achievements');
select pg_temp.check(not exists (select 1 from public.xp_booking_completions where booking_id = pg_temp.id(1)),
  '2) …and the mark is gone');
select pg_temp.act_as(pg_temp.u(6));
select public.admin_change_booking_status(pg_temp.id(1), 'completed', 'Тур прошёл');
select pg_temp.owner();
select pg_temp.check(pg_temp.total(2) = 600 and array_length(pg_temp.rules(2), 1) = 8,
  '2) completed again by the admin: 600 and the same eight rows (' || pg_temp.total(2) || ')');
select pg_temp.check((select marked_by_role from public.xp_booking_completions where booking_id = pg_temp.id(1)) = 'admin',
  '2) the admin''s mark counts at once');
select pg_temp.act_as(pg_temp.u(6));
select public.admin_change_booking_status(pg_temp.id(1), 'accepted', 'Снова ошибка');
select public.admin_change_booking_status(pg_temp.id(1), 'completed', 'И снова прошёл');
select pg_temp.owner();
select pg_temp.check(pg_temp.total(2) = 600 and array_length(pg_temp.rules(2), 1) = 8,
  '2) a third pass: still 600');

-- ====================================================================
-- 3) The traveller marks «took place»: experience after 7 days
-- ====================================================================
select pg_temp.book(3, 922, 3);
select pg_temp.act_as(pg_temp.u(3));
select public.change_booking_status(pg_temp.id(3), 'completed');
select pg_temp.owner();
select pg_temp.check(pg_temp.total(3) = 0, '3) the traveller''s mark: nothing yet');
select pg_temp.check((select marked_by_role = 'tourist' and award_after between now() + interval '7 days' - interval '1 minute'
      and now() + interval '7 days' + interval '1 minute' and awarded_at is null
    from public.xp_booking_completions where booking_id = pg_temp.id(3)),
  '3) the mark waits 7 days');
select pg_temp.check(exists (select 1 from public.booking_emails e
    where e.booking_id = pg_temp.id(3) and e.kind = 'xp_tourist_completed' and e.to_email = 'xpauto-1@test.kg'),
  '3) the organizer gets an email «the traveller marked the tour»');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((select can_dispute from public.organizer_xp_marks(array[pg_temp.id(3)])),
  '3) the organizer sees «Dispute»');
select pg_temp.check((select count(*) from public.organizer_xp_marks(null)) = 1,
  '3) …only the traveller''s marks of his tours');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select count(*) from public.organizer_xp_marks(null)) = 0, '3) a stranger sees none');
select pg_temp.check(pg_temp.error_of(format('select public.organizer_xp_dispute(%L, null)', pg_temp.id(3))) = 'booking_not_found',
  '3) a stranger cannot dispute');
select pg_temp.owner();
select public.xp_award_due();
select pg_temp.check(pg_temp.total(3) = 0, '3) the job before the date: nothing');
update public.xp_booking_completions set award_after = now() - interval '1 second' where booking_id = pg_temp.id(3);
select pg_temp.check((public.xp_award_due() ->> 'awarded')::int = 1, '3) the job after 7 days awards one mark');
select pg_temp.check(pg_temp.total(3) = 230
    and pg_temp.has(3, 'first_tour') and pg_temp.has(3, 'issyk_kul') and not pg_temp.has(3, 'tent'),
  '3) +100 tour, +50 new region, first_tour, issyk_kul: 230 (' || pg_temp.total(3) || ')');
select pg_temp.check((public.xp_award_due() ->> 'awarded')::int = 0 and pg_temp.total(3) = 230,
  '3) the job again: nothing more');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of(format('select public.organizer_xp_dispute(%L, null)', pg_temp.id(3))) = 'xp_dispute_too_late',
  '3) too late to dispute after the date');
select pg_temp.check(pg_temp.error_of(format('select public.organizer_xp_dispute(%L, null)', pg_temp.id(1))) = 'xp_dispute_not_allowed',
  '3) the organizer''s or admin''s own mark is not disputed');

-- ====================================================================
-- 4) Disputed: never
-- ====================================================================
select pg_temp.book(4, 922, 4);
select pg_temp.act_as(pg_temp.u(4));
select public.change_booking_status(pg_temp.id(4), 'completed');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of(format('select public.organizer_xp_dispute(%L, %L)', pg_temp.id(4), repeat('x', 501)))
    = 'xp_dispute_note_too_long', '4) a note up to 500 characters');
select public.organizer_xp_dispute(pg_temp.id(4), 'Турист не приехал');
select pg_temp.check(pg_temp.error_of(format('select public.organizer_xp_dispute(%L, null)', pg_temp.id(4))) = 'xp_dispute_already',
  '4) disputed once');
select pg_temp.check(not (select can_dispute from public.organizer_xp_marks(array[pg_temp.id(4)]))
  and (select disputed_at is not null from public.organizer_xp_marks(array[pg_temp.id(4)])),
  '4) the cabinet shows it disputed');
select pg_temp.owner();
update public.xp_booking_completions set award_after = now() - interval '1 second' where booking_id = pg_temp.id(4);
select public.xp_award_due();
select pg_temp.check(pg_temp.total(4) = 0, '4) disputed: 0 after the date');

-- ====================================================================
-- 5) The booking deleted: 0
-- ====================================================================
select pg_temp.book(5, 921, 5);
select pg_temp.act_as(pg_temp.u(1));
select public.change_booking_status(pg_temp.id(5), 'completed');
select pg_temp.owner();
select pg_temp.check(pg_temp.total(5) = 600, '5) 600 for the tour');
delete from public.bookings where id = pg_temp.id(5);
select pg_temp.check(pg_temp.total(5) = 0 and pg_temp.rules(5) = '{}' and not pg_temp.has(5, 'first_tour'),
  '5) the booking deleted: total 0');

-- ====================================================================
-- 6) A trip together of three: each, the host +30
-- ====================================================================
select pg_temp.book(6, 923, 7);
update public.bookings set participants_count = 3 where id = pg_temp.id(6);
insert into public.group_trips (id, code, tour_id, host_id, desired_date, seats, status, booking_id)
values (pg_temp.id(60), 'abcdefabcdefabcdef01', pg_temp.id(923), pg_temp.u(7), date '2025-09-10', 3, 'accepted', pg_temp.id(6));
update public.bookings set group_trip_id = pg_temp.id(60) where id = pg_temp.id(6);
insert into public.group_trip_members (trip_id, user_id, status, seats, covered_by)
select pg_temp.id(60), pg_temp.u(n), 'joined', 1, pg_temp.id(6) from unnest(array[7, 8, 9]) n;
select pg_temp.act_as(pg_temp.u(1));
select public.change_booking_status(pg_temp.id(6), 'completed');
select pg_temp.owner();
select pg_temp.check(pg_temp.total(8) = 150 and pg_temp.total(9) = 150,
  '6) each member: +100 and first_tour (' || pg_temp.total(8) || ', ' || pg_temp.total(9) || ')');
select pg_temp.check(pg_temp.total(7) = 255 and pg_temp.has(7, 'group_leader')
    and 'group_trip:30' = any (pg_temp.rules(7)),
  '6) the host: +100, +30, first_tour, group_leader — 255 (' || pg_temp.total(7) || ')');

-- ====================================================================
-- 7) The organizer as a traveller of his own tour: 0
-- ====================================================================
select pg_temp.book(7, 921, 1);
update public.bookings set status = 'completed' where id = pg_temp.id(7);
select pg_temp.check(pg_temp.total(1) = 0, '7) the organizer on his own tour: 0');

-- ====================================================================
-- 8) «Around the world»: 100 and the count, no altitude or region
-- ====================================================================
select pg_temp.book(8, 924, 10);
select pg_temp.act_as(pg_temp.u(1));
select public.change_booking_status(pg_temp.id(8), 'completed');
select pg_temp.owner();
select pg_temp.check(pg_temp.total(10) = 250
    and pg_temp.rules(10) = array['achievement:50', 'achievement:50', 'tour_completed:100', 'tour_multiday:50']
    and pg_temp.has(10, 'first_tour') and pg_temp.has(10, 'tent') and not pg_temp.has(10, 'alt_3000'),
  '8) abroad: +100, +50 days, first_tour, tent — no altitude, region or alt_* (' || pg_temp.total(10) || ')');

-- ====================================================================
-- 9) Reviews: from 60 characters, hidden — taken back
-- ====================================================================
insert into public.reviews (id, booking_id, tour_id, organizer_id, tourist_id, rating, text, status)
values (pg_temp.id(90), pg_temp.id(1), pg_temp.id(921), pg_temp.id(920), pg_temp.u(2), 5, repeat('а', 59), 'published');
select pg_temp.check(pg_temp.total(2) = 600, '9) 59 characters: nothing');
update public.reviews set text = repeat('а', 60) where id = pg_temp.id(90);
select pg_temp.check(pg_temp.total(2) = 630, '9) 60 characters: +30');
update public.reviews set status = 'hidden' where id = pg_temp.id(90);
select pg_temp.check(pg_temp.total(2) = 600, '9) hidden by moderation: taken back');
update public.reviews set status = 'published' where id = pg_temp.id(90);
select pg_temp.check(pg_temp.total(2) = 630, '9) shown again: back');
-- Staff took it back by hand: the review no longer earns it.
create temp table review_row as select id from public.xp_ledger where user_id = pg_temp.u(2) and rule_code = 'review'
  and reverses_id is null and reversed_by is null;
grant select on review_row to authenticated;
select pg_temp.act_as(pg_temp.u(6));
select public.staff_xp_reverse((select id from review_row), 'error_fix', 'Отзыв не про тур');
select pg_temp.owner();
update public.reviews set status = 'hidden' where id = pg_temp.id(90);
update public.reviews set status = 'published' where id = pg_temp.id(90);
select pg_temp.check(pg_temp.total(2) = 600, '9) reversed by staff: not given again');

-- ====================================================================
-- 10) Contests: an entry approved, a place
-- ====================================================================
insert into public.contests (id, slug, title, status) values (pg_temp.id(100), 'xp-contest', 'Горы осенью', 'voting');
insert into public.contest_entries (id, contest_id, user_id, photo_url, photo_width, photo_height, title, status)
values (pg_temp.id(101), pg_temp.id(100), pg_temp.u(11), 'https://example.com/a.jpg', 2400, 1600, 'Осень', 'pending');
select pg_temp.check(pg_temp.total(11) = 0, '10) an entry on moderation: nothing');
update public.contest_entries set status = 'approved', approved_at = now() where id = pg_temp.id(101);
select pg_temp.check(pg_temp.total(11) = 50 and pg_temp.has(11, 'photographer'),
  '10) approved: +20 and photographer');
update public.contest_entries set place = 1 where id = pg_temp.id(101);
select pg_temp.check(pg_temp.total(11) = 50, '10) a place before the results are published: nothing');
update public.contests set status = 'finished', results_published_at = now() where id = pg_temp.id(100);
select pg_temp.check(pg_temp.total(11) = 550 and pg_temp.has(11, 'champion'),
  '10) results published, 1st place: +300 and champion (' || pg_temp.total(11) || ')');
update public.contest_entries set status = 'disqualified' where id = pg_temp.id(101);
select pg_temp.check(pg_temp.total(11) = 0, '10) disqualified: all taken back');

-- ====================================================================
-- 11) xp_backfill: back-dated, quiet, once
-- ====================================================================
-- Bookings completed before the migration: no mark. …12 by the organizer,
-- …13 by the traveller 10 days ago, …14 by the traveller 2 days ago.
select pg_temp.book(12, 922, 12, 'completed');
select pg_temp.book(13, 922, 13, 'completed');
select pg_temp.book(14, 922, 14, 'completed');
update public.booking_status_history set changed_by_role = 'organizer', changed_by = pg_temp.u(1)
where booking_id = pg_temp.id(12);
update public.booking_status_history set changed_by_role = 'tourist', changed_by = pg_temp.u(13),
  created_at = now() - interval '10 days' where booking_id = pg_temp.id(13);
update public.booking_status_history set changed_by_role = 'tourist', changed_by = pg_temp.u(14),
  created_at = now() - interval '2 days' where booking_id = pg_temp.id(14);
select pg_temp.check(pg_temp.total(12) = 0 and pg_temp.total(13) = 0, '11) before the backfill: nothing');

create temp table loud as select pg_temp.loud_events() as n;
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of('select public.xp_backfill()') = 'admin_only', '11) only the admin');
select pg_temp.act_as(pg_temp.u(6));
create temp table first_run as select public.xp_backfill() as r;
select pg_temp.owner();
select pg_temp.check(pg_temp.total(12) = 230 and pg_temp.total(13) = 230,
  '11) the organizer''s mark and the traveller''s older than 7 days count: 230 each');
select pg_temp.check(pg_temp.total(14) = 0
    and (select marked_by_role = 'tourist' and award_after between now() + interval '5 days' - interval '1 minute'
           and now() + interval '5 days' + interval '1 minute'
         from public.xp_booking_completions where booking_id = pg_temp.id(14)),
  '11) the traveller''s fresh mark waits for its date');
select pg_temp.check(pg_temp.total(4) = 0, '11) the disputed one stays at 0');
select pg_temp.check(pg_temp.loud_events() = (select n from loud),
  '11) no event that is not quiet');
create temp table after_first as
  select (select sum(total) from public.traveller_xp) as total, (select count(*) from public.xp_ledger) as rows;
select pg_temp.act_as(pg_temp.u(6));
create temp table second_run as select public.xp_backfill() as r;
select pg_temp.owner();
select pg_temp.check((select sum(total) from public.traveller_xp) = (select total from after_first)
    and (select count(*) from public.xp_ledger) = (select rows from after_first)
    and (select (r ->> 'marks')::int from second_run) = 0,
  '11) the second call changes nothing');
select pg_temp.check(pg_temp.total(2) = 600 and pg_temp.total(3) = 230 and pg_temp.total(7) = 255,
  '11) earlier awards are not given twice');

-- ====================================================================
-- 12) The tour or a rule changes later: what was earned stays
-- ====================================================================
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'xpauto-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(15, 18) n;
update public.profiles set username = 'xpauto_' || n from generate_series(15, 18) n where id = pg_temp.u(n);

select pg_temp.book(15, 921, 15);
select pg_temp.act_as(pg_temp.u(1));
select public.change_booking_status(pg_temp.id(15), 'completed');
select pg_temp.owner();
select pg_temp.check(pg_temp.total(15) = 600, '12) 600 for the two days at 4100 m');
create temp table rules_15 as select pg_temp.rules(15) as r;
update public.tours set duration_hours = 8 where id = pg_temp.id(921);
delete from public.tour_locations where tour_id = pg_temp.id(921);
update public.xp_rules set params = params || '{"min_altitude": 5000}'::jsonb where code = 'tour_altitude';
select public._xp_sync_user(pg_temp.u(15), false);
select pg_temp.check(pg_temp.total(15) = 600 and pg_temp.rules(15) = (select r from rules_15)
    and pg_temp.has(15, 'alt_4000') and pg_temp.has(15, 'tent'),
  '12) the tour made a day without places, the altitude rule raised: still 600, the same rows');
update public.tours set duration_hours = 48 where id = pg_temp.id(921);
insert into public.tour_locations (tour_id, location_id) values (pg_temp.id(921), pg_temp.id(911));
update public.xp_rules set params = params - 'min_altitude' where code = 'tour_altitude';

-- ====================================================================
-- 13) A staff penalty between two passes of the status stays (Review Focus 1)
-- ====================================================================
select pg_temp.book(16, 922, 16);
select pg_temp.act_as(pg_temp.u(1));
select public.change_booking_status(pg_temp.id(16), 'completed');
select pg_temp.act_as(pg_temp.u(6));
select public.staff_xp_adjust(pg_temp.u(16), -200, 'rules_violation', 'Нарушение правил');
select pg_temp.owner();
select pg_temp.check(pg_temp.total(16) = 30, '13) 230 for the tour, −200 by the staff: 30');
create temp table loud_13 as select pg_temp.loud_events() as n;
select pg_temp.act_as(pg_temp.u(6));
select public.admin_change_booking_status(pg_temp.id(16), 'accepted', 'Ошибка');
select pg_temp.owner();
select pg_temp.check(pg_temp.total(16) = 0, '13) back to accepted: 0 (the reversals stop at zero)');
select pg_temp.act_as(pg_temp.u(6));
select public.admin_change_booking_status(pg_temp.id(16), 'completed', 'Тур прошёл');
select pg_temp.owner();
select pg_temp.check(pg_temp.total(16) = 30, '13) completed again: 30 as after one pass (' || pg_temp.total(16) || ')');
select pg_temp.check(pg_temp.has(16, 'first_tour') and pg_temp.loud_events() = (select n from loud_13),
  '13) first_tour is back, and nobody is congratulated twice');

-- ====================================================================
-- 14) An achievement bonus reversed by the staff is not given back
-- ====================================================================
select pg_temp.book(17, 922, 17);
select pg_temp.act_as(pg_temp.u(1));
select public.change_booking_status(pg_temp.id(17), 'completed');
select pg_temp.owner();
create temp table bonus_row as select id from public.xp_ledger
where user_id = pg_temp.u(17) and source = 'achievement' and source_ref = 'first_tour';
grant select on bonus_row to authenticated;
select pg_temp.act_as(pg_temp.u(6));
select public.staff_xp_reverse((select id from bonus_row), 'error_fix', 'Бонус по ошибке');
select pg_temp.owner();
select pg_temp.check(pg_temp.total(17) = 180, '14) 230, the first_tour bonus reversed by the staff: 180');
select pg_temp.act_as(pg_temp.u(6));
select public.admin_change_booking_status(pg_temp.id(17), 'accepted', 'Ошибка');
select public.admin_change_booking_status(pg_temp.id(17), 'completed', 'Тур прошёл');
select pg_temp.owner();
select pg_temp.check(pg_temp.total(17) = 180 and pg_temp.has(17, 'first_tour'),
  '14) after two passes: 180, the bonus is not back (' || pg_temp.total(17) || ')');

-- ====================================================================
-- 15) A failing sync keeps the mark; a lost mark comes back with the job
-- ====================================================================
create function public._xp_test_fail() returns trigger language plpgsql as $$
begin
  if new.user_id = pg_temp.u(18) then
    raise exception 'xp test failure';
  end if;
  return new;
end $$;
create trigger xp_test_fail before insert on public.xp_ledger
  for each row execute function public._xp_test_fail();
select pg_temp.book(18, 922, 18);
select pg_temp.act_as(pg_temp.u(1));
select public.change_booking_status(pg_temp.id(18), 'completed');
select pg_temp.owner();
select pg_temp.check((select status from public.bookings where id = pg_temp.id(18)) = 'completed'
    and exists (select 1 from public.xp_booking_completions where booking_id = pg_temp.id(18))
    and pg_temp.total(18) = 0,
  '15) the sync failed: the status changed, the mark is kept, no experience yet');
drop trigger xp_test_fail on public.xp_ledger;
delete from public.xp_booking_completions where booking_id = pg_temp.id(18);
select public.xp_award_due();
select pg_temp.check((select marked_by_role from public.xp_booking_completions where booking_id = pg_temp.id(18)) = 'organizer'
    and pg_temp.total(18) = 230,
  '15) a lost mark: the job restores it from the history and awards 230 (' || pg_temp.total(18) || ')');

-- ====================================================================
-- 16) The staff member who took it back has left (health audit HA-0065)
-- ====================================================================
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
values (pg_temp.u(19), 'xpauto-19@test.kg', '{"name": "Человек 19"}', now()), (pg_temp.u(20), 'xpauto-20@test.kg', '{"name": "Админ 20"}', now());
update public.profiles set is_admin = true where id = pg_temp.u(20);
select pg_temp.book(19, 922, 19);
select pg_temp.act_as(pg_temp.u(1));
select public.change_booking_status(pg_temp.id(19), 'completed');
select pg_temp.owner();
create temp table taken_19 as select id from public.xp_ledger
where user_id = pg_temp.u(19) and (rule_code = 'tour_completed' or (source = 'achievement' and source_ref = 'first_tour'));
grant select on taken_19 to authenticated;
select pg_temp.act_as(pg_temp.u(20));
select public.staff_xp_reverse(id, 'error_fix', 'Не ездил') from taken_19;
select pg_temp.owner();
create temp table left_19 as select pg_temp.total(19) as n;
delete from auth.users where id = pg_temp.u(20);
select pg_temp.check((select bool_and(rv.actor_id is null and rv.reason_code = 'error_fix') and count(*) = 2
    from public.xp_ledger rv where rv.reverses_id in (select id from taken_19)), '16) the reversals stay without their author');
select public._xp_sync_user(pg_temp.u(19), false);
select pg_temp.check(pg_temp.total(19) = (select n from left_19),
  '16) the sync does not give back what the staff took (' || pg_temp.total(19) || ')');
select pg_temp.act_as(pg_temp.u(6));
select public.admin_change_booking_status(pg_temp.id(19), 'accepted', 'Ошибка');
select public.admin_change_booking_status(pg_temp.id(19), 'completed', 'Тур прошёл');
select pg_temp.owner();
select pg_temp.check(pg_temp.total(19) = (select n from left_19),
  '16) …nor after two more passes of the status (' || pg_temp.total(19) || ')');

-- ====================================================================
-- 17) xp_backfill leaves the season alone and tells nobody (HA-0070)
-- ====================================================================
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'xpauto-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(21, 23) n;
update public.profiles set username = 'xpauto_' || n from generate_series(21, 23) n where id = pg_temp.u(n);
update public.site_flags set audience = 'all' where key = 'battle';
delete from public.battle_seasons;
insert into public.battle_seasons (names, starts_at, ends_at, status)
values ('{"ru": "Тест", "en": "Test", "ky": "Тест"}', now() - interval '10 days', now() + interval '10 days', 'active');
select pg_temp.act_as(pg_temp.u(21));
select public.battle_join('naryn', null, false, true);
select pg_temp.act_as(pg_temp.u(23));
select public.battle_join('naryn', null, false, true);
select pg_temp.owner();
-- …21 has an old trip without a mark, invited by …22; …23 had a trip in the
-- season and its review, and the trip is no longer completed.
update public.profiles set invited_by = pg_temp.u(22) where id = pg_temp.u(21);
select pg_temp.book(21, 922, 21, 'completed');
update public.booking_status_history set changed_by_role = 'organizer', changed_by = pg_temp.u(1) where booking_id = pg_temp.id(21);
select pg_temp.book(23, 922, 23);
select pg_temp.act_as(pg_temp.u(1));
select public.change_booking_status(pg_temp.id(23), 'completed');
select pg_temp.owner();
create function pg_temp.season(_n integer) returns integer language sql stable as $$
  select coalesce(sum(s.points), 0)::integer from public.battle_season_points s where s.user_id = pg_temp.u(_n) $$;
create temp table season_before as select pg_temp.season(21) as a, pg_temp.season(23) as b, pg_temp.loud_events() as loud;
select pg_temp.check((select a = 70 and b = 70 + 230 from season_before), '17) before: joining is in the season, a fresh trip too');
-- The mark goes without the sync: the backfill finds the difference.
alter table public.bookings disable trigger user;
update public.bookings set status = 'cancelled' where id = pg_temp.id(23);
alter table public.bookings enable trigger user;
delete from public.xp_booking_completions where booking_id = pg_temp.id(23);
select pg_temp.act_as(pg_temp.u(6));
select public.xp_backfill();
select pg_temp.owner();
select pg_temp.check(pg_temp.total(21) = 70 + 230 and pg_temp.season(21) = (select a from season_before),
  '17) the old trip gives experience and no season points (' || pg_temp.season(21) || ')');
select pg_temp.check(pg_temp.total(23) = 70 and pg_temp.season(23) = 70,
  '17) what the backfill takes back leaves the season as well (' || pg_temp.season(23) || ')');
select pg_temp.check(pg_temp.total(22) = 100 and pg_temp.loud_events() = (select loud from season_before),
  '17) the inviter gets the friend''s old trip quietly: nobody is told');
select pg_temp.check(coalesce(current_setting('tourricon.xp_backfill', true), '') <> 'on', '17) the mode is off after it');

rollback;
