-- Tests for the end of «Дом кочевника» and the place kept for «Отели»:
-- supabase/migrations/20261222130000_cc_hotels_replace_homes.sql
-- (docs/hotels-plan.md, О1).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_hotels_replace_homes_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

create function pg_temp.act_as(_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', coalesce(_uid::text, ''), true);
  perform set_config('request.jwt.claims',
    case when _uid is null then '' else json_build_object('sub', _uid, 'role', 'authenticated')::text end, true);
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

-- What is left of the section in the database: names, bodies, rules.
create function pg_temp.left_of_homes() returns text language sql as $$
  select string_agg(x.what, ', ' order by x.what) from (
    select 'table ' || c.relname as what from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm') and c.relname like '%nomad%'
    union all
    select 'function ' || p.proname from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname <> 'apply_category_order' -- knows the old name of the category
      and (p.proname ~ 'nomad|home_media|home_request|home_review|home_host|host_home|host_.*_home|staff_.*home|_homes_'
        or p.prosrc ~ 'nomad_home|nomad-home|Дом кочевника')
    union all
    select 'trigger ' || t.tgname from pg_trigger t
    where not t.tgisinternal and t.tgname ~ 'forget_homes|not_home|nomad'
    union all
    select 'policy ' || p.policyname from pg_policies p
    where concat(p.policyname, p.qual, p.with_check) ~ 'nomad|home_media'
    union all
    select 'constraint ' || c.conname from pg_constraint c
    where pg_get_constraintdef(c.oid) ~ 'nomad_homes|''home_'
    union all
    select 'flag ' || f.key from public.site_flags f where f.key like '%nomad%') x
$$;

-- ---------- 1) nothing is left of the section ----------
select pg_temp.check(pg_temp.left_of_homes() is null,
  '1) no table, function, trigger, policy, constraint or flag of the homes' || coalesce(' — left: ' || pg_temp.left_of_homes(), ''));
select pg_temp.check(
  to_regprocedure('public.get_home_feed(text)') is not null
    and to_regprocedure('public.get_home_page(text)') is not null
    and to_regprocedure('public.home_social_strip(text)') is not null
    and to_regprocedure('public.get_shop_home(text)') is not null
    and to_regclass('public.home_hero_settings') is not null,
  '1) the home page''s own functions and tables stay');

-- ---------- 2) the category: «Отели», hidden, no tour goes there ----------
select pg_temp.check(
  (select name_ru = 'Отели' and name_en = 'Hotels' and names ->> 'ky' = 'Мейманканалар'
     and not is_active and sort_order = 110
     and synonyms @> array['Юрта', 'Гостевой дом', 'Ночлег']
     and not ('Дом кочевника' = any (synonyms))
   from public.categories where slug = 'type-hotels')
    and not exists (select 1 from public.categories where slug = 'type-nomad-home'),
  '2) the kind «Дом кочевника» became «Отели»: hidden, in the same place, with its search words');

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('00000000-0000-4000-8000-0000000c0a01', 'org-hotels@test.kg', '{"name": "Организатор"}', now()),
  ('00000000-0000-4000-8000-0000000c0b01', 'free-hotels@test.kg', '{"name": "Айжан"}', now()),
  ('00000000-0000-4000-8000-0000000c0b02', 'open-hotels@test.kg', '{"name": "Бакыт"}', now());
insert into public.organizer_profiles (id, user_id, display_name, type, phone)
values ('00000000-0000-4000-8000-0000000c0c01', '00000000-0000-4000-8000-0000000c0a01',
  'Отели Трек', 'company', '+996 555 000 445');
insert into public.tours (id, organizer_id, slug, title, price_kgs, duration_hours, format, status,
  published_at, max_participants)
values ('00000000-0000-4000-8000-0000000c0d01', '00000000-0000-4000-8000-0000000c0c01',
  'hotels-test', 'Поход к Ала-Кулю', 5000, 48, 'group', 'published', now(), 10);
select pg_temp.check_error(
  $$insert into public.tour_categories (tour_id, category_id)
    select '00000000-0000-4000-8000-0000000c0d01', id from public.categories where slug = 'type-hotels'$$,
  'category_is_hotels', '2) a tour cannot be put into «Отели»');
insert into public.tour_categories (tour_id, category_id)
select '00000000-0000-4000-8000-0000000c0d01', id from public.categories where slug = 'type-air';
select pg_temp.check(true, '2) any other kind still takes a tour');

-- The order knows «Отели» and «Вокруг света» by their names of today.
savepoint before_order;
create temp table places as select * from public.apply_category_order();
select pg_temp.check(
  (select category from places where pos = 11) = 'Отели'
    and (select category from places where pos = 13) = 'Вокруг света',
  '2) apply_category_order() finds «Отели» and «Вокруг света»');
rollback to savepoint before_order;

-- ---------- 3) the flag and the kinds of messages ----------
select pg_temp.check(
  (select audience = 'off' and not is_on from public.site_flags where key = 'hotels'),
  '3) the flag «hotels» is there, off');
select pg_temp.check_error(
  $$insert into public.site_flags (key, is_on, audience) values ('nomad_homes', false, 'off')$$,
  'site_flags_key_check', '3) the old flag cannot come back');
select pg_temp.check(
  (select count(*) from public.site_flags where key in ('shop_rent', 'investors_link', 'shop', 'agents_credit',
    'weather_widget', 'web_push', 'organizer_analytics', 'participants_list', 'reply_templates', 'review_diff',
    'battle', 'xp_claims', 'league_discounts', 'battle_nav', 'hike_guides', 'hotels')) = 16,
  '3) every other flag is where it was');
select pg_temp.check(
  (select pg_get_constraintdef(oid) !~ '''home_'
     and (select bool_and(pg_get_constraintdef(oid) ~ ('''' || k || ''''))
          from unnest(array['shop_request_new', 'shop_request_status', 'shop_application_result',
            'shop_item_reviewed', 'shop_review_new', 'shop_application_new', 'shop_item_purge_soon',
            'shop_deleted', 'shop_purge_soon']) k)
   from pg_constraint where conname = 'telegram_shop_notifications_kind_check'),
  '3) the shop''s queue keeps its nine kinds and none of the homes''');

-- ---------- 4) deleting an account ----------
insert into public.bookings (id, tour_id, tourist_id, participants_count, desired_date, contact_name, contact_phone, status)
values ('00000000-0000-4000-8000-0000000c0e01', '00000000-0000-4000-8000-0000000c0d01',
  '00000000-0000-4000-8000-0000000c0b02', 1, current_date + 10, 'Бакыт', '+996 555 111 223', 'new');
select pg_temp.act_as('00000000-0000-4000-8000-0000000c0b01');
select public.delete_own_account();
select pg_temp.act_as_system();
select pg_temp.check(
  not exists (select 1 from auth.users where id = '00000000-0000-4000-8000-0000000c0b01'),
  '4) a person without requests deletes the account');
select pg_temp.act_as('00000000-0000-4000-8000-0000000c0b02');
select pg_temp.check_error($$select public.delete_own_account()$$,
  'tourist_open_bookings', '4) an open request for a tour still blocks it');
select pg_temp.act_as('00000000-0000-4000-8000-0000000c0a01');
select pg_temp.check_error($$select public.delete_own_account()$$,
  'organizer_open_bookings', '4) …and the organizer who has not answered it');
select pg_temp.act_as_system();
select pg_temp.check(
  not has_function_privilege('anon', 'public.delete_own_account()', 'execute')
    and has_function_privilege('authenticated', 'public.delete_own_account()', 'execute'),
  '4) guests cannot call it');

-- ---------- 5) again: nothing changes ----------
update public.site_flags set audience = 'staff' where key = 'hotels';
update public.categories set is_active = true where slug = 'type-hotels';
create temp table was as
  select (select jsonb_agg(to_jsonb(c) order by c.id) from public.categories c) as categories,
    (select jsonb_agg(to_jsonb(f) order by f.key) from public.site_flags f) as flags;
\ir ../migrations/20261222130000_cc_hotels_replace_homes.sql
\ir ../migrations/20261222130000_cc_hotels_replace_homes.sql
select pg_temp.check(
  (select w.categories = (select jsonb_agg(to_jsonb(c) order by c.id) from public.categories c)
     and w.flags = (select jsonb_agg(to_jsonb(f) order by f.key) from public.site_flags f) from was w),
  '5) applied again it keeps the section open if it was opened, and changes nothing else');
select pg_temp.check(pg_temp.left_of_homes() is null, '5) and nothing of the homes is back');

-- ---------- 6) a section people have used is not removed ----------
-- The migration's first statement stops it while there is anything but the
-- samples: an application of a host, a request of a guest, a home, a message to
-- send, a photo (read from the file, psql runs in the project's root).
\set stop_if_used `sed -n '/^do \$\$$/,/^\$\$;$/p;/^\$\$;$/q' supabase/migrations/20261222130000_cc_hotels_replace_homes.sql`
create table public.nomad_home_requests (id integer);
create table public.nomad_home_applications (id integer);
create table public.nomad_homes (id integer, is_sample boolean not null);
insert into public.nomad_homes values (1, true);
:stop_if_used
select pg_temp.check(true, '6) empty tables and the samples do not stop it');
insert into public.nomad_home_requests values (1);
select pg_temp.check_error(:'stop_if_used', 'homes_in_use', '6) a guest''s request does');
delete from public.nomad_home_requests;
insert into public.nomad_home_applications values (1);
select pg_temp.check_error(:'stop_if_used', 'homes_in_use', '6) a host''s application does too');
delete from public.nomad_home_applications;
insert into public.nomad_homes values (2, false);
select pg_temp.check_error(:'stop_if_used', 'homes_in_use', '6) and a home that is not a sample');
delete from public.nomad_homes where not is_sample;
alter table public.telegram_shop_notifications drop constraint telegram_shop_notifications_kind_check;
insert into public.telegram_shop_notifications (dedupe_key, kind, chat_id) values ('hotels-test', 'home_request_new', 1);
select pg_temp.check_error(:'stop_if_used', 'homes_in_use', '6) and a message in the bot''s queue');
delete from public.telegram_shop_notifications where kind = 'home_request_new';
insert into storage.objects (bucket_id, name) values ('nomad-homes', '00000000-0000-4000-8000-0000000c0a01/a.webp');
select pg_temp.check_error(:'stop_if_used', 'homes_in_use', '6) and a photo in the storage');

rollback;
