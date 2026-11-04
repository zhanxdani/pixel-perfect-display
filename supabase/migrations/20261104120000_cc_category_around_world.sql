-- ============ «Тур.фирмы» → «Вокруг света» ============
-- docs/living-home.md, «Порядок категорий». The owner renamed the 13th tour
-- type (slug type-agencies, icon plane): «Вокруг света» / "Around the world"
-- / «Дүйнө кыдыруу». Its button is marked in gold on the site
-- (src/lib/featuredCategories.ts).
--   1) the names in three languages;
--   2) the old names become search synonyms, so «турфирма» still finds it;
--   3) the slug, the icon and the place stay: catalog links keep working.
-- Data only; running it again changes nothing.

update public.categories c
   set name_ru = 'Вокруг света',
       name_en = 'Around the world',
       names = coalesce(c.names, '{}'::jsonb) || '{"ky": "Дүйнө кыдыруу"}'::jsonb,
       synonyms = coalesce(c.synonyms, '{}'::text[]) || array(
         select s from unnest(array['Тур.фирмы', 'Турфирмы', 'Tour agencies', 'Турфирмалар']) as s
         where not s = any (coalesce(c.synonyms, '{}'::text[]))
       )
 where c.slug = 'type-agencies';
