-- ============ dual-mode accounts: remove the legacy role ============
-- The interface now reads is_admin, active_mode and the organizer profile
-- (docs/dual-mode.md). profiles.role is no longer read anywhere, so:
--   * the sign-up trigger, become_organizer() and admin_set_admin() stop
--     writing it;
--   * admin_set_user_role() is dropped (replaced by admin_set_admin() and
--     become_organizer());
--   * the column itself is dropped.

-- ============ sign-up ============
-- The first mode comes from raw_user_meta_data->>'initial_mode'
-- (tourist | organizer, anything else becomes tourist). No organizer profile
-- is created here and is_admin is always false.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  _mode text := nullif(_meta ->> 'initial_mode', '');
  _name text := nullif(btrim(coalesce(_meta ->> 'name', '')), '');
begin
  if _mode is null or _mode not in ('tourist', 'organizer') then
    _mode := 'tourist';
  end if;

  insert into public.profiles (id, active_mode, is_admin, name)
  values (new.id, _mode, false, left(_name, 120))
  on conflict (id) do nothing;

  return new;
end
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

-- ============ become_organizer ============
-- Same as before, without the role update.
create or replace function public.become_organizer(
  display_name text,
  type text default 'individual',
  region_id uuid default null,
  city text default null,
  description text default null,
  logo_url text default null,
  phone text default null,
  whatsapp text default null,
  telegram text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _name text := btrim(coalesce(become_organizer.display_name, ''));
  _type text := coalesce(nullif(btrim(coalesce(become_organizer.type, '')), ''), 'individual');
  _description text := nullif(btrim(coalesce(become_organizer.description, '')), '');
  _id uuid;
begin
  if exists (select 1 from public.organizer_profiles o where o.user_id = _uid) then
    raise exception 'Профиль организатора уже создан' using errcode = '23505', hint = 'already_organizer';
  end if;
  if char_length(_name) < 2 or char_length(_name) > 120 then
    raise exception 'Укажите название или имя организатора — от 2 до 120 символов'
      using errcode = '22023', hint = 'invalid_display_name';
  end if;
  if _type not in ('individual', 'company') then
    raise exception 'Тип организатора: individual (частный гид) или company (компания)'
      using errcode = '22023', hint = 'invalid_type';
  end if;
  if become_organizer.region_id is not null
    and not exists (select 1 from public.regions r where r.id = become_organizer.region_id) then
    raise exception 'Регион не найден' using errcode = '22023', hint = 'invalid_region';
  end if;
  if char_length(coalesce(_description, '')) > 1000 then
    raise exception 'Описание — не больше 1000 символов' using errcode = '22023', hint = 'invalid_description';
  end if;
  if char_length(coalesce(become_organizer.city, '')) > 120
    or char_length(coalesce(become_organizer.phone, '')) > 40
    or char_length(coalesce(become_organizer.whatsapp, '')) > 40
    or char_length(coalesce(become_organizer.telegram, '')) > 64
    or char_length(coalesce(become_organizer.logo_url, '')) > 1000 then
    raise exception 'Слишком длинное значение в контактах' using errcode = '22023', hint = 'invalid_text';
  end if;

  insert into public.organizer_profiles
    (user_id, display_name, type, region_id, city, description, logo_url, phone, whatsapp, telegram)
  values (
    _uid, _name, _type, become_organizer.region_id,
    nullif(btrim(coalesce(become_organizer.city, '')), ''),
    _description,
    nullif(btrim(coalesce(become_organizer.logo_url, '')), ''),
    nullif(btrim(coalesce(become_organizer.phone, '')), ''),
    nullif(btrim(coalesce(become_organizer.whatsapp, '')), ''),
    nullif(btrim(coalesce(become_organizer.telegram, '')), '')
  )
  returning id into _id;

  update public.profiles p set active_mode = 'organizer' where p.id = _uid;

  return _id;
exception
  when unique_violation then
    raise exception 'Профиль организатора уже создан' using errcode = '23505', hint = 'already_organizer';
end
$$;

-- ============ admin_set_admin ============
-- Same as before, without the role update.
create or replace function public.admin_set_admin(user_id uuid, value boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _admin uuid := public.assert_admin();
  _old boolean;
begin
  if admin_set_admin.value is null then
    raise exception 'value is required' using errcode = '22023', hint = 'invalid_value';
  end if;
  if admin_set_admin.user_id = _admin and not admin_set_admin.value then
    raise exception 'Нельзя снять права администратора с самого себя' using errcode = '42501', hint = 'self';
  end if;

  select p.is_admin into _old from public.profiles p where p.id = admin_set_admin.user_id for update;
  if not found then
    raise exception 'user not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _old = admin_set_admin.value then
    return;
  end if;

  update public.profiles p set is_admin = admin_set_admin.value where p.id = admin_set_admin.user_id;

  perform public.log_admin_action('user.admin', 'user', admin_set_admin.user_id,
    jsonb_build_object('is_admin', _old), jsonb_build_object('is_admin', admin_set_admin.value));
end
$$;

-- ============ removed ============
drop function public.admin_set_user_role(uuid, text);

alter table public.profiles drop column role;
