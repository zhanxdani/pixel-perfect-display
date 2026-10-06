-- English versions of the demo tours (supabase/seed/demo_tours.sql) and their
-- days: source 'auto', is_demo, so purge_demo_data() removes them with the
-- rest of the demo content. Reviews are not translated.
--
-- Demo tours are found by slug (or by their Russian title, if the slug was
-- changed) and only when marked is_demo; days by number. A translation the
-- organizer wrote is never overwritten. Safe to run again:
--   select public.i18n_seed_demo_translations();

create or replace function public.i18n_seed_demo_translations()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _d record;
  _tour uuid;
  _n integer := 0;
  _i integer;
begin
  for _d in
    select * from (values
      ('demo-son-kul-horse-trek', 'Конный тур к озеру Сон-Куль',
       'Horse trek to Son-Kul Lake',
       'Three days in the saddle, nights in yurts and a sky full of stars above a high mountain lake.',
       'A route for anyone who wants to see the real Kyrgyzstan: summer pastures, herds of horses and the nomadic way of life. No riding experience is needed — an instructor will teach you on the spot.',
       array['Transfer from Bishkek', 'Horses and riding gear', 'Accommodation in a yurt', 'Three meals a day'],
       array['Personal expenses', 'Travel insurance'],
       array['Warm clothes', 'Comfortable shoes', 'Sunscreen'],
       array['Leave Bishkek and drive through Kochkor to a yurt camp for the night.',
             'Ride along the lakeshore, with lunch at a shepherds'' camp.',
             'Watch the sunrise over Son-Kul, then head back to Bishkek.']),
      ('demo-skazka-canyon', 'Каньон Сказка и южный берег Иссык-Куля',
       'Skazka Canyon and the south shore of Issyk-Kul',
       'Red rock formations, a swim in Issyk-Kul and lunch with a view of the mountains.',
       'A day trip along the south shore: Skazka (Fairy Tale) Canyon with its whimsical red rocks, a stop at the beach and a tasting of local honey.',
       array['Transfer', 'Guide', 'Lunch'],
       array['Canyon entrance fee'],
       array['Swimwear', 'Sun hat'],
       array['Skazka Canyon, the beach and lunch on the lakeshore.']),
      ('demo-ala-archa-hike', 'Поход в ущелье Ала-Арча',
       'Day hike in Ala-Archa Gorge',
       'A one-day trek to a waterfall in the national park just outside Bishkek.',
       'A moderate trail through pine forest to the Ak-Sai waterfall. Good for beginners with a basic level of fitness.',
       array['Transfer from Bishkek', 'Guide', 'National park entrance ticket'],
       array['Meals'],
       array['Hiking boots', 'Water', 'Snacks'],
       array['Hike up to the Ak-Sai waterfall and back down.']),
      ('demo-private-bishkek-tour', 'Индивидуальная экскурсия по Бишкеку',
       'Private tour of Bishkek with a local guide',
       'The capital''s highlights in half a day, with a local guide.',
       'Ala-Too Square, Osh Bazaar, the city''s parks and Soviet architecture. We tailor the route to your interests.',
       array['Guide', 'Transport around the city'],
       array['Lunch', 'Souvenirs'],
       array['Comfortable shoes'],
       array['The city center, Osh Bazaar and parks.'])
    ) as d(slug, ru_title, title, short_d, descr, inc, not_inc, bring, days)
  loop
    for _tour in
      select t.id from public.tours t
      where t.is_demo and (t.slug = _d.slug or t.title = _d.ru_title)
    loop
      insert into public.tour_translations as tt (
        tour_id, lang, title, short_description, description, included, not_included, what_to_bring,
        source, is_demo
      ) values (
        _tour, 'en', _d.title, _d.short_d, _d.descr, _d.inc, _d.not_inc, _d.bring, 'auto', true
      )
      on conflict (tour_id, lang) do update set
        title = excluded.title,
        short_description = excluded.short_description,
        description = excluded.description,
        included = excluded.included,
        not_included = excluded.not_included,
        what_to_bring = excluded.what_to_bring,
        source = 'auto'
      where tt.is_demo;

      for _i in 1 .. coalesce(array_length(_d.days, 1), 0) loop
        insert into public.tour_day_translations as dt (tour_day_id, lang, title, description, is_demo)
        select d.id, 'en', 'Day ' || d.day_number, _d.days[_i], true
        from public.tour_days d
        where d.tour_id = _tour and d.day_number = _i
        on conflict (tour_day_id, lang) do update set
          title = excluded.title, description = excluded.description
        where dt.is_demo;
      end loop;
      _n := _n + 1;
    end loop;
  end loop;
  return _n;
end
$$;
revoke all on function public.i18n_seed_demo_translations() from public, anon, authenticated;

select public.i18n_seed_demo_translations();
