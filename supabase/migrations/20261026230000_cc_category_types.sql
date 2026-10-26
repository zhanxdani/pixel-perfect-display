-- ============ categories: the tour types' names and the missing ones ============
-- docs/living-home.md, «Порядок категорий». After cc_category_order the owner
-- chose:
--   * the found categories take the short names of the list, in three
--     languages: Хайкинг → Пешие, Горные туры → Горы, Водные туры → Вода,
--     Конные туры → Лошади, and on place 8 Автопутешествия → Авто (Джип-туры
--     goes after the list); the old Russian name stays a search synonym;
--   * the seven missing types are added, shown at once: Воздух, Снег, Мото,
--     Вело, Дом кочевника, Все для туриста, Тур.фирмы (slugs type-…);
--   * the other categories stay after the list.
-- Then apply_category_order() — now with «Автопутешествия» before
-- «Джип-туры» for «Авто» — sets the order again.
-- A category is found by its Russian name loosely (i18n_norm). A rename is
-- skipped when a category with the new name exists already; an icon is set
-- only where there is none. Running it again changes nothing.
-- Data only, plus the new list inside apply_category_order().

do $$
declare
  _r record;
  _id uuid;
  _old text;
begin
  -- 1) Renames.
  for _r in
    select * from (values
      (array['Хайкинг', 'Пешие туры', 'Пеший туризм', 'Походы', 'Треккинг'],
        'Пешие', 'Hiking', 'Жөө саякат', 'footprints'),
      (array['Горные туры', 'Горный туризм'], 'Горы', 'Mountains', 'Тоолор', 'mountain'),
      (array['Водные туры', 'Водный туризм', 'На воде'], 'Вода', 'Water', 'Суу', 'waves'),
      (array['Конные туры', 'Конный туризм', 'На лошадях'], 'Лошади', 'Horses', 'Аттар', 'paw-print'),
      (array['Автопутешествия', 'Автотуры', 'Авто туры'], 'Авто', 'By car', 'Авто', 'car')
    ) as v (old_names, ru, en, ky, icon)
  loop
    if exists (
      select 1 from public.categories c where public.i18n_norm(c.name_ru) = public.i18n_norm(_r.ru)
    ) then
      continue;
    end if;
    _id := null;
    foreach _old in array _r.old_names loop
      select c.id into _id
      from public.categories c
      where public.i18n_norm(c.name_ru) = public.i18n_norm(_old)
      order by c.is_active desc, c.sort_order, c.created_at
      limit 1;
      exit when _id is not null;
    end loop;
    if _id is null then
      continue;
    end if;
    update public.categories c
    set synonyms = public.i18n_merge_synonyms(c.synonyms, array[c.name_ru]),
        name_ru = _r.ru,
        name_en = _r.en,
        names = coalesce(c.names, '{}'::jsonb) || jsonb_build_object('ky', _r.ky),
        icon = coalesce(nullif(btrim(c.icon), ''), _r.icon)
    where c.id = _id;
  end loop;

  -- 2) The missing types, shown at once.
  for _r in
    select * from (values
      ('Воздух', 'Air', 'Аба', 'wind', 'type-air', array['Параплан', 'Полёты', 'Воздушные туры']),
      ('Снег', 'Snow', 'Кар', 'snowflake', 'type-snow', array['Лыжи', 'Зимние туры', 'Фрирайд']),
      ('Мото', 'Motorbike', 'Мото', 'motorbike', 'type-moto', array['Мототуры', 'Мотоцикл']),
      ('Вело', 'Cycling', 'Велосипед', 'bike', 'type-bike', array['Велотуры', 'Велосипед']),
      ('Дом кочевника', 'Nomad home', 'Көчмөн үйү', 'tent', 'type-nomad-home',
        array['Юрта', 'Юрты', 'Кочевая жизнь']),
      ('Все для туриста', 'Travel gear', 'Саякатчыга керектүүлөр', 'backpack', 'type-gear',
        array['Снаряжение', 'Прокат снаряжения']),
      ('Тур.фирмы', 'Tour agencies', 'Турфирмалар', 'plane', 'type-agencies',
        array['Турфирмы', 'Турагентства', 'Авиабилеты', 'Билеты на самолёт'])
    ) as v (ru, en, ky, icon, slug, syn)
  loop
    if exists (
      select 1 from public.categories c
      where public.i18n_norm(c.name_ru) = public.i18n_norm(_r.ru) or c.slug = _r.slug
    ) then
      continue;
    end if;
    insert into public.categories (name_ru, name_en, names, slug, icon, synonyms, sort_order, is_active)
    values (_r.ru, _r.en, jsonb_build_object('ky', _r.ky), _r.slug, _r.icon, _r.syn, 0, true);
  end loop;
end
$$;

-- 3) The order, with «Автопутешествия» before «Джип-туры» for «Авто».
create or replace function public.apply_category_order()
returns table (pos integer, wanted text, category text)
language plpgsql
security definer
set search_path = public
as $$
declare
  -- Each place: its name first, then older names it may still have.
  _order constant jsonb := '[
    ["Пешие", "Пешие туры", "Пеший туризм", "Походы", "Треккинг", "Хайкинг"],
    ["Горы", "Горные туры", "Горный туризм", "Альпинизм"],
    ["Вода", "Водные туры", "Водный туризм", "На воде", "Сплавы", "Рафтинг", "Озёра"],
    ["Воздух", "Воздушные туры", "В воздухе", "Параплан", "Парапланы", "Полёты"],
    ["Снег", "Зимние туры", "Зима", "Лыжи", "Горнолыжные туры", "Фрирайд"],
    ["Экскурсии", "Экскурсия", "Городские экскурсии"],
    ["Лошади", "Конные туры", "Конные", "На лошадях", "Конный туризм"],
    ["Авто", "Автопутешествия", "Автотуры", "Авто туры", "Джип-туры", "Джипы"],
    ["Мото", "Мототуры", "Мото туры"],
    ["Вело", "Велотуры", "Вело туры", "Велосипед"],
    ["Дом кочевника", "Кочевая жизнь", "Юрты", "Юрта", "Жизнь кочевников"],
    ["Все для туриста", "Снаряжение", "Прокат снаряжения"],
    ["Тур.фирмы", "Турфирмы", "Турагентства", "Туроператоры", "Авиабилеты"]
  ]'::jsonb;
  _taken uuid[] := '{}';
  _names text[];
  _name text;
  _id uuid;
  _found text;
begin
  for _i in 0 .. jsonb_array_length(_order) - 1 loop
    _names := array(select jsonb_array_elements_text(_order -> _i));
    _id := null;
    _found := null;
    foreach _name in array _names loop
      select c.id, c.name_ru into _id, _found
      from public.categories c
      where public.i18n_norm(c.name_ru) = public.i18n_norm(_name)
        and not (c.id = any (_taken))
      order by c.is_active desc, c.sort_order, c.created_at
      limit 1;
      exit when _id is not null;
    end loop;

    if _id is not null then
      update public.categories set sort_order = (_i + 1) * 10 where id = _id;
      _taken := _taken || _id;
    else
      raise notice 'category % «%»: not found', _i + 1, _names[1];
    end if;
    pos := _i + 1;
    wanted := _names[1];
    category := _found;
    return next;
  end loop;

  -- Everything else after the list, in the order it had.
  with rest as (
    select c.id, row_number() over (order by c.sort_order, c.created_at, c.id) as n
    from public.categories c
    where not (c.id = any (_taken))
  )
  update public.categories c
  set sort_order = 1000 + rest.n * 10
  from rest
  where c.id = rest.id;
end;
$$;

revoke all on function public.apply_category_order() from public, anon, authenticated;

select * from public.apply_category_order();
