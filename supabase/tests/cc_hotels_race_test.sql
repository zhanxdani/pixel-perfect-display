-- «Отели»: two sessions at once (docs/hotels-plan.md, О2). The last place is
-- accepted twice, accepted and closed, accepted while the host makes it fewer:
-- the second session waits for the first and then sees what it did.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_hotels_race_test.sql
--
-- Needs rows that both sessions see, so unlike the other tests it commits its
-- own and deletes them at the end (and at the start, if a run was cut short).
-- Never on production. The second session is dblink, in this same database.

create extension if not exists dblink with schema public;

create or replace function pg_temp.clean() returns void language sql as $$
  delete from public.hotel_requests where hotel_id = '7d000000-0000-4000-8000-000000000001';
  delete from public.hotels where id = '7d000000-0000-4000-8000-000000000001';
  delete from public.hotel_hosts where id = '7d000000-0000-4000-8000-000000000001';
  delete from auth.users where id = '7d000000-0000-4000-8000-000000000003';
  delete from public.regions where id = '7d000000-0000-4000-8000-000000000001';
  update public.site_flags set audience = 'off' where key = 'hotels';
$$;
select pg_temp.clean();

update public.site_flags set audience = 'all' where key = 'hotels';

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
values ('7d000000-0000-4000-8000-000000000003', 'ho-race@test.kg', '{"name": "Владелец"}', now());
insert into public.regions (id, name_ru, name_en, slug, names)
values ('7d000000-0000-4000-8000-000000000001', 'Гонка (тест)', 'Race (test)', 'ho-race', '{}');
insert into public.hotel_hosts (id, user_id, name, whatsapp)
values ('7d000000-0000-4000-8000-000000000001', '7d000000-0000-4000-8000-000000000003', 'Владелец', '996555000333');
insert into public.hotels (id, host_id, slug, kind, title, region_id, status, is_active)
values ('7d000000-0000-4000-8000-000000000001', '7d000000-0000-4000-8000-000000000001', 'ho-race', 'hotel', 'Гонка',
  '7d000000-0000-4000-8000-000000000001', 'published', true);
insert into public.hotel_units (id, hotel_id, kind, title, quantity, max_guests, price)
values ('7d000000-0000-4000-8000-000000000001', '7d000000-0000-4000-8000-000000000001', 'room', 'Номер', 1, 2, 1000);
insert into public.hotel_requests (id, hotel_id, unit_id, hotel_title, unit_title, price_basis, meals, check_in, check_out,
  nights, quantity, guests, name, phone, night_prices, total)
select ('7d000000-0000-4000-8000-00000000000' || n)::uuid, '7d000000-0000-4000-8000-000000000001', '7d000000-0000-4000-8000-000000000001',
  'Гонка', 'Номер', 'unit', 'none', public._hotel_today() + 10, public._hotel_today() + 11, 1, 1, 1, 'Гость', '0555000111', array[1000], 1000
from generate_series(1, 2) n;

-- Accepts the first request here and, before this transaction ends, starts _sql in
-- the second session; returns what that session got.
create or replace procedure pg_temp.race(_sql text, _code text, _name text) language plpgsql as $$
declare
  _claims text := '{"sub": "7d000000-0000-4000-8000-000000000003", "role": "authenticated"}';
  _got text := 'no error';
  _waits boolean := false;
begin
  update public.hotel_requests set status = 'new' where hotel_id = '7d000000-0000-4000-8000-000000000001';
  commit;
  perform dblink_connect('second', format('dbname=%s port=%s host=%s user=%s password=postgres', current_database(),
    current_setting('port'), coalesce(host(inet_server_addr()), split_part(current_setting('unix_socket_directories'), ',', 1)), current_user));
  perform dblink_exec('second', format('set request.jwt.claims = %L', _claims));
  perform dblink_exec('second', $s$set request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000003'$s$);

  perform set_config('request.jwt.claims', _claims, true);
  perform set_config('request.jwt.claim.sub', '7d000000-0000-4000-8000-000000000003', true);
  perform public.host_answer_hotel_request('7d000000-0000-4000-8000-000000000001', 'accepted');
  perform dblink_send_query('second', _sql);
  -- Until this one commits, the second waits for the row of the unit.
  for i in 1..100 loop
    perform pg_sleep(0.05);
    perform pg_stat_clear_snapshot();
    _waits := exists (select 1 from pg_stat_activity a where a.wait_event_type = 'Lock' and a.datname = current_database());
    exit when _waits or dblink_is_busy('second') = 0;
  end loop;
  commit;

  begin
    perform * from dblink_get_result('second') as t (r text);
  exception when others then
    _got := sqlerrm;
  end;
  perform dblink_disconnect('second');
  if not _waits or position(_code in _got) <> 1 then
    raise exception 'FAIL: % — waited: %, got: %', _name, _waits, _got;
  end if;
  raise notice 'PASS % (%)', _name, _got;
end $$;

call pg_temp.race($$select public.host_answer_hotel_request('7d000000-0000-4000-8000-000000000002', 'accepted')::text$$,
  'hotels_dates_busy', 'the last room is accepted once');
call pg_temp.race($$select public.host_set_unit_blocks('7d000000-0000-4000-8000-000000000001',
  array[public._hotel_today() + 10], 1)::text$$, 'hotels_units_taken', 'a room accepted meanwhile is not closed');
update public.hotel_units set quantity = 2 where id = '7d000000-0000-4000-8000-000000000001';
update public.hotel_requests set quantity = 2, guests = 2 where id = '7d000000-0000-4000-8000-000000000001';
call pg_temp.race($$select public.host_save_hotel_unit(null, '7d000000-0000-4000-8000-000000000001',
  '{"kind": "room", "title": "Номер", "quantity": 1, "max_guests": 2, "price": 1000}')::text$$,
  'hotels_units_taken', 'nor are there fewer rooms than were accepted meanwhile');

select pg_temp.clean();
drop extension dblink;
