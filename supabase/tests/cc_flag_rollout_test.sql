-- Tests for supabase/migrations/20261129221000_cc_flag_rollout.sql
-- (docs/flags.md): rollout flags of site_flags — audience, percent, languages.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_flag_rollout_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

-- The migration is not applied again here: 20261206100000_cc_xp_core.sql
-- set site_flags_key_check anew with more keys (scripts/sql-tests-guard.mjs,
-- health audit HA-0007). The checks run on the database as the migrations
-- left it.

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

-- …01 an admin, …02 a moderator, …03 a traveller.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7e100000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;

create function pg_temp.flag(_key text) returns jsonb language sql as $$
  select public.get_site_flags() -> _key $$;
create function pg_temp.logged(_key text) returns bigint language sql as $$
  select count(*) from public.admin_audit_log where action = 'site.flag' and new_value ->> 'key' = _key $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'fr-' || n || '@test.kg',
  jsonb_build_object('name', (array['Админ', 'Модератор', 'Айжан'])[n]), now()
from generate_series(1, 3) n;
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id = pg_temp.u(2);
update public.site_flags set is_on = true
where key in ('shop_rent', 'investors_link', 'shop', 'agents_credit');

-- 1) A guest reads the old switches as before and the six new flags, all off.
select pg_temp.act_as(null, 'anon');
select pg_temp.check(
  (select jsonb_object_agg(k, v) from jsonb_each(public.get_site_flags()) e(k, v)
   where jsonb_typeof(v) = 'boolean')
    = '{"shop_rent": true, "investors_link": true, "shop": true, "agents_credit": true}'::jsonb,
  '1) the four switches of old: true / false, as before');
select pg_temp.check(
  (select count(*) = 6 from jsonb_each(public.get_site_flags()) e(k, v)
   where k in ('weather_widget', 'web_push', 'organizer_analytics', 'participants_list',
     'reply_templates', 'review_diff')
     and v = '{"audience": "off", "percent": null, "langs": null}'::jsonb),
  '1) the six new flags: off for everyone');
select pg_temp.check(pg_temp.fails($q$ select 1 from public.site_flags $q$, '42501'), '1) the table stays closed');

-- 2) Only an administrator rolls a flag out.
select pg_temp.check(pg_temp.fails(
  $q$ select public.admin_set_site_flag_rollout('weather_widget', 'all', null, null) $q$, '42501'),
  '2) a guest cannot');
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.fails(
  $q$ select public.admin_set_site_flag_rollout('weather_widget', 'all', null, null) $q$, 'admin_only'),
  '2) a traveller cannot');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails(
  $q$ select public.admin_set_site_flag_rollout('weather_widget', 'staff', null, null) $q$, 'admin_only'),
  '2) a moderator cannot');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.flag('weather_widget') ->> 'audience' = 'off', '2) …and nothing changed');

-- 3) The administrator: staff, a share, languages, everyone, off.
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(public.admin_set_site_flag_rollout('weather_widget', 'staff', 40, null)
    = '{"audience": "staff", "percent": null, "langs": null}'::jsonb,
  '3) staff only; a percent outside «percent» is not kept');
select pg_temp.check(public.admin_set_site_flag_rollout('weather_widget', 'percent', 25, '{ky,ru,ru}')
    = '{"audience": "percent", "percent": 25, "langs": ["ky", "ru"]}'::jsonb,
  '3) a quarter of the visitors, Russian and Kyrgyz pages; the languages sorted, once each');
select pg_temp.check(public.admin_set_site_flag_rollout('weather_widget', 'percent', 0, '{}')
    = '{"audience": "percent", "percent": 0, "langs": null}'::jsonb,
  '3) 0 percent is allowed; no languages — every language');
select pg_temp.check(public.admin_set_site_flag_rollout('weather_widget', 'percent', 100, '{ru,en,ky}')
    = '{"audience": "percent", "percent": 100, "langs": null}'::jsonb,
  '3) 100 percent; all three languages — every language');
select pg_temp.check(public.admin_set_site_flag_rollout('web_push', 'all', null, '{en}')
    = '{"audience": "all", "percent": null, "langs": ["en"]}'::jsonb,
  '3) everyone, English pages only');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.flag('weather_widget') ->> 'percent' = '100'
    and pg_temp.flag('web_push') ->> 'audience' = 'all'
    and pg_temp.flag('review_diff') ->> 'audience' = 'off', '3) a guest reads what was set');
select pg_temp.owner();
select pg_temp.check((select updated_by from public.site_flags where key = 'web_push') = pg_temp.u(1),
  '3) who changed it is kept');

-- 4) Validation.
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.fails(
  $q$ select public.admin_set_site_flag_rollout('weather_widget', 'percent', 101, null) $q$, 'invalid_data'),
  '4) 101 percent is refused');
select pg_temp.check(pg_temp.fails(
  $q$ select public.admin_set_site_flag_rollout('weather_widget', 'percent', -1, null) $q$, 'invalid_data'),
  '4) -1 percent is refused');
select pg_temp.check(pg_temp.fails(
  $q$ select public.admin_set_site_flag_rollout('weather_widget', 'percent', null, null) $q$, 'invalid_data'),
  '4) «percent» without a number is refused');
select pg_temp.check(pg_temp.fails(
  $q$ select public.admin_set_site_flag_rollout('weather_widget', 'everyone', null, null) $q$, 'invalid_data'),
  '4) an unknown audience is refused');
select pg_temp.check(pg_temp.fails(
  $q$ select public.admin_set_site_flag_rollout('weather_widget', null, null, null) $q$, 'invalid_data'),
  '4) no audience is refused');
select pg_temp.check(pg_temp.fails(
  $q$ select public.admin_set_site_flag_rollout('weather_widget', 'all', null, '{de}') $q$, 'invalid_data'),
  '4) an unknown language is refused');
select pg_temp.check(pg_temp.fails(
  $q$ select public.admin_set_site_flag_rollout('weather_widget', 'all', null, array[null]::text[]) $q$, 'invalid_data'),
  '4) a null language is refused');
select pg_temp.check(pg_temp.fails(
  $q$ select public.admin_set_site_flag_rollout('shop', 'staff', null, null) $q$, 'invalid_data'),
  '4) the switches of old are not rolled out');
select pg_temp.check(pg_temp.fails(
  $q$ select public.admin_set_site_flag_rollout('nonsense', 'all', null, null) $q$, 'invalid_data'),
  '4) an unknown key is refused');
select pg_temp.check(pg_temp.fails(
  $q$ select public.admin_set_site_flag_rollout(null, 'all', null, null) $q$, 'invalid_data'),
  '4) no key is refused');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.flag('weather_widget') ->> 'percent' = '100', '4) …nothing changed');

-- 5) The table holds the rules too.
select pg_temp.owner();
select pg_temp.check(pg_temp.fails(
  $q$ update public.site_flags set percent = 101 where key = 'review_diff' $q$, '23514'),
  '5) no percent above 100');
select pg_temp.check(pg_temp.fails(
  $q$ update public.site_flags set audience = 'percent', percent = null where key = 'review_diff' $q$, '23514'),
  '5) «percent» keeps its number');
select pg_temp.check(pg_temp.fails(
  $q$ update public.site_flags set langs = '{}' where key = 'review_diff' $q$, '23514'),
  '5) no empty list of languages');
select pg_temp.check(pg_temp.fails(
  $q$ update public.site_flags set audience = 'staff' where key = 'shop' $q$, '23514'),
  '5) a switch of old stays for everyone');
select pg_temp.check(pg_temp.fails(
  $q$ insert into public.site_flags (key) values ('nonsense') $q$, '23514'),
  '5) only the known keys');

-- 6) The log: a rollout change with the old and the new state; the old switches as before.
select pg_temp.check(pg_temp.logged('weather_widget') = 4 and pg_temp.logged('web_push') = 1,
  '6) every change of 3) is logged');
select pg_temp.check(
  (select count(*) = 1 from public.admin_audit_log
   where action = 'site.flag' and entity = 'site_flag' and admin_id = pg_temp.u(1)
     and old_value = '{"key": "web_push", "audience": "off", "percent": null, "langs": null}'
     and new_value = '{"key": "web_push", "audience": "all", "percent": null, "langs": ["en"]}'),
  '6) …with who, the old and the new state');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_set_site_flag_rollout('web_push', 'all', null, '{en}');
select pg_temp.owner();
select pg_temp.check(pg_temp.logged('web_push') = 1, '6) the same state again: nothing new to log');
select pg_temp.act_as(null, 'postgres');
update public.site_flags set audience = 'staff' where key = 'review_diff';
select pg_temp.check(pg_temp.logged('review_diff') = 0, '6) a change without a person is not logged');
select pg_temp.act_as(pg_temp.u(1));
select public.admin_set_site_flag('shop', false);
select pg_temp.owner();
select pg_temp.check(
  (select count(*) = 1 from public.admin_audit_log where action = 'site.flag'
     and old_value = '{"key": "shop", "on": true}' and new_value = '{"key": "shop", "on": false}'),
  '6) a switch of old logs as before');

-- 7) Rights.
select pg_temp.check(not has_function_privilege('anon',
    'public.admin_set_site_flag_rollout(text, text, integer, text[])', 'execute'),
  '7) guests cannot execute admin_set_site_flag_rollout');
select pg_temp.check(has_function_privilege('authenticated',
    'public.admin_set_site_flag_rollout(text, text, integer, text[])', 'execute'),
  '7) signed-in accounts reach it (and it checks for an admin)');
select pg_temp.check(has_function_privilege('anon', 'public.get_site_flags()', 'execute'),
  '7) guests execute get_site_flags');
select pg_temp.check(not has_function_privilege('authenticated', 'public._site_flags_log()', 'execute'),
  '7) nobody calls the log trigger');

-- 8) _flag_on: the one answer in the database to «is the flag on for this person» (HA-0073).
select pg_temp.owner();
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
values (pg_temp.u(4), 'fr-4@test.kg', '{"name": "Бывший модератор"}', now());
update public.profiles set is_moderator = true, status = 'blocked' where id = pg_temp.u(4);
create function pg_temp.on_for(_audience text) returns text language plpgsql as $$
begin
  update public.site_flags set audience = _audience, percent = case when _audience = 'percent' then 10 end where key = 'battle';
  return (select string_agg(case when public._flag_on('battle', case when n > 0 then pg_temp.u(n) end) then n::text else '-' end, '' order by n)
    from generate_series(0, 4) n);
end $$;
select pg_temp.check(pg_temp.on_for('off') = '-----', '8) off: for nobody');
select pg_temp.check(pg_temp.on_for('staff') = '-12--', '8) staff: an admin and a moderator; not a guest, a traveller or a blocked moderator');
select pg_temp.check(pg_temp.on_for('percent') = '01234' and pg_temp.on_for('all') = '01234',
  '8) a share or everyone: the database lets everybody in, the page keeps to the share');
select pg_temp.check(not public._flag_on('no_such_flag', pg_temp.u(1)), '8) an unknown key is off');
select pg_temp.check(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosrc ~ 'site_flags' and p.prosrc ~ 'audience')
    = array['_flag_on', 'admin_set_site_flag_rollout', 'get_site_flags', 'push_notifications_ping'],
  '8) nobody else reads the audience of a flag: a new check calls _flag_on (the ping asks whether anybody has it)');
select pg_temp.check(not has_function_privilege('authenticated', 'public._flag_on(text, uuid)', 'execute')
  and not has_function_privilege('anon', 'public._flag_on(text, uuid)', 'execute'), '8) _flag_on is for the functions only');

rollback;
