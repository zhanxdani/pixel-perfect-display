-- Tests for «Отели» of a guest —
-- supabase/migrations/20261223190000_cc_hotels_guest.sql (docs/hotels-plan.md, О5).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_hotels_guest_test.sql
--
-- On a database built from every migration (scripts/sql-tests.sh builds one).
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

\ir ../migrations/20261223190000_cc_hotels_guest.sql
\ir ../migrations/20261223190000_cc_hotels_guest.sql
-- … and what a later one replaced (_hotel_card).
\ir ../migrations/20261224110000_cc_hotels_samples.sql

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if not coalesce(_ok, false) then
    raise exception 'FAIL %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

select pg_temp.check((select is_active from public.categories where slug = 'type-hotels'),
  '1) the kind «Отели» is switched on');

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('00000000-0000-4000-8000-0000000d0a01', 'host-guest-test@test.kg', '{"name": "Гульнара"}', now());
insert into public.regions (id, name_ru, name_en, slug) values
  ('00000000-0000-4000-8000-0000000d0101', 'Область карты сайта', 'Sitemap region', 'sitemap-region');
insert into public.hotel_hosts (id, user_id, name, whatsapp) values
  ('00000000-0000-4000-8000-0000000d0b01', '00000000-0000-4000-8000-0000000d0a01', 'Гульнара', '996555100200');
insert into public.hotels (id, host_id, slug, kind, title, title_en, title_ky, region_id, place, address,
    status, is_active, is_sample)
select v.id::uuid, '00000000-0000-4000-8000-0000000d0b01', v.slug, 'guest_house', v.title, v.en, v.ky,
  '00000000-0000-4000-8000-0000000d0101'::uuid, 'Каракол', 'ул. Токтогула, 1', v.status, v.status = 'published', v.sample
from (values
  ('00000000-0000-4000-8000-0000000d0c01', 'sitemap-all', 'Дом у озера', 'House by the lake', 'Көл жээгиндеги үй', 'published', false),
  ('00000000-0000-4000-8000-0000000d0c02', 'sitemap-ru', 'Дом в городе', null, null, 'published', true),
  ('00000000-0000-4000-8000-0000000d0c03', 'sitemap-draft', 'Черновик', null, null, 'draft', false),
  ('00000000-0000-4000-8000-0000000d0c04', 'sitemap-empty', 'Без мест', null, null, 'published', false)
) v(id, slug, title, en, ky, status, sample);
insert into public.hotel_units (hotel_id, kind, title, quantity, max_guests, price)
select id, 'room', 'Номер', 2, 2, 2000 from public.hotels
where slug in ('sitemap-all', 'sitemap-ru', 'sitemap-draft');

update public.site_flags set audience = 'all' where key = 'hotels';
set local role anon;
select pg_temp.check(
  (select x ->> 'updated_at' is not null and x -> 'langs' = '["ru", "en", "ky"]' and not (x ->> 'is_sample')::boolean
   from jsonb_array_elements(public.hotels_sitemap()) x where x ->> 'path' = '/hotels/sitemap-all'),
  '2) a property is in the sitemap in every language it is written in');
select pg_temp.check(
  (select x -> 'langs' = '["ru"]' and (x ->> 'is_sample')::boolean
   from jsonb_array_elements(public.hotels_sitemap()) x where x ->> 'path' = '/hotels/sitemap-ru'),
  '2) without a translation only the Russian page; an example says so');
select pg_temp.check(public.hotels_sitemap()::text not like '%sitemap-draft%'
    and public.hotels_sitemap()::text not like '%sitemap-empty%',
  '2) a draft and a property without places are not there');
select pg_temp.check(public.get_hotel('sitemap-ru', 'en') -> 'langs' = '["ru"]'
    and public.get_hotel('sitemap-all', 'en') -> 'langs' = '["ru", "en", "ky"]',
  '3) the page knows the languages it is written in');
reset role;

update public.site_flags set audience = 'off' where key = 'hotels';
set local role anon;
select pg_temp.check(public.hotels_sitemap() = '[]'::jsonb, '4) the section is closed: nothing for the robots');
reset role;

rollback;
