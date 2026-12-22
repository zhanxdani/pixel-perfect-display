-- Tours for the App Store screenshots (docs/ios-app-store.md, «Скриншоты»).
-- Only for the test project of the iOS app (docs/ios-app.md), never for the
-- live base: it stops when the seed's tours are not there. The tours and the
-- people are made up; the photos are free ones (public/demo/homes/CREDITS.md)
-- and the site's own. It can be run again: it writes the same rows.
do $demo$
declare
  _seed constant text := 'e5000000-0000-0000-0000-00000000000';
  _yurt constant uuid := 'e5000000-0000-0000-0000-000000000008';
  _site constant text := 'https://tourricon.com';
begin
  if (select count(*) from public.tours where id::text like _seed || '%') < 6 then
    raise exception 'This is not the test base: the seed''s tours are not here';
  end if;

  insert into public.tours (id, slug, organizer_id, title, short_description, description, format,
    start_point, end_point, duration_hours, max_participants, price_kgs, difficulty,
    included, not_included, what_to_bring, status, published_at, original_language, allow_custom_date)
  select _yurt, 'song-kul-yurt', t.organizer_id, 'Озеро Сон-Куль: ночь в юрте',
    'Два дня на высоте 3000 метров: лошади, закат над озером и ночь у пастухов.',
    'Поднимаемся на Сон-Куль через перевал Калмак-Ашуу. Днём — верхом вдоль берега, вечером — ужин в юрте и звёзды, каких в городе не видно.',
    'group', 'Бишкек, у филармонии', 'Бишкек', 48, 8, 12000, 'easy',
    array['Дорога из Бишкека и обратно', 'Ночь в юрте', 'Ужин и завтрак', 'Лошадь и проводник'],
    array['Личные расходы'], array['Тёплая куртка', 'Удобная обувь', 'Фонарик'],
    'published', now(), 'ru', true
  from public.tours t where t.id = (_seed || '4')::uuid
  on conflict (id) do update set title = excluded.title, short_description = excluded.short_description,
    description = excluded.description, included = excluded.included, published_at = excluded.published_at;

  insert into public.tour_locations (tour_id, location_id)
  select _yurt, l.id from public.locations l where l.name_ru = 'Сон-Куль' on conflict do nothing;
  insert into public.tour_categories (tour_id, category_id)
  select _yurt, c.id from public.categories c where c.slug = 'horse-tours' on conflict do nothing;
  insert into public.tour_departures (tour_id, starts_on, seats)
  select _yurt, current_date + d.days, 8 from (values (11), (18), (25)) d(days)
  where not exists (select 1 from public.tour_departures x where x.tour_id = _yurt and x.starts_on >= current_date);

  update public.tours set title = 'Прогулка по базарам Бишкека',
    short_description = 'Ткани, специи и лепёшки из тандыра за полдня.' where id = (_seed || '5')::uuid;
  update public.tours set short_description = 'Беркутчи, дунганская мечеть и еловые леса у города.'
  where id = (_seed || '6')::uuid;
  update public.tours set start_point = 'Бишкек, у филармонии' where id = (_seed || '1')::uuid;
  insert into public.tour_meeting (tour_id, meeting_time, lat, lng)
  values ((_seed || '1')::uuid, '08:00', 42.8773, 74.5876)
  on conflict (tour_id) do update set meeting_time = excluded.meeting_time;

  delete from public.tour_media where tour_id::text like _seed || '%' and tour_id <> (_seed || '2')::uuid;
  insert into public.tour_media (tour_id, url, is_cover, sort_order)
  select (_seed || p.tour)::uuid, _site || p.path, p.place = 0, p.place
  from (values
    ('8', '/demo/homes/son-kul-1.jpg', 0), ('8', '/demo/homes/son-kul-2.jpg', 1), ('8', '/demo/homes/tash-rabat-1.jpg', 2),
    ('4', '/demo/homes/bokonbaev-1.jpg', 0), ('4', '/demo/homes/tash-rabat-1.jpg', 1),
    ('1', '/demo/kyrgyzstan.jpg', 0), ('3', '/demo/homes/tash-rabat-1.jpg', 0),
    ('6', '/demo/homes/bokonbaev-2.jpg', 0), ('5', '/demo/homes/kochkor-2.jpg', 0),
    ('7', '/demo/homes/tash-rabat-2.jpg', 0)
  ) p(tour, path, place);

  delete from public.tour_days where tour_id in (_yurt, (_seed || '1')::uuid);
  with days as (
    insert into public.tour_days (tour_id, day_number, title, description)
    values
      (_yurt, 1, 'Перевал и озеро', 'Выезд в 8:00, обед в Кочкоре, перевал Калмак-Ашуу. К вечеру — юрты на берегу и ужин.'),
      (_yurt, 2, 'Верхом вдоль берега', 'Завтрак, три часа верхом с проводником, купание для смелых и дорога домой.'),
      ((_seed || '1')::uuid, 1, 'К водопаду Ак-Сай', 'Сосновый лес, мост через реку и подъём к водопаду. Обед на поляне, к вечеру — в городе.')
    returning id, tour_id, day_number
  )
  insert into public.tour_day_translations (tour_day_id, lang, title, description)
  select d.id, 'en', w.title, w.words from days d join (values
    (_yurt, 1, 'The pass and the lake', 'We leave at 8:00, have lunch in Kochkor and cross the Kalmak-Ashuu pass. By evening: yurts on the shore and dinner.'),
    (_yurt, 2, 'On horseback along the shore', 'Breakfast, three hours of riding with a guide, a swim for the brave and the road home.'),
    ((_seed || '1')::uuid, 1, 'To the Ak-Sai waterfall', 'Pine forest, a bridge over the river and the climb to the waterfall. Lunch in a meadow, back in the city by evening.')
  ) w(tour, day, title, words) on w.tour = d.tour_id and w.day = d.day_number;

  delete from public.tour_translations where tour_id::text like _seed || '%' and lang = 'en';
  insert into public.tour_translations (tour_id, lang, title, short_description, description, included, not_included, what_to_bring, source)
  select (_seed || w.tour)::uuid, 'en', w.title, w.short, coalesce(w.words, w.short),
    coalesce(w.included, '{}'), coalesce(w.not_included, '{}'), coalesce(w.bring, '{}'), 'organizer'
  from (values
    ('8', 'Song-Kul lake: a night in a yurt', 'Two days at 3,000 metres: horses, a sunset over the lake and a night with shepherds.',
      'We climb to Song-Kul over the Kalmak-Ashuu pass. By day we ride along the shore; in the evening there is dinner in a yurt and more stars than you ever see in a city.',
      array['The road from Bishkek and back', 'A night in a yurt', 'Dinner and breakfast', 'A horse and a guide'], array['Personal expenses'],
      array['A warm jacket', 'Comfortable shoes', 'A torch']),
    ('1', 'Hike in the Ala-Archa gorge', 'A walk to the Ak-Sai waterfall next to Bishkek.', 'A route of medium difficulty through a pine forest to the waterfall.', null, null, null),
    ('3', 'Horse riding in Chon-Kemin', 'On horseback through the Chon-Kemin valley.', null, null, null, null),
    ('4', 'Horse riding by Issyk-Kul', 'Two days on horseback along the southern shore.', null, null, null, null),
    ('5', 'The bazaars of Bishkek', 'Fabrics, spices and bread from a clay oven in half a day.', null, null, null, null),
    ('6', 'Karakol in one day', 'Eagle hunters, the Dungan mosque and the spruce forests by the town.', null, null, null, null),
    ('7', 'Burana tower in one day', 'An ancient minaret and petroglyphs.', null, null, null, null)
  ) w(tour, title, short, words, included, not_included, bring);

  update public.profiles set last_name = 'Асанова' where username = 'aigul_test';
end
$demo$;
