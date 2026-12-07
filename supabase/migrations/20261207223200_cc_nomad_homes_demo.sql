-- «Дом кочевника»: демо-дома (docs/nomad-homes.md, «Демо-дома»), этап 3.
--
-- Шесть придуманных домов, чтобы раздел не открывался пустым, пока настоящие
-- хозяева не добавили свои. Каждый — пример (is_sample): на карточке и странице
-- пометка «Пример», заявку на него оставить нельзя (homes_sample), страница —
-- noindex и не в sitemap (src/lib/homesSeo.ts, src/lib/sitemap.ts), в списке —
-- после настоящих домов (sort_order от 1000). Описание начинается с «Пример
-- дома». Отзывов у них нет: придумывать их нельзя.
--
-- Дома принадлежат демо-организаторам (organizer_profiles.is_demo, активный
-- аккаунт), по кругу. Нет ни одного — миграция ничего не добавляет. Регион —
-- через battle_regions (код области → регион сайта): регион не связан — дом
-- пропускается. Место из справочника — по названию, если есть.
--
-- Фото — файлы сайта (public/demo/homes/, источники и лицензии в
-- public/demo/homes/CREDITS.md).
--
-- Убрать демо-дом — «Скрыть» у хозяина или удалить в SQL-редакторе:
--   delete from public.nomad_homes where is_sample and slug like 'demo-%';
-- Только данные; дом, который уже есть (по slug), пропускается, так что
-- повторный запуск ничего не добавляет.

do $$
declare
  _orgs uuid[];
  _n integer;
begin
  select array_agg(o.id order by o.created_at, o.id) into _orgs
  from public.organizer_profiles o
  join public.profiles p on p.id = o.user_id
  where o.is_demo and p.status = 'active';
  _n := coalesce(cardinality(_orgs), 0);
  if _n = 0 then
    return;
  end if;

  insert into public.nomad_homes
    (organizer_id, slug, kind, title, title_en, title_ky, description, description_en, description_ky,
     region_id, location_id, place, photos, max_guests, rooms, price_night, min_nights, amenities,
     check_in_time, check_out_time, kids_ok, pets_ok, rules, season_months,
     status, is_active, is_sample, sort_order, submitted_at, reviewed_at, published_at)
  select _orgs[((v.ord - 1) % _n) + 1], v.slug, v.kind, v.title, v.title_en, v.title_ky,
    v.ru, v.en, v.ky,
    b.region_id,
    (select l.id from public.locations l
     where l.region_id = b.region_id and lower(l.name_ru) like v.location_like
     order by l.created_at, l.id limit 1),
    v.place,
    (select array_agg('/demo/homes/' || f || '.jpg' order by n) from unnest(v.photos) with ordinality as p(f, n)),
    v.guests, v.rooms, v.price, v.min_nights, v.amenities,
    v.check_in::time, v.check_out::time, v.kids, v.pets, v.rules, v.season,
    'published', true, true, 1000 + v.ord, now(), now(), now()
  from (values
    (1, 'demo-son-kul-yurt', 'yurt', 'naryn', '%сон-к%', 'Сон-Куль, северный берег',
      'Юрта на берегу Сон-Куля', 'Yurt on the shore of Son-Kul', 'Соң-Көлдүн жээгиндеги боз үй',
      'Пример дома. Войлочная юрта в двадцати шагах от воды, на высоте 3016 метров. Вокруг — летние пастбища, табуны и звёздное небо без единого фонаря. Хозяйка кормит бешбармаком и свежим каймаком, а утром можно проехать вдоль берега верхом.',
      'Sample home. A felt yurt twenty steps from the water, at 3,016 metres. Around it — summer pastures, horse herds and a sky full of stars without a single street light. The hostess cooks beshbarmak and serves fresh kaymak, and in the morning you can ride along the shore.',
      'Үйдүн үлгүсү. Суудан жыйырма кадам алыстыкта, 3016 метр бийиктикте турган кийиз үй. Айланада — жайлоо, жылкы үйүрлөрү жана бир да чырак жок жылдыздуу асман. Үй ээси бешбармак жана жаңы каймак менен сыйлайт, эртең менен жээк бойлоп ат минип чыгууга болот.',
      array['son-kul-1', 'son-kul-2']::text[], 4, 1, 4500, 1,
      array['breakfast', 'dinner', 'horse_ride', 'transfer']::text[], '15:00', '11:00', true, false,
      'Ночью на высоте холодно даже летом: возьмите тёплую одежду. Туалет — на улице.',
      '{6,7,8,9}'::smallint[]),
    (2, 'demo-tash-rabat-yurt', 'yurt_camp', 'naryn', '%таш-рабат%', 'Таш-Рабат, ущелье Кара-Коюн',
      'Юрты у Таш-Рабата', 'Yurts near Tash-Rabat', 'Таш-Рабаттын жанындагы боз үйлөр',
      'Пример дома. Две юрты в тихом ущелье в километре от каменного караван-сарая XV века. Днём — прогулка к Таш-Рабату и на перевал с видом на Чатыр-Куль, вечером — ужин у печки и чай из самовара.',
      'Sample home. Two yurts in a quiet gorge a kilometre from the 15th-century stone caravanserai. By day — a walk to Tash-Rabat and up to a pass overlooking Chatyr-Kul; in the evening — dinner by the stove and tea from the samovar.',
      'Үйдүн үлгүсү. XV кылымдагы таш кербен сарайдан бир чакырым алыстыкта, тынч капчыгайдагы эки боз үй. Күндүз — Таш-Рабатка жана Чатыр-Көл көрүнгөн ашууга сейилдөө, кечинде — меш жанында кечки тамак жана самоордон чай.',
      array['tash-rabat-1', 'tash-rabat-2']::text[], 6, 2, 5000, 1,
      array['breakfast', 'dinner', 'hot_shower', 'horse_ride', 'parking']::text[], '14:00', '11:00', true, true,
      null, '{5,6,7,8,9,10}'::smallint[]),
    (3, 'demo-bokonbaev-eagle-yurt', 'yurt', 'issyk_kul', '%боконбаев%', 'Боконбаево, южный берег Иссык-Куля',
      'Юрта беркутчи в Боконбаево', 'Eagle hunter''s yurt in Bokonbaev', 'Бөкөнбаевдеги бүркүтчүнүн боз үйү',
      'Пример дома. Юрта во дворе семьи беркутчи: хозяин покажет своего беркута и расскажет, как охотятся с ловчими птицами. До пляжа Иссык-Куля — десять минут пешком, до каньона Сказка — полчаса на машине.',
      'Sample home. A yurt in the yard of an eagle hunter''s family: the host will show you his golden eagle and tell how people hunt with birds of prey. The beach of Issyk-Kul is a ten-minute walk away, the Skazka canyon half an hour by car.',
      'Үйдүн үлгүсү. Бүркүтчүнүн үй-бүлөсүнүн короосундагы боз үй: үй ээси бүркүтүн көрсөтүп, куш салуу салтын айтып берет. Ысык-Көлдүн жээгине жөө он мүнөт, Жомок капчыгайына машина менен жарым саат.',
      array['bokonbaev-1', 'bokonbaev-2']::text[], 5, 1, 5500, 1,
      array['breakfast', 'dinner', 'hot_shower', 'parking', 'horse_ride']::text[], '14:00', '12:00', true, false,
      'Птицу без хозяина не трогать и не кормить.', '{5,6,7,8,9,10}'::smallint[]),
    (4, 'demo-kochkor-shyrdak-house', 'guest_house', 'naryn', '%кочкор%', 'Кочкор',
      'Дом мастерицы шырдаков', 'The shyrdak maker''s house', 'Шырдак чеберинин үйү',
      'Пример дома. Гостевой дом в Кочкоре, где хозяйка уже тридцать лет шьёт шырдаки. Комнаты застелены её коврами, а в мастерской можно свалять свой кусочек войлока. Удобная остановка по дороге на Сон-Куль.',
      'Sample home. A guest house in Kochkor where the hostess has been making shyrdaks for thirty years. The rooms are laid with her carpets, and in the workshop you can felt a piece of your own. A handy stop on the way to Son-Kul.',
      'Үйдүн үлгүсү. Кочкордогу конок үй: үй ээси отуз жылдан бери шырдак шырыйт. Бөлмөлөргө анын шырдактары төшөлгөн, устаканада өзүңүз кийиз басып көрсөңүз болот. Соң-Көлгө баратканда токтоп өтүүгө ыңгайлуу.',
      array['kochkor-1', 'kochkor-2']::text[], 6, 3, 3500, 1,
      array['breakfast', 'dinner', 'hot_shower', 'indoor_toilet', 'wifi', 'mobile_signal', 'electricity', 'heating',
        'kitchen']::text[], '13:00', '12:00', true, false,
      'В комнатах не курить: войлок впитывает запах.', '{1,2,3,4,5,6,7,8,9,10,11,12}'::smallint[]),
    (5, 'demo-arslanbob-walnut-cabin', 'cabin', 'jalal_abad', '%арсланбоб%', 'Арсланбоб, ореховый лес',
      'Домик в ореховом лесу', 'Cabin in the walnut forest', 'Жаңгак токоюндагы үйчө',
      'Пример дома. Деревянный домик на краю самого большого в мире орехового леса. Утром — тропа к Большому водопаду, днём — чай с вареньем из грецких орехов на веранде. Осенью хозяева зовут на сбор орехов.',
      'Sample home. A wooden cabin on the edge of the largest walnut forest in the world. In the morning — the trail to the Big Waterfall; in the afternoon — tea with walnut jam on the veranda. In autumn the hosts invite you to the walnut harvest.',
      'Үйдүн үлгүсү. Дүйнөдөгү эң чоң жаңгак токоюнун четиндеги жыгач үйчө. Эртең менен — Чоң шаркыратмага жол, түштөн кийин — верандада жаңгак кыямы менен чай. Күзүндө үй ээлери жаңгак терүүгө чакырышат.',
      array['arslanbob-1', 'arslanbob-2']::text[], 4, 2, 3000, 1,
      array['breakfast', 'hot_shower', 'mobile_signal', 'electricity', 'kitchen', 'parking']::text[],
      '14:00', '12:00', true, true, null, '{4,5,6,7,8,9,10}'::smallint[]),
    (6, 'demo-karakol-winter-house', 'village_house', 'issyk_kul', '%каракол%', 'Каракол, дорога на горнолыжную базу',
      'Зимний дом у Каракольской базы', 'Winter house near the Karakol ski base', 'Каракол лыжа базасынын жанындагы кышкы үй',
      'Пример дома. Тёплый дом для компании лыжников в пятнадцати минутах от подъёмников Каракольской базы. Баня после катания, сушилка для ботинок и большая кухня, а утром хозяин подвезёт к канатке.',
      'Sample home. A warm house for a group of skiers fifteen minutes from the lifts of the Karakol ski base. A banya after the slopes, a boot dryer and a big kitchen, and in the morning the host drives you to the lift.',
      'Үйдүн үлгүсү. Каракол лыжа базасынын көтөргүчтөрүнөн он беш мүнөттөгү лыжачылар тобу үчүн жылуу үй. Тебүүдөн кийин мончо, бут кийим кургаткыч жана чоң ашкана, эртең менен үй ээси аркан жолго жеткирип коёт.',
      array['karakol-winter-1', 'karakol-winter-2']::text[], 8, 4, 9000, 2,
      array['banya', 'hot_shower', 'indoor_toilet', 'wifi', 'mobile_signal', 'electricity', 'heating', 'kitchen',
        'parking', 'transfer']::text[], '15:00', '11:00', true, false,
      'Лыжи и ботинки — в сушилке у входа, не в комнатах.', '{12,1,2,3}'::smallint[])
  ) as v (ord, slug, kind, region_code, location_like, place, title, title_en, title_ky, ru, en, ky,
          photos, guests, rooms, price, min_nights, amenities, check_in, check_out, kids, pets, rules, season)
  join public.battle_regions b on b.code = v.region_code and b.region_id is not null
  on conflict (slug) do nothing;
end
$$;

insert into public.cc_migration_marks(name) values ('20261207223200_cc_nomad_homes_demo') on conflict do nothing;
