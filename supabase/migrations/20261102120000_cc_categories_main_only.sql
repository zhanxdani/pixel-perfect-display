-- ============ categories: only the main tour types stay ============
-- docs/living-home.md, «Порядок категорий». After cc_category_types the
-- catalog has the 13 main types (sort_order 10–130: Пешие, Горы, Вода,
-- Воздух, Снег, Экскурсии, Лошади, Авто, Мото, Вело, Дом кочевника, Все для
-- туриста, Тур.фирмы) and, after them, the old secondary categories
-- (sort_order from 1000: Джип-туры, Природа, Культурный туризм,
-- Исторические места, Гастрономические туры, Приключения, Семейные туры).
-- The owner keeps the main types only:
--   1) a tour whose only categories are secondary gets the closest main type
--      (Джип-туры → Авто; Природа, Приключения → Горы; Культурный туризм,
--      Исторические места, Гастрономические туры, Семейные туры → Экскурсии);
--   2) the secondary names become search synonyms of those main types;
--   3) the secondary categories are deleted (their tour links go with them
--      by the foreign key; a hero slide pointing at one loses the link).
-- Data only; running it again changes nothing.

do $$
declare
  _r record;
  _target uuid;
  _n integer := 0;
begin
  for _r in
    select * from (values
      ('Джип-туры', 'Авто'),
      ('Природа', 'Горы'),
      ('Приключения', 'Горы'),
      ('Культурный туризм', 'Экскурсии'),
      ('Исторические места', 'Экскурсии'),
      ('Гастрономические туры', 'Экскурсии'),
      ('Семейные туры', 'Экскурсии')
    ) as v (secondary, main)
  loop
    select c.id into _target from public.categories c
    where c.sort_order < 1000 and public.i18n_norm(c.name_ru) = public.i18n_norm(_r.main)
    limit 1;
    if _target is null then
      raise notice 'main category «%» not found, tours of «%» keep no replacement', _r.main, _r.secondary;
      continue;
    end if;

    -- 1) Tours left without a main type get the replacement.
    insert into public.tour_categories (tour_id, category_id)
    select distinct tc.tour_id, _target
    from public.tour_categories tc
    join public.categories s on s.id = tc.category_id
    where s.sort_order >= 1000 and public.i18n_norm(s.name_ru) = public.i18n_norm(_r.secondary)
      and not exists (
        select 1 from public.tour_categories tc2
        join public.categories m on m.id = tc2.category_id
        where tc2.tour_id = tc.tour_id and m.sort_order < 1000)
    on conflict do nothing;
    get diagnostics _n = row_count;
    if _n > 0 then
      raise notice '% tours of «%» moved to «%»', _n, _r.secondary, _r.main;
    end if;

    -- 2) The old name stays a search synonym of the main type.
    update public.categories c
    set synonyms = array_append(c.synonyms, _r.secondary)
    where c.id = _target and not (_r.secondary = any (c.synonyms));
  end loop;

  -- 3) The secondary categories go.
  delete from public.categories where sort_order >= 1000;
  get diagnostics _n = row_count;
  raise notice '% secondary categories deleted', _n;
end $$;
