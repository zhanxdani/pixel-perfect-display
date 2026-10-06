-- Demo tours for testing bookings before moderation (admin) exists.
-- NOT a migration: run once by hand (e.g. ask Lovable to execute it).
--
-- 1. Register an organizer account and finish onboarding.
-- 2. Replace organizer-slug below with that organizer's slug (the last
--    part of the «Посмотреть публичный профиль» link).
-- 3. Run the whole script. It adds four published tours marked is_demo,
--    with English versions (i18n_seed_demo_translations, docs/i18n.md).
-- Remove all demo content later with: select public.purge_demo_data();
do $$
declare
  _slug constant text := 'organizer-slug';
  _org uuid;
  _tour uuid;
  _photo constant text := '/demo/kyrgyzstan.jpg';
  _t record;
begin
  select id into _org from public.organizer_profiles where slug = _slug;
  if _org is null then
    raise exception 'organizer with slug "%" not found', _slug;
  end if;

  for _t in
    select * from (values
      ('demo-son-kul-horse-trek', 'Конный тур к озеру Сон-Куль',
       'Три дня в седле, ночёвки в юртах и звёздное небо над высокогорным озером.',
       'Маршрут для тех, кто хочет увидеть настоящий Кыргызстан: джайлоо, табуны лошадей и кочевой быт. Опыт верховой езды не обязателен — инструктор научит на месте.',
       'group', 'Бишкек', 'Бишкек', 72, 2, 8, 18500, 'medium', 12, '%Сон-Куль%',
       array['Трансфер из Бишкека', 'Лошади и снаряжение', 'Проживание в юрте', 'Трёхразовое питание'],
       array['Личные расходы', 'Страховка'],
       array['Тёплая одежда', 'Удобная обувь', 'Солнцезащитный крем'],
       array['Выезд из Бишкека, дорога через Кочкор, ночёвка в юрточном лагере',
             'Конный переход вдоль берега озера, обед у чабанов',
             'Рассвет над Сон-Кулем и возвращение в Бишкек']),
      ('demo-skazka-canyon', 'Каньон Сказка и южный берег Иссык-Куля',
       'Красные скалы каньона, купание в Иссык-Куле и обед с видом на горы.',
       'Однодневная поездка по южному берегу: каньон Сказка с причудливыми скалами, остановка на пляже и дегустация местного мёда.',
       'group', 'Каракол', 'Каракол', 9, 1, 15, 3500, 'easy', 0, '%Иссык-Куль%',
       array['Трансфер', 'Гид', 'Обед'],
       array['Входные билеты в каньон'],
       array['Купальник', 'Головной убор'],
       array['Каньон Сказка, пляж и обед на берегу']),
      ('demo-ala-archa-hike', 'Поход в ущелье Ала-Арча',
       'Однодневный треккинг к водопаду в национальном парке рядом с Бишкеком.',
       'Маршрут средней сложности через сосновый лес к водопаду Ак-Сай. Подходит для новичков с базовой физической подготовкой.',
       'group', 'Бишкек', 'Бишкек', 8, 2, 12, 2500, 'medium', 10, '%Ала-Арча%',
       array['Трансфер из Бишкека', 'Гид', 'Входной билет в парк'],
       array['Питание'],
       array['Треккинговая обувь', 'Вода', 'Перекус'],
       array['Подъём к водопаду Ак-Сай и спуск']),
      ('demo-private-bishkek-tour', 'Индивидуальная экскурсия по Бишкеку',
       'Главные места столицы с местным гидом за полдня.',
       'Площадь Ала-Тоо, Ошский базар, парки и советская архитектура. Маршрут подстраиваем под ваши интересы.',
       'individual', 'Бишкек', 'Бишкек', 4, 1, 4, 6000, 'easy', 0, '%Бишкек%',
       array['Гид', 'Транспорт по городу'],
       array['Обед', 'Сувениры'],
       array['Удобная обувь'],
       array['Центр города, Ошский базар и парки'])
    ) as t(slug, title, short_d, descr, fmt, start_p, end_p, hours, min_p, max_p, price, diff, age,
           location_like, inc, not_inc, bring, days)
  loop
    if exists (select 1 from public.tours where slug = _t.slug) then
      continue;
    end if;

    insert into public.tours (
      organizer_id, slug, title, short_description, description, format, start_point, end_point,
      duration_hours, min_participants, max_participants, price_kgs, difficulty, min_age,
      included, not_included, what_to_bring, status, published_at, is_demo
    ) values (
      _org, _t.slug, _t.title, _t.short_d, _t.descr, _t.fmt, _t.start_p, _t.end_p,
      _t.hours, _t.min_p, _t.max_p, _t.price, _t.diff, _t.age,
      _t.inc, _t.not_inc, _t.bring, 'published', now(), true
    ) returning id into _tour;

    insert into public.tour_media (tour_id, url, is_cover, sort_order, is_demo)
    values (_tour, _photo, true, 0, true);

    insert into public.tour_days (tour_id, day_number, title, description, is_demo)
    select _tour, d.n, 'День ' || d.n, d.text, true
    from unnest(_t.days) with ordinality as d(text, n);

    insert into public.tour_locations (tour_id, location_id)
    select _tour, l.id from public.locations l where l.name_ru ilike _t.location_like limit 1;

    insert into public.tour_categories (tour_id, category_id)
    select _tour, c.id from public.categories c where c.is_active order by c.sort_order limit 1;
  end loop;
end
$$;

-- English versions of the demo tours and their days (docs/i18n.md).
select public.i18n_seed_demo_translations();
