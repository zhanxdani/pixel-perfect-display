-- A blocked account asking for its own data (health audit HA-0050).
--
-- Every public.my_* function a signed-in person may call answers a blocked
-- account with «account_blocked» — assert_active_user() at its start — or is on
-- the list below with the reason. A new my_* function that forgets the check
-- fails here; one that must answer all the same is a line someone adds on
-- purpose.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_blocked_account_reads_test.sql
--
-- One transaction, rolled back at the end. It runs on a database with every
-- migration (scripts/sql-tests.sh) and applies none.

begin;

create temp table answers (name text primary key, why text not null);
insert into answers values
  -- The person's own settings and what binds the account: to switch off or to leave.
  ('my_app_push_status', 'settings of the phone notices; nothing is sent to a blocked account'),
  ('my_push_status', 'settings of the browser notices; nothing is sent to a blocked account'),
  ('my_telegram_status', 'the linked Telegram, to unlink it'),
  ('my_whatsapp_status', 'the linked WhatsApp, to unlink it'),
  ('my_chat_safety', 'tells the person about the warning and the ban on writing'),
  -- What was paid for or asked for before the block: read only.
  ('my_esim_orders', 'a paid eSIM is the person''s all the same'),
  ('my_esim_installation', 'the QR code of a paid eSIM'),
  ('my_esim_league_discount', 'a number; esim_create_order refuses a blocked account'),
  ('my_shop_requests', 'the requests to shops, to know what is still open'),
  ('my_partner_requests', 'the requests to partners'),
  ('my_booking_organizer_contacts', 'the organizer of an accepted trip, to call'),
  -- The cabinets: they show why they are closed; every change is refused.
  ('my_shop_state', 'the cabinet tells the owner about the block'),
  ('my_shop_deleted', 'the cabinet tells the owner about the deletion'),
  ('my_organizer_id', 'a helper of the row policies: an id'),
  ('my_tour_moderation_edits', 'what the team changed in the person''s tours'),
  ('my_tour_whatsapp_stats', 'numbers of the person''s tours');

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
values ('7e500000-0000-4000-8000-000000000001', 'blocked-reads@test.kg', '{"name": "Человек"}', now());
update public.profiles set status = 'blocked' where id = '7e500000-0000-4000-8000-000000000001';

do $$
declare
  _f record;
  _said text;
  _open text[] := '{}';
  _stale text[];
begin
  perform set_config('request.jwt.claim.sub', '7e500000-0000-4000-8000-000000000001', true);
  perform set_config('request.jwt.claims',
    '{"sub": "7e500000-0000-4000-8000-000000000001", "role": "authenticated"}', true);
  for _f in
    select p.proname, (select string_agg('null::' || format_type(t.oid, null), ', ' order by t.n)
      from unnest(p.proargtypes) with ordinality t(oid, n)) as args
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname like 'my\_%' and p.prokind = 'f'
      and has_function_privilege('authenticated', p.oid, 'execute')
    order by p.proname
  loop
    _said := 'an answer';
    begin
      execute format('select 1 from public.%I(%s)', _f.proname, coalesce(_f.args, ''));
    exception when others then
      _said := split_part(sqlerrm, ':', 1);
    end;
    if _said <> 'account_blocked' and not exists (select 1 from answers a where a.name = _f.proname) then
      _open := _open || (_f.proname || ' (' || _said || ')');
    end if;
  end loop;
  if cardinality(_open) > 0 then
    raise exception 'FAIL a blocked account gets an answer from: %. Start the function with assert_active_user() or add it to the list with the reason', _open;
  end if;
  raise notice 'PASS every my_* function refuses a blocked account, but for the list';

  select array_agg(a.name) into _stale from answers a
  where not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = a.name);
  if _stale is not null then
    raise exception 'FAIL the list names functions that are gone: %', _stale;
  end if;
  raise notice 'PASS the list names existing functions';
end $$;

rollback;
