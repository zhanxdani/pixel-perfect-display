-- Заявки на походы за опыт и их модерация (docs/xp-claims.md; ТЗ «Опыт,
-- лиги, достижения и Батл областей», разделы 5.2, 9.3, 9.4, 11.1, 11.4;
-- задача 6 плана).
--
-- Таблицы xp_claims и xp_claim_photos созданы ядром (20261206100000_cc_xp_core).
-- Здесь — функции, по которым путешественник подаёт заявку, а модератор её
-- решает, приватный бакет фото и счётчик очереди модератора.
--
--   колонки:  xp_claims.info_request, info_requested_at, info_requested_by,
--             info_text, info_added_at — «запросить уточнение» и ответ
--   индекс:   xp_claim_photos(sha256) — уникальный: одно фото — одна заявка
--   внутри:   _xp_claims_on, _xp_claim_default_xp, _xp_claim_norm, _xp_claim_place_key,
--             _xp_claim_winter, _xp_claim_place_taken, _xp_claim_achievements,
--             _xp_claim_clean_exif, _xp_claim_add_photos, _xp_claim_photo_used
--   сайт:     submit_xp_claim, add_xp_claim_info, my_xp_claims,
--             xp_claim_photo_upload_allowed (правило бакета)
--   персонал: staff_xp_claims_queue, staff_claim_xp_claim, staff_decide_xp_claim,
--             moderator_queue_counts (+ xp_claims; тип ответа меняется —
--             drop function и создать заново, права заново)
--   бакет:    xp-claim-photos — приватный; файлы стёртого аккаунта уходят в
--             очередь storage_purge (триггер profiles_forget_xp_claims)
--
-- Решение по заявке — под блокировкой строки (for update): второе решение
-- отвечает xp_claim_already_decided, опыт начисляется один раз.

-- ====================================================================
-- Колонки и индекс
-- ====================================================================
alter table public.xp_claims
  add column info_request text check (char_length(info_request) <= 1000),
  add column info_requested_at timestamptz,
  add column info_requested_by uuid references public.profiles (id) on delete set null,
  add column info_text text check (char_length(info_text) <= 1000),
  add column info_added_at timestamptz;

-- Вопрос модератора и ответ путешественника — его же; внутренний комментарий
-- (staff_comment), кто решал и кто взял в работу — нет (ТЗ, 9.3).
grant select (info_request, info_requested_at, info_text, info_added_at) on public.xp_claims to authenticated;

-- Одинаковое фото среди всех заявок — отказ (ТЗ, 5.2). Уникальный индекс, а
-- не только проверка: две подачи разом не проскочат.
drop index if exists public.xp_claim_photos_sha_idx;
create unique index xp_claim_photos_sha_key on public.xp_claim_photos (sha256);

-- ====================================================================
-- Внутренние функции
-- ====================================================================

-- Флаг xp_claims «включён / нет» (docs/flags.md, «Ограничения»): staff —
-- только сотрудникам, percent и all — всем; долю решает интерфейс.
create or replace function public._xp_claims_on()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case coalesce((select f.audience from public.site_flags f where f.key = 'xp_claims'), 'off')
    when 'off' then false
    when 'staff' then coalesce(public.is_moderator(), false)
    else true
  end
$$;

-- Опыт заявки по умолчанию (ТЗ, 5.2): по высоте 40 / 80 / 150 / 300,
-- +60 за многодневный маршрут (3+ дня), +40 за зимний поход (декабрь–февраль;
-- дата похода — день по Бишкеку, как его ввёл человек). Значения и пороги —
-- из xp_rules; выключенное правило даёт 0.
create or replace function public._xp_claim_default_xp(p_altitude integer, p_days integer, p_date date)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce((
      select r.amount from public.xp_rules r
      where r.code in ('claim_3000', 'claim_4000', 'claim_5000') and r.enabled
        and coalesce(p_altitude, 0) >= (r.params ->> 'min_altitude')::int
      order by (r.params ->> 'min_altitude')::int desc limit 1),
      (select r.amount from public.xp_rules r where r.code = 'claim_base' and r.enabled),
      0)
    + coalesce((
      select r.amount from public.xp_rules r
      where r.code = 'claim_multiday' and r.enabled
        and coalesce(p_days, 0) >= coalesce((r.params ->> 'min_days')::int, 3)), 0)
    + coalesce((
      select r.amount from public.xp_rules r
      where r.code = 'claim_winter' and r.enabled and p_date is not null
        and extract(month from p_date)::int in (
          select jsonb_array_elements_text(coalesce(r.params -> 'months', '[12, 1, 2]'))::int)), 0)
$$;

-- Название без регистра, знаков препинания и лишних пробелов: «Пик  Х.» = «пик х».
create or replace function public._xp_claim_norm(p_text text)
returns text
language sql
immutable
set search_path = public
as $$
  select lower(btrim(regexp_replace(coalesce(p_text, ''), '[^0-9A-Za-zА-Яа-яЁёӨөҮүҢң]+', ' ', 'g')))
$$;

-- «Одно и то же место»: место справочника — по id; свободный текст, который
-- совпал с названием места справочника (ru, en, ky), — это место; иначе
-- текст без регистра, знаков и лишних пробелов.
create or replace function public._xp_claim_place_key(p_location uuid, p_place text)
returns text
language sql
stable
set search_path = public
as $$
  select case
    when p_location is not null then 'loc:' || p_location::text
    else coalesce(
      (select 'loc:' || l.id::text from public.locations l
        where public._xp_claim_norm(p_place) <> ''
          and public._xp_claim_norm(p_place) in (public._xp_claim_norm(l.name_ru),
            public._xp_claim_norm(l.name_en), public._xp_claim_norm(l.names ->> 'ky'))
        order by l.id limit 1),
      'txt:' || public._xp_claim_norm(p_place))
  end
$$;

-- Зимний поход — месяцы правила claim_winter (по умолчанию декабрь–февраль).
create or replace function public._xp_claim_winter(p_date date)
returns boolean
language sql
stable
set search_path = public
as $$
  select p_date is not null and extract(month from p_date)::int in (
    select jsonb_array_elements_text(coalesce(
      (select r.params -> 'months' from public.xp_rules r where r.code = 'claim_winter'), '[12, 1, 2]'))::int)
$$;

-- Уже засчитано ли место человеку: одобренные (и, при подаче, ждущие)
-- заявки ближе 365 дней по дате похода — не меньше claim_place_per_year.
create or replace function public._xp_claim_place_taken(p_user uuid, p_claim uuid, p_location uuid,
  p_place text, p_date date, p_with_waiting boolean)
returns boolean
language sql
stable
set search_path = public
as $$
  select (select count(*) from public.xp_claims c
      where c.user_id = p_user and c.id is distinct from p_claim
        and (c.status = 'approved' or (p_with_waiting and c.status in ('pending', 'info_requested')))
        and public._xp_claim_place_key(c.location_id, c.place_text) = public._xp_claim_place_key(p_location, p_place)
        and abs(c.hike_date - p_date) < 365)
    >= coalesce((select r.amount from public.xp_rules r where r.code = 'claim_place_per_year'), 1)
$$;

-- Достижения, которые даст одобрение (ТЗ, 7), без уже полученных и
-- выключенных: высота; места — теги места справочника (и места, с которым
-- совпал свободный текст) и название текстом; пик Ленина — только заявка
-- «вершина» от 7000 м; зима; ночёвка в палатке — заявка «палатка».
create or replace function public._xp_claim_achievements(p_user uuid, p_kind text, p_location uuid,
  p_place text, p_altitude integer, p_date date)
returns text[]
language sql
stable
set search_path = public
as $$
  with place as (
    select coalesce(p_location, (select nullif(substring(k from '^loc:(.*)$'), '')::uuid
      from (select public._xp_claim_place_key(null, p_place) k) x)) id
  ), codes as (
    select 'alt_3000' code where coalesce(p_altitude, 0) >= 3000
    union select 'alt_4000' where coalesce(p_altitude, 0) >= 4000
    union select 'alt_5000' where coalesce(p_altitude, 0) >= 5000
    union select pt.tag from public.xp_place_tags pt, place where pt.location_id = place.id
    union select unnest(public._xp_place_tags_for(p_place, p_place, p_place))
    union select 'winter' where public._xp_claim_winter(p_date)
    union select 'tent' where p_kind = 'tent'
  )
  select coalesce(array_agg(c.code order by c.code), '{}')
  from codes c
  join public.xp_achievements a on a.code = c.code and a.enabled
  where (c.code <> 'lenin_peak' or (p_kind = 'peak' and coalesce(p_altitude, 0) >= 7000))
    and not exists (select 1 from public.xp_user_achievements u where u.user_id = p_user and u.code = c.code)
$$;

-- EXIF из браузера — подсказка модератору: только дата, координаты и камера,
-- в разумных границах; остальное отбрасывается.
create or replace function public._xp_claim_clean_exif(p_exif jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  _out jsonb := '{}'::jsonb;
  _lat numeric;
  _lng numeric;
begin
  if p_exif is null or jsonb_typeof(p_exif) <> 'object' then
    return null;
  end if;
  if jsonb_typeof(p_exif -> 'date') = 'string' then
    _out := _out || jsonb_build_object('date', left(p_exif ->> 'date', 40));
  end if;
  if jsonb_typeof(p_exif -> 'lat') = 'number' and jsonb_typeof(p_exif -> 'lng') = 'number' then
    _lat := (p_exif ->> 'lat')::numeric;
    _lng := (p_exif ->> 'lng')::numeric;
    if _lat between -90 and 90 and _lng between -180 and 180 then
      _out := _out || jsonb_build_object('lat', p_exif -> 'lat', 'lng', p_exif -> 'lng');
    end if;
  end if;
  if jsonb_typeof(p_exif -> 'camera') = 'string' then
    _out := _out || jsonb_build_object('camera', left(p_exif ->> 'camera', 80));
  end if;
  return nullif(_out, '{}'::jsonb);
end
$$;

-- Фото заявки: [{path, sha256, exif}]. Файл уже загружен в свою папку бакета
-- xp-claim-photos и ещё не привязан; отпечаток — sha256 исходного файла
-- (считает браузер), не встречался ни в одной заявке.
create or replace function public._xp_claim_add_photos(p_uid uuid, p_claim uuid, p_photos jsonb, p_min integer, p_max integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _p jsonb;
  _path text;
  _sha text;
  _n integer := case when jsonb_typeof(p_photos) = 'array' then jsonb_array_length(p_photos) else -1 end;
begin
  if p_photos is not null and jsonb_typeof(p_photos) <> 'array' then
    raise exception 'xp_photos_count: Фото переданы неверно' using errcode = '22023', hint = 'xp_photos_count';
  end if;
  if greatest(_n, 0) < p_min or _n > p_max then
    raise exception 'xp_photos_count: Нужно от % до % фото', p_min, p_max using errcode = '22023', hint = 'xp_photos_count';
  end if;
  for _p in select * from jsonb_array_elements(coalesce(p_photos, '[]'::jsonb)) loop
    _path := _p ->> 'path';
    _sha := lower(_p ->> 'sha256');
    if _path is null or _path !~* ('^' || p_uid::text || '/[^/]+\.(jpg|jpeg)$')
      or _sha is null or _sha !~ '^[0-9a-f]{64}$'
      or (to_regclass('storage.objects') is not null and not exists (
        select 1 from storage.objects o where o.bucket_id = 'xp-claim-photos' and o.name = _path))
      or public._xp_claim_photo_used(_path) then
      raise exception 'xp_photo_invalid: Фото не загружено' using errcode = '22023', hint = 'xp_photo_invalid';
    end if;
    begin
      insert into public.xp_claim_photos (claim_id, path, sha256, exif)
      values (p_claim, _path, _sha, public._xp_claim_clean_exif(_p -> 'exif'));
    exception when unique_violation then
      raise exception 'xp_photo_duplicate: Это фото уже было в заявке' using errcode = '23505', hint = 'xp_photo_duplicate';
    end;
  end loop;
end
$$;

-- Файл бакета уже привязан к заявке (его нельзя удалить и привязать снова).
create or replace function public._xp_claim_photo_used(p_path text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.xp_claim_photos p where p.path = p_path)
$$;

-- ====================================================================
-- Путешественник
-- ====================================================================

-- Подать заявку (ТЗ, 5.2, 9.4). Проверки: флаг, закрытый доступ к заявкам,
-- аккаунт старше 7 дней с подтверждённой почтой или Telegram, дата похода не
-- в будущем и не старше 2 лет, не больше 3 на рассмотрении и 5 за 7 дней,
-- одно место — раз в год, от 1 до 5 фото, одинаковые фото — отказ.
create or replace function public.submit_xp_claim(
  p_kind text,
  p_location_id uuid,
  p_place_text text,
  p_region_code text,
  p_hike_date date,
  p_altitude integer,
  p_days integer,
  p_description text,
  p_photos jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _today date := (now() at time zone 'Asia/Bishkek')::date;
  _place text := nullif(btrim(coalesce(p_place_text, '')), '');
  _description text := btrim(coalesce(p_description, ''));
  _id uuid;
begin
  if not public._xp_claims_on() then
    raise exception 'xp_claims_off: Заявки на походы пока закрыты' using errcode = '42501', hint = 'xp_claims_off';
  end if;
  -- Лимиты считаются под блокировкой на человека: две подачи разом их не обойдут.
  perform pg_advisory_xact_lock(hashtextextended('xp_claims:' || _uid::text, 0));

  if exists (select 1 from public.xp_restrictions r where r.user_id = _uid and r.claims_banned_until > now()) then
    raise exception 'xp_claims_banned: Доступ к заявкам на походы закрыт' using errcode = '42501', hint = 'xp_claims_banned';
  end if;
  if exists (select 1 from public.profiles p where p.id = _uid and p.created_at > now() - make_interval(
      days => coalesce((select r.amount from public.xp_rules r where r.code = 'claim_min_account_age_days'), 7))) then
    raise exception 'xp_claim_account_young: Заявку можно подать через 7 дней после регистрации'
      using errcode = '42501', hint = 'xp_claim_account_young';
  end if;
  if not exists (select 1 from auth.users u where u.id = _uid and u.email_confirmed_at is not null)
    and not exists (select 1 from public.telegram_accounts t where t.user_id = _uid) then
    raise exception 'xp_claim_account_unverified: Подтвердите почту или подключите Telegram'
      using errcode = '42501', hint = 'xp_claim_account_unverified';
  end if;

  if p_kind is null or p_kind not in ('peak', 'pass', 'lake', 'multiday', 'tent', 'winter') then
    raise exception 'invalid_data: Неизвестный тип заявки' using errcode = '22023', hint = 'invalid_data';
  end if;
  if p_location_id is not null and not exists (select 1 from public.locations l where l.id = p_location_id) then
    raise exception 'invalid_data: Место не найдено' using errcode = '22023', hint = 'invalid_data';
  end if;
  if p_location_id is null and _place is null then
    raise exception 'invalid_data: Укажите место' using errcode = '22023', hint = 'invalid_data';
  end if;
  if char_length(_place) > 200 or char_length(_description) > 1000 then
    raise exception 'invalid_data: Слишком длинный текст' using errcode = '22023', hint = 'invalid_data';
  end if;
  if p_region_code is not null and not exists (select 1 from public.battle_regions b where b.code = p_region_code) then
    raise exception 'invalid_data: Неизвестная область' using errcode = '22023', hint = 'invalid_data';
  end if;
  if (p_altitude is not null and p_altitude not between 0 and 8000) or (p_days is not null and p_days not between 1 and 60) then
    raise exception 'invalid_data: Неверная высота или число дней' using errcode = '22023', hint = 'invalid_data';
  end if;
  if p_hike_date is null or p_hike_date > _today or p_hike_date < _today - make_interval(
      days => coalesce((select r.amount from public.xp_rules r where r.code = 'claim_max_age_days'), 730)) then
    raise exception 'xp_claim_date_invalid: Дата похода — не в будущем и не старше 2 лет'
      using errcode = '22023', hint = 'xp_claim_date_invalid';
  end if;
  if p_kind = 'winter' and not public._xp_claim_winter(p_hike_date) then
    raise exception 'xp_claim_not_winter: Зимний поход — с декабря по февраль' using errcode = '22023', hint = 'xp_claim_not_winter';
  end if;

  if (select count(*) from public.xp_claims c where c.user_id = _uid and c.status in ('pending', 'info_requested'))
      >= coalesce((select r.amount from public.xp_rules r where r.code = 'claims_pending_max'), 3) then
    raise exception 'xp_claims_pending_limit: Уже 3 заявки на проверке' using errcode = '22023', hint = 'xp_claims_pending_limit';
  end if;
  if (select count(*) from public.xp_claims c where c.user_id = _uid and c.created_at > now() - interval '7 days')
      >= coalesce((select r.amount from public.xp_rules r where r.code = 'claims_per_week'), 5) then
    raise exception 'xp_claims_week_limit: Не больше 5 заявок за 7 дней' using errcode = '22023', hint = 'xp_claims_week_limit';
  end if;
  if public._xp_claim_place_taken(_uid, null, p_location_id, _place, p_hike_date, true) then
    raise exception 'xp_claim_place_repeat: Это место уже засчитано в этом году'
      using errcode = '22023', hint = 'xp_claim_place_repeat';
  end if;

  insert into public.xp_claims (user_id, kind, location_id, place_text, region_code, hike_date, altitude, days, description)
  values (_uid, p_kind, p_location_id, _place, p_region_code, p_hike_date, p_altitude, p_days, _description)
  returning id into _id;
  perform public._xp_claim_add_photos(_uid, _id, p_photos, 1, 5);
  return _id;
end
$$;

-- Ответ на «запросить уточнение»: один раз, текст и/или до 5 новых фото.
-- Заявка возвращается в очередь.
create or replace function public.add_xp_claim_info(p_claim uuid, p_text text, p_photos jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _c public.xp_claims%rowtype;
  _text text := nullif(btrim(coalesce(p_text, '')), '');
  _n integer := case when jsonb_typeof(p_photos) = 'array' then jsonb_array_length(p_photos) else 0 end;
begin
  if not public._xp_claims_on() then
    raise exception 'xp_claims_off: Заявки на походы пока закрыты' using errcode = '42501', hint = 'xp_claims_off';
  end if;
  select * into _c from public.xp_claims c where c.id = p_claim and c.user_id = _uid for update;
  if not found then
    raise exception 'xp_claim_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _c.status <> 'info_requested' or _c.info_added_at is not null then
    raise exception 'xp_claim_info_not_requested: Модератор не просил уточнения'
      using errcode = '42501', hint = 'xp_claim_info_not_requested';
  end if;
  if _text is null and _n = 0 then
    raise exception 'invalid_data: Напишите ответ или добавьте фото' using errcode = '22023', hint = 'invalid_data';
  end if;
  if char_length(_text) > 1000 then
    raise exception 'invalid_data: Слишком длинный текст' using errcode = '22023', hint = 'invalid_data';
  end if;
  perform public._xp_claim_add_photos(_uid, _c.id, coalesce(p_photos, '[]'::jsonb), 0, 5);
  update public.xp_claims c set info_text = _text, info_added_at = now(), status = 'pending'
  where c.id = _c.id;
end
$$;

-- Свои заявки: статус, причина отказа из списка, опыт, вопрос модератора и
-- свой ответ, фото. Без внутреннего комментария, без того, кто решал (ТЗ, 9.3).
create or replace function public.my_xp_claims()
returns table (
  id uuid, kind text, location_id uuid, location_name text, place_text text, region_code text,
  hike_date date, altitude integer, days integer, description text, status text, reason_code text,
  xp_awarded integer, info_request text, info_text text, info_added_at timestamptz,
  created_at timestamptz, decided_at timestamptz, photos jsonb
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  return query
  select c.id, c.kind, c.location_id, l.name_ru, c.place_text, c.region_code, c.hike_date, c.altitude, c.days,
    c.description, c.status, c.reason_code, c.xp_awarded, c.info_request, c.info_text, c.info_added_at,
    c.created_at, c.decided_at,
    coalesce((select jsonb_agg(jsonb_build_object('path', p.path) order by p.id)
      from public.xp_claim_photos p where p.claim_id = c.id), '[]'::jsonb)
  from public.xp_claims c
  left join public.locations l on l.id = c.location_id
  where c.user_id = _uid
  order by c.created_at desc
  limit 200;
end
$$;

-- Правило бакета: загрузить фото может вошедший активный при включённом
-- флаге, не больше 10 непривязанных файлов за сутки в своей папке (брошенные
-- раньше не мешают: вкладку могли закрыть между загрузкой и отправкой). Блокировка до
-- конца транзакции: две загрузки разом считаются по очереди.
create or replace function public.xp_claim_photo_upload_allowed()
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
begin
  if _uid is null then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('xp-claim-photos:' || _uid::text, 0));
  return public.is_active_user(_uid)
    and public._xp_claims_on()
    and not exists (select 1 from public.xp_restrictions r where r.user_id = _uid and r.claims_banned_until > now())
    and (select count(*) from storage.objects o
      where o.bucket_id = 'xp-claim-photos'
        and o.name like _uid::text || '/%'
        and o.created_at > now() - interval '1 day'
        and not public._xp_claim_photo_used(o.name)) < 10;
end
$$;

-- ====================================================================
-- Персонал
-- ====================================================================

-- Очередь (ТЗ, 11.1): p_status 'pending' — ждут решения (и уточнения),
-- 'approved', 'rejected', 'all'. У каждой: человек, его лига и опыт, место,
-- высота (своя или места), опыт по умолчанию, фото с EXIF, кто взял в работу
-- (только действующий захват), вопрос и ответ, решение, и другие заявки
-- человека — похожие (same_place) и история модерации.
create or replace function public.staff_xp_claims_queue(p_status text default 'pending')
returns table (
  id uuid, user_id uuid, nick text, user_name text, league text, total integer, account_created_at timestamptz,
  claims_banned_until timestamptz,
  kind text, location_id uuid, location_name text, location_altitude integer, place_text text, region_code text,
  hike_date date, altitude integer, days integer, description text, status text,
  info_request text, info_requested_at timestamptz, info_text text, info_added_at timestamptz,
  default_xp integer, created_at timestamptz,
  claimed_by uuid, claimed_by_name text, claimed_at timestamptz,
  decided_by uuid, decided_by_nick text, decided_at timestamptz, reason_code text, staff_comment text,
  xp_awarded integer, photos jsonb, user_claims jsonb, achievements text[]
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _me uuid := public.assert_moderator();
begin
  if p_status is null or p_status not in ('pending', 'approved', 'rejected', 'all') then
    raise exception 'invalid_data: Неизвестный статус' using errcode = '22023', hint = 'invalid_data';
  end if;
  return query
  select c.id, c.user_id, u.username, u.name,
    public.xp_league_for(coalesce(t.total, 0)), coalesce(t.total, 0), u.created_at,
    case when r.claims_banned_until > now() then r.claims_banned_until end,
    c.kind, c.location_id, l.name_ru, l.altitude, c.place_text, c.region_code,
    c.hike_date, c.altitude, c.days, c.description, c.status,
    c.info_request, c.info_requested_at, c.info_text, c.info_added_at,
    public._xp_claim_default_xp(coalesce(c.altitude, l.altitude), c.days, c.hike_date), c.created_at,
    case when public._tour_review_claim_live(c.claimed_by, c.claimed_at) then c.claimed_by end,
    case when public._tour_review_claim_live(c.claimed_by, c.claimed_at)
      then public._tour_review_claimer_name(c.claimed_by) end,
    case when public._tour_review_claim_live(c.claimed_by, c.claimed_at) then c.claimed_at end,
    -- Свою заявку модератор видит как турист: без внутреннего комментария и решавшего (ТЗ, 9.3).
    case when c.user_id <> _me then c.decided_by end, case when c.user_id <> _me then d.username end,
    c.decided_at, c.reason_code, case when c.user_id <> _me then c.staff_comment end,
    c.xp_awarded,
    coalesce((select jsonb_agg(jsonb_build_object('path', p.path, 'sha256', p.sha256, 'exif', p.exif) order by p.id)
      from public.xp_claim_photos p where p.claim_id = c.id), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object(
        'id', o.id, 'kind', o.kind, 'place', coalesce(ol.name_ru, o.place_text), 'hike_date', o.hike_date,
        'altitude', coalesce(o.altitude, ol.altitude), 'status', o.status, 'reason_code', o.reason_code,
        'xp_awarded', o.xp_awarded, 'decided_at', o.decided_at,
        'decided_by_nick', case when o.user_id <> _me then od.username end,
        'staff_comment', case when o.user_id <> _me then o.staff_comment end, 'created_at', o.created_at,
        'same_place', public._xp_claim_place_key(o.location_id, o.place_text)
                      = public._xp_claim_place_key(c.location_id, c.place_text))
        order by o.created_at desc)
      from (select * from public.xp_claims x where x.user_id = c.user_id and x.id <> c.id
            order by x.created_at desc limit 20) o
      left join public.locations ol on ol.id = o.location_id
      left join public.profiles od on od.id = o.decided_by), '[]'::jsonb),
    case when c.status in ('pending', 'info_requested') then public._xp_claim_achievements(c.user_id, c.kind,
      c.location_id, c.place_text, coalesce(c.altitude, l.altitude), c.hike_date) else '{}' end
  from public.xp_claims c
  join public.profiles u on u.id = c.user_id
  left join public.traveller_xp t on t.user_id = c.user_id
  left join public.xp_restrictions r on r.user_id = c.user_id
  left join public.locations l on l.id = c.location_id
  left join public.profiles d on d.id = c.decided_by
  where case p_status
      when 'pending' then c.status in ('pending', 'info_requested')
      when 'all' then true
      else c.status = p_status
    end
  order by
    case when p_status = 'pending' then c.created_at end asc,
    c.decided_at desc nulls last, c.created_at desc
  limit 200;
end
$$;

-- «Взять в работу» (как staff_claim_tour_review): захват на 30 минут, пока
-- держатель может модерировать. Свою заявку — нельзя; чужой действующий
-- захват — xp_claim_claimed с именем.
create or replace function public.staff_claim_xp_claim(p_claim uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _me uuid := public.assert_moderator();
  _c public.xp_claims%rowtype;
  _name text;
begin
  select * into _c from public.xp_claims c where c.id = p_claim for update;
  if not found then
    raise exception 'xp_claim_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _c.user_id = _me then
    raise exception 'xp_claim_own: Свою заявку решает другой модератор' using errcode = '42501', hint = 'forbidden';
  end if;
  if _c.status not in ('pending', 'info_requested') then
    raise exception 'xp_claim_already_decided: Заявка уже решена' using errcode = '22023', hint = 'xp_claim_already_decided';
  end if;
  if _c.claimed_by is distinct from _me and public._tour_review_claim_live(_c.claimed_by, _c.claimed_at) then
    _name := public._tour_review_claimer_name(_c.claimed_by);
    raise exception 'xp_claim_claimed: Заявку проверяет %', _name using errcode = '23505', hint = 'xp_claim_claimed', detail = _name;
  end if;
  update public.xp_claims c set claimed_by = _me, claimed_at = now() where c.id = _c.id;
end
$$;

-- Решение (ТЗ, 11.1, 11.4): approve — опыт по умолчанию или исправленный в
-- пределах ±50% (claim_adjust_percent), достижения по заявке; reject —
-- причина из списка и внутренний комментарий; request_info — вопрос
-- человеку (виден ему), один раз. Строка заявки под for update: второе
-- решение — xp_claim_already_decided. Свою заявку не решает никто; заявку,
-- которую держит другой модератор, — только администратор.
create or replace function public.staff_decide_xp_claim(
  p_claim uuid,
  p_decision text,
  p_xp integer default null,
  p_reason_code text default null,
  p_comment text default null
)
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
    if _xp > 0 then
      perform public.xp_award(_c.user_id, _xp, 'claim', _c.id::text, 'claim', _me);
    end if;

    -- Достижения по заявке (ТЗ, 7): те же, что очередь показала модератору.
    _tags := public._xp_claim_achievements(_c.user_id, _c.kind, _c.location_id, _c.place_text, _altitude,
      _c.hike_date);
    foreach _tag in array _tags loop
      perform public.xp_unlock_achievement(_c.user_id, _tag);
    end loop;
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

-- Счётчик очереди модератора (ТЗ, 11.1): прежние поля и xp_claims — заявки,
-- которые ждут модератора (уточнения ждут человека и не считаются; свои
-- модератор решать не может — тоже). Тип
-- ответа меняется, поэтому drop и create.
drop function public.moderator_queue_counts();
create function public.moderator_queue_counts()
returns table (
  pending_tours bigint,
  edited_tours bigint,
  reports_new bigint,
  contest_entries_pending bigint,
  contest_comments_pending bigint,
  contest_reports_new bigint,
  xp_claims bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_moderator();
  return query
  select
    (select count(*) from public.tours t where t.status = 'pending_review' and t.deleted_at is null),
    (select count(*) from public.tours t
      where t.status = 'pending_review' and t.edited_after_review and t.deleted_at is null),
    (select count(*) from public.review_reports rr where rr.status = 'new'),
    (select count(*) from public.contest_entries x where x.status = 'pending'),
    (select count(*) from public.contest_comments x where x.status = 'pending'),
    (select count(*) from public.contest_reports x where x.status = 'new'),
    (select count(*) from public.xp_claims x where x.status = 'pending' and x.user_id <> auth.uid());
end
$$;

-- ====================================================================
-- Бакет фото (приватный): владелец пишет в свою папку
-- «<user id>/<имя>.jpg», читают владелец и персонал, удалить можно только
-- свой непривязанный файл. Перезаписывать нельзя никому.
-- ====================================================================
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('xp-claim-photos', 'xp-claim-photos', false, 10485760, array['image/jpeg'])
    on conflict (id) do nothing;
  end if;
end
$$;

drop policy if exists "xp claim photos own insert" on storage.objects;
create policy "xp claim photos own insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'xp-claim-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and lower(storage.extension(name)) in ('jpg', 'jpeg')
    and (metadata is null or lower(metadata ->> 'mimetype') = 'image/jpeg')
    and public.xp_claim_photo_upload_allowed()
  );

drop policy if exists "xp claim photos read" on storage.objects;
create policy "xp claim photos read" on storage.objects for select to authenticated
  using (
    bucket_id = 'xp-claim-photos'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_moderator())
  );

drop policy if exists "xp claim photos delete" on storage.objects;
create policy "xp claim photos delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'xp-claim-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not public._xp_claim_photo_used(name)
  );

-- Удаление аккаунта: заявки уходят каскадом, файлы — в очередь storage_purge
-- (их удаляет telegram-notify, docs/account-deletion.md). Свой триггер, а не
-- правка _profiles_forget: другие задачи её не трогают.
create or replace function public._profiles_forget_xp_claims()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if to_regclass('storage.objects') is not null then
    insert into public.storage_purge (bucket, path)
    select 'xp-claim-photos', o.name from storage.objects o
    where o.bucket_id = 'xp-claim-photos' and o.name like old.id::text || '/%'
    on conflict (bucket, path) do nothing;
  end if;
  return old;
end
$$;
drop trigger if exists profiles_forget_xp_claims on public.profiles;
create trigger profiles_forget_xp_claims
  before delete on public.profiles
  for each row execute function public._profiles_forget_xp_claims();

-- ====================================================================
-- Права на функции
-- ====================================================================
do $$
declare
  _f text;
begin
  foreach _f in array array[
    'public._xp_claims_on()',
    'public._xp_claim_default_xp(integer, integer, date)',
    'public._xp_claim_norm(text)',
    'public._xp_claim_place_key(uuid, text)',
    'public._xp_claim_winter(date)',
    'public._xp_claim_place_taken(uuid, uuid, uuid, text, date, boolean)',
    'public._xp_claim_achievements(uuid, text, uuid, text, integer, date)',
    'public._xp_claim_clean_exif(jsonb)',
    'public._xp_claim_add_photos(uuid, uuid, jsonb, integer, integer)',
    'public._profiles_forget_xp_claims()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', _f);
  end loop;

  foreach _f in array array[
    'public.submit_xp_claim(text, uuid, text, text, date, integer, integer, text, jsonb)',
    'public.add_xp_claim_info(uuid, text, jsonb)',
    'public.my_xp_claims()',
    'public.xp_claim_photo_upload_allowed()',
    -- Правило удаления бакета зовёт её от имени вошедшего (и на чужих бакетах).
    'public._xp_claim_photo_used(text)',
    'public.staff_xp_claims_queue(text)',
    'public.staff_claim_xp_claim(uuid)',
    'public.staff_decide_xp_claim(uuid, text, integer, text, text)',
    'public.moderator_queue_counts()'
  ] loop
    execute format('revoke all on function %s from public, anon', _f);
    execute format('grant execute on function %s to authenticated', _f);
  end loop;
end $$;

insert into public.cc_migration_marks(name) values ('20261207140000_cc_xp_claims') on conflict do nothing;
