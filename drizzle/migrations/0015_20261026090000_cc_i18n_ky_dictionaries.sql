-- Kyrgyz names for regions, locations and categories (docs/i18n.md,
-- «Справочники»): names.ky, which the read functions already use for
-- p_lang = 'ky' (i18n_ref_name) and the site uses for its filters.
--
-- As with the English names (0002_cc_i18n_dictionaries), rows are found by
-- their Russian name, compared loosely (i18n_norm); a row that is not in the
-- database is skipped, other keys of `names` are kept. Safe to run again
-- after adding places in the admin panel:
--   select public.i18n_apply_reference_dictionary_ky();
-- Data only: no tables, policies or existing functions change.

create or replace function public.i18n_apply_reference_dictionary_ky()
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
  with dict (ru, ky) as (
    values
      (array['Бишкек', 'г. Бишкек', 'город Бишкек'], 'Бишкек'),
      (array['Ош', 'г. Ош', 'город Ош'], 'Ош'),
      (array['Чуйская область', 'Чуйская', 'Чуй', 'Чуйская долина'], 'Чүй облусу'),
      (array['Иссык-Кульская область', 'Иссык-Кульская', 'Иссык-Куль'], 'Ысык-Көл облусу'),
      (array['Нарынская область', 'Нарынская', 'Нарын'], 'Нарын облусу'),
      (array['Таласская область', 'Таласская', 'Талас'], 'Талас облусу'),
      (array['Джалал-Абадская область', 'Джалал-Абадская', 'Жалал-Абадская область', 'Джалал-Абад'],
        'Жалал-Абад облусу'),
      (array['Ошская область', 'Ошская'], 'Ош облусу'),
      (array['Баткенская область', 'Баткенская', 'Баткен'], 'Баткен облусу')
  )
  update public.regions r
  set names = coalesce(r.names, '{}'::jsonb) || jsonb_build_object('ky', d.ky)
  from dict d
  where public.i18n_norm(r.name_ru) in (select public.i18n_norm(x) from unnest(d.ru) x);
  get diagnostics _n = row_count;
  _r := _r || jsonb_build_object('regions', _n);

  -- locations
  with dict (ru, ky) as (
    values
      (array['Бишкек', 'г. Бишкек'], 'Бишкек'),
      (array['Ош', 'г. Ош'], 'Ош'),
      (array['Иссык-Куль', 'озеро Иссык-Куль', 'оз. Иссык-Куль'], 'Ысык-Көл'),
      (array['Сон-Куль', 'озеро Сон-Куль', 'Сонкуль', 'Сон Куль'], 'Соң-Көл'),
      (array['Ала-Арча', 'ущелье Ала-Арча', 'нацпарк Ала-Арча', 'Ала-Арча национальный парк'], 'Ала-Арча'),
      (array['Каракол'], 'Каракол'),
      (array['Джети-Огуз', 'Жети-Огуз', 'ущелье Джети-Огуз'], 'Жети-Өгүз'),
      (array['Алтын-Арашан', 'Алтын Арашан'], 'Алтын-Арашан'),
      (array['Каньон Сказка', 'Сказка', 'каньон «Сказка»'], '«Жомок» капчыгайы'),
      (array['Кель-Суу', 'Кол-Суу', 'озеро Кель-Суу'], 'Көл-Суу'),
      (array['Сары-Челек', 'озеро Сары-Челек'], 'Сары-Челек'),
      (array['Башня Бурана', 'Бурана'], 'Бурана мунарасы'),
      (array['Таш-Рабат', 'Таш Рабат'], 'Таш-Рабат'),
      (array['Арсланбоб', 'Арстанбап'], 'Арстанбап'),
      (array['Чон-Кемин', 'Чон Кемин', 'ущелье Чон-Кемин'], 'Чоң-Кемин'),
      (array['Сулайман-Тоо', 'Сулейман-Тоо', 'Сулайман Тоо', 'гора Сулайман-Тоо'], 'Сулайман-Тоо'),
      (array['Кочкор', 'Кочкорка'], 'Кочкор'),
      (array['Боконбаево', 'Боконбаев'], 'Бөкөнбаев'),
      (array['Хан-Тенгри', 'Хан Тенгри', 'пик Хан-Тенгри'], 'Хан-Теңири')
  )
  update public.locations l
  set names = coalesce(l.names, '{}'::jsonb) || jsonb_build_object('ky', d.ky)
  from dict d
  where public.i18n_norm(l.name_ru) in (select public.i18n_norm(x) from unnest(d.ru) x);
  get diagnostics _n = row_count;
  _r := _r || jsonb_build_object('locations', _n);

  -- categories
  with dict (ru, ky) as (
    values
      (array['Экскурсии', 'Экскурсия', 'Городские экскурсии'], 'Экскурсиялар'),
      (array['Горные туры', 'Горы', 'Горный туризм'], 'Тоо турлары'),
      (array['Походы', 'Пешие походы', 'Поход', 'Треккинг', 'Хайкинг'], 'Жөө жүрүштөр'),
      (array['Конные туры', 'Конные прогулки', 'Конный туризм', 'Верховая езда'], 'Атчан турлар'),
      (array['Автотуры', 'Автопутешествия', 'Авто туры', 'Автомобильные туры', 'Роуд-трипы'], 'Автотурлар'),
      (array['Джип-туры', 'Джип туры', 'Джипинг', 'Внедорожные туры'], 'Джип-турлар'),
      (array['Озёра', 'Озера', 'Озеро'], 'Көлдөр'),
      (array['Природа', 'Природные туры'], 'Жаратылыш'),
      (array['Культурный туризм', 'Культура', 'Культурные туры', 'Этнотуры', 'Этно'], 'Маданий туризм'),
      (array['Исторические места', 'История', 'Исторические туры', 'Достопримечательности'], 'Тарыхый жерлер'),
      (array['Гастротуры', 'Гастрономические туры', 'Гастрономия', 'Еда', 'Кулинарные туры'], 'Гастротурлар'),
      (array['Приключения', 'Активный отдых', 'Экстрим', 'Активные туры'], 'Активдүү эс алуу'),
      (array['Семейные туры', 'Для семьи', 'Семейный отдых', 'С детьми'], 'Үй-бүлөлүк турлар'),
      (array['Кочевая жизнь', 'Кочевой образ жизни', 'Кочевники'], 'Көчмөн турмушу')
  )
  update public.categories c
  set names = coalesce(c.names, '{}'::jsonb) || jsonb_build_object('ky', d.ky)
  from dict d
  where public.i18n_norm(c.name_ru) in (select public.i18n_norm(x) from unnest(d.ru) x);
  get diagnostics _n = row_count;
  _r := _r || jsonb_build_object('categories', _n);

  return _r;
end
$$;
revoke all on function public.i18n_apply_reference_dictionary_ky() from public, anon, authenticated;

select public.i18n_apply_reference_dictionary_ky();
