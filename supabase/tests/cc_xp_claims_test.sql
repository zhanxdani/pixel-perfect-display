-- Tests for hike claims and their moderation —
-- supabase/migrations/20261207140000_cc_xp_claims.sql (docs/xp-claims.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_xp_claims_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …»; the
-- first failing check aborts. Dates are relative to today in Bishkek: the
-- rules («not older than 2 years», «not in the future») depend on it.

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

-- The error's code (the text before «:»), or null when there is none.
create function pg_temp.error_of(_sql text) returns text language plpgsql as $$
begin
  execute _sql;
  return null;
exception when others then
  return split_part(sqlerrm, ':', 1);
end $$;

-- …01 a traveller, …02 a moderator, …03 an admin, …04 an account of 6 days,
-- …05 an account without a confirmed email, …06 a Telegram account without a
-- confirmed email, …07 an account barred from claims, …08 a second
-- moderator, …09 a traveller for the limits.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7f0000c1-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.total(_n integer) returns integer language sql security definer as $$
  select coalesce((select total from public.traveller_xp where user_id = pg_temp.u(_n)), 0) $$;
create function pg_temp.today() returns date language sql stable as $$
  select (now() at time zone 'Asia/Bishkek')::date $$;
-- A day of last July: within 2 years, in the past and never in winter.
create function pg_temp.summer(_day integer) returns date language sql stable as $$
  select make_date(extract(year from pg_temp.today())::int - 1, 7, _day) $$;
-- An uploaded photo: a file in the private bucket in the owner's folder, and
-- its fingerprint. _tag makes a different photo.
create function pg_temp.photo(_n integer, _tag text) returns jsonb language plpgsql security definer as $$
declare
  _path text := pg_temp.u(_n)::text || '/' || _tag || '.jpg';
begin
  insert into storage.objects (bucket_id, name, owner, metadata)
  values ('xp-claim-photos', _path, pg_temp.u(_n), '{"mimetype": "image/jpeg", "size": 1000}');
  return jsonb_build_object('path', _path, 'sha256', encode(sha256(convert_to(_tag, 'UTF8')), 'hex'),
    'exif', jsonb_build_object('date', '2026-07-01T10:00:00', 'lat', 42.1, 'lng', 75.2));
end $$;
-- Moves a claim 8 days back, out of the week limit of its author.
create function pg_temp.backdate(_id uuid) returns void language sql security definer as $$
  update public.xp_claims set created_at = now() - interval '8 days' where id = _id $$;
-- Submit a claim as _n: a free-text place, 1 photo; then (unless _backdate
-- is false) out of the week limit, so that one person can file many.
create function pg_temp.submit(_n integer, _place text, _date date, _altitude integer default null,
  _days integer default null, _kind text default 'peak', _location uuid default null,
  _backdate boolean default true) returns uuid
language plpgsql as $$
declare
  _id uuid;
begin
  perform pg_temp.act_as(pg_temp.u(_n));
  _id := public.submit_xp_claim(_kind, _location, _place, 'naryn', _date, _altitude, _days,
    'Поднялись с рассвета', jsonb_build_array(pg_temp.photo(_n, coalesce(_place, 'place') || _date::text || random()::text)));
  if _backdate then
    perform pg_temp.backdate(_id);
  end if;
  return _id;
end $$;
create function pg_temp.status(_id uuid) returns text language sql security definer as $$
  select status from public.xp_claims where id = _id $$;
create function pg_temp.claim_xp(_id uuid) returns integer language sql security definer as $$
  select coalesce(sum(amount), 0)::int from public.xp_ledger
  where source = 'claim' and source_ref = _id::text and reverses_id is null and reversed_by is null $$;
create function pg_temp.has_achievement(_n integer, _code text) returns boolean language sql security definer as $$
  select exists (select 1 from public.xp_user_achievements where user_id = pg_temp.u(_n) and code = _code) $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'xp-claims-' || n || '@test.kg', jsonb_build_object('name', 'Ходок ' || n),
  case when n in (5, 6) then null else now() end
from generate_series(1, 9) n;
update public.profiles set username = 'xp_claimer_' || right(id::text, 1),
  created_at = now() - interval '30 days'
where id in (select pg_temp.u(n) from generate_series(1, 9) n);
update public.profiles set created_at = now() - interval '6 days' where id = pg_temp.u(4);
update public.profiles set is_moderator = true where id in (pg_temp.u(2), pg_temp.u(8));
update public.profiles set is_admin = true where id = pg_temp.u(3);
insert into public.telegram_accounts (user_id, telegram_id) values (pg_temp.u(6), 7000000006);
insert into public.xp_restrictions (user_id, claims_banned_until, claims_reason)
values (pg_temp.u(7), now() + interval '10 days', 'фальшивая заявка');

-- A place from the directory with the Son-Kul tag.
insert into public.regions (id, name_ru, name_en, slug)
values ('7f0000c1-0000-4000-8000-0000000000b1', 'Нарын (тест заявок)', 'Naryn (claims test)', 'xp-claims-test');
insert into public.locations (id, region_id, slug, name_ru, name_en, lat, lng, altitude)
values ('7f0000c1-0000-4000-8000-0000000000a1', '7f0000c1-0000-4000-8000-0000000000b1', 'son-kul-claims-test',
  'Озеро Сон-Куль (тест)', 'Son-Kul lake (test)', 41.83, 75.12, 3016);
insert into public.xp_place_tags (location_id, tag) values ('7f0000c1-0000-4000-8000-0000000000a1', 'son_kul');

-- ====================================================================
-- 0) The migration, the flag
-- ====================================================================
select pg_temp.check(exists (select 1 from public.cc_migration_marks where name = '20261207140000_cc_xp_claims'),
  '0) the migration left its mark');

select pg_temp.check(pg_temp.error_of($$ select pg_temp.submit(1, 'Пик Флаг', pg_temp.today() - 10) $$)
    = 'xp_claims_off',
  '0) with the flag xp_claims off a claim is refused');
select pg_temp.owner();
update public.site_flags set audience = 'staff' where key = 'xp_claims';
select pg_temp.check(pg_temp.error_of($$ select pg_temp.submit(1, 'Пик Флаг', pg_temp.today() - 10) $$)
    = 'xp_claims_off',
  '0) with the flag at «staff» a traveller is refused');
select pg_temp.owner();
update public.site_flags set audience = 'all' where key = 'xp_claims';

-- ====================================================================
-- 1) Who may submit
-- ====================================================================
select pg_temp.check(pg_temp.error_of($$ select pg_temp.submit(4, 'Пик Юный', pg_temp.today() - 10) $$)
    = 'xp_claim_account_young',
  '1) an account of 6 days may not submit');
select pg_temp.check(pg_temp.error_of($$ select pg_temp.submit(5, 'Пик Почта', pg_temp.today() - 10) $$)
    = 'xp_claim_account_unverified',
  '1) an account without a confirmed email or Telegram may not submit');
select pg_temp.check(pg_temp.submit(6, 'Пик Телеграм', pg_temp.today() - 10) is not null,
  '1) a Telegram account without a confirmed email may submit');
select pg_temp.check(pg_temp.error_of($$ select pg_temp.submit(7, 'Пик Бан', pg_temp.today() - 10) $$)
    = 'xp_claims_banned',
  '1) an account barred from claims (xp_restrictions) may not submit');
select pg_temp.anon();
select pg_temp.check(pg_temp.error_of($$ select public.submit_xp_claim('peak', null, 'Пик Гость', null,
    current_date - 10, null, null, '', '[]'::jsonb) $$) is not null,
  '1) a guest may not submit');

-- ====================================================================
-- 2) What may be submitted
-- ====================================================================
select pg_temp.check(pg_temp.error_of($$ select pg_temp.submit(1, 'Пик Завтра', pg_temp.today() + 1) $$)
    = 'xp_claim_date_invalid',
  '2) a hike tomorrow is refused');
select pg_temp.check(pg_temp.error_of($$ select pg_temp.submit(1, 'Пик Старый', (pg_temp.today() - interval '3 years')::date) $$)
    = 'xp_claim_date_invalid',
  '2) a hike 3 years ago is refused');
select pg_temp.check(pg_temp.error_of($$ select pg_temp.submit(1, 'Пик Летний', pg_temp.summer(5), null, null, 'winter') $$)
    = 'xp_claim_not_winter',
  '2) a «winter hike» outside December–February is refused');

select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of($$ select public.submit_xp_claim('peak', null, 'Пик Без фото', 'naryn',
    pg_temp.today() - 10, null, null, '', '[]'::jsonb) $$) = 'xp_photos_count',
  '2) a claim without photos is refused');
select pg_temp.check(pg_temp.error_of($$ select public.submit_xp_claim('peak', null, 'Пик Шесть фото', 'naryn',
    pg_temp.today() - 10, null, null, '',
    (select jsonb_agg(pg_temp.photo(1, 'six-' || i)) from generate_series(1, 6) i)) $$) = 'xp_photos_count',
  '2) a claim with 6 photos is refused');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of($$ select public.submit_xp_claim('peak', null, 'Пик Чужое фото', 'naryn',
    pg_temp.today() - 10, null, null, '', jsonb_build_array(pg_temp.photo(9, 'not-mine'))) $$) = 'xp_photo_invalid',
  '2) a photo in another account''s folder is refused');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of($$ select public.submit_xp_claim('peak', null, 'Пик Нет файла', 'naryn',
    pg_temp.today() - 10, null, null, '', jsonb_build_array(jsonb_build_object(
      'path', pg_temp.u(1)::text || '/missing.jpg', 'sha256', repeat('a', 64)))) $$) = 'xp_photo_invalid',
  '2) a photo that was not uploaded is refused');

-- The same photo again — refused, even by another person.
select pg_temp.act_as(pg_temp.u(1));
select public.submit_xp_claim('peak', null, 'Пик Фото', 'naryn', pg_temp.today() - 20, null, null, '',
  jsonb_build_array(pg_temp.photo(1, 'same-photo')));
select pg_temp.owner();
insert into storage.objects (bucket_id, name, owner)
values ('xp-claim-photos', pg_temp.u(9)::text || '/copy.jpg', pg_temp.u(9));
select pg_temp.act_as(pg_temp.u(9));
select pg_temp.check(pg_temp.error_of($$ select public.submit_xp_claim('peak', null, 'Пик Копия', 'naryn',
    pg_temp.today() - 20, null, null, '', jsonb_build_array(jsonb_build_object(
      'path', pg_temp.u(9)::text || '/copy.jpg',
      'sha256', encode(sha256(convert_to('same-photo', 'UTF8')), 'hex')))) $$) = 'xp_photo_duplicate',
  '2) the same photo (sha256) as in any claim is refused');

-- The same place within a year — refused.
select pg_temp.check(pg_temp.error_of($$ select pg_temp.submit(1, 'Пик Фото', pg_temp.today() - 5) $$)
    = 'xp_claim_place_repeat',
  '2) the same place again within a year is refused');
select pg_temp.check(pg_temp.error_of($$ select pg_temp.submit(1, 'пик  фото.', pg_temp.today() - 6) $$)
    = 'xp_claim_place_repeat',
  '2) …also with other case, spaces and punctuation');

-- The phone repeats a claim whose answer was lost: the same call with the same
-- photo. The place is asked about before the photo, so the apps look for their
-- photo in my_xp_claims at any refusal (ClaimQueue.swift, ClaimQueue.kt).
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of($$ select public.submit_xp_claim('peak', null, 'Пик Фото', 'naryn',
    pg_temp.today() - 20, null, null, '', jsonb_build_array(jsonb_build_object(
      'path', pg_temp.u(1)::text || '/same-photo.jpg',
      'sha256', encode(sha256(convert_to('same-photo', 'UTF8')), 'hex')))) $$) = 'xp_claim_place_repeat'
  and exists (select 1 from public.my_xp_claims() c
    where c.photos @> jsonb_build_array(jsonb_build_object('path', pg_temp.u(1)::text || '/same-photo.jpg'))),
  '2) a repeat of a claim already taken is refused for its place, and its photo is in my_xp_claims');

-- The winter kind follows the months of the rule claim_winter.
select pg_temp.owner();
update public.xp_rules set params = params || '{"months": [11]}' where code = 'claim_winter';
select pg_temp.check(pg_temp.error_of($$ select pg_temp.submit(1, 'Пик Ноябрь', make_date(
      extract(year from pg_temp.today())::int - 1, 11, 10), null, null, 'winter') $$) is null
  and pg_temp.error_of($$ select pg_temp.submit(1, 'Пик Декабрь', make_date(
      extract(year from pg_temp.today())::int - 1, 12, 10), null, null, 'winter') $$) = 'xp_claim_not_winter',
  '2) a winter hike: the months of the rule claim_winter');
select pg_temp.owner();
update public.xp_rules set params = params || '{"months": [12, 1, 2]}' where code = 'claim_winter';

-- ====================================================================
-- 3) Limits: 3 waiting at once, 5 a week
-- ====================================================================
select pg_temp.submit(9, 'Пик Один', pg_temp.today() - 30, _backdate => false);
select pg_temp.submit(9, 'Пик Два', pg_temp.today() - 31, _backdate => false);
select pg_temp.submit(9, 'Пик Три', pg_temp.today() - 32, _backdate => false);
select pg_temp.check(pg_temp.error_of($$ select pg_temp.submit(9, 'Пик Четыре', pg_temp.today() - 33, _backdate => false) $$)
    = 'xp_claims_pending_limit',
  '3) a 4th claim while 3 wait is refused');
select pg_temp.act_as(pg_temp.u(2));
select public.staff_decide_xp_claim(c.id, 'reject', null, 'insufficient', 'мало фото')
from public.xp_claims c where c.user_id = pg_temp.u(9) and c.place_text in ('Пик Один', 'Пик Два', 'Пик Три');
select pg_temp.submit(9, 'Пик Четыре', pg_temp.today() - 33, _backdate => false);
select pg_temp.submit(9, 'Пик Пять', pg_temp.today() - 34, _backdate => false);
select pg_temp.act_as(pg_temp.u(2));
select public.staff_decide_xp_claim(c.id, 'reject', null, 'insufficient', null)
from public.xp_claims c where c.user_id = pg_temp.u(9) and c.status = 'pending';
select pg_temp.check(pg_temp.error_of($$ select pg_temp.submit(9, 'Пик Шесть', pg_temp.today() - 35, _backdate => false) $$)
    = 'xp_claims_week_limit',
  '3) a 6th claim in a week is refused');

-- ====================================================================
-- 4) The experience of a claim
-- ====================================================================
select pg_temp.owner();
select pg_temp.check(public._xp_claim_default_xp(null, null, '2026-07-01') = 40
  and public._xp_claim_default_xp(2999, null, '2026-07-01') = 40
  and public._xp_claim_default_xp(3000, null, '2026-07-01') = 80
  and public._xp_claim_default_xp(4100, null, '2026-07-01') = 150
  and public._xp_claim_default_xp(5000, null, '2026-07-01') = 300,
  '4) by altitude: 40 / 80 / 150 / 300');
select pg_temp.check(public._xp_claim_default_xp(null, 3, '2026-07-01') = 100
  and public._xp_claim_default_xp(null, 2, '2026-07-01') = 40,
  '4) a multi-day route of 3+ days: +60, 2 days: nothing');
select pg_temp.check(public._xp_claim_default_xp(null, null, '2025-12-01') = 80
  and public._xp_claim_default_xp(null, null, '2024-02-29') = 80
  and public._xp_claim_default_xp(null, null, '2025-02-28') = 80
  and public._xp_claim_default_xp(null, null, '2026-03-01') = 40
  and public._xp_claim_default_xp(null, null, '2025-11-30') = 40,
  '4) winter (+40): 1 December, 28 and 29 February; not 1 March, not 30 November');

-- ====================================================================
-- 5) Moderation
-- ====================================================================
select pg_temp.submit(1, 'Пик 4100', pg_temp.summer(10), 4100);
select pg_temp.owner();
create temp table c4100 as select id from public.xp_claims where place_text = 'Пик 4100';
grant select on c4100 to authenticated;

select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of($$ select public.staff_xp_claims_queue() $$) = 'moderator_only'
  and pg_temp.error_of($$ select public.staff_decide_xp_claim((select id from c4100), 'approve') $$) = 'moderator_only'
  and pg_temp.error_of($$ select public.staff_claim_xp_claim((select id from c4100)) $$) = 'moderator_only',
  '5) a traveller may not see the queue, take a claim or decide');

select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select count(*) from public.staff_xp_claims_queue() q where q.id = (select id from c4100)) = 1,
  '5) the moderator sees the claim in the queue');
select pg_temp.check((select q.default_xp from public.staff_xp_claims_queue() q where q.id = (select id from c4100)) = 150
  and (select jsonb_array_length(q.photos) from public.staff_xp_claims_queue() q where q.id = (select id from c4100)) = 1
  and (select q.photos -> 0 -> 'exif' ->> 'lat' from public.staff_xp_claims_queue() q where q.id = (select id from c4100)) = '42.1',
  '5) …with the default experience, the photos and their EXIF');

select public.staff_claim_xp_claim((select id from c4100));
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check(pg_temp.error_of($$ select public.staff_claim_xp_claim((select id from c4100)) $$) = 'xp_claim_claimed'
  and pg_temp.error_of($$ select public.staff_decide_xp_claim((select id from c4100), 'approve') $$) = 'xp_claim_claimed',
  '5) a claim another moderator took may not be taken or decided');

select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of($$ select public.staff_decide_xp_claim((select id from c4100), 'approve', 300) $$)
    = 'xp_claim_xp_out_of_range'
  and pg_temp.error_of($$ select public.staff_decide_xp_claim((select id from c4100), 'approve', 74) $$)
    = 'xp_claim_xp_out_of_range',
  '5) a correction beyond ±50% (300 or 74 for 150) is refused');
select pg_temp.check(pg_temp.error_of($$ select public.staff_decide_xp_claim((select id from c4100), 'reject') $$)
    = 'xp_claim_reason_invalid',
  '5) a rejection needs a reason from the list');
select pg_temp.check(pg_temp.error_of($$ select public.staff_decide_xp_claim((select id from c4100), 'maybe') $$)
    = 'invalid_data',
  '5) an unknown decision is refused');

select public.staff_decide_xp_claim((select id from c4100), 'approve', null, null, 'всё сходится');
select pg_temp.check(pg_temp.status((select id from c4100)) = 'approved'
  and pg_temp.claim_xp((select id from c4100)) = 150
  and (select xp_awarded from public.xp_claims where id = (select id from c4100)) = 150,
  '5) approving 4100 m gives +150');
select pg_temp.check(pg_temp.has_achievement(1, 'alt_4000') and pg_temp.has_achievement(1, 'alt_3000')
  and not pg_temp.has_achievement(1, 'alt_5000'),
  '5) …and the achievements alt_4000 (and alt_3000), not alt_5000');
select pg_temp.owner();
select pg_temp.check(exists (select 1 from public.xp_events e where e.user_id = pg_temp.u(1)
    and e.kind = 'claim_decided' and e.payload ->> 'decision' = 'approve' and (e.payload ->> 'xp')::int = 150
    and e.payload ->> 'claim_id' = (select id from c4100)::text and not e.quiet),
  '5) …and a claim_decided event');
select pg_temp.check((select count(*) from public.admin_audit_log
    where action = 'xp.claim_decide' and entity_id = (select id from c4100)) = 1,
  '5) …and a line in the admin log');
select pg_temp.act_as(pg_temp.u(2));

select pg_temp.check(pg_temp.error_of($$ select public.staff_decide_xp_claim((select id from c4100), 'reject', null, 'other') $$)
    = 'xp_claim_already_decided'
  and pg_temp.error_of($$ select public.staff_decide_xp_claim((select id from c4100), 'approve') $$)
    = 'xp_claim_already_decided',
  '5) a second decision is refused: already decided');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.error_of($$ select public.staff_decide_xp_claim((select id from c4100), 'approve') $$)
    = 'xp_claim_already_decided'
  and pg_temp.claim_xp((select id from c4100)) = 150,
  '5) …for the admin too; the experience is given once');

-- A correction within ±50%; a winter hike; a Son-Kul hike from the directory.
select pg_temp.submit(1, 'Пик Зима', make_date(extract(year from pg_temp.today())::int - 1, 12, 1));
select pg_temp.act_as(pg_temp.u(2));
select public.staff_decide_xp_claim(c.id, 'approve', 120) from public.xp_claims c where c.place_text = 'Пик Зима';
select pg_temp.check(pg_temp.claim_xp((select id from public.xp_claims where place_text = 'Пик Зима')) = 120
  and pg_temp.has_achievement(1, 'winter'),
  '5) a winter hike on 1 December (default 80) corrected to 120 (+50%), and the achievement winter');

select pg_temp.submit(1, null, pg_temp.summer(20), null, 4, 'lake', '7f0000c1-0000-4000-8000-0000000000a1');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select q.default_xp from public.staff_xp_claims_queue() q
    where q.location_id = '7f0000c1-0000-4000-8000-0000000000a1') = 80 + 60,
  '5) a lake from the directory: its altitude (3016 m) counts, 4 days +60');
select public.staff_decide_xp_claim(c.id, 'approve') from public.xp_claims c
where c.location_id = '7f0000c1-0000-4000-8000-0000000000a1';
select pg_temp.check(pg_temp.has_achievement(1, 'son_kul') and not pg_temp.has_achievement(1, 'tent'),
  '5) …and the achievement son_kul (by the place tag); tent only for a night in a tent (spec 7)');
select pg_temp.check(pg_temp.error_of($$ select pg_temp.submit(1, 'озеро  Сон-Куль (тест).', pg_temp.summer(21),
    null, null, 'lake') $$) = 'xp_claim_place_repeat',
  '5) a free-text name of a directory place is that place: the same place within a year is refused');
select pg_temp.submit(1, 'Ночёвка на Ала-Арче', pg_temp.summer(22), null, 2, 'tent');
select pg_temp.act_as(pg_temp.u(2));
select public.staff_decide_xp_claim(c.id, 'approve') from public.xp_claims c where c.place_text = 'Ночёвка на Ала-Арче';
select pg_temp.check(pg_temp.has_achievement(1, 'tent'), '5) a claim of the kind tent gives tent');

-- Lenin Peak by its free-text name: only a peak claim at its altitude (spec 7).
select pg_temp.submit(1, 'Пик Ленина (вид из базового лагеря)', pg_temp.summer(5), null, null, 'lake');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select q.achievements from public.staff_xp_claims_queue() q
    where q.place_text = 'Пик Ленина (вид из базового лагеря)') = '{}',
  '5) a lake claim named «Пик Ленина» without the altitude promises no achievement');
select public.staff_decide_xp_claim(c.id, 'approve') from public.xp_claims c
where c.place_text = 'Пик Ленина (вид из базового лагеря)';
select pg_temp.check(not pg_temp.has_achievement(1, 'lenin_peak'), '5) …and gives no lenin_peak');
select pg_temp.submit(1, 'Пик Ленина', pg_temp.today() - 60, 7134);
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select q.achievements from public.staff_xp_claims_queue() q
    where q.place_text = 'Пик Ленина') = '{alt_5000,lenin_peak}',
  '5) the queue shows the achievements an approval will give (not those already had)');
select public.staff_decide_xp_claim(c.id, 'approve') from public.xp_claims c where c.place_text = 'Пик Ленина';
select pg_temp.check(pg_temp.has_achievement(1, 'lenin_peak') and pg_temp.has_achievement(1, 'alt_5000'),
  '5) Lenin Peak by name: lenin_peak and alt_5000');

-- A moderator does not decide his own claim; nor does the admin.
select pg_temp.submit(2, 'Пик Модератора', pg_temp.today() - 10);
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of($$ select public.staff_decide_xp_claim(c.id, 'approve')
    from public.xp_claims c where c.place_text = 'Пик Модератора' $$) = 'xp_claim_own'
  and pg_temp.error_of($$ select public.staff_claim_xp_claim(c.id)
    from public.xp_claims c where c.place_text = 'Пик Модератора' $$) = 'xp_claim_own',
  '5) a moderator may not take or decide his own claim');
select pg_temp.act_as(pg_temp.u(8));
select public.staff_decide_xp_claim(c.id, 'approve') from public.xp_claims c where c.place_text = 'Пик Модератора';
select pg_temp.check(pg_temp.status((select id from public.xp_claims where place_text = 'Пик Модератора')) = 'approved',
  '5) …another moderator may');
select pg_temp.submit(2, 'Перевал Модератора', pg_temp.today() - 11);
select pg_temp.act_as(pg_temp.u(8));
select public.staff_decide_xp_claim(c.id, 'reject', null, 'insufficient', 'ВНУТРЕННЕЕ модератору')
from public.xp_claims c where c.place_text = 'Перевал Модератора';
select pg_temp.check((select q.staff_comment from public.staff_xp_claims_queue('rejected') q
    where q.place_text = 'Перевал Модератора') = 'ВНУТРЕННЕЕ модератору',
  '5) another moderator sees the internal comment');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select q.staff_comment is null and q.decided_by is null and q.decided_by_nick is null
    from public.staff_xp_claims_queue('rejected') q where q.place_text = 'Перевал Модератора')
  and not exists (select 1 from public.staff_xp_claims_queue('all') q, jsonb_array_elements(q.user_claims) h
    where q.user_id = pg_temp.u(2) and h ->> 'staff_comment' is not null),
  '5) the author, a moderator, does not see the internal comment on his own claim (spec 9.3)');

-- ====================================================================
-- 6) A rejection and a request for more: what the traveller sees
-- ====================================================================
select pg_temp.submit(1, 'Пик Отказ', pg_temp.today() - 70);
select pg_temp.act_as(pg_temp.u(2));
select public.staff_decide_xp_claim(c.id, 'reject', null, 'photo_mismatch', 'СЕКРЕТ-МОДЕРАТОРА')
from public.xp_claims c where c.place_text = 'Пик Отказ';
select pg_temp.check(pg_temp.claim_xp((select id from public.xp_claims where place_text = 'Пик Отказ')) = 0,
  '6) a rejection gives no experience');

select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((select c.status = 'rejected' and c.reason_code = 'photo_mismatch'
    from public.my_xp_claims() c where c.place_text = 'Пик Отказ'),
  '6) the traveller sees the rejection and its reason');
select pg_temp.check(not exists (select 1 from public.my_xp_claims() c where row_to_json(c)::text like '%СЕКРЕТ%'),
  '6) …but not the internal comment (my_xp_claims)');
select pg_temp.check(pg_temp.error_of($$ select staff_comment from public.xp_claims $$) is not null
  and pg_temp.error_of($$ select claimed_by from public.xp_claims $$) is not null,
  '6) …nor through the table');
select pg_temp.check((select count(*) from public.my_xp_claims()) = (select count(*) from public.xp_claims where user_id = pg_temp.u(1)),
  '6) my_xp_claims lists all of his claims');
select pg_temp.act_as(pg_temp.u(9));
select pg_temp.check(not exists (select 1 from public.my_xp_claims() c where c.place_text = 'Пик Отказ'),
  '6) another traveller does not see them');

select pg_temp.submit(1, 'Пик Уточнение', pg_temp.today() - 80);
select pg_temp.owner();
create temp table cinfo as select id from public.xp_claims where place_text = 'Пик Уточнение';
grant select on cinfo to authenticated;
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of($$ select public.add_xp_claim_info((select id from cinfo), 'вот ещё', '[]') $$)
    = 'xp_claim_info_not_requested',
  '6) nothing may be added before the moderator asks');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of($$ select public.staff_decide_xp_claim((select id from cinfo), 'request_info') $$)
    = 'xp_comment_required',
  '6) a request for more needs a question');
select public.staff_decide_xp_claim((select id from cinfo), 'request_info', null, null, 'Пришлите фото с вершины');
select pg_temp.check(pg_temp.status((select id from cinfo)) = 'info_requested',
  '6) a request for more: status info_requested');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check((select c.info_request from public.my_xp_claims() c where c.id = (select id from cinfo))
    = 'Пришлите фото с вершины',
  '6) the traveller sees the question');
select pg_temp.act_as(pg_temp.u(9));
select pg_temp.check(pg_temp.error_of($$ select public.add_xp_claim_info((select id from cinfo), 'чужое', '[]') $$)
    = 'xp_claim_not_found',
  '6) another person may not add to the claim');
select pg_temp.act_as(pg_temp.u(1));
select public.add_xp_claim_info((select id from cinfo), 'Фото с вершины прилагаю',
  jsonb_build_array(pg_temp.photo(1, 'summit-extra')));
select pg_temp.check(pg_temp.status((select id from cinfo)) = 'pending'
  and (select count(*) from public.xp_claim_photos where claim_id = (select id from cinfo)) = 2,
  '6) the answer: back in the queue, one more photo');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of($$ select public.add_xp_claim_info((select id from cinfo), 'ещё раз', '[]') $$)
    = 'xp_claim_info_not_requested',
  '6) only once');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of($$ select public.staff_decide_xp_claim((select id from cinfo), 'request_info', null, null, 'ещё?') $$)
    = 'xp_claim_info_once',
  '6) the moderator asks only once');

-- ====================================================================
-- 7) The moderator's counts
-- ====================================================================
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.submit(2, 'Пик Модератора Ждёт', pg_temp.today() - 12);
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select xp_claims from public.moderator_queue_counts())
    = (select count(*) from public.xp_claims where status = 'pending' and user_id <> pg_temp.u(2))
  and exists (select 1 from public.xp_claims where status = 'pending' and user_id = pg_temp.u(2)),
  '7) moderator_queue_counts has xp_claims — the claims waiting for this moderator, not his own');
select pg_temp.check((select pending_tours is not null and edited_tours is not null and reports_new is not null
    and contest_entries_pending is not null and contest_comments_pending is not null
    and contest_reports_new is not null from public.moderator_queue_counts()),
  '7) …and every field it had before');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of($$ select * from public.moderator_queue_counts() $$) = 'moderator_only',
  '7) a traveller may not read it');
select pg_temp.anon();
select pg_temp.check(pg_temp.error_of($$ select * from public.moderator_queue_counts() $$) is not null,
  '7) nor a guest');

-- Files never attached to a claim: ten fresh ones stop uploads, older than a day do not.
select pg_temp.owner();
insert into storage.objects (bucket_id, name, owner, created_at)
select 'xp-claim-photos', pg_temp.u(6)::text || '/old-' || n || '.jpg', pg_temp.u(6), now() - interval '2 days'
from generate_series(1, 10) n;
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(public.xp_claim_photo_upload_allowed(),
  '7) ten unattached files older than a day do not stop uploads');
select pg_temp.owner();
insert into storage.objects (bucket_id, name, owner)
select 'xp-claim-photos', pg_temp.u(6)::text || '/new-' || n || '.jpg', pg_temp.u(6) from generate_series(1, 10) n;
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(not public.xp_claim_photo_upload_allowed(),
  '7) ten fresh unattached files do');

-- ====================================================================
-- 8) Rights
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of($$ select public._xp_claim_default_xp(1, 1, current_date) $$) is not null,
  '8) the internal function is not callable by a traveller');
select pg_temp.check(pg_temp.error_of($$ update public.xp_claims set status = 'approved' $$) is not null
  and pg_temp.error_of($$ insert into public.xp_claim_photos (claim_id, path, sha256)
      values ((select id from cinfo), 'x', repeat('b', 64)) $$) is not null,
  '8) a traveller may not write the tables');

rollback;
