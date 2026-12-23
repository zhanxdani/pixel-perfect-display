-- «Отели»: примеры (docs/hotels.md, «Примеры»; docs/hotels-plan.md, О6).
--
-- Восемь придуманных объектов, по одному каждого вида, чтобы раздел не
-- открывался пустым, пока настоящие владельцы не добавили свои. Каждый — пример
-- (is_sample): на карточке и странице пометка «Пример», заявку на него оставить
-- нельзя (hotels_sample), страница — noindex и не в карте сайта, в списке —
-- после настоящих (_hotel_card, get_hotels). Описание начинается с «Пример.».
-- Отзывов у них нет: придумывать их нельзя. Место — только название, правил нет:
-- перевода у этих полей не бывает, а страницу читают на трёх языках.
--
-- Владелец у всех один — «Примеры Tourricon», без аккаунта и без номера. Убрать
-- их с сайта разом: /admin/hotels → «Владельцы» → он → выключить. Удалить:
--   delete from public.hotels where is_sample;
--   delete from public.hotel_hosts where id = '7e570000-0000-4000-8000-000000000001';
--
-- Регион — через battle_regions (код области → регион сайта): регион не связан —
-- объект пропускается. Место из справочника — по названию, если есть. Фото —
-- файлы сайта (public/demo/homes/, источники и лицензии — в CREDITS.md рядом).
-- Объект, который уже есть (по slug), пропускается: повторный запуск ничего не
-- добавляет.
--
-- Раздел закрыт флагом hotels, так что на сайте примеры появятся вместе с ним.

-- Тело — из 20261223040000_cc_hotels.sql: владельца, у которого номера и не было
-- (примеры, удалённый аккаунт), команда может выключить, не придумывая номер.
create or replace function public.staff_save_hotel_host(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _old public.hotel_hosts;
  _new public.hotel_hosts;
  _account text := public._hotel_text(p, 'account');
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'hotels_invalid_data: Нет данных' using errcode = '22023', hint = 'hotels_invalid_data';
  end if;
  if public._hotel_text(p, 'id') is not null then
    select * into _old from public.hotel_hosts s where s.id = public._hotel_uuid(p, 'id') for update;
    if not found then
      raise exception 'hotels_host_not_found: Владелец не найден' using errcode = 'P0002', hint = 'hotels_host_not_found';
    end if;
  end if;

  _new := _old;
  _new.name := coalesce(public._hotel_text(p, 'name'), '');
  if char_length(_new.name) not between 2 and 120 then
    raise exception 'hotels_invalid_name: Укажите название или имя, до 120 символов' using errcode = '22023', hint = 'hotels_invalid_name';
  end if;
  -- Номера не было (примеры, удалённый аккаунт) — выключенным можно оставить без него.
  if _old.id is null or _old.whatsapp is not null or public._hotel_text(p, 'whatsapp') is not null
    or p -> 'is_active' is distinct from 'false'::jsonb then
    _new.whatsapp := public._hotel_whatsapp(p);
  end if;
  _new.region_id := public._hotel_region(p);
  if jsonb_typeof(p -> 'is_active') = 'boolean' then
    _new.is_active := (p ->> 'is_active')::boolean;
  end if;
  _new.is_active := coalesce(_new.is_active, true);
  -- Включили вручную — больше не «выключен из-за блокировки».
  _new.blocked_off := coalesce(_new.blocked_off, false) and not _new.is_active;
  if _account is not null then
    select a.id into _new.user_id
    from public.profiles a join auth.users u on u.id = a.id
    where lower(u.email::text) = lower(_account) or lower(a.username) = lower(ltrim(_account, '@'))
    limit 1;
    -- Заблокированного не привязать заново, но правке прежнего владельца он не мешает.
    if not found or (_new.user_id is distinct from _old.user_id and not public.is_active_user(_new.user_id)) then
      raise exception 'hotels_account_not_found: Аккаунт не найден или заблокирован. Проверьте никнейм или почту'
        using errcode = 'P0002', hint = 'hotels_account_not_found';
    end if;
    if exists (select 1 from public.hotel_hosts s where s.user_id = _new.user_id and s.id is distinct from _old.id) then
      raise exception 'hotels_account_taken: У этого аккаунта уже есть кабинет' using errcode = '23505', hint = 'hotels_account_taken';
    end if;
  elsif p ? 'account' then
    _new.user_id := null;
  end if;

  if _old.id is null then
    insert into public.hotel_hosts (user_id, name, whatsapp, region_id, is_active)
    values (_new.user_id, _new.name, _new.whatsapp, _new.region_id, _new.is_active)
    returning * into _new;
    perform public.log_admin_action('hotels.host.create', 'hotel_host', _new.id, null, to_jsonb(_new));
  else
    update public.hotel_hosts
    set user_id = _new.user_id, name = _new.name, whatsapp = _new.whatsapp, region_id = _new.region_id,
        is_active = _new.is_active, blocked_off = _new.blocked_off, updated_at = now()
    where id = _old.id
    returning * into _new;
    perform public.log_admin_action('hotels.host.update', 'hotel_host', _new.id, to_jsonb(_old), to_jsonb(_new));
  end if;
  return _new.id;
end
$$;
revoke all on function public.staff_save_hotel_host(jsonb) from public, anon;
grant execute on function public.staff_save_hotel_host(jsonb) to authenticated;

-- Тело — из 20261223190000_cc_hotels_guest.sql: место «Каракол» на английской
-- странице — «Karakol», если оно выбрано и в справочнике.
create or replace function public._hotel_card(h public.hotels, _lang text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', h.id,
    'slug', h.slug,
    'kind', h.kind,
    'title', public.shop_text(_lang, h.title, h.title_en, h.title_ky),
    'langs', to_jsonb(public._hotel_langs(h)),
    'region_id', h.region_id,
    'region', public._hotel_region_name(h.region_id, _lang),
    -- Название из справочника сайта — на языке страницы, остальное — как написал владелец.
    'place', coalesce((select coalesce(nullif(l.names ->> _lang, ''), case when _lang = 'en' then nullif(l.name_en, '') end)
      from public.locations l where _lang <> 'ru' and l.id = h.location_id and lower(l.name_ru) = lower(btrim(h.place))), h.place),
    'photo', h.photos[1],
    'amenities', to_jsonb(h.amenities),
    'season_months', to_jsonb(h.season_months),
    'rating_avg', h.rating_avg,
    'rating_count', h.rating_count,
    'is_sample', h.is_sample,
    'price_from', u.price,
    'price_basis', u.price_basis,
    'unit_kinds', (select coalesce(jsonb_agg(distinct x.kind), '[]'::jsonb) from public.hotel_units x
      where x.hotel_id = h.id and x.is_active)
  )
  from (select 1) one
  left join lateral (
    select x.price, x.price_basis from public.hotel_units x
    where x.hotel_id = h.id and x.is_active order by x.price, x.sort_order, x.id limit 1
  ) u on true
$$;
revoke all on function public._hotel_card(public.hotels, text) from public, anon, authenticated;

do $$
declare
  _host uuid := '7e570000-0000-4000-8000-000000000001';
  _added uuid[];
begin
  if not exists (select 1 from public.battle_regions b
    where b.code in ('naryn', 'chui', 'issyk_kul', 'jalal_abad') and b.region_id is not null) then
    return;
  end if;
  insert into public.hotel_hosts (id, name, region_id)
  select _host, 'Примеры Tourricon', (select b.region_id from public.battle_regions b
    where b.region_id is not null and b.code in ('chui', 'issyk_kul', 'naryn', 'jalal_abad') order by b.code limit 1)
  on conflict (id) do nothing;

  with added as (
    insert into public.hotels
      (host_id, slug, kind, title, title_en, title_ky, description, description_en, description_ky,
       region_id, location_id, place, photos, amenities, check_in_time, check_out_time, kids_ok, pets_ok,
       season_months, status, is_active, is_sample, sort_order, submitted_at, reviewed_at, published_at)
    select _host, v.slug, v.kind, v.title, v.title_en, v.title_ky, v.ru, v.en, v.ky,
      b.region_id,
      (select l.id from public.locations l where l.region_id = b.region_id and lower(l.name_ru) like v.location_like
       order by l.created_at, l.id limit 1),
      v.place,
      (select array_agg('/demo/homes/' || f || '.jpg' order by n) from unnest(v.photos) with ordinality as p(f, n)),
      v.amenities, v.check_in::time, v.check_out::time, v.kids, v.pets, v.season,
      'published', true, true, 1000 + v.ord, now(), now(), now()
    from (values
    (1, 'primer-yurty-son-kul', 'yurts', 'naryn', '%сон-к%', 'Сон-Куль',
      'Юрты на берегу Сон-Куля', 'Yurts on the shore of Son-Kul', 'Соң-Көлдүн жээгиндеги боз үйлөр',
      'Пример. Войлочные юрты в двадцати шагах от воды, на высоте 3016 метров. Вокруг — летние пастбища, табуны и звёздное небо без единого фонаря. Хозяйка готовит бешбармак и угощает свежим каймаком, а утром можно проехать верхом вдоль берега.',
      'Sample. Felt yurts twenty steps from the water, at 3,016 metres. Around them — summer pastures, horse herds and a sky full of stars without a single street light. The hostess cooks beshbarmak and serves fresh kaymak, and in the morning you can ride along the shore.',
      'Мисал. Суудан жыйырма кадам алыстыкта, 3016 метр бийиктикте турган кийиз үйлөр. Айланада — жайлоо, жылкы үйүрлөрү жана бир да чырак жок жылдыздуу асман. Үй ээси бешбармак жана жаңы каймак менен сыйлайт, эртең менен жээк бойлоп ат минип чыгууга болот.',
      array['son-kul-1', 'son-kul-2', 'tash-rabat-1'], array['drinking_water', 'parking', 'bonfire', 'horse_ride', 'transfer'],
      '15:00', '11:00', true, false, '{6,7,8,9}'::smallint[]),
    (2, 'primer-otel-bishkek', 'hotel', 'chui', '%бишкек%', 'Бишкек',
      'Отель в центре Бишкека', 'Hotel in the centre of Bishkek', 'Бишкектин борборундагы мейманкана',
      'Пример. Небольшой отель на тихой улице в десяти минутах пешком от площади Ала-Тоо. Завтрак с семи утра, камера хранения для рюкзаков и трансфер из аэропорта «Манас» по заявке. Удобно переночевать до и после похода.',
      'Sample. A small hotel in a quiet street ten minutes'' walk from Ala-Too Square. Breakfast from seven, a luggage room for backpacks and a transfer from Manas airport on request. Handy for the night before and after a trek.',
      'Мисал. Ала-Тоо аянтынан жөө он мүнөттүк тынч көчөдөгү чакан мейманкана. Эртең мененки тамак саат жетиден, рүкзактар үчүн сактоочу жай жана «Манас» аэропортунан тосуп алуу бар. Жөө жүрүшкө чейин жана андан кийин түнөөгө ыңгайлуу.',
      array['bishkek-1', 'bishkek-2'], array['wifi', 'mobile_signal', 'electricity', 'heating', 'hot_shower', 'indoor_toilet', 'drinking_water', 'parking', 'restaurant', 'laundry', 'transfer', 'card_payment'],
      '14:00', '12:00', true, false, '{1,2,3,4,5,6,7,8,9,10,11,12}'),
    (3, 'primer-gostevoy-dom-kochkor', 'guest_house', 'naryn', '%кочкор%', 'Кочкор',
      'Дом мастерицы шырдаков', 'The shyrdak maker''s house', 'Шырдак чеберинин үйү',
      'Пример. Гостевой дом в Кочкоре, где хозяйка уже тридцать лет шьёт шырдаки. Комнаты застелены её коврами, а в мастерской можно свалять свой кусочек войлока. Удобная остановка по дороге на Сон-Куль.',
      'Sample. A guest house in Kochkor where the hostess has been making shyrdaks for thirty years. The rooms are laid with her carpets, and in the workshop you can felt a piece of your own. A handy stop on the way to Son-Kul.',
      'Мисал. Кочкордогу конок үй: үй ээси отуз жылдан бери шырдак шырыйт. Бөлмөлөргө анын шырдактары төшөлгөн, устаканада өзүңүз кийиз басып көрсөңүз болот. Соң-Көлгө баратканда токтоп өтүүгө ыңгайлуу.',
      array['kochkor-1', 'kochkor-2'], array['wifi', 'mobile_signal', 'electricity', 'heating', 'hot_shower', 'indoor_toilet', 'kitchen', 'parking'],
      '13:00', '12:00', true, false, '{1,2,3,4,5,6,7,8,9,10,11,12}'),
    (4, 'primer-hostel-karakol', 'hostel', 'issyk_kul', '%каракол%', 'Каракол',
      'Хостел для походников в Караколе', 'Hikers'' hostel in Karakol', 'Караколдогу жөө жүрүүчүлөрдүн хостели',
      'Пример. Хостел, откуда выходят на Ала-Куль и Алтын-Арашан. Шкафчики с замком, сушилка, общая кухня и стена с картами маршрутов. Лишние вещи можно оставить на время похода.',
      'Sample. A hostel people set off from to Ala-Kul and Altyn-Arashan. Lockers, a drying room, a shared kitchen and a wall of route maps. You can leave what you do not need while you are in the mountains.',
      'Мисал. Ала-Көл менен Алтын-Арашанга ушул хостелден чыгышат. Кулпуланган шкафтар, кургаткыч, жалпы ашкана жана маршрут карталары илинген дубал бар. Ашыкча буюмдарды жөө жүрүш бүткөнчө калтырса болот.',
      array['karakol-hostel-1', 'karakol-hostel-2'], array['wifi', 'mobile_signal', 'electricity', 'heating', 'hot_shower', 'indoor_toilet', 'drinking_water', 'kitchen', 'laundry', 'gear_rental'],
      '14:00', '11:00', true, false, '{1,2,3,4,5,6,7,8,9,10,11,12}'),
    (5, 'primer-baza-otdyha-issyk-kul', 'resort', 'issyk_kul', '%чолпон%', 'Чолпон-Ата',
      'База отдыха у пляжа Иссык-Куля', 'Beach resort on Issyk-Kul', 'Ысык-Көлдүн жээгиндеги эс алуу базасы',
      'Пример. Домики и корпус в саду, до песчаного пляжа — две минуты. Для детей — площадка и мелкий вход в воду, для взрослых — баня и катамараны. Еда — в столовой: завтрак, обед и ужин.',
      'Sample. Cottages and a main building in a garden, two minutes from a sandy beach. For children — a playground and shallow water; for adults — a banya and pedal boats. Meals are in the dining room: breakfast, lunch and dinner.',
      'Мисал. Бактын ичиндеги үйчөлөр жана корпус, кумдуу жээкке — эки мүнөт. Балдарга — аянтча жана тайыз суу, чоңдорго — мончо жана катамарандар. Тамак — ашканада: эртең мененки, түшкү жана кечки.',
      array['issyk-kul-1', 'issyk-kul-2'], array['wifi', 'mobile_signal', 'electricity', 'hot_shower', 'indoor_toilet', 'drinking_water', 'parking', 'restaurant', 'banya', 'bbq', 'playground'],
      '14:00', '12:00', true, false, '{5,6,7,8,9}'),
    (6, 'primer-zimniy-dom-karakol', 'house', 'issyk_kul', '%каракол%', 'Каракол',
      'Зимний дом у Каракольской базы', 'Winter house near the Karakol ski base', 'Каракол лыжа базасынын жанындагы кышкы үй',
      'Пример. Тёплый дом для компании лыжников в пятнадцати минутах от подъёмников Каракольской базы. Баня после катания, сушилка для ботинок и большая кухня, а утром хозяин подвезёт к канатке.',
      'Sample. A warm house for a group of skiers fifteen minutes from the lifts of the Karakol ski base. A banya after the slopes, a boot dryer and a big kitchen, and in the morning the host drives you to the lift.',
      'Мисал. Каракол лыжа базасынын көтөргүчтөрүнөн он беш мүнөттөгү лыжачылар тобу үчүн жылуу үй. Тебүүдөн кийин мончо, бут кийим кургаткыч жана чоң ашкана, эртең менен үй ээси аркан жолго жеткирип коёт.',
      array['karakol-winter-1', 'karakol-winter-2'], array['wifi', 'mobile_signal', 'electricity', 'heating', 'hot_shower', 'indoor_toilet', 'kitchen', 'parking', 'banya', 'transfer'],
      '15:00', '11:00', true, false, '{12,1,2,3}'),
    (7, 'primer-glemping-arslanbob', 'glamping', 'jalal_abad', '%арсланбоб%', 'Арсланбоб',
      'Глэмпинг в ореховом лесу', 'Glamping in the walnut forest', 'Жаңгак токоюндагы глэмпинг',
      'Пример. Деревянные домики на краю самого большого в мире орехового леса. Утром — тропа к Большому водопаду, днём — чай с вареньем из грецких орехов на веранде. Осенью хозяева зовут на сбор орехов.',
      'Sample. Wooden cabins on the edge of the largest walnut forest in the world. In the morning — the trail to the Big Waterfall; in the afternoon — tea with walnut jam on the veranda. In autumn the hosts invite you to the walnut harvest.',
      'Мисал. Дүйнөдөгү эң чоң жаңгак токоюнун четиндеги жыгач үйчөлөр. Эртең менен — Чоң шаркыратмага жол, түштөн кийин — верандада жаңгак кыямы менен чай. Күзүндө үй ээлери жаңгак терүүгө чакырышат.',
      array['arslanbob-1', 'arslanbob-2'], array['mobile_signal', 'electricity', 'hot_shower', 'indoor_toilet', 'drinking_water', 'parking', 'bonfire', 'bbq'],
      '14:00', '12:00', true, true, '{4,5,6,7,8,9,10}'),
    (8, 'primer-kemping-jeti-oguz', 'campsite', 'issyk_kul', '%джети-огуз%', 'Джети-Огуз',
      'Кемпинг в долине Джети-Огуз', 'Campsite in the Jeti-Oguz valley', 'Жети-Өгүз өрөөнүндөгү кемпинг',
      'Пример. Ровные места под свои палатки на поляне у реки, а для тех, кто налегке, — палатки с матрасами и спальниками. Есть туалет, тёплый душ, костровище и дрова. Рядом начинаются тропы к водопаду и на перевалы.',
      'Sample. Level places for your own tent in a meadow by the river, and, for those who travel light, tents with mats and sleeping bags. There is a toilet, a warm shower, a fire pit and firewood. The trails to the waterfall and to the passes start nearby.',
      'Мисал. Дарыянын жээгиндеги талаада өз чатырыңызга тегиз жерлер, ал эми жеңил жүргөндөргө — матрасы жана уктоочу баштыгы бар чатырлар. Даараткана, жылуу душ, от жагуучу жай жана отун бар. Шаркыратмага жана ашууларга жол ушул жерден башталат.',
      array['jeti-oguz-1', 'jeti-oguz-2', 'jeti-oguz-3'], array['drinking_water', 'hot_shower', 'parking', 'bonfire', 'bbq', 'gear_rental'],
      '12:00', '12:00', true, true, '{5,6,7,8,9}')
    ) as v (ord, slug, kind, region_code, location_like, place, title, title_en, title_ky, ru, en, ky,
            photos, amenities, check_in, check_out, kids, pets, season)
    join public.battle_regions b on b.code = v.region_code and b.region_id is not null
    on conflict (slug) do nothing
    returning id
  )
  select array_agg(a.id) into _added from added a;

  -- Места — только у тех, что добавлены сейчас.
  insert into public.hotel_units
    (hotel_id, sort_order, kind, title, title_en, title_ky, quantity, max_guests, price_basis, price, meals, amenities, min_nights)
  select h.id, v.ord, v.kind, v.title, v.title_en, v.title_ky, v.quantity, v.max_guests, v.basis, v.price, v.meals,
    v.amenities, v.min_nights
  from (values
    ('primer-yurty-son-kul', 1, 'yurt', 'Юрта на четверых', 'Yurt for four', 'Төрт кишилик боз үй',
      4, 4, 'person', 1800, 'half_board', array['heating', 'bed_linen', 'view'], 1),
    ('primer-yurty-son-kul', 2, 'bed', 'Место в общей юрте', 'A place in a shared yurt', 'Жалпы боз үйдөгү орун',
      6, 1, 'unit', 1200, 'breakfast', array['heating', 'bed_linen'], 1),
    ('primer-otel-bishkek', 1, 'room', 'Двухместный номер', 'Double room', 'Эки кишилик бөлмө',
      8, 2, 'unit', 3800, 'breakfast', array['private_bathroom', 'hot_shower', 'air_conditioning', 'wifi', 'tv', 'fridge', 'kettle', 'bed_linen', 'towels'], 1),
    ('primer-otel-bishkek', 2, 'room', 'Номер с двумя кроватями', 'Room with two beds', 'Эки керебеттүү бөлмө',
      6, 3, 'unit', 4600, 'breakfast', array['private_bathroom', 'hot_shower', 'air_conditioning', 'wifi', 'tv', 'bed_linen', 'towels', 'extra_bed'], 1),
    ('primer-gostevoy-dom-kochkor', 1, 'room', 'Комната на двоих', 'Room for two', 'Эки кишилик бөлмө',
      3, 2, 'unit', 2400, 'breakfast', array['heating', 'wifi', 'bed_linen', 'towels'], 1),
    ('primer-gostevoy-dom-kochkor', 2, 'room', 'Комната на троих', 'Room for three', 'Үч кишилик бөлмө',
      1, 3, 'unit', 3200, 'breakfast', array['heating', 'wifi', 'bed_linen', 'towels'], 1),
    ('primer-hostel-karakol', 1, 'bed', 'Место в комнате на четверых', 'A bed in a room for four', 'Төрт кишилик бөлмөдөгү орун',
      8, 1, 'unit', 800, 'none', array['heating', 'wifi', 'bed_linen'], 1),
    ('primer-hostel-karakol', 2, 'room', 'Отдельная комната на двоих', 'Private room for two', 'Эки кишилик өзүнчө бөлмө',
      2, 2, 'unit', 2200, 'none', array['heating', 'wifi', 'bed_linen', 'towels'], 1),
    ('primer-baza-otdyha-issyk-kul', 1, 'room', 'Номер в корпусе', 'Room in the main building', 'Корпустагы бөлмө',
      10, 2, 'person', 2600, 'full_board', array['private_bathroom', 'hot_shower', 'balcony', 'bed_linen', 'towels'], 1),
    ('primer-baza-otdyha-issyk-kul', 2, 'house', 'Домик на четверых', 'Cottage for four', 'Төрт кишилик үйчө',
      6, 4, 'unit', 7500, 'breakfast', array['private_bathroom', 'hot_shower', 'fridge', 'kettle', 'bed_linen', 'towels'], 2),
    ('primer-zimniy-dom-karakol', 1, 'house', 'Весь дом: четыре спальни', 'The whole house: four bedrooms', 'Бүт үй: төрт уктоочу бөлмө',
      1, 8, 'unit', 9000, 'none', array['heating', 'hot_shower', 'wifi', 'kitchen', 'fridge', 'kettle', 'bed_linen', 'towels'], 2),
    ('primer-glemping-arslanbob', 1, 'house', 'Домик на двоих', 'Cabin for two', 'Эки кишилик үйчө',
      3, 2, 'unit', 4200, 'breakfast', array['private_bathroom', 'hot_shower', 'electricity', 'kettle', 'bed_linen', 'towels', 'view'], 1),
    ('primer-glemping-arslanbob', 2, 'house', 'Семейный домик', 'Family cabin', 'Үй-бүлөлүк үйчө',
      2, 5, 'unit', 6500, 'breakfast', array['private_bathroom', 'hot_shower', 'electricity', 'kettle', 'bed_linen', 'towels', 'view'], 1),
    ('primer-kemping-jeti-oguz', 1, 'pitch', 'Место под свою палатку', 'A place for your own tent', 'Өз чатырыңызга жер',
      20, 4, 'unit', 400, 'none', array['view'], 1),
    ('primer-kemping-jeti-oguz', 2, 'tent', 'Палатка с матрасами и спальниками', 'Tent with mats and sleeping bags', 'Матрасы жана уктоочу баштыгы бар чатыр',
      6, 2, 'unit', 1300, 'none', array['mats', 'sleeping_bags', 'view'], 1)
  ) as v (slug, ord, kind, title, title_en, title_ky, quantity, max_guests, basis, price, meals, amenities, min_nights)
  join public.hotels h on h.slug = v.slug and h.id = any (_added);
end
$$;

insert into public.cc_migration_marks(name) values ('20261224110000_cc_hotels_samples') on conflict do nothing;
