-- A moderator edits tours only when the admin has given them the right
-- (docs/moderators.md, «Право править туры»).
--
-- Until now every moderator could call admin_save_tour. The owner wants to
-- decide who may change other people's publications: fixing a text or
-- removing a photo is a stronger tool than hiding a tour.
--
-- 1) profiles.can_edit_tours: the right. Moderators who are moderators when
--    this migration first runs keep it (nothing changes for them); a new
--    moderator gets it from the admin. It goes away with the role: taking
--    «Модератор» off and giving it back does not bring the right back.
-- 2) is_tour_editor(): an active admin, or an active moderator with the right.
-- 3) admin_set_tour_editor(user_id, value): the admin gives or takes it;
--    only a moderator can have it. Logged as user.tour_editor.
-- 4) staff_tour_editors(): who has it — for the badge in /admin/users
--    (staff_: admins and moderators read it, like staff_featured).
-- 5) admin_save_tour: the same function as in 20261105180000_cc_moderator_edits.sql
--    with one more check at the start (tour_edit_forbidden).
--
-- Re-running changes nothing: the right of today's moderators is set only
-- when the column is created.

-- ---------- 1) the right ----------
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'can_edit_tours'
  ) then
    alter table public.profiles add column can_edit_tours boolean not null default false;
    update public.profiles set can_edit_tours = true where is_moderator;
  end if;
end $$;
-- The client reads it with its own row (select on the table) and cannot change
-- it: update is granted on name, avatar_url, phone and preferred_language only.

create or replace function public._profiles_tour_editor_follows_role()
returns trigger
language plpgsql
as $$
begin
  if not new.is_moderator then
    new.can_edit_tours := false;
  end if;
  return new;
end
$$;
revoke all on function public._profiles_tour_editor_follows_role() from public, anon, authenticated;

drop trigger if exists profiles_tour_editor_follows_role on public.profiles;
create trigger profiles_tour_editor_follows_role
  before insert or update of is_moderator, can_edit_tours on public.profiles
  for each row execute function public._profiles_tour_editor_follows_role();

-- ---------- 2) who may edit ----------
-- Like is_moderator(): a blocked account edits nothing. An admin always may.
create or replace function public.is_tour_editor()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.status = 'active'
      and (p.is_admin or (p.is_moderator and p.can_edit_tours))
  )
$$;
revoke all on function public.is_tour_editor() from public, anon;
grant execute on function public.is_tour_editor() to authenticated;

-- ---------- 3) the admin gives or takes the right ----------
create or replace function public.admin_set_tour_editor(user_id uuid, value boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _admin uuid := public.assert_admin();
  _moderator boolean;
  _old boolean;
begin
  if admin_set_tour_editor.value is null then
    raise exception 'admin_value_required: Не указано значение' using errcode = '22023', hint = 'invalid_value';
  end if;

  select p.is_moderator, p.can_edit_tours into _moderator, _old
  from public.profiles p where p.id = admin_set_tour_editor.user_id for update;
  if not found then
    raise exception 'user_not_found: Пользователь не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if admin_set_tour_editor.value and not _moderator then
    raise exception 'tour_editor_needs_moderator: Право править туры получает только модератор'
      using errcode = '22023', hint = 'invalid_value';
  end if;
  if _old = admin_set_tour_editor.value then
    return;
  end if;

  update public.profiles p set can_edit_tours = admin_set_tour_editor.value
  where p.id = admin_set_tour_editor.user_id;

  perform public.log_admin_action('user.tour_editor', 'user', admin_set_tour_editor.user_id,
    jsonb_build_object('can_edit_tours', _old), jsonb_build_object('can_edit_tours', admin_set_tour_editor.value));
end
$$;
revoke all on function public.admin_set_tour_editor(uuid, boolean) from public, anon;
grant execute on function public.admin_set_tour_editor(uuid, boolean) to authenticated;

-- ---------- 4) who has it ----------
-- A table, not «setof uuid»: every client reads rows of {id} the same way.
create or replace function public.staff_tour_editors()
returns table (id uuid)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_moderator();
  return query
  select p.id from public.profiles p where p.is_moderator and p.can_edit_tours;
end
$$;
revoke all on function public.staff_tour_editors() from public, anon;
grant execute on function public.staff_tour_editors() to authenticated;

-- ---------- 5) admin_save_tour asks for the right ----------
create or replace function public.admin_save_tour(_tour_id uuid, _data jsonb, _note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _editor uuid;
  _tour public.tours%rowtype;
  _owner uuid;
  _price integer;
  _note_clean text := nullif(btrim(coalesce(_note, '')), '');
  _before jsonb;
  _after jsonb;
  _fields text[];
  _edit uuid;
  _account public.telegram_accounts%rowtype;
  _lang text;
  _notified boolean := false;
begin
  _editor := public.assert_moderator();
  -- The right to edit is the admin's to give (docs/moderators.md, «Право править туры»).
  if not public.is_tour_editor() then
    raise exception 'tour_edit_forbidden: Администратор не дал вам права править туры'
      using errcode = '42501', hint = 'forbidden';
  end if;
  if char_length(coalesce(_note_clean, '')) > 500 then
    raise exception 'admin_note_too_long: Комментарий — не больше 500 символов' using errcode = '22023', hint = 'note_too_long';
  end if;

  select * into _tour from public.tours t
  where t.id = _tour_id and t.deleted_at is null
  for update;
  if not found then
    raise exception 'tour_not_found: Тур не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _tour.status = 'draft' then
    raise exception 'tour_edit_not_allowed: Черновик правит только организатор'
      using errcode = '42501', hint = 'transition_not_allowed';
  end if;

  -- The price is agreed with the organizer: only they change it.
  if coalesce(jsonb_typeof(_data -> 'price_kgs'), 'null') <> 'null' then
    begin
      _price := (_data ->> 'price_kgs')::integer;
    exception when others then
      _price := null;
    end;
    if _price is distinct from _tour.price_kgs then
      raise exception 'tour_price_locked: Цену меняет только организатор' using errcode = '42501', hint = 'price_locked';
    end if;
  end if;
  _data := coalesce(_data, '{}'::jsonb) - 'price_kgs' - 'original_language';

  select o.user_id into _owner from public.organizer_profiles o where o.id = _tour.organizer_id;
  perform public._tour_data_check(_data, array[_owner, _editor], true);

  _before := public._tour_snapshot(_tour.id);
  perform public._tour_data_write(_tour.id, _data, true);
  _after := public._tour_snapshot(_tour.id);

  select coalesce(array_agg(f.k order by f.n), '{}') into _fields
  from unnest(array['title', 'short_description', 'description', 'kind', 'places', 'world',
                    'photos', 'details', 'program', 'lists']) with ordinality as f(k, n)
  where _before -> f.k is distinct from _after -> f.k;
  if cardinality(_fields) = 0 then
    return jsonb_build_object('fields', '[]'::jsonb, 'notified', false);
  end if;

  insert into public.tour_moderation_edits (tour_id, editor_id, fields, note)
  values (_tour.id, _editor, _fields, _note_clean)
  returning id into _edit;

  perform public.log_admin_action('tour.edit', 'tour', _tour.id,
    (select jsonb_object_agg(k, _before -> k) from unnest(_fields) as k),
    (select jsonb_object_agg(k, _after -> k) from unnest(_fields) as k)
      || jsonb_build_object('note', _note_clean));

  -- The organizer learns it in Telegram too (docs/telegram.md), like a booking.
  if not _tour.is_demo and _owner is not null then
    select * into _account from public.telegram_accounts a where a.user_id = _owner;
    if found and _account.chat_id is not null and _account.bot_can_message
      and _account.notify_bookings and _account.bot_blocked_at is null then
      select case when p.preferred_language in ('en', 'ky') then p.preferred_language else 'ru' end
      into _lang
      from public.profiles p where p.id = _owner;
      insert into public.telegram_notifications (dedupe_key, kind, user_id, chat_id, lang, data)
      values ('tour_edited:' || _edit, 'tour_edited', _owner, _account.chat_id, coalesce(_lang, 'ru'),
        jsonb_build_object(
          'tour_id', _tour.id,
          'tour_title', _after ->> 'title',
          'fields', to_jsonb(_fields),
          'note', _note_clean));
      _notified := true;
    end if;
  end if;

  return jsonb_build_object('fields', to_jsonb(_fields), 'notified', _notified);
end
$function$;

revoke all on function public.admin_save_tour(uuid, jsonb, text) from public, anon;
grant execute on function public.admin_save_tour(uuid, jsonb, text) to authenticated;
