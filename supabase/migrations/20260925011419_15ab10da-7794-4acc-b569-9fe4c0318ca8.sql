-- ============ helper: updated_at ============
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end $$;

-- ============ reference tables ============
create table public.regions (
  id uuid primary key default gen_random_uuid(),
  name_ru text not null,
  name_en text not null,
  slug text not null unique,
  country_code text not null default 'KG',
  created_at timestamptz not null default now()
);
grant select on public.regions to anon, authenticated;
grant all on public.regions to service_role;
alter table public.regions enable row level security;
create policy "regions public read" on public.regions for select to anon, authenticated using (true);

create table public.locations (
  id uuid primary key default gen_random_uuid(),
  region_id uuid not null references public.regions(id) on delete restrict,
  name_ru text not null,
  name_en text not null,
  slug text not null unique,
  synonyms text[] not null default '{}',
  created_at timestamptz not null default now()
);
create index locations_region_id_idx on public.locations(region_id);
grant select on public.locations to anon, authenticated;
grant all on public.locations to service_role;
alter table public.locations enable row level security;
create policy "locations public read" on public.locations for select to anon, authenticated using (true);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name_ru text not null,
  name_en text not null,
  slug text not null unique,
  icon text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
grant select on public.categories to anon, authenticated;
grant all on public.categories to service_role;
alter table public.categories enable row level security;
create policy "categories public read" on public.categories for select to anon, authenticated using (true);

-- ============ profiles ============
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'tourist' check (role in ('tourist','organizer','admin')),
  name text,
  avatar_url text,
  phone text,
  status text not null default 'active' check (status in ('active','blocked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- ============ organizer profiles ============
create table public.organizer_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  slug text not null unique,
  display_name text not null,
  type text not null default 'individual' check (type in ('individual','company')),
  description text,
  logo_url text,
  region_id uuid references public.regions(id) on delete set null,
  city text,
  phone text,
  whatsapp text,
  telegram text,
  subscription_plan text not null default 'free',
  average_rating numeric(2,1) not null default 0,
  total_reviews integer not null default 0,
  rating_1 integer not null default 0,
  rating_2 integer not null default 0,
  rating_3 integer not null default 0,
  rating_4 integer not null default 0,
  rating_5 integer not null default 0,
  completed_tours_count integer not null default 0,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index organizer_profiles_region_id_idx on public.organizer_profiles(region_id);
-- column-level grant: contacts (phone/whatsapp/telegram) are NOT readable by anon
grant select (id, user_id, slug, display_name, type, description, logo_url, region_id, city,
  subscription_plan, average_rating, total_reviews, rating_1, rating_2, rating_3, rating_4, rating_5,
  completed_tours_count, is_demo, created_at, updated_at)
  on public.organizer_profiles to anon, authenticated;
grant all on public.organizer_profiles to service_role;
alter table public.organizer_profiles enable row level security;
create trigger organizer_profiles_set_updated_at before update on public.organizer_profiles
  for each row execute function public.set_updated_at();
create policy "organizers public read" on public.organizer_profiles for select to anon, authenticated
  using (exists (select 1 from public.profiles p where p.id = organizer_profiles.user_id and p.status = 'active'));

-- ============ tours ============
create table public.tours (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.organizer_profiles(id) on delete cascade,
  slug text not null unique,
  title text not null,
  short_description text,
  description text,
  format text not null default 'group' check (format in ('individual','group')),
  start_point text,
  end_point text,
  duration_hours integer check (duration_hours > 0),
  min_participants integer check (min_participants > 0),
  max_participants integer check (max_participants > 0),
  price_kgs integer not null check (price_kgs >= 0),
  difficulty text not null default 'easy' check (difficulty in ('easy','medium','hard')),
  min_age integer check (min_age >= 0),
  included text[] not null default '{}',
  not_included text[] not null default '{}',
  what_to_bring text[] not null default '{}',
  requirements text,
  status text not null default 'draft' check (status in ('draft','pending_review','published','rejected','hidden')),
  rejection_reason text,
  edited_after_review boolean not null default false,
  is_promoted boolean not null default false,
  promoted_until timestamptz,
  average_rating numeric(2,1) not null default 0,
  total_reviews integer not null default 0,
  rating_1 integer not null default 0,
  rating_2 integer not null default 0,
  rating_3 integer not null default 0,
  rating_4 integer not null default 0,
  rating_5 integer not null default 0,
  is_demo boolean not null default false,
  deleted_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tours_participants_range check (max_participants is null or min_participants is null or max_participants >= min_participants)
);
create index tours_organizer_id_idx on public.tours(organizer_id);
create index tours_status_idx on public.tours(status) where deleted_at is null;
create index tours_price_idx on public.tours(price_kgs);
create index tours_promoted_idx on public.tours(is_promoted, promoted_until);
grant select on public.tours to anon, authenticated;
grant all on public.tours to service_role;
alter table public.tours enable row level security;
create trigger tours_set_updated_at before update on public.tours
  for each row execute function public.set_updated_at();

create or replace function public.tour_is_public(_tour_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tours t
    join public.organizer_profiles o on o.id = t.organizer_id
    join public.profiles p on p.id = o.user_id
    where t.id = _tour_id and t.status = 'published' and t.deleted_at is null and p.status = 'active'
  )
$$;

create policy "tours public read" on public.tours for select to anon, authenticated
  using (
    status = 'published' and deleted_at is null
    and exists (
      select 1 from public.organizer_profiles o
      join public.profiles p on p.id = o.user_id
      where o.id = tours.organizer_id and p.status = 'active'
    )
  );

-- ============ tour relations ============
create table public.tour_categories (
  tour_id uuid not null references public.tours(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (tour_id, category_id)
);
create index tour_categories_category_idx on public.tour_categories(category_id);
grant select on public.tour_categories to anon, authenticated;
grant all on public.tour_categories to service_role;
alter table public.tour_categories enable row level security;
create policy "tour_categories public read" on public.tour_categories for select to anon, authenticated
  using (public.tour_is_public(tour_id));

create table public.tour_locations (
  tour_id uuid not null references public.tours(id) on delete cascade,
  location_id uuid not null references public.locations(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (tour_id, location_id)
);
create index tour_locations_location_idx on public.tour_locations(location_id);
grant select on public.tour_locations to anon, authenticated;
grant all on public.tour_locations to service_role;
alter table public.tour_locations enable row level security;
create policy "tour_locations public read" on public.tour_locations for select to anon, authenticated
  using (public.tour_is_public(tour_id));

create table public.tour_days (
  id uuid primary key default gen_random_uuid(),
  tour_id uuid not null references public.tours(id) on delete cascade,
  day_number integer not null check (day_number > 0),
  title text,
  description text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  unique (tour_id, day_number)
);
grant select on public.tour_days to anon, authenticated;
grant all on public.tour_days to service_role;
alter table public.tour_days enable row level security;
create policy "tour_days public read" on public.tour_days for select to anon, authenticated
  using (public.tour_is_public(tour_id));

create table public.tour_media (
  id uuid primary key default gen_random_uuid(),
  tour_id uuid not null references public.tours(id) on delete cascade,
  url text not null,
  is_cover boolean not null default false,
  sort_order integer not null default 0,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create index tour_media_tour_idx on public.tour_media(tour_id, sort_order);
create unique index tour_media_one_cover_idx on public.tour_media(tour_id) where is_cover;
grant select on public.tour_media to anon, authenticated;
grant all on public.tour_media to service_role;
alter table public.tour_media enable row level security;
create policy "tour_media public read" on public.tour_media for select to anon, authenticated
  using (public.tour_is_public(tour_id));

-- ============ bookings ============
create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  tour_id uuid not null references public.tours(id) on delete restrict,
  tourist_id uuid references public.profiles(id) on delete set null,
  contact_name text not null,
  contact_phone text not null,
  contact_email text,
  desired_date date not null,
  participants_count integer not null default 1 check (participants_count > 0),
  comment text,
  status text not null default 'new' check (status in ('new','accepted','rejected','completed','cancelled')),
  status_changed_at timestamptz,
  cancel_reason text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index bookings_tour_idx on public.bookings(tour_id);
create index bookings_tourist_idx on public.bookings(tourist_id);
grant all on public.bookings to service_role;
alter table public.bookings enable row level security;
create trigger bookings_set_updated_at before update on public.bookings
  for each row execute function public.set_updated_at();

-- ============ reviews ============
create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings(id) on delete cascade,
  tour_id uuid not null references public.tours(id) on delete cascade,
  organizer_id uuid not null references public.organizer_profiles(id) on delete cascade,
  tourist_id uuid references public.profiles(id) on delete set null,
  rating integer not null check (rating between 1 and 5),
  text text,
  organizer_reply text,
  status text not null default 'published' check (status in ('published','hidden')),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index reviews_tour_idx on public.reviews(tour_id);
create index reviews_organizer_idx on public.reviews(organizer_id);
grant select on public.reviews to anon, authenticated;
grant all on public.reviews to service_role;
alter table public.reviews enable row level security;
create trigger reviews_set_updated_at before update on public.reviews
  for each row execute function public.set_updated_at();
create policy "reviews public read" on public.reviews for select to anon, authenticated
  using (status = 'published');
