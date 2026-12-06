-- Fixes after the review of the gamification plan, where the tasks met
-- (docs/xp.md, docs/xp-claims.md, docs/battle.md). Tests:
-- supabase/tests/cc_xp_audit_fixes_test.sql.
--
-- 1) What the notifications say. Task 6 writes claim_decided with
--    «decision» (approve | reject | request_info) and task 8 writes
--    season_result with «region_place» (the region's place) and «place» (the
--    person's place inside the region). The delivery of task 11 passes only
--    the keys of docs/xp.md, «Уведомления» — status and place — so every
--    decision reached the bell, Telegram and push as «Заявка отклонена», and
--    the season's result named the person's place as the region's («Нарынская
--    область — 37-е место»; «0-е» without points). _xp_event_data now
--    translates: status from the decision, place from region_place.
-- 2) get_my_xp gives at most 50 unseen events, the oldest first, and only the
--    congratulation (league_up, league_down, achievement_unlocked) marks
--    events seen. claim_decided and season_result were never marked, so
--    after 50 of them a new league or achievement was not offered any more.
--    Now the congratulation kinds come first within the 50; the list is in
--    the order things happened, as before.
-- 3) An achievement taken away also takes its congratulation: the recount of a
--    season (task 8) removed season_champion and left «Защитник области» to
--    be shown and sent. The reconciliation of task 5 did this itself; a
--    trigger on xp_user_achievements now does it for every way of taking one.
-- 4) An approved hike claim that confirms an achievement the reconciliation of
--    task 5 gave (altitude, place, winter, tent) takes it over: the row in
--    xp_auto_achievements goes, as that table's contract says. Before, the
--    claim skipped the achievement it already had, and when the tour later
--    left «completed» the reconciliation took the achievement and its bonus
--    away although the claim confirmed it.
-- 5) xp_user_achievements.ledger_id — a row number of the ledger — is not read
--    by the traveller (the ledger is never given out, Global Constraints):
--    the own rows are read without that column.
-- 6) The place of a claim (a name or the traveller's own text) does not go
--    out with claim_decided: «place» of the notifications is a number.
--
-- Replaces _xp_event_data (20261207190000) and get_my_xp (20261206100000)
-- whole, with the same signatures; their grants stay.

-- ---------- 1) The notifications' keys ----------
create or replace function public._xp_event_data(_e public.xp_events)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  -- Из payload — только ключи договорённости (docs/xp.md, «Уведомления»):
  -- что задачи заявок и батла положат сверх них (комментарий персонала, кто
  -- решил), в колокольчик, Telegram и браузер не попадёт.
  select coalesce((select jsonb_object_agg(k.key, k.value) from jsonb_each(_e.payload) k
                   where k.key in ('code', 'bonus', 'to', 'status', 'xp', 'region', 'place',
                                   'days_left', 'points_needed')
                     -- place заявки — название или текст туриста, а не место в батле.
                     and not (_e.kind = 'claim_decided' and k.key = 'place')), '{}'::jsonb)
    -- Решение по заявке (задача 6 пишет decision) — status договорённости.
    || case when _e.kind = 'claim_decided' and _e.payload ? 'decision' then jsonb_build_object('status',
         case _e.payload ->> 'decision' when 'approve' then 'approved' when 'request_info' then 'info_requested'
           else 'rejected' end)
       else '{}'::jsonb end
    -- Итог сезона: place — место области (задача 8 кладёт его в region_place).
    || case when _e.kind = 'season_result' and _e.payload ? 'region_place'
         then jsonb_build_object('place', _e.payload -> 'region_place')
       else '{}'::jsonb end
    || jsonb_strip_nulls(jsonb_build_object(
    'event', _e.kind,
    'event_id', _e.id,
    'path', case when _e.kind like 'battle\_%' or _e.kind = 'season_result' then '/battle' else '/account/xp' end,
    'localized', true,
    'achievement', (select a.names from public.xp_achievements a
                    where _e.kind = 'achievement_unlocked' and a.code = _e.payload ->> 'code'),
    'league', (select l.names from public.xp_leagues l
               where _e.kind in ('league_up', 'league_down') and l.code = _e.payload ->> 'to'),
    'region_names', (select b.names from public.battle_regions b where b.code = _e.payload ->> 'region')))
$$;

-- ---------- 2) get_my_xp: congratulations first within the 50 ----------
create or replace function public.get_my_xp()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _total integer;
  _league public.xp_leagues%rowtype;
  _next public.xp_leagues%rowtype;
begin
  select coalesce((select t.total from public.traveller_xp t where t.user_id = _uid), 0) into _total;
  select * into _league from public.xp_leagues l where l.code = public.xp_league_for(_total);
  select * into _next from public.xp_leagues l where l.threshold > _total order by l.threshold limit 1;
  return jsonb_build_object(
    'total', _total,
    'league', _league.code,
    'threshold', _league.threshold,
    'next_league', _next.code,
    'next_threshold', _next.threshold,
    'achievements', coalesce((
      select jsonb_agg(jsonb_build_object('code', ua.code, 'unlocked_at', ua.unlocked_at)
        order by ua.unlocked_at, a.sort)
      from public.xp_user_achievements ua
      join public.xp_achievements a on a.code = ua.code and a.enabled
      where ua.user_id = _uid), '[]'::jsonb),
    -- Поздравления (лига, достижение) — первыми среди 50: события, которые
    -- никто не отмечает просмотренными (решения по заявкам, итоги сезона),
    -- их не вытесняют.
    'unseen_events', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'payload', e.payload,
          'created_at', e.created_at) order by e.id)
      from (select * from public.xp_events e
            where e.user_id = _uid and e.seen_at is null and not e.quiet
            order by (e.kind in ('league_up', 'league_down', 'achievement_unlocked')) desc, e.id
            limit 50) e), '[]'::jsonb));
end
$$;

-- ---------- 3) An achievement taken away: its congratulation goes too ----------
create or replace function public._xp_achievement_removed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.xp_events e set seen_at = coalesce(e.seen_at, now()), delivered_at = coalesce(e.delivered_at, now())
  where e.user_id = old.user_id and e.kind = 'achievement_unlocked' and e.payload ->> 'code' = old.code
    and (e.seen_at is null or e.delivered_at is null);
  return null;
end
$$;

drop trigger if exists xp_user_achievements_removed on public.xp_user_achievements;
create trigger xp_user_achievements_removed
after delete on public.xp_user_achievements
for each row execute function public._xp_achievement_removed();

-- ---------- 4) An approved claim takes over the achievements it confirms ----------
-- _xp_claim_achievements leaves out what the person already has (by p_user);
-- without a person it gives every achievement the claim confirms.
create or replace function public._xp_claim_takes_over()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Сначала итог человека, как в сверке (_xp_sync_user) и xp_award: одобрение
  -- и уход тура из «Завершена» берут блокировки в одном порядке.
  insert into public.traveller_xp (user_id) values (new.user_id) on conflict (user_id) do nothing;
  perform 1 from public.traveller_xp t where t.user_id = new.user_id for update;
  delete from public.xp_auto_achievements a
  where a.user_id = new.user_id
    and a.code = any (public._xp_claim_achievements(null, new.kind, new.location_id, new.place_text,
      coalesce(new.altitude, (select l.altitude from public.locations l where l.id = new.location_id)),
      new.hike_date));
  return null;
end
$$;

drop trigger if exists xp_claims_takes_over on public.xp_claims;
create trigger xp_claims_takes_over
after update of status on public.xp_claims
for each row when (new.status = 'approved' and old.status is distinct from 'approved')
execute function public._xp_claim_takes_over();

revoke all on function public._xp_achievement_removed() from public, anon, authenticated;
revoke all on function public._xp_claim_takes_over() from public, anon, authenticated;

-- ---------- 3–4 for what is already there ----------
-- Claims approved before this migration take over their achievements too, and
-- the congratulations of achievements already taken away are put out.
delete from public.xp_auto_achievements a
using public.xp_claims c
where c.user_id = a.user_id and c.status = 'approved'
  and a.code = any (public._xp_claim_achievements(null, c.kind, c.location_id, c.place_text,
    coalesce(c.altitude, (select l.altitude from public.locations l where l.id = c.location_id)), c.hike_date));
update public.xp_events e set seen_at = coalesce(e.seen_at, now()), delivered_at = coalesce(e.delivered_at, now())
where e.kind = 'achievement_unlocked' and (e.seen_at is null or e.delivered_at is null)
  and not exists (select 1 from public.xp_user_achievements ua
                  where ua.user_id = e.user_id and ua.code = e.payload ->> 'code');

-- ---------- 5) The own achievements without ledger_id ----------
revoke select on public.xp_user_achievements from authenticated;
grant select (user_id, code, unlocked_at) on public.xp_user_achievements to authenticated;

insert into public.cc_migration_marks(name) values ('20261207200000_cc_xp_audit_fixes') on conflict do nothing;
