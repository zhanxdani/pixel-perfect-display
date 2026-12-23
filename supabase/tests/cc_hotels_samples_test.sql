-- Tests for the samples of «Отели» —
-- supabase/migrations/20261224110000_cc_hotels_samples.sql (docs/hotels.md, «Примеры»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_hotels_samples_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».
begin;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if _ok is distinct from true then
    raise exception 'FAIL: %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.eq(_got anyelement, _want anyelement, _name text) returns void language plpgsql as $$
begin
  if _got is distinct from _want then
    raise exception 'FAIL: % — got «%», expected «%»', _name, _got, _want;
  end if;
  raise notice 'PASS %', _name;
end $$;

create function pg_temp.check_error(_sql text, _code text, _name text) returns void language plpgsql as $$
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

create function pg_temp.act_as(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', _uid::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
end $$;
create function pg_temp.owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- …1 the team, …2 a guest.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7f000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'hs-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now() from generate_series(1, 2) n;
update public.profiles set is_admin = true where id = pg_temp.u(1);

update public.battle_regions set region_id = null;
insert into public.regions (id, name_ru, name_en, slug)
select ('7f100000-0000-4000-8000-00000000000' || n)::uuid, name, name, 'hs-' || n
from (values (1, 'Нарын (пример)'), (2, 'Иссык-Куль (пример)'), (3, 'Джалал-Абад (пример)'), (4, 'Чуй (пример)')) v (n, name);
insert into public.locations (region_id, name_ru, name_en, slug)
values ('7f100000-0000-4000-8000-000000000001', 'Сон-Куль', 'Son-Kul', 'hs-son-kul');

-- 1) A site whose regions are not tied to the oblasts: nothing, not even the owner.
\ir ../migrations/20261224110000_cc_hotels_samples.sql
select pg_temp.eq((select count(*)::integer from public.hotels where is_sample), 0, '1) no regions — no samples');
select pg_temp.eq((select count(*)::integer from public.hotel_hosts where name = 'Примеры Tourricon'), 0, '1) … and no owner of them');

-- 2) The regions are there.
update public.battle_regions b set region_id = v.id::uuid
from (values ('naryn', '7f100000-0000-4000-8000-000000000001'), ('issyk_kul', '7f100000-0000-4000-8000-000000000002'),
  ('jalal_abad', '7f100000-0000-4000-8000-000000000003'), ('chui', '7f100000-0000-4000-8000-000000000004')) v (code, id)
where b.code = v.code;
\ir ../migrations/20261224110000_cc_hotels_samples.sql
select pg_temp.eq((select array_agg(h.kind order by h.kind) from public.hotels h where h.is_sample),
  (select array_agg(k order by k) from unnest(public._hotel_kinds()) k), '2) one sample of every kind');
select pg_temp.eq((select row(count(*), bool_and(s.user_id is null), bool_and(s.whatsapp is null), bool_and(s.is_active))::text
  from public.hotel_hosts s where s.name = 'Примеры Tourricon'), '(1,t,t,t)', '2) one owner: no account, no number');
select pg_temp.check(not exists (select 1 from public.hotels h where h.is_sample
  and (h.description not like 'Пример.%' or h.description_en not like 'Sample.%' or h.description_ky not like 'Мисал.%'
    or h.title_en is null or h.title_ky is null or h.status <> 'published' or not h.is_active or h.sort_order < 1000
    or h.rules is not null or h.address is not null or h.lat is not null or h.whatsapp is not null)), '2) each says it is a sample, in three languages, without an address');
select pg_temp.check(not exists (select 1 from public.hotels h where h.is_sample
  and not exists (select 1 from public.hotel_units u where u.hotel_id = h.id)), '2) each has places');
select pg_temp.check(not exists (select 1 from public.hotel_units u join public.hotels h on h.id = u.hotel_id
  where h.is_sample and (u.title_en is null or u.title_ky is null)), '2) … named in three languages');
select pg_temp.check(exists (select 1 from public.hotel_units u join public.hotels h on h.id = u.hotel_id
  where h.is_sample and h.kind = 'campsite' and u.kind = 'pitch'), '2) the campsite has places for tents');
select pg_temp.check(not exists (select 1 from public.hotel_reviews v join public.hotels h on h.id = v.hotel_id where h.is_sample), '2) no reviews made up');
select pg_temp.eq((select l.slug from public.hotels h join public.locations l on l.id = h.location_id where h.is_sample and h.kind = 'yurts'),
  'hs-son-kul', '2) the place of the site''s list, when it is there');

-- The photos are files of the site.
\set files `ls public/demo/homes | tr '\n' ' '`
select pg_temp.eq((select string_agg(distinct p, ', ') from (
    select unnest(h.photos) as p from public.hotels h where h.is_sample
    union all select unnest(u.photos) from public.hotel_units u join public.hotels h on h.id = u.hotel_id where h.is_sample) x
  where p not like '/demo/homes/%' or not (replace(p, '/demo/homes/', '') = any (string_to_array(:'files', ' ')))), null, '2) every photo is there');
select pg_temp.check((select bool_and(cardinality(h.photos) >= 2) from public.hotels h where h.is_sample), '2) two photos or more');

-- 3) Once more: nothing new; one removed by the team comes back only then.
\ir ../migrations/20261224110000_cc_hotels_samples.sql
select pg_temp.eq((select count(*)::text || ' ' || (select count(*) from public.hotel_units u join public.hotels h on h.id = u.hotel_id where h.is_sample)
  || ' ' || (select count(*) from public.hotel_hosts where name = 'Примеры Tourricon') from public.hotels where is_sample),
  '8 15 1', '3) a second run adds nothing');

-- 4) What people see.
update public.site_flags set audience = 'all', percent = null, langs = null where key = 'hotels';
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.eq((public.get_hotels(p_lang => 'en', p_limit => 60) ->> 'total')::integer, 8, '4) a guest sees them');
select pg_temp.check((select bool_and((i ->> 'is_sample')::boolean) from jsonb_array_elements(public.get_hotels(p_limit => 60) -> 'items') i), '4) … marked');
select pg_temp.owner();
create temp table pitch as select u.id from public.hotel_units u join public.hotels h on h.id = u.hotel_id
  where h.is_sample and h.kind = 'campsite' and u.kind = 'pitch' order by u.sort_order limit 1;
grant select on pitch to authenticated;
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error($$select public.submit_hotel_request((select id from pitch), current_date + 2, current_date + 3, 1, 2, 400, 'Гость', '0555111002', null, 'ru')$$,
  'hotels_sample', '4) no requests to a sample');

select pg_temp.eq((select row(i ->> 'place', i ->> 'region')::text from jsonb_array_elements(public.get_hotels(p_lang => 'en', p_limit => 60) -> 'items') i
  where i ->> 'kind' = 'yurts'), '(Son-Kul,"Нарын (пример)")', '4) a place of the site''s list is named in the language of the page');
select pg_temp.eq(public.get_hotel('primer-yurty-son-kul', p_lang => 'ru') ->> 'place', 'Сон-Куль', '4) … and as the owner wrote it in Russian');
select pg_temp.eq(public.get_hotel('primer-otel-bishkek', p_lang => 'en') ->> 'place', 'Бишкек', '4) … and one that is not in the list, too');

-- 5) The team switches all of them off at once: their owner has no number, and none is asked for.
select pg_temp.act_as(pg_temp.u(1));
create function pg_temp.off(_over jsonb) returns text language sql as $$
  select format('select public.staff_save_hotel_host(%L)', (select jsonb_build_object('id', x ->> 'id', 'name', x ->> 'name', 'whatsapp', '',
    'region_id', x ->> 'region_id', 'is_active', false) || _over from jsonb_array_elements(public.staff_hotel_hosts()) x
    where x ->> 'name' = 'Примеры Tourricon')) $$;
select pg_temp.check_error(pg_temp.off('{"is_active": true}'), 'hotels_invalid_whatsapp', '5) an owner who takes guests has a number');
select pg_temp.check_error(pg_temp.off('{"id": null}'), 'hotels_invalid_whatsapp', '5) a new one, too');
do $$ begin execute pg_temp.off('{}'); end $$;
select pg_temp.eq((public.get_hotels(p_limit => 60) ->> 'total')::integer, 0, '5) the samples are off the site');
select pg_temp.owner();

rollback;
