-- English names and search synonyms for regions, locations and categories
-- (docs/i18n.md, «Справочники»).
--
-- Reference data is edited in the admin panel and its ids differ between
-- databases, so rows are found by their Russian name, compared loosely:
-- case, ё/е, spaces, hyphens and punctuation do not matter. A row that is not
-- in the database is skipped. name_en gets the standard spelling; synonyms
-- (other spellings, English words people search with) are added to the ones
-- already there (i18n_apply_reference_dictionary, run here and safe to run
-- again). admin_i18n_reference_check() lists what still lacks a proper
-- English name.

create or replace function public.i18n_norm(_text text)
returns text
language sql
immutable
set search_path = public
as $$
  select regexp_replace(replace(lower(coalesce(_text, '')), 'ё', 'е'), '[^а-яa-z0-9әөүң]', '', 'g')
$$;

-- Adds _extra to _list: trimmed, without empties and duplicates (any case).
create or replace function public.i18n_merge_synonyms(_list text[], _extra text[])
returns text[]
language sql
immutable
set search_path = public
as $$
  select coalesce(array_agg(s order by first_pos), '{}')
  from (
    select min(btrim(x)) as s, min(pos) as first_pos
    from unnest(coalesce(_list, '{}') || coalesce(_extra, '{}')) with ordinality as u(x, pos)
    where nullif(btrim(x), '') is not null
    group by lower(btrim(x))
  ) d
$$;

-- Sets the standard English names and adds synonyms. Returns how many rows
-- of each table matched. Run again after adding places in the admin panel:
--   select public.i18n_apply_reference_dictionary();
create or replace function public.i18n_apply_reference_dictionary()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _r jsonb := '{}'::jsonb;
  _n integer;
begin
  -- regions
  with dict (ru, en, synonyms) as (
    values
      (array['Бишкек', 'г. Бишкек', 'город Бишкек'], 'Bishkek', array['Frunze']),
      (array['Ош', 'г. Ош', 'город Ош'], 'Osh', array['Osh city']),
      (array['Чуйская область', 'Чуйская', 'Чуй', 'Чуйская долина'], 'Chuy Region',
        array['Chuy', 'Chui', 'Chuy Valley', 'Chui Region']),
      (array['Иссык-Кульская область', 'Иссык-Кульская', 'Иссык-Куль'], 'Issyk-Kul Region',
        array['Issyk-Kul', 'Issyk Kul', 'Issykkul', 'Ysyk-Kol', 'Issyk-Kol']),
      (array['Нарынская область', 'Нарынская', 'Нарын'], 'Naryn Region', array['Naryn']),
      (array['Таласская область', 'Таласская', 'Талас'], 'Talas Region', array['Talas']),
      (array['Джалал-Абадская область', 'Джалал-Абадская', 'Жалал-Абадская область', 'Джалал-Абад'],
        'Jalal-Abad Region', array['Jalal-Abad', 'Jalalabad', 'Djalal-Abad', 'Zhalal-Abad']),
      (array['Ошская область', 'Ошская'], 'Osh Region', array['Osh']),
      (array['Баткенская область', 'Баткенская', 'Баткен'], 'Batken Region', array['Batken'])
  )
  update public.regions r
  set name_en = d.en,
      synonyms = public.i18n_merge_synonyms(r.synonyms, d.synonyms)
  from dict d
  where public.i18n_norm(r.name_ru) in (select public.i18n_norm(x) from unnest(d.ru) x);
  get diagnostics _n = row_count;
  _r := _r || jsonb_build_object('regions', _n);

  -- locations
  with dict (ru, en, synonyms) as (
    values
      (array['Бишкек', 'г. Бишкек'], 'Bishkek', array['Frunze']),
      (array['Ош', 'г. Ош'], 'Osh', array['Osh city']),
      (array['Иссык-Куль', 'озеро Иссык-Куль', 'оз. Иссык-Куль'], 'Issyk-Kul',
        array['Issyk Kul', 'Issykkul', 'Lake Issyk-Kul', 'Ysyk-Kol', 'Issyk-Kol']),
      (array['Сон-Куль', 'озеро Сон-Куль', 'Сонкуль', 'Сон Куль'], 'Son-Kul',
        array['Son Kul', 'Sonkul', 'Song-Kol', 'Song Kol', 'Song-Kul', 'Lake Son-Kul']),
      (array['Ала-Арча', 'ущелье Ала-Арча', 'нацпарк Ала-Арча', 'Ала-Арча национальный парк'], 'Ala-Archa',
        array['Ala Archa', 'Alaarcha', 'Ala-Archa National Park', 'Ala Archa gorge']),
      (array['Каракол'], 'Karakol', array['Przhevalsk']),
      (array['Джети-Огуз', 'Жети-Огуз', 'ущелье Джети-Огуз'], 'Jeti-Oguz',
        array['Jety-Oguz', 'Djety-Oguz', 'Jeti Oguz', 'Seven Bulls']),
      (array['Алтын-Арашан', 'Алтын Арашан'], 'Altyn-Arashan', array['Altyn Arashan', 'Arashan']),
      (array['Каньон Сказка', 'Сказка', 'каньон «Сказка»'], 'Skazka Canyon',
        array['Skazka', 'Fairy Tale Canyon', 'Fairytale Canyon']),
      (array['Кель-Суу', 'Кол-Суу', 'озеро Кель-Суу'], 'Kel-Suu', array['Kel Suu', 'Kol-Suu', 'Kol Suu', 'Lake Kel-Suu']),
      (array['Сары-Челек', 'озеро Сары-Челек'], 'Sary-Chelek', array['Sary Chelek', 'Lake Sary-Chelek']),
      (array['Башня Бурана', 'Бурана'], 'Burana Tower', array['Burana', 'Burana minaret']),
      (array['Таш-Рабат', 'Таш Рабат'], 'Tash Rabat', array['Tash-Rabat', 'Tashrabat', 'caravanserai']),
      (array['Арсланбоб', 'Арстанбап'], 'Arslanbob', array['Arstanbap', 'walnut forest']),
      (array['Чон-Кемин', 'Чон Кемин', 'ущелье Чон-Кемин'], 'Chon-Kemin', array['Chon Kemin', 'Chonkemin']),
      (array['Сулайман-Тоо', 'Сулейман-Тоо', 'Сулайман Тоо', 'гора Сулайман-Тоо'], 'Sulaiman-Too',
        array['Sulaiman Too', 'Sulayman-Too', 'Suleiman-Too', 'Sulaiman Mountain', 'Solomon''s Throne']),
      (array['Кочкор', 'Кочкорка'], 'Kochkor', array['Kochkorka']),
      (array['Боконбаево', 'Боконбаев'], 'Bokonbaevo', array['Bokonbayevo']),
      (array['Хан-Тенгри', 'Хан Тенгри', 'пик Хан-Тенгри'], 'Khan Tengri', array['Khan-Tengri', 'Khan Tengri peak'])
  )
  update public.locations l
  set name_en = d.en,
      synonyms = public.i18n_merge_synonyms(l.synonyms, d.synonyms)
  from dict d
  where public.i18n_norm(l.name_ru) in (select public.i18n_norm(x) from unnest(d.ru) x);
  get diagnostics _n = row_count;
  _r := _r || jsonb_build_object('locations', _n);

  -- categories
  with dict (ru, en, synonyms) as (
    values
      (array['Экскурсии', 'Экскурсия', 'Городские экскурсии'], 'Excursions',
        array['excursion', 'sightseeing', 'city tour', 'guided tour']),
      (array['Горные туры', 'Горы', 'Горный туризм'], 'Mountain tours', array['mountains', 'mountain']),
      (array['Походы', 'Пешие походы', 'Поход', 'Треккинг', 'Хайкинг'], 'Hiking',
        array['hike', 'hikes', 'trekking', 'trek', 'walking']),
      (array['Конные туры', 'Конные прогулки', 'Конный туризм', 'Верховая езда'], 'Horse riding',
        array['horse', 'horses', 'horseback', 'horse riding tours', 'riding']),
      (array['Автотуры', 'Автопутешествия', 'Авто туры', 'Автомобильные туры', 'Роуд-трипы'], 'Road trips',
        array['road trip', 'car tour', 'by car', 'driving']),
      (array['Джип-туры', 'Джип туры', 'Джипинг', 'Внедорожные туры'], 'Jeep tours',
        array['jeep', '4x4', 'off-road', 'offroad']),
      (array['Озёра', 'Озера', 'Озеро'], 'Lakes', array['lake']),
      (array['Природа', 'Природные туры'], 'Nature', array['nature', 'wildlife', 'national park']),
      (array['Культурный туризм', 'Культура', 'Культурные туры', 'Этнотуры', 'Этно'], 'Cultural tourism',
        array['culture', 'cultural', 'traditions', 'nomadic culture', 'ethno']),
      (array['Исторические места', 'История', 'Исторические туры', 'Достопримечательности'], 'Historical sites',
        array['history', 'historical', 'heritage', 'monuments', 'sights']),
      (array['Гастротуры', 'Гастрономические туры', 'Гастрономия', 'Еда', 'Кулинарные туры'], 'Food tours',
        array['food', 'cuisine', 'gastronomy', 'culinary', 'food tour']),
      (array['Приключения', 'Активный отдых', 'Экстрим', 'Активные туры'], 'Adventure',
        array['adventure', 'active', 'extreme', 'outdoor']),
      (array['Семейные туры', 'Для семьи', 'Семейный отдых', 'С детьми'], 'Family tours',
        array['family', 'kids', 'children', 'family-friendly'])
  )
  update public.categories c
  set name_en = d.en,
      synonyms = public.i18n_merge_synonyms(c.synonyms, d.synonyms)
  from dict d
  where public.i18n_norm(c.name_ru) in (select public.i18n_norm(x) from unnest(d.ru) x);
  get diagnostics _n = row_count;
  _r := _r || jsonb_build_object('categories', _n);

  return _r;
end
$$;
revoke all on function public.i18n_apply_reference_dictionary() from public, anon, authenticated;

select public.i18n_apply_reference_dictionary();

-- ============ check ============
-- Reference rows without a proper English name: empty, the same as the
-- Russian one, or with Cyrillic letters. Admins only.
create or replace function public.admin_i18n_reference_check()
returns table (kind text, id uuid, name_ru text, name_en text, problem text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return query
  with refs as (
    select 'region' as kind, r.id, r.name_ru, r.name_en from public.regions r
    union all
    select 'location', l.id, l.name_ru, l.name_en from public.locations l
    union all
    select 'category', c.id, c.name_ru, c.name_en from public.categories c
  )
  select x.kind, x.id, x.name_ru, x.name_en,
    case
      when nullif(btrim(x.name_en), '') is null then 'empty'
      when x.name_en ~ '[А-Яа-яЁё]' then 'cyrillic'
      else 'same_as_russian'
    end
  from refs x
  where nullif(btrim(x.name_en), '') is null
     or x.name_en ~ '[А-Яа-яЁё]'
     or lower(btrim(x.name_en)) = lower(btrim(x.name_ru))
  order by x.kind, x.name_ru;
end
$$;
revoke all on function public.admin_i18n_reference_check() from public, anon;
grant execute on function public.admin_i18n_reference_check() to authenticated;
