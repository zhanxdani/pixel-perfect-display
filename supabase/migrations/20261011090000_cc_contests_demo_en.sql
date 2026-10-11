-- ============ contests: the finished demo contest in English ============
-- contests_seed_demo() translated only «Лучшее фото природы Кыргызстана», so
-- /en/contests?tab=finished showed «Осень в горах» in Russian. Adds its
-- English version: now for a contest seeded already, and by a trigger for a
-- seed that runs later (contests_seed_demo() called by hand).

create or replace function public.contests_demo_translate(_contest_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.contest_translations (contest_id, lang, title, short_description, rules, prizes, is_demo)
  select c.id, 'en', 'Autumn in the mountains',
    'Golden slopes, the first snow and the last days on the summer pastures.',
    'One entry per person. The winners are decided by likes.',
    E'1st place — a tour voucher\n2nd–3rd places — a print of your photo',
    true
  from public.contests c
  where c.id = _contest_id and c.is_demo and c.slug = 'demo-autumn-in-the-mountains'
  on conflict (contest_id, lang) do nothing
$$;
revoke all on function public.contests_demo_translate(uuid) from public, anon, authenticated;

create or replace function public.contests_demo_after_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.contests_demo_translate(new.id);
  return null;
end
$$;
revoke all on function public.contests_demo_after_insert() from public, anon, authenticated;

create trigger contests_demo_translation after insert on public.contests
  for each row when (new.is_demo) execute function public.contests_demo_after_insert();

select public.contests_demo_translate(id) from public.contests
where slug = 'demo-autumn-in-the-mountains' and is_demo;
