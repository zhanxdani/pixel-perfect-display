-- Шаблоны быстрых ответов организатора в чате заявки (docs/booking-chat.md,
-- «Шаблоны ответов»; docs/improvement-plan.md, O3).
--
-- 1) organizer_reply_templates — шаблоны профиля организатора: название до 60
--    знаков, текст до 2000 (как сообщение чата), язык шаблона и порядок. Не
--    больше 30 на организатора.
-- 2) Стартовый набор в базе заранее не лежит: сайт показывает его из словаря
--    (на языке кабинета), а при первой правке сохраняет весь набор вместе с
--    правкой — start_reply_templates. Отметка «набор уже сохранён» —
--    organizer_reply_template_starts: удалил все шаблоны — список пуст, а не
--    снова стартовый.
-- 3) Таблицы закрыты от API целиком; всё через функции, которые берут
--    профиль организатора вошедшего (my_organizer_id: заблокированный — нет).
-- 4) Ошибки — «код: текст»: reply_template_limit, reply_template_invalid_title,
--    reply_template_invalid_body, reply_template_not_found,
--    reply_template_invalid_order, invalid_language, organizer_required.
--
-- Только добавляет. Повторный запуск ничего не меняет.

-- ---------- 1) таблицы ----------
create table if not exists public.organizer_reply_templates (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.organizer_profiles (id) on delete cascade,
  title text not null constraint organizer_reply_templates_title_check
    check (char_length(title) between 1 and 60),
  body text not null constraint organizer_reply_templates_body_check
    check (char_length(body) between 1 and 2000),
  -- The language the template is written in: the chat marks a template whose
  -- language is not the traveller's (bookings.language).
  lang text not null default 'ru' constraint organizer_reply_templates_lang_check
    check (lang in ('ru', 'en', 'ky')),
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists organizer_reply_templates_org_idx
  on public.organizer_reply_templates (organizer_id, position, created_at);
alter table public.organizer_reply_templates enable row level security;
revoke all on public.organizer_reply_templates from public, anon, authenticated;

-- The starter set has been saved (or the organizer made their own list).
create table if not exists public.organizer_reply_template_starts (
  organizer_id uuid primary key references public.organizer_profiles (id) on delete cascade,
  started_at timestamptz not null default now()
);
alter table public.organizer_reply_template_starts enable row level security;
revoke all on public.organizer_reply_template_starts from public, anon, authenticated;

-- ---------- 2) помощники ----------
-- The caller's organizer profile, locked for this transaction against a
-- second tab writing at the same time (the limit of 30 holds).
create or replace function public._reply_templates_org()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _org uuid;
begin
  perform public.assert_active_user();
  _org := public.my_organizer_id();
  if _org is null then
    raise exception 'organizer_required: Нужен профиль организатора' using errcode = '42501', hint = 'organizer_required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('reply-templates:' || _org, 0));
  return _org;
end
$$;

-- Checks one template's fields; returns them trimmed.
create or replace function public._reply_template_clean(_title text, _body text, _lang text,
  out title text, out body text, out lang text)
language plpgsql
immutable
set search_path = public
as $$
begin
  title := btrim(coalesce(_title, ''));
  body := btrim(coalesce(_body, ''));
  lang := coalesce(nullif(btrim(_lang), ''), 'ru');
  if char_length(title) not between 1 and 60 then
    raise exception 'reply_template_invalid_title: Название шаблона — от 1 до 60 знаков'
      using errcode = '22023', hint = 'reply_template_invalid_title';
  end if;
  if char_length(body) not between 1 and 2000 then
    raise exception 'reply_template_invalid_body: Текст шаблона — от 1 до 2000 знаков'
      using errcode = '22023', hint = 'reply_template_invalid_body';
  end if;
  if lang not in ('ru', 'en', 'ky') then
    raise exception 'invalid_language: Неизвестный язык' using errcode = '22023', hint = 'invalid_language';
  end if;
end
$$;

create or replace function public._reply_templates_of(_org uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'started', exists (select 1 from public.organizer_reply_template_starts s where s.organizer_id = _org),
    'templates', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'body', t.body, 'lang', t.lang,
          'position', t.position) order by t.position, t.created_at, t.id)
      from public.organizer_reply_templates t where t.organizer_id = _org), '[]'::jsonb))
$$;

-- ---------- 3) функции для сайта ----------
-- {started, templates: [{id, title, body, lang, position}]}. started = false:
-- the organizer has not touched the list yet, the site shows the starter set.
create or replace function public.my_reply_templates()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _org uuid;
begin
  perform public.assert_active_user();
  _org := public.my_organizer_id();
  if _org is null then
    raise exception 'organizer_required: Нужен профиль организатора' using errcode = '42501', hint = 'organizer_required';
  end if;
  return public._reply_templates_of(_org);
end
$$;

-- The first change of the starter set: the whole list as it is after the
-- change, [{title, body, lang}] in order. Saved once; a list that is already
-- saved stays as it is (a second tab). Returns my_reply_templates().
create or replace function public.start_reply_templates(p_templates jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _org uuid := public._reply_templates_org();
  _item jsonb;
  _n integer := 0;
  _clean record;
begin
  if exists (select 1 from public.organizer_reply_template_starts s where s.organizer_id = _org) then
    return public._reply_templates_of(_org);
  end if;
  if p_templates is null or jsonb_typeof(p_templates) <> 'array' then
    raise exception 'reply_template_invalid_order: Список шаблонов устарел. Обновите страницу'
      using errcode = '22023', hint = 'reply_template_invalid_order';
  end if;
  if jsonb_array_length(p_templates) > 30 then
    raise exception 'reply_template_limit: Не больше 30 шаблонов' using errcode = '22023', hint = 'reply_template_limit';
  end if;
  for _item in select value from jsonb_array_elements(p_templates) loop
    _clean := public._reply_template_clean(_item ->> 'title', _item ->> 'body', _item ->> 'lang');
    _n := _n + 1;
    insert into public.organizer_reply_templates (organizer_id, title, body, lang, position)
    values (_org, _clean.title, _clean.body, _clean.lang, _n);
  end loop;
  insert into public.organizer_reply_template_starts (organizer_id) values (_org)
  on conflict (organizer_id) do nothing;
  return public._reply_templates_of(_org);
end
$$;

-- A new template (p_id null: at the end of the list) or a change of one.
-- Returns {id, title, body, lang, position}.
create or replace function public.save_reply_template(p_id uuid, p_title text, p_body text, p_lang text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _org uuid := public._reply_templates_org();
  _clean record := public._reply_template_clean(p_title, p_body, p_lang);
  _row public.organizer_reply_templates%rowtype;
begin
  if p_id is null then
    if (select count(*) from public.organizer_reply_templates t where t.organizer_id = _org) >= 30 then
      raise exception 'reply_template_limit: Не больше 30 шаблонов' using errcode = '22023', hint = 'reply_template_limit';
    end if;
    insert into public.organizer_reply_templates (organizer_id, title, body, lang, position)
    values (_org, _clean.title, _clean.body, _clean.lang,
      coalesce((select max(t.position) from public.organizer_reply_templates t where t.organizer_id = _org), 0) + 1)
    returning * into _row;
  else
    update public.organizer_reply_templates t
    set title = _clean.title, body = _clean.body, lang = _clean.lang
    where t.id = p_id and t.organizer_id = _org
    returning * into _row;
    if not found then
      raise exception 'reply_template_not_found: Шаблон не найден' using errcode = 'P0002', hint = 'reply_template_not_found';
    end if;
  end if;
  insert into public.organizer_reply_template_starts (organizer_id) values (_org)
  on conflict (organizer_id) do nothing;
  return jsonb_build_object('id', _row.id, 'title', _row.title, 'body', _row.body, 'lang', _row.lang,
    'position', _row.position);
end
$$;

create or replace function public.delete_reply_template(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _org uuid := public._reply_templates_org();
begin
  delete from public.organizer_reply_templates t where t.id = p_id and t.organizer_id = _org;
  if not found then
    raise exception 'reply_template_not_found: Шаблон не найден' using errcode = 'P0002', hint = 'reply_template_not_found';
  end if;
end
$$;

-- The new order: every template of the organizer, each once.
create or replace function public.reorder_reply_templates(p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _org uuid := public._reply_templates_org();
begin
  if p_ids is null
    or cardinality(p_ids) <> (select count(distinct x) from unnest(p_ids) x)
    or (select count(*) from public.organizer_reply_templates t where t.organizer_id = _org) <> cardinality(p_ids)
    or exists (select 1 from unnest(p_ids) x
               where not exists (select 1 from public.organizer_reply_templates t
                                 where t.id = x and t.organizer_id = _org)) then
    raise exception 'reply_template_invalid_order: Список шаблонов устарел. Обновите страницу'
      using errcode = '22023', hint = 'reply_template_invalid_order';
  end if;
  update public.organizer_reply_templates t
  set position = o.n
  from unnest(p_ids) with ordinality o (id, n)
  where t.id = o.id and t.organizer_id = _org;
end
$$;

-- ---------- 4) права ----------
revoke all on function public._reply_templates_org() from public, anon, authenticated;
revoke all on function public._reply_template_clean(text, text, text) from public, anon, authenticated;
revoke all on function public._reply_templates_of(uuid) from public, anon, authenticated;
revoke all on function public.my_reply_templates() from public, anon;
revoke all on function public.start_reply_templates(jsonb) from public, anon;
revoke all on function public.save_reply_template(uuid, text, text, text) from public, anon;
revoke all on function public.delete_reply_template(uuid) from public, anon;
revoke all on function public.reorder_reply_templates(uuid[]) from public, anon;
grant execute on function public.my_reply_templates() to authenticated;
grant execute on function public.start_reply_templates(jsonb) to authenticated;
grant execute on function public.save_reply_template(uuid, text, text, text) to authenticated;
grant execute on function public.delete_reply_template(uuid) to authenticated;
grant execute on function public.reorder_reply_templates(uuid[]) to authenticated;

insert into public.cc_migration_marks(name) values ('20261201170000_cc_reply_templates') on conflict do nothing;
