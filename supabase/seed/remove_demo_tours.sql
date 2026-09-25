-- Removes the demo tours added by demo_tours.sql, with their photos, days,
-- categories, locations, bookings and reviews. Run by hand.
delete from public.reviews where tour_id in (select id from public.tours where is_demo);
delete from public.bookings where tour_id in (select id from public.tours where is_demo);
delete from public.tours where is_demo;
