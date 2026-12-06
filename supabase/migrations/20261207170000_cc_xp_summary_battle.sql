-- Сводка опыта (задача 7, admin_xp_summary): «участники по областям» считают
-- только тех, кто сейчас в батле. Вышедший остаётся строкой
-- battle_participants с left_at (docs/battle.md) и больше не считается.
-- Остальное в функции — как в 20261207120000_cc_xp_admin; права на неё
-- create or replace сохраняет.

create or replace function public.admin_xp_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _week timestamptz := now() - interval '7 days';
  _month timestamptz := now() - interval '30 days';
  _battle boolean := to_regclass('public.battle_participants') is not null;
  _counts jsonb := '{}'::jsonb;
begin
  perform public.assert_admin();
  if _battle then
    begin
      execute 'select coalesce(jsonb_object_agg(battle_region, n), ''{}''::jsonb)
               from (select battle_region, count(*) as n from public.battle_participants
                     where left_at is null group by battle_region) s'
      into _counts;
    exception when undefined_column or undefined_table then
      _battle := false;
      _counts := '{}'::jsonb;
    end;
  end if;

  return jsonb_build_object(
    'people', (select count(*) from public.traveller_xp t where t.total > 0),
    'leagues', coalesce((
      select jsonb_agg(jsonb_build_object('code', l.code, 'names', l.names, 'threshold', l.threshold,
          'people', (select count(*) from public.traveller_xp t where t.league_code = l.code and t.total > 0))
        order by l.sort)
      from public.xp_leagues l), '[]'::jsonb),
    'week', jsonb_build_object(
      'from', _week,
      'gained', (select coalesce(sum(l.amount), 0) from public.xp_ledger l
                 where l.created_at >= _week and l.amount > 0 and l.reverses_id is null and l.reversed_by is null),
      'taken', (select coalesce(-sum(l.amount), 0) from public.xp_ledger l
                where l.created_at >= _week and l.amount < 0 and l.reverses_id is null and l.reversed_by is null),
      'reversed', (select count(*) from public.xp_ledger l where l.created_at >= _week and l.reverses_id is not null),
      'people', (select count(distinct l.user_id) from public.xp_ledger l where l.created_at >= _week),
      'by_source', coalesce((
        select jsonb_agg(jsonb_build_object('source', s.source, 'rows', s.n, 'amount', s.amount)
          order by s.amount desc, s.source)
        from (select l.source, count(*) as n, sum(l.amount) as amount
              from public.xp_ledger l
              where l.created_at >= _week and l.reverses_id is null and l.reversed_by is null
              group by l.source) s), '[]'::jsonb)),
    'queue', jsonb_build_object(
      'pending', (select count(*) from public.xp_claims c where c.status = 'pending'),
      'info_requested', (select count(*) from public.xp_claims c where c.status = 'info_requested'),
      'oldest_at', (select min(c.created_at) from public.xp_claims c where c.status in ('pending', 'info_requested'))),
    'top_moderators', coalesce((
      select jsonb_agg(jsonb_build_object('actor_id', s.actor_id, 'nick', p.username, 'name', p.name,
          'decisions', s.decisions, 'manual', s.manual)
        order by s.decisions desc, s.manual desc, p.username)
      from (
        select a.actor_id, sum(a.decisions)::int as decisions, sum(a.manual)::int as manual
        from (
          select c.decided_by as actor_id, 1 as decisions, 0 as manual
          from public.xp_claims c
          where c.decided_by is not null and c.decided_at >= _month and c.status in ('approved', 'rejected')
          union all
          select l.actor_id, 0, 1
          from public.xp_ledger l
          where l.actor_id is not null and l.source = 'manual' and l.reverses_id is null and l.created_at >= _month
        ) a
        group by a.actor_id
        order by 2 desc, 3 desc
        limit 10) s
      left join public.profiles p on p.id = s.actor_id), '[]'::jsonb),
    'battle', _battle,
    'participants_by_region', coalesce((
      select jsonb_agg(jsonb_build_object('code', b.code, 'names', b.names,
          'participants', coalesce((_counts ->> b.code)::int, 0)) order by b.sort)
      from public.battle_regions b), '[]'::jsonb));
end
$$;

insert into public.cc_migration_marks(name) values ('20261207170000_cc_xp_summary_battle') on conflict do nothing;
