-- Tests for invitations, the delivery of experience events and the achievement
-- page — supabase/migrations/20261207190000_cc_xp_invites_notify.sql (docs/xp.md,
-- «Приглашения», «Уведомления», «Страница достижения»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_xp_invites_notify_test.sql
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

-- …01 an inviter, …02 a new account (invitee), …03 an account 25 hours old,
-- …04 an admin, …05 a blocked account, …06 a second invitee, …07 a moderator,
-- …08 and …09 two new accounts that try to invite each other, …10 an inviter
-- with many friends, …11–…21 his eleven invitees, …22 invited by …09, …23 a new
-- account whose first tour comes before the link, …24 its inviter.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7f110000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.total(_n integer) returns integer language sql security definer as $$
  select coalesce((select total from public.traveller_xp where user_id = pg_temp.u(_n)), 0) $$;
create function pg_temp.invites(_n integer) returns bigint language sql security definer as $$
  select count(*) from public.xp_ledger
  where user_id = pg_temp.u(_n) and source = 'invite' and rule_code = 'friend_trip'
    and reverses_id is null and reversed_by is null $$;
create function pg_temp.has_achievement(_n integer, _code text) returns boolean language sql security definer as $$
  select exists (select 1 from public.xp_user_achievements where user_id = pg_temp.u(_n) and code = _code) $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'xpi-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from (select generate_series(1, 24)) s(n);
update public.profiles set username = 'xpi_user_' || n
from (select generate_series(1, 24)) s(n)
where id = pg_temp.u(n);
update public.profiles set created_at = now() - interval '25 hours' where id = pg_temp.u(3);
update public.profiles set created_at = now() - interval '30 days' where id in (pg_temp.u(1), pg_temp.u(10), pg_temp.u(24));
update public.profiles set is_admin = true where id = pg_temp.u(4);
update public.profiles set is_moderator = true where id = pg_temp.u(7);
update public.profiles set status = 'blocked' where id = pg_temp.u(5);

-- ====================================================================
-- 0) The migration
-- ====================================================================
select pg_temp.check(exists (select 1 from public.cc_migration_marks where name = '20261207190000_cc_xp_invites_notify'),
  '0) the migration left its mark');
select pg_temp.check((select invited_by from public.profiles where id = pg_temp.u(2)) is null
  and (select notify_xp from public.profiles where id = pg_temp.u(2)),
  '0) profiles.invited_by is empty and «Батл и опыт» is on by default');
select pg_temp.check(has_function_privilege('anon', 'public.get_achievement_page(text, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.set_invited_by(text)', 'execute')
  and has_function_privilege('authenticated', 'public.set_invited_by(text)', 'execute')
  and has_function_privilege('authenticated', 'public.set_xp_notify(boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.xp_events_deliver(integer)', 'execute')
  and not has_function_privilege('anon', 'public.xp_events_deliver(integer)', 'execute')
  and has_function_privilege('service_role', 'public.xp_events_deliver(integer)', 'execute')
  and not has_function_privilege('anon', 'public.admin_xp_events_health()', 'execute'),
  '0) rights on the functions');
select pg_temp.check(not has_column_privilege('authenticated', 'public.profiles', 'invited_by', 'update')
  and not has_column_privilege('authenticated', 'public.profiles', 'notify_xp', 'update'),
  '0) nobody writes invited_by or notify_xp past the functions');

-- ====================================================================
-- 1) set_invited_by: once, in the first 24 hours, not oneself
-- ====================================================================
select pg_temp.anon();
select pg_temp.check(pg_temp.error_of($$select public.set_invited_by('xpi_user_1')$$) is not null,
  '1) a guest cannot set an inviter');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.set_invited_by('xpi_user_1'), '1) a new account names its inviter');
select pg_temp.check(not public.set_invited_by('xpi_user_10'), '1) a second time: false');
select pg_temp.owner();
select pg_temp.check((select invited_by from public.profiles where id = pg_temp.u(2)) = pg_temp.u(1),
  '1) …and the first inviter stays');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(not public.set_invited_by('xpi_user_1'), '1) after 25 hours: false');
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(not public.set_invited_by('xpi_user_6'), '1) oneself: false');
select pg_temp.check(not public.set_invited_by('@XPI_USER_404'), '1) an unknown nick: false');
select pg_temp.check(not public.set_invited_by('xpi_user_5'), '1) a blocked account: false');
select pg_temp.check(public.set_invited_by('@XPI_User_1'), '1) the nick with «@» and in another case works');
select pg_temp.owner();
select pg_temp.check((select invited_by from public.profiles where id = pg_temp.u(3)) is null
  and (select invited_by from public.profiles where id = pg_temp.u(6)) = pg_temp.u(1),
  '1) invited_by as written');
-- No circle: two new accounts cannot invite each other (each would get friend_trip).
select pg_temp.act_as(pg_temp.u(9));
select pg_temp.check(public.set_invited_by('xpi_user_8'), '1) …09 names …08');
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check(not public.set_invited_by('xpi_user_9'), '1) …08 naming …09 back: false (a circle)');
select pg_temp.owner();
update public.profiles set invited_by = pg_temp.u(9) where id = pg_temp.u(22);
select pg_temp.act_as(pg_temp.u(8));
select pg_temp.check(not public.set_invited_by('xpi_user_22'), '1) a longer circle (…22 ← …09 ← …08): false');
select pg_temp.owner();
select pg_temp.check((select invited_by from public.profiles where id = pg_temp.u(8)) is null,
  '1) …08 stays without an inviter');
-- The eleven invitees of …10.
update public.profiles set invited_by = pg_temp.u(10) where id in (select pg_temp.u(n) from generate_series(11, 21) n);

-- ====================================================================
-- 2) friend_trip: +100 for the invitee's first completed tour
-- ====================================================================
select public.xp_award(pg_temp.u(2), 100, 'booking', 'bk-2-1', 'tour_completed');
select pg_temp.check(pg_temp.total(1) = 100 and pg_temp.invites(1) = 1
  and (select source_ref from public.xp_ledger where user_id = pg_temp.u(1) and source = 'invite') = pg_temp.u(2)::text,
  '2) the invitee completed his first tour: +100 to the inviter, source_ref — the invitee');
select public.xp_award(pg_temp.u(2), 100, 'booking', 'bk-2-2', 'tour_completed');
select pg_temp.check(pg_temp.total(1) = 100 and pg_temp.invites(1) = 1, '2) a second tour: nothing more');
select public.xp_reverse_source('booking', 'bk-2-1');
select pg_temp.check(pg_temp.total(1) = 100 and pg_temp.invites(1) = 1,
  '2) the first tour reversed, the second still counts: the award stays');
select public.xp_award(pg_temp.u(2), 30, 'review', 'rv-2', 'review');
select pg_temp.check(pg_temp.total(1) = 100, '2) other experience of the invitee gives nothing');
-- Review Focus 1: completed → accepted → completed gives one award.
select public.xp_award(pg_temp.u(6), 100, 'booking', 'bk-6', 'tour_completed');
select pg_temp.check(pg_temp.total(1) = 200 and pg_temp.invites(1) = 2, '2) the second invitee: +100');
select public.xp_reverse_source('booking', 'bk-6');
select pg_temp.check(pg_temp.total(1) = 100 and pg_temp.invites(1) = 1,
  '2) his only tour is reversed: the award is reversed with it');
select public.xp_award(pg_temp.u(6), 100, 'booking', 'bk-6', 'tour_completed');
select pg_temp.check(pg_temp.total(1) = 200 and pg_temp.invites(1) = 2,
  '2) completed again: one award, as after a single pass');
select pg_temp.check(not pg_temp.has_achievement(1, 'inviter'), '2) two friends: no «inviter» yet');
-- Nobody invited: nothing for anybody.
select public.xp_award(pg_temp.u(3), 100, 'booking', 'bk-3', 'tour_completed');
select pg_temp.check(not exists (select 1 from public.xp_ledger where source = 'invite' and source_ref = pg_temp.u(3)::text),
  '2) an account nobody invited gives no award');
-- An inviter whose account is blocked gets nothing.
update public.profiles set invited_by = pg_temp.u(5) where id = pg_temp.u(7);
select public.xp_award(pg_temp.u(7), 100, 'booking', 'bk-7', 'tour_completed');
select pg_temp.check(pg_temp.total(5) = 0, '2) a blocked inviter gets nothing');
-- The first tour already in the journal when the link is sent: the award comes with the link.
select public.xp_award(pg_temp.u(23), 100, 'booking', 'bk-23-1', 'tour_completed');
select pg_temp.act_as(pg_temp.u(23));
select pg_temp.check(public.set_invited_by('xpi_user_24'), '2) …23 names …24 after its first tour');
select pg_temp.owner();
select pg_temp.check(pg_temp.total(24) = 100 and pg_temp.invites(24) = 1,
  '2) …and …24 gets friend_trip at once');
select public.xp_award(pg_temp.u(23), 100, 'booking', 'bk-23-2', 'tour_completed');
select pg_temp.check(pg_temp.invites(24) = 1, '2) the second tour gives nothing more');

-- ====================================================================
-- 3) At most 10 a month; «inviter» after 3
-- ====================================================================
select public.xp_award(pg_temp.u(n), 100, 'booking', 'bk-' || n, 'tour_completed') from generate_series(11, 12) n;
select pg_temp.check(pg_temp.invites(10) = 2 and not pg_temp.has_achievement(10, 'inviter'),
  '3) two friends: two awards, no achievement');
select public.xp_award(pg_temp.u(13), 100, 'booking', 'bk-13', 'tour_completed');
select pg_temp.check(pg_temp.has_achievement(10, 'inviter') and pg_temp.total(10) = 300 + 200,
  '3) the third friend: «inviter» with its bonus 200');
select public.xp_award(pg_temp.u(n), 100, 'booking', 'bk-' || n, 'tour_completed') from generate_series(14, 20) n;
select pg_temp.check(pg_temp.invites(10) = 10, '3) ten friends: ten awards');
select public.xp_award(pg_temp.u(21), 100, 'booking', 'bk-21', 'tour_completed');
select pg_temp.check(pg_temp.invites(10) = 10 and pg_temp.total(10) = 1000 + 200,
  '3) the 11th in a month: nothing');
select pg_temp.check(not exists (select 1 from public.xp_ledger where source = 'invite' and source_ref = pg_temp.u(21)::text),
  '3) …no row for him at all');
-- Last month's awards do not count against this month.
update public.xp_ledger set created_at = created_at - interval '40 days'
where user_id = pg_temp.u(10) and source = 'invite';
select public.xp_reverse_source('booking', 'bk-21');
select public.xp_award(pg_temp.u(21), 100, 'booking', 'bk-21', 'tour_completed');
select pg_temp.check(pg_temp.invites(10) = 11, '3) a new month: the slot is free again');

-- ====================================================================
-- 4) The delivery of xp_events
-- ====================================================================
-- Everyone sees the battle; push for everyone; the invitee …02 has the bot and a browser.
update public.site_flags set is_on = true, audience = 'all' where key in ('battle', 'web_push');
insert into public.telegram_accounts (telegram_id, user_id, chat_id, bot_can_message, notify_social)
values (7110002, pg_temp.u(2), 7110002, true, true);
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
values (pg_temp.u(2), 'https://fcm.googleapis.com/fcm/send/xpi-2', 'p256dh-xpi', 'auth-xpi');
-- Forget what the awards above wrote: the checks below count their own events.
update public.xp_events set delivered_at = now(), delivery = 'skipped' where delivered_at is null;

insert into public.xp_events (user_id, kind, payload)
values (pg_temp.u(2), 'achievement_unlocked', '{"code": "first_tour", "bonus": 50}');
insert into public.xp_events (user_id, kind, payload, quiet)
values (pg_temp.u(2), 'league_up', '{"from": "bronze", "to": "silver", "total": 300}', true);
create temp table run1 as select public.xp_events_deliver(100) as r;
select pg_temp.check((select (r ->> 'sent')::int from run1) = 1, '4) one event delivered');
select pg_temp.check(exists (select 1 from public.social_notifications
    where recipient_id = pg_temp.u(2) and kind = 'xp' and data ->> 'event' = 'achievement_unlocked'
      and data ->> 'code' = 'first_tour' and data -> 'achievement' ->> 'ru' = 'Первый шаг'),
  '4) the bell got the achievement with its name');
select pg_temp.check(exists (select 1 from public.telegram_social_notifications
    where user_id = pg_temp.u(2) and kind = 'xp' and data ->> 'event' = 'achievement_unlocked'),
  '4) …Telegram too');
select pg_temp.check(exists (select 1 from public.push_notifications
    where user_id = pg_temp.u(2) and kind = 'xp' and data ->> 'event' = 'achievement_unlocked'
      and data ->> 'path' = '/account/xp'),
  '4) …and push, with the page');
select pg_temp.check((select count(*) from public.social_notifications where recipient_id = pg_temp.u(2) and kind = 'xp') = 1
  and (select delivered_at from public.xp_events where user_id = pg_temp.u(2) and quiet) is null,
  '4) a quiet event is not delivered');
create temp table run2 as select public.xp_events_deliver(100) as r;
select pg_temp.check((select (r ->> 'sent')::int from run2) = 0
  and (select count(*) from public.social_notifications where recipient_id = pg_temp.u(2) and kind = 'xp') = 1,
  '4) a second run delivers nothing again');

-- Only the agreed payload keys reach the person: nothing a staff task adds on top.
insert into public.xp_events (user_id, kind, payload)
values (pg_temp.u(2), 'claim_decided',
  '{"status": "approved", "xp": 150, "staff_comment": "внутреннее", "decided_by": "7f110000-0000-4000-8000-000000000007"}');
select public.xp_events_deliver(100);
select pg_temp.check(exists (select 1 from public.social_notifications where recipient_id = pg_temp.u(2)
    and data ->> 'event' = 'claim_decided' and data ->> 'status' = 'approved' and (data ->> 'xp')::int = 150
    and not data ? 'staff_comment' and not data ? 'decided_by'),
  '4) the bell gets status and xp, not the staff comment or who decided');
select pg_temp.check(not exists (select 1 from public.telegram_social_notifications where user_id = pg_temp.u(2)
    and data ->> 'event' = 'claim_decided' and (data ? 'staff_comment' or data ? 'decided_by'))
  and not exists (select 1 from public.push_notifications where user_id = pg_temp.u(2)
    and data ->> 'event' = 'claim_decided' and (data ? 'staff_comment' or data ? 'decided_by')),
  '4) …nor Telegram, nor push');

-- Battle: at most one a day.
insert into public.xp_events (user_id, kind, payload)
values (pg_temp.u(2), 'battle_region_place', '{"region": "naryn", "place": 2}'),
       (pg_temp.u(2), 'battle_season_ending', '{"region": "naryn", "days_left": 3, "points_needed": 300}');
select public.xp_events_deliver(100);
select pg_temp.check((select count(*) from public.social_notifications
    where recipient_id = pg_temp.u(2) and kind = 'xp' and data ->> 'event' like 'battle\_%') = 1
  and (select count(*) from public.xp_events where user_id = pg_temp.u(2) and kind like 'battle\_%'
       and delivery = 'skipped' and delivered_at is not null) = 1,
  '4) two battle events in a day: one delivered, the other skipped');
-- The league is not about the battle: it goes the same day.
insert into public.xp_events (user_id, kind, payload)
values (pg_temp.u(2), 'league_up', '{"from": "bronze", "to": "silver", "total": 300}');
select public.xp_events_deliver(100);
select pg_temp.check(exists (select 1 from public.social_notifications where recipient_id = pg_temp.u(2)
    and kind = 'xp' and data ->> 'event' = 'league_up' and data -> 'league' ->> 'ru' = 'Серебро'),
  '4) a new league is delivered on a day with a battle message');

-- «Батл и опыт» off: nothing anywhere.
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.set_xp_notify(false) = false, '4) the switch turns off');
select pg_temp.owner();
insert into public.xp_events (user_id, kind, payload)
values (pg_temp.u(2), 'achievement_unlocked', '{"code": "tours_5", "bonus": 100}');
select public.xp_events_deliver(100);
select pg_temp.check(not exists (select 1 from public.social_notifications where recipient_id = pg_temp.u(2)
    and data ->> 'code' = 'tours_5')
  and not exists (select 1 from public.telegram_social_notifications where user_id = pg_temp.u(2)
    and data ->> 'code' = 'tours_5')
  and not exists (select 1 from public.push_notifications where user_id = pg_temp.u(2)
    and data ->> 'code' = 'tours_5')
  and (select delivery from public.xp_events where user_id = pg_temp.u(2) and payload ->> 'code' = 'tours_5') = 'skipped',
  '4) switched off: not delivered, marked skipped');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.set_xp_notify(true), '4) the switch turns on again');
select pg_temp.owner();

-- Telegram: «Друзья и поездки в Telegram» off — the bell only.
update public.telegram_accounts set notify_social = false where user_id = pg_temp.u(2);
insert into public.xp_events (user_id, kind, payload)
values (pg_temp.u(2), 'achievement_unlocked', '{"code": "alt_3000", "bonus": 50}');
select public.xp_events_deliver(100);
select pg_temp.check(exists (select 1 from public.social_notifications where recipient_id = pg_temp.u(2)
    and data ->> 'code' = 'alt_3000')
  and not exists (select 1 from public.telegram_social_notifications where user_id = pg_temp.u(2)
    and data ->> 'code' = 'alt_3000'),
  '4) Telegram follows the bot settings (/stop)');

-- The battle flag off for the recipient: skipped.
update public.site_flags set audience = 'staff' where key = 'battle';
insert into public.xp_events (user_id, kind, payload)
values (pg_temp.u(2), 'achievement_unlocked', '{"code": "alt_4000", "bonus": 150}');
select public.xp_events_deliver(100);
select pg_temp.check(not exists (select 1 from public.social_notifications where data ->> 'code' = 'alt_4000')
  and (select delivery from public.xp_events where payload ->> 'code' = 'alt_4000') = 'skipped',
  '4) the flag does not let the recipient in: skipped');
update public.site_flags set audience = 'all' where key = 'battle';

-- A failing delivery: the error goes to app_errors, the event waits for another try.
insert into public.xp_events (user_id, kind, payload)
values (pg_temp.u(2), 'achievement_unlocked', '{"code": "reviewer", "bonus": 75}');
alter table public.social_notifications add constraint xpi_test_fail check (data ->> 'code' <> 'reviewer') not valid;
select public.xp_events_deliver(100);
select pg_temp.check((select delivered_at is null and delivery_attempts = 1 and delivery_error is not null
    from public.xp_events where payload ->> 'code' = 'reviewer')
  and exists (select 1 from public.app_errors where source = 'db' and fingerprint = 'xp_events_deliver'),
  '4) an error: in app_errors, the event stays undelivered with the attempt counted');
select public.xp_events_deliver(100) from generate_series(1, 4);
select pg_temp.check((select delivery = 'failed' and delivered_at is not null and delivery_attempts = 5
    from public.xp_events where payload ->> 'code' = 'reviewer'),
  '4) after five attempts it is failed');
alter table public.social_notifications drop constraint xpi_test_fail;

-- The queue for /admin/health: admins only.
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.error_of($$select public.admin_xp_events_health()$$) is not null,
  '4) a traveller does not see the queue');
select pg_temp.act_as(pg_temp.u(7));
select pg_temp.check(pg_temp.error_of($$select public.admin_xp_events_health()$$) is not null,
  '4) a moderator does not see it either');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check((select (h ->> 'failed_24h')::int >= 1 and (h ->> 'skipped_24h')::int >= 1
    and (h ->> 'delivered_24h')::int >= 1 and h ? 'pending' and h ? 'oldest_pending_sec'
    and h ->> 'last_error' is not null
    from (select public.admin_xp_events_health() as h) x),
  '4) the admin sees pending, delivered, skipped, failed and the last error');
select pg_temp.owner();

-- ====================================================================
-- 5) The achievement page /u/<nick>/a/<code> (Review Focus 3)
-- ====================================================================
select public.xp_unlock_achievement(pg_temp.u(1), 'first_tour');
select pg_temp.anon();
select pg_temp.check((select p ->> 'code' = 'first_tour' and p ->> 'username' = 'xpi_user_1'
    and p ->> 'name' = 'Первый шаг' and p ->> 'share_text' is not null and p ? 'league'
    and not p ? 'total' and not p ? 'user_id'
    from (select public.get_achievement_page('xpi_user_1', 'first_tour', 'ru') as p) x),
  '5) open to everyone and unlocked: the guest sees the page');
select pg_temp.check((select public.get_achievement_page('xpi_user_1', 'first_tour', 'en') ->> 'name') = 'First step',
  '5) in the visitor''s language');
select pg_temp.check(public.get_achievement_page('xpi_user_1', 'tours_20', 'ru') is null,
  '5) not unlocked: null');
select pg_temp.check(public.get_achievement_page('xpi_user_1', 'no_such_code', 'ru') is null
  and public.get_achievement_page('xpi_user_404', 'first_tour', 'ru') is null,
  '5) an unknown code or nick: null');
select pg_temp.owner();
insert into public.profile_privacy (user_id, achievements) values (pg_temp.u(1), 'friends')
on conflict (user_id) do update set achievements = 'friends';
insert into public.friendships (user_low, user_high, status, requested_by, accepted_at)
values (least(pg_temp.u(1), pg_temp.u(2)), greatest(pg_temp.u(1), pg_temp.u(2)), 'accepted', pg_temp.u(1), now());
select pg_temp.anon();
select pg_temp.check(public.get_achievement_page('xpi_user_1', 'first_tour', 'ru') is null,
  '5) the section for friends: the guest gets null');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(public.get_achievement_page('xpi_user_1', 'first_tour', 'ru') is null,
  '5) …a friend too: the page needs the section open to everyone');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.get_achievement_page('xpi_user_1', 'first_tour', 'ru') is null,
  '5) …and the owner: the page is the public one');
select pg_temp.owner();
update public.profile_privacy set achievements = 'only_me' where user_id = pg_temp.u(1);
select pg_temp.anon();
select pg_temp.check(public.get_achievement_page('xpi_user_1', 'first_tour', 'ru') is null,
  '5) «only me»: null');
select pg_temp.owner();
update public.profile_privacy set achievements = 'everyone' where user_id = pg_temp.u(1);
update public.xp_achievements set enabled = false where code = 'first_tour';
select pg_temp.anon();
select pg_temp.check(public.get_achievement_page('xpi_user_1', 'first_tour', 'ru') is null,
  '5) a switched-off achievement: null');
select pg_temp.owner();
update public.xp_achievements set enabled = true where code = 'first_tour';
insert into public.user_blocks (blocker_id, blocked_id) values (pg_temp.u(1), pg_temp.u(6));
select pg_temp.act_as(pg_temp.u(6));
select pg_temp.check(public.get_achievement_page('xpi_user_1', 'first_tour', 'ru') is null,
  '5) blocked by the owner: null');
select pg_temp.owner();
update public.site_flags set audience = 'off' where key = 'battle';
select pg_temp.anon();
select pg_temp.check(public.get_achievement_page('xpi_user_1', 'first_tour', 'ru') is null,
  '5) the battle flag off: null');
select pg_temp.owner();
update public.site_flags set audience = 'all' where key = 'battle';
update public.profiles set status = 'blocked' where id = pg_temp.u(1);
select pg_temp.anon();
select pg_temp.check(public.get_achievement_page('xpi_user_1', 'first_tour', 'ru') is null,
  '5) a blocked account: null');
select pg_temp.owner();

rollback;
