-- Приглашения, доставка событий опыта и страница достижения (docs/xp.md;
-- ТЗ «Опыт, лиги, достижения и Батл областей», разделы 5.4, 7 «inviter»,
-- 12.2, 12.3, 15; задача 11 плана).
--
-- 1) Приглашения. Ссылка /u/<ник>?ref=1 переживает вход и регистрацию (сайт
--    помнит ник); новый аккаунт в первые 24 часа один раз пишет, кто его
--    пригласил: set_invited_by → profiles.invited_by. Когда у приглашённого
--    появляется первая действующая строка журнала tour_completed (её пишет
--    задача 5), пригласившему — friend_trip +100 (source 'invite', source_ref —
--    id приглашённого), не больше 10 в календарный месяц по Бишкеку. Отмена
--    единственного тура приглашённого отменяет и friend_trip: повторная смена
--    статуса заявки даёт итог как после одного прохода. «inviter» — когда 3
--    приглашённых прошли тур.
-- 2) Доставка xp_events: xp_events_deliver() (pg_cron «xp-events-deliver» раз
--    в 5 минут) кладёт событие в колокольчик (social_notifications, kind 'xp'),
--    Telegram (telegram_social_notifications, kind 'xp') и push
--    (push_notifications, kind 'xp') по настройкам человека: переключатель
--    «Батл и опыт» (profiles.notify_xp), флаг battle, бот и «Друзья и поездки в
--    Telegram», подписка браузера. Тихие (quiet) не доставляются. О батле
--    (battle_*) — не чаще одного за 24 часа. Ошибка — в app_errors (source
--    'db'), событие ждёт следующего запуска; после пятой попытки — failed.
--    Очередь — admin_xp_events_health() для /admin/health.
-- 3) Страница /u/<ник>/a/<код>: get_achievement_page — только если раздел
--    «Достижения» открыт всем, достижение получено и включено, аккаунт
--    активен, флаг battle пускает зрителя, блокировки нет; иначе null (сайт
--    отвечает 404 без подробностей). Превью — заранее нарисованные картинки
--    без ника (public/og/achievements, docs/xp.md).

-- ====================================================================
-- Столбцы
-- ====================================================================

-- Кто пригласил: пишет только set_invited_by (права на update у profiles —
-- по столбцам, этих в списке нет). Удалённый пригласивший — null.
alter table public.profiles
  add column if not exists invited_by uuid references public.profiles (id) on delete set null,
  -- «Батл и опыт» в настройках уведомлений: все каналы сразу.
  add column if not exists notify_xp boolean not null default true;
create index if not exists profiles_invited_by_idx on public.profiles (invited_by) where invited_by is not null;

-- Итог доставки события: sent — ушло хотя бы в колокольчик; skipped — не
-- положено (выключено, флаг, предел батла, неактивный аккаунт); failed — пять
-- ошибок подряд. delivered_at ставится во всех трёх случаях.
alter table public.xp_events
  add column if not exists delivery text check (delivery in ('sent', 'skipped', 'failed')),
  add column if not exists delivery_attempts integer not null default 0,
  add column if not exists delivery_error text check (char_length(delivery_error) <= 500);
create index if not exists xp_events_delivered_idx on public.xp_events (delivered_at) where delivered_at is not null;
create index if not exists xp_events_battle_sent_idx on public.xp_events (user_id, delivered_at)
  where delivery = 'sent' and kind like 'battle\_%';

-- Ошибки базы (доставка событий) — в общий журнал ошибок (docs/errors.md).
alter table public.app_errors drop constraint if exists app_errors_source_check;
alter table public.app_errors add constraint app_errors_source_check
  check (source in ('client', 'ssr', 'edge', 'db'));

-- Новый вид у колокольчика, у Telegram-очереди соцсети и у push.
alter table public.social_notifications drop constraint if exists social_notifications_kind_check;
alter table public.social_notifications add constraint social_notifications_kind_check
  check (kind in ('friend_request', 'friend_accepted', 'go_with_you', 'wish_match',
    'trip_invite', 'trip_join_request', 'trip_member_joined', 'trip_member_left', 'trip_booking_sent',
    'trip_status', 'seat_free', 'xp'));
alter table public.telegram_social_notifications drop constraint if exists telegram_social_notifications_kind_check;
alter table public.telegram_social_notifications add constraint telegram_social_notifications_kind_check
  check (kind in ('friend_request', 'trip_invite', 'trip_join_request', 'trip_member_joined', 'trip_status', 'xp'));
alter table public.push_notifications drop constraint if exists push_notifications_kind_check;
alter table public.push_notifications add constraint push_notifications_kind_check
  check (kind in ('booking_accepted', 'booking_rejected', 'booking_cancelled', 'chat_message',
    'trip_reminder', 'seat_free', 'test', 'xp'));

-- ====================================================================
-- Флаг battle для человека (как _push_allowed для web_push): off — никого,
-- staff — администраторов и модераторов, percent и all — всех (долю решает
-- страница). Гость (null) — только percent и all.
-- ====================================================================
create or replace function public._xp_battle_allowed(_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case coalesce((select f.audience from public.site_flags f where f.key = 'battle'), 'off')
    when 'off' then false
    when 'staff' then _uid is not null and exists (select 1 from public.profiles p
      where p.id = _uid and (p.is_moderator or p.is_admin) and p.status = 'active')
    else true
  end
$$;

-- ====================================================================
-- 1) Приглашения
-- ====================================================================

-- Кто пригласил: сам себе, один раз, только в первые 24 часа после создания
-- аккаунта, не себя, не заблокированного и не того, с кем блокировка, и без
-- круга (A пригласил B, B — A: друг другу friend_trip). true — записано;
-- false — нет (сайт ничего не показывает: ссылка просто не сработала). Если
-- первый тур уже в журнале (завершён до того, как ссылку отправили), friend_trip
-- начисляется сразу: триггер на журнале его уже не увидит.
create or replace function public.set_invited_by(p_nick text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _me public.profiles%rowtype;
  _nick text := lower(ltrim(btrim(coalesce(p_nick, '')), '@'));
  _inviter uuid;
begin
  -- Все записи по очереди: два новых аккаунта, называющие друг друга
  -- одновременно, не обойдут проверку круга. Регистраций мало — ждать некому.
  perform pg_advisory_xact_lock(hashtextextended('xp_invite_link', 0));
  select * into _me from public.profiles p where p.id = _uid for update;
  if _me.invited_by is not null or _me.created_at < now() - interval '24 hours' or _nick = '' then
    return false;
  end if;
  select p.id into _inviter from public.profiles p
  where lower(p.username) = _nick and p.status = 'active'
  limit 1;
  if _inviter is null or _inviter = _uid or not public.is_active_user(_inviter)
     or public._blocked_pair(_uid, _inviter) then
    return false;
  end if;
  -- Круг: я уже есть среди тех, кто пригласил пригласившего (по цепочке).
  if exists (
    with recursive up(id, depth) as (
      select _inviter, 0
      union all
      select p.invited_by, u.depth + 1
      from public.profiles p join up u on p.id = u.id
      where p.invited_by is not null and u.depth < 100)
    select 1 from up where up.id = _uid) then
    return false;
  end if;
  update public.profiles p set invited_by = _inviter where p.id = _uid;
  if exists (select 1 from public.xp_ledger l
             where l.user_id = _uid and l.rule_code = 'tour_completed'
               and l.reverses_id is null and l.reversed_by is null) then
    perform public._xp_invite_award(_uid, _inviter, false);
  end if;
  return true;
end
$$;

-- Приглашённые, у которых есть действующий пройденный тур.
create or replace function public._xp_invitees_travelled(_inviter uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::int from public.profiles p
  where p.invited_by = _inviter
    and exists (select 1 from public.xp_ledger l
                where l.user_id = p.id and l.rule_code = 'tour_completed'
                  and l.reverses_id is null and l.reversed_by is null)
$$;

-- friend_trip пригласившему за приглашённого (не больше max_per_month за
-- календарный месяц по Бишкеку, под блокировкой на пригласившего), «inviter»
-- после трёх приглашённых с туром.
create or replace function public._xp_invite_award(_invitee uuid, _inviter uuid, _quiet boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _rule public.xp_rules%rowtype;
  _max integer;
  _month timestamptz;
begin
  if _inviter is null or not public.is_active_user(_inviter) then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('xp_invite:' || _inviter::text, 0));

  select * into _rule from public.xp_rules r where r.code = 'friend_trip';
  if found and _rule.enabled and _rule.amount > 0 then
    _max := coalesce((_rule.params ->> 'max_per_month')::int, 10);
    _month := date_trunc('month', now() at time zone 'Asia/Bishkek') at time zone 'Asia/Bishkek';
    if (select count(*) from public.xp_ledger l
        where l.user_id = _inviter and l.source = 'invite' and l.rule_code = 'friend_trip'
          and l.reverses_id is null and l.reversed_by is null and l.created_at >= _month) < _max then
      perform public.xp_award(_inviter, _rule.amount, 'invite', _invitee::text, 'friend_trip',
        null, null, null, _quiet);
    end if;
  end if;

  if public._xp_invitees_travelled(_inviter) >= 3 then
    perform public.xp_unlock_achievement(_inviter, 'inviter', _quiet);
  end if;
end
$$;

-- Триггер на xp_ledger: первая действующая строка tour_completed приглашённого
-- → _xp_invite_award; отменили последнюю такую строку → friend_trip отменяется.
create or replace function public._xp_ledger_invites()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _quiet boolean := new.source = 'backfill';
begin
  if new.rule_code <> 'tour_completed' or new.reverses_id is not null then
    return null;
  end if;
  -- Другая действующая строка тура у этого человека — это не первый тур
  -- (или отмена не последнего).
  if exists (select 1 from public.xp_ledger l
             where l.user_id = new.user_id and l.rule_code = 'tour_completed' and l.id <> new.id
               and l.reverses_id is null and l.reversed_by is null) then
    return null;
  end if;

  if tg_op = 'UPDATE' then
    if old.reversed_by is null and new.reversed_by is not null then
      perform public.xp_reverse_source('invite', new.user_id::text, null, _quiet);
    end if;
    return null;
  end if;

  perform public._xp_invite_award(new.user_id,
    (select p.invited_by from public.profiles p where p.id = new.user_id), _quiet);
  return null;
end
$$;

drop trigger if exists xp_ledger_invites on public.xp_ledger;
create trigger xp_ledger_invites
  after insert or update of reversed_by on public.xp_ledger
  for each row execute function public._xp_ledger_invites();

-- ====================================================================
-- 2) Доставка событий
-- ====================================================================

-- «Батл и опыт»: включить или выключить все каналы сразу. Новое значение.
create or replace function public.set_xp_notify(p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _on boolean;
begin
  update public.profiles p set notify_xp = coalesce(p_on, p.notify_xp)
  where p.id = _uid
  returning p.notify_xp into _on;
  return _on;
end
$$;

-- То, что нужно текстам всех трёх каналов: ключи payload события, его вид, страница
-- (без языка), названия достижения, лиги и области на трёх языках.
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
                                   'days_left', 'points_needed')), '{}'::jsonb)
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

-- Одно событие в три канала. true — ушло в колокольчик.
create or replace function public._xp_event_send(_e public.xp_events)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _data jsonb := public._xp_event_data(_e);
  _a public.telegram_accounts%rowtype;
  _lang text;
begin
  insert into public.social_notifications (recipient_id, kind, data)
  values (_e.user_id, 'xp', _data);

  select * into _a from public.telegram_accounts a where a.user_id = _e.user_id;
  if found and _a.chat_id is not null and _a.bot_can_message and _a.notify_social and _a.bot_blocked_at is null then
    _lang := coalesce((select p.preferred_language from public.profiles p where p.id = _e.user_id), 'ru');
    insert into public.telegram_social_notifications (dedupe_key, kind, user_id, chat_id, lang, data)
    values ('xp:' || _e.id, 'xp', _e.user_id, _a.chat_id,
      case when _lang in ('ru', 'en', 'ky') then _lang else 'ru' end, _data)
    on conflict (dedupe_key) do nothing;
  end if;

  perform public._push_enqueue(_e.user_id, 'xp', 'xp', 'push:xp:' || _e.id, _data);
end
$$;

-- Задание «xp-events-deliver»: следующие события (не тихие, не доставленные)
-- по очереди. {sent, skipped, failed, errors}.
create or replace function public.xp_events_deliver(p_limit integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _e public.xp_events%rowtype;
  _p public.profiles%rowtype;
  _sent integer := 0;
  _skipped integer := 0;
  _failed integer := 0;
  _errors integer := 0;
  _err text;
begin
  for _e in
    select * from public.xp_events e
    where e.delivered_at is null and not e.quiet
    order by e.id
    limit greatest(coalesce(p_limit, 200), 1)
    for update skip locked
  loop
    select * into _p from public.profiles p where p.id = _e.user_id;
    if not found or not public.is_active_user(_e.user_id) or not _p.notify_xp
       or not public._xp_battle_allowed(_e.user_id)
       or (_e.kind like 'battle\_%' and exists (
         select 1 from public.xp_events x
         where x.user_id = _e.user_id and x.delivery = 'sent' and x.kind like 'battle\_%'
           and x.delivered_at > now() - interval '24 hours')) then
      update public.xp_events x set delivered_at = now(), delivery = 'skipped' where x.id = _e.id;
      _skipped := _skipped + 1;
      continue;
    end if;

    begin
      perform public._xp_event_send(_e);
      update public.xp_events x set delivered_at = now(), delivery = 'sent', delivery_error = null
      where x.id = _e.id;
      _sent := _sent + 1;
    exception when others then
      _err := left(sqlstate || ' ' || sqlerrm, 500);
      _errors := _errors + 1;
      update public.xp_events x set
        delivery_attempts = x.delivery_attempts + 1,
        delivery_error = _err,
        delivered_at = case when x.delivery_attempts + 1 >= 5 then now() end,
        delivery = case when x.delivery_attempts + 1 >= 5 then 'failed' end
      where x.id = _e.id;
      if _e.delivery_attempts + 1 >= 5 then
        _failed := _failed + 1;
      end if;
      insert into public.app_errors (source, fingerprint, message, user_id)
      values ('db', 'xp_events_deliver', left('xp_events ' || _e.id || ' (' || _e.kind || '): ' || _err, 500),
        (select u.id from auth.users u where u.id = _e.user_id));
    end;
  end loop;
  return jsonb_build_object('sent', _sent, 'skipped', _skipped, 'failed', _failed, 'errors', _errors);
end
$$;

-- Очередь событий для /admin/health (только администратор).
create or replace function public.admin_xp_events_health()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _out jsonb;
begin
  perform public.assert_admin();
  select jsonb_build_object(
    'pending', count(*) filter (where e.delivered_at is null),
    'retrying', count(*) filter (where e.delivered_at is null and e.delivery_attempts > 0),
    'oldest_pending_at', min(e.created_at) filter (where e.delivered_at is null),
    'oldest_pending_sec', floor(extract(epoch from now() - min(e.created_at) filter (where e.delivered_at is null)))::bigint)
  into _out
  from public.xp_events e
  where e.delivered_at is null and not e.quiet;

  return _out || (
    select jsonb_build_object(
      'delivered_24h', count(*) filter (where e.delivery = 'sent'),
      'skipped_24h', count(*) filter (where e.delivery = 'skipped'),
      'failed_24h', count(*) filter (where e.delivery = 'failed'),
      'failed_1h', count(*) filter (where e.delivery = 'failed' and e.delivered_at > now() - interval '1 hour'))
    from public.xp_events e
    where e.delivered_at > now() - interval '24 hours'
  ) || (
    select jsonb_build_object('last_error', left(a.message, 300), 'last_error_at', a.created_at)
    from (select 1) one
    left join lateral (
      select x.message, x.created_at from public.app_errors x
      where x.source = 'db' and x.fingerprint = 'xp_events_deliver'
      order by x.created_at desc limit 1) a on true
  ) || jsonb_build_object('quiet_undelivered', (
    select count(*) from public.xp_events e where e.delivered_at is null and e.quiet));
end
$$;

-- ====================================================================
-- 3) Страница достижения /u/<ник>/a/<код>
-- ====================================================================
-- Только раздел «Достижения», открытый всем (не друзьям: страницу и её
-- превью видит кто угодно по ссылке), полученное включённое достижение,
-- активный аккаунт с ником, флаг battle для зрителя, без блокировки. Иначе
-- null — без подробностей, почему. Без опыта и id человека: ник, имя,
-- аватар, лига — то, что и так видно на открытом профиле.
create or replace function public.get_achievement_page(p_username text, p_code text, p_lang text default 'ru')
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
  if _at is null then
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

-- ====================================================================
-- Права
-- ====================================================================
do $$
declare
  _f text;
begin
  foreach _f in array array[
    'public._xp_battle_allowed(uuid)',
    'public._xp_invitees_travelled(uuid)',
    'public._xp_invite_award(uuid, uuid, boolean)',
    'public._xp_ledger_invites()',
    'public._xp_event_data(public.xp_events)',
    'public._xp_event_send(public.xp_events)',
    'public.xp_events_deliver(integer)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', _f);
  end loop;

  foreach _f in array array[
    'public.set_invited_by(text)',
    'public.set_xp_notify(boolean)',
    'public.admin_xp_events_health()'
  ] loop
    execute format('revoke all on function %s from public, anon', _f);
    execute format('grant execute on function %s to authenticated', _f);
  end loop;

  execute 'revoke all on function public.get_achievement_page(text, text, text) from public';
  execute 'grant execute on function public.get_achievement_page(text, text, text) to anon, authenticated';
  execute 'grant execute on function public.xp_events_deliver(integer) to service_role';
end $$;

-- Раз в 5 минут: доставить, затем разбудить push-notify и telegram-notify
-- (их задания и так идут каждую минуту). Где есть pg_cron (не на стендах e2e
-- и SQL-тестов).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute 'select cron.unschedule(jobid) from cron.job where jobname = $1' using 'xp-events-deliver';
    execute $cron$ select cron.schedule('xp-events-deliver', '*/5 * * * *',
      'select public.xp_events_deliver(); select public.push_notify_kick(); select public.telegram_notify_kick()') $cron$;
  else
    raise notice 'pg_cron is not installed: xp_events_deliver() runs only when called (docs/xp.md)';
  end if;
end
$$;

insert into public.cc_migration_marks(name) values ('20261207160000_cc_xp_invites_notify') on conflict do nothing;
