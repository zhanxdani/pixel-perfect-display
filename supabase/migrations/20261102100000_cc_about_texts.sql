-- ============ about: the seeded texts after the mobile mockup ============
-- docs/about.md. The first migration seeded the page with the old dictionary
-- texts; the page now follows the mockup («Открываем Кыргызстан руками тех,
-- кто здесь живёт», «От базового лагеря к вершине»). Only rows the admin has
-- not edited yet change: each text is replaced where it still equals the seed.
update public.about_settings set
  hero_title_ru = 'Открываем Кыргызстан руками тех, кто здесь живёт',
  hero_title_en = 'Discovering Kyrgyzstan with the people who live here',
  hero_title_ky = 'Кыргызстанды ушул жерде жашагандар менен ачабыз'
where id and hero_title_ru = 'О Tourricon';
update public.about_settings set
  hero_lead_ru = 'Площадка туров от местных гидов. Без посредников и комиссий для первых организаторов.',
  hero_lead_en = 'A marketplace of tours from local guides. No middlemen and no fees for the first organizers.',
  hero_lead_ky = 'Жергиликтүү гиддердин турлар аянтчасы. Биринчи уюштуруучулар үчүн ортомчусуз жана комиссиясыз.'
where id and hero_lead_ru = 'Tourricon — платформа, на которой путешественники находят туры по Кыргызстану от местных гидов и туристических компаний.';
update public.about_settings set
  roadmap_title_ru = 'От базового лагеря к вершине',
  roadmap_title_en = 'From base camp to the summit',
  roadmap_title_ky = 'Базалык лагерден чокуга'
where id and roadmap_title_ru = 'Маршрут';
update public.about_settings set
  roadmap_lead_ru = 'Что уже сделали, что делаем сейчас и куда идём дальше. Пункт с датой — это обещание: мы не удаляем его, даже если планы изменились.',
  roadmap_lead_en = 'What we have done, what we are doing now and where we go next. An item with a date is a promise: we never delete it, even when the plans change.',
  roadmap_lead_ky = 'Эмне жасадык, азыр эмне жасап жатабыз жана андан ары кайда барабыз. Күнү көрсөтүлгөн пункт — убада: пландар өзгөрсө да, биз аны өчүрбөйбүз.'
where id and roadmap_lead_ru = 'Что уже сделано и что впереди. Пункт с датой — это обещание: мы не удаляем его, даже если планы изменились.';
-- The summit line had the label's word in it; the page draws «Вершина» itself.
update public.about_settings set
  summit_ru = 'Туры по всей Центральной Азии напрямую от местных',
  summit_en = 'Tours across Central Asia, straight from locals',
  summit_ky = 'Борбор Азия боюнча турлар түз жергиликтүү адамдардан'
where id and summit_ru = 'Вершина: туры по всей Центральной Азии напрямую от местных';
