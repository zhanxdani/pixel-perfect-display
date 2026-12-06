-- Опыт для персонала: карточка «Опыт», настройки опыта и сводка (docs/xp.md,
-- «Персонал»; ТЗ «Опыт, лиги, достижения и Батл областей», 5.3, 11; задача 7
-- плана).
--
-- Ручные начисления, отмены, журнал и закрытие доступа — функции ядра
-- (20261206100000_cc_xp_core.sql: staff_xp_adjust, staff_xp_reverse,
-- staff_xp_ledger, staff_xp_restrict); здесь они не меняются. Здесь —
-- то, что нужно экранам персонала поверх ядра:
--
--   модератор и админ:  staff_xp_user — опыт человека для карточки
--                       пользователя (staff_user_card не меняется)
--   только админ:       admin_xp_settings, admin_xp_save_rules,
--                       admin_xp_save_leagues, admin_xp_save_achievements,
--                       admin_xp_save_battle_regions, admin_xp_summary
--   внутри:             xp_recount_leagues — лига каждого по текущему итогу
--                       после смены порогов, тихо; _xp_int, _xp_texts,
--                       _xp_check_list — проверки ввода
--
-- Каждое сохранение настроек пишется в журнал админки (log_admin_action):
-- xp.rules, xp.leagues, xp.achievements, xp.battle_regions — что было и что
-- стало, только изменённое. Новых таблиц нет.

-- ====================================================================
-- Проверки ввода
-- ====================================================================

-- Целое число из jsonb в пределах [p_min, p_max], иначе xp_value_invalid.
create or replace function public._xp_int(p_value jsonb, p_min integer, p_max integer)
returns integer
language plpgsql
immutable
set search_path = public
as $$
declare
  _n numeric;
begin
  if p_value is null or jsonb_typeof(p_value) <> 'number' then
    raise exception 'xp_value_invalid: Нужно целое число' using errcode = '22023', hint = 'xp_value_invalid';
  end if;
  _n := (p_value #>> '{}')::numeric;
  if _n <> trunc(_n) or _n < p_min or _n > p_max then
    raise exception 'xp_value_invalid: Нужно целое число от % до %', p_min, p_max
      using errcode = '22023', hint = 'xp_value_invalid';
  end if;
  return _n::integer;
end
$$;

-- Текст на трёх языках сайта: {ru, en, ky}, каждый непустой и не длиннее
-- p_max. Возвращает ровно эти три ключа, без пробелов по краям.
create or replace function public._xp_texts(p_value jsonb, p_max integer)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  _lang text;
  _out jsonb := '{}'::jsonb;
  _v text;
begin
  if p_value is null or jsonb_typeof(p_value) <> 'object' then
    raise exception 'xp_text_invalid: Нужен текст на русском, английском и кыргызском'
      using errcode = '22023', hint = 'xp_text_invalid';
  end if;
  foreach _lang in array array['ru', 'en', 'ky'] loop
    _v := case when jsonb_typeof(p_value -> _lang) = 'string' then btrim(p_value ->> _lang) end;
    if _v is null or _v = '' or char_length(_v) > p_max then
      raise exception 'xp_text_invalid: Нужен текст на русском, английском и кыргызском, до % символов', p_max
        using errcode = '22023', hint = 'xp_text_invalid';
    end if;
    _out := _out || jsonb_build_object(_lang, _v);
  end loop;
  return _out;
end
$$;

-- Список объектов (не больше p_max); у каждого — только ключи p_keys и code.
create or replace function public._xp_check_list(p_items jsonb, p_keys text[], p_max integer)
returns void
language plpgsql
immutable
set search_path = public
as $$
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > p_max
     or exists (select 1 from jsonb_array_elements(p_items) i
                where jsonb_typeof(i) <> 'object' or jsonb_typeof(i -> 'code') is distinct from 'string') then
    raise exception 'invalid_data: Нужен список настроек' using errcode = '22023', hint = 'invalid_data';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) i, jsonb_object_keys(i) k
             where k <> 'code' and k <> all (p_keys)) then
    raise exception 'xp_value_invalid: Эту настройку здесь не меняют' using errcode = '22023', hint = 'xp_value_invalid';
  end if;
end
$$;

-- ====================================================================
-- Лиги по текущему итогу
-- ====================================================================

-- Пересчитать лигу каждого по текущему итогу и текущим порогам — после смены
-- порогов (admin_xp_save_leagues). Прошлые начисления не трогает. События
-- league_up / league_down — тихие (quiet): массовых поздравлений и
-- «понижений» нет. Попавший в «Легенду» получает её достижение — тоже тихо.
-- Число людей, у которых лига сменилась.
create or replace function public.xp_recount_leagues()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _r record;
  _league text;
  _n integer := 0;
begin
  for _r in
    select t.user_id, t.total, t.league_code
    from public.traveller_xp t
    where t.league_code <> public.xp_league_for(t.total)
       or (public.xp_league_for(t.total) = 'legend' and not exists (
             select 1 from public.xp_user_achievements ua where ua.user_id = t.user_id and ua.code = 'legend'))
    order by t.user_id
    for update
  loop
    _league := public.xp_league_for(_r.total);
    if _league <> _r.league_code then
      update public.traveller_xp t set league_code = _league, updated_at = now() where t.user_id = _r.user_id;
      insert into public.xp_events (user_id, kind, payload, quiet)
      values (_r.user_id,
        case when (select sort from public.xp_leagues where code = _league)
                > (select sort from public.xp_leagues where code = _r.league_code)
             then 'league_up' else 'league_down' end,
        jsonb_build_object('from', _r.league_code, 'to', _league, 'total', _r.total, 'recount', true),
        true);
      _n := _n + 1;
    end if;
    if _league = 'legend' then
      perform public.xp_unlock_achievement(_r.user_id, 'legend', true);
    end if;
  end loop;
  return _n;
end
$$;

-- ====================================================================
-- Карточка пользователя: блок «Опыт»
-- ====================================================================

-- Опыт человека для персонала: итог, лига, закрытый доступ, последние 20
-- строк журнала (как staff_xp_ledger) и сколько их всего; is_staff — человек
-- сотрудник (модератор ему опыт не меняет); limits — пределы смотрящего
-- модератора и сколько он уже потратил сегодня (по Бишкеку), у админа
-- unlimited. Путешественнику — moderator_only, и о себе тоже: журнал ему
-- не отдаётся.
create or replace function public.staff_xp_user(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _actor uuid := public.assert_moderator();
  _admin boolean := public.is_admin();
  _p public.profiles%rowtype;
  _day_start timestamptz := date_trunc('day', now() at time zone 'Asia/Bishkek') at time zone 'Asia/Bishkek';
  _total integer;
  _league text;
  _r public.xp_restrictions%rowtype;
begin
  select * into _p from public.profiles p where p.id = p_user;
  if not found then
    raise exception 'user_not_found: Пользователь не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  select t.total, t.league_code into _total, _league from public.traveller_xp t where t.user_id = p_user;
  select * into _r from public.xp_restrictions r where r.user_id = p_user;

  return jsonb_build_object(
    'user_id', p_user,
    'nick', _p.username,
    'name', _p.name,
    'total', coalesce(_total, 0),
    'league', coalesce(_league, 'bronze'),
    'is_staff', coalesce(_p.is_moderator, false) or coalesce(_p.is_admin, false),
    'viewer_id', _actor,
    'restrictions', jsonb_build_object(
      'battle_banned_until', _r.battle_banned_until,
      'battle_reason', _r.battle_reason,
      'battle_set_by_nick', (select p.username from public.profiles p where p.id = _r.battle_set_by),
      'claims_banned_until', _r.claims_banned_until,
      'claims_reason', _r.claims_reason,
      'claims_set_by_nick', (select p.username from public.profiles p where p.id = _r.claims_set_by)),
    'ledger', coalesce((
      select jsonb_agg(to_jsonb(l) order by l.id desc)
      from public.staff_xp_ledger(p_user, null, null, null, null, null, 20) l), '[]'::jsonb),
    'ledger_total', (select count(*) from public.xp_ledger l where l.user_id = p_user),
    'limits', jsonb_build_object(
      'unlimited', _admin,
      'action_max', coalesce((select r.amount from public.xp_rules r where r.code = 'moderator_action_max'), 500),
      'daily_max', coalesce((select r.amount from public.xp_rules r where r.code = 'moderator_daily_max'), 2000),
      -- Та же сумма, что считает staff_xp_adjust.
      'daily_used', (select coalesce(sum(abs(l.amount)), 0) from public.xp_ledger l
                     where l.actor_id = _actor and l.source = 'manual' and l.reverses_id is null
                       and l.created_at >= _day_start)));
end
$$;

-- ====================================================================
-- Настройки (только админ)
-- ====================================================================

-- Всё, что меняет /admin/xp/settings: все правила (с пределами), лиги, все
-- достижения (и выключенные), области батла и регионы каталога для связи.
create or replace function public.admin_xp_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return jsonb_build_object(
    'rules', coalesce((
      select jsonb_agg(jsonb_build_object('code', r.code, 'amount', r.amount, 'enabled', r.enabled,
          'kind', r.params ->> 'kind', 'params', r.params - 'kind' - 'sort')
        order by case r.params ->> 'kind' when 'earn' then 1 when 'claim' then 2 else 3 end,
          (r.params ->> 'sort')::int nulls last, r.code)
      from public.xp_rules r), '[]'::jsonb),
    'leagues', coalesce((
      select jsonb_agg(jsonb_build_object('code', l.code, 'sort', l.sort, 'threshold', l.threshold,
          'color_token', l.color_token, 'names', l.names, 'perks', l.perks) order by l.sort)
      from public.xp_leagues l), '[]'::jsonb),
    'achievements', coalesce((
      select jsonb_agg(jsonb_build_object('code', a.code, 'enabled', a.enabled, 'bonus', a.bonus,
          'rarity', a.rarity, 'names', a.names, 'descriptions', a.descriptions,
          'share_texts', a.share_texts, 'sort', a.sort) order by a.sort)
      from public.xp_achievements a), '[]'::jsonb),
    'battle_regions', coalesce((
      select jsonb_agg(jsonb_build_object('code', b.code, 'sort', b.sort, 'names', b.names,
          'region_id', b.region_id, 'is_city', b.is_city) order by b.sort)
      from public.battle_regions b), '[]'::jsonb),
    'regions', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name_ru', r.name_ru) order by r.name_ru)
      from public.regions r where r.country_code = 'KG'), '[]'::jsonb));
end
$$;

-- Правила: [{code, amount?, enabled?, params?}]. amount — целое ≥ 0;
-- пределы (kind = limit) не выключаются; params — только уже существующие
-- числовые параметры правила (число или список чисел той же длины), kind и
-- sort не меняются. Смена не пересчитывает прошлые начисления.
create or replace function public.admin_xp_save_rules(p_rules jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _item jsonb;
  _r public.xp_rules%rowtype;
  _amount integer;
  _enabled boolean;
  _params jsonb;
  _k text;
  _v jsonb;
  _e jsonb;
  _old jsonb := '[]'::jsonb;
  _new jsonb := '[]'::jsonb;
  _action_max integer;
  _daily_max integer;
begin
  perform public.assert_admin();
  perform public._xp_check_list(p_rules, array['amount', 'enabled', 'params'], 100);
  -- Два сохранения разом идут по очереди.
  perform 1 from public.xp_rules r order by r.code for update;

  for _item in select value from jsonb_array_elements(p_rules) loop
    select * into _r from public.xp_rules r where r.code = _item ->> 'code';
    if not found then
      raise exception 'xp_rule_unknown: Такого правила нет' using errcode = '22023', hint = 'xp_rule_unknown';
    end if;
    _amount := case when _item ? 'amount' then public._xp_int(_item -> 'amount', 0, 1000000) else _r.amount end;
    if _item ? 'enabled' then
      if jsonb_typeof(_item -> 'enabled') <> 'boolean' then
        raise exception 'xp_value_invalid: Включено — да или нет' using errcode = '22023', hint = 'xp_value_invalid';
      end if;
      _enabled := (_item ->> 'enabled')::boolean;
    else
      _enabled := _r.enabled;
    end if;
    if _r.params ->> 'kind' = 'limit' and not _enabled then
      raise exception 'xp_value_invalid: Предел не выключают' using errcode = '22023', hint = 'xp_value_invalid';
    end if;

    _params := _r.params;
    if _item ? 'params' then
      if jsonb_typeof(_item -> 'params') <> 'object' then
        raise exception 'xp_value_invalid: Параметры — объект' using errcode = '22023', hint = 'xp_value_invalid';
      end if;
      for _k, _v in select key, value from jsonb_each(_item -> 'params') loop
        if _k in ('kind', 'sort') or not (_r.params ? _k) then
          raise exception 'xp_value_invalid: У правила нет такого параметра' using errcode = '22023', hint = 'xp_value_invalid';
        end if;
        if jsonb_typeof(_r.params -> _k) = 'number' then
          _v := to_jsonb(public._xp_int(_v, 0, 1000000));
        elsif jsonb_typeof(_r.params -> _k) = 'array' then
          if jsonb_typeof(_v) <> 'array' or jsonb_array_length(_v) <> jsonb_array_length(_r.params -> _k) then
            raise exception 'xp_value_invalid: Список той же длины' using errcode = '22023', hint = 'xp_value_invalid';
          end if;
          for _e in select value from jsonb_array_elements(_v) loop
            -- Месяцы зимнего похода — 1…12.
            if _k = 'months' then
              perform public._xp_int(_e, 1, 12);
            else
              perform public._xp_int(_e, 0, 1000000);
            end if;
          end loop;
        else
          raise exception 'xp_value_invalid: Этот параметр не меняют' using errcode = '22023', hint = 'xp_value_invalid';
        end if;
        _params := jsonb_set(_params, array[_k], _v);
      end loop;
    end if;

    if _amount <> _r.amount or _enabled <> _r.enabled or _params <> _r.params then
      update public.xp_rules r set amount = _amount, enabled = _enabled, params = _params where r.code = _r.code;
      _old := _old || jsonb_build_array(jsonb_build_object('code', _r.code, 'amount', _r.amount,
        'enabled', _r.enabled, 'params', _r.params - 'kind' - 'sort'));
      _new := _new || jsonb_build_array(jsonb_build_object('code', _r.code, 'amount', _amount,
        'enabled', _enabled, 'params', _params - 'kind' - 'sort'));
    end if;
  end loop;

  -- Пределы вместе: за одно действие ≥ 1, в сутки — не меньше, чем за одно
  -- действие; модератор меняет опыт заявки на ±0…100 %.
  select r.amount into _action_max from public.xp_rules r where r.code = 'moderator_action_max';
  select r.amount into _daily_max from public.xp_rules r where r.code = 'moderator_daily_max';
  if _action_max < 1 or _daily_max < _action_max
     or exists (select 1 from public.xp_rules r where r.code = 'claim_adjust_percent' and r.amount > 100)
     or exists (select 1 from public.xp_rules r where r.code in ('claims_per_week', 'claims_pending_max',
                  'claim_place_per_year', 'battle_top_per_region') and r.amount < 1) then
    raise exception 'xp_value_invalid: Пределы не сходятся' using errcode = '22023', hint = 'xp_value_invalid';
  end if;
  -- Высоты по порядку: у тура «высокая» выше «от высоты»; заявки 3000 < 4000 <
  -- 5000, «озеро» — не выше первой; месяцы зимнего похода не повторяются.
  if exists (select 1 from public.xp_rules r where r.code = 'tour_altitude'
             and (r.params ->> 'high_altitude')::int <= (r.params ->> 'min_altitude')::int)
     or (select (r.params ->> 'min_altitude')::int from public.xp_rules r where r.code = 'claim_3000')
        >= (select (r.params ->> 'min_altitude')::int from public.xp_rules r where r.code = 'claim_4000')
     or (select (r.params ->> 'min_altitude')::int from public.xp_rules r where r.code = 'claim_4000')
        >= (select (r.params ->> 'min_altitude')::int from public.xp_rules r where r.code = 'claim_5000')
     or (select (r.params ->> 'below_altitude')::int from public.xp_rules r where r.code = 'claim_base')
        > (select (r.params ->> 'min_altitude')::int from public.xp_rules r where r.code = 'claim_3000')
     or exists (select 1 from public.xp_rules r where r.code = 'claim_winter'
                and (select count(distinct m.value) from jsonb_array_elements(r.params -> 'months') m)
                    <> jsonb_array_length(r.params -> 'months')) then
    raise exception 'xp_value_invalid: Высоты или месяцы не по порядку' using errcode = '22023', hint = 'xp_value_invalid';
  end if;

  if jsonb_array_length(_new) > 0 then
    perform public.log_admin_action('xp.rules', 'xp_settings', null,
      jsonb_build_object('rules', _old), jsonb_build_object('rules', _new));
  end if;
  return public.admin_xp_settings();
end
$$;

-- Лиги: [{code, threshold?, names?, color_token?, perks?}]. Набор лиг не
-- меняется (их коды знает сайт). Пороги строго возрастают по порядку лиг, у
-- bronze — 0. perks — только известные награды; не названные остаются.
-- Смена порогов пересчитывает лигу каждого по текущему итогу тихо
-- (xp_recount_leagues), прошлые начисления не трогает. p_dry_run — ничего не
-- записать, а ответить {preview: {changed, up, down, new_legends}}: у скольких
-- людей сменится лига и сколько впервые попадут в «Легенду» (её достижение
-- при возврате порогов не снимается) — админ подтверждает это до сохранения.
drop function if exists public.admin_xp_save_leagues(jsonb);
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
  perform public._xp_check_list(p_leagues, array['threshold', 'names', 'color_token', 'perks'], 20);
  -- Сначала итоги людей (никто не начислит опыт по старым порогам, пока
  -- меняются пороги), потом лиги — тот же порядок, что у xp_award: итог,
  -- затем ссылка на лигу. no key update не мешает этой ссылке.
  lock table public.traveller_xp in exclusive mode;
  perform 1 from public.xp_leagues l order by l.code for no key update;

  select jsonb_object_agg(l.code, jsonb_build_object('sort', l.sort, 'threshold', l.threshold,
      'color_token', l.color_token, 'names', l.names, 'perks', l.perks))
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
    if _item ? 'names' then
      _row := jsonb_set(_row, '{names}', public._xp_texts(_item -> 'names', 60));
    end if;
    if _item ? 'color_token' then
      if jsonb_typeof(_item -> 'color_token') <> 'string' or _item ->> 'color_token' !~ '^--league-[a-z0-9-]{1,30}$' then
        raise exception 'xp_value_invalid: Цвет — токен лиги' using errcode = '22023', hint = 'xp_value_invalid';
      end if;
      _row := jsonb_set(_row, '{color_token}', _item -> 'color_token');
    end if;
    if _item ? 'perks' then
      if jsonb_typeof(_item -> 'perks') <> 'object' then
        raise exception 'xp_value_invalid: Награды — объект' using errcode = '22023', hint = 'xp_value_invalid';
      end if;
      for _k, _v in select key, value from jsonb_each(_item -> 'perks') loop
        if _k = 'esim_percent' then
          _v := to_jsonb(public._xp_int(_v, 0, 100));
        elsif _k in ('organizer_discounts', 'experienced_badge', 'special_frame') then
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
    names = _cur -> l.code -> 'names',
    color_token = _cur -> l.code ->> 'color_token',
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

-- Достижения: [{code, enabled?, bonus?, names?, descriptions?, share_texts?}].
-- Условие (когда выдаётся) — код, его здесь нет; редкость и порядок тоже не
-- меняются. Новый бонус — для тех, кто получит достижение потом.
create or replace function public.admin_xp_save_achievements(p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _item jsonb;
  _a public.xp_achievements%rowtype;
  _enabled boolean;
  _bonus integer;
  _names jsonb;
  _descriptions jsonb;
  _share jsonb;
  _old jsonb := '[]'::jsonb;
  _new jsonb := '[]'::jsonb;
begin
  perform public.assert_admin();
  perform public._xp_check_list(p_items, array['enabled', 'bonus', 'names', 'descriptions', 'share_texts'], 100);
  perform 1 from public.xp_achievements a order by a.code for no key update;

  for _item in select value from jsonb_array_elements(p_items) loop
    select * into _a from public.xp_achievements a where a.code = _item ->> 'code';
    if not found then
      raise exception 'xp_achievement_unknown: Такого достижения нет' using errcode = '22023', hint = 'xp_achievement_unknown';
    end if;
    if _item ? 'enabled' then
      if jsonb_typeof(_item -> 'enabled') <> 'boolean' then
        raise exception 'xp_value_invalid: Включено — да или нет' using errcode = '22023', hint = 'xp_value_invalid';
      end if;
      _enabled := (_item ->> 'enabled')::boolean;
    else
      _enabled := _a.enabled;
    end if;
    _bonus := case when _item ? 'bonus' then public._xp_int(_item -> 'bonus', 0, 100000) else _a.bonus end;
    _names := case when _item ? 'names' then public._xp_texts(_item -> 'names', 60) else _a.names end;
    _descriptions := case when _item ? 'descriptions' then public._xp_texts(_item -> 'descriptions', 200)
                          else _a.descriptions end;
    _share := case when _item ? 'share_texts' then public._xp_texts(_item -> 'share_texts', 280) else _a.share_texts end;

    if _enabled <> _a.enabled or _bonus <> _a.bonus or _names <> _a.names
       or _descriptions <> _a.descriptions or _share <> _a.share_texts then
      update public.xp_achievements a set enabled = _enabled, bonus = _bonus, names = _names,
        descriptions = _descriptions, share_texts = _share
      where a.code = _a.code;
      _old := _old || jsonb_build_array(jsonb_build_object('code', _a.code, 'enabled', _a.enabled,
        'bonus', _a.bonus, 'names', _a.names, 'descriptions', _a.descriptions, 'share_texts', _a.share_texts));
      _new := _new || jsonb_build_array(jsonb_build_object('code', _a.code, 'enabled', _enabled,
        'bonus', _bonus, 'names', _names, 'descriptions', _descriptions, 'share_texts', _share));
    end if;
  end loop;

  if jsonb_array_length(_new) > 0 then
    perform public.log_admin_action('xp.achievements', 'xp_settings', null,
      jsonb_build_object('achievements', _old), jsonb_build_object('achievements', _new));
  end if;
  return public.admin_xp_settings();
end
$$;

-- Связь областей батла с регионами каталога: [{code, region_id | null}].
-- Миграция ядра нашла её по названиям; не нашлась — ставит админ (docs/xp.md).
-- У городов связи нет; один регион — одной области.
create or replace function public.admin_xp_save_battle_regions(p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _item jsonb;
  _b public.battle_regions%rowtype;
  _region uuid;
  _map jsonb := '{}'::jsonb;
  _old jsonb := '[]'::jsonb;
  _new jsonb := '[]'::jsonb;
begin
  perform public.assert_admin();
  perform public._xp_check_list(p_items, array['region_id'], 20);
  perform 1 from public.battle_regions b order by b.code for no key update;

  -- Сначала проверить всё (_map: код → регион или null), потом записать:
  -- две области могут поменяться регионами за одно сохранение.
  for _item in select value from jsonb_array_elements(p_items) loop
    select * into _b from public.battle_regions b where b.code = _item ->> 'code';
    if not found then
      raise exception 'xp_value_invalid: Такой области батла нет' using errcode = '22023', hint = 'xp_value_invalid';
    end if;
    if not (_item ? 'region_id') then
      -- Без ключа не «не менять», а ошибка: null явно отвязывает область.
      raise exception 'xp_value_invalid: Укажите region_id (null — отвязать)' using errcode = '22023', hint = 'xp_value_invalid';
    elsif jsonb_typeof(_item -> 'region_id') = 'null' then
      _region := null;
    else
      begin
        _region := (_item ->> 'region_id')::uuid;
      exception when invalid_text_representation then
        raise exception 'xp_value_invalid: Такого региона нет' using errcode = '22023', hint = 'xp_value_invalid';
      end;
      if _b.is_city or not exists (select 1 from public.regions r where r.id = _region and r.country_code = 'KG') then
        raise exception 'xp_value_invalid: У города нет региона каталога, или такого региона нет'
          using errcode = '22023', hint = 'xp_value_invalid';
      end if;
    end if;
    _map := _map || jsonb_build_object(_b.code, _region);
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object('code', b.code, 'region_id', b.region_id) order by b.sort), '[]'::jsonb),
    coalesce(jsonb_agg(jsonb_build_object('code', b.code, 'region_id', _map -> b.code) order by b.sort), '[]'::jsonb)
  into _old, _new
  from public.battle_regions b
  where _map ? b.code and b.region_id is distinct from (_map ->> b.code)::uuid;

  update public.battle_regions b set region_id = null
  where _map ? b.code and b.region_id is distinct from (_map ->> b.code)::uuid;
  begin
    update public.battle_regions b set region_id = (_map ->> b.code)::uuid
    where _map ? b.code and _map ->> b.code is not null;
  exception when unique_violation then
    raise exception 'xp_value_invalid: Этот регион уже связан с другой областью' using errcode = '22023', hint = 'xp_value_invalid';
  end;

  if jsonb_array_length(_new) > 0 then
    perform public.log_admin_action('xp.battle_regions', 'xp_settings', null,
      jsonb_build_object('battle_regions', _old), jsonb_build_object('battle_regions', _new));
  end if;
  return public.admin_xp_settings();
end
$$;

-- ====================================================================
-- Сводка (только админ)
-- ====================================================================

-- /admin/xp: люди по лигам; начисления за 7 дней по источникам; очередь
-- заявок на походы; топ персонала за 30 дней по решениям заявок, затем по
-- ручным действиям; участники батла по областям — когда есть таблица батла
-- (задача батла), иначе нули и battle = false.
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
               from (select battle_region, count(*) as n from public.battle_participants group by battle_region) s'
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

-- ====================================================================
-- Права на функции
-- ====================================================================
do $$
declare
  _f text;
begin
  -- Внутренние: только другие функции базы.
  foreach _f in array array[
    'public.xp_recount_leagues()',
    'public._xp_int(jsonb, integer, integer)',
    'public._xp_texts(jsonb, integer)',
    'public._xp_check_list(jsonb, text[], integer)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', _f);
  end loop;

  -- Сайт, только вошедший (каждая проверяет роль сама).
  foreach _f in array array[
    'public.staff_xp_user(uuid)',
    'public.admin_xp_settings()',
    'public.admin_xp_save_rules(jsonb)',
    'public.admin_xp_save_leagues(jsonb, boolean)',
    'public.admin_xp_save_achievements(jsonb)',
    'public.admin_xp_save_battle_regions(jsonb)',
    'public.admin_xp_summary()'
  ] loop
    execute format('revoke all on function %s from public, anon', _f);
    execute format('grant execute on function %s to authenticated', _f);
  end loop;
end $$;

insert into public.cc_migration_marks(name) values ('20261207120000_cc_xp_admin') on conflict do nothing;
