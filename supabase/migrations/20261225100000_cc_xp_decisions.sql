-- What the owner decided on 2026-12-24 about experience, after the health audit
-- of 2026-12-23: a decision on a claim can be undone (HA-0063), the battle's two
-- notifications that were promised and never written (HA-0064), league settings
-- that led nowhere are not taken (HA-0069), a participant who hides from the
-- ranking is not given away by the badges of the battle (HA-0074).
--
-- A function that existed before is its last version with the lines named above
-- it changed; the rights stay as they were (create or replace keeps them).

-- ====================================================================
-- 1) Undoing a decision on a claim (spec 11.4; docs/xp-claims.md)
-- ====================================================================
-- Which achievements the approval stands behind: the ones it gave and the ones
-- the person already had. Null while the claim is not approved. Staff read it
-- through the functions only: the table's columns are granted one by one.
alter table public.xp_claims add column achievement_codes text[];
comment on column public.xp_claims.achievement_codes is
  'Achievements the approval gave or confirmed: what staff_undo_xp_claim looks at. Null unless approved.';

-- Changed: the approval remembers its achievements (achievement_codes).
create or replace function public.staff_decide_xp_claim(p_claim uuid, p_decision text, p_xp integer default NULL::integer, p_reason_code text default NULL::text, p_comment text default NULL::text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _me uuid := public.assert_moderator();
  _c public.xp_claims%rowtype;
  _comment text := nullif(btrim(coalesce(p_comment, '')), '');
  _altitude integer;
  _default integer;
  _xp integer;
  _pct integer;
  _tags text[];
  _tag text;
  _name text;
  _legend boolean;
begin
  if p_decision is null or p_decision not in ('approve', 'reject', 'request_info') then
    raise exception 'invalid_data: Неизвестное решение' using errcode = '22023', hint = 'invalid_data';
  end if;
  if char_length(_comment) > 1000 then
    raise exception 'xp_comment_too_long: Комментарий длиннее 1000 символов' using errcode = '22023', hint = 'xp_comment_too_long';
  end if;
  select * into _c from public.xp_claims c where c.id = p_claim for update;
  if not found then
    raise exception 'xp_claim_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _c.status not in ('pending', 'info_requested') then
    raise exception 'xp_claim_already_decided: Заявка уже решена' using errcode = '22023', hint = 'xp_claim_already_decided';
  end if;
  if _c.user_id = _me then
    raise exception 'xp_claim_own: Свою заявку решает другой модератор' using errcode = '42501', hint = 'forbidden';
  end if;
  if _c.claimed_by is distinct from _me and public._tour_review_claim_live(_c.claimed_by, _c.claimed_at)
    and not public.is_admin() then
    _name := public._tour_review_claimer_name(_c.claimed_by);
    raise exception 'xp_claim_claimed: Заявку проверяет %', _name using errcode = '23505', hint = 'xp_claim_claimed', detail = _name;
  end if;

  if p_decision = 'request_info' then
    if _c.info_requested_at is not null then
      raise exception 'xp_claim_info_once: Уточнение уже запрашивали' using errcode = '22023', hint = 'xp_claim_info_once';
    end if;
    if _c.status <> 'pending' then
      raise exception 'xp_claim_info_once: Уточнение уже запрошено' using errcode = '22023', hint = 'xp_claim_info_once';
    end if;
    if _comment is null then
      raise exception 'xp_comment_required: Напишите, что уточнить' using errcode = '22023', hint = 'xp_comment_required';
    end if;
    update public.xp_claims c set status = 'info_requested', info_request = _comment, info_requested_at = now(),
      info_requested_by = _me, claimed_by = null, claimed_at = null
    where c.id = _c.id;

  elsif p_decision = 'reject' then
    if p_reason_code is null or p_reason_code not in ('photo_mismatch', 'place_mismatch', 'not_own', 'duplicate',
        'insufficient', 'rules_violation', 'other') then
      raise exception 'xp_claim_reason_invalid: Причина отказа не из списка' using errcode = '22023', hint = 'xp_claim_reason_invalid';
    end if;
    update public.xp_claims c set status = 'rejected', decided_by = _me, decided_at = now(), reason_code = p_reason_code,
      staff_comment = _comment, xp_awarded = 0, claimed_by = null, claimed_at = null
    where c.id = _c.id;

  else
    _altitude := coalesce(_c.altitude, (select l.altitude from public.locations l where l.id = _c.location_id));
    _default := public._xp_claim_default_xp(_altitude, _c.days, _c.hike_date);
    _pct := coalesce((select r.amount from public.xp_rules r where r.code = 'claim_adjust_percent'), 50);
    _xp := coalesce(p_xp, _default);
    if p_xp is not null and (p_xp < ceil(_default * (100 - _pct) / 100.0) or p_xp > floor(_default * (100 + _pct) / 100.0)) then
      raise exception 'xp_claim_xp_out_of_range: Опыт — в пределах ±% %% от %', _pct, _default
        using errcode = '22023', hint = 'xp_claim_xp_out_of_range';
    end if;
    if public._xp_claim_place_taken(_c.user_id, _c.id, _c.location_id, _c.place_text, _c.hike_date, false) then
      raise exception 'xp_claim_place_repeat: Это место уже засчитано человеку в этом году'
        using errcode = '22023', hint = 'xp_claim_place_repeat';
    end if;

    update public.xp_claims c set status = 'approved', decided_by = _me, decided_at = now(), reason_code = null,
      staff_comment = _comment, xp_awarded = _xp, claimed_by = null, claimed_at = null
    where c.id = _c.id;
    _legend := exists (select 1 from public.xp_user_achievements ua
      where ua.user_id = _c.user_id and ua.code = 'legend');
    if _xp > 0 then
      perform public.xp_award(_c.user_id, _xp, 'claim', _c.id::text, 'claim', _me);
    end if;

    -- Достижения по заявке (ТЗ, 7): те же, что очередь показала модератору, и
    -- те, что у человека уже есть, — заявка их подтверждает.
    _tags := public._xp_claim_achievements(null, _c.kind, _c.location_id, _c.place_text, _altitude,
      _c.hike_date);
    foreach _tag in array _tags loop
      perform public.xp_unlock_achievement(_c.user_id, _tag);
    end loop;
    -- «Легенда» приходит с лигой, а не с местом: запоминаем, если её принесла
    -- эта заявка.
    if not _legend and exists (select 1 from public.xp_user_achievements ua
        where ua.user_id = _c.user_id and ua.code = 'legend') then
      _tags := _tags || 'legend'::text;
    end if;
    update public.xp_claims c set achievement_codes = _tags where c.id = _c.id;
  end if;

  insert into public.xp_events (user_id, kind, payload)
  values (_c.user_id, 'claim_decided', jsonb_build_object(
    'claim_id', _c.id, 'decision', p_decision,
    'xp', case when p_decision = 'approve' then _xp end,
    'reason_code', case when p_decision = 'reject' then p_reason_code end,
    'place', coalesce((select l.name_ru from public.locations l where l.id = _c.location_id), _c.place_text)));
  perform public.log_admin_action('xp.claim_decide', 'xp_claim', _c.id,
    jsonb_build_object('status', _c.status, 'user_id', _c.user_id),
    jsonb_build_object('decision', p_decision, 'xp', _xp, 'default_xp', _default,
      'reason_code', case when p_decision = 'reject' then p_reason_code end, 'comment', _comment));
end
$$;

-- The claim goes back to the queue; what an approval gave is taken back: the
-- experience, and the achievements with their bonuses unless another approved
-- claim or a tour stands behind them. A moderator undoes the own decision within
-- 24 hours, unless an admin took something of it back by hand; an admin any;
-- nobody a decision on the own claim.
create function public.staff_undo_xp_claim(p_claim uuid, p_comment text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _me uuid := public.assert_moderator();
  _c public.xp_claims%rowtype;
  _comment text := nullif(btrim(coalesce(p_comment, '')), '');
  _event public.xp_events%rowtype;
  _told boolean;
  _row bigint;
  _code text;
  _deserved text[];
  _league_sort integer;
  _status text;
begin
  if char_length(_comment) > 1000 then
    raise exception 'xp_comment_too_long: Комментарий длиннее 1000 символов' using errcode = '22023', hint = 'xp_comment_too_long';
  end if;
  select * into _c from public.xp_claims c where c.id = p_claim for update;
  if not found then
    raise exception 'xp_claim_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _c.status not in ('approved', 'rejected') then
    raise exception 'xp_claim_not_decided: По заявке нет решения, отменять нечего' using errcode = '22023', hint = 'xp_claim_not_decided';
  end if;
  if _c.user_id = _me then
    raise exception 'xp_claim_own: Свою заявку решает другой модератор' using errcode = '42501', hint = 'forbidden';
  end if;
  if not public.is_admin()
     and (_c.decided_by is distinct from _me or _c.decided_at <= now() - interval '24 hours') then
    raise exception 'xp_claim_undo_forbidden: Модератор отменяет только своё решение и не позже 24 часов'
      using errcode = '42501', hint = 'xp_claim_undo_forbidden';
  end if;

  -- Узнал ли человек об этом решении. Нет — убираем новость и ничего не пишем:
  -- для него заявка всё время была на проверке.
  select * into _event from public.xp_events e
  where e.user_id = _c.user_id and e.kind = 'claim_decided' and e.payload ->> 'claim_id' = _c.id::text
    and e.payload ->> 'decision' in ('approve', 'reject')
  order by e.id desc limit 1
  for update; -- доставка могла начаться: дождёмся, чем она кончится
  _told := coalesce(_event.delivery = 'sent' or _event.seen_at is not null, false);
  update public.xp_events e set seen_at = coalesce(e.seen_at, now()), delivered_at = coalesce(e.delivered_at, now())
  where e.id = _event.id and (e.seen_at is null or e.delivered_at is null);

  if _c.status = 'approved' then
    -- Сначала итог человека, как при начислении: две отмены разом идут одна за
    -- другой, и вторая видит, что первая заявка уже не одобрена.
    insert into public.traveller_xp (user_id) values (_c.user_id) on conflict (user_id) do nothing;
    perform 1 from public.traveller_xp t where t.user_id = _c.user_id for update;

    -- Снятое вручную (staff_xp_reverse, у него всегда есть причина) новое
    -- одобрение начислило бы снова: такое решение отменяет администратор.
    if not public.is_admin() and exists (
        select 1 from (
          select distinct on (l.source, l.source_ref) l.reversed_by from public.xp_ledger l
          where l.user_id = _c.user_id and l.reverses_id is null
            and (l.source = 'claim' and l.source_ref = _c.id::text
              or l.source = 'achievement' and l.source_ref = any (_c.achievement_codes))
          order by l.source, l.source_ref, l.id desc) last
        join public.xp_ledger r on r.id = last.reversed_by
        where r.reason_code is not null) then
      raise exception 'xp_claim_undo_reversed: Опыт или бонус по этой заявке администратор снял вручную: отменить решение может только администратор'
        using errcode = '42501', hint = 'xp_claim_undo_reversed';
    end if;

    -- Начисление уже могли снять вручную: тогда строки нет.
    select l.id into _row from public.xp_ledger l
    where l.user_id = _c.user_id and l.source = 'claim' and l.source_ref = _c.id::text
      and l.reverses_id is null and l.reversed_by is null;
    if found then
      perform public.xp_reverse(_row, _me, null, _comment, not _told);
    end if;

    _deserved := public._xp_auto_deserved(_c.user_id);
    foreach _code in array coalesce(_c.achievement_codes, '{}') loop
      continue when _code = 'legend'
        or exists (select 1 from public.xp_claims o where o.user_id = _c.user_id and o.id <> _c.id
          and o.status = 'approved' and _code = any (o.achievement_codes));
      if _code = any (_deserved) then
        -- Достижение есть и за туры: за ним снова следит сверка.
        insert into public.xp_auto_achievements (user_id, code)
        select _c.user_id, _code where exists (select 1 from public.xp_user_achievements ua
          where ua.user_id = _c.user_id and ua.code = _code)
        on conflict do nothing;
        continue;
      end if;
      perform public._xp_achievement_take_back(_c.user_id, _code, not _told);
    end loop;
    -- Хватает ли на «Легенду» без бонуса самого значка: он себя не держит.
    if 'legend' = any (_c.achievement_codes) then
      if (select t.total from public.traveller_xp t where t.user_id = _c.user_id)
         - coalesce((select sum(l.amount) from public.xp_ledger l where l.user_id = _c.user_id
             and l.source = 'achievement' and l.source_ref = 'legend' and l.reverses_id is null and l.reversed_by is null), 0)
         < (select x.threshold from public.xp_leagues x where x.code = 'legend') then
        perform public._xp_achievement_take_back(_c.user_id, 'legend', not _told);
      else
        -- Лигу держит другая заявка (если это она): отменят и её — уйдёт и
        -- значок. skip locked: ту, что решают прямо сейчас, не ждём, иначе две
        -- отмены ждали бы друг друга.
        update public.xp_claims o set achievement_codes = o.achievement_codes || 'legend'::text
        where o.id = (select x.id from public.xp_claims x where x.user_id = _c.user_id and x.id <> _c.id
          and x.status = 'approved' and x.achievement_codes is not null and not 'legend' = any (x.achievement_codes)
          order by x.decided_at desc limit 1 for update skip locked);
      end if;
    end if;

    -- Поздравления с лигой, в которой человека больше нет.
    select l.sort into _league_sort from public.traveller_xp t join public.xp_leagues l on l.code = t.league_code
    where t.user_id = _c.user_id;
    update public.xp_events e set seen_at = coalesce(e.seen_at, now()), delivered_at = coalesce(e.delivered_at, now())
    from public.xp_leagues l
    where e.user_id = _c.user_id and e.kind = 'league_up' and l.code = e.payload ->> 'to' and l.sort > _league_sort
      and (e.seen_at is null or e.delivered_at is null);
  end if;

  -- Решили, не дождавшись ответа на вопрос, — ответа снова ждём от туриста:
  -- второй раз спросить нельзя, а ответить он может только на такую заявку.
  _status := case when _c.info_requested_at is not null and _c.info_added_at is null then 'info_requested' else 'pending' end;
  update public.xp_claims c set status = _status, decided_by = null, decided_at = null, reason_code = null,
    staff_comment = null, xp_awarded = null, achievement_codes = null, claimed_by = null, claimed_at = null
  where c.id = _c.id;

  if _told then
    insert into public.xp_events (user_id, kind, payload)
    values (_c.user_id, 'claim_decided', jsonb_build_object('claim_id', _c.id,
      'decision', case _status when 'pending' then 'reopened' else 'request_info' end,
      'place', coalesce((select l.name_ru from public.locations l where l.id = _c.location_id), _c.place_text)));
  end if;
  perform public.log_admin_action('xp.claim_undo', 'xp_claim', _c.id,
    jsonb_build_object('status', _c.status, 'user_id', _c.user_id, 'decided_by', _c.decided_by,
      'decided_at', _c.decided_at, 'xp', _c.xp_awarded, 'reason_code', _c.reason_code),
    jsonb_build_object('status', _status, 'comment', _comment));
end
$$;

-- An achievement is taken away with its bonus. No actor in the ledger: the
-- person did nothing wrong, and a tour that earns it later brings the bonus back
-- (_xp_auto_unlock). The trigger withdraws the congratulation nobody saw yet.
create function public._xp_achievement_take_back(p_user uuid, p_code text, p_quiet boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _row bigint;
begin
  delete from public.xp_user_achievements ua where ua.user_id = p_user and ua.code = p_code;
  if not found then
    return;
  end if;
  select l.id into _row from public.xp_ledger l
  where l.user_id = p_user and l.source = 'achievement' and l.source_ref = p_code
    and l.reverses_id is null and l.reversed_by is null;
  if found then
    perform public.xp_reverse(_row, null, null, null, p_quiet);
  end if;
end
$$;

revoke all on function public.staff_undo_xp_claim(uuid, text) from public, anon;
grant execute on function public.staff_undo_xp_claim(uuid, text) to authenticated;
revoke all on function public._xp_achievement_take_back(uuid, text, boolean) from public, anon, authenticated;

-- Changed: decision «reopened» → status «pending» («заявка снова на проверке»).
create or replace function public._xp_event_data(_e xp_events)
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
           when 'reopened' then 'pending' else 'rejected' end)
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

-- ====================================================================
-- 2) The battle's two notifications (docs/battle.md, «Уведомления»)
-- ====================================================================
-- xp_events_deliver has always known how to send battle_region_place and
-- battle_season_ending; nothing wrote them.

-- When the battle's news go out: from 10:00 to 22:00 in Bishkek. A place is
-- counted every minute, and Telegram at three in the morning is no joy.
create function public._battle_news_hours(p_at timestamptz)
returns boolean
language sql
stable
set search_path = public
as $$
  select extract(hour from p_at at time zone 'Asia/Bishkek') between 10 and 21
$$;
revoke all on function public._battle_news_hours(timestamptz) from public, anon, authenticated;

-- Who hears of the battle at p_at: participants, not banned, to whom the battle
-- is open and who left the news on — and no more than one news of the battle a
-- day (the same limit xp_events_deliver holds, so that nothing is written in vain).
create function public._battle_listeners(p_at timestamptz)
returns table (user_id uuid, battle_region text)
language sql
stable
security definer
set search_path = public
as $$
  select p.user_id, p.battle_region
  from public.battle_participants p
  join public.profiles pr on pr.id = p.user_id and pr.status = 'active' and pr.notify_xp
  where p.left_at is null
    and public._xp_battle_allowed(p.user_id)
    and not exists (select 1 from public.xp_restrictions r
      where r.user_id = p.user_id and r.battle_banned_until > p_at)
    and not exists (select 1 from public.xp_events e
      where e.user_id = p.user_id and e.kind like 'battle\_%'
        and coalesce(e.delivered_at, e.created_at) > p_at - interval '24 hours')
$$;

-- Whole days to the end of the season, as the site counts them.
create function public._battle_days_left(p_season uuid, p_at timestamptz)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select floor(extract(epoch from (s.ends_at - p_at)) / 86400)::integer
  from public.battle_seasons s where s.id = p_season
$$;

revoke all on function public._battle_listeners(timestamptz) from public, anon, authenticated;
revoke all on function public._battle_days_left(uuid, timestamptz) from public, anon, authenticated;

-- Changed: an overtake is told to those who play for the region that rose; at
-- night it is only counted. In the last days the reminder of the end goes first: one news a day, and that
-- one is more important.
create or replace function public.battle_track_places()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _season uuid := public._battle_season_at(now());
  _n integer := 0;
  _now jsonb;
  _risen jsonb;
  _last_days boolean;
begin
  if _season is null then
    return 0;
  end if;
  if not pg_try_advisory_xact_lock(hashtext('battle_places'), hashtext(_season::text)) then
    return 0;
  end if;

  -- Один расчёт мест на запуск.
  select jsonb_agg(jsonb_build_object('code', x.code, 'place', x.place, 'points', x.points))
  into _now
  from public._battle_region_scores(_season) x;

  if exists (select 1 from public.battle_region_places p where p.season_id = _season) then
    with risen as (
    insert into public.battle_overtakes (season_id, battle_region, passed_region, place)
    select distinct on (a.code) _season, a.code, b.code, a.place
    from jsonb_to_recordset(_now) as a(code text, place integer, points integer)
    join public.battle_region_places pa on pa.season_id = _season and pa.battle_region = a.code
    join jsonb_to_recordset(_now) as b(code text, place integer, points integer) on b.code <> a.code
    join public.battle_region_places pb on pb.season_id = _season and pb.battle_region = b.code
    where pa.place > pb.place and a.place < b.place and a.points > 0 and b.points > 0
    order by a.code, b.place
    returning battle_region, place
    )
    select count(*)::integer, jsonb_object_agg(r.battle_region, r.place) into _n, _risen from risen r;
  end if;

  if _n > 0 and public._battle_news_hours(now()) then
    _last_days := public._battle_days_left(_season, now()) between 1 and 3;
    insert into public.xp_events (user_id, kind, payload)
    select l.user_id, 'battle_region_place',
      jsonb_build_object('season_id', _season, 'region', l.battle_region, 'place', _risen -> l.battle_region)
    from public._battle_listeners(now()) l
    where _risen ? l.battle_region
      and (not _last_days or exists (select 1 from public.xp_events e
        where e.user_id = l.user_id and e.kind = 'battle_season_ending'
          and e.payload ->> 'season_id' = _season::text));
  end if;

  insert into public.battle_region_places (season_id, battle_region, place, points)
  select _season, x.code, x.place, x.points
  from jsonb_to_recordset(_now) as x(code text, place integer, points integer)
  on conflict (season_id, battle_region) do update set place = excluded.place, points = excluded.points;
  return _n;
end
$$;

-- «До конца сезона 3 дня»: once a season to each participant, by day. Three days
-- before the end, or two, or one — for who had other news of the battle that day
-- or came late. points_needed — what the region lacks to go one place up; 0 for
-- the leading one.
create function public.battle_season_ending(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _season uuid := public._battle_season_at(p_now);
  _days integer;
  _n integer;
begin
  if _season is null or not public._battle_news_hours(p_now) then
    return 0;
  end if;
  _days := public._battle_days_left(_season, p_now);
  if _days not between 1 and 3 then
    return 0;
  end if;
  if not pg_try_advisory_xact_lock(hashtext('battle_season_ending'), hashtext(_season::text)) then
    return 0;
  end if;

  insert into public.xp_events (user_id, kind, payload)
  select l.user_id, 'battle_season_ending', jsonb_build_object(
    'season_id', _season, 'region', l.battle_region, 'place', s.place, 'days_left', _days,
    'points_needed', case when s.place = 1 and s.points > 0 then 0
      else coalesce(s.points_above, s.points) - s.points + 1 end)
  from public._battle_listeners(p_now) l
  join (select x.code, x.place, x.points, lag(x.points) over (order by x.place) as points_above
        from public._battle_region_scores(_season) x) s on s.code = l.battle_region
  where not exists (select 1 from public.xp_events e
    where e.user_id = l.user_id and e.kind = 'battle_season_ending' and e.payload ->> 'season_id' = _season::text);
  get diagnostics _n = row_count;
  return _n;
end
$$;
revoke all on function public.battle_season_ending(timestamptz) from public, anon, authenticated;

-- pg_cron, where it is (not in the e2e and SQL tests: there the function is
-- called by hand). Each hour: the function itself knows the day and the hour.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute 'select cron.unschedule(jobid) from cron.job where jobname = $1' using 'battle-season-ending';
    execute $cron$ select cron.schedule('battle-season-ending', '17 * * * *', 'select public.battle_season_ending()') $cron$;
  else
    raise notice 'pg_cron is not installed: the end of a season is announced only when battle_season_ending() is called (docs/battle.md)';
  end if;
end
$$;

-- ====================================================================
-- 3) League settings that led nowhere (docs/xp.md, «Настройки»)
-- ====================================================================
-- A league's colour, frame and the badge «Опытный турист» are drawn by the site
-- and the apps from their own code. The name was read from here in some places
-- (the page of experience, the profile, the apps, the notifications) and from the
-- code in the others: a changed one was two names of one league. What stays is
-- the threshold, the eSIM discount and the organizers' discounts. The columns and
-- their values stay too: the catalogue and the notifications read them.
create or replace function public.admin_xp_save_leagues(p_leagues jsonb, p_dry_run boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _cur jsonb;
  _was jsonb;
  _item jsonb;
  _row jsonb;
  _code text;
  _k text;
  _v jsonb;
  _old jsonb := '[]'::jsonb;
  _new jsonb := '[]'::jsonb;
  _thresholds_changed boolean;
  _recounted integer := 0;
begin
  perform public.assert_admin();
  perform public._xp_check_list(p_leagues, array['threshold', 'perks'], 20);
  -- Сначала итоги людей (никто не начислит опыт по старым порогам, пока
  -- меняются пороги), потом лиги — тот же порядок, что у xp_award: итог,
  -- затем ссылка на лигу. no key update не мешает этой ссылке.
  lock table public.traveller_xp in exclusive mode;
  perform 1 from public.xp_leagues l order by l.code for no key update;

  select jsonb_object_agg(l.code, jsonb_build_object('sort', l.sort, 'threshold', l.threshold,
      'names', l.names, 'perks', l.perks))
  into _was from public.xp_leagues l;
  _cur := _was;

  for _item in select value from jsonb_array_elements(p_leagues) loop
    _code := _item ->> 'code';
    if not (_cur ? _code) then
      raise exception 'xp_league_unknown: Такой лиги нет' using errcode = '22023', hint = 'xp_league_unknown';
    end if;
    _row := _cur -> _code;
    if _item ? 'threshold' then
      _row := jsonb_set(_row, '{threshold}', to_jsonb(public._xp_int(_item -> 'threshold', 0, 10000000)));
    end if;
    if _item ? 'perks' then
      if jsonb_typeof(_item -> 'perks') <> 'object' then
        raise exception 'xp_value_invalid: Награды — объект' using errcode = '22023', hint = 'xp_value_invalid';
      end if;
      for _k, _v in select key, value from jsonb_each(_item -> 'perks') loop
        if _k = 'esim_percent' then
          _v := to_jsonb(public._xp_int(_v, 0, 100));
        elsif _k = 'organizer_discounts' then
          if jsonb_typeof(_v) <> 'boolean' then
            raise exception 'xp_value_invalid: Награда — да или нет' using errcode = '22023', hint = 'xp_value_invalid';
          end if;
        else
          raise exception 'xp_value_invalid: Такой награды нет' using errcode = '22023', hint = 'xp_value_invalid';
        end if;
        _row := jsonb_set(_row, array['perks', _k], _v);
      end loop;
    end if;
    _cur := jsonb_set(_cur, array[_code], _row);
  end loop;

  -- Пороги строго возрастают по порядку лиг, у bronze (первой) — 0.
  if (_cur -> 'bronze' ->> 'threshold')::int <> 0
     or exists (select 1 from jsonb_each(_cur) e
                where (e.value ->> 'sort')::int < (_cur -> 'bronze' ->> 'sort')::int)
     or exists (
       select 1 from (
         select (e.value ->> 'threshold')::int as t,
           lag((e.value ->> 'threshold')::int) over (order by (e.value ->> 'sort')::int) as prev
         from jsonb_each(_cur) e) s
       where s.prev is not null and s.t <= s.prev) then
    raise exception 'xp_league_thresholds: Пороги лиг должны строго возрастать, у бронзы — 0'
      using errcode = '22023', hint = 'xp_league_thresholds';
  end if;

  select coalesce(bool_or((_cur -> e.key ->> 'threshold') <> (e.value ->> 'threshold')), false)
  into _thresholds_changed from jsonb_each(_was) e;

  if p_dry_run then
    return (
      with n as (
        select t.user_id, t.league_code as was,
          (select e.key from jsonb_each(_cur) e
           where (e.value ->> 'threshold')::int <= t.total
           order by (e.value ->> 'threshold')::int desc limit 1) as now
        from public.traveller_xp t)
      select jsonb_build_object('preview', jsonb_build_object(
        'changed', count(*) filter (where n.now <> n.was),
        'up', count(*) filter (where (_cur -> n.now ->> 'sort')::int > (_cur -> n.was ->> 'sort')::int),
        'down', count(*) filter (where (_cur -> n.now ->> 'sort')::int < (_cur -> n.was ->> 'sort')::int),
        'new_legends', count(*) filter (where n.now = 'legend' and not exists (
          select 1 from public.xp_user_achievements a
          where a.user_id = n.user_id and a.code = 'legend'))))
      from n);
  end if;

  -- Порог уникален: сначала все пороги выше любых прежних (до 10 000 000),
  -- потом на место — так две лиги могут поменяться местами за одно сохранение.
  update public.xp_leagues l set
    threshold = (_cur -> l.code ->> 'threshold')::int + 20000000,
    perks = _cur -> l.code -> 'perks'
  where true;
  update public.xp_leagues l set threshold = l.threshold - 20000000 where true;

  select coalesce(jsonb_agg(jsonb_build_object('code', e.key) || (e.value - 'sort') order by (e.value ->> 'sort')::int), '[]'::jsonb)
  into _old from jsonb_each(_was) e where e.value <> _cur -> e.key;
  select coalesce(jsonb_agg(jsonb_build_object('code', e.key) || (e.value - 'sort') order by (e.value ->> 'sort')::int), '[]'::jsonb)
  into _new from jsonb_each(_cur) e where e.value <> _was -> e.key;

  if _thresholds_changed then
    _recounted := public.xp_recount_leagues();
  end if;
  if jsonb_array_length(_new) > 0 then
    perform public.log_admin_action('xp.leagues', 'xp_settings', null,
      jsonb_build_object('leagues', _old),
      jsonb_build_object('leagues', _new, 'recounted', _recounted));
  end if;
  return public.admin_xp_settings();
end
$$;

-- ====================================================================
-- 4) A hidden participant's badges of the battle (docs/battle.md)
-- ====================================================================
-- «Не показывать меня в рейтинге» hides that the person plays at all, and the
-- badges said it. Leaving the battle does not open them: the choice stays.
create function public._battle_badge_hidden(p_user uuid, p_code text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_code in ('battle_join', 'pioneer', 'season_top10', 'season_champion', 'region_winner')
    and exists (select 1 from public.battle_participants p where p.user_id = p_user and not p.show_in_ranking)
$$;
revoke all on function public._battle_badge_hidden(uuid, text) from public, anon, authenticated;

-- Changed: others do not get the hidden badges; the person gets all of them.
create or replace function public.get_traveller_xp(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _viewer uuid := auth.uid();
  _self boolean;
  _total integer;
  _out jsonb;
begin
  if _viewer is not null and not public.is_active_user(_viewer) then
    _viewer := null;
  end if;
  _self := _viewer is not distinct from p_user;
  if p_user is null or not exists (
    select 1 from public.profiles p where p.id = p_user and p.status = 'active' and (p.username is not null or _self)
  ) then
    return null;
  end if;
  if not _self and not public.can_see(_viewer, p_user, 'everyone') then
    return null;
  end if;

  select coalesce((select t.total from public.traveller_xp t where t.user_id = p_user), 0) into _total;
  _out := jsonb_build_object('user_id', p_user, 'total', _total, 'league', public.xp_league_for(_total));
  if _self or public.can_see(_viewer, p_user, public._section_visibility(p_user, 'achievements')) then
    _out := _out || jsonb_build_object('achievements', coalesce((
      select jsonb_agg(jsonb_build_object('code', ua.code, 'unlocked_at', ua.unlocked_at)
        order by ua.unlocked_at, a.sort)
      from public.xp_user_achievements ua
      join public.xp_achievements a on a.code = ua.code and a.enabled
      where ua.user_id = p_user
        and (_self or not public._battle_badge_hidden(p_user, ua.code))), '[]'::jsonb));
  end if;
  return _out;
end
$$;

-- Changed: a hidden badge has no page — for the person either, so that «Share»
-- does not offer a link that others cannot open.
create or replace function public.get_achievement_page(p_username text, p_code text, p_lang text default 'ru'::text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _viewer uuid := auth.uid();
  _nick text := lower(ltrim(btrim(coalesce(p_username, '')), '@'));
  _lang text := case when p_lang in ('ru', 'en', 'ky') then p_lang else 'ru' end;
  _owner uuid;
  _a public.xp_achievements%rowtype;
  _at timestamptz;
  _person jsonb;
  _share text;
begin
  if _viewer is not null and not public.is_active_user(_viewer) then
    _viewer := null;
  end if;
  if _nick = '' or not public._xp_battle_allowed(_viewer) then
    return null;
  end if;
  select p.id into _owner from public.profiles p
  where lower(p.username) = _nick and p.status = 'active'
  limit 1;
  if _owner is null
     or public._section_visibility(_owner, 'achievements') <> 'everyone'
     or not public.can_see(_viewer, _owner, 'everyone') then
    return null;
  end if;
  select * into _a from public.xp_achievements a where a.code = p_code and a.enabled;
  if not found then
    return null;
  end if;
  select ua.unlocked_at into _at from public.xp_user_achievements ua
  where ua.user_id = _owner and ua.code = _a.code;
  if _at is null or public._battle_badge_hidden(_owner, _a.code) then
    return null;
  end if;

  _person := public._person(_owner);
  _share := coalesce(_a.share_texts ->> _lang, _a.share_texts ->> 'ru');
  return jsonb_build_object(
    'username', _person ->> 'username',
    'first_name', _person ->> 'first_name',
    'avatar_url', _person ->> 'avatar_url',
    'league', public.xp_league_for(coalesce((select t.total from public.traveller_xp t where t.user_id = _owner), 0)),
    'code', _a.code,
    'rarity', _a.rarity,
    'bonus', _a.bonus,
    'name', coalesce(_a.names ->> _lang, _a.names ->> 'ru'),
    'description', coalesce(_a.descriptions ->> _lang, _a.descriptions ->> 'ru'),
    -- С {region} или {season} — пусто: страница не знает, какую область и сезон подставить.
    'share_text', case when _share ~ '\{(region|season)\}' then null else _share end,
    'unlocked_at', _at);
end
$$;

insert into public.cc_migration_marks(name) values ('20261225100000_cc_xp_decisions') on conflict do nothing;
