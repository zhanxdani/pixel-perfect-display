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
    ["Авто", "Автотуры", "Авто туры", "Джип-туры", "Джипы"],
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