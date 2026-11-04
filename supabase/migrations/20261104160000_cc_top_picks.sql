-- ============ «Топ-выбор» и золотые категории: шаг 1 (вручную) ============
-- docs/top-picks.md.
--
-- Администратор или модератор (assert_moderator) в /admin/featured:
--   * выделяет категорию золотом — кольцо «сторис», край кнопок Hero и
--     каталога (categories.is_gold, до gold_until или без срока);
--   * закрепляет за туром метку «Топ-выбор» — оранжевая метка на карточке,
--     оранжевое кольцо и «ТОП-ВЫБОР» у его категорий в «сторис»
--     (tours.is_top_pick, до top_pick_until или без срока).
-- Каждое изменение — в admin_audit_log (category.gold, tour.top_pick).
--
-- Сайт читает отметки одной функцией get_featured(): только действующие
-- (срок не прошёл), только видимые туры (опубликован, не удалён, аккаунт
-- организатора активен — как в get_tour_cards).
--
-- Статистика для шага 2 (автоматический «Топ-выбор»): track_tour() считает
-- открытия страницы тура и клики по карточке по дням (tour_daily_stats).
-- Один человек считается один раз за день на тур: сервер хранит не дольше
-- двух суток необратимый хеш IP и браузера с солью дня (tour_stat_hits,
-- tour_stat_salts), потом остаются только общие числа. Не больше 300 событий
-- на человека за день; свой тур организатор не накручивает.
--
-- Повторный запуск ничего не меняет: «Вокруг света» получает золото только
-- вместе с колонкой (раньше это было в коде сайта).

-- ---------- колонки ----------
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'categories' and column_name = 'is_gold'
  ) then
    alter table public.categories
      add column is_gold boolean not null default false,
      add column gold_until timestamptz;
    update public.categories set is_gold = true where slug = 'type-agencies';
  end if;
end $$;

alter table public.tours
  add column if not exists is_top_pick boolean not null default false,
  add column if not exists top_pick_until timestamptz;

create index if not exists tours_top_pick_idx on public.tours (id) where is_top_pick;

-- ---------- статистика ----------
create table if not exists public.tour_daily_stats (
  tour_id uuid not null references public.tours (id) on delete cascade,
  day date not null,
  views integer not null default 0,
  clicks integer not null default 0,
  primary key (tour_id, day)
);
create index if not exists tour_daily_stats_day_idx on public.tour_daily_stats (day);
alter table public.tour_daily_stats enable row level security;
revoke all on public.tour_daily_stats from anon, authenticated;
grant select on public.tour_daily_stats to authenticated;
drop policy if exists "tour stats staff read" on public.tour_daily_stats;
create policy "tour stats staff read" on public.tour_daily_stats
  for select to authenticated using (public.is_moderator());

-- Who was counted today: a hash, kept two days. Only track_tour() reads and writes it.
create table if not exists public.tour_stat_hits (
  day date not null,
  visitor text not null,
  tour_id uuid not null,
  kind text not null,
  primary key (day, visitor, tour_id, kind)
);
alter table public.tour_stat_hits enable row level security;
revoke all on public.tour_stat_hits from anon, authenticated;

create table if not exists public.tour_stat_salts (
  day date primary key,
  salt text not null
);
alter table public.tour_stat_salts enable row level security;
revoke all on public.tour_stat_salts from anon, authenticated;

-- ---------- что видно на сайте ----------
create or replace function public.tour_is_visible(_tour_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.tours t
    join public.organizer_profiles o on o.id = t.organizer_id
    join public.profiles p on p.id = o.user_id
    where t.id = _tour_id and t.status = 'published' and t.deleted_at is null and p.status = 'active'
  )
$$;
revoke all on function public.tour_is_visible(uuid) from public, anon, authenticated;

create or replace function public.get_featured()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with top as (
    select t.id
    from public.tours t
    join public.organizer_profiles o on o.id = t.organizer_id
    join public.profiles p on p.id = o.user_id
    where t.is_top_pick
      and (t.top_pick_until is null or t.top_pick_until > now())
      and t.status = 'published' and t.deleted_at is null and p.status = 'active'
  )
  select jsonb_build_object(
    'gold_categories', coalesce((
      select jsonb_agg(c.id order by c.sort_order, c.id)
      from public.categories c
      where c.is_active and c.is_gold and (c.gold_until is null or c.gold_until > now())
    ), '[]'::jsonb),
    'top_categories', coalesce((
      select jsonb_agg(x.category_id order by x.category_id)
      from (
        select distinct tc.category_id
        from public.tour_categories tc
        join public.categories c on c.id = tc.category_id and c.is_active
        where tc.tour_id in (select id from top)
      ) x
    ), '[]'::jsonb),
    'top_tours', coalesce((select jsonb_agg(id order by id) from top), '[]'::jsonb)
  )
$$;
revoke all on function public.get_featured() from public;
grant execute on function public.get_featured() to anon, authenticated, service_role;

-- ---------- счётчик ----------
create or replace function public.track_tour(p_tour_id uuid, p_kind text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  _day date := (now() at time zone 'Asia/Bishkek')::date;
  _headers json := nullif(current_setting('request.headers', true), '')::json;
  _ip text;
  _agent text;
  _salt text;
  _visitor text;
  _n integer;
begin
  if p_kind is null or p_kind not in ('view', 'click') or p_tour_id is null then
    return;
  end if;
  if not public.tour_is_visible(p_tour_id) then
    return;
  end if;
  -- The organizer's own visits do not count.
  if auth.uid() is not null and exists (
    select 1 from public.tours t join public.organizer_profiles o on o.id = t.organizer_id
    where t.id = p_tour_id and o.user_id = auth.uid()
  ) then
    return;
  end if;

  select s.salt into _salt from public.tour_stat_salts s where s.day = _day;
  if _salt is null then
    insert into public.tour_stat_salts (day, salt)
    values (_day, gen_random_uuid()::text || gen_random_uuid()::text)
    on conflict (day) do nothing;
    select s.salt into _salt from public.tour_stat_salts s where s.day = _day;
    -- A new day: who was counted before yesterday is not needed any more.
    delete from public.tour_stat_hits where day < _day - 1;
    delete from public.tour_stat_salts where day < _day - 1;
  end if;

  _ip := btrim(coalesce(
    _headers ->> 'cf-connecting-ip',
    _headers ->> 'x-real-ip',
    split_part(coalesce(_headers ->> 'x-forwarded-for', ''), ',', 1),
    ''
  ));
  _agent := left(coalesce(_headers ->> 'user-agent', ''), 300);
  _visitor := encode(sha256(convert_to(_salt || '|' || _ip || '|' || _agent, 'UTF8')), 'hex');

  select count(*) into _n from public.tour_stat_hits h where h.day = _day and h.visitor = _visitor;
  if _n >= 300 then
    return;
  end if;

  insert into public.tour_stat_hits (day, visitor, tour_id, kind)
  values (_day, _visitor, p_tour_id, p_kind)
  on conflict do nothing;
  if not found then
    return;
  end if;

  insert into public.tour_daily_stats (tour_id, day, views, clicks)
  values (p_tour_id, _day, (p_kind = 'view')::int, (p_kind = 'click')::int)
  on conflict (tour_id, day) do update
    set views = public.tour_daily_stats.views + excluded.views,
        clicks = public.tour_daily_stats.clicks + excluded.clicks;
end
$$;
revoke all on function public.track_tour(uuid, text) from public;
grant execute on function public.track_tour(uuid, text) to anon, authenticated;

-- ---------- админка: администратор и модератор ----------
create or replace function public.staff_set_category_gold(
  p_category_id uuid,
  p_gold boolean,
  p_until timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _old public.categories;
  _until timestamptz := case when p_gold then p_until end;
begin
  if p_gold is null then
    raise exception 'featured_invalid: Не указано, включить или выключить' using errcode = '22023', hint = 'invalid';
  end if;
  if _until is not null and _until <= now() then
    raise exception 'featured_until_past: Дата окончания уже прошла' using errcode = '22023', hint = 'until_past';
  end if;
  select * into _old from public.categories c where c.id = p_category_id for update;
  if not found then
    raise exception 'featured_not_found: Категория не найдена' using errcode = 'P0002', hint = 'not_found';
  end if;
  update public.categories set is_gold = p_gold, gold_until = _until where id = p_category_id;
  insert into public.admin_audit_log (admin_id, action, entity, entity_id, old_value, new_value)
  values (
    _uid, 'category.gold', 'category', p_category_id,
    jsonb_build_object('name', _old.name_ru, 'is_gold', _old.is_gold, 'gold_until', _old.gold_until),
    jsonb_build_object('name', _old.name_ru, 'is_gold', p_gold, 'gold_until', _until)
  );
end
$$;
revoke all on function public.staff_set_category_gold(uuid, boolean, timestamptz) from public, anon;
grant execute on function public.staff_set_category_gold(uuid, boolean, timestamptz) to authenticated;

create or replace function public.staff_set_tour_top_pick(
  p_tour_id uuid,
  p_on boolean,
  p_until timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _old public.tours;
  _until timestamptz := case when p_on then p_until end;
begin
  if p_on is null then
    raise exception 'featured_invalid: Не указано, включить или выключить' using errcode = '22023', hint = 'invalid';
  end if;
  if _until is not null and _until <= now() then
    raise exception 'featured_until_past: Дата окончания уже прошла' using errcode = '22023', hint = 'until_past';
  end if;
  select * into _old from public.tours t where t.id = p_tour_id and t.deleted_at is null for update;
  if not found then
    raise exception 'featured_not_found: Тур не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  update public.tours set is_top_pick = p_on, top_pick_until = _until where id = p_tour_id;
  insert into public.admin_audit_log (admin_id, action, entity, entity_id, old_value, new_value)
  values (
    _uid, 'tour.top_pick', 'tour', p_tour_id,
    jsonb_build_object('title', _old.title, 'is_top_pick', _old.is_top_pick, 'top_pick_until', _old.top_pick_until),
    jsonb_build_object('title', _old.title, 'is_top_pick', p_on, 'top_pick_until', _until)
  );
end
$$;
revoke all on function public.staff_set_tour_top_pick(uuid, boolean, timestamptz) from public, anon;
grant execute on function public.staff_set_tour_top_pick(uuid, boolean, timestamptz) to authenticated;

-- What /admin/featured shows: the categories, the pinned tours, the last 14 days.
create or replace function public.staff_featured()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _since date := (now() at time zone 'Asia/Bishkek')::date - 13;
begin
  perform public.assert_moderator();
  return jsonb_build_object(
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name_ru, 'icon', c.icon, 'slug', c.slug,
        'is_gold', c.is_gold, 'gold_until', c.gold_until,
        'gold_now', c.is_gold and (c.gold_until is null or c.gold_until > now())
      ) order by c.sort_order, c.name_ru)
      from public.categories c where c.is_active
    ), '[]'::jsonb),
    'top_tours', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'title', t.title, 'slug', t.slug, 'status', t.status,
        'organizer', o.display_name, 'top_pick_until', t.top_pick_until,
        'visible', public.tour_is_visible(t.id),
        'active', t.top_pick_until is null or t.top_pick_until > now()
      ) order by t.title)
      from public.tours t join public.organizer_profiles o on o.id = t.organizer_id
      where t.is_top_pick and t.deleted_at is null
    ), '[]'::jsonb),
    -- The 20 visible tours with the most views + clicks + 10 × requests (step 2 will weigh them).
    'popular', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'title', x.title, 'slug', x.slug, 'is_top_pick', x.is_top_pick,
        'views', x.views, 'clicks', x.clicks, 'requests', x.requests
      ) order by x.score desc, x.title)
      from (
        select y.*, y.views + y.clicks + 10 * y.requests as score
        from (
          select t.id, t.title, t.slug, t.is_top_pick,
            coalesce((select sum(s.views) from public.tour_daily_stats s
              where s.tour_id = t.id and s.day >= _since), 0)::int as views,
            coalesce((select sum(s.clicks) from public.tour_daily_stats s
              where s.tour_id = t.id and s.day >= _since), 0)::int as clicks,
            (select count(*) from public.bookings b
              where b.tour_id = t.id and b.created_at >= _since::timestamptz)::int as requests
          from public.tours t
          where public.tour_is_visible(t.id)
        ) y
        where y.views + y.clicks + y.requests > 0
        order by score desc, y.title
        limit 20
      ) x
    ), '[]'::jsonb),
    'stats_since', (select min(day) from public.tour_daily_stats)
  );
end
$$;
revoke all on function public.staff_featured() from public, anon;
grant execute on function public.staff_featured() to authenticated;
