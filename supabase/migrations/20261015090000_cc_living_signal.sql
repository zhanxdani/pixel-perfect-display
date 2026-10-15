-- ============ living home: one change signal for open pages ============
-- docs/living-home.md, «Живые обновления». Realtime applies the read rules:
-- when an admin hides a category or a background stops being active, guests
-- may no longer read that row, so they get no event for it. site_live_signal
-- is one row everyone can read; any change of categories or site_hero_media
-- touches it, so every open page hears about every change and refetches
-- get_hero_data(). Pages subscribe to it along with both tables.

create table public.site_live_signal (
  id smallint primary key default 1 check (id = 1),
  changed_at timestamptz not null default now(),
  -- the table that changed last: 'categories' or 'site_hero_media'
  source text
);
insert into public.site_live_signal (id) values (1) on conflict (id) do nothing;

alter table public.site_live_signal enable row level security;
grant select on public.site_live_signal to anon, authenticated;
grant all on public.site_live_signal to service_role;
create policy "site live signal read" on public.site_live_signal
  for select to anon, authenticated using (true);

-- Once per statement: an admin action is one event, however many rows it changes.
create or replace function public.living_signal_touch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.site_live_signal set changed_at = now(), source = tg_table_name where id = 1;
  return null;
end
$$;
revoke all on function public.living_signal_touch() from public, anon, authenticated;

create trigger categories_live_signal
  after insert or update or delete on public.categories
  for each statement execute function public.living_signal_touch();
create trigger site_hero_media_live_signal
  after insert or update or delete on public.site_hero_media
  for each statement execute function public.living_signal_touch();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'site_live_signal') then
    alter publication supabase_realtime add table public.site_live_signal;
  end if;
end
$$;
