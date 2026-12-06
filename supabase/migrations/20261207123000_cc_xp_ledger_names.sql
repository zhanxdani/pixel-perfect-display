-- Имена в журнале опыта для персонала (docs/xp.md, «Персонал»).
--
-- staff_xp_ledger (ядро, 20261206100000_cc_xp_core.sql) отдавал только ник
-- человека и автора. Ник на сайте необязателен, и в «Журнале опыта» люди без
-- ника были неразличимы («без ника»). Теперь рядом с ником — имя: имя профиля,
-- а если его нет — почта (персонал видит её и в списке пользователей,
-- admin_list_users). Остальное как было: те же параметры, фильтры, порядок,
-- права (модератор и админ; путешественнику — moderator_only, гостю закрыто).
-- staff_xp_user (20261207120000_cc_xp_admin.sql) берёт строки через
-- to_jsonb, поэтому имена попадают и в блок «Опыт» карточки.
--
-- Набор колонок меняется, поэтому функция пересоздаётся (drop + create).

drop function if exists public.staff_xp_ledger(uuid, text, uuid, timestamptz, timestamptz, bigint, integer);

create function public.staff_xp_ledger(
  p_user uuid default null,
  p_source text default null,
  p_actor uuid default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_before_id bigint default null,
  p_limit integer default 100
)
returns table (
  id bigint, user_id uuid, nick text, name text, amount integer, source text, source_ref text,
  rule_code text, actor_id uuid, actor_nick text, actor_name text, reason_code text, comment text,
  reverses_id bigint, reversed_by bigint, created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_moderator();
  return query
  select l.id, l.user_id, u.username, coalesce(nullif(btrim(u.name), ''), uu.email::text),
    l.amount, l.source, l.source_ref, l.rule_code,
    l.actor_id, a.username,
    case when l.actor_id is null then null else coalesce(nullif(btrim(a.name), ''), au.email::text) end,
    l.reason_code, l.comment, l.reverses_id, l.reversed_by, l.created_at
  from public.xp_ledger l
  left join public.profiles u on u.id = l.user_id
  left join auth.users uu on uu.id = l.user_id
  left join public.profiles a on a.id = l.actor_id
  left join auth.users au on au.id = l.actor_id
  where (p_user is null or l.user_id = p_user)
    and (p_source is null or l.source = p_source)
    and (p_actor is null or l.actor_id = p_actor)
    and (p_from is null or l.created_at >= p_from)
    and (p_to is null or l.created_at < p_to)
    and (p_before_id is null or l.id < p_before_id)
  order by l.id desc
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
end
$$;

revoke all on function public.staff_xp_ledger(uuid, text, uuid, timestamptz, timestamptz, bigint, integer)
  from public, anon;
grant execute on function public.staff_xp_ledger(uuid, text, uuid, timestamptz, timestamptz, bigint, integer)
  to authenticated;

insert into public.cc_migration_marks(name) values ('20261207123000_cc_xp_ledger_names') on conflict do nothing;
