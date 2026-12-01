-- Tests for the moderation queue's claims —
-- supabase/migrations/20261201130000_cc_tour_review_claims.sql
-- (docs/moderators.md, «Кто проверяет тур»).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_tour_review_claims_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …». now()
-- does not move inside a transaction: an older claim is made by moving
-- review_claimed_at back.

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
    if position(_code in sqlerrm) <> 1 then
      raise exception 'FAIL: % — unexpected error: %', _name, sqlerrm;
    end if;
    raise notice 'PASS % (%)', _name, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % — no error, expected «%»', _name, _code;
end $$;

-- 1 admin, 2 and 3 moderators, 4 organizer, 5 tourist.
create function pg_temp.u(_n integer) returns uuid language sql immutable as $$
  select ('ac000000-0000-0000-0000-00000000000' || _n)::uuid
$$;
-- Tours: 1–3 waiting for review, 4 published and edited after review.
create function pg_temp.t(_n integer) returns uuid language sql immutable as $$
  select ('ac100000-0000-0000-0000-00000000000' || _n)::uuid
$$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  (pg_temp.u(1), 'claim-admin@test.kg', '{"name": "Админ"}', now()),
  (pg_temp.u(2), 'claim-moderator@test.kg', '{"name": "Айгерим"}', now()),
  (pg_temp.u(3), 'claim-moderator-2@test.kg', '{"name": "Бакыт"}', now()),
  (pg_temp.u(4), 'claim-organizer@test.kg', '{"name": "Гид"}', now()),
  (pg_temp.u(5), 'claim-tourist@test.kg', '{"name": "Турист"}', now());
update public.profiles set is_admin = true where id = pg_temp.u(1);
update public.profiles set is_moderator = true where id in (pg_temp.u(2), pg_temp.u(3));
insert into public.organizer_profiles (id, user_id, display_name) values
  ('ac200000-0000-0000-0000-000000000004', pg_temp.u(4), 'Гид очереди');
insert into public.regions (id, name_ru, name_en, slug) values
  ('ac400000-0000-0000-0000-000000000001', 'Регион очереди', 'Queue region', 'cc-claim-region');
insert into public.locations (id, region_id, name_ru, name_en, slug) values
  ('ac500000-0000-0000-0000-000000000001', 'ac400000-0000-0000-0000-000000000001', 'Место', 'Place', 'cc-claim-loc');

insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
  duration_hours, min_participants, max_participants, format, difficulty, start_point, end_point,
  status, published_at, edited_after_review)
select pg_temp.t(n), 'ac200000-0000-0000-0000-000000000004', 'cc-claim-tour-' || n, 'Тур очереди ' || n,
  'Коротко о туре.', 'Описание тура.', 3000, 8, 1, 10, 'group', 'easy', 'Бишкек', 'Бишкек',
  case when n = 4 then 'published' else 'pending_review' end,
  case when n = 4 then now() - interval '5 days' end,
  n = 4
from generate_series(1, 4) n;
-- Without triggers: tours_set_updated_at would put now() back.
set local session_replication_role = replica;
update public.tours set submitted_at = now() - interval '2 days', updated_at = now() - interval '1 day'
where id in (pg_temp.t(1), pg_temp.t(2), pg_temp.t(3), pg_temp.t(4));
set local session_replication_role = origin;
insert into public.tour_media (tour_id, url, is_cover, sort_order)
select pg_temp.t(n), '/demo/kyrgyzstan.jpg', true, 0 from generate_series(1, 4) n;
insert into public.tour_locations (tour_id, location_id)
select pg_temp.t(n), 'ac500000-0000-0000-0000-000000000001' from generate_series(1, 4) n;

create function pg_temp.claimed_by(_n integer) returns uuid language sql stable as $$
  select review_claimed_by from public.tours where id = pg_temp.t(_n)
$$;
create function pg_temp.listed(_n integer) returns table (claimer uuid, name text, at timestamptz)
language sql stable as $$
  select l.review_claimed_by, l.review_claimed_by_name, l.review_claimed_at
  from public.admin_list_tours(_status => 'pending_review') l
  where l.id = pg_temp.t(_n)
$$;

-- ---------- rights ----------
select pg_temp.check(
  not has_function_privilege('anon', 'public.staff_claim_tour_review(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.staff_release_tour_review(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.staff_claim_tour_review(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.staff_release_tour_review(uuid)', 'execute'),
  '1) guests cannot claim or release; signed-in people reach the moderator check');
select pg_temp.check(
  not has_function_privilege('authenticated', 'public._tour_review_claim_live(uuid, timestamptz)', 'execute')
    and not has_function_privilege('authenticated', 'public._tour_review_claimer_name(uuid)', 'execute')
    and not has_function_privilege('anon', 'public._tour_review_claimer_name(uuid)', 'execute'),
  '1) the helpers are internal');

select pg_temp.act_as(pg_temp.u(5));
select pg_temp.check_error(format('select public.staff_claim_tour_review(%L)', pg_temp.t(1)),
  'moderator_only', '1) a tourist cannot claim');
select pg_temp.check_error(format('select public.staff_release_tour_review(%L)', pg_temp.t(1)),
  'moderator_only', '1) a tourist cannot release');
select pg_temp.act_as(pg_temp.u(4));
select pg_temp.check_error(format('select public.staff_claim_tour_review(%L)', pg_temp.t(1)),
  'moderator_only', '1) the organizer cannot claim');

-- ---------- claim ----------
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check(
  (select (public.staff_claim_tour_review(pg_temp.t(1)) ->> 'claimed_by')::uuid = pg_temp.u(2)),
  '2) a moderator claims a tour waiting for review');
select pg_temp.act_as_system();
select pg_temp.check(
  (select review_claimed_by = pg_temp.u(2) and review_claimed_at = now()
     and updated_at = now() - interval '1 day'
   from public.tours where id = pg_temp.t(1)),
  '2) the claim is stored; updated_at stays');

select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error(format('select public.staff_claim_tour_review(%L)', pg_temp.t(1)),
  'review_claimed: Тур проверяет Айгерим', '3) a live claim of someone else is a conflict');
select pg_temp.act_as(pg_temp.u(1));
select pg_temp.check_error(format('select public.staff_claim_tour_review(%L)', pg_temp.t(1)),
  'review_claimed: Тур проверяет Айгерим', '3) for an admin too');
do $$
declare _detail text; _hint text;
begin
  perform public.staff_claim_tour_review(pg_temp.t(1));
  raise exception 'FAIL: 3) no conflict';
exception when sqlstate '23505' then
  get stacked diagnostics _detail = pg_exception_detail, _hint = pg_exception_hint;
  perform pg_temp.check(_detail = 'Айгерим' and _hint = 'review_claimed',
    '3) the conflict carries the name in DETAIL and hint review_claimed');
end $$;
select pg_temp.check((select pg_temp.claimed_by(1) = pg_temp.u(2)), '3) the claim did not change hands');

-- The list: who and since when, for everyone on the staff.
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check(
  (select claimer = pg_temp.u(2) and name = 'Айгерим' and at = now() from pg_temp.listed(1)),
  '4) admin_list_tours shows the live claim');
select pg_temp.check(
  (select claimer is null and name is null and at is null from pg_temp.listed(2)),
  '4) an unclaimed tour has no claim');

-- Own claim: extended.
select pg_temp.act_as_system();
update public.tours set review_claimed_at = now() - interval '20 minutes' where id = pg_temp.t(1);
select pg_temp.act_as(pg_temp.u(2));
select public.staff_claim_tour_review(pg_temp.t(1));
select pg_temp.act_as_system();
select pg_temp.check(
  (select review_claimed_by = pg_temp.u(2) and review_claimed_at = now() from public.tours where id = pg_temp.t(1)),
  '5) claiming one''s own tour again extends the claim');

-- Expiry: 30 minutes.
update public.tours set review_claimed_at = now() - interval '29 minutes' where id = pg_temp.t(1);
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check_error(format('select public.staff_claim_tour_review(%L)', pg_temp.t(1)),
  'review_claimed', '6) a claim of 29 minutes is live');
select pg_temp.act_as_system();
update public.tours set review_claimed_at = now() - interval '31 minutes' where id = pg_temp.t(1);
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check((select claimer is null and name is null from pg_temp.listed(1)),
  '6) an expired claim is not listed');
select public.staff_claim_tour_review(pg_temp.t(1));
select pg_temp.check((select pg_temp.claimed_by(1) = pg_temp.u(3)), '6) an expired claim can be taken over');

-- A claim of someone who is no longer a moderator does not count.
select pg_temp.act_as_system();
update public.profiles set is_moderator = false where id = pg_temp.u(3);
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select claimer is null from pg_temp.listed(1)), '7) a former moderator''s claim is not listed');
select public.staff_claim_tour_review(pg_temp.t(1));
select pg_temp.check((select pg_temp.claimed_by(1) = pg_temp.u(2)), '7) and can be taken over');
select pg_temp.act_as_system();
update public.profiles set is_moderator = true where id = pg_temp.u(3);

-- Only tours waiting for review.
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check_error(format('select public.staff_claim_tour_review(%L)', pg_temp.t(4)),
  'tour_not_pending', '8) a published tour cannot be claimed');
select pg_temp.check_error(format('select public.staff_claim_tour_review(%L)', gen_random_uuid()),
  'tour_not_found', '8) an unknown tour');

-- ---------- release ----------
select pg_temp.act_as(pg_temp.u(3));
select pg_temp.check((select not public.staff_release_tour_review(pg_temp.t(1))),
  '9) releasing someone else''s claim does nothing');
select pg_temp.check((select pg_temp.claimed_by(1) = pg_temp.u(2)), '9) the claim stays');
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select public.staff_release_tour_review(pg_temp.t(1))), '9) the holder releases it');
select pg_temp.act_as_system();
select pg_temp.check(
  (select review_claimed_by is null and review_claimed_at is null and updated_at = now() - interval '1 day'
   from public.tours where id = pg_temp.t(1)),
  '9) released; updated_at stays');

-- ---------- decisions release the claim ----------
select pg_temp.act_as(pg_temp.u(2));
select public.staff_claim_tour_review(pg_temp.t(1));
select public.staff_claim_tour_review(pg_temp.t(2));
-- Publishing a tour someone else is checking is allowed (the site asks first).
select pg_temp.act_as(pg_temp.u(3));
select public.admin_publish_tour(pg_temp.t(1));
select pg_temp.act_as_system();
select pg_temp.check(
  (select status = 'published' and review_claimed_by is null and review_claimed_at is null
   from public.tours where id = pg_temp.t(1)),
  '10) publishing releases the claim');

select pg_temp.act_as(pg_temp.u(2));
select public.admin_reject_tour(pg_temp.t(2), 'Мало фото');
select pg_temp.act_as_system();
select pg_temp.check(
  (select status = 'rejected' and review_claimed_by is null from public.tours where id = pg_temp.t(2)),
  '10) rejecting releases the claim');

-- «Проверено»: edited_after_review true → false.
update public.tours set review_claimed_by = pg_temp.u(2), review_claimed_at = now() where id = pg_temp.t(4);
select pg_temp.act_as(pg_temp.u(2));
select public.admin_mark_tour_reviewed(pg_temp.t(4));
select pg_temp.act_as_system();
select pg_temp.check(
  (select not edited_after_review and review_claimed_by is null from public.tours where id = pg_temp.t(4)),
  '10) marking reviewed releases the claim');

-- Deleting releases it; an edit of the tour by its organizer does not.
select pg_temp.act_as(pg_temp.u(2));
select public.staff_claim_tour_review(pg_temp.t(3));
select pg_temp.act_as_system();
update public.tours set title = 'Тур очереди 3, правка' where id = pg_temp.t(3);
select pg_temp.check((select pg_temp.claimed_by(3) = pg_temp.u(2)), '11) an edit of the tour keeps the claim');
update public.tours set deleted_at = now() where id = pg_temp.t(3);
select pg_temp.check((select pg_temp.claimed_by(3) is null), '11) deleting releases the claim');

-- A deleted moderator's claim does not count.
update public.tours set deleted_at = null, status = 'pending_review' where id = pg_temp.t(3);
update public.tours set review_claimed_by = pg_temp.u(3), review_claimed_at = now() where id = pg_temp.t(3);
delete from auth.users where id = pg_temp.u(3);
select pg_temp.act_as(pg_temp.u(2));
select pg_temp.check((select claimer is null from pg_temp.listed(3)), '12) a deleted account''s claim is not listed');
select public.staff_claim_tour_review(pg_temp.t(3));
select pg_temp.check((select pg_temp.claimed_by(3) = pg_temp.u(2)), '12) and can be taken over');

rollback;
