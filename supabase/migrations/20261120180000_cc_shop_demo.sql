-- ============ shop: sample shops ============
-- docs/shop.md, «Пробные магазины». Three made-up shops with twenty things, so
-- «Всё для туристов» does not open empty before real shops come. Their slugs
-- start with demo-: the site marks such a shop and its things «Пример», takes
-- no requests for them and keeps their pages out of search (isSampleShop in
-- src/lib/shop.ts). Every description starts with «Пример магазина» or
-- «Пример товара». The shops have no phone, no WhatsApp and no account; the
-- photos and logos are files of the site itself (public/demo/shop/, the
-- sources and licences of the photos are in public/demo/shop/CREDITS.md).
--
-- They stand after the real shops and things (sort_order from 1000). Switch a
-- sample shop off in /admin/shop, or remove them all in the SQL editor:
--   delete from public.shop_requests where seller_id in (select id from public.shop_sellers where slug like 'demo-%');
--   delete from public.shop_items where seller_id in (select id from public.shop_sellers where slug like 'demo-%');
--   delete from public.shop_sellers where slug like 'demo-%';
-- Data only; a shop or a thing that already exists is skipped, so running this
-- again adds nothing.

insert into public.shop_sellers
  (slug, name, kind, city, hours, logo_url, description_ru, description_en, description_ky, is_active, sort_order)
select v.slug, v.name, v.kind, v.city, v.hours, '/demo/shop/logo-' || substring(v.slug from 6) || '.svg',
  v.ru, v.en, v.ky, true, 1000 + v.ord
from (values
  (1, 'demo-jailoo', 'Джайлоо', 'rental', 'Бишкек', 'Ежедневно 9:00–19:00',
    'Пример магазина. Прокат снаряжения для походов: палатки, спальники, рюкзаки, ботинки и горелки.',
    'Sample shop. Hiking gear for rent: tents, sleeping bags, backpacks, boots and stoves.',
    'Дүкөндүн үлгүсү. Жөө жүрүш үчүн жабдуулардын ижарасы: чатырлар, уктоочу баштыктар, рюкзактар, бут кийим жана горелкалар.'),
  (2, 'demo-ak-shyrdak', 'Ак-Шырдак', 'shop', 'Каракол', 'Пн–Сб 10:00–18:00',
    'Пример магазина. Одежда и мелочи в дорогу, а ещё войлочные сувениры ручной работы.',
    'Sample shop. Clothing and travel essentials, plus handmade felt souvenirs.',
    'Дүкөндүн үлгүсү. Жолго керектүү кийим жана буюмдар, ошондой эле кол менен жасалган кийиз сувенирлер.'),
  (3, 'demo-muz-too', 'Муз-Тоо', 'both', 'Ош', 'Ежедневно 10:00–20:00',
    'Пример магазина. Снаряжение для снега и льда: кошки, ледорубы, гамаши и фонари — напрокат и в продажу.',
    'Sample shop. Gear for snow and ice: crampons, ice axes, gaiters and headlamps, for rent and for sale.',
    'Дүкөндүн үлгүсү. Кар жана муз үчүн жабдуулар: кошкалар, муз балталар, гамаштар жана чырактар — ижарага жана сатыкка.')
) as v(ord, slug, name, kind, city, hours, ru, en, ky)
on conflict (slug) do nothing;

insert into public.shop_items
  (seller_id, category_id, slug, title_ru, title_en, title_ky, description_ru, description_en, description_ky,
   photos, rent_price_day, rent_deposit, rent_min_days, sale_price, sizes, quantity, pack_items, match_words,
   is_active, sort_order, status)
select s.id, c.id, v.slug, v.title_ru, v.title_en, v.title_ky, v.ru, v.en, v.ky,
  (select array_agg('/demo/shop/' || f || '.jpg' order by n) from unnest(v.photos) with ordinality as p(f, n)),
  v.rent, v.deposit, v.min_days, v.sale, v.sizes, v.quantity, v.pack, v.words,
  true, 1000 + v.ord, 'published'
from (values
  -- ---------- «Джайлоо»: прокат, Бишкек ----------
  (1, 'demo-jailoo', 'tents', 'palatka-2',
    'Палатка двухместная', 'Two-person tent', 'Эки кишилик чатыр',
    'Пример товара. Двухслойная палатка на двоих с тамбуром для рюкзаков. Весит около 3 кг, ставится за 10 минут.',
    'Sample item. A double-wall tent for two with a vestibule for backpacks. About 3 kg, pitched in 10 minutes.',
    'Буюмдун үлгүсү. Рюкзактар үчүн тамбуру бар эки кабаттуу эки кишилик чатыр. Салмагы 3 кг чамасында, 10 мүнөттө тигилет.',
    array['tent-2']::text[], 400, 5000, 2, null::integer, '{}'::text[], 6, '{}'::text[],
    array['палатка', 'tent', 'чатыр']::text[]),
  (2, 'demo-jailoo', 'tents', 'palatka-3',
    'Палатка трёхместная', 'Three-person tent', 'Үч кишилик чатыр',
    'Пример товара. Просторная палатка на троих для кемпинга и походов выходного дня.',
    'Sample item. A roomy tent for three, for camping and weekend hikes.',
    'Буюмдун үлгүсү. Кемпинг жана дем алыш күндөрүндөгү жүрүштөр үчүн үч кишилик кенен чатыр.',
    array['tent-3', 'tent-camp']::text[], 550, 7000, 2, null::integer, '{}'::text[], 4, '{}'::text[],
    array['палатка', 'tent', 'чатыр']::text[]),
  (3, 'demo-jailoo', 'sleeping', 'spalnik',
    'Спальник до −5 °C', 'Sleeping bag, down to −5 °C', 'Уктоочу баштык, −5 °C чейин',
    'Пример товара. Синтетический спальник-кокон с компрессионным мешком. Комфорт до 0 °C, предел −5 °C.',
    'Sample item. A synthetic mummy sleeping bag with a compression sack. Comfort down to 0 °C, limit −5 °C.',
    'Буюмдун үлгүсү. Кысуучу кабы бар синтетикалык уктоочу баштык. Ыңгайлуу температура 0 °C чейин, чеги −5 °C.',
    array['sleeping-bag']::text[], 250, 3000, 1, null::integer, '{}'::text[], 10, array['sleeping']::text[],
    array['спальник', 'спальный мешок', 'sleeping bag', 'уктоочу баштык']::text[]),
  (4, 'demo-jailoo', 'sleeping', 'kovrik',
    'Туристический коврик', 'Sleeping mat', 'Туристтик килемче',
    'Пример товара. Пенный коврик 180 × 60 см: лёгкий, не боится камней и влаги.',
    'Sample item. A foam mat, 180 × 60 cm: light, and not afraid of stones or damp.',
    'Буюмдун үлгүсү. Көбүк килемче, 180 × 60 см: жеңил, таштан жана нымдан коркпойт.',
    array['mat']::text[], 80, 500, 1, 900, '{}'::text[], 15, '{}'::text[],
    array['коврик', 'каремат', 'пенка', 'sleeping mat', 'килемче']::text[]),
  (5, 'demo-jailoo', 'backpacks', 'ryukzak-50',
    'Рюкзак 50 л', 'Backpack, 50 L', 'Рюкзак, 50 л',
    'Пример товара. Походный рюкзак на 50 литров с поясным ремнём и накидкой от дождя.',
    'Sample item. A 50-litre hiking backpack with a hip belt and a rain cover.',
    'Буюмдун үлгүсү. Бел куру жана жамгырдан коргоочу жабуусу бар 50 литрлик жүрүш рюкзагы.',
    array['backpack-50']::text[], 300, 4000, 1, null::integer, '{}'::text[], 8,
    array['backpack']::text[], array['рюкзак', 'backpack']::text[]),
  (6, 'demo-jailoo', 'footwear', 'botinki',
    'Треккинговые ботинки', 'Trekking boots', 'Треккинг бут кийими',
    'Пример товара. Кожаные ботинки с высоким голенищем и жёсткой подошвой. Примеряйте с походным носком.',
    'Sample item. Leather boots with a high ankle and a stiff sole. Try them on with a hiking sock.',
    'Буюмдун үлгүсү. Кончу бийик, таманы катуу булгаары бут кийим. Жүрүш байпагы менен кийип көрүңүз.',
    array['boots', 'boots-2']::text[], 350, 4000, 1, null::integer,
    array['38', '39', '40', '41', '42', '43', '44', '45']::text[], null::integer, array['boots']::text[],
    array['ботинки', 'треккинговые ботинки', 'обувь', 'boots', 'бут кийим']::text[]),
  (7, 'demo-jailoo', 'poles', 'palki',
    'Треккинговые палки, пара', 'Trekking poles, pair', 'Треккинг таяктары, жуп',
    'Пример товара. Телескопические палки из алюминия: от 65 до 135 см, с кольцами для снега.',
    'Sample item. Telescopic aluminium poles: 65 to 135 cm, with snow baskets.',
    'Буюмдун үлгүсү. Алюминийден жасалган телескоптук таяктар: 65тен 135 смге чейин, кар шакекчелери менен.',
    array['poles', 'poles-2']::text[], 150, 1500, 1, null::integer, '{}'::text[], 12, '{}'::text[],
    array['палки', 'треккинговые палки', 'trekking poles', 'таяк']::text[]),
  (8, 'demo-jailoo', 'cooking', 'gorelka',
    'Газовая горелка', 'Gas stove', 'Газ горелкасы',
    'Пример товара. Компактная горелка под резьбовой баллон. Газ продаётся отдельно.',
    'Sample item. A compact stove for a threaded gas canister. Gas is sold separately.',
    'Буюмдун үлгүсү. Бурама баллонго ылайыкталган чакан горелка. Газ өзүнчө сатылат.',
    array['stove', 'stove-2']::text[], 150, 1500, 1, null::integer, '{}'::text[], 7, '{}'::text[],
    array['горелка', 'газовая горелка', 'stove', 'горелка газовая']::text[]),

  -- ---------- «Ак-Шырдак»: магазин, Каракол ----------
  (9, 'demo-ak-shyrdak', 'clothing', 'kurtka-dozhdevik',
    'Куртка-дождевик', 'Rain jacket', 'Жамгырдан коргоочу куртка',
    'Пример товара. Лёгкая мембранная куртка с капюшоном: защищает от дождя и ветра, убирается в карман рюкзака.',
    'Sample item. A light membrane jacket with a hood: keeps out rain and wind and packs into a backpack pocket.',
    'Буюмдун үлгүсү. Капюшону бар жеңил мембраналуу куртка: жамгырдан жана шамалдан коргойт, рюкзактын чөнтөгүнө батат.',
    array['rain-jacket']::text[], null::integer, null::integer, 1, 4500,
    array['S', 'M', 'L', 'XL']::text[], null::integer, array['rain']::text[],
    array['дождевик', 'куртка', 'rain jacket', 'куртка от дождя']::text[]),
  (10, 'demo-ak-shyrdak', 'cooking', 'termos',
    'Термос 1 л', 'Thermos, 1 L', 'Термос, 1 л',
    'Пример товара. Термос на литр с крышкой-кружкой: держит чай горячим до 12 часов.',
    'Sample item. A one-litre thermos with a cup lid: keeps tea hot for up to 12 hours.',
    'Буюмдун үлгүсү. Капкагы чыны болгон бир литрлик термос: чайды 12 саатка чейин ысык кармайт.',
    array['thermos']::text[], null::integer, null::integer, 1, 1900, '{}'::text[], 20, '{}'::text[],
    array['термос', 'thermos']::text[]),
  (11, 'demo-ak-shyrdak', 'first-aid', 'aptechka',
    'Походная аптечка', 'First-aid kit', 'Жол аптечкасы',
    'Пример товара. Сумка с бинтами, пластырями, антисептиком и ножницами. Свои лекарства добавьте сами.',
    'Sample item. A bag with bandages, plasters, antiseptic and scissors. Add your own medicines.',
    'Буюмдун үлгүсү. Бинт, пластырь, антисептик жана кайчы салынган баштык. Өз дарыларыңызды өзүңүз кошуңуз.',
    array['first-aid']::text[], null::integer, null::integer, 1, 950, '{}'::text[], 25,
    array['plasters']::text[], array['аптечка', 'пластырь', 'first aid', 'first-aid kit']::text[]),
  (12, 'demo-ak-shyrdak', 'cooking', 'kotelok',
    'Походный котелок', 'Camping mess tin', 'Жол казанчасы',
    'Пример товара. Алюминиевый котелок с крышкой и ручкой: каша на двоих или чай на компанию.',
    'Sample item. An aluminium mess tin with a lid and a handle: porridge for two or tea for the whole group.',
    'Буюмдун үлгүсү. Капкагы жана туткасы бар алюминий казанча: эки кишиге ботко же топко чай.',
    array['mess-tin']::text[], null::integer, null::integer, 1, 1400, '{}'::text[], 9, '{}'::text[],
    array['котелок', 'посуда', 'кружка', 'mess tin', 'казан']::text[]),
  (13, 'demo-ak-shyrdak', 'souvenirs', 'tapochki',
    'Войлочные тапочки', 'Felt slippers', 'Кийиз тапочка',
    'Пример товара. Тёплые тапочки из овечьей шерсти ручной работы.',
    'Sample item. Warm handmade slippers of sheep wool.',
    'Буюмдун үлгүсү. Кой жүнүнөн кол менен жасалган жылуу тапочка.',
    array['slippers']::text[], null::integer, null::integer, 1, 900,
    array['36–37', '38–39', '40–41', '42–43']::text[], null::integer, '{}'::text[],
    array['тапочки', 'войлок', 'сувенир', 'felt', 'кийиз']::text[]),
  (14, 'demo-ak-shyrdak', 'souvenirs', 'shyrdak',
    'Шырдак, войлочный ковёр', 'Shyrdak felt rug', 'Шырдак',
    'Пример товара. Ковёр из войлока с традиционным орнаментом, 150 × 80 см. Каждый сшит вручную.',
    'Sample item. A felt rug with a traditional pattern, 150 × 80 cm. Each one is sewn by hand.',
    'Буюмдун үлгүсү. Салттуу оюм-чийими бар кийиз килем, 150 × 80 см. Ар бири кол менен шырылган.',
    array['shyrdak']::text[], null::integer, null::integer, 1, 7500, '{}'::text[], 3, '{}'::text[],
    array['шырдак', 'ковёр', 'сувенир', 'shyrdak', 'кийиз']::text[]),
  (15, 'demo-ak-shyrdak', 'clothing', 'varezhki',
    'Вязаные варежки', 'Knitted mittens', 'Токулган мээлей',
    'Пример товара. Шерстяные варежки с узором: для вечеров на джайлоо и зимних прогулок.',
    'Sample item. Patterned wool mittens for evenings on the summer pastures and winter walks.',
    'Буюмдун үлгүсү. Оюму бар жүн мээлей: жайлоодогу кечтер жана кышкы сейилдер үчүн.',
    array['mittens']::text[], null::integer, null::integer, 1, 650,
    array['S–M', 'L–XL']::text[], 14, '{}'::text[],
    array['варежки', 'перчатки', 'mittens', 'мээлей']::text[]),
  (16, 'demo-ak-shyrdak', 'backpacks', 'ryukzak-30',
    'Рюкзак 30 л', 'Daypack, 30 L', 'Рюкзак, 30 л',
    'Пример товара. Рюкзак на день: 30 литров, карман для бутылки и отделение под дождевик.',
    'Sample item. A daypack: 30 litres, a bottle pocket and a compartment for a rain jacket.',
    'Буюмдун үлгүсү. Бир күндүк рюкзак: 30 литр, бөтөлкө үчүн чөнтөк жана жамгыр кийими үчүн бөлүм.',
    array['backpack-30']::text[], null::integer, null::integer, 1, 4900, '{}'::text[], 5,
    array['backpack']::text[], array['рюкзак', 'backpack', 'daypack']::text[]),

  -- ---------- «Муз-Тоо»: прокат и продажа, Ош ----------
  (17, 'demo-muz-too', 'winter', 'koshki',
    'Кошки альпинистские', 'Crampons', 'Альпинисттик кошкалар',
    'Пример товара. Стальные кошки с 12 зубьями под жёсткие ботинки. Подгоняются по размеру без инструментов.',
    'Sample item. Steel 12-point crampons for stiff boots. Adjusted to size without tools.',
    'Буюмдун үлгүсү. Катуу бут кийимге ылайыкталган 12 тиштүү болот кошкалар. Өлчөмү аспапсыз туураланат.',
    array['crampons', 'crampons-2']::text[], 300, 4000, 1, 7800,
    array['36–41', '42–47']::text[], 6, '{}'::text[],
    array['кошки', 'crampons', 'кошкалар']::text[]),
  (18, 'demo-muz-too', 'winter', 'ledorub',
    'Ледоруб', 'Ice axe', 'Муз балта',
    'Пример товара. Классический ледоруб 65 см с темляком: для снежных склонов и ледников.',
    'Sample item. A classic 65 cm ice axe with a leash, for snow slopes and glaciers.',
    'Буюмдун үлгүсү. Боосу бар 65 смлик классикалык муз балта: карлуу капталдар жана мөңгүлөр үчүн.',
    array['ice-axe']::text[], 250, 4000, 1, null::integer, '{}'::text[], 5, '{}'::text[],
    array['ледоруб', 'ice axe', 'муз балта']::text[]),
  (19, 'demo-muz-too', 'winter', 'gamashi',
    'Гамаши', 'Gaiters', 'Гамаштар',
    'Пример товара. Высокие гамаши закрывают ботинки от снега, грязи и мелких камней.',
    'Sample item. High gaiters keep snow, mud and small stones out of your boots.',
    'Буюмдун үлгүсү. Бийик гамаштар бут кийимди кардан, баткактан жана майда таштардан коргойт.',
    array['gaiters']::text[], 100, 1000, 1, 2200, array['M', 'L']::text[], 10, '{}'::text[],
    array['гамаши', 'бахилы', 'gaiters']::text[]),
  (20, 'demo-muz-too', 'electronics', 'fonar',
    'Налобный фонарь', 'Headlamp', 'Чекеге тагылуучу чырак',
    'Пример товара. Светодиодный фонарь на резинке: три режима яркости, работает от трёх батареек ААА.',
    'Sample item. An LED headlamp on an elastic band: three brightness levels, runs on three AAA batteries.',
    'Буюмдун үлгүсү. Резина боосу бар диоддук чырак: жарыктыктын үч режими, үч ААА батарейкасы менен иштейт.',
    array['headlamp']::text[], 100, 1000, 1, 1800, '{}'::text[], 12, array['torch']::text[],
    array['фонарь', 'фонарик', 'налобный фонарь', 'headlamp', 'torch']::text[])
) as v(ord, seller, category, slug, title_ru, title_en, title_ky, ru, en, ky,
       photos, rent, deposit, min_days, sale, sizes, quantity, pack, words)
join public.shop_sellers s on s.slug = v.seller
join public.shop_categories c on c.slug = v.category
on conflict (seller_id, slug) do nothing;
