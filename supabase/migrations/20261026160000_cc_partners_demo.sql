-- ============ partners: sample partners ============
-- docs/partners.md, «Пробные партнёры». Six made-up partners, so the row
-- under the home hero and the partner pages can be seen before real ones
-- are added. Their logos are files of the site itself
-- (public/demo/partners/*.svg), the website is the reserved example.com, and
-- every description starts with «Пример партнёра». Slugs start with demo-:
-- remove them in the admin panel, or all at once in the SQL editor:
--   delete from public.partners where slug like 'demo-%';
-- Data only; a slug that already exists is skipped, so running it again adds nothing.

insert into public.partners
  (slug, name, logo_url, description_ru, description_en, description_ky, website_url, is_active, sort_order)
select v.slug, v.name, '/demo/partners/' || substring(v.slug from 6) || '.svg',
  v.ru, v.en, v.ky, 'https://example.com', true,
  coalesce((select max(p.sort_order) from public.partners p), 0) + v.ord
from (values
  (1, 'demo-tian-shan-trek', 'Tian Shan Trek',
    'Пример партнёра. Пешие походы и треккинг по Тянь-Шаню с местными гидами.',
    'Sample partner. Hikes and treks in the Tian Shan with local guides.',
    'Өнөктөштүн үлгүсү. Жергиликтүү гиддер менен Теңир-Тоодо жөө жүрүштөр жана треккинг.'),
  (2, 'demo-nomad-yurt-stay', 'Nomad Yurt Stay',
    'Пример партнёра. Ночёвки в юртах на джайлоо у Сон-Куля и в Кочкоре.',
    'Sample partner. Yurt stays on the summer pastures of Son-Kul and Kochkor.',
    'Өнөктөштүн үлгүсү. Соң-Көл жана Кочкор жайлоолорунда боз үйдө түнөө.'),
  (3, 'demo-issyk-kul-sailing', 'Issyk-Kul Sailing',
    'Пример партнёра. Прогулки под парусом и закаты на Иссык-Куле.',
    'Sample partner. Sailing trips and sunsets on Issyk-Kul.',
    'Өнөктөштүн үлгүсү. Ысык-Көлдө парус менен сейилдөө жана күн батышы.'),
  (4, 'demo-ak-suu-horse-riding', 'Ak-Suu Horse Riding',
    'Пример партнёра. Конные маршруты по ущельям Ак-Суу и Алтын-Арашан.',
    'Sample partner. Horse-riding routes through the Ak-Suu and Altyn-Arashan gorges.',
    'Өнөктөштүн үлгүсү. Ак-Суу жана Алтын-Арашан капчыгайлары боюнча атчан маршруттар.'),
  (5, 'demo-bishkek-city-guides', 'Bishkek City Guides',
    'Пример партнёра. Пешеходные экскурсии по Бишкеку и гастротуры.',
    'Sample partner. Walking tours of Bishkek and food tours.',
    'Өнөктөштүн үлгүсү. Бишкек боюнча жөө экскурсиялар жана гастротурлар.'),
  (6, 'demo-ala-archa-alpine-club', 'Ala-Archa Alpine Club',
    'Пример партнёра. Школа альпинизма и восхождения в Ала-Арче.',
    'Sample partner. A climbing school and ascents in Ala-Archa.',
    'Өнөктөштүн үлгүсү. Ала-Арчада альпинизм мектеби жана чокуларга чыгуу.')
) as v(ord, slug, name, ru, en, ky)
on conflict (slug) do nothing;
