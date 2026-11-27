-- Корзина: удалённые туры и товары стираются насовсем через 14 дней
-- (docs/trash.md).
--
-- Тур и раньше удалялся мягко (tours.deleted_at) и лежал в базе вечно; вернуть
-- его было нельзя. Товар магазина стирался сразу. Теперь у обоих 14 дней в
-- корзине — public.trash:
--
-- 1) Тур, удалённый организатором (soft_delete_tour) или админом
--    (admin_delete_tour), попадает в корзину триггером на tours.deleted_at.
--    Туры, удалённые раньше, тоже: им 14 дней отсчитываются от этой миграции.
-- 2) Товар при удалении (seller_delete_shop_item, admin_delete_shop_item)
--    переносится в корзину целиком (data) и уходит из shop_items, как раньше,
--    поэтому ни одна функция, читающая товары, не меняется. Его фото остаются:
--    функции удаления больше не возвращают файлы, а shop_media_used считает
--    фото из корзины занятыми.
-- 3) Вернуть: команда — любое; организатор и магазин — то, что удалили сами
--    (trash_restore). Стереть сразу: администратор (trash_purge_now).
-- 4) Раз в сутки (pg_cron, trash_daily): за 2 дня до срока — сообщение в
--    Telegram автору (тур — организатору, «tour_purge_soon»; товар — аккаунту
--    магазина, «shop_item_purge_soon»); в срок — стирание. Тур, на который
--    туристы оставляли заявки, не стирается никогда: заявки, история и отзывы
--    туристов остаются (bookings.tour_id — on delete restrict); он остаётся в
--    корзине скрытым.
-- 5) Файлы стёртого (фото тура в tour-media, если их нет у другого тура; фото
--    товара в shop-media, если они больше нигде не стоят) — в очередь
--    storage_purge; их удаляет telegram-notify через Storage API.
--
-- Заменяется только telegram_notifications_claim (новый флаг
-- p_trash_warnings; прежнее определение — 20261126100000_cc_tour_departures.sql)
-- и shop_media_used, seller_delete_shop_item, admin_delete_shop_item (прежние —
-- 20261120100000_cc_shop_sellers.sql). Повторный запуск ничего не меняет.

-- ---------- 1) корзина ----------
create table if not exists public.trash (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('tour', 'shop_item')),
  -- id тура или товара (у товара — прежний id, с ним он и вернётся).
  entity_id uuid not null,
  title text not null default '',
  -- Кого предупредить и кто может вернуть удалённое собой: аккаунт организатора
  -- или магазина.
  owner_id uuid references public.profiles (id) on delete set null,
  seller_id uuid references public.shop_sellers (id) on delete cascade,
  -- Товар целиком, как он был в shop_items.
  data jsonb,
  photos text[] not null default '{}',
  deleted_by uuid references public.profiles (id) on delete set null,
  by_owner boolean not null default false,
  deleted_at timestamptz not null default now(),
  purge_after timestamptz not null default now() + interval '14 days',
  warned_at timestamptz,
  unique (kind, entity_id)
);
create index if not exists trash_purge_after_idx on public.trash (purge_after);
create index if not exists trash_owner_idx on public.trash (owner_id);
alter table public.trash enable row level security;
revoke all on public.trash from public, anon, authenticated;

-- Файлы стёртого: их удаляет telegram-notify (Storage API).
create table if not exists public.storage_purge (
  id bigint generated always as identity primary key,
  bucket text not null,
  path text not null,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  unique (bucket, path)
);
alter table public.storage_purge enable row level security;
revoke all on public.storage_purge from public, anon, authenticated;
revoke all on sequence public.storage_purge_id_seq from public, anon, authenticated;

-- Тур с заявками туристов не стирается.
create or replace function public._trash_kept(_kind text, _entity uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select _kind = 'tour' and exists (select 1 from public.bookings b where b.tour_id = _entity)
$$;

-- ---------- 2) тур в корзину и обратно ----------
create or replace function public._tours_trash()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  _owner uuid;
begin
  if tg_op = 'DELETE' then
    delete from public.trash where kind = 'tour' and entity_id = old.id;
    return old;
  end if;
  if old.deleted_at is null and new.deleted_at is not null then
    select o.user_id into _owner from public.organizer_profiles o where o.id = new.organizer_id;
    insert into public.trash (kind, entity_id, title, owner_id, deleted_by, by_owner, deleted_at, purge_after)
    values ('tour', new.id, coalesce(new.title, ''), _owner, auth.uid(),
      auth.uid() is not null and auth.uid() = _owner, new.deleted_at, now() + interval '14 days')
    on conflict (kind, entity_id) do update
      set title = excluded.title, owner_id = excluded.owner_id, deleted_by = excluded.deleted_by,
        by_owner = excluded.by_owner, deleted_at = excluded.deleted_at,
        purge_after = excluded.purge_after, warned_at = null;
  elsif old.deleted_at is not null and new.deleted_at is null then
    delete from public.trash where kind = 'tour' and entity_id = new.id;
  end if;
  return new;
end
$function$;

drop trigger if exists tours_trash on public.tours;
create trigger tours_trash
  after update of deleted_at on public.tours
  for each row execute function public._tours_trash();
drop trigger if exists tours_trash_gone on public.tours;
create trigger tours_trash_gone
  after delete on public.tours
  for each row execute function public._tours_trash();

-- Туры, удалённые до этой миграции: 14 дней с сегодняшнего дня.
insert into public.trash (kind, entity_id, title, owner_id, deleted_at, purge_after)
select 'tour', t.id, coalesce(t.title, ''), o.user_id, t.deleted_at, now() + interval '14 days'
from public.tours t
left join public.organizer_profiles o on o.id = t.organizer_id
where t.deleted_at is not null
on conflict (kind, entity_id) do nothing;

-- ---------- 3) товар в корзину ----------
create or replace function public._shop_item_to_trash(_i public.shop_items)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _owner uuid := (select s.user_id from public.shop_sellers s where s.id = _i.seller_id);
begin
  insert into public.trash (kind, entity_id, title, owner_id, seller_id, data, photos, deleted_by, by_owner)
  values ('shop_item', _i.id, coalesce(_i.title_ru, ''), _owner, _i.seller_id, to_jsonb(_i),
    public.shop_item_all_photos(_i), auth.uid(), auth.uid() is not null and auth.uid() = _owner)
  on conflict (kind, entity_id) do update
    set data = excluded.data, photos = excluded.photos, deleted_by = excluded.deleted_by,
      by_owner = excluded.by_owner, deleted_at = now(), purge_after = now() + interval '14 days',
      warned_at = null;
  delete from public.shop_items where id = _i.id;
end
$function$;

-- Из 20261120100000_cc_shop_sellers.sql: товар уходит в корзину, файлы остаются
-- (возвращается пустой список — странице нечего удалять).
create or replace function public.admin_delete_shop_item(p_id uuid)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _row public.shop_items;
begin
  select * into _row from public.shop_items where id = p_id for update;
  if not found then
    raise exception 'shop_item_not_found: Товар не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform public._shop_item_to_trash(_row);
  perform public.log_admin_action('shop.item.delete', 'shop_item', p_id, to_jsonb(_row), null);
  return '{}'::text[];
end
$$;

create or replace function public.seller_delete_shop_item(p_id uuid)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.shop_sellers := public.shop_my_seller(true);
  _i public.shop_items;
begin
  select * into _i from public.shop_items i where i.id = p_id and i.seller_id = _s.id for update;
  if not found then
    raise exception 'shop_item_not_found: Товар не найден' using errcode = 'P0002', hint = 'item_not_found';
  end if;
  perform public._shop_item_to_trash(_i);
  return '{}'::text[];
end
$$;

-- Из 20261120100000_cc_shop_sellers.sql: фото товара в корзине тоже заняты.
create or replace function public.shop_media_used(_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
      select 1 from public.shop_items i
      where exists (select 1 from unnest(i.photos) p where public.shop_media_path(p) = _name)
        or exists (select 1 from jsonb_array_elements_text(
            case when jsonb_typeof(i.pending_edit -> 'photos') = 'array' then i.pending_edit -> 'photos' else '[]'::jsonb end) p
          where public.shop_media_path(p) = _name))
    or exists (select 1 from public.shop_sellers s where public.shop_media_path(s.logo_url) = _name)
    or exists (select 1 from public.trash t
      where t.kind = 'shop_item' and exists (select 1 from unnest(t.photos) p where public.shop_media_path(p) = _name))
$$;

-- ---------- 4) списки ----------
create or replace function public._trash_json(t public.trash)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', t.id,
    'kind', t.kind,
    'entity_id', t.entity_id,
    'title', t.title,
    'photo', case when t.kind = 'shop_item' then t.photos[1]
      else (select m.url from public.tour_media m where m.tour_id = t.entity_id
            order by m.is_cover desc, m.sort_order, m.created_at limit 1) end,
    'deleted_at', t.deleted_at,
    'purge_after', t.purge_after,
    'by_owner', t.by_owner,
    'kept', public._trash_kept(t.kind, t.entity_id))
$$;

-- Вся корзина для команды: кто владелец и кто удалил.
create or replace function public.staff_trash()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
begin
  return coalesce((
    select jsonb_agg(public._trash_json(t) || jsonb_build_object(
      'owner', (select coalesce('@' || p.username, p.name) from public.profiles p where p.id = t.owner_id),
      'deleted_by', (select p.name from public.profiles p where p.id = t.deleted_by),
      'place', case when t.kind = 'shop_item'
        then (select s.name from public.shop_sellers s where s.id = t.seller_id)
        else (select o.display_name from public.tours x join public.organizer_profiles o on o.id = x.organizer_id
              where x.id = t.entity_id) end)
      order by t.deleted_at desc, t.id)
    from public.trash t
  ), '[]'::jsonb);
end
$$;

-- Своё удалённое: туры организатора и товары магазина этого аккаунта.
create or replace function public.my_trash()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
begin
  return coalesce((
    select jsonb_agg(public._trash_json(t) order by t.deleted_at desc, t.id)
    from public.trash t
    where (t.kind = 'tour' and exists (
        select 1 from public.tours x join public.organizer_profiles o on o.id = x.organizer_id
        where x.id = t.entity_id and o.user_id = _uid))
      or (t.kind = 'shop_item' and exists (
        select 1 from public.shop_sellers s where s.id = t.seller_id and s.user_id = _uid))
  ), '[]'::jsonb);
end
$$;

-- ---------- 5) вернуть ----------
create or replace function public.trash_restore(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _staff boolean := coalesce(public.is_moderator(), false);
  _t public.trash;
  _i public.shop_items;
begin
  select * into _t from public.trash where id = p_id for update;
  if not found then
    raise exception 'trash_not_found: Уже стёрто или возвращено. Обновите страницу'
      using errcode = 'P0002', hint = 'trash_not_found';
  end if;
  if not _staff then
    if _t.owner_id is distinct from _uid then
      raise exception 'trash_not_found: Уже стёрто или возвращено. Обновите страницу'
        using errcode = 'P0002', hint = 'trash_not_found';
    end if;
    if not _t.by_owner then
      raise exception 'trash_not_yours: Это удалила команда Tourricon. Чтобы вернуть, напишите нам'
        using errcode = '42501', hint = 'trash_not_yours';
    end if;
    if _t.kind = 'shop_item' then
      perform public.shop_my_seller(true);
    end if;
  end if;

  if _t.kind = 'tour' then
    update public.tours set deleted_at = null where id = _t.entity_id;
  else
    _i := jsonb_populate_record(null::public.shop_items, _t.data);
    if exists (select 1 from public.shop_items i where i.seller_id = _i.seller_id and i.slug = _i.slug) then
      raise exception 'trash_slug_taken: У магазина уже есть товар с таким адресом страницы'
        using errcode = '23505', hint = 'trash_slug_taken';
    end if;
    if _i.reviewed_by is not null and not exists (select 1 from public.profiles p where p.id = _i.reviewed_by) then
      _i.reviewed_by := null;
    end if;
    insert into public.shop_items select (_i).*;
  end if;
  delete from public.trash where id = _t.id;

  if _staff then
    perform public.log_admin_action('trash.restore', _t.kind, _t.entity_id, null,
      jsonb_build_object('title', _t.title));
  end if;
  return jsonb_build_object('kind', _t.kind, 'entity_id', _t.entity_id);
end
$$;

-- ---------- 6) стереть ----------
-- Стирает одну запись корзины (не тур с заявками): строку, а файлы — в очередь.
create or replace function public._trash_purge(_t public.trash)
returns boolean
language plpgsql
security definer
set search_path = public
as $function$
declare
  _paths text[];
begin
  if public._trash_kept(_t.kind, _t.entity_id) then
    return false;
  end if;
  if _t.kind = 'tour' then
    select coalesce(array_agg(distinct substring(m.url from '/storage/v1/object/public/tour-media/([^?#]+)')), '{}')
    into _paths
    from public.tour_media m
    where m.tour_id = _t.entity_id
      and m.url like '%/storage/v1/object/public/tour-media/%'
      and not exists (select 1 from public.tour_media o where o.url = m.url and o.tour_id <> _t.entity_id);
    delete from public.tours where id = _t.entity_id;
    delete from public.trash where id = _t.id;
    insert into public.storage_purge (bucket, path)
    select 'tour-media', p from unnest(_paths) p where p is not null
    on conflict (bucket, path) do nothing;
  else
    delete from public.trash where id = _t.id;
    insert into public.storage_purge (bucket, path)
    select 'shop-media', x.p
    from (select distinct public.shop_media_path(u) as p from unnest(_t.photos) u) x
    where x.p is not null and not public.shop_media_used(x.p)
    on conflict (bucket, path) do nothing;
  end if;
  return true;
end
$function$;

-- Администратор стирает сразу, не дожидаясь срока.
create or replace function public.trash_purge_now(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _t public.trash;
begin
  select * into _t from public.trash where id = p_id for update;
  if not found then
    raise exception 'trash_not_found: Уже стёрто или возвращено. Обновите страницу'
      using errcode = 'P0002', hint = 'trash_not_found';
  end if;
  if not public._trash_purge(_t) then
    raise exception 'trash_kept: На тур оставляли заявки туристов: он не стирается, чтобы сохранить их историю'
      using errcode = '22023', hint = 'trash_kept';
  end if;
  perform public.log_admin_action('trash.purge', _t.kind, _t.entity_id,
    jsonb_build_object('title', _t.title), null);
end
$$;

-- ---------- 7) Telegram: «удалится насовсем через 2 дня» ----------
alter table public.telegram_notifications drop constraint if exists telegram_notifications_kind_check;
alter table public.telegram_notifications add constraint telegram_notifications_kind_check
  check (kind = any (array['booking_new', 'booking_accepted', 'booking_rejected',
    'booking_cancelled_by_tourist', 'booking_cancelled_by_organizer', 'booking_completed',
    'test', 'tour_edited', 'whatsapp_login', 'trip_reminder', 'seat_free', 'tour_purge_soon']));

alter table public.telegram_shop_notifications drop constraint if exists telegram_shop_notifications_kind_check;
alter table public.telegram_shop_notifications add constraint telegram_shop_notifications_kind_check
  check (kind in ('shop_request_new', 'shop_request_status', 'shop_application_result', 'shop_item_reviewed',
    'shop_review_new', 'shop_application_new', 'shop_item_purge_soon'));

-- Предупреждение автору; true — сообщение поставлено в очередь.
create or replace function public._trash_warn(_t public.trash)
returns boolean
language plpgsql
security definer
set search_path = public
as $function$
declare
  _account public.telegram_accounts;
  _lang text;
  _data jsonb := jsonb_build_object('title', _t.title, 'purge_after', _t.purge_after, 'by_owner', _t.by_owner);
begin
  if _t.owner_id is null or not public.is_active_user(_t.owner_id) then
    return false;
  end if;
  if _t.kind = 'shop_item' then
    if public.shop_chat_of(_t.owner_id) is null then
      return false;
    end if;
    perform public.shop_account_notify(_t.owner_id, 'shop_item_purge_soon', 'purge_soon:' || _t.id, 'ru',
      _data || jsonb_build_object('seller_name', (select s.name from public.shop_sellers s where s.id = _t.seller_id)));
    return true;
  end if;
  select * into _account from public.telegram_accounts a where a.user_id = _t.owner_id;
  if not found or _account.chat_id is null or not _account.bot_can_message
    or not _account.notify_bookings or _account.bot_blocked_at is not null then
    return false;
  end if;
  select case when p.preferred_language in ('en', 'ky') then p.preferred_language else 'ru' end into _lang
  from public.profiles p where p.id = _t.owner_id;
  insert into public.telegram_notifications (dedupe_key, kind, user_id, chat_id, lang, data)
  values ('tour_purge_soon:' || _t.id, 'tour_purge_soon', _t.owner_id, _account.chat_id, coalesce(_lang, 'ru'),
    _data || jsonb_build_object('tour_id', _t.entity_id))
  on conflict (dedupe_key) do nothing;
  return true;
end
$function$;

-- Живое определение (20261126100000_cc_tour_departures.sql) с p_trash_warnings.
drop function if exists public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean);
create or replace function public.telegram_notifications_claim(
  p_limit integer default 20,
  p_tour_edits boolean default false,
  p_whatsapp_login boolean default false,
  p_trip_reminders boolean default false,
  p_seat_free boolean default false,
  -- …and tour_purge_soon (docs/trash.md).
  p_trash_warnings boolean default false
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

-- ---------- 8) раз в сутки ----------
-- Предупреждает за 2 дня, стирает в срок, будит telegram-notify. {warned, purged}.
create or replace function public.trash_daily()
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _t public.trash;
  _warned integer := 0;
  _purged integer := 0;
  _s public.telegram_settings%rowtype;
begin
  for _t in
    select * from public.trash t
    where t.warned_at is null and t.purge_after <= now() + interval '2 days'
      and not public._trash_kept(t.kind, t.entity_id)
    order by t.purge_after
    for update skip locked
  loop
    if public._trash_warn(_t) then
      _warned := _warned + 1;
    end if;
    update public.trash set warned_at = now() where id = _t.id;
  end loop;

  for _t in
    select * from public.trash t where t.purge_after <= now() order by t.purge_after for update skip locked
  loop
    if public._trash_purge(_t) then
      _purged := _purged + 1;
    end if;
  end loop;

  if _warned > 0 or exists (select 1 from public.storage_purge) then
    select * into _s from public.telegram_settings where id;
    if _s.function_url is not null and exists (select 1 from pg_extension where extname = 'pg_net') then
      execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 10000)'
        using _s.function_url, '{}'::jsonb,
          jsonb_build_object('content-type', 'application/json', 'x-cron-secret', _s.cron_secret::text);
    end if;
  end if;
  return jsonb_build_object('warned', _warned, 'purged', _purged);
end
$function$;

-- Файлы для telegram-notify: до 100 за раз; после удаления — trash_files_done.
create or replace function public.trash_files_claim(p_limit integer default 100)
returns jsonb
language sql
security definer
set search_path = public
as $$
  with picked as (
    update public.storage_purge f set attempts = f.attempts + 1
    where f.id in (
      select x.id from public.storage_purge x where x.attempts < 5
      order by x.id limit greatest(coalesce(p_limit, 100), 1) for update skip locked)
    returning f.id, f.bucket, f.path
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'bucket', bucket, 'path', path) order by id), '[]'::jsonb)
  from picked
$$;

create or replace function public.trash_files_done(p_ids bigint[])
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.storage_purge where id = any (coalesce(p_ids, '{}'))
$$;

-- 10:20 в Бишкеке (04:20 UTC), где есть pg_cron (на e2e-стенде нет).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $cron$ select cron.schedule('trash-daily', '20 4 * * *', 'select public.trash_daily()') $cron$;
  end if;
end
$$;

-- ---------- права ----------
revoke all on function public._trash_kept(text, uuid) from public, anon, authenticated;
revoke all on function public._tours_trash() from public, anon, authenticated;
revoke all on function public._shop_item_to_trash(public.shop_items) from public, anon, authenticated;
revoke all on function public._trash_json(public.trash) from public, anon, authenticated;
revoke all on function public._trash_purge(public.trash) from public, anon, authenticated;
revoke all on function public._trash_warn(public.trash) from public, anon, authenticated;
revoke all on function public.staff_trash() from public, anon;
grant execute on function public.staff_trash() to authenticated;
revoke all on function public.my_trash() from public, anon;
grant execute on function public.my_trash() to authenticated;
revoke all on function public.trash_restore(uuid) from public, anon;
grant execute on function public.trash_restore(uuid) to authenticated;
revoke all on function public.trash_purge_now(uuid) from public, anon;
grant execute on function public.trash_purge_now(uuid) to authenticated;
revoke all on function public.trash_daily() from public, anon, authenticated;
grant execute on function public.trash_daily() to service_role;
revoke all on function public.trash_files_claim(integer) from public, anon, authenticated;
grant execute on function public.trash_files_claim(integer) to service_role;
revoke all on function public.trash_files_done(bigint[]) from public, anon, authenticated;
grant execute on function public.trash_files_done(bigint[]) to service_role;
revoke all on function public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean, boolean)
  from public, anon, authenticated;
grant execute on function public.telegram_notifications_claim(integer, boolean, boolean, boolean, boolean, boolean)
  to service_role;
