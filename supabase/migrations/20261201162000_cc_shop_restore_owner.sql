-- «Вернуть» a deleted shop looks at its account as it is now (docs/shop.md,
-- «Удалить магазин»; docs/account-deletion.md; health audit HA-0045).
--
-- trash_restore (20261129013000_cc_shop_delete.sql) put «Показан» back from
-- the snapshot taken when the shop was deleted. While a shop lies in the
-- trash it is already off, so blocking its account or deleting the account
-- does not touch it — and after «Вернуть» the shop of a blocked or deleted
-- account was on the storefront again and took requests nobody could answer.
-- The other way round too: a blocked account's shop was deleted, the account
-- unblocked, the shop restored — and it stayed hidden for no reason.
--
-- Now:
--   * staff_delete_shop remembers, besides is_active, blocked_off («off only
--     because the account is blocked») and whether the shop had an account;
--   * trash_restore shows the shop when it was shown or was off only because
--     of a block — and its account is active today (or it never had one). The
--     account is blocked: the shop comes back off with blocked_off, and
--     unblocking the account switches it on (profiles_shop_follows_block).
--     The account was deleted: the shop comes back off, as
--     delete_own_account() leaves a shop. The answer and the journal say why:
--     hidden = 'owner_blocked' | 'owner_deleted'.
--
-- The rest of both functions is as in 20261129013000_cc_shop_delete.sql.
-- Running this again changes nothing.

-- Shops in the trash today: what staff_delete_shop did not note.
update public.trash t
set data = coalesce(t.data, '{}'::jsonb) || jsonb_build_object(
  'blocked_off', s.blocked_off,
  'had_owner', s.user_id is not null or t.owner_id is not null)
from public.shop_sellers s
where t.kind = 'shop' and s.id = t.entity_id and not coalesce(t.data ? 'had_owner', false);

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
    jsonb_build_object('is_active', _s.is_active, 'blocked_off', _s.blocked_off,
      'had_owner', _s.user_id is not null, 'reason', _reason), _uid, false)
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
  _s public.shop_sellers;
  _wanted boolean;
  _hidden text;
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
    select * into _s from public.shop_sellers s where s.id = _t.entity_id for update;
    -- Shown when it was deleted, or off only because its account was blocked then.
    _wanted := coalesce((_t.data ->> 'is_active')::boolean, true)
      or coalesce((_t.data ->> 'blocked_off')::boolean, _s.blocked_off, false);
    -- What the account is now decides, not what it was (health audit HA-0045).
    if _wanted and _s.user_id is null
       and coalesce((_t.data ->> 'had_owner')::boolean, _t.owner_id is not null) then
      _hidden := 'owner_deleted';
    elsif _wanted and _s.user_id is not null and not public.is_active_user(_s.user_id) then
      _hidden := 'owner_blocked';
    end if;
    update public.shop_sellers
    set deleted_at = null, deleted_reason = null,
      is_active = _wanted and _hidden is null,
      -- Comes back with the account when it is unblocked (profiles_shop_follows_block).
      blocked_off = coalesce(_hidden = 'owner_blocked', false),
      updated_at = now()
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
      jsonb_strip_nulls(jsonb_build_object('title', _t.title, 'hidden', _hidden)));
  end if;
  return jsonb_strip_nulls(jsonb_build_object('kind', _t.kind, 'entity_id', _t.entity_id, 'hidden', _hidden));
end
$$;

revoke all on function public.staff_delete_shop(uuid, text) from public, anon;
grant execute on function public.staff_delete_shop(uuid, text) to authenticated;
revoke all on function public.trash_restore(uuid) from public, anon;
grant execute on function public.trash_restore(uuid) to authenticated;

insert into public.cc_migration_marks(name) values ('20261201162000_cc_shop_restore_owner') on conflict do nothing;
