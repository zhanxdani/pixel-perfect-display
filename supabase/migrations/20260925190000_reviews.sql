-- ============ reviews: writes only through functions ============
-- Tourists and organizers have no insert/update grants on reviews;
-- create_review(), update_review() and reply_to_review() check who may do what.

alter table public.reviews add column organizer_replied_at timestamptz;

-- Authors also see their own reviews after moderation hides them.
create policy "reviews own read" on public.reviews for select to authenticated
  using (tourist_id = auth.uid());

-- ============ rating aggregates ============
-- tours.* and organizer_profiles.* rating columns always reflect published reviews.
create or replace function public.recalc_ratings(_tour_id uuid, _organizer_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.tours t set
    average_rating = coalesce(s.avg, 0),
    total_reviews = s.total,
    rating_1 = s.r1, rating_2 = s.r2, rating_3 = s.r3, rating_4 = s.r4, rating_5 = s.r5
  from (
    select
      round(avg(rating), 1) as avg,
      count(*) as total,
      count(*) filter (where rating = 1) as r1,
      count(*) filter (where rating = 2) as r2,
      count(*) filter (where rating = 3) as r3,
      count(*) filter (where rating = 4) as r4,
      count(*) filter (where rating = 5) as r5
    from public.reviews where tour_id = _tour_id and status = 'published'
  ) s
  where t.id = _tour_id;

  update public.organizer_profiles o set
    average_rating = coalesce(s.avg, 0),
    total_reviews = s.total,
    rating_1 = s.r1, rating_2 = s.r2, rating_3 = s.r3, rating_4 = s.r4, rating_5 = s.r5
  from (
    select
      round(avg(rating), 1) as avg,
      count(*) as total,
      count(*) filter (where rating = 1) as r1,
      count(*) filter (where rating = 2) as r2,
      count(*) filter (where rating = 3) as r3,
      count(*) filter (where rating = 4) as r4,
      count(*) filter (where rating = 5) as r5
    from public.reviews where organizer_id = _organizer_id and status = 'published'
  ) s
  where o.id = _organizer_id;
$$;

revoke all on function public.recalc_ratings(uuid, uuid) from public, anon, authenticated;

create or replace function public.reviews_recalc_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform public.recalc_ratings(old.tour_id, old.organizer_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform public.recalc_ratings(new.tour_id, new.organizer_id);
  end if;
  return null;
end
$$;

revoke all on function public.reviews_recalc_trigger() from public, anon, authenticated;

create trigger reviews_recalc_ratings
  after insert or delete or update of rating, status, tour_id, organizer_id on public.reviews
  for each row execute function public.reviews_recalc_trigger();

-- Bring existing aggregates in line.
do $$
declare _t record;
begin
  for _t in select id, organizer_id from public.tours loop
    perform public.recalc_ratings(_t.id, _t.organizer_id);
  end loop;
end
$$;

-- ============ create_review ============
-- The caller's own completed booking, no review yet, completed at most 60 days ago.
create or replace function public.create_review(booking_id uuid, rating integer, text text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _b public.bookings%rowtype;
  _organizer uuid;
  _text text := btrim(coalesce(create_review.text, ''));
  _id uuid;
begin
  if _uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select * into _b from public.bookings b where b.id = create_review.booking_id for update;
  if not found or _b.tourist_id is distinct from _uid then
    raise exception 'booking not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _b.status <> 'completed' then
    raise exception 'booking is not completed' using errcode = '42501', hint = 'not_completed';
  end if;
  if coalesce(_b.status_changed_at, _b.updated_at) < now() - interval '60 days' then
    raise exception 'review window has closed' using errcode = '42501', hint = 'too_late';
  end if;
  if exists (select 1 from public.reviews r where r.booking_id = _b.id) then
    raise exception 'review already exists' using errcode = '23505', hint = 'duplicate';
  end if;
  if create_review.rating is null or create_review.rating not between 1 and 5 then
    raise exception 'rating must be 1..5' using errcode = '22023', hint = 'invalid_rating';
  end if;
  if char_length(_text) < 20 or char_length(_text) > 2000 then
    raise exception 'text must be 20..2000 characters' using errcode = '22023', hint = 'invalid_text';
  end if;

  select t.organizer_id into _organizer from public.tours t where t.id = _b.tour_id;

  insert into public.reviews (booking_id, tour_id, organizer_id, tourist_id, rating, text, status)
  values (_b.id, _b.tour_id, _organizer, _uid, create_review.rating, _text, 'published')
  returning id into _id;
  return _id;
exception
  when unique_violation then
    raise exception 'review already exists' using errcode = '23505', hint = 'duplicate';
end
$$;

revoke all on function public.create_review(uuid, integer, text) from public, anon;
grant execute on function public.create_review(uuid, integer, text) to authenticated;

-- ============ update_review ============
-- Author only, within 7 days of publication.
create or replace function public.update_review(review_id uuid, rating integer, text text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _r public.reviews%rowtype;
  _text text := btrim(coalesce(update_review.text, ''));
begin
  select * into _r from public.reviews r where r.id = update_review.review_id for update;
  if not found or _uid is null or _r.tourist_id is distinct from _uid then
    raise exception 'review not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _r.created_at < now() - interval '7 days' then
    raise exception 'edit window has closed' using errcode = '42501', hint = 'too_late';
  end if;
  if update_review.rating is null or update_review.rating not between 1 and 5 then
    raise exception 'rating must be 1..5' using errcode = '22023', hint = 'invalid_rating';
  end if;
  if char_length(_text) < 20 or char_length(_text) > 2000 then
    raise exception 'text must be 20..2000 characters' using errcode = '22023', hint = 'invalid_text';
  end if;

  update public.reviews r set rating = update_review.rating, text = _text
  where r.id = _r.id;
end
$$;

revoke all on function public.update_review(uuid, integer, text) from public, anon;
grant execute on function public.update_review(uuid, integer, text) to authenticated;

-- ============ reply_to_review ============
-- The organizer of the reviewed tour, once, up to 1000 characters.
create or replace function public.reply_to_review(review_id uuid, reply text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _r public.reviews%rowtype;
  _reply text := btrim(coalesce(reply_to_review.reply, ''));
begin
  select * into _r from public.reviews r where r.id = reply_to_review.review_id for update;
  if not found or _r.organizer_id is distinct from public.my_organizer_id() then
    raise exception 'review not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _r.organizer_reply is not null then
    raise exception 'reply already exists' using errcode = '23505', hint = 'duplicate';
  end if;
  if char_length(_reply) < 1 or char_length(_reply) > 1000 then
    raise exception 'reply must be 1..1000 characters' using errcode = '22023', hint = 'invalid_text';
  end if;

  update public.reviews r set organizer_reply = _reply, organizer_replied_at = now()
  where r.id = _r.id;
end
$$;

revoke all on function public.reply_to_review(uuid, text) from public, anon;
grant execute on function public.reply_to_review(uuid, text) to authenticated;

-- ============ public reviews of a tour ============
-- Published reviews of a public tour with the author's first name only
-- (profiles are private).
create or replace function public.tour_reviews(_tour_id uuid, _limit integer default 50)
returns table (
  id uuid,
  rating integer,
  text text,
  organizer_reply text,
  created_at timestamptz,
  author_name text
)
language sql
stable
security definer
set search_path = public
as $$
  select r.id, r.rating, r.text, r.organizer_reply, r.created_at,
         nullif(split_part(btrim(coalesce(p.name, '')), ' ', 1), '')
  from public.reviews r
  join public.tours t on t.id = r.tour_id
  left join public.profiles p on p.id = r.tourist_id
  where r.tour_id = _tour_id
    and r.status = 'published'
    and t.status = 'published'
    and t.deleted_at is null
  order by r.created_at desc
  limit least(greatest(coalesce(_limit, 50), 1), 200)
$$;

revoke all on function public.tour_reviews(uuid, integer) from public;
grant execute on function public.tour_reviews(uuid, integer) to anon, authenticated;

-- ============ review reports ============
create table public.review_reports (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.reviews(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (reason in ('insult', 'spam', 'off_topic', 'other')),
  comment text check (char_length(comment) <= 1000),
  status text not null default 'new' check (status in ('new', 'resolved')),
  created_at timestamptz not null default now(),
  unique (review_id, reporter_id)
);
create index review_reports_status_idx on public.review_reports(status, created_at);

grant select on public.review_reports to authenticated;
grant all on public.review_reports to service_role;
alter table public.review_reports enable row level security;

-- Reporters see their own reports (to show «жалоба отправлена»); moderation comes with the admin panel.
create policy "review reports own read" on public.review_reports for select to authenticated
  using (reporter_id = auth.uid());

create or replace function public.report_review(_review_id uuid, _reason text, _comment text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _comment_clean text := nullif(btrim(coalesce(_comment, '')), '');
begin
  if _uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not exists (select 1 from public.reviews r where r.id = _review_id and r.status = 'published') then
    raise exception 'review not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if _reason is null or _reason not in ('insult', 'spam', 'off_topic', 'other') then
    raise exception 'invalid reason' using errcode = '22023', hint = 'invalid_reason';
  end if;
  if _reason = 'other' and _comment_clean is null then
    raise exception 'comment is required' using errcode = '22023', hint = 'comment_required';
  end if;
  if char_length(coalesce(_comment_clean, '')) > 1000 then
    raise exception 'comment is too long' using errcode = '22023', hint = 'invalid_comment';
  end if;

  insert into public.review_reports (review_id, reporter_id, reason, comment)
  values (_review_id, _uid, _reason, _comment_clean);
exception
  when unique_violation then
    raise exception 'already reported' using errcode = '23505', hint = 'duplicate';
end
$$;

revoke all on function public.report_review(uuid, text, text) from public, anon;
grant execute on function public.report_review(uuid, text, text) to authenticated;
