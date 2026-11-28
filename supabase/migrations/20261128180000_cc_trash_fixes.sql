-- Корзина и удаление аккаунта: исправления по аудиту 2026-11-28
-- (docs/trash.md, docs/account-deletion.md).
--
-- 1) HA-0028. Тур с открытыми заявками (новыми или подтверждёнными) не
--    удаляется ни организатором, ни командой: tour_open_bookings. Проверка — в
--    триггере корзины на tours.deleted_at, поэтому одна на оба пути
--    (soft_delete_tour, admin_delete_tour). Туры, удалённые раньше, с открытыми
--    заявками: список «Удалённых» говорит, сколько их (open_bookings).
-- 2) HA-0027. Поездки с друзьями, которые ещё собираются на удаляемый тур,
--    закрываются сразу, и их люди получают «Поездка отменена» (колокольчик и
--    Telegram). Так же один раз — у туров, уже лежащих в корзине. Лист ожидания
--    выезда уходит вместе с туром при стирании, как при удалении выезда.
-- 3) HA-0039. Чьё удалённое — решает нынешний владелец тура или магазина
--    (_trash_owner) и в списке, и при восстановлении, и в предупреждении.
-- 4) HA-0040. Кто удалил: 'owner', 'staff' или 'unknown' (поле by). О туре,
--    удалённом до корзины, больше не говорится «удалила команда».
-- 5) HA-0029. Аккаунт удалён — файлы его папки в shop-documents встают в
--    очередь storage_purge (их удаляет telegram-notify).
-- 6) HA-0038. Аккаунт удалён — сообщения команде о жалобах и сигналах на него
--    (с его именем и @ником) удаляются из очереди переписки.
--
-- Заменяет _tours_trash, _trash_json, trash_restore, _trash_warn из
-- 20261127160000_cc_trash.sql. Повторный запуск ничего не меняет.

-- ---------- 1) нынешний владелец ----------
create or replace function public._trash_owner(_t public.trash)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select case when _t.kind = 'tour'
    then (select o.user_id from public.tours x join public.organizer_profiles o on o.id = x.organizer_id
          where x.id = _t.entity_id)
    else (select s.user_id from public.shop_sellers s where s.id = _t.seller_id) end
$$;

-- ---------- 2) тур в корзину ----------
-- Закрыть собирающуюся поездку удалённого тура и сказать об этом её людям.
create or replace function public._trash_close_trip(_g public.group_trips)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _m uuid;
begin
  update public.group_trips g set status = 'cancelled', updated_at = now() where g.id = _g.id;
  for _m in
    select _g.host_id
    union
    select m.user_id from public.group_trip_members m
    where m.trip_id = _g.id and m.status in ('joined', 'invited', 'requested')
  loop
    perform public._social_notify(_m, 'trip_status', null, _g.tour_id, _g.id,
      jsonb_build_object('status', 'cancelled', 'tour_deleted', true));
  end loop;
end
$function$;

-- Как в 20261127160000_cc_trash.sql, плюс открытые заявки и собирающиеся поездки.
create or replace function public._tours_trash()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  _owner uuid;
  _g public.group_trips;
begin
  if tg_op = 'DELETE' then
    delete from public.trash where kind = 'tour' and entity_id = old.id;
    return old;
  end if;
  if old.deleted_at is null and new.deleted_at is not null then
    -- Никто не остаётся ждать (docs/account-deletion.md): с открытыми заявками тур не удаляется.
    if exists (select 1 from public.bookings b where b.tour_id = new.id and b.status in ('new', 'accepted')) then
      raise exception 'tour_open_bookings: На тур есть открытые заявки. Сначала ответьте на новые и завершите или отмените подтверждённые'
        using errcode = '42501', hint = 'tour_open_bookings';
    end if;
    -- Поездки с друзьями, которые ещё собираются (заявки у них нет), закрываются;
    -- тот, кто собирает, и участники узнают об этом в колокольчике и в Telegram.
    for _g in
      select * from public.group_trips g where g.tour_id = new.id and g.status = 'gathering' for update
    loop
      perform public._trash_close_trip(_g);
    end loop;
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

-- Туры, уже лежащие в корзине: их собирающиеся поездки закрываются сейчас.
do $$
declare
  _g public.group_trips;
begin
  for _g in
    select g.* from public.group_trips g join public.tours t on t.id = g.tour_id
    where t.deleted_at is not null and g.status = 'gathering' for update of g
  loop
    perform public._trash_close_trip(_g);
  end loop;
end
$$;

-- ---------- 3) списки ----------
-- Как в 20261127160000_cc_trash.sql, плюс by и open_bookings.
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
    -- Кто удалил: 'owner' — сам автор, 'staff' — команда, 'unknown' — неизвестно
    -- (тур удалён до корзины, либо аккаунта удалившего больше нет).
    'by', case when t.by_owner then 'owner' when t.deleted_by is not null then 'staff' else 'unknown' end,
    -- Открытые заявки на удалённый тур (удалён до правила tour_open_bookings).
    'open_bookings', case when t.kind = 'tour' then
      (select count(*) from public.bookings b where b.tour_id = t.entity_id and b.status in ('new', 'accepted'))
      else 0 end,
    'kept', public._trash_kept(t.kind, t.entity_id))
$$;

-- ---------- 4) вернуть ----------
-- Как в 20261127160000_cc_trash.sql; владелец — нынешний.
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

-- ---------- 5) предупреждение ----------
-- Как в 20261127160000_cc_trash.sql; нынешнему владельцу, с полем by.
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
  if _t.kind = 'shop_item' then
    if public.shop_chat_of(_owner) is null then
      return false;
    end if;
    perform public.shop_account_notify(_owner, 'shop_item_purge_soon', 'purge_soon:' || _t.id, 'ru',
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

-- ---------- 6) аккаунт удалён ----------
-- Документы анкеты «Стать продавцом» (приватный бакет shop-documents, папка
-- аккаунта) — в очередь на удаление; сообщения команде о нём — из очереди.
create or replace function public._profiles_forget()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  insert into public.storage_purge (bucket, path)
  select 'shop-documents', o.name from storage.objects o
  where o.bucket_id = 'shop-documents' and o.name like old.id::text || '/%'
  on conflict (bucket, path) do nothing;

  delete from public.telegram_chat_notifications n
  where (n.kind = 'chat_report_new' and exists (
      select 1 from public.chat_reports r where r.id::text = n.data ->> 'report_id' and r.target_id = old.id))
    or (n.kind = 'chat_signal' and exists (
      select 1 from public.chat_signals s where s.id::text = n.data ->> 'signal_id' and s.user_id = old.id));
  return old;
end
$function$;

drop trigger if exists profiles_forget on public.profiles;
create trigger profiles_forget
  before delete on public.profiles
  for each row execute function public._profiles_forget();

-- Аккаунты, удалённые раньше: сообщения о жалобах на них и об их сигналах.
delete from public.telegram_chat_notifications n
where (n.kind = 'chat_report_new' and not exists (
    select 1 from public.chat_reports r where r.id::text = n.data ->> 'report_id' and r.target_id is not null))
  or (n.kind = 'chat_signal' and not exists (
    select 1 from public.chat_signals s where s.id::text = n.data ->> 'signal_id'));

-- ---------- права ----------
revoke all on function public._trash_owner(public.trash) from public, anon, authenticated;
revoke all on function public._trash_close_trip(public.group_trips) from public, anon, authenticated;
revoke all on function public._profiles_forget() from public, anon, authenticated;
