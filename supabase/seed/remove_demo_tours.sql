-- Removes the demo tours added by demo_tours.sql, with their photos, days,
-- translations, categories, locations, bookings and reviews. Run by hand.
-- The same, plus demo organizers and demo translations of other tours:
--   select public.purge_demo_data();
delete from public.reviews where tour_id in (select id from public.tours where is_demo);
delete from public.bookings where tour_id in (select id from public.tours where is_demo);
delete from public.tours where is_demo;
