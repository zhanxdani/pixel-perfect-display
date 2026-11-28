-- Значок «Организатор» рядом с именем (docs/social.md, «Значок «Организатор»»).
--
-- У путешественника и организатора один аккаунт и один @ник. Чтобы было видно,
-- что человек ещё и организатор, карточка человека получает поле organizer:
-- {name, slug} его компании — или null. Компания и её страница
-- /organizers/<slug> и так открыты всем; значок только связывает их с
-- профилем путешественника, который человек уже показывает.
--
-- 1) _organizer_mark(id): компания аккаунта, если он активен.
-- 2) _person(id) — карточка во всех списках соцсети (профиль, друзья, поиск,
--    уведомления, поездки) — с полем organizer. Прежнее определение —
--    20261106120000_cc_social.sql.
-- 3) _friend_person(id) — карточка в переписке с друзьями — тоже. Прежнее
--    определение — 20261127230000_cc_friend_chat.sql.
--
-- Заменяются только эти две функции, их поля остаются прежними. Повторный
-- запуск ничего не меняет.

create or replace function public._organizer_mark(_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('name', o.display_name, 'slug', o.slug)
  from public.organizer_profiles o
  join public.profiles p on p.id = o.user_id and p.status = 'active'
  where o.user_id = _uid
$$;

-- Как в 20261106120000_cc_social.sql, с полем organizer.
create or replace function public._person(_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  select jsonb_build_object(
    'id', p.id,
    'username', p.username,
    'name', coalesce(nullif(btrim(p.name), ''), p.username),
    'first_name', coalesce(nullif(btrim(p.first_name), ''),
      nullif(split_part(btrim(coalesce(p.name, '')), ' ', 1), ''), p.username),
    'avatar_url', p.avatar_url,
    'organizer', public._organizer_mark(p.id))
  from public.profiles p
  where p.id = _uid
$function$;

-- Как в 20261127230000_cc_friend_chat.sql, с полем organizer.
create or replace function public._friend_person(_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('id', p.id, 'username', p.username, 'name', p.name,
    'first_name', p.first_name, 'avatar_url', p.avatar_url,
    'organizer', public._organizer_mark(p.id))
  from public.profiles p where p.id = _id
$$;

revoke all on function public._organizer_mark(uuid) from public, anon, authenticated;
revoke all on function public._person(uuid) from public, anon, authenticated;
revoke all on function public._friend_person(uuid) from public, anon, authenticated;
