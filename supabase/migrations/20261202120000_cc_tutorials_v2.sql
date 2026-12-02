-- Видеоуроки, вторая версия каркаса (docs/tutorials.md, docs/tutorials-videos-plan.md,
-- «Промпт 17»): шестнадцать уроков вместо шести.
--
--   1. Тексты шести уроков первого каркаса (20261102150000_cc_tutorials.sql)
--      приведены к сайту, каким он стал: без «tourricon.app» и выбора роли при
--      регистрации, со строкой поиска и «Фильтрами», датой выезда в заявке,
--      шестью шагами тура, «Моими турами» без заявок. Поле меняется, только
--      если в нём всё ещё текст первого каркаса: то, что поправил админ,
--      остаётся как есть.
--   2. Десять новых уроков — без файлов: на сайте они «Скоро», пока админ не
--      загрузит видео в /admin/tutorials. Якорь, который уже занят (урок завёл
--      сам админ), не трогается.
--   3. Порядок по плану: туристам 1–9, организаторам 10–16. Уроки, которых в
--      плане нет (их добавил админ), идут следом в прежнем порядке.
--
-- Схема не меняется: таблица, права, политики и функции те же. Тексты — те же,
-- что в сценариях записи scripts/tutorials/<slug>.mjs. Файл можно применить
-- повторно: второй раз он ничего не меняет.

-- ---------- 1. тексты первого каркаса ----------
with fresh as (
  select v.id,
    case when v.title_ru is not distinct from o.title_ru then n.title_ru else v.title_ru end as title_ru,
    case when v.title_en is not distinct from o.title_en then n.title_en else v.title_en end as title_en,
    case when v.title_ky is not distinct from o.title_ky then n.title_ky else v.title_ky end as title_ky,
    case when v.description_ru is not distinct from o.description_ru then n.description_ru else v.description_ru end as description_ru,
    case when v.description_en is not distinct from o.description_en then n.description_en else v.description_en end as description_en,
    case when v.description_ky is not distinct from o.description_ky then n.description_ky else v.description_ky end as description_ky
  from public.tutorial_videos v
  -- как было в первом каркасе
  join (values
    ('register',
      'Как зарегистрироваться', 'How to sign up', 'Кантип катталуу керек',
      'Откройте tourricon.app, выберите «Хочу путешествовать» или «Хочу проводить туры», заполните имя, email и пароль и подтвердите почту по ссылке из письма.',
      'Open tourricon.app, choose “I want to travel” or “I run tours”, fill in your name, email and password, then confirm the email with the link we send.',
      'tourricon.app ачып, «Саякаттагым келет» же «Тур өткөргүм келет» дегенди тандаңыз, атыңызды, email жана сырсөздү толтуруп, каттан келген шилтеме аркылуу почтаңызды ырастаңыз.'),
    ('find-tour',
      'Как найти интересный тур', 'How to find a tour', 'Кызыктуу турду кантип табуу керек',
      'Вкладка «Поиск»: ищите по названию или месту, отмечайте регионы на схеме, уточняйте тип тура, длительность, цену и рейтинг, сортируйте результаты.',
      'The “Search” tab: search by name or place, pick regions on the map, narrow down by tour type, duration, price and rating, and sort the results.',
      '«Издөө» өтмөгү: аталышы же жери боюнча издеңиз, схемадан аймактарды белгилеңиз, тур түрүн, узактыгын, баасын жана рейтингин тактаңыз, жыйынтыктарды иреттеңиз.'),
    ('tour-page',
      'Как посмотреть подробности тура', 'How to read a tour page', 'Тур жөнүндө толук маалыматты кантип көрүү керек',
      'Галерея на весь экран, главное о туре — длительность, группа, сложность, старт, — программа по дням, что включено, отзывы и организатор.',
      'The full-screen gallery, the key facts — duration, group size, difficulty, start — the day-by-day programme, what is included, reviews and the organizer.',
      'Толук экрандагы галерея, тур жөнүндө негизгиси — узактыгы, топ, татаалдыгы, башталышы, — күндөр боюнча программа, эмне кирет, пикирлер жана уюштуруучу.'),
    ('send-request',
      'Как отправить заявку организатору', 'How to send a request', 'Уюштуруучуга табышкерди кантип жөнөтүү керек',
      'Нажмите «Оставить заявку», выберите дату и число людей, оставьте телефон и комментарий. Ответ организатора — в течение 48 часов, статус — во вкладке «Поездки».',
      'Tap “Send a request”, choose the date and the number of people, leave your phone and a comment. The organizer answers within 48 hours; the status is in the “Trips” tab.',
      '«Табышкер калтыруу» баскычын басып, күндү жана адам санын тандаңыз, телефонуңузду жана комментарий калтырыңыз. Уюштуруучунун жообу — 48 сааттын ичинде, абалы — «Сапарлар» өтмөгүндө.'),
    ('add-tour',
      'Как организатору добавить тур', 'How to add a tour', 'Уюштуруучу турду кантип кошот',
      'Перейдите в режим организатора и нажмите «Создать тур»: основное, фото, формат и логистика, программа по дням. После отправки на модерацию тур появится в каталоге.',
      'Switch to organizer mode and tap “Create a tour”: the basics, photos, format and logistics, the day-by-day programme. After moderation the tour appears in the catalogue.',
      'Уюштуруучу режимине өтүп, «Тур түзүү» баскычын басыңыз: негизгиси, сүрөттөр, формат жана логистика, күндөр боюнча программа. Модерациядан кийин тур каталогдо пайда болот.'),
    ('manage-tours',
      'Как редактировать туры и управлять заявками', 'How to manage tours and requests', 'Турларды кантип түзөтүү жана табышкерлерди башкаруу керек',
      '«Мои туры»: статусы и редактирование. Вкладка «Заявки»: откройте заявку, примите или отклоните её — турист сразу увидит статус, а связаться с ним можно в WhatsApp в один тап.',
      '“My tours”: statuses and editing. The “Requests” tab: open a request, accept or decline it — the traveller sees the status at once, and WhatsApp is one tap away.',
      '«Менин турларым»: абалдары жана түзөтүү. «Табышкерлер» өтмөгү: табышкерди ачып, кабыл алыңыз же четке кагыңыз — саякатчы абалын дароо көрөт, ал эми WhatsApp аркылуу бир басуу менен байланышса болот.')
  ) as o (slug, title_ru, title_en, title_ky, description_ru, description_en, description_ky) on o.slug = v.slug
  -- как стало
  join (values
    ('register',
      'Как зарегистрироваться и войти', 'How to sign up and sign in', 'Кантип катталуу жана кирүү керек',
      'Создайте аккаунт по почте или в один тап через Telegram или Google. После регистрации по почте подтвердите адрес по ссылке из письма и войдите. Затем в «Профиле» заполните «Расскажите о себе»: фото, имя, фамилию и никнейм — без них нельзя оставить заявку.',
      'Create an account with your email, or in one tap with Telegram or Google. After signing up with an email, confirm the address with the link we send and sign in. Then fill in “Tell us about yourself” in “Profile”: a photo, first name, last name and nickname — you need them to send a request.',
      'Аккаунтту email аркылуу же Telegram же Google менен бир басуу аркылуу түзүңүз. Email менен катталгандан кийин каттагы шилтеме аркылуу даректи ырастап, кириңиз. Андан соң «Профилден» «Өзүңүз жөнүндө айтып бериңиз» бөлүгүн толтуруңуз: сүрөт, ат, фамилия жана никнейм — аларсыз өтүнмө калтырууга болбойт.'),
    ('find-tour',
      'Как найти интересный тур', 'How to find a tour', 'Кызыктуу турду кантип табуу керек',
      'На главной в строке «Куда поедем?» напишите место или название тура. В каталоге выберите тип тура, в «Фильтрах» — область, длительность, цену и рейтинг, в «Сортировке» — например, «Сначала дешевле». «Схема регионов» покажет туры по областям. Вошедшим на телефоне каталог открывает вкладка «Поиск».',
      'On the home page, type a place or a tour name into “Where to?”. In the catalogue, choose a tour type; in “Filters” — a region, the duration, the price and the rating; in “Sort by” — for example, “Price: low to high”. “Region map” shows tours by region. Signed in on a phone, you open the catalogue with the “Explore” tab.',
      'Башкы беттеги «Кайда барабыз?» сабына жердин же турдун аталышын жазыңыз. Каталогдон турдун түрүн, «Чыпкалардан» — аймакты, узактыгын, баасын жана рейтингин, «Иреттөөдөн» — мисалы, «Арзандан кымбатка» дегенди тандаңыз. «Аймактар схемасы» турларды облустар боюнча көрсөтөт. Телефондон кирген колдонуучуларга каталогду «Издөө» өтмөгү ачат.'),
    ('tour-page',
      'Как посмотреть подробности тура', 'How to read a tour page', 'Тур жөнүндө толук маалыматты кантип көрүү керек',
      'Галерея на весь экран, главное о туре — длительность, группа, сложность, старт, — программа по дням, что включено, отзывы и организатор. Внизу — цена за человека, ближайшие выезды со свободными местами и кнопки «Оставить заявку» и «Написать в WhatsApp».',
      'The full-screen gallery, the key facts — duration, group size, difficulty, start — the day-by-day itinerary, what is included, reviews and the organizer. At the bottom: the price per person, upcoming departures with free seats, and the “Send a request” and “Message on WhatsApp” buttons.',
      'Толук экрандагы галерея, тур жөнүндө негизгиси — узактыгы, топ, татаалдыгы, башталышы, — күндөр боюнча программа, эмне кирет, пикирлер жана уюштуруучу. Ылдыйда — бир кишинин баасы, бош орундары бар жакынкы чыгуулар жана «Өтүнмө калтыруу» менен «WhatsApp аркылуу жазуу» баскычтары.'),
    ('send-request',
      'Как отправить заявку организатору', 'How to send a request', 'Уюштуруучуга өтүнмөнү кантип жөнөтүү керек',
      'Нажмите «Оставить заявку»: контакты подставятся из профиля. Выберите дату выезда из списка — видно, сколько мест осталось — или «Другая дата», укажите число людей и комментарий. Организатор ответит в течение 48 часов; статус — во вкладке «Поездки», в «Моих заявках». Если мест нет, нажмите «Сообщить, если освободится».',
      'Tap “Send a request”: your contacts come from your profile. Choose a departure date from the list — you can see how many seats are left — or “Another date”, set the number of people and add a comment. The organizer replies within 48 hours; the status is in the “Trips” tab, under “My requests”. If a departure is full, tap “Tell me if a seat frees up”.',
      '«Өтүнмө калтыруу» баскычын басыңыз: байланыш маалыматтары профилден алынат. Тизмеден чыгуу күнүн тандаңыз — канча орун калганы көрүнүп турат — же «Башка күн», кишилердин санын жана комментарийди жазыңыз. Уюштуруучу 48 сааттын ичинде жооп берет; абалы — «Сапарлар» өтмөгүндөгү «Менин өтүнмөлөрүм» бөлүмүндө. Орун жок болсо, «Орун бошосо, кабарлагыла» баскычын басыңыз.'),
    ('add-tour',
      'Как организатору добавить тур', 'How to add a tour', 'Уюштуруучу турду кантип кошот',
      'Во вкладке «Туры» нажмите «Создать тур» и начните с шаблона — часть полей заполнится сама. Шесть шагов: «Старт», «Основное», «Фото», «Цена и группа», «Программа», «Связь»; тур сохраняется сам. В конце нажмите «Опубликовать»: после проверки тур появится в каталоге. Чтобы опубликовать тур, подключите Telegram — туда придут решение модератора и заявки.',
      'In the “Tours” tab start a new tour and begin with a template — part of the fields fills in by itself. There are six steps: “Start”, “Basics”, “Photos”, “Price and group”, “Program”, “Contact”; the tour saves itself. At the end tap “Publish”: after a check the tour appears in the catalogue. To publish a tour, connect Telegram — the moderator''s decision and the requests come there.',
      '«Турлар» өтмөгүнөн жаңы тур түзүп, шаблондон баштаңыз — талаалардын бир бөлүгү өзү толтурулат. Алты кадам: «Баштоо», «Негизгиси», «Сүрөттөр», «Баасы жана топ», «Программа», «Байланыш»; тур өзү сакталат. Аягында «Жарыялоо» баскычын басыңыз: текшерүүдөн кийин тур каталогдо пайда болот. Турду жарыялоо үчүн Telegram''ды туташтырыңыз — модератордун чечими жана өтүнмөлөр ошол жакка келет.'),
    ('manage-tours',
      'Мои туры: изменить, скрыть, удалить', 'My tours: edit, hide, delete', 'Менин турларым: өзгөртүү, жашыруу, өчүрүү',
      'Во вкладке «Туры» — все ваши туры и их статус. «Редактировать» открывает форму тура; изменения опубликованного тура снова проходят проверку. «Скрыть» убирает тур из каталога на время, «Показать» возвращает. «Копировать» делает черновик похожего тура. Удалённый тур лежит в блоке «Удалённые» 14 дней — его можно восстановить. Как отвечать на заявки — в отдельном уроке.',
      'The “Tours” tab lists all your tours and their status. «Редактировать» (edit) opens the tour''s form; changes to a published tour are checked again. «Скрыть» (hide) takes a tour out of the catalogue for a while, «Показать» (show) brings it back. «Копировать» (copy) makes a draft of a similar tour. A deleted tour stays under «Удалённые» (deleted) for 14 days — you can restore it. Answering requests is a separate lesson.',
      '«Турлар» өтмөгүндө — бардык турларыңыз жана алардын абалы. «Редактировать» (өзгөртүү) турдун формасын ачат; жарыяланган турдун өзгөртүүлөрү кайра текшерилет. «Скрыть» (жашыруу) турду каталогдон убактылуу алып салат, «Показать» (көрсөтүү) кайтарат. «Копировать» (көчүрүү) окшош турдун каралама нускасын түзөт. Өчүрүлгөн тур «Удалённые» (өчүрүлгөндөр) бөлүгүндө 14 күн сакталат — аны калыбына келтирсе болот. Өтүнмөлөргө жооп берүү — өзүнчө сабакта.')
  ) as n (slug, title_ru, title_en, title_ky, description_ru, description_en, description_ky) on n.slug = v.slug
)
update public.tutorial_videos v set
  title_ru = f.title_ru, title_en = f.title_en, title_ky = f.title_ky,
  description_ru = f.description_ru, description_en = f.description_en, description_ky = f.description_ky,
  updated_at = now()
from fresh f
where v.id = f.id
  and (v.title_ru, v.title_en, v.title_ky, v.description_ru, v.description_en, v.description_ky)
    is distinct from (f.title_ru, f.title_en, f.title_ky, f.description_ru, f.description_en, f.description_ky);

-- ---------- 2. новые уроки ----------
insert into public.tutorial_videos (slug, audience, sort_order, title_ru, title_en, title_ky, description_ru, description_en, description_ky) values
  ('my-bookings', 'tourist', 5,
    'Мои заявки и переписка с организатором', 'My requests and messages with the organizer', 'Менин өтүнмөлөрүм жана уюштуруучу менен кат алышуу',
    'Во вкладке «Поездки» — «Мои заявки» со статусами: «Ожидает подтверждения», «Подтверждена». После подтверждения видны контакты организатора. «Написать организатору» открывает чат по заявке: ответ придёт туда и в Telegram. Платите организатору только после подтверждения и никому не сообщайте коды из SMS и данные карты. Если планы поменялись — «Отменить заявку».',
    'The “Trips” tab holds “My requests” with their statuses: “Awaiting confirmation”, “Confirmed”. Once a request is confirmed you see the organizer''s contacts. “Message the operator” opens the chat of the request: the answer comes there and to Telegram. Pay the organizer only after confirmation, and never share SMS codes or card details. If your plans change, tap “Cancel request”.',
    '«Сапарлар» өтмөгүндө — абалдары менен «Менин өтүнмөлөрүм»: «Ырастоону күтүүдө», «Ырасталды». Ырасталгандан кийин уюштуруучунун байланыштары көрүнөт. «Уюштуруучуга жазуу» өтүнмө боюнча чатты ачат: жооп ошол жерге жана Telegram''га келет. Уюштуруучуга ырасталгандан кийин гана төлөңүз, SMS коддорун жана картанын маалыматтарын эч кимге бербеңиз. Пландар өзгөрсө — «Өтүнмөнү жокко чыгаруу».'),
  ('telegram', 'tourist', 6,
    'Как получать уведомления в Telegram', 'How to get notifications in Telegram', 'Telegram''дан билдирмелерди кантип алуу керек',
    'Откройте «Профиль» → «Настройки» → «Telegram-бот» и нажмите «Подключить бота»: откроется Telegram, нажмите там «Start». После этого ответы организаторов и новости о заявках приходят в Telegram; переключатели рядом выбирают, о чём сообщать. Организаторам бот подключается так же — им приходят новые заявки с кнопками.',
    'Open “Profile” → “Settings” → “Telegram bot” and tap “Connect the bot”: Telegram opens, press “Start” there. After that, the organizers'' answers and news about your requests come to Telegram; the switches next to it choose what to notify you about. Organizers connect the bot the same way — they get new requests with buttons.',
    '«Профиль» → «Жөндөөлөр» → «Telegram-бот» бөлүмүн ачып, «Ботту туташтыруу» баскычын басыңыз: Telegram ачылат, ал жерден «Start» баскычын басыңыз. Андан кийин уюштуруучулардын жооптору жана өтүнмөлөр боюнча жаңылыктар Telegram''га келет; жанындагы которгучтар эмне жөнүндө кабарлоону тандайт. Уюштуруучулар ботту ушундай эле туташтырат — аларга жаңы өтүнмөлөр баскычтары менен келет.'),
  ('leave-review', 'tourist', 7,
    'Как оставить отзыв после тура', 'How to leave a review after a tour', 'Турдан кийин пикирди кантип калтыруу керек',
    'Когда организатор отметит, что тур состоялся, в «Профиле» появится «Оцените поездку», а тур — в «Завершённых турах». Нажмите «Оставить отзыв», поставьте оценку и напишите пару слов. Отзыв сразу виден на странице тура и помогает другим выбрать поездку.',
    'Once the organizer marks the tour as completed, “Rate your trip” appears in “Profile” and the tour moves to “Past tours”. Tap “Write a review”, give a rating and write a few words. The review shows on the tour page at once and helps others choose a trip.',
    'Уюштуруучу тур өткөнүн белгилегенден кийин «Профилде» «Сапарга баа бериңиз» пайда болот, тур «Өткөн турларга» өтөт. «Пикир калтыруу» баскычын басып, баа коюп, бир-эки сөз жазыңыз. Пикир дароо турдун бетинде көрүнөт жана башкаларга сапар тандоого жардам берет.'),
  ('trip-with-friends', 'tourist', 8,
    'Как поехать в тур с друзьями', 'How to go on a tour with friends', 'Турга достор менен кантип баруу керек',
    'На странице тура нажмите «Поехать с друзьями», выберите дату и соберите поездку. Позовите друзей из списка или отправьте им ссылку — друг нажимает «Я в деле». Когда все собрались, нажмите «Отправить заявку организатору»: он получит одну заявку на всю компанию. Друзей на Tourricon находят по никнейму в «Профиле» → «Друзья».',
    'On a tour page tap “Go with friends”, choose a date and gather the trip. Invite friends from your list or send them the link — a friend taps “I''m in”. When everyone is in, tap “Send the request to the tour operator”: they get one request for the whole group. You find friends on Tourricon by nickname in “Profile” → “Friends”.',
    'Турдун бетинде «Достор менен баруу» баскычын басып, күндү тандап, сапарды чогултуңуз. Досторду тизмеден чакырыңыз же аларга шилтеме жөнөтүңүз — дос «Мен барам» баскычын басат. Баары чогулганда «Уюштуруучуга өтүнмө жөнөтүү» баскычын басыңыз: ал бүт топко бир өтүнмө алат. Tourricon''до досторду «Профиль» → «Достор» бөлүмүнөн никнейм боюнча табышат.'),
  ('language-currency', 'tourist', 9,
    'Язык сайта и валюта цен', 'Site language and price currency', 'Сайттын тили жана баалардын валютасы',
    'Нажмите на глобус в шапке сайта: в блоке «Язык» выберите русский, английский или кыргызский, в блоке «Валюта» — в чём показывать цены. Цены в валюте примерные, по курсу Нацбанка КР; оплата — в сомах.',
    'Tap the globe in the header: under “Language” choose Russian, English or Kyrgyz, and under “Currency” choose what prices are shown in. Prices in a currency are approximate, at the National Bank of the Kyrgyz Republic''s rate; you pay in som.',
    'Сайттын башындагы глобусту басыңыз: «Тил» бөлүгүнөн орус, англис же кыргыз тилин, «Валюта» бөлүгүнөн баалар кайсы валютада көрсөтүлөрүн тандаңыз. Валютадагы баалар болжолдуу, КР Улуттук банкынын курсу боюнча; төлөм — сом менен.'),
  ('become-organizer', 'organizer', 10,
    'Как стать организатором', 'How to become a tour operator', 'Кантип уюштуруучу болуу керек',
    'Размещать туры на Tourricon бесплатно. Нажмите «Разместить тур бесплатно» и заполните «Расскажите о себе»: обязательны название или имя, регион и телефон, остальное можно добавить позже. После «Создать профиль» внизу появятся вкладки организатора: «Сводка», «Туры», «Заявки», «Отзывы». Аккаунт один, режимов два: «Путешественник» и «Организатор» переключаются в «Профиле».',
    'Listing tours on Tourricon is free. Tap “List a tour for free” and fill in “Tell us about yourself”: a name, a region and a phone are required, the rest can be added later. After “Create profile” the tour operator''s tabs appear at the bottom: “Overview”, “Tours”, “Requests”, “Reviews”. One account has two modes: you switch between “Traveller” and “Tour operator” in “Profile”.',
    'Tourricon''го турларды жайгаштыруу акысыз. «Турду акысыз жайгаштыруу» баскычын басып, «Өзүңүз жөнүндө айтып бериңиз» формасын толтуруңуз: аталышы же аты, аймак жана телефон милдеттүү, калганын кийин кошсо болот. «Профиль түзүү» баскычынан кийин ылдыйда уюштуруучунун өтмөктөрү пайда болот: «Жалпы», «Турлар», «Өтүнмөлөр», «Пикирлер». Аккаунт бирөө, режим экөө: «Саякатчы» жана «Уюштуруучу» «Профилден» которулат.'),
  ('moderation', 'organizer', 12,
    'Модерация: если тур отклонили', 'Moderation: if a tour is rejected', 'Модерация: тур четке кагылса',
    'Каждый тур перед публикацией проверяет команда Tourricon: в «Турах» видно статус — «На модерации», «Опубликован» или «Отклонён». Если тур отклонён, причина написана прямо на карточке. Нажмите «Исправить»: форма покажет, что поправить, и переведёт к нужному разделу. Затем снова нажмите «Опубликовать» — решение придёт в Telegram.',
    'The Tourricon team checks every tour before it is published: “Tours” shows the status — under review, published or rejected. If a tour is rejected, the reason is right on its card. Tap «Исправить» (“Fix”): the form shows what to fix and takes you to the right section. Then tap “Publish” again — the decision comes to Telegram.',
    'Ар бир турду жарыялоонун алдында Tourricon командасы текшерет: «Турлар» бөлүмүндө абалы көрүнөт — текшерүүдө, жарыяланды же четке кагылды. Тур четке кагылса, себеби карточканын өзүндө жазылган. «Исправить» («Оңдоо») баскычын басыңыз: форма эмнени оңдоо керектигин көрсөтүп, керектүү бөлүмгө өткөрөт. Андан соң кайра «Жарыялоо» баскычын басыңыз — чечим Telegram''га келет.'),
  ('departures', 'organizer', 13,
    'Выезды: даты и места', 'Departures: dates and seats', 'Чыгуулар: күндөр жана орундар',
    'У группового тура в «Турах» откройте «Выезды» и добавьте даты — по одной или сразу «Каждую неделю» — и число мест. Туристы выбирают выезд и видят, сколько мест осталось. В «Ближайших выездах» видно, сколько мест занято, сколько новых заявок и кто ждёт место. Число мест можно изменить, запись на выезд — закрыть, а заявки на другие даты — выключить.',
    'For a group tour, open «Выезды» (departures) in “Tours” and add the dates — one at a time or every week at once — and the number of seats. Travellers choose a departure and see how many seats are left. The list of upcoming departures shows how many seats are taken, how many new requests there are and who is waiting for a seat. You can change the number of seats, close the booking for a departure, and turn off requests for other dates.',
    'Топтук турдун «Турлар» бөлүмүнөн «Выезды» (чыгуулар) барагын ачып, күндөрдү — бирден же дароо ар жума сайын — жана орундардын санын кошуңуз. Саякатчылар чыгууну тандап, канча орун калганын көрүшөт. Жакынкы чыгуулардын тизмесинде канча орун ээленгени, канча жаңы өтүнмө бар экени жана ким орун күтүп жатканы көрүнөт. Орундардын санын өзгөртүүгө, чыгууга жазылууну жабууга жана башка күндөргө өтүнмөлөрдү өчүрүүгө болот.'),
  ('organizer-requests', 'organizer', 15,
    'Как отвечать на заявки', 'How to answer requests', 'Өтүнмөлөргө кантип жооп берүү керек',
    'Новые заявки — во вкладке «Заявки», со значком. Откройте заявку: дата, число людей, комментарий и контакты туриста; можно написать ему в WhatsApp или в чат по заявке. «Принять» — турист сразу увидит, что заявка подтверждена; «Отклонить» — с причиной. Друзья могут прислать одну заявку на всю компанию. Если подключён Telegram, заявки приходят туда с кнопками «Подтвердить» и «Отклонить», а через 12 часов без ответа — напоминание.',
    'New requests are in the “Requests” tab, with a badge. Open a request: the date, the number of people, the comment and the traveller''s contacts; you can message them on WhatsApp or in the chat of the request. «Принять» (accept) — the traveller sees at once that the request is confirmed; «Отклонить» (reject) — with a reason. Friends can send one request for the whole group. With Telegram connected, requests come there with buttons to confirm or reject, and a reminder after 12 hours without an answer.',
    'Жаңы өтүнмөлөр — «Өтүнмөлөр» өтмөгүндө, белгиси менен. Өтүнмөнү ачыңыз: күнү, кишилердин саны, комментарий жана саякатчынын байланыштары; ага WhatsApp''тан же өтүнмө боюнча чаттан жазса болот. «Принять» (кабыл алуу) — саякатчы өтүнмө ырасталганын дароо көрөт; «Отклонить» (четке кагуу) — себеби менен. Достор бүт топко бир өтүнмө жөнөтө алышат. Telegram туташтырылса, өтүнмөлөр ошол жакка ырастоо жана четке кагуу баскычтары менен келет, 12 саат жооп болбосо — эскертме.'),
  ('organizer-profile', 'organizer', 16,
    'Профиль организатора и отзывы', 'The tour operator''s profile and reviews', 'Уюштуруучунун профили жана пикирлер',
    'В «Профиле» → «Мой бизнес» → «Профиль организатора» — логотип, описание, контакты и переключатель кнопки «Написать в WhatsApp». «Посмотреть публичный профиль» открывает вашу страницу, как её видят туристы: туры, отзывы и «Поделиться». Во вкладке «Отзывы» на отзыв можно ответить — ответ виден всем, ответить можно один раз. Вопрос или идея — «Сообщения» → «Команда Tourricon».',
    '“Profile” → your business → the tour operator''s profile holds the logo, the description, the contacts and the switch of the “Message on WhatsApp” button. From there you open your public page as travellers see it: tours, reviews and “Share”. In the “Reviews” tab you can answer a review — everyone sees the answer, and you can answer once. A question or an idea — write to the Tourricon team in the messages.',
    '«Профиль» → бизнесиңиз → уюштуруучунун профилинде — логотип, сүрөттөмө, байланыштар жана «WhatsApp аркылуу жазуу» баскычынын которгучу. Ошол жерден коомдук баракчаңызды саякатчылар көргөндөй ачасыз: турлар, пикирлер жана «Бөлүшүү». «Пикирлер» өтмөгүндө пикирге жооп берсе болот — жоопту баары көрөт, бир гана жолу жооп берүүгө болот. Суроо же идея болсо — билдирүүлөрдөн Tourricon командасына жазыңыз.')
on conflict (slug) do nothing;

-- ---------- 3. порядок ----------
-- Сначала уроки не из плана — за шестнадцатый, в прежнем порядке; потом план.
with plan (slug, n) as (values
  ('register', 1), ('find-tour', 2), ('tour-page', 3), ('send-request', 4),
  ('my-bookings', 5), ('telegram', 6), ('leave-review', 7), ('trip-with-friends', 8),
  ('language-currency', 9), ('become-organizer', 10), ('add-tour', 11), ('moderation', 12),
  ('departures', 13), ('manage-tours', 14), ('organizer-requests', 15), ('organizer-profile', 16)
), extra as (
  select v.id, 16 + row_number() over (order by v.sort_order, v.created_at, v.id) as n
  from public.tutorial_videos v
  where v.slug not in (select slug from plan)
), place as (
  select v.id, p.n from public.tutorial_videos v join plan p on p.slug = v.slug
  union all
  select id, n from extra
)
update public.tutorial_videos v set sort_order = place.n
from place
where v.id = place.id and v.sort_order is distinct from place.n;

insert into public.cc_migration_marks(name) values ('20261202120000_cc_tutorials_v2') on conflict do nothing;
