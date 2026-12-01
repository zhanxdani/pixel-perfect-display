-- Tests for the organizer's reply templates —
-- supabase/migrations/20261201180000_cc_reply_templates.sql (docs/booking-chat.md,
-- «Шаблоны ответов»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_reply_templates_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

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

-- True when _sql fails with the error code _code («code: text»).
create function pg_temp.fails(_sql text, _code text) returns boolean language plpgsql as $$
begin
  execute _sql;
  return false;
exception when others then
  return sqlerrm like _code || ':%' or sqlstate = _code;
end $$;

-- …01 and …02 organizers, …03 a traveller without an organizer profile.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('7e000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
create function pg_temp.o(_n integer) returns uuid language sql immutable as $$
  select ('7e200000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
-- Read as the owner while acting as someone else (the session user may set the role back).
create function pg_temp.count_of(_org integer) returns bigint language plpgsql as $$
declare
  _role text := current_setting('role');
  _n bigint;
begin
  perform set_config('role', 'postgres', true);
  select count(*) into _n from public.organizer_reply_templates where organizer_id = pg_temp.o(_org);
  perform set_config('role', _role, true);
  return _n;
end $$;
create function pg_temp.tid(_org integer, _title text) returns uuid language plpgsql as $$
declare
  _role text := current_setting('role');
  _id uuid;
begin
  perform set_config('role', 'postgres', true);
  select id into _id from public.organizer_reply_templates
  where organizer_id = pg_temp.o(_org) and title = _title;
  perform set_config('role', _role, true);
  return _id;
end $$;
create function pg_temp.tids(_org integer) returns uuid[] language plpgsql as $$
declare
  _role text := current_setting('role');
  _ids uuid[];
begin
  perform set_config('role', 'postgres', true);
  select array_agg(id order by position, created_at, id) into _ids
  from public.organizer_reply_templates where organizer_id = pg_temp.o(_org);
  perform set_config('role', _role, true);
  return _ids;
end $$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select pg_temp.u(n), 'templates-' || n || '@test.kg', jsonb_build_object('name', 'Человек ' || n), now()
from generate_series(1, 3) n;
insert into public.organizer_profiles (id, user_id, display_name, type) values
  (pg_temp.o(1), pg_temp.u(1), 'Ала-Арча Тур', 'company'),
  (pg_temp.o(2), pg_temp.u(2), 'Каракол Треккинг', 'individual');

-- ====================================================================
-- 0) Closed tables, functions for the signed-in only
-- ====================================================================
select pg_temp.check(
  not has_table_privilege('authenticated', 'public.organizer_reply_templates', 'select')
  and not has_table_privilege('anon', 'public.organizer_reply_templates', 'select')
  and not has_table_privilege('authenticated', 'public.organizer_reply_template_starts', 'select'),
  '0) the tables are closed to the API');
select pg_temp.check(
  not has_function_privilege('anon', 'public.my_reply_templates()', 'execute')
  and not has_function_privilege('anon', 'public.save_reply_template(uuid, text, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.delete_reply_template(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.reorder_reply_templates(uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.start_reply_templates(jsonb)', 'execute')
  and has_function_privilege('authenticated', 'public.save_reply_template(uuid, text, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public._reply_templates_org()', 'execute'),
  '0) guests cannot call the functions, the signed-in can, the helpers are closed');
select pg_temp.check(
  (select audience = 'off' from public.site_flags where key = 'reply_templates'),
  '0) the flag reply_templates is there and off');

-- ====================================================================
-- 1) The starter set: not in the database until the first change
-- ====================================================================
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(
  (select not (r ->> 'started')::boolean and jsonb_array_length(r -> 'templates') = 0
   from public.my_reply_templates() r),
  '1) a new organizer: nothing saved, not started');
select pg_temp.check(
  (select (r ->> 'started')::boolean and jsonb_array_length(r -> 'templates') = 2
      and r -> 'templates' -> 0 ->> 'title' = 'Что взять с собой'
      and r -> 'templates' -> 1 ->> 'lang' = 'en'
   from public.start_reply_templates(
     '[{"title": "  Что взять с собой ", "body": "Здравствуйте, {имя}!", "lang": "ru"},
       {"title": "What to bring", "body": "Hello, {name}!", "lang": "en"}]') r),
  '1) the first change saves the whole list, trimmed, in order');
select pg_temp.check(
  (select jsonb_array_length(r -> 'templates') = 2
   from public.start_reply_templates('[{"title": "Ещё", "body": "Ещё"}]') r),
  '1) a second start (another tab) changes nothing');
select pg_temp.check(pg_temp.fails($$select public.my_reply_templates()$$, 'organizer_required') = false,
  '1) my_reply_templates works for the organizer');

-- ====================================================================
-- 2) Save, check, delete, reorder
-- ====================================================================
select pg_temp.check(
  (select r ->> 'title' = 'Оплата' and (r ->> 'position')::int = 3 and r ->> 'lang' = 'ru'
   from public.save_reply_template(null, 'Оплата', 'Предоплата 30%', null) r),
  '2) a new template goes to the end, Russian by default');
select pg_temp.check(pg_temp.fails(
  $$select public.save_reply_template(null, repeat('я', 61), 'текст', 'ru')$$, 'reply_template_invalid_title'),
  '2) a title over 60 characters is refused');
select pg_temp.check(pg_temp.fails(
  $$select public.save_reply_template(null, '   ', 'текст', 'ru')$$, 'reply_template_invalid_title'),
  '2) an empty title is refused');
select pg_temp.check(pg_temp.fails(
  $$select public.save_reply_template(null, 'Текст', repeat('я', 2001), 'ru')$$, 'reply_template_invalid_body'),
  '2) a text over 2000 characters is refused');
select pg_temp.check(pg_temp.fails(
  $$select public.save_reply_template(null, 'Текст', 'текст', 'de')$$, 'invalid_language'),
  '2) an unknown language is refused');
select pg_temp.check(
  (select r ->> 'body' = 'Предоплата 50%' and r ->> 'lang' = 'ky'
   from public.save_reply_template(
     pg_temp.tid(1, 'Оплата'),
     'Оплата', 'Предоплата 50%', 'ky') r),
  '2) a template is changed in place');
select public.reorder_reply_templates(array(select x from unnest(pg_temp.tids(1)) with ordinality u (x, n)
  order by n desc));
select pg_temp.check(
  (select r -> 'templates' -> 0 ->> 'title' = 'Оплата' and r -> 'templates' -> 2 ->> 'title' = 'Что взять с собой'
   from public.my_reply_templates() r),
  '2) the new order is kept');
select pg_temp.check(pg_temp.fails(
  $$select public.reorder_reply_templates((pg_temp.tids(1))[1:2])$$,
  'reply_template_invalid_order'),
  '2) an order without every template is refused');
select public.delete_reply_template(pg_temp.tid(1, 'What to bring'));
select pg_temp.check(
  (select (r ->> 'started')::boolean and jsonb_array_length(r -> 'templates') = 2 from public.my_reply_templates() r),
  '2) a deleted template is gone; the list stays started');

-- ====================================================================
-- 3) Not more than 30
-- ====================================================================
select public.save_reply_template(null, 'Шаблон ' || n, 'Текст ' || n, 'ru') from generate_series(1, 28) n;
select pg_temp.check(pg_temp.count_of(1) = 30, '3) 30 templates are allowed');
select pg_temp.check(pg_temp.fails(
  $$select public.save_reply_template(null, 'Тридцать первый', 'текст', 'ru')$$, 'reply_template_limit'),
  '3) the 31st is refused');
select pg_temp.check(pg_temp.count_of(1) = 30, '3) …and not saved');
select pg_temp.check(
  (select r ->> 'title' = 'Шаблон 1 (новое)'
   from public.save_reply_template(
     pg_temp.tid(1, 'Шаблон 1'),
     'Шаблон 1 (новое)', 'Текст', 'ru') r),
  '3) at the limit a template can still be changed');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails(
  $$select public.start_reply_templates((select jsonb_agg(jsonb_build_object('title', 'Т' || n, 'body', 'Т'))
                                         from generate_series(1, 31) n))$$, 'reply_template_limit'),
  '3) a starter list of 31 is refused');
select pg_temp.check(
  (select not (r ->> 'started')::boolean from public.my_reply_templates() r),
  '3) …and the list is not started');

-- ====================================================================
-- 4) Another organizer's templates are out of reach
-- ====================================================================
select pg_temp.check(
  (select jsonb_array_length(r -> 'templates') = 0 from public.my_reply_templates() r),
  '4) the second organizer does not see the first one''s templates');
select pg_temp.owner();
create temp table foreign_id as select (pg_temp.tids(1))[1] as id;
grant select on foreign_id to authenticated;
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(pg_temp.fails(
  $$select public.save_reply_template((select id from foreign_id), 'Чужой', 'Чужой', 'ru')$$,
  'reply_template_not_found'),
  '4) a foreign template cannot be changed');
select pg_temp.check(pg_temp.fails(
  $$select public.delete_reply_template((select id from foreign_id))$$, 'reply_template_not_found'),
  '4) a foreign template cannot be deleted');
select pg_temp.check(pg_temp.fails(
  $$select public.reorder_reply_templates(array(select id from foreign_id))$$, 'reply_template_invalid_order')
  and pg_temp.fails($$select public.reorder_reply_templates(array[]::uuid[])$$, 'reply_template_invalid_order') = false,
  '4) a foreign template cannot be reordered');
select pg_temp.check(pg_temp.fails(
  $$select count(*) from public.organizer_reply_templates$$, '42501'),
  '4) the table cannot be read directly');
select pg_temp.owner();
select pg_temp.check(
  (select title <> 'Чужой' from public.organizer_reply_templates where id = (select id from foreign_id)),
  '4) the foreign template is unchanged');

-- ====================================================================
-- 5) Not an organizer, a blocked one, a guest
-- ====================================================================
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(pg_temp.fails($$select public.my_reply_templates()$$, 'organizer_required'),
  '5) a traveller without an organizer profile has no templates');
select pg_temp.check(pg_temp.fails(
  $$select public.save_reply_template(null, 'Т', 'Т', 'ru')$$, 'organizer_required'),
  '5) …and cannot save one');
select pg_temp.owner();
update public.profiles set status = 'blocked' where id = pg_temp.u(1);
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check(pg_temp.fails($$select public.my_reply_templates()$$, '42501'),
  '5) a blocked organizer reads nothing');
select pg_temp.act_as(null, 'anon');
select pg_temp.check(pg_temp.fails($$select public.my_reply_templates()$$, '42501'),
  '5) a guest cannot call the functions');

-- ====================================================================
-- 6) The organizer's profile goes — the templates go with it
-- ====================================================================
select pg_temp.owner();
delete from public.organizer_profiles where id = pg_temp.o(1);
select pg_temp.check(pg_temp.count_of(1) = 0
    and not exists (select 1 from public.organizer_reply_template_starts where organizer_id = pg_temp.o(1)),
  '6) the templates and the mark go with the organizer profile');

rollback;
