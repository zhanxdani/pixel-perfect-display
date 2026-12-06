-- Опыт сам: за пройденные туры, отзывы, конкурсы и поездки вместе, достижения
-- за них и опыт задним числом (docs/xp.md, «Опыт за туры, отзывы и конкурсы»;
-- ТЗ «Опыт, лиги, достижения и Батл областей», 5.1, 7, 13, 18; задача 5 плана).
--
-- Кто отметил заявку «состоялась», запоминает xp_booking_completions (новый
-- триггер на bookings, защищённые функции заявок не меняются). Отметка
-- организатора или админа — опыт сразу; туриста — через 7 дней, если
-- организатор не оспорил (organizer_xp_dispute; ему письмо и сообщение в
-- Telegram xp_tourist_completed со ссылкой «Оспорить»). Задание pg_cron
-- xp-award-due раз в час начисляет отметки, срок которых подошёл.
--
-- Начисляет одна функция сверки _xp_sync_user: она считает, что человеку
-- положено сейчас (туры, отзывы, конкурсы, поездки вместе, достижения), и
-- приводит журнал к этому: недостающее начисляет через xp_award, лишнее
-- отменяет через xp_reverse. Поэтому повторная смена статуса заявки и её
-- удаление дают итог как после одного прохода (Review Focus 1), а опыт задним
-- числом (xp_backfill) — та же сверка для всех, тихо. Триггеры на bookings,
-- reviews, contest_entries и contests лишь зовут сверку для тех, кого
-- изменение касается; защищённые функции заявок и конкурсов не меняются.
--
--   таблицы:  xp_booking_completions, xp_auto_achievements
--   внутри:   _xp_tour_facts, _xp_user_tours, _xp_auto_earned, _xp_auto_deserved,
--             _xp_sync_user, _xp_booking_users, _xp_notify_tourist_mark,
--             триггеры bookings_xp_auto, reviews_xp_auto, contest_entries_xp_auto,
--             contests_xp_auto
--   сайт:     organizer_xp_marks, organizer_xp_dispute, xp_backfill (админ)
--   задание:  xp_award_due (service_role, pg_cron xp-award-due)
--   ещё:      вид xp_tourist_completed в booking_emails и telegram_notifications,
--             claim-функции отдают его только с p_xp_marks

-- ====================================================================
-- Таблицы
-- ====================================================================

-- Кто и когда отметил заявку «состоялась». Строка есть, пока заявка в
-- completed: заявка ушла из completed — строка удаляется, отметка снова —
-- новая строка. award_after — с какого момента отметка даёт опыт (у туриста —
-- через tourist_mark_delay_days дней), awarded_at — когда опыт начислен,
-- disputed_at — организатор оспорил отметку туриста (опыта не будет).
create table public.xp_booking_completions (
  booking_id uuid primary key references public.bookings (id) on delete cascade,
  marked_by_role text not null check (marked_by_role in ('organizer', 'tourist', 'admin')),
  marked_by uuid references public.profiles (id) on delete set null,
  marked_at timestamptz not null default now(),
  award_after timestamptz not null,
  disputed_at timestamptz,
  disputed_by uuid references public.profiles (id) on delete set null,
  dispute_note text check (char_length(dispute_note) <= 500),
  awarded_at timestamptz
);
create index xp_booking_completions_due_idx on public.xp_booking_completions (award_after)
  where marked_by_role = 'tourist' and awarded_at is null and disputed_at is null;

-- Достижения, которые выдала сверка (туры, отзывы, конкурсы, поездки вместе).
-- Только их сверка и снимает, когда условие больше не выполнено; достижение,
-- которое выдал другой источник (заявка на поход), остаётся. Другой источник,
-- который сам подтвердил достижение, удаляет его строку здесь.
create table public.xp_auto_achievements (
  user_id uuid not null references public.profiles (id) on delete cascade,
  code text not null references public.xp_achievements (code) on update cascade on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, code)
);

alter table public.xp_booking_completions enable row level security;
alter table public.xp_auto_achievements enable row level security;
revoke all on public.xp_booking_completions from anon, authenticated;
revoke all on public.xp_auto_achievements from anon, authenticated;

-- ====================================================================
-- Что положено человеку
-- ====================================================================

-- Тур для правил опыта: «Вокруг света» (вид type-agencies), многодневный,
-- высшая точка мест в Кыргызстане, области батла (без городов), теги мест
-- (issyk_kul, son_kul). У тура «Вокруг света» высоты, областей и тегов нет
-- (ТЗ, 18.2). Многодневный — duration_hours больше (min_days − 1) суток; без
-- часов — дней в программе не меньше min_days или ночей маршрута не меньше
-- min_days − 1.
create or replace function public._xp_tour_facts(p_tour uuid)
returns table (is_world boolean, multiday boolean, max_altitude integer, regions text[], tags text[])
language sql
stable
security definer
set search_path = public
as $$
  with w as (
    select exists (
      select 1 from public.tour_categories tc join public.categories c on c.id = tc.category_id
      where tc.tour_id = p_tour and c.slug = 'type-agencies') as is_world
  ), d as (
    select greatest(coalesce((select (r.params ->> 'min_days')::integer from public.xp_rules r
      where r.code = 'tour_multiday'), 2), 1) as min_days
  )
  select w.is_world,
    case when t.duration_hours is not null then t.duration_hours > 24 * (d.min_days - 1)
      else (select count(*) from public.tour_days td where td.tour_id = p_tour) >= d.min_days
        or coalesce((select sum(s.nights) from public.tour_stops s where s.tour_id = p_tour), 0) >= d.min_days - 1
           and exists (select 1 from public.tour_stops s where s.tour_id = p_tour)
    end,
    case when w.is_world then null else (
      select max(l.altitude) from public.tour_locations tl
      join public.locations l on l.id = tl.location_id
      join public.regions r on r.id = l.region_id
      where tl.tour_id = p_tour and r.country_code = 'KG') end,
    case when w.is_world then '{}'::text[] else coalesce((
      select array_agg(distinct br.code order by br.code) from public.tour_locations tl
      join public.locations l on l.id = tl.location_id
      join public.battle_regions br on br.region_id = l.region_id and not br.is_city
      where tl.tour_id = p_tour), '{}'::text[]) end,
    case when w.is_world then '{}'::text[] else coalesce((
      select array_agg(distinct pt.tag order by pt.tag) from public.tour_locations tl
      join public.xp_place_tags pt on pt.location_id = tl.location_id
      where tl.tour_id = p_tour and pt.tag in ('issyk_kul', 'son_kul')), '{}'::text[]) end
  from public.tours t, w, d
  where t.id = p_tour
$$;

-- Пройденные туры человека, которые дают опыт: заявка в completed, не демо,
-- отметка есть и действует (организатор или админ; турист — после срока и
-- без спора), человек — турист заявки (не «Дополнения к группе») или
-- участник поездки вместе, которого везла принятая заявка (_member_went), и
-- никогда не организатор этого тура.
create or replace function public._xp_user_tours(p_user uuid)
returns table (booking_id uuid, tour_id uuid, marked_at timestamptz, desired_date date,
  is_world boolean, multiday boolean, max_altitude integer, regions text[], tags text[])
language sql
stable
security definer
set search_path = public
as $$
  select b.id, b.tour_id, c.marked_at, b.desired_date, f.is_world, f.multiday, f.max_altitude, f.regions, f.tags
  from public.bookings b
  join public.xp_booking_completions c on c.booking_id = b.id
  join public.tours t on t.id = b.tour_id
  cross join lateral public._xp_tour_facts(b.tour_id) f
  where b.status = 'completed'
    and not coalesce(b.is_demo, false) and not coalesce(t.is_demo, false)
    and c.disputed_at is null
    and (c.marked_by_role <> 'tourist' or c.award_after <= now())
    and public.tour_owner_id(b.tour_id) is distinct from p_user
    and (
      (b.tourist_id = p_user and (b.group_trip_id is null or exists (
        select 1 from public.group_trips g where g.id = b.group_trip_id and g.booking_id = b.id)))
      or exists (
        select 1 from public.group_trips g
        join public.group_trip_members m on m.trip_id = g.id
        where g.booking_id = b.id and m.user_id = p_user and m.status = 'joined'
          and public._member_went(g.id, p_user)))
$$;

-- Начисления, которые человеку положены сейчас (ТЗ, 5.1): источник, ссылка,
-- правило, сумма по текущим правилам. Ключ — правило и ссылка (как у
-- xp_ledger_one_active_idx). new_region — одна заявка на область: та, что уже
-- дала начисление, иначе самая ранняя по отметке; contest_entry — до
-- max_per_contest работ на конкурс (сначала уже начисленные).
create or replace function public._xp_auto_earned(p_user uuid)
returns table (source text, source_ref text, rule_code text, amount integer)
language sql
stable
security definer
set search_path = public
as $$
  with p as (select * from public._xp_user_tours(p_user)),
  r as (select code, amount, params from public.xp_rules),
  active as (
    select l.rule_code, l.source_ref from public.xp_ledger l
    where l.user_id = p_user and l.reverses_id is null and l.reversed_by is null
  )
  select 'booking', p.booking_id::text, 'tour_completed', (select amount from r where code = 'tour_completed')
  from p
  union all
  select 'booking', p.booking_id::text, 'tour_multiday', (select amount from r where code = 'tour_multiday')
  from p where p.multiday
  union all
  select 'booking', p.booking_id::text, 'tour_altitude',
    case when p.max_altitude >= coalesce((r.params ->> 'high_altitude')::integer, 4000)
      then coalesce((r.params ->> 'high_amount')::integer, r.amount) else r.amount end
  from p join r on r.code = 'tour_altitude'
  where p.max_altitude >= coalesce((r.params ->> 'min_altitude')::integer, 3000)
  union all
  select 'booking', x.ref, 'new_region', (select amount from r where code = 'new_region')
  from (
    select distinct on (rg.region) p.booking_id::text || ':' || rg.region as ref
    from p cross join unnest(p.regions) rg(region)
    order by rg.region,
      exists (select 1 from active a where a.rule_code = 'new_region'
        and a.source_ref = p.booking_id::text || ':' || rg.region) desc,
      p.marked_at, p.booking_id
  ) x
  union all
  select 'review', rv.id::text, 'review', r.amount
  from public.reviews rv join r on r.code = 'review'
  where rv.tourist_id = p_user and rv.status = 'published' and not coalesce(rv.is_demo, false)
    and char_length(btrim(coalesce(rv.text, ''))) >= coalesce((r.params ->> 'min_length')::integer, 60)
    and rv.booking_id in (select booking_id from p)
  union all
  select 'contest_entry', e.id::text, 'contest_entry', (select amount from r where code = 'contest_entry')
  from (
    select e.id, row_number() over (partition by e.contest_id
      order by exists (select 1 from active a where a.rule_code = 'contest_entry' and a.source_ref = e.id::text) desc,
        e.approved_at nulls last, e.created_at, e.id) as n
    from public.contest_entries e join public.contests c on c.id = e.contest_id
    where e.user_id = p_user and e.status = 'approved'
      and not coalesce(e.is_demo, false) and not coalesce(c.is_demo, false)
  ) e
  where e.n <= coalesce((select (params ->> 'max_per_contest')::integer from r where code = 'contest_entry'), 3)
  union all
  select 'contest_result', e.id::text, 'contest_winner',
    coalesce((r.params -> 'places' ->> (e.place - 1))::integer, r.amount)
  from public.contest_entries e
  join public.contests c on c.id = e.contest_id
  join r on r.code = 'contest_winner'
  where e.user_id = p_user and e.status = 'approved' and e.place between 1 and 3
    and c.status = 'finished' and c.results_published_at is not null
    and not coalesce(e.is_demo, false) and not coalesce(c.is_demo, false)
  union all
  select 'group_trip', g.id::text, 'group_trip', (select amount from r where code = 'group_trip')
  from public.group_trips g
  where g.host_id = p_user and g.booking_id in (select booking_id from p)
$$;

-- Достижения, которые положены человеку по турам, отзывам, конкурсам и
-- поездкам вместе (ТЗ, 7). Туры «Вокруг света» идут в счёт туров, winter и
-- tent, но не в области, озёра и высоты (ТЗ, 18.2). Зимний тур — дата тура в
-- декабре–феврале (дата заявки — день по Бишкеку).
create or replace function public._xp_auto_deserved(p_user uuid)
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  with p as (select * from public._xp_user_tours(p_user)),
  kg as (select * from p where not p.is_world),
  n as (select count(*) as c from p),
  reg as (select count(distinct x.region) as c from kg cross join unnest(kg.regions) x(region)),
  all_regions as (select count(*) as c from public.battle_regions where not is_city),
  alt as (select max(kg.max_altitude) as a from kg),
  rv as (
    select count(*) as c from public.reviews r
    where r.tourist_id = p_user and r.status = 'published' and not coalesce(r.is_demo, false)
      and r.booking_id in (select booking_id from p)
  ),
  entries as (
    select e.place, c.status as contest_status, c.results_published_at
    from public.contest_entries e join public.contests c on c.id = e.contest_id
    where e.user_id = p_user and e.status = 'approved'
      and not coalesce(e.is_demo, false) and not coalesce(c.is_demo, false)
  )
  select array_remove(array[
    case when n.c >= 1 then 'first_tour' end,
    case when n.c >= 5 then 'tours_5' end,
    case when n.c >= 20 then 'tours_20' end,
    case when reg.c >= 3 then 'regions_3' end,
    case when all_regions.c > 0 and reg.c >= all_regions.c then 'regions_all' end,
    case when exists (select 1 from kg where 'issyk_kul' = any (kg.tags)) then 'issyk_kul' end,
    case when exists (select 1 from kg where 'son_kul' = any (kg.tags)) then 'son_kul' end,
    case when alt.a >= 3000 then 'alt_3000' end,
    case when alt.a >= 4000 then 'alt_4000' end,
    case when alt.a >= 5000 then 'alt_5000' end,
    case when exists (select 1 from p where extract(month from p.desired_date) in (12, 1, 2)) then 'winter' end,
    case when exists (select 1 from p where p.multiday) then 'tent' end,
    case when rv.c >= 5 then 'reviewer' end,
    case when exists (select 1 from entries) then 'photographer' end,
    case when exists (select 1 from entries
      where place between 1 and 3 and contest_status = 'finished' and results_published_at is not null) then 'champion' end,
    case when exists (select 1 from public.group_trips g
      where g.host_id = p_user and g.booking_id in (select booking_id from p)) then 'group_leader' end
  ], null)
  from n, reg, all_regions, alt, rv
$$;

-- ====================================================================
-- Сверка
-- ====================================================================

-- Привести журнал человека к тому, что ему положено: лишнее отменить (тихо:
-- это исправление, а не наказание), недостающее начислить (p_quiet — опыт
-- задним числом). Не начисляет снова то, что отменил персонал (отмена с
-- автором, docs/xp.md), и правило, которое админ выключил; выключенное правило
-- не снимает уже начисленного. Достижения: положенные выдаются
-- (xp_unlock_achievement), выданные сверкой и больше не положенные — снимаются
-- вместе с бонусом. Под блокировкой итога человека: две сверки одного человека
-- идут одна за другой.
create or replace function public._xp_sync_user(p_user uuid, p_quiet boolean default false)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _rules constant text[] := array['tour_completed', 'tour_multiday', 'tour_altitude', 'new_region', 'review',
    'contest_entry', 'contest_winner', 'group_trip'];
  _codes constant text[] := array['first_tour', 'tours_5', 'tours_20', 'regions_3', 'regions_all', 'issyk_kul',
    'son_kul', 'alt_3000', 'alt_4000', 'alt_5000', 'winter', 'tent', 'reviewer', 'photographer', 'champion',
    'group_leader'];
  _earned jsonb;
  _keys text[];
  _deserved text[];
  _r record;
  _id bigint;
  _code text;
begin
  if p_user is null or not exists (select 1 from public.profiles p where p.id = p_user) then
    return;
  end if;
  insert into public.traveller_xp (user_id) values (p_user) on conflict (user_id) do nothing;
  perform 1 from public.traveller_xp t where t.user_id = p_user for update;

  select coalesce(jsonb_agg(to_jsonb(e)), '[]'::jsonb) into _earned from public._xp_auto_earned(p_user) e;
  _keys := array(select (x ->> 'rule_code') || '|' || (x ->> 'source_ref') from jsonb_array_elements(_earned) x);
  _deserved := public._xp_auto_deserved(p_user);

  -- 1) Начисления, которые больше не положены.
  for _id in
    select l.id from public.xp_ledger l
    where l.user_id = p_user and l.rule_code = any (_rules)
      and l.source in ('booking', 'review', 'contest_entry', 'contest_result', 'group_trip')
      and l.reverses_id is null and l.reversed_by is null
      and not ((l.rule_code || '|' || l.source_ref) = any (_keys))
    order by l.id
  loop
    perform public.xp_reverse(_id, null, null, null, true);
  end loop;

  -- 2) Достижения сверки, которые больше не положены: бонус отменяется,
  -- значок снимается, непоказанное поздравление гаснет.
  foreach _code in array _codes loop
    continue when _code = any (_deserved);
    continue when not exists (select 1 from public.xp_auto_achievements a
      where a.user_id = p_user and a.code = _code);
    for _id in
      select l.id from public.xp_ledger l
      where l.user_id = p_user and l.source = 'achievement' and l.source_ref = _code
        and l.reverses_id is null and l.reversed_by is null
      order by l.id
    loop
      perform public.xp_reverse(_id, null, null, null, true);
    end loop;
    delete from public.xp_user_achievements ua where ua.user_id = p_user and ua.code = _code;
    delete from public.xp_auto_achievements a where a.user_id = p_user and a.code = _code;
    update public.xp_events e set seen_at = coalesce(e.seen_at, now()), delivered_at = coalesce(e.delivered_at, now())
    where e.user_id = p_user and e.kind = 'achievement_unlocked' and e.payload ->> 'code' = _code
      and (e.seen_at is null or e.delivered_at is null);
  end loop;

  -- 3) Недостающие начисления.
  for _r in
    select * from jsonb_to_recordset(_earned) as e(source text, source_ref text, rule_code text, amount integer)
  loop
    continue when _r.amount is null or _r.amount <= 0;
    continue when not coalesce((select x.enabled from public.xp_rules x where x.code = _r.rule_code), false);
    -- Отменил персонал — не начислять снова.
    continue when exists (
      select 1 from public.xp_ledger l join public.xp_ledger rv on rv.id = l.reversed_by
      where l.user_id = p_user and l.rule_code = _r.rule_code and l.source_ref = _r.source_ref
        and rv.actor_id is not null);
    perform public.xp_award(p_user, _r.amount, _r.source, _r.source_ref, _r.rule_code, null, null, null, p_quiet);
  end loop;

  -- 4) Положенные достижения.
  foreach _code in array _codes loop
    continue when not (_code = any (_deserved));
    if public.xp_unlock_achievement(p_user, _code, p_quiet) then
      insert into public.xp_auto_achievements (user_id, code) values (p_user, _code) on conflict do nothing;
    end if;
  end loop;
end
$$;

-- Кого касается заявка: турист, участники и собирающий её поездки вместе
-- (и поездки, к которой она «Дополнение»), все, кому журнал уже начислял за
-- неё или за её поездку.
create or replace function public._xp_booking_users(p_booking uuid, p_tourist uuid, p_trip uuid)
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(distinct x.u order by x.u), '{}'::uuid[])
  from (
    select p_tourist as u
    union all
    select l.user_id from public.xp_ledger l where l.source = 'booking' and l.source_ref = p_booking::text
    union all
    select g.host_id from public.group_trips g where g.booking_id = p_booking or g.id = p_trip
    union all
    select m.user_id from public.group_trips g join public.group_trip_members m on m.trip_id = g.id
    where g.booking_id = p_booking or g.id = p_trip
    union all
    select l.user_id from public.group_trips g
    join public.xp_ledger l on l.source = 'group_trip' and l.source_ref = g.id::text
    where g.booking_id = p_booking or g.id = p_trip
  ) x
  where x.u is not null
$$;

-- ====================================================================
-- Уведомление организатору: турист отметил тур состоявшимся
-- ====================================================================

-- Письмо и сообщение в Telegram организатору (как напоминания о заявках,
-- _booking_remind): по его языку, если адрес есть и письма не выключены, если
-- бот может писать и включены заявки. Заблокированному и демо — ничего. Одно
-- на отметку: dedupe_key — вид, заявка и время отметки.
create or replace function public._xp_notify_tourist_mark(p_booking uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _b public.bookings%rowtype;
  _t public.tours%rowtype;
  _o public.organizer_profiles%rowtype;
  _c public.xp_booking_completions%rowtype;
  _a public.telegram_accounts%rowtype;
  _email text;
  _lang text;
  _data jsonb;
  _key text;
begin
  select * into _b from public.bookings b where b.id = p_booking;
  select * into _c from public.xp_booking_completions c where c.booking_id = p_booking;
  if _b.id is null or _c.booking_id is null then
    return;
  end if;
  select * into _t from public.tours t where t.id = _b.tour_id;
  select * into _o from public.organizer_profiles o where o.id = _t.organizer_id;
  if _o.user_id is null or not public.is_active_user(_o.user_id)
    or coalesce(_b.is_demo, false) or coalesce(_t.is_demo, false) or coalesce(_o.is_demo, false) then
    return;
  end if;

  _email := public.booking_email_of(_o.user_id);
  _lang := coalesce((select p.preferred_language from public.profiles p where p.id = _o.user_id), 'ru');
  if _lang not in ('ru', 'en', 'ky') then
    _lang := 'ru';
  end if;
  _data := jsonb_build_object(
    'tour_title', _t.title,
    'tour_slug', _t.slug,
    'organizer_name', _o.display_name,
    'tourist_name', _b.contact_name,
    'desired_date', _b.desired_date,
    'participants', _b.participants_count,
    -- До этого времени организатор может оспорить отметку.
    'award_after', _c.award_after
  );
  _key := 'xp_tourist_completed:' || _b.id || ':' || floor(extract(epoch from _c.marked_at))::bigint;

  if _email is not null
    and coalesce((select p.notify_email from public.profiles p where p.id = _o.user_id), true) then
    insert into public.booking_emails (dedupe_key, kind, booking_id, to_email, lang, data)
    values (_key, 'xp_tourist_completed', _b.id, _email, _lang, _data)
    on conflict (dedupe_key) do nothing;
  end if;

  select * into _a from public.telegram_accounts a where a.user_id = _o.user_id;
  if found and _a.chat_id is not null and _a.bot_can_message and _a.notify_bookings
    and _a.bot_blocked_at is null then
    insert into public.telegram_notifications (dedupe_key, kind, booking_id, user_id, chat_id, lang, data)
    values (_key, 'xp_tourist_completed', _b.id, _o.user_id, _a.chat_id, _lang, _data)
    on conflict (dedupe_key) do nothing;
  end if;
end
$$;

-- ====================================================================
-- Триггеры
-- ====================================================================

-- Смена статуса заявки и её удаление. Кто отметил completed — по auth.uid():
-- организатор тура (и из бота: telegram_change_booking_status ставит его
-- auth.uid()), турист заявки, админ (admin_change_booking_status); без
-- auth.uid() — сама база (задание, владелец в SQL), это как админ. Кто-то
-- другой — как турист (с ожиданием). Ошибка опыта не мешает смене статуса:
-- предупреждение в лог, сверка или xp_backfill потом поправят.
create or replace function public._xp_bookings_auto()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _role text;
  _delay integer;
  _b public.bookings%rowtype;
  _u uuid;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;
  if tg_op = 'DELETE' then
    _b := old;
  else
    _b := new;
  end if;
  begin
    if tg_op = 'UPDATE' and new.status = 'completed' then
      _role := case
        when _uid is null then 'admin'
        when _uid = public.tour_owner_id(new.tour_id) then 'organizer'
        when _uid = new.tourist_id then 'tourist'
        when exists (select 1 from public.profiles p where p.id = _uid and p.is_admin and p.status = 'active')
          then 'admin'
        else 'tourist'
      end;
      _delay := greatest(coalesce((select r.amount from public.xp_rules r where r.code = 'tourist_mark_delay_days'), 7), 0);
      insert into public.xp_booking_completions (booking_id, marked_by_role, marked_by, marked_at, award_after, awarded_at)
      values (new.id, _role, _uid, now(),
        case when _role = 'tourist' then now() + make_interval(days => _delay) else now() end,
        case when _role = 'tourist' then null else now() end)
      on conflict (booking_id) do update set
        marked_by_role = excluded.marked_by_role, marked_by = excluded.marked_by, marked_at = excluded.marked_at,
        award_after = excluded.award_after, awarded_at = excluded.awarded_at,
        disputed_at = null, disputed_by = null, dispute_note = null;
      if _role = 'tourist' then
        perform public._xp_notify_tourist_mark(new.id);
      end if;
    elsif tg_op = 'UPDATE' and old.status = 'completed' then
      delete from public.xp_booking_completions c where c.booking_id = new.id;
    end if;

    foreach _u in array public._xp_booking_users(_b.id, _b.tourist_id, _b.group_trip_id) loop
      perform public._xp_sync_user(_u, false);
    end loop;
  exception when others then
    raise warning 'xp: booking % (%): %', _b.id, tg_op, sqlerrm;
  end;
  return null;
end
$$;

create trigger bookings_xp_auto
  after update of status or delete on public.bookings
  for each row execute function public._xp_bookings_auto();

-- Отзыв: появился, изменён текст или статус (скрыт модерацией, показан
-- снова), удалён.
create or replace function public._xp_reviews_auto()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _u uuid;
begin
  begin
    for _u in
      select distinct x.u from (values (case when tg_op <> 'DELETE' then new.tourist_id end),
        (case when tg_op <> 'INSERT' then old.tourist_id end)) x(u)
      where x.u is not null order by x.u
    loop
      perform public._xp_sync_user(_u, false);
    end loop;
  exception when others then
    raise warning 'xp: review (%): %', tg_op, sqlerrm;
  end;
  return null;
end
$$;

create trigger reviews_xp_auto
  after insert or delete or update of status, text, booking_id, tourist_id on public.reviews
  for each row execute function public._xp_reviews_auto();

-- Работа в конкурсе: прошла модерацию, снята, получила место. Функции
-- конкурсов не меняются: триггер только читает их результат.
create or replace function public._xp_contest_entries_auto()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _u uuid;
begin
  begin
    for _u in
      select distinct x.u from (values (case when tg_op <> 'DELETE' then new.user_id end),
        (case when tg_op <> 'INSERT' then old.user_id end)) x(u)
      where x.u is not null order by x.u
    loop
      perform public._xp_sync_user(_u, false);
    end loop;
  exception when others then
    raise warning 'xp: contest entry (%): %', tg_op, sqlerrm;
  end;
  return null;
end
$$;

create trigger contest_entries_xp_auto
  after insert or delete or update of status, place, contest_id, user_id, is_demo on public.contest_entries
  for each row execute function public._xp_contest_entries_auto();

-- Конкурс: опубликованы итоги (finished, results_published_at), демо.
create or replace function public._xp_contests_auto()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _u uuid;
begin
  if new.status is not distinct from old.status
    and new.results_published_at is not distinct from old.results_published_at
    and new.is_demo is not distinct from old.is_demo then
    return null;
  end if;
  begin
    for _u in
      select distinct e.user_id from public.contest_entries e where e.contest_id = new.id order by e.user_id
    loop
      perform public._xp_sync_user(_u, false);
    end loop;
  exception when others then
    raise warning 'xp: contest %: %', new.id, sqlerrm;
  end;
  return null;
end
$$;

create trigger contests_xp_auto
  after update of status, results_published_at, is_demo on public.contests
  for each row execute function public._xp_contests_auto();

-- ====================================================================
-- Функции сайта
-- ====================================================================

-- Отметки туристов на заявках к турам вошедшего организатора: когда, до
-- какого времени можно оспорить, оспорена ли. p_booking_ids — только эти.
create or replace function public.organizer_xp_marks(p_booking_ids uuid[] default null)
returns table (booking_id uuid, marked_at timestamptz, award_after timestamptz, disputed_at timestamptz,
  can_dispute boolean)
language sql
stable
security definer
set search_path = public
as $$
  select c.booking_id, c.marked_at, c.award_after, c.disputed_at,
    c.disputed_at is null and c.awarded_at is null and c.award_after > now()
  from public.xp_booking_completions c
  join public.bookings b on b.id = c.booking_id
  where c.marked_by_role = 'tourist'
    and auth.uid() is not null
    and public.tour_owner_id(b.tour_id) = auth.uid()
    and (p_booking_ids is null or c.booking_id = any (p_booking_ids))
  order by c.marked_at desc
  limit 500
$$;

-- Организатор оспаривает отметку туриста «тур состоялся» до срока: опыта за
-- эту отметку не будет. Чужая заявка — как несуществующая.
create or replace function public.organizer_xp_dispute(p_booking_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _b public.bookings%rowtype;
  _c public.xp_booking_completions%rowtype;
  _note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into _b from public.bookings b where b.id = p_booking_id;
  if not found or public.tour_owner_id(_b.tour_id) is distinct from _uid then
    raise exception 'booking_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if char_length(_note) > 500 then
    raise exception 'xp_dispute_note_too_long: Пояснение слишком длинное' using errcode = '22023', hint = 'too_long';
  end if;
  select * into _c from public.xp_booking_completions c where c.booking_id = _b.id for update;
  if not found or _c.marked_by_role <> 'tourist' or _b.status <> 'completed' then
    raise exception 'xp_dispute_not_allowed: Оспорить можно только отметку туриста' using errcode = '22023',
      hint = 'not_allowed';
  end if;
  if _c.disputed_at is not null then
    raise exception 'xp_dispute_already: Отметка уже оспорена' using errcode = '22023', hint = 'already';
  end if;
  if _c.awarded_at is not null or _c.award_after <= now() then
    raise exception 'xp_dispute_too_late: Срок, чтобы оспорить, прошёл' using errcode = '22023', hint = 'too_late';
  end if;
  update public.xp_booking_completions c
  set disputed_at = now(), disputed_by = _uid, dispute_note = _note
  where c.booking_id = _b.id;
end
$$;

-- ====================================================================
-- Задание и опыт задним числом
-- ====================================================================

-- Отметки туристов, срок которых подошёл и которые не оспорены: опыт
-- участникам (с уведомлениями). Раз в час (pg_cron xp-award-due).
create or replace function public.xp_award_due()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _r record;
  _u uuid;
  _n integer := 0;
begin
  for _r in
    select c.booking_id, b.tourist_id, b.group_trip_id
    from public.xp_booking_completions c
    join public.bookings b on b.id = c.booking_id
    where c.marked_by_role = 'tourist' and c.awarded_at is null and c.disputed_at is null
      and c.award_after <= now() and b.status = 'completed'
    order by c.award_after, c.booking_id
    for update of c skip locked
  loop
    update public.xp_booking_completions c set awarded_at = now() where c.booking_id = _r.booking_id;
    foreach _u in array public._xp_booking_users(_r.booking_id, _r.tourist_id, _r.group_trip_id) loop
      perform public._xp_sync_user(_u, false);
    end loop;
    _n := _n + 1;
  end loop;
  return jsonb_build_object('awarded', _n);
end
$$;

-- Опыт задним числом (ТЗ, 13 и 18.1): отметки для заявок, завершённых до
-- миграции (кто отметил — по истории статусов: турист, организатор, иначе
-- админ), и сверка всех, кому может что-то полагаться, — тихо, без
-- уведомлений. Отметки туриста старше срока засчитываются, свежие ждут свой
-- срок (их начислит задание, уже с уведомлением). Повторный вызов ничего не
-- меняет. Только админ (или сама база: владелец в SQL-редакторе).
create or replace function public.xp_backfill()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _delay interval;
  _marks integer;
  _users integer := 0;
  _u uuid;
begin
  if auth.uid() is not null and not public.xp_is_admin() then
    raise exception 'admin_only: Только для администратора' using errcode = '42501', hint = 'forbidden';
  end if;
  perform pg_advisory_xact_lock(hashtext('public.xp_backfill'));
  _delay := make_interval(days => greatest(coalesce(
    (select r.amount from public.xp_rules r where r.code = 'tourist_mark_delay_days'), 7), 0));

  with last_mark as (
    select distinct on (b.id) b.id,
      case h.changed_by_role when 'tourist' then 'tourist' when 'organizer' then 'organizer' else 'admin' end as role,
      h.changed_by,
      coalesce(h.created_at, b.status_changed_at, b.updated_at) as at
    from public.bookings b
    left join public.booking_status_history h on h.booking_id = b.id and h.to_status = 'completed'
    where b.status = 'completed'
      and not exists (select 1 from public.xp_booking_completions c where c.booking_id = b.id)
    order by b.id, h.created_at desc nulls last
  ), ins as (
    insert into public.xp_booking_completions (booking_id, marked_by_role, marked_by, marked_at, award_after, awarded_at)
    select m.id, m.role, case when exists (select 1 from public.profiles p where p.id = m.changed_by) then m.changed_by end,
      m.at,
      case when m.role = 'tourist' then m.at + _delay else m.at end,
      case when m.role <> 'tourist' or m.at + _delay <= now() then now() end
    from last_mark m
    on conflict (booking_id) do nothing
    returning 1
  )
  select count(*) into _marks from ins;

  for _u in
    select distinct x.u from (
      select b.tourist_id as u from public.bookings b where b.status = 'completed'
      union all
      select m.user_id from public.group_trip_members m
      join public.group_trips g on g.id = m.trip_id
      join public.bookings b on b.id = g.booking_id and b.status = 'completed'
      union all
      select r.tourist_id from public.reviews r
      union all
      select e.user_id from public.contest_entries e
      union all
      select l.user_id from public.xp_ledger l
      where l.source in ('booking', 'review', 'contest_entry', 'contest_result', 'group_trip')
      union all
      select a.user_id from public.xp_auto_achievements a
    ) x
    where x.u is not null
    order by x.u
  loop
    perform public._xp_sync_user(_u, true);
    _users := _users + 1;
  end loop;

  return jsonb_build_object('marks', _marks, 'users', _users);
end
$$;

-- ====================================================================
-- Очереди писем и Telegram: вид xp_tourist_completed
-- ====================================================================

alter table public.telegram_notifications drop constraint if exists telegram_notifications_kind_check;
alter table public.telegram_notifications add constraint telegram_notifications_kind_check
  check (kind = any (array['booking_new', 'booking_accepted', 'booking_rejected',
    'booking_cancelled_by_tourist', 'booking_cancelled_by_organizer', 'booking_completed',
    'test', 'tour_edited', 'whatsapp_login', 'trip_reminder', 'seat_free', 'tour_purge_soon',
    'booking_reminder', 'tour_published', 'tour_rejected', 'xp_tourist_completed']));

alter table public.booking_emails drop constraint if exists booking_emails_kind_check;
alter table public.booking_emails add constraint booking_emails_kind_check
  check (kind in ('booking_new', 'booking_accepted', 'booking_rejected',
    'booking_cancelled_by_tourist', 'booking_cancelled_by_organizer', 'booking_completed',
    'booking_reminder', 'tour_published', 'tour_rejected', 'xp_tourist_completed'));

-- The live definition (20261201100000_cc_tour_rejection.sql) with p_xp_marks:
-- xp_tourist_completed goes only to a telegram-notify that can write it.
drop function if exists public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean, boolean, boolean, boolean);
create or replace function public.telegram_notifications_claim(
  p_limit integer default 20,
  p_tour_edits boolean default false,
  p_whatsapp_login boolean default false,
  p_trip_reminders boolean default false,
  p_seat_free boolean default false,
  p_trash_warnings boolean default false,
  p_booking_reminders boolean default false,
  p_tour_moderation boolean default false,
  -- …and xp_tourist_completed (docs/xp.md).
  p_xp_marks boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _site text;
  _batch jsonb;
begin
  update public.telegram_notifications set status = 'pending', locked_at = null
  where status = 'sending' and locked_at < now() - interval '15 minutes';

  select s.site_url into _site from public.telegram_settings s where s.id;
  with batch as (
    select m.id from public.telegram_notifications m
    where m.status = 'pending'
      and (coalesce(p_tour_edits, false) or m.kind <> 'tour_edited')
      and (coalesce(p_whatsapp_login, false) or m.kind <> 'whatsapp_login')
      and (coalesce(p_trip_reminders, false) or m.kind <> 'trip_reminder')
      and (coalesce(p_seat_free, false) or m.kind <> 'seat_free')
      and (coalesce(p_trash_warnings, false) or m.kind <> 'tour_purge_soon')
      and (coalesce(p_booking_reminders, false) or m.kind <> 'booking_reminder')
      and (coalesce(p_tour_moderation, false) or m.kind not in ('tour_published', 'tour_rejected'))
      and (coalesce(p_xp_marks, false) or m.kind <> 'xp_tourist_completed')
    order by m.created_at, m.id
    limit greatest(coalesce(p_limit, 20), 1)
    for update skip locked
  ), claimed as (
    update public.telegram_notifications m
    set status = 'sending', attempts = m.attempts + 1, locked_at = now()
    from batch
    where m.id = batch.id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'dedupe_key', c.dedupe_key,
      'chat_id', c.chat_id, 'lang', c.lang, 'booking_id', c.booking_id, 'user_id', c.user_id,
      'data', c.data, 'site_url', _site)
    order by c.created_at, c.id), '[]'::jsonb)
  into _batch
  from claimed c;
  return _batch;
end
$function$;

revoke all on function public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean)
  from public, anon, authenticated;
grant execute on function public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean)
  to service_role;

-- The live definition (20261201100000_cc_tour_rejection.sql) with p_xp_marks.
drop function if exists public.booking_emails_claim(integer, boolean, boolean);
create or replace function public.booking_emails_claim(
  p_limit integer default 20,
  p_reminders boolean default false,
  p_tours boolean default false,
  -- The caller renders xp_tourist_completed (supabase/functions/booking-emails).
  p_xp_marks boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _site text;
  _batch jsonb;
begin
  -- Stuck in «sending» for 15 minutes: try again.
  update public.booking_emails set status = 'pending', locked_at = null
  where status = 'sending' and locked_at < now() - interval '15 minutes';

  select s.site_url into _site from public.booking_email_settings s where s.id;
  with batch as (
    select m.id from public.booking_emails m
    where m.status = 'pending'
      and (coalesce(p_reminders, false) or m.kind <> 'booking_reminder')
      and (coalesce(p_tours, false) or m.kind not in ('tour_published', 'tour_rejected'))
      and (coalesce(p_xp_marks, false) or m.kind <> 'xp_tourist_completed')
    order by m.created_at, m.id
    limit greatest(coalesce(p_limit, 20), 1)
    for update skip locked
  ), claimed as (
    update public.booking_emails m
    set status = 'sending', attempts = m.attempts + 1, locked_at = now()
    from batch
    where m.id = batch.id
    returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'dedupe_key', c.dedupe_key,
      'to', c.to_email, 'lang', c.lang, 'booking_id', c.booking_id, 'tour_id', c.tour_id,
      'data', c.data, 'site_url', _site)
    order by c.created_at, c.id), '[]'::jsonb)
  into _batch
  from claimed c;
  return _batch;
end
$$;

revoke all on function public.booking_emails_claim(integer, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.booking_emails_claim(integer, boolean, boolean, boolean) to service_role;

-- ====================================================================
-- Права
-- ====================================================================

revoke execute on function public._xp_tour_facts(uuid) from public, anon, authenticated;
revoke execute on function public._xp_user_tours(uuid) from public, anon, authenticated;
revoke execute on function public._xp_auto_earned(uuid) from public, anon, authenticated;
revoke execute on function public._xp_auto_deserved(uuid) from public, anon, authenticated;
revoke execute on function public._xp_sync_user(uuid, boolean) from public, anon, authenticated;
revoke execute on function public._xp_booking_users(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public._xp_notify_tourist_mark(uuid) from public, anon, authenticated;
revoke execute on function public._xp_bookings_auto() from public, anon, authenticated;
revoke execute on function public._xp_reviews_auto() from public, anon, authenticated;
revoke execute on function public._xp_contest_entries_auto() from public, anon, authenticated;
revoke execute on function public._xp_contests_auto() from public, anon, authenticated;

revoke execute on function public.organizer_xp_marks(uuid[]) from public, anon;
grant execute on function public.organizer_xp_marks(uuid[]) to authenticated;
revoke execute on function public.organizer_xp_dispute(uuid, text) from public, anon;
grant execute on function public.organizer_xp_dispute(uuid, text) to authenticated;
revoke execute on function public.xp_backfill() from public, anon;
grant execute on function public.xp_backfill() to authenticated, service_role;
revoke execute on function public.xp_award_due() from public, anon, authenticated;
grant execute on function public.xp_award_due() to service_role;

-- Раз в час, в :23 UTC — где установлен pg_cron (не на базах e2e и SQL-тестов).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute 'select cron.unschedule(jobid) from cron.job where jobname = $1' using 'xp-award-due';
    execute $cron$ select cron.schedule('xp-award-due', '23 * * * *', 'select public.xp_award_due()') $cron$;
  else
    raise notice 'pg_cron is not installed: xp_award_due runs only when called (docs/xp.md)';
  end if;
end
$$;

insert into public.cc_migration_marks(name) values ('20261207100000_cc_xp_auto') on conflict do nothing;
