-- Tests for the owner's decisions of 2026-12-24 about experience —
-- supabase/migrations/20261225100000_cc_xp_decisions.sql (docs/xp-claims.md,
-- «Отмена решения»; docs/battle.md, «Уведомления»; docs/xp.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_xp_decisions_test.sql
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

create function pg_temp.anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.error_of(_sql text) returns text language plpgsql as $$
begin
  execute _sql;
  return null;
exception when others then
  return split_part(sqlerrm, ':', 1);
end $$;

-- …01 the organizer, …02 a moderator, …03 an admin, …04 a second moderator,
-- …05–…12 travellers with claims (…10 on the way to the legend league, …11
-- with a tour), …13–…15 what a review of the branch found, …21–…27 participants of the battle (…24 hidden, …25 left,
-- …26 without notifications, …27 banned), …28 a stranger.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7f0000de-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.id(_n integer) returns uuid language sql immutable as $$
  select ('7f0a00de-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.total(_n integer) returns integer language sql security definer as $$
  select coalesce((select total from public.traveller_xp where user_id = pg_temp.u(_n)), 0) $$;
create function pg_temp.has(_n integer, _code text) returns boolean language sql security definer as $$
  select exists (select 1 from public.xp_user_achievements where user_id = pg_temp.u(_n) and code = _code) $$;
create function pg_temp.auto(_n integer, _code text) returns boolean language sql security definer as $$
  select exists (select 1 from public.xp_auto_achievements where user_id = pg_temp.u(_n) and code = _code) $$;
create function pg_temp.today() returns date language sql stable as $$
  select (now() at time zone 'Asia/Bishkek')::date $$;
create function pg_temp.summer(_day integer) returns date language sql stable as $$
  select make_date(extract(year from pg_temp.today())::int - 1, 7, _day) $$;
create function pg_temp.claim(_place text) returns uuid language sql stable security definer as $$
  select id from public.xp_claims where place_text = _place $$;
create function pg_temp.status(_place text) returns text language sql stable security definer as $$
  select status from public.xp_claims where place_text = _place $$;
-- Events of a person that still wait for the bell or the congratulation.
create function pg_temp.waiting(_n integer, _kind text) returns bigint language sql stable security definer as $$
  select count(*) from public.xp_events e where e.user_id = pg_temp.u(_n) and e.kind = _kind and not e.quiet
    and (e.delivered_at is null or e.seen_at is null) $$;
create function pg_temp.last_decision(_n integer) returns text language sql stable security definer as $$
  select e.payload ->> 'decision' from public.xp_events e
  where e.user_id = pg_temp.u(_n) and e.kind = 'claim_decided' order by e.id desc limit 1 $$;
-- The person has been told of everything so far (the bell got it).
create function pg_temp.told(_n integer) returns void language sql security definer as $$
  update public.xp_events set delivered_at = now(), delivery = 'sent'
  where user_id = pg_temp.u(_n) and delivered_at is null $$;

-- A claim of _n, out of the week limit; then the moderator …02 approves it.
create function pg_temp.submit(_n integer, _place text, _date date, _altitude integer default null,
  _kind text default 'peak') returns void language plpgsql as $$
declare
  _path text := pg_temp.u(_n)::text || '/' || md5(_place) || '.jpg';
begin
  perform pg_temp.owner();
  insert into storage.objects (bucket_id, name, owner, metadata)
  values ('xp-claim-photos', _path, pg_temp.u(_n), '{"mimetype": "image/jpeg", "size": 1000}');
  perform pg_temp.act_as(pg_temp.u(_n));
  perform public.submit_xp_claim(_kind, null, _place, 'naryn', _date, _altitude, null, 'Поднялись с рассвета',
    jsonb_build_array(jsonb_build_object('path', _path, 'sha256', encode(sha256(convert_to(_place, 'UTF8')), 'hex'))));
  perform pg_temp.owner();
  update public.xp_claims set created_at = now() - interval '8 days' where place_text = _place;
end $$;
create function pg_temp.approve(_place text, _by integer default 2) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(pg_temp.u(_by));
  perform public.staff_decide_xp_claim(pg_temp.claim(_place), 'approve');
  perform pg_temp.owner();
end $$;
create function pg_temp.undo(_place text, _by integer default 2, _comment text default null) returns void
language plpgsql as $$
begin
  perform pg_temp.act_as(pg_temp.u(_by));
  perform public.staff_undo_xp_claim(pg_temp.claim(_place), _comment);
  perform pg_temp.owner();
end $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'xp-decisions-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 28) n;
update public.profiles set username = 'xp_decision_' || n, created_at = now() - interval '60 days'
from generate_series(1, 28) n where id = pg_temp.u(n);
update public.profiles set is_moderator = true where id in (pg_temp.u(2), pg_temp.u(4));
update public.profiles set is_admin = true where id = pg_temp.u(3);
update public.site_flags set audience = 'all' where key in ('battle', 'xp_claims');
delete from public.battle_seasons;

-- ====================================================================
-- 0) The migration and the rights
-- ====================================================================
select pg_temp.check(exists (select 1 from public.cc_migration_marks where name = '20261225100000_cc_xp_decisions'),
  '0) the migration left its mark');
select pg_temp.check(has_function_privilege('authenticated', 'public.staff_undo_xp_claim(uuid, text)', 'execute')
  and not has_function_privilege('anon', 'public.staff_undo_xp_claim(uuid, text)', 'execute'),
  '0) a guest cannot call the undo');
select pg_temp.check(not has_function_privilege('authenticated', 'public.battle_season_ending(timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.battle_season_ending(timestamptz)', 'execute'),
  '0) the reminder of the season''s end is not for clients');
select pg_temp.check(not has_column_privilege('authenticated', 'public.xp_claims', 'achievement_codes', 'select'),
  '0) what an approval gave is not read from the table');

-- ====================================================================
-- 1) Undoing an approval: the experience, the badges and their bonuses go
-- ====================================================================
select pg_temp.submit(5, 'Пик Отмена', pg_temp.summer(5), 4100);
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of($$ select public.staff_undo_xp_claim(pg_temp.claim('Пик Отмена')) $$)
    = 'xp_claim_not_decided',
  '1) nothing to undo before a decision');
select pg_temp.approve('Пик Отмена');
select pg_temp.check(pg_temp.total(5) = 150 + 50 + 150 and pg_temp.has(5, 'alt_3000') and pg_temp.has(5, 'alt_4000'),
  '1) approved: 150 and the badges with their bonuses (' || pg_temp.total(5) || ')');
select pg_temp.check((select achievement_codes from public.xp_claims where id = pg_temp.claim('Пик Отмена'))
    = array['alt_3000', 'alt_4000'],
  '1) the claim remembers the badges it stands behind');

select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check(pg_temp.error_of($$ select public.staff_undo_xp_claim(pg_temp.claim('Пик Отмена')) $$)
    = 'moderator_only', '1) a traveller cannot undo');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(pg_temp.error_of($$ select public.staff_undo_xp_claim(pg_temp.claim('Пик Отмена')) $$)
    = 'xp_claim_undo_forbidden', '1) another moderator''s decision is not his to undo');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of($$ select public.staff_undo_xp_claim(pg_temp.claim('Пик Отмена'), repeat('х', 1001)) $$)
    = 'xp_comment_too_long', '1) a comment of 1001 characters is refused');
select pg_temp.check(pg_temp.error_of($$ select public.staff_undo_xp_claim('7f0000de-0000-4000-8000-00000000ffff') $$)
    = 'xp_claim_not_found', '1) an unknown claim');

select pg_temp.undo('Пик Отмена', 2, 'Нажали не туда');
select pg_temp.check(pg_temp.total(5) = 0 and not pg_temp.has(5, 'alt_3000') and not pg_temp.has(5, 'alt_4000'),
  '1) undone: no experience, no badges, no bonuses (' || pg_temp.total(5) || ')');
select pg_temp.check((select league_code from public.traveller_xp where user_id = pg_temp.u(5)) = 'bronze',
  '1) …and the league is back');
select pg_temp.check((select status = 'pending' and decided_by is null and decided_at is null and xp_awarded is null
      and reason_code is null and staff_comment is null and claimed_by is null and achievement_codes is null
    from public.xp_claims where id = pg_temp.claim('Пик Отмена')),
  '1) the claim waits for a decision again, nothing left of the old one');
select pg_temp.check((select count(*) from public.xp_ledger l where l.user_id = pg_temp.u(5)
    and l.reverses_id is null and l.reversed_by is null) = 0
  and (select count(*) from public.xp_ledger l where l.user_id = pg_temp.u(5)) = 6,
  '1) the ledger keeps the three awards and their three reversals');
select pg_temp.check((select l.actor_id = pg_temp.u(2) and l.comment = 'Нажали не туда' from public.xp_ledger l
    where l.user_id = pg_temp.u(5) and l.source = 'claim' and l.reverses_id is not null),
  '1) …with who took the claim''s experience back and why');
select pg_temp.check((select count(*) from public.admin_audit_log a where a.action = 'xp.claim_undo'
    and a.entity_id::text = pg_temp.claim('Пик Отмена')::text and a.admin_id = pg_temp.u(2)) = 1,
  '1) the undo is in the admin log');
-- The person was not told of the approval yet: he hears of nothing at all.
select pg_temp.check(pg_temp.waiting(5, 'claim_decided') = 0 and pg_temp.waiting(5, 'achievement_unlocked') = 0
  and pg_temp.waiting(5, 'league_up') = 0 and pg_temp.waiting(5, 'league_down') = 0,
  '1) undone before the news went out: nobody is congratulated, nobody is told off');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select q.status = 'pending' and q.default_xp = 150 and q.achievements = array['alt_3000', 'alt_4000']
    from public.staff_xp_claims_queue() q where q.id = pg_temp.claim('Пик Отмена')),
  '1) the queue offers it again, with the badges an approval would give');

-- Approved once more: everything comes back, the bonuses too.
select pg_temp.approve('Пик Отмена', 4);
select pg_temp.check(pg_temp.total(5) = 350 and pg_temp.has(5, 'alt_4000'),
  '1) approved again: the same experience, badges and bonuses (' || pg_temp.total(5) || ')');
-- Now the person has been told.
select pg_temp.told(5);
select pg_temp.undo('Пик Отмена', 3);
select pg_temp.check(pg_temp.total(5) = 0 and pg_temp.last_decision(5) = 'reopened'
    and pg_temp.waiting(5, 'claim_decided') >= 1 and pg_temp.waiting(5, 'league_down') = 1,
  '1) undone by the admin after the news: the person is told that the claim is looked at again, and of the league');
select pg_temp.check((select public._xp_event_data(e) ->> 'status' from public.xp_events e
    where e.user_id = pg_temp.u(5) and e.kind = 'claim_decided' order by e.id desc limit 1) = 'pending',
  '1) …the bell gets status «pending»');
select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check((select c.status = 'pending' and c.xp_awarded is null and c.decided_at is null
    from public.my_xp_claims() c where c.place_text = 'Пик Отмена'),
  '1) the traveller sees his claim on review');

-- ====================================================================
-- 2) Who may undo what (spec 11.4)
-- ====================================================================
select pg_temp.submit(6, 'Пик Вчера', pg_temp.summer(6), 3100);
select pg_temp.approve('Пик Вчера');
update public.xp_claims set decided_at = now() - interval '24 hours 1 minute' where place_text = 'Пик Вчера';
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of($$ select public.staff_undo_xp_claim(pg_temp.claim('Пик Вчера')) $$)
    = 'xp_claim_undo_forbidden', '2) after 24 hours the moderator cannot undo even his own decision');
select pg_temp.undo('Пик Вчера', 3);
select pg_temp.check(pg_temp.status('Пик Вчера') = 'pending' and pg_temp.total(6) = 0, '2) …the admin can');
-- Nobody undoes a decision on his own claim, nor does the admin.
select pg_temp.submit(3, 'Пик Админа', pg_temp.summer(7), 3100);
select pg_temp.approve('Пик Админа');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.error_of($$ select public.staff_undo_xp_claim(pg_temp.claim('Пик Админа')) $$)
    = 'xp_claim_own', '2) the decision on his own claim is not the admin''s to undo');

-- A rejection is undone too: the same photos cannot be sent twice.
select pg_temp.submit(6, 'Пик Зря', pg_temp.summer(8), 2000);
select pg_temp.act_as(pg_temp.u(2));
select public.staff_decide_xp_claim(pg_temp.claim('Пик Зря'), 'reject', null, 'photo_mismatch', 'не то фото');
select pg_temp.undo('Пик Зря');
select pg_temp.check((select status = 'pending' and reason_code is null and staff_comment is null
    from public.xp_claims where id = pg_temp.claim('Пик Зря')) and pg_temp.total(6) = 0,
  '2) a rejection undone: back in the queue, nothing taken');
select pg_temp.approve('Пик Зря');
select pg_temp.check(pg_temp.total(6) = 40, '2) …and it can be approved');

-- ====================================================================
-- 3) A badge stays while something else stands behind it
-- ====================================================================
select pg_temp.submit(7, 'Пик Первый', pg_temp.summer(1), 3100);
select pg_temp.submit(7, 'Пик Второй', pg_temp.summer(2), 3200);
select pg_temp.approve('Пик Первый');
select pg_temp.approve('Пик Второй');
select pg_temp.check(pg_temp.total(7) = 80 + 50 + 80, '3) two hikes above 3000 m, one badge');
select pg_temp.undo('Пик Первый');
select pg_temp.check(pg_temp.has(7, 'alt_3000') and pg_temp.total(7) = 50 + 80,
  '3) the claim that gave the badge is undone: the other approved one keeps it (' || pg_temp.total(7) || ')');
select pg_temp.undo('Пик Второй');
select pg_temp.check(not pg_temp.has(7, 'alt_3000') and pg_temp.total(7) = 0,
  '3) the last one is undone: the badge and its bonus go (' || pg_temp.total(7) || ')');

-- A tour to 4100 m gave the badge, the claim confirmed it.
insert into public.regions (id, name_ru, name_en, slug)
values (pg_temp.id(901), 'Нарын (решения)', 'Naryn (decisions)', 'xp-decisions-naryn');
insert into public.locations (id, region_id, name_ru, name_en, slug, altitude, lat, lng)
values (pg_temp.id(911), pg_temp.id(901), 'Перевал (решения)', 'Pass (decisions)', 'xp-decisions-pass', 4100, 41.4, 75.9);
insert into public.organizer_profiles (id, user_id, display_name, type)
values (pg_temp.id(920), pg_temp.u(1), 'Решения Трек', 'company');
insert into public.tours (id, organizer_id, slug, title, price_kgs, duration_hours, format, status, published_at, max_participants)
values (pg_temp.id(921), pg_temp.id(920), 'xp-decisions-tour', 'День на перевале', 9000, 8, 'group', 'published', now(), 10);
insert into public.tour_locations (tour_id, location_id) values (pg_temp.id(921), pg_temp.id(911));
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status)
values (pg_temp.id(931), pg_temp.id(921), pg_temp.u(11), 'Турист', '+996555000011', date '2025-09-10', 'accepted');
select pg_temp.act_as(pg_temp.u(1));
select public.change_booking_status(pg_temp.id(931), 'completed');
select pg_temp.owner();
create temp table tour_total as select pg_temp.total(11) as n;
select pg_temp.check(pg_temp.has(11, 'alt_4000') and pg_temp.auto(11, 'alt_4000'), '3) the tour gives alt_4000');
select pg_temp.submit(11, 'Пик Как В Туре', pg_temp.summer(3), 4200);
select pg_temp.approve('Пик Как В Туре');
select pg_temp.check(not pg_temp.auto(11, 'alt_4000'), '3) an approved claim takes the badge over from the tours');
select pg_temp.undo('Пик Как В Туре');
select pg_temp.check(pg_temp.has(11, 'alt_4000') and pg_temp.has(11, 'alt_3000')
    and pg_temp.total(11) = (select n from tour_total),
  '3) undone: the tour keeps its badges and bonuses');
select pg_temp.check(pg_temp.auto(11, 'alt_4000') and pg_temp.auto(11, 'alt_3000'),
  '3) …and stands behind them again');
select pg_temp.act_as(pg_temp.u(3));
select public.admin_change_booking_status(pg_temp.id(931), 'accepted', 'Тур ещё не прошёл');
select pg_temp.owner();
select pg_temp.check(not pg_temp.has(11, 'alt_4000') and pg_temp.total(11) = 0,
  '3) …so without the tour they go, as they would without the claim');

-- The tour comes after the undo: its badge has the whole bonus.
select pg_temp.submit(12, 'Пик До Тура', pg_temp.summer(4), 4200);
select pg_temp.approve('Пик До Тура');
select pg_temp.undo('Пик До Тура');
insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status)
values (pg_temp.id(932), pg_temp.id(921), pg_temp.u(12), 'Турист', '+996555000012', date '2025-09-10', 'accepted');
select pg_temp.act_as(pg_temp.u(1));
select public.change_booking_status(pg_temp.id(932), 'completed');
select pg_temp.owner();
select pg_temp.check(pg_temp.total(12) = (select n from tour_total),
  '3) a tour after the undo gives the badge with its bonus (' || pg_temp.total(12) || ')');

-- The admin had already taken the experience back by hand.
select pg_temp.submit(8, 'Пик Сторно', pg_temp.summer(9), 3100);
select pg_temp.approve('Пик Сторно');
select pg_temp.act_as(pg_temp.u(3));
select public.staff_xp_reverse((select l.id from public.staff_xp_ledger(pg_temp.u(8)) l where l.source = 'claim'),
  'fake_claim', 'Подделка');
-- A new approval would give it all back: the moderator cannot, only the admin.
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of($$ select public.staff_undo_xp_claim(pg_temp.claim('Пик Сторно')) $$)
    = 'xp_claim_undo_reversed' and pg_temp.status('Пик Сторно') = 'approved',
  '3) what the admin took back by hand a moderator does not return by an undo');
select pg_temp.undo('Пик Сторно', 3);
select pg_temp.check(pg_temp.total(8) = 0 and not pg_temp.has(8, 'alt_3000') and pg_temp.status('Пик Сторно') = 'pending',
  '3) an award reversed by hand before is not reversed twice; the badge goes');
-- The same with a badge's bonus alone.
select pg_temp.submit(13, 'Пик Бонус', pg_temp.summer(9), 3100);
select pg_temp.approve('Пик Бонус');
select pg_temp.act_as(pg_temp.u(3));
select public.staff_xp_reverse((select l.id from public.staff_xp_ledger(pg_temp.u(13)) l where l.source = 'achievement'),
  'fake_claim', 'Не был выше 3000');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of($$ select public.staff_undo_xp_claim(pg_temp.claim('Пик Бонус')) $$)
    = 'xp_claim_undo_reversed', '3) …nor the bonus of a badge');
-- After the admin's undo it is a new claim: what was reversed before does not count.
select pg_temp.undo('Пик Бонус', 3);
select pg_temp.approve('Пик Бонус');
select pg_temp.undo('Пик Бонус');
select pg_temp.check(pg_temp.status('Пик Бонус') = 'pending' and pg_temp.total(13) = 0,
  '3) …until the admin undoes it: the next decision is the moderator''s again');

-- A question without an answer: undone, the claim waits for the traveller, not for the staff.
select pg_temp.submit(14, 'Пик Вопрос', pg_temp.summer(12), 2000);
select pg_temp.act_as(pg_temp.u(2));
select public.staff_decide_xp_claim(pg_temp.claim('Пик Вопрос'), 'request_info', null, null, 'Откуда поднимались?');
select public.staff_decide_xp_claim(pg_temp.claim('Пик Вопрос'), 'reject', null, 'insufficient');
select pg_temp.owner();
select pg_temp.told(14);
select pg_temp.undo('Пик Вопрос');
select pg_temp.check(pg_temp.status('Пик Вопрос') = 'info_requested' and pg_temp.last_decision(14) = 'request_info',
  '3) a rejection before the answer is undone: the question is asked again');
select pg_temp.act_as(pg_temp.u(14));
select public.add_xp_claim_info(pg_temp.claim('Пик Вопрос'), 'С юга, по гребню', '[]');
select pg_temp.owner();
select pg_temp.check(pg_temp.status('Пик Вопрос') = 'pending', '3) …and the traveller can answer it');
select pg_temp.act_as(pg_temp.u(2));
select public.staff_decide_xp_claim(pg_temp.claim('Пик Вопрос'), 'reject', null, 'insufficient');
select pg_temp.undo('Пик Вопрос');
select pg_temp.check(pg_temp.status('Пик Вопрос') = 'pending', '3) with the answer given the claim waits for the staff');

-- ====================================================================
-- 4) The legend league: its badge comes and goes with the claim
-- ====================================================================
select public.xp_award(pg_temp.u(10), 9900, 'manual', 'decisions', 'manual');
select pg_temp.submit(10, 'Пик Легенда', pg_temp.summer(10), 4100);
select pg_temp.approve('Пик Легенда');
select pg_temp.check(pg_temp.has(10, 'legend') and pg_temp.total(10) = 10250
    and 'legend' = any ((select achievement_codes from public.xp_claims where id = pg_temp.claim('Пик Легенда'))::text[]),
  '4) the claim brings the person to the legend league');
select pg_temp.undo('Пик Легенда');
select pg_temp.check(not pg_temp.has(10, 'legend') and pg_temp.total(10) = 9900, '4) undone: the badge goes');
select pg_temp.approve('Пик Легенда');
select public.xp_award(pg_temp.u(10), 1000, 'manual', 'decisions-2', 'manual');
select pg_temp.undo('Пик Легенда');
select pg_temp.check(pg_temp.has(10, 'legend') and pg_temp.total(10) = 10900,
  '4) still in the legend league without the claim: the badge stays');
-- Another approved claim holds the league: the badge is that one's now.
select public.xp_award(pg_temp.u(15), 9800, 'manual', 'decisions-3', 'manual');
select pg_temp.submit(15, 'Пик Легенда Раз', pg_temp.summer(13), 4100);
select pg_temp.submit(15, 'Пик Легенда Два', pg_temp.summer(14), 4100);
select pg_temp.approve('Пик Легенда Раз');
select pg_temp.approve('Пик Легенда Два');
select pg_temp.check(pg_temp.total(15) = 9800 + 350 + 150 and pg_temp.has(15, 'legend'), '4) two claims above the threshold');
select pg_temp.undo('Пик Легенда Раз');
select pg_temp.check(pg_temp.total(15) = 10150 and pg_temp.has(15, 'legend'), '4) the first is undone: still a legend');
select pg_temp.undo('Пик Легенда Два');
select pg_temp.check(pg_temp.total(15) = 9800 and not pg_temp.has(15, 'legend'),
  '4) the second is undone too: the badge does not outlive both (' || pg_temp.total(15) || ')');
-- The badge's own bonus does not keep the person in the league.
update public.xp_achievements set bonus = 500 where code = 'legend';
select pg_temp.approve('Пик Легенда Раз');
select pg_temp.check(pg_temp.total(15) = 9800 + 350 + 500 and pg_temp.has(15, 'legend'), '4) a badge with a bonus');
select pg_temp.undo('Пик Легенда Раз');
select pg_temp.check(pg_temp.total(15) = 9800 and not pg_temp.has(15, 'legend'),
  '4) undone: the badge and its bonus go (' || pg_temp.total(15) || ')');
update public.xp_achievements set bonus = 0 where code = 'legend';

-- ====================================================================
-- 5) «Your region rose»: once a day, to those who play for it
-- ====================================================================
insert into public.battle_seasons (id, names, starts_at, ends_at, status)
values (pg_temp.id(951), '{"ru": "Решения", "en": "Decisions", "ky": "Чечимдер"}', now() - interval '20 days',
  now() + interval '20 days', 'active');
create function pg_temp.join_battle(_n integer, _region text, _shown boolean default true) returns void
language plpgsql as $$
begin
  perform pg_temp.act_as(pg_temp.u(_n));
  perform public.battle_join(_region, null, false, _shown);
  perform pg_temp.owner();
end $$;
select pg_temp.join_battle(21, 'naryn');
select pg_temp.join_battle(22, 'talas');
select pg_temp.join_battle(23, 'naryn');
select pg_temp.join_battle(24, 'naryn', false);
select pg_temp.join_battle(25, 'naryn');
select pg_temp.join_battle(26, 'naryn');
select pg_temp.join_battle(27, 'naryn');
select pg_temp.act_as(pg_temp.u(25));
select public.battle_leave();
select pg_temp.act_as(pg_temp.u(26));
select public.set_xp_notify(false);
select pg_temp.owner();
insert into public.xp_restrictions (user_id, battle_banned_until, battle_reason)
values (pg_temp.u(27), now() + interval '60 days', 'накрутка');
create function pg_temp.told_of(_kind text) returns integer[] language sql stable security definer as $$
  select coalesce(array_agg(right(e.user_id::text, 3)::integer order by e.user_id), '{}')
  from public.xp_events e where e.kind = _kind and e.delivered_at is null and not e.quiet $$;
create function pg_temp.points(_n integer, _amount integer, _ref text) returns void language sql security definer as $$
  select public.xp_award(pg_temp.u(_n), _amount, 'review', _ref, 'review') $$;

-- By day only, 10:00–21:59 in Bishkek: a message at three in the morning is no
-- joy. The test runs at any hour, so for the functions of now() it sets the hour.
select pg_temp.check((select array_agg(h) from generate_series(0, 23) h
    where public._battle_news_hours((date '2027-01-15' + make_time(h, 30, 0)) at time zone 'Asia/Bishkek'))
    = array[10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21], '5) the hours of the battle''s news');
create temp table hours_as_is as select pg_get_functiondef('public._battle_news_hours(timestamptz)'::regprocedure) as def;
create function pg_temp.set_hour(_day boolean) returns void language plpgsql as $$
begin
  execute format('create or replace function public._battle_news_hours(p_at timestamptz) returns boolean
    language sql stable set search_path = public as %L', 'select ' || _day);
end $$;
select pg_temp.set_hour(true);

select pg_temp.points(22, 1000, 'd-talas');
select public.battle_track_places();
select pg_temp.check(pg_temp.told_of('battle_region_place') = '{}', '5) the first count of places tells nobody');
select pg_temp.points(21, 2000, 'd-naryn');
select public.battle_track_places();
select pg_temp.check(pg_temp.told_of('battle_region_place') = array[21, 23, 24],
  '5) Naryn passed Talas: its participants hear of it — not who left, was banned or turned the news off ('
    || pg_temp.told_of('battle_region_place')::text || ')');
select pg_temp.check((select bool_and(e.payload ->> 'region' = 'naryn' and (e.payload ->> 'place')::int = 1)
    from public.xp_events e where e.kind = 'battle_region_place'), '5) …with the region and its place');
select pg_temp.check((select public._xp_event_data(e) -> 'region_names' ->> 'ru' is not null
      and public._xp_event_data(e) ->> 'path' = '/battle'
    from public.xp_events e where e.kind = 'battle_region_place' limit 1), '5) …and the bell can name it');
-- Talas passes back, Naryn once more: Naryn has had its news today.
select pg_temp.points(22, 5000, 'd-talas-2');
select public.battle_track_places();
select pg_temp.check(pg_temp.told_of('battle_region_place') = array[21, 22, 23, 24], '5) Talas passed back: its turn');
select pg_temp.points(21, 9000, 'd-naryn-2');
select public.battle_track_places();
select pg_temp.check((select count(*) from public.xp_events where kind = 'battle_region_place') = 4,
  '5) a second rise within a day writes nothing');
update public.xp_events set delivered_at = now() - interval '25 hours', created_at = now() - interval '25 hours',
  delivery = 'sent' where kind = 'battle_region_place';
select pg_temp.points(22, 50000, 'd-talas-3');
select public.battle_track_places();
select pg_temp.check(pg_temp.told_of('battle_region_place') = array[22], '5) a day later the next rise is news again');
-- At night an overtake is counted and nobody is woken.
update public.xp_events set delivered_at = now() - interval '25 hours', created_at = now() - interval '25 hours',
  delivery = 'sent' where kind = 'battle_region_place' and delivered_at is null;
select pg_temp.set_hour(false);
select pg_temp.points(21, 60000, 'd-naryn-night');
create temp table counted_at_night as select public.battle_track_places() as n;
select pg_temp.check((select n from counted_at_night) = 1 and pg_temp.told_of('battle_region_place') = '{}',
  '5) at night an overtake is counted and nobody is told');
select pg_temp.set_hour(true);
select pg_temp.points(22, 60000, 'd-talas-night');
select public.battle_track_places();
-- The battle is closed: places are counted, nobody is told.
update public.xp_events set delivered_at = now() - interval '25 hours', created_at = now() - interval '25 hours',
  delivery = 'sent' where kind = 'battle_region_place' and delivered_at is null;
update public.site_flags set audience = 'off' where key = 'battle';
select pg_temp.points(21, 90000, 'd-naryn-3');
create temp table counted as select public.battle_track_places() as n;
select pg_temp.check((select n from counted) = 1 and pg_temp.told_of('battle_region_place') = '{}',
  '5) with the battle closed an overtake is counted and nobody is told');
update public.site_flags set audience = 'all' where key = 'battle';

-- ====================================================================
-- 6) «Three days to the end of the season»: once, by day
-- ====================================================================
-- The season ends at midnight in Bishkek, as the real one does. _at is a
-- moment so many days before it, at an hour of the day in Bishkek.
update public.battle_seasons set
  ends_at = (pg_temp.today() + 20)::timestamp at time zone 'Asia/Bishkek' where id = pg_temp.id(951);
create function pg_temp.at(_days integer, _hour integer) returns timestamptz language sql stable as $$
  select (pg_temp.today() + 20 - _days + make_time(_hour, 17, 0)) at time zone 'Asia/Bishkek' $$;
create temp table scores as select * from public._battle_region_scores(pg_temp.id(951));
do $$ begin execute (select def from hours_as_is); end $$;

select pg_temp.check(public.battle_season_ending(pg_temp.at(5, 12)) = 0, '6) four days and a half before the end: too early');
select pg_temp.check(public.battle_season_ending(pg_temp.at(4, 9)) = 0
  and public.battle_season_ending(pg_temp.at(4, 22)) = 0, '6) not at night and not early in the morning');
-- …21 heard of the region an hour before: the reminder waits for the next day.
insert into public.xp_events (user_id, kind, payload, created_at, delivered_at, delivery)
values (pg_temp.u(21), 'battle_region_place', '{"region": "naryn", "place": 1}', pg_temp.at(4, 9), pg_temp.at(4, 9), 'sent');
create temp table reminded as select public.battle_season_ending(pg_temp.at(4, 10)) as n;
select pg_temp.check((select n from reminded) = 3 and pg_temp.told_of('battle_season_ending') = array[22, 23, 24],
  '6) three days before the end the participants are called (' || pg_temp.told_of('battle_season_ending')::text || ')');
select pg_temp.check((select (e.payload ->> 'days_left')::int = 3 and (e.payload ->> 'place')::int = 1
      and (e.payload ->> 'points_needed')::int = 0 and e.payload ->> 'region' = 'naryn'
    from public.xp_events e where e.kind = 'battle_season_ending' and e.user_id = pg_temp.u(23)),
  '6) the leading region: three days, the first place, nothing to catch up');
select pg_temp.check((select (e.payload ->> 'place')::int = 2 and (e.payload ->> 'points_needed')::int
      = (select points from scores where code = 'naryn') - (select points from scores where code = 'talas') + 1
    from public.xp_events e where e.kind = 'battle_season_ending' and e.user_id = pg_temp.u(22)),
  '6) the second region: how many points it needs to pass the one above');
select pg_temp.check((select public._xp_event_data(e) @> '{"days_left": 3, "place": 1, "points_needed": 0}'
      and not public._xp_event_data(e) ? 'season'
    from public.xp_events e where e.kind = 'battle_season_ending' and e.user_id = pg_temp.u(23)),
  '6) the bell gets the days, the place and the points');
select pg_temp.check(public.battle_season_ending(pg_temp.at(4, 11)) = 0, '6) once a season');
truncate reminded;
insert into reminded select public.battle_season_ending(pg_temp.at(3, 10));
select pg_temp.check((select n from reminded) = 1
    and (select (e.payload ->> 'days_left')::int = 2 from public.xp_events e
         where e.kind = 'battle_season_ending' and e.user_id = pg_temp.u(21)),
  '6) who had other news of the battle that day is called the next one');
-- In the last days the reminder goes first: a rise does not take its place.
delete from public.xp_events where kind like 'battle\_%';
update public.battle_seasons set ends_at = now() + interval '3 days 5 hours' where id = pg_temp.id(951);
select pg_temp.set_hour(true);
select pg_temp.points(22, 200000, 'd-talas-4');
select public.battle_track_places();
select pg_temp.check(pg_temp.told_of('battle_region_place') = '{}',
  '6) in the last days a rise waits until the person has had the reminder');
do $$ begin execute (select def from hours_as_is); end $$;
update public.site_flags set audience = 'off' where key = 'battle';
update public.battle_seasons set
  ends_at = (pg_temp.today() + 20)::timestamp at time zone 'Asia/Bishkek' where id = pg_temp.id(951);
select pg_temp.check(public.battle_season_ending(pg_temp.at(4, 10)) = 0, '6) the battle closed: nobody is called');
update public.site_flags set audience = 'all' where key = 'battle';
update public.battle_seasons set closed_at = now() where id = pg_temp.id(951);
select pg_temp.check(public.battle_season_ending(pg_temp.at(4, 10)) = 0, '6) a closed season calls nobody');
update public.battle_seasons set closed_at = null where id = pg_temp.id(951);
-- Nobody has a point yet: no region is «the first».
delete from public.battle_season_points;
select public.battle_season_ending(pg_temp.at(4, 10));
select pg_temp.check((select bool_and((e.payload ->> 'points_needed')::int = 1) from public.xp_events e
    where e.kind = 'battle_season_ending'),
  '6) a season without points: one point is enough to go up, and nobody is told to keep the first place');

-- ====================================================================
-- 7) A participant who hides from the ranking is not given away by badges
-- ====================================================================
select public.xp_unlock_achievement(pg_temp.u(24), 'first_tour', true);
select public.xp_unlock_achievement(pg_temp.u(24), 'season_top10', true);
create function pg_temp.badges(_n integer) returns text[] language sql stable as $$
  select coalesce(array_agg(a ->> 'code' order by a ->> 'code'), '{}')
  from jsonb_array_elements(public.get_traveller_xp(pg_temp.u(_n)) -> 'achievements') a $$;
select pg_temp.check(pg_temp.has(24, 'battle_join') and pg_temp.has(24, 'pioneer'), '7) the hidden one has battle badges');
select pg_temp.anon();
select pg_temp.check(pg_temp.badges(24) = array['first_tour'],
  '7) a guest sees the other badges only (' || pg_temp.badges(24)::text || ')');
select pg_temp.check(public.get_achievement_page('xp_decision_24', 'battle_join', 'ru') is null
  and public.get_achievement_page('xp_decision_24', 'pioneer', 'ru') is null
  and public.get_achievement_page('xp_decision_24', 'season_top10', 'ru') is null
  and public.get_achievement_page('xp_decision_24', 'first_tour', 'ru') is not null,
  '7) …and the pages of the battle badges do not exist');
select pg_temp.check(array['battle_join', 'pioneer'] <@ pg_temp.badges(21)
  and public.get_achievement_page('xp_decision_21', 'battle_join', 'ru') is not null,
  '7) a participant who shows himself keeps them');
select pg_temp.act_as(pg_temp.u(28));
select pg_temp.check(pg_temp.badges(24) = array['first_tour'], '7) a stranger with an account: the same');
select pg_temp.act_as(pg_temp.u(24));
select pg_temp.check(array['battle_join', 'pioneer', 'season_top10'] <@ pg_temp.badges(24),
  '7) the person sees all of the own badges');
select pg_temp.check(public.get_achievement_page('xp_decision_24', 'battle_join', 'ru') is null,
  '7) …but the page others would open is closed, so it is not offered to share');
select public.battle_leave();
select pg_temp.anon();
select pg_temp.check(pg_temp.badges(24) = array['first_tour'], '7) leaving the battle does not open them');
select pg_temp.act_as(pg_temp.u(24));
select public.battle_join('naryn', null, false, true);
select pg_temp.anon();
select pg_temp.check('battle_join' = any (pg_temp.badges(24)), '7) joined again and shown: they are back');

rollback;
