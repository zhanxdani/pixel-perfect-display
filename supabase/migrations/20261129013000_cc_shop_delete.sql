-- Удаление магазина целиком (docs/shop.md, «Удалить магазин»; docs/trash.md).
--
-- 1) Модератор или администратор — «Удалить магазин» с причиной
--    (staff_delete_shop). Магазин сразу пропадает с сайта вместе с товарами
--    (is_active = false; включить его, пока он удалён, нельзя — триггер),
--    открытые заявки туристов закрываются: «отклонена» с пояснением, туристу —
--    сообщение, как при любом отказе (shop_request_move). Владельцу — сообщение
--    в Telegram (shop_deleted). Магазин лежит в корзине (trash, вид 'shop')
--    14 дней.
-- 2) Вернуть может только команда (trash_restore): магазин снова виден, как
--    был до удаления. Закрытые заявки остаются закрытыми.
-- 3) Через 14 дней (trash_daily) или сразу — администратор («Стереть сейчас»,
--    trash_purge_now) — стирание: товары (и удалённые товары магазина в
--    корзине), отзывы, логотип и фото — в очередь storage_purge. Если туристы
--    оставляли заявки, остаётся одно название (без аккаунта, контактов, адреса,
--    описания и логотипа, purged_at), чтобы у них сохранилась история заявок с
--    пометкой «магазин удалён»; иначе строка магазина удаляется. Аккаунт
--    перестаёт быть магазином. За 2 дня до срока — предупреждение владельцу
--    (shop_purge_soon).
-- 4) Заявка в удалённый магазин: в JSON заявки seller.deleted = true, отзыв на
--    него не оставить. Кабинет удалённого магазина — только чтение; что с ним,
--    говорит my_shop_deleted().
--
-- Заменяет _trash_json, trash_restore, _trash_warn
-- (20261128180000_cc_trash_fixes.sql), _trash_purge
-- (20261127160000_cc_trash.sql), shop_request_json
-- (20261120140000_cc_shop_reviews.sql). Повторный запуск ничего не меняет.

-- ---------- 1) столбцы и правила ----------
alter table public.shop_sellers
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_reason text,
  -- Стёрт: осталось одно название для истории заявок туристов.
  add column if not exists purged_at timestamptz;

alter table public.trash drop constraint if exists trash_kind_check;
alter table public.trash add constraint trash_kind_check check (kind in ('tour', 'shop_item', 'shop'));

alter table public.telegram_shop_notifications drop constraint if exists telegram_shop_notifications_kind_check;
alter table public.telegram_shop_notifications add constraint telegram_shop_notifications_kind_check
  check (kind in ('shop_request_new', 'shop_request_status', 'shop_application_result', 'shop_item_reviewed',
    'shop_review_new', 'shop_application_new', 'shop_item_purge_soon', 'shop_deleted', 'shop_purge_soon'));

-- Удалённый магазин не показывается, кто бы ни включал его (переключатель
-- «Показан», возврат после блокировки аккаунта).
create or replace function public._shop_sellers_deleted_hidden()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.deleted_at is not null then
    new.is_active := false;
  end if;
  return new;
end
$$;

drop trigger if exists shop_sellers_deleted_hidden on public.shop_sellers;
create trigger shop_sellers_deleted_hidden
  before insert or update on public.shop_sellers
  for each row execute function public._shop_sellers_deleted_hidden();

-- ---------- 2) удалить ----------
create or replace function public.staff_delete_shop(p_id uuid, p_reason text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _reason text := btrim(coalesce(p_reason, ''));
  _s public.shop_sellers;
  _t public.trash;
  _closed integer := 0;
  _r record;
begin
  if char_length(_reason) < 3 or char_length(_reason) > 500 then
    raise exception 'shop_reason_required: Укажите причину, от 3 до 500 символов'
      using errcode = '22023', hint = 'reason_required';
  end if;
  select * into _s from public.shop_sellers s where s.id = p_id for update;
  if not found or _s.purged_at is not null then
    raise exception 'shop_seller_not_found: Магазин не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _s.deleted_at is not null then
    raise exception 'shop_already_deleted: Магазин уже удалён: он в «Корзине»'
      using errcode = '22023', hint = 'already_deleted';
  end if;

  insert into public.trash (kind, entity_id, title, owner_id, seller_id, data, deleted_by, by_owner)
  values ('shop', _s.id, _s.name, _s.user_id, _s.id,
    jsonb_build_object('is_active', _s.is_active, 'reason', _reason), _uid, false)
  on conflict (kind, entity_id) do update
    set data = excluded.data, deleted_by = excluded.deleted_by, by_owner = false, deleted_at = now(),
      purge_after = now() + interval '14 days', warned_at = null
  returning * into _t;
  update public.shop_sellers set deleted_at = now(), deleted_reason = _reason, updated_at = now()
  where id = _s.id;

  -- Никто не остаётся ждать: открытые заявки закрываются, туристу — сообщение.
  for _r in
    select r.id from public.shop_requests r where r.seller_id = _s.id and r.status in ('new', 'accepted')
  loop
    perform public.shop_request_move(_r.id, null, 'rejected',
      'Магазин удалён с Tourricon, заявка закрыта. Выберите вещь у другого магазина.', false);
    _closed := _closed + 1;
  end loop;

  if _s.user_id is not null and public.shop_chat_of(_s.user_id) is not null then
    perform public.shop_account_notify(_s.user_id, 'shop_deleted', 'shop_deleted:' || _t.id || ':' || _t.deleted_at,
      'ru', jsonb_build_object('seller_name', _s.name, 'reason', _reason, 'purge_after', _t.purge_after));
  end if;
  perform public.log_admin_action('shop.seller.delete', 'shop_seller', _s.id, to_jsonb(_s),
    jsonb_build_object('reason', _reason, 'requests_closed', _closed));
  return _closed;
end
$$;

-- Для кабинета: удалён ли магазин этого аккаунта, почему и когда сотрётся.
create or replace function public.my_shop_deleted()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('deleted_at', s.deleted_at, 'reason', s.deleted_reason,
    'purge_after', (select t.purge_after from public.trash t where t.kind = 'shop' and t.entity_id = s.id))
  from public.shop_sellers s
  where s.user_id = auth.uid() and s.deleted_at is not null and s.purged_at is null
$$;

-- ---------- 3) корзина ----------
-- Как в 20261128180000_cc_trash_fixes.sql; у магазина — его логотип.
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
      when t.kind = 'shop' then (select s.logo_url from public.shop_sellers s where s.id = t.entity_id)
      else (select m.url from public.tour_media m where m.tour_id = t.entity_id
            order by m.is_cover desc, m.sort_order, m.created_at limit 1) end,
    'deleted_at', t.deleted_at,
    'purge_after', t.purge_after,
    'by_owner', t.by_owner,
    -- Кто удалил: 'owner' — сам автор, 'staff' — команда, 'unknown' — неизвестно
    -- (тур удалён до корзины, либо аккаунта удалившего больше нет).
    'by', case when t.by_owner then 'owner' when t.deleted_by is not null then 'staff' else 'unknown' end,
    -- Открытые заявки на удалённый тур (удалён до правила tour_open_bookings).
    'open_bookings', case when t.kind = 'tour' then
      (select count(*) from public.bookings b where b.tour_id = t.entity_id and b.status in ('new', 'accepted'))
      else 0 end,
    -- Удалённый магазин: причина и сколько у него товаров.
    'reason', case when t.kind = 'shop' then t.data ->> 'reason' end,
    'items', case when t.kind = 'shop' then
      (select count(*) from public.shop_items i where i.seller_id = t.entity_id) else null end,
    'kept', public._trash_kept(t.kind, t.entity_id))
$$;

-- Как в 20261128180000_cc_trash_fixes.sql; магазин возвращает только команда.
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
    -- Чьё это — по нынешнему владельцу, как в my_trash.
    if public._trash_owner(_t) is distinct from _uid then
      raise exception 'trash_not_found: Уже стёрто или возвращено. Обновите страницу'
        using errcode = 'P0002', hint = 'trash_not_found';
    end if;
    if not _t.by_owner then
      if _t.deleted_by is null then
        raise exception 'trash_not_yours: Чтобы вернуть это, напишите нам'
          using errcode = '42501', hint = 'trash_not_yours';
      end if;
      raise exception 'trash_not_yours: Это удалила команда Tourricon. Чтобы вернуть, напишите нам'
        using errcode = '42501', hint = 'trash_not_yours';
    end if;
    if _t.kind = 'shop_item' then
      perform public.shop_my_seller(true);
    end if;
  end if;

  if _t.kind = 'tour' then
    update public.tours set deleted_at = null where id = _t.entity_id;
  elsif _t.kind = 'shop' then
    update public.shop_sellers
    set deleted_at = null, deleted_reason = null,
      is_active = coalesce((_t.data ->> 'is_active')::boolean, true), updated_at = now()
    where id = _t.entity_id;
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

-- Как в 20261127160000_cc_trash.sql, и магазин: товары, отзывы, файлы; от
-- магазина с заявками остаётся одно название.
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
  elsif _t.kind = 'shop' then
    -- Логотип, фото товаров и удалённых товаров магазина.
    select coalesce(array_agg(distinct x.p), '{}') into _paths
    from (
      select public.shop_media_path(s.logo_url) as p from public.shop_sellers s where s.id = _t.entity_id
      union all
      select public.shop_media_path(u) from public.shop_items i, unnest(public.shop_item_all_photos(i)) u
      where i.seller_id = _t.entity_id
      union all
      select public.shop_media_path(u) from public.trash x, unnest(x.photos) u
      where x.kind = 'shop_item' and x.seller_id = _t.entity_id
    ) x
    where x.p is not null;
    delete from public.trash where kind = 'shop_item' and seller_id = _t.entity_id;
    delete from public.shop_items where seller_id = _t.entity_id;
    delete from public.shop_reviews where seller_id = _t.entity_id;
    if exists (select 1 from public.shop_requests r where r.seller_id = _t.entity_id) then
      update public.shop_sellers
      set user_id = null, city = null, address = null, region_id = null, logo_url = null,
        description_ru = null, description_en = null, description_ky = null, phone = null, whatsapp = null,
        telegram_chat_id = null, hours = null, partner_id = null, is_active = false,
        purged_at = now(), updated_at = now()
      where id = _t.entity_id;
      delete from public.trash where id = _t.id;
    else
      -- Строка корзины уходит каскадом (trash.seller_id).
      delete from public.shop_sellers where id = _t.entity_id;
      delete from public.trash where id = _t.id;
    end if;
    insert into public.storage_purge (bucket, path)
    select 'shop-media', p from unnest(_paths) p
    where not public.shop_media_used(p)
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

-- Как в 20261128180000_cc_trash_fixes.sql; магазину — «shop_purge_soon».
create or replace function public._trash_warn(_t public.trash)
returns boolean
language plpgsql
security definer
set search_path = public
as $function$
declare
  _account public.telegram_accounts;
  _lang text;
  _owner uuid := public._trash_owner(_t);
  _data jsonb := jsonb_build_object('title', _t.title, 'purge_after', _t.purge_after, 'by_owner', _t.by_owner,
    'by', case when _t.by_owner then 'owner' when _t.deleted_by is not null then 'staff' else 'unknown' end);
begin
  if _owner is null or not public.is_active_user(_owner) then
    return false;
  end if;
  if _t.kind in ('shop_item', 'shop') then
    if public.shop_chat_of(_owner) is null then
      return false;
    end if;
    perform public.shop_account_notify(_owner,
      case when _t.kind = 'shop' then 'shop_purge_soon' else 'shop_item_purge_soon' end,
      'purge_soon:' || _t.id, 'ru',
      _data || jsonb_build_object('seller_name', (select s.name from public.shop_sellers s where s.id = _t.seller_id)));
    return true;
  end if;
  select * into _account from public.telegram_accounts a where a.user_id = _owner;
  if not found or _account.chat_id is null or not _account.bot_can_message
    or not _account.notify_bookings or _account.bot_blocked_at is not null then
    return false;
  end if;
  select case when p.preferred_language in ('en', 'ky') then p.preferred_language else 'ru' end into _lang
  from public.profiles p where p.id = _owner;
  insert into public.telegram_notifications (dedupe_key, kind, user_id, chat_id, lang, data)
  values ('tour_purge_soon:' || _t.id, 'tour_purge_soon', _owner, _account.chat_id, coalesce(_lang, 'ru'),
    _data || jsonb_build_object('tour_id', _t.entity_id))
  on conflict (dedupe_key) do nothing;
  return true;
end
$function$;

-- ---------- 4) заявка в удалённый магазин ----------
-- Как в 20261120140000_cc_shop_reviews.sql: seller.deleted, и отзыв на
-- удалённый магазин не оставить.
create or replace function public.shop_request_json(r public.shop_requests, p_lang text, p_staff boolean)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', r.id,
    'status', r.status,
    'mode', r.mode,
    'date_from', r.date_from,
    'date_to', r.date_to,
    'quantity', r.quantity,
    'size', r.size,
    'comment', r.comment,
    'price', r.price,
    'deposit', r.deposit,
    'total', r.total,
    'seller_note', r.seller_note,
    'created_at', r.created_at,
    'updated_at', r.updated_at,
    'item', jsonb_build_object(
      'title', coalesce(public.shop_text(p_lang, i.title_ru, i.title_en, i.title_ky), r.item_title),
      'slug', i.slug,
      'photo', i.photos[1]),
    'seller', jsonb_build_object('slug', s.slug, 'name', s.name, 'city', s.city, 'address', s.address,
      'hours', s.hours, 'whatsapp', s.whatsapp, 'deleted', s.deleted_at is not null),
    'review', (
      select jsonb_build_object('id', v.id, 'rating', v.rating, 'text', v.text, 'reply', v.reply,
        'status', v.status, 'created_at', v.created_at,
        'can_edit', v.created_at > now() - interval '7 days')
      from public.shop_reviews v where v.request_id = r.id),
    'can_review', r.status = 'done'
      and s.deleted_at is null
      and coalesce(r.status_at, r.updated_at) > now() - interval '60 days'
      and s.user_id is distinct from r.user_id
      and not exists (select 1 from public.shop_reviews v where v.request_id = r.id)
  ) || case when p_staff then jsonb_build_object(
    'name', r.name,
    'phone', r.phone,
    'lang', r.lang,
    'seller_phone', s.phone,
    'tour', (select jsonb_build_object('slug', t.slug, 'title', t.title) from public.tours t where t.id = r.tour_id)
  ) else '{}'::jsonb end
  from public.shop_sellers s
  left join public.shop_items i on i.id = r.item_id
  where s.id = r.seller_id
$$;

-- ---------- права ----------
revoke all on function public._shop_sellers_deleted_hidden() from public, anon, authenticated;
revoke all on function public.staff_delete_shop(uuid, text) from public, anon;
grant execute on function public.staff_delete_shop(uuid, text) to authenticated;
revoke all on function public.my_shop_deleted() from public, anon;
grant execute on function public.my_shop_deleted() to authenticated;
revoke all on function public._trash_json(public.trash) from public, anon, authenticated;
revoke all on function public._trash_purge(public.trash) from public, anon, authenticated;
revoke all on function public._trash_warn(public.trash) from public, anon, authenticated;
revoke all on function public.trash_restore(uuid) from public, anon;
grant execute on function public.trash_restore(uuid) to authenticated;
