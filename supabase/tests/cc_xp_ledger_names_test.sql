-- Tests for the names in the staff's ledger — supabase/migrations/20261207141000_cc_xp_ledger_names.sql
-- (docs/xp.md, «Персонал»): staff_xp_ledger gives the person's and the
-- author's name (the profile's name, else the e-mail) next to the nick, so a
-- person without a nick is not «без ника» in «Журнал опыта».
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_xp_ledger_names_test.sql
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

create function pg_temp.act_as(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', _uid::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
end $$;

create function pg_temp.anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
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

-- …01 a traveller with a name and no nick, …02 a moderator with a name and no
-- nick, …03 a traveller with neither (only the e-mail), …04 an admin with a nick.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7f0000b0-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'xpn-' || n || '@test.kg', '{}'::jsonb, now() from generate_series(1, 4) n;
update public.profiles set name = 'Айгерим Путешественница', username = null where id = pg_temp.u(1);
update public.profiles set name = 'Модератор Бакыт', username = null, is_moderator = true where id = pg_temp.u(2);
update public.profiles set name = '', username = null where id = pg_temp.u(3);
update public.profiles set name = 'Админ', username = 'xpn_admin', is_admin = true where id = pg_temp.u(4);

select pg_temp.check(exists (select 1 from public.cc_migration_marks where name = '20261207141000_cc_xp_ledger_names'),
  '0) the migration left its mark');
select pg_temp.check(not has_function_privilege('anon',
      'public.staff_xp_ledger(uuid, text, uuid, timestamptz, timestamptz, bigint, integer)', 'execute')
    and has_function_privilege('authenticated',
      'public.staff_xp_ledger(uuid, text, uuid, timestamptz, timestamptz, bigint, integer)', 'execute'),
  '0) staff_xp_ledger: signed-in only, as before');

-- The moderator awards the traveller without a nick; the system awards the one with only an e-mail.
select pg_temp.act_as(pg_temp.u(2));
select public.staff_xp_adjust(pg_temp.u(1), 30, 'community_help', 'Помогла в чате');
reset role;
select public.xp_award(pg_temp.u(3), 50, 'booking', 'xpn-booking', 'tour_completed');

select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check(l.nick is null and l.name = 'Айгерим Путешественница'
    and l.actor_nick is null and l.actor_name = 'Модератор Бакыт',
  '1) a person and an author without a nick: their names')
from public.staff_xp_ledger(pg_temp.u(1)) l;
select pg_temp.check(l.name = 'xpn-3@test.kg' and l.actor_id is null and l.actor_name is null,
  '1) without a name — the e-mail; the system has no author')
from public.staff_xp_ledger(pg_temp.u(3)) l;
select pg_temp.check((select count(*) from public.staff_xp_ledger(p_actor => pg_temp.u(2))) = 1,
  '1) the filters work as before');

-- The «Опыт» block reads the same rows.
select pg_temp.check(s -> 'ledger' -> 0 ->> 'name' = 'Айгерим Путешественница'
    and s -> 'ledger' -> 0 ->> 'actor_name' = 'Модератор Бакыт',
  '2) staff_xp_user: the names in the last rows')
from (select public.staff_xp_user(pg_temp.u(1)) s) x;

-- Still the staff's only: a traveller and a guest get nothing.
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.error_of('select * from public.staff_xp_ledger()') = 'moderator_only',
  '3) a traveller cannot read the ledger, not even his own');
select pg_temp.anon();
select pg_temp.check(pg_temp.error_of('select * from public.staff_xp_ledger()') like 'permission denied%',
  '3) nor can a guest');

rollback;
