-- «Дом кочевника» убран, на его месте в ряду видов — скрытые «Отели»
-- (docs/hotels-plan.md, О1). Раздел людям не открывали: заявок, отзывов и
-- фото в нём не было, были только шесть примеров.
--
--   1. Раздел, которым успели воспользоваться, эта миграция не трогает: есть
--      заявка хозяина или гостя, дом не из примеров, сообщение о доме в
--      очереди бота или файл в бакете — она останавливается с ошибкой.
--   2. delete_own_account() больше не спрашивает о домах. Раньше таблиц:
--      иначе удаление аккаунта сломалось бы у всех.
--   3. Триггеры на чужих таблицах, правила бакета, функции и таблицы домов.
--      Без cascade: чужое, что от них зависит, остановило бы миграцию.
--      Функции с типом строки в аргументах — до таблиц, остальные — после.
--   4. Флаг `nomad_homes` → `hotels` (выключен) и виды сообщений очереди
--      магазина без семи видов домов.
--   5. Вид «Дом кочевника» → «Отели» (type-hotels), скрыт: прежний сайт прячет
--      его только по старому адресу, а уже установленные приложения не прячут
--      совсем. Включит его миграция раздела «Отели» (О5). Тур туда не кладётся.
--   6. apply_category_order() знает «Отели» и «Вокруг света». Здесь она не
--      вызывается: порядок видов не меняется.
--
-- Бакет nomad-homes пуст, его удаляют в панели Supabase: из таблиц хранилища
-- миграции не удаляют.
--
-- Повторный запуск ничего не меняет.

-- ====================================================================
-- 1. Есть что-то, кроме примеров, — остановиться
-- ====================================================================
do $$
declare
  _t text;
  _used boolean;
begin
  foreach _t in array array['nomad_home_applications', 'nomad_home_requests'] loop
    if to_regclass('public.' || _t) is null then
      continue;
    end if;
    execute format('select exists (select 1 from public.%I)', _t) into _used;
    if _used then
      raise exception 'homes_in_use: в % есть строки — разделом уже пользуются, удалять его нельзя', _t;
    end if;
  end loop;
  if to_regclass('public.nomad_homes') is not null then
    execute 'select exists (select 1 from public.nomad_homes where not is_sample)' into _used;
    if _used then
      raise exception 'homes_in_use: в nomad_homes есть дома не из примеров, удалять их нельзя';
    end if;
  end if;
  if exists (select 1 from public.telegram_shop_notifications where kind like 'home\_%') then
    raise exception 'homes_in_use: в telegram_shop_notifications есть сообщения о домах';
  end if;
  if exists (select 1 from storage.objects where bucket_id = 'nomad-homes') then
    raise exception 'homes_in_use: в бакете nomad-homes есть файлы, после миграции их некому удалить';
  end if;
end
$$;

-- ====================================================================
-- 2. Удаление аккаунта без домов
-- ====================================================================
create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _organizer_id uuid;
begin
  if exists (select 1 from public.profiles p where p.id = _uid and p.is_admin) then
    raise exception 'admin_account_delete: Аккаунт администратора здесь удалить нельзя'
      using errcode = '42501', hint = 'admin';
  end if;

  -- Nobody is left waiting: open requests block the deletion.
  select o.id into _organizer_id from public.organizer_profiles o where o.user_id = _uid;
  if _organizer_id is not null and exists (
    select 1 from public.bookings b
    join public.tours t on t.id = b.tour_id
    where t.organizer_id = _organizer_id and b.status in ('new', 'accepted')
  ) then
    raise exception 'organizer_open_bookings: Сначала закройте открытые заявки на ваши туры: ответьте на новые и завершите или отмените подтверждённые'
      using errcode = '42501', hint = 'organizer_open_bookings';
  end if;
  if exists (
    select 1 from public.shop_requests r
    join public.shop_sellers s on s.id = r.seller_id
    where s.user_id = _uid and r.status in ('new', 'accepted')
  ) then
    raise exception 'seller_open_requests: Сначала закройте открытые заявки в вашем магазине: ответьте на новые и отметьте выданные'
      using errcode = '42501', hint = 'seller_open_requests';
  end if;
  if exists (
    select 1 from public.bookings b where b.tourist_id = _uid and b.status in ('new', 'accepted')
  ) then
    raise exception 'tourist_open_bookings: Сначала отмените открытые заявки на туры — они в «Моих заявках»'
      using errcode = '42501', hint = 'tourist_open_bookings';
  end if;
  if exists (
    select 1 from public.shop_requests r where r.user_id = _uid and r.status in ('new', 'accepted')
  ) then
    raise exception 'shop_open_requests: Сначала закройте заявки в магазинах: новую можно отменить в «Моих заявках», о подтверждённой напишите в магазин'
      using errcode = '42501', hint = 'shop_open_requests';
  end if;

  if _organizer_id is not null then
    -- Closed requests go with the tours (bookings.tour_id is «on delete restrict»);
    -- their reviews follow by cascade.
    delete from public.bookings b
    where b.tour_id in (select t.id from public.tours t where t.organizer_id = _organizer_id);
  end if;

  -- The traveller's closed requests stay without the person.
  delete from public.booking_emails e
  where e.booking_id in (select b.id from public.bookings b where b.tourist_id = _uid);
  update public.bookings b
  set contact_name = 'Аккаунт удалён', contact_phone = '', contact_email = null, comment = null
  where b.tourist_id = _uid;
  update public.shop_requests r
  set name = 'Аккаунт удалён', phone = '', comment = null
  where r.user_id = _uid;

  -- The account's shop: off the storefront, nobody is left to answer.
  update public.shop_sellers s set is_active = false where s.user_id = _uid and s.is_active;

  delete from auth.users where id = _uid;
end
$function$;

revoke all on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;

-- ====================================================================
-- 3. Раздел
-- ====================================================================
drop trigger if exists profiles_forget_homes on public.profiles;
drop trigger if exists tour_categories_not_home on public.tour_categories;

drop policy if exists "nomad homes own insert" on storage.objects;
drop policy if exists "nomad homes read" on storage.objects;
drop policy if exists "nomad homes delete" on storage.objects;

-- Тип строки таблицы в аргументах: раньше самих таблиц. Таблиц уже нет —
-- нет и типа, и «if exists» здесь не поможет (повторный запуск).
do $$
begin
  if to_regclass('public.nomad_homes') is not null then
    drop function if exists public._home_card(public.nomad_homes, text);
    drop function if exists public._home_parse(jsonb, uuid, public.nomad_homes);
    drop function if exists public._home_visible(public.nomad_homes);
  end if;
  if to_regclass('public.nomad_home_requests') is not null then
    drop function if exists public._home_request_json(public.nomad_home_requests, text, text);
  end if;
end
$$;

drop table if exists public.nomad_home_review_reports;
drop table if exists public.nomad_home_reviews;
drop table if exists public.nomad_home_requests;
drop table if exists public.nomad_home_busy;
drop table if exists public.nomad_homes;
drop table if exists public.nomad_home_applications;

drop function if exists public._home_application_new_notify();
drop function if exists public._home_busy_days(uuid);
drop function if exists public._home_dates_free(uuid, date, date, uuid);
drop function if exists public._home_host_org();
drop function if exists public._home_media_check(text, uuid[]);
drop function if exists public._home_recalc(uuid);
drop function if exists public._home_region_name(uuid, text);
drop function if exists public._home_review_text(integer, text);
drop function if exists public._home_reviews_recalc();
drop function if exists public._homes_assert_on();
drop function if exists public._homes_on();
drop function if exists public._profiles_forget_homes();
drop function if exists public._tour_categories_not_home();
drop function if exists public.cancel_home_request(uuid);
drop function if exists public.get_nomad_home(text, text);
drop function if exists public.get_nomad_homes(text, uuid, integer, integer, text, integer, integer);
drop function if exists public.home_media_path(text);
drop function if exists public.home_media_upload_allowed();
drop function if exists public.home_media_used(text);
drop function if exists public.host_answer_home_request(uuid, text, text);
drop function if exists public.host_delete_home(uuid);
drop function if exists public.host_home(uuid);
drop function if exists public.host_home_requests(text);
drop function if exists public.host_home_reviews();
drop function if exists public.host_homes();
drop function if exists public.host_reply_home_review(uuid, text);
drop function if exists public.host_save_home(uuid, jsonb);
drop function if exists public.host_set_home_active(uuid, boolean);
drop function if exists public.host_set_home_busy(uuid, date[], boolean);
drop function if exists public.host_submit_home(uuid);
drop function if exists public.my_home_host_application();
drop function if exists public.my_home_requests(text);
drop function if exists public.report_home_review(uuid, text, text);
drop function if exists public.staff_dismiss_home_review_report(uuid);
drop function if exists public.staff_home_counts();
drop function if exists public.staff_home_host_applications(text);
drop function if exists public.staff_home_requests(text);
drop function if exists public.staff_home_review_reports(text);
drop function if exists public.staff_homes(text);
drop function if exists public.staff_review_home(uuid, boolean, text, timestamptz);
drop function if exists public.staff_review_home_host_application(uuid, boolean, text);
drop function if exists public.staff_set_home_review_hidden(uuid, boolean, text);
drop function if exists public.submit_home_host_application(jsonb);
drop function if exists public.submit_home_request(uuid, date, date, integer, text, text, text, text);
drop function if exists public.submit_home_review(uuid, integer, text, text);
drop function if exists public.update_home_review(uuid, integer, text);

-- ====================================================================
-- 4. Флаг и сообщения
-- ====================================================================
alter table public.site_flags drop constraint if exists site_flags_key_check;
delete from public.site_flags where key = 'nomad_homes';
alter table public.site_flags add constraint site_flags_key_check
  check (key in ('shop_rent', 'investors_link', 'shop', 'agents_credit',
    'weather_widget', 'web_push', 'organizer_analytics', 'participants_list',
    'reply_templates', 'review_diff',
    'battle', 'xp_claims', 'league_discounts',
    'battle_nav', 'hike_guides',
    'hotels'));
insert into public.site_flags (key, is_on, audience) values ('hotels', false, 'off')
on conflict (key) do nothing;

alter table public.telegram_shop_notifications drop constraint if exists telegram_shop_notifications_kind_check;
alter table public.telegram_shop_notifications add constraint telegram_shop_notifications_kind_check
  check (kind in ('shop_request_new', 'shop_request_status', 'shop_application_result', 'shop_item_reviewed',
    'shop_review_new', 'shop_application_new', 'shop_item_purge_soon', 'shop_deleted', 'shop_purge_soon'));

-- ====================================================================
-- 5. «Отели» — не вид тура
-- ====================================================================
update public.categories
set slug = 'type-hotels',
    name_ru = 'Отели',
    name_en = 'Hotels',
    names = coalesce(names, '{}'::jsonb) || jsonb_build_object('ky', 'Мейманканалар'),
    synonyms = array_remove(synonyms, 'Дом кочевника'),
    is_active = false
where slug = 'type-nomad-home';

create or replace function public._tour_categories_not_hotels()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if exists (select 1 from public.categories c where c.id = new.category_id and c.slug = 'type-hotels') then
    raise exception 'category_is_hotels: «Отели» — отдельный раздел, а не вид тура. Выберите другой вид'
      using errcode = '22023', hint = 'category_is_hotels';
  end if;
  return new;
end
$function$;
revoke all on function public._tour_categories_not_hotels() from public, anon, authenticated;

drop trigger if exists tour_categories_not_hotels on public.tour_categories;
create trigger tour_categories_not_hotels before insert or update of category_id on public.tour_categories
  for each row execute function public._tour_categories_not_hotels();

-- ====================================================================
-- 6. Порядок видов
-- ====================================================================
create or replace function public.apply_category_order()
returns table (pos integer, wanted text, category text)
language plpgsql
security definer
set search_path = public
as $$
declare
  -- Each place: its name first, then older names it may still have.
  _order constant jsonb := '[
    ["Пешие", "Пешие туры", "Пеший туризм", "Походы", "Треккинг", "Хайкинг"],
    ["Горы", "Горные туры", "Горный туризм", "Альпинизм"],
    ["Вода", "Водные туры", "Водный туризм", "На воде", "Сплавы", "Рафтинг", "Озёра"],
    ["Воздух", "Воздушные туры", "В воздухе", "Параплан", "Парапланы", "Полёты"],
    ["Снег", "Зимние туры", "Зима", "Лыжи", "Горнолыжные туры", "Фрирайд"],
    ["Экскурсии", "Экскурсия", "Городские экскурсии"],
    ["Лошади", "Конные туры", "Конные", "На лошадях", "Конный туризм"],
    ["Авто", "Автопутешествия", "Автотуры", "Авто туры", "Джип-туры", "Джипы"],
    ["Мото", "Мототуры", "Мото туры"],
    ["Вело", "Велотуры", "Вело туры", "Велосипед"],
    ["Отели", "Дом кочевника", "Кочевая жизнь", "Юрты", "Юрта", "Жизнь кочевников"],
    ["Все для туриста", "Снаряжение", "Прокат снаряжения"],
    ["Вокруг света", "Тур.фирмы", "Турфирмы", "Турагентства", "Туроператоры", "Авиабилеты"]
  ]'::jsonb;
  _taken uuid[] := '{}';
  _names text[];
  _name text;
  _id uuid;
  _found text;
begin
  for _i in 0 .. jsonb_array_length(_order) - 1 loop
    _names := array(select jsonb_array_elements_text(_order -> _i));
    _id := null;
    _found := null;
    foreach _name in array _names loop
      select c.id, c.name_ru into _id, _found
      from public.categories c
      where public.i18n_norm(c.name_ru) = public.i18n_norm(_name)
        and not (c.id = any (_taken))
      order by c.is_active desc, c.sort_order, c.created_at
      limit 1;
      exit when _id is not null;
    end loop;

    if _id is not null then
      update public.categories set sort_order = (_i + 1) * 10 where id = _id;
      _taken := _taken || _id;
    else
      raise notice 'category % «%»: not found', _i + 1, _names[1];
    end if;
    pos := _i + 1;
    wanted := _names[1];
    category := _found;
    return next;
  end loop;

  -- Everything else after the list, in the order it had.
  with rest as (
    select c.id, row_number() over (order by c.sort_order, c.created_at, c.id) as n
    from public.categories c
    where not (c.id = any (_taken))
  )
  update public.categories c
  set sort_order = 1000 + rest.n * 10
  from rest
  where c.id = rest.id;
end;
$$;

revoke all on function public.apply_category_order() from public, anon, authenticated;

insert into public.cc_migration_marks(name) values ('20261222130000_cc_hotels_replace_homes') on conflict do nothing;
