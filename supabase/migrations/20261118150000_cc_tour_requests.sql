-- «Не нашёл тур? Оставьте запрос» (docs/kochkor-helper.md, «Запрос, если тура нет»):
-- when the ram finds nothing exact, the traveller can leave what they look
-- for — the kind of tour, how long, the budget, group or private, the month.
-- No person in it: no account, no contact, no address. Tour operators (and the
-- staff) see the counts: «Лошади · 2–3 дня · до 15 000 сом · июль — 4».
--
-- Spam: at most five requests a day from one visitor, counted by a hash of the
-- address and the browser with the day's salt of the view counter
-- (tour_stat_salts, 20261104160000_cc_top_picks.sql); the hashes live two days.

create table if not exists public.tour_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  category_id uuid references public.categories (id) on delete set null,
  duration text check (duration in ('short', 'day', 'days', 'long')),
  price_max integer check (price_max between 1 and 10000000),
  format text check (format in ('group', 'individual')),
  month smallint check (month between 1 and 12),
  lang text not null default 'ru' check (lang in ('ru', 'en', 'ky')),
  source text not null default 'ram' check (source in ('ram'))
);
create index if not exists tour_requests_created_idx on public.tour_requests (created_at desc);
alter table public.tour_requests enable row level security;
revoke all on public.tour_requests from anon, authenticated;

create table if not exists public.tour_request_hits (
  day date not null,
  visitor text not null,
  n integer not null default 0,
  primary key (day, visitor)
);
alter table public.tour_request_hits enable row level security;
revoke all on public.tour_request_hits from anon, authenticated;

-- Saves one request. false: this visitor has left five today (nothing saved).
create or replace function public.submit_tour_request(
  p_category uuid default null,
  p_duration text default null,
  p_price_max integer default null,
  p_format text default null,
  p_month integer default null,
  p_lang text default 'ru'
)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $function$
declare
  _day date := (now() at time zone 'Asia/Bishkek')::date;
  _headers json := nullif(current_setting('request.headers', true), '')::json;
  _salt text;
  _visitor text;
  _n integer;
begin
  if (p_duration is not null and p_duration not in ('short', 'day', 'days', 'long'))
    or (p_format is not null and p_format not in ('group', 'individual'))
    or (p_price_max is not null and p_price_max not between 1 and 10000000)
    or (p_month is not null and p_month not between 1 and 12) then
    raise exception 'invalid_request: Неверный запрос' using errcode = '22023', hint = 'invalid_request';
  end if;
  if p_category is not null and not exists (
    select 1 from public.categories c where c.id = p_category and c.is_active
  ) then
    p_category := null;
  end if;

  select s.salt into _salt from public.tour_stat_salts s where s.day = _day;
  if _salt is null then
    insert into public.tour_stat_salts (day, salt)
    values (_day, gen_random_uuid()::text || gen_random_uuid()::text)
    on conflict (day) do nothing;
    select s.salt into _salt from public.tour_stat_salts s where s.day = _day;
  end if;
  _visitor := encode(sha256(convert_to(_salt || '|request|' || btrim(coalesce(
      _headers ->> 'cf-connecting-ip',
      _headers ->> 'x-real-ip',
      split_part(coalesce(_headers ->> 'x-forwarded-for', ''), ',', 1),
      ''
    )) || '|' || left(coalesce(_headers ->> 'user-agent', ''), 300), 'UTF8')), 'hex');

  delete from public.tour_request_hits h where h.day < _day - 1;
  insert into public.tour_request_hits (day, visitor, n) values (_day, _visitor, 1)
  on conflict (day, visitor) do update set n = public.tour_request_hits.n + 1
  returning n into _n;
  if _n > 5 then
    return false;
  end if;

  insert into public.tour_requests (category_id, duration, price_max, format, month, lang)
  values (p_category, p_duration, p_price_max, p_format, p_month::smallint,
    case when p_lang in ('ru', 'en', 'ky') then p_lang else 'ru' end);
  return true;
end
$function$;

revoke all on function public.submit_tour_request(uuid, text, integer, text, integer, text) from public;
grant execute on function public.submit_tour_request(uuid, text, integer, text, integer, text) to anon, authenticated;

-- What travellers look for, for those who make tours: tour operators (with an
-- organizer profile) and the staff. The most asked first; nobody else gets rows.
create or replace function public.tour_demand_summary(p_days integer default 60)
returns table (
  category_id uuid,
  category_name text,
  duration text,
  price_max integer,
  format text,
  month smallint,
  requests bigint
)
language sql
stable
security definer
set search_path = public
as $function$
  select r.category_id, c.name_ru, r.duration, r.price_max, r.format, r.month, count(*) as requests
  from public.tour_requests r
  left join public.categories c on c.id = r.category_id
  where r.created_at > now() - make_interval(days => least(greatest(coalesce(p_days, 60), 1), 365))
    and (
      public.is_moderator()
      or exists (
        select 1 from public.organizer_profiles o
        join public.profiles p on p.id = o.user_id
        where o.user_id = auth.uid() and p.status = 'active'
      )
    )
  group by r.category_id, c.name_ru, r.duration, r.price_max, r.format, r.month
  order by requests desc, c.name_ru nulls last
  limit 20
$function$;

revoke all on function public.tour_demand_summary(integer) from public, anon;
grant execute on function public.tour_demand_summary(integer) to authenticated;
