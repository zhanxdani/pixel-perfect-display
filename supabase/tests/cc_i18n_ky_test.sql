-- Tests for the Kyrgyz reference names:
-- drizzle/migrations/0015_20261026090000_cc_i18n_ky_dictionaries.sql (docs/i18n.md).
--
-- Plain SQL, no pgTAP needed: run it with psql against a database where all
-- migrations are applied (local or a staging copy — not production):
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_i18n_ky_test.sql
--
-- Everything runs in one transaction that is rolled back at the end. Each
-- check prints «PASS …»; the first failing check aborts with an error.

begin;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if _ok is distinct from true then
    raise exception 'FAIL: %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

-- Rows of our own (slugs are the only unique keys), spelled the way admins do.
insert into public.regions (id, name_ru, name_en, slug, names) values
  ('f1000000-0000-0000-0000-00000000c001', 'Иссык-Кульская область', 'Issyk-Kul Region',
   'ky-test-issyk-kul', '{"fr": "Issyk-Koul"}');
insert into public.locations (id, region_id, name_ru, name_en, slug) values
  ('f2000000-0000-0000-0000-00000000c001', 'f1000000-0000-0000-0000-00000000c001', 'Сон-Куль', 'Son-Kul',
   'ky-test-son-kul'),
  ('f2000000-0000-0000-0000-00000000c002', 'f1000000-0000-0000-0000-00000000c001', 'каньон «Сказка»',
   'Skazka Canyon', 'ky-test-skazka'),
  ('f2000000-0000-0000-0000-00000000c003', 'f1000000-0000-0000-0000-00000000c001', 'Безымянное ущелье',
   'Nameless Gorge', 'ky-test-nameless');
insert into public.categories (id, name_ru, name_en, slug) values
  ('f3000000-0000-0000-0000-00000000c001', 'Озера', 'Lakes', 'ky-test-lakes');

select public.i18n_apply_reference_dictionary_ky();

select pg_temp.check(
  (select names ->> 'ky' = 'Ысык-Көл облусу' and names ->> 'fr' = 'Issyk-Koul'
   from public.regions where id = 'f1000000-0000-0000-0000-00000000c001'),
  'region: Kyrgyz name added, other languages kept');
select pg_temp.check(
  (select names ->> 'ky' = 'Соң-Көл' from public.locations where id = 'f2000000-0000-0000-0000-00000000c001'),
  'location: Сон-Куль → Соң-Көл');
select pg_temp.check(
  (select names ->> 'ky' = '«Жомок» капчыгайы'
   from public.locations where id = 'f2000000-0000-0000-0000-00000000c002'),
  'location: loose match (case, quotes) — каньон «Сказка»');
select pg_temp.check(
  (select names = '{}'::jsonb from public.locations where id = 'f2000000-0000-0000-0000-00000000c003'),
  'location not in the dictionary: untouched');
select pg_temp.check(
  (select names ->> 'ky' = 'Көлдөр' from public.categories where id = 'f3000000-0000-0000-0000-00000000c001'),
  'category: Озера (е instead of ё) → Көлдөр');

-- Safe to run again: the same names, nothing doubled.
select public.i18n_apply_reference_dictionary_ky();
select pg_temp.check(
  (select names = '{"fr": "Issyk-Koul", "ky": "Ысык-Көл облусу"}'::jsonb
   from public.regions where id = 'f1000000-0000-0000-0000-00000000c001'),
  'second run changes nothing');

-- The read functions pick the Kyrgyz name for p_lang = 'ky' only.
select pg_temp.check(
  (select public.i18n_ref_name(name_ru, name_en, names, 'ky') = 'Соң-Көл'
      and public.i18n_ref_name(name_ru, name_en, names, 'en') = 'Son-Kul'
      and public.i18n_ref_name(name_ru, name_en, names, 'ru') = 'Сон-Куль'
   from public.locations where id = 'f2000000-0000-0000-0000-00000000c001'),
  'i18n_ref_name: ky / en / ru');

-- Only the database owner (SQL editor) runs it.
select pg_temp.check(
  not has_function_privilege('anon', 'public.i18n_apply_reference_dictionary_ky()', 'execute')
  and not has_function_privilege('authenticated', 'public.i18n_apply_reference_dictionary_ky()', 'execute'),
  'anon and authenticated cannot run the dictionary function');

rollback;
