-- «Всё для туристов», the rating of a shop (docs/shop.md, «Рейтинг и отзывы»).
--
--   * shop_reviews — a traveller rates the shop (1–5 stars, a text if they
--     wish) by a request whose thing was handed over («Выдано»): within 60
--     days, one review a request, never their own shop. It can be changed for
--     7 days. A review is on the site at once, as a tour's review is;
--   * the shop answers a review once;
--   * shop_review_reports — anyone signed in may report a review; the staff
--     hide the review or dismiss the report;
--   * shop_sellers.rating_avg / rating_count — kept by a trigger; hidden
--     reviews are not counted. A card shows «★ 4,8», a shop with no reviews
--     yet is «Новый продавец».
--
-- The tables are closed from the API like the rest of the section: everything
-- goes through the functions below.
--
-- Replaced, each from its definition in 20261119180000_cc_shop.sql or
-- 20261120100000_cc_shop_sellers.sql: shop_item_card, shop_seller_card,
-- get_shop_seller, shop_request_json, staff_shop_counts, admin_shop_overview.
--
-- Running this again changes nothing.

-- ---------- tables ----------
create table if not exists public.shop_reviews (
  id uuid primary key default gen_random_uuid(),
  -- One review a request.
  request_id uuid not null unique references public.shop_requests (id) on delete cascade,
  seller_id uuid not null references public.shop_sellers (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  -- The thing the request was for, as it was called then.
  item_title text not null,
  rating integer not null constraint shop_reviews_rating_check check (rating between 1 and 5),
  text text constraint shop_reviews_text_check check (char_length(text) between 20 and 2000),
  -- The shop's answer: written once.
  reply text constraint shop_reviews_reply_check check (char_length(reply) between 1 and 1000),
  replied_at timestamptz,
  status text not null default 'published'
    constraint shop_reviews_status_check check (status in ('published', 'hidden')),
  lang text not null default 'ru' constraint shop_reviews_lang_check check (lang in ('ru', 'en', 'ky')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists shop_reviews_seller_idx on public.shop_reviews (seller_id, created_at desc);
create index if not exists shop_reviews_user_idx on public.shop_reviews (user_id);

create table if not exists public.shop_review_reports (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.shop_reviews (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  -- The reasons of a tour review's report (review_reports).
  reason text not null
    constraint shop_review_reports_reason_check check (reason in ('insult', 'spam', 'off_topic', 'other')),
  comment text constraint shop_review_reports_comment_check check (char_length(comment) <= 1000),
  status text not null default 'new'
    constraint shop_review_reports_status_check check (status in ('new', 'resolved', 'dismissed')),
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  constraint shop_review_reports_once unique (review_id, reporter_id)
);
create index if not exists shop_review_reports_status_idx on public.shop_review_reports (status, created_at);

do $$
declare
  _t text;
begin
  foreach _t in array array['shop_reviews', 'shop_review_reports'] loop
    execute format('alter table public.%I enable row level security', _t);
    execute format('revoke all on public.%I from anon, authenticated', _t);
    execute format('grant all on public.%I to service_role', _t);
  end loop;
end
$$;

alter table public.shop_sellers
  add column if not exists rating_avg numeric(2, 1) not null default 0,
  add column if not exists rating_count integer not null default 0;

alter table public.telegram_shop_notifications
  drop constraint if exists telegram_shop_notifications_kind_check;
alter table public.telegram_shop_notifications
  add constraint telegram_shop_notifications_kind_check check (kind in (
    'shop_request_new', 'shop_request_status', 'shop_application_result', 'shop_item_reviewed',
    'shop_review_new'));

-- ---------- the rating ----------
create or replace function public.shop_rating_recalc(_seller uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.shop_sellers s
  set rating_avg = coalesce(x.average, 0), rating_count = x.total
  from (
    select round(avg(r.rating), 1) as average, count(*)::integer as total
    from public.shop_reviews r
    where r.seller_id = _seller and r.status = 'published'
  ) x
  where s.id = _seller
$$;

create or replace function public.shop_reviews_recalc()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform public.shop_rating_recalc(old.seller_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform public.shop_rating_recalc(new.seller_id);
  end if;
  return null;
end
$$;
drop trigger if exists shop_reviews_recalc on public.shop_reviews;
create trigger shop_reviews_recalc
  after insert or delete or update of rating, status, seller_id on public.shop_reviews
  for each row execute function public.shop_reviews_recalc();

-- ---------- what a guest may see ----------
-- A review as the site shows it: the author's first name only.
create or replace function public.shop_review_json(r public.shop_reviews)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', r.id,
    'rating', r.rating,
    'text', r.text,
    'reply', r.reply,
    'replied_at', r.replied_at,
    'created_at', r.created_at,
    'item_title', r.item_title,
    'lang', r.lang,
    'author', (select nullif(split_part(btrim(coalesce(p.name, '')), ' ', 1), '')
      from public.profiles p where p.id = r.user_id))
$$;

-- The card of an item in a list: «Перевал · @pereval_kg · ★ 4,8».
create or replace function public.shop_item_card(i public.shop_items, s public.shop_sellers, c public.shop_categories, p_lang text)
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'id', i.id,
    'slug', i.slug,
    'title', public.shop_text(p_lang, i.title_ru, i.title_en, i.title_ky),
    'photo', i.photos[1],
    'rent_price_day', i.rent_price_day,
    'sale_price', i.sale_price,
    'category', c.slug,
    'seller_slug', s.slug,
    'seller_name', s.name,
    'seller_username', public.shop_username_of(s.user_id),
    'seller_rating', s.rating_avg,
    'seller_reviews', s.rating_count,
    'city', s.city)
$$;

-- A shop as everyone sees it, with its rating.
create or replace function public.shop_seller_card(s public.shop_sellers, p_lang text)
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'id', s.id,
    'slug', s.slug,
    'name', s.name,
    'username', public.shop_username_of(s.user_id),
    'kind', s.kind,
    'city', s.city,
    'address', s.address,
    'logo_url', s.logo_url,
    'description', public.shop_text(p_lang, s.description_ru, s.description_en, s.description_ky),
    'whatsapp', s.whatsapp,
    'hours', s.hours,
    'rating_avg', s.rating_avg,
    'rating_count', s.rating_count,
    'partner_slug', (select p.slug from public.partners p where p.id = s.partner_id and p.is_active))
$$;

-- A shop's page with its things and its reviews (the newest first, up to
-- 100); null when there is none for this visitor.
create or replace function public.get_shop_seller(p_slug text, p_lang text default 'ru')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _l text := public.shop_lang(p_lang);
  _s public.shop_sellers;
begin
  select * into _s from public.shop_sellers s where s.slug = p_slug;
  if not found or (not _s.is_active and not coalesce(public.is_moderator(), false)
    and not coalesce(_s.user_id = auth.uid(), false)) then
    return null;
  end if;
  return public.shop_seller_card(_s, _l) || jsonb_build_object(
    'hidden', not _s.is_active,
    'langs', to_jsonb(array['ru']
      || case when nullif(btrim(_s.description_en), '') is not null then array['en'] else '{}'::text[] end
      || case when nullif(btrim(_s.description_ky), '') is not null then array['ky'] else '{}'::text[] end),
    'updated_at', _s.updated_at,
    'items', coalesce((
      select jsonb_agg(public.shop_item_card(i, _s, c, _l) order by i.sort_order, i.created_at desc, i.id)
      from public.shop_items i
      join public.shop_categories c on c.id = i.category_id and c.is_active
      where i.seller_id = _s.id and i.is_active
    ), '[]'::jsonb),
    'reviews', coalesce((
      select jsonb_agg(public.shop_review_json(x.r) order by (x.r).created_at desc, (x.r).id)
      from (
        select r from public.shop_reviews r
        where r.seller_id = _s.id and r.status = 'published'
        order by r.created_at desc, r.id
        limit 100
      ) x
    ), '[]'::jsonb)
  );
end
$$;

-- ---------- a traveller's review ----------
-- A request as its traveller and the staff see it; with its review, and
-- whether one can be left: the thing was handed over not more than 60 days
-- ago, there is no review yet, and the shop is not the traveller's own.
create or replace function public.shop_request_json(r public.shop_requests, p_lang text, p_staff boolean)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', r.id,
    'status', r.status,
    'mode', r.mode,
    'date_from', r.date_from,
    'date_to', r.date_to,
    'quantity', r.quantity,
    'size', r.size,
    'comment', r.comment,
    'price', r.price,
    'deposit', r.deposit,
    'total', r.total,
    'seller_note', r.seller_note,
    'created_at', r.created_at,
    'updated_at', r.updated_at,
    'item', jsonb_build_object(
      'title', coalesce(public.shop_text(p_lang, i.title_ru, i.title_en, i.title_ky), r.item_title),
      'slug', i.slug,
      'photo', i.photos[1]),
    'seller', jsonb_build_object('slug', s.slug, 'name', s.name, 'city', s.city, 'address', s.address,
      'hours', s.hours, 'whatsapp', s.whatsapp),
    'review', (
      select jsonb_build_object('id', v.id, 'rating', v.rating, 'text', v.text, 'reply', v.reply,
        'status', v.status, 'created_at', v.created_at,
        'can_edit', v.created_at > now() - interval '7 days')
      from public.shop_reviews v where v.request_id = r.id),
    'can_review', r.status = 'done'
      and coalesce(r.status_at, r.updated_at) > now() - interval '60 days'
      and s.user_id is distinct from r.user_id
      and not exists (select 1 from public.shop_reviews v where v.request_id = r.id)
  ) || case when p_staff then jsonb_build_object(
    'name', r.name,
    'phone', r.phone,
    'lang', r.lang,
    'seller_phone', s.phone,
    'tour', (select jsonb_build_object('slug', t.slug, 'title', t.title) from public.tours t where t.id = r.tour_id)
  ) else '{}'::jsonb end
  from public.shop_sellers s
  left join public.shop_items i on i.id = r.item_id
  where s.id = r.seller_id
$$;

-- The rating and the text of a review, checked: 1–5 stars; no text, or 20–2000 characters.
create or replace function public.shop_review_check(p_rating integer, p_text text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  _text text := nullif(btrim(coalesce(p_text, '')), '');
begin
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'shop_review_invalid_rating: Поставьте оценку от 1 до 5' using errcode = '22023', hint = 'review_invalid_rating';
  end if;
  if _text is not null and char_length(_text) not between 20 and 2000 then
    raise exception 'shop_review_invalid_text: Текст отзыва — от 20 до 2000 символов' using errcode = '22023', hint = 'review_invalid_text';
  end if;
  return _text;
end
$$;

-- A traveller rates the shop by their own request. The shop learns it in
-- Telegram. Returns the review's id.
create or replace function public.submit_shop_review(
  p_request uuid, p_rating integer, p_text text default null, p_lang text default 'ru')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _r public.shop_requests;
  _s public.shop_sellers;
  _text text;
  _chat bigint;
  _id uuid;
begin
  select * into _r from public.shop_requests r where r.id = p_request and r.user_id = _uid for update;
  if not found then
    raise exception 'shop_review_request_not_found: Заявка не найдена' using errcode = 'P0002', hint = 'review_request_not_found';
  end if;
  select * into _s from public.shop_sellers s where s.id = _r.seller_id;
  if _s.user_id = _uid then
    raise exception 'shop_review_own: Нельзя оценить собственный магазин' using errcode = '42501', hint = 'review_own';
  end if;
  if _r.status <> 'done' then
    raise exception 'shop_review_not_done: Отзыв можно оставить после того, как вещь выдали'
      using errcode = '42501', hint = 'review_not_done';
  end if;
  if coalesce(_r.status_at, _r.updated_at) < now() - interval '60 days' then
    raise exception 'shop_review_too_late: Срок, когда можно оставить отзыв, истёк' using errcode = '42501', hint = 'review_too_late';
  end if;
  if exists (select 1 from public.shop_reviews v where v.request_id = _r.id) then
    raise exception 'shop_review_duplicate: Вы уже оставили отзыв по этой заявке' using errcode = '23505', hint = 'review_duplicate';
  end if;
  _text := public.shop_review_check(p_rating, p_text);

  insert into public.shop_reviews (request_id, seller_id, user_id, item_title, rating, text, lang)
  values (_r.id, _r.seller_id, _uid, _r.item_title, p_rating, _text, public.shop_lang(p_lang))
  returning id into _id;

  -- To the shop: its group chat, or its account's Telegram.
  _chat := coalesce(_s.telegram_chat_id, public.shop_chat_of(_s.user_id));
  if _chat is not null then
    insert into public.telegram_shop_notifications (dedupe_key, kind, request_id, user_id, chat_id, lang, data)
    values ('shop_review:' || _id, 'shop_review_new', _r.id, _s.user_id, _chat, 'ru',
      jsonb_build_object('review_id', _id, 'rating', p_rating, 'text', _text, 'item_title', _r.item_title,
        'seller_name', _s.name, 'seller_slug', _s.slug))
    on conflict (dedupe_key) do nothing;
  end if;
  return _id;
exception when unique_violation then
  raise exception 'shop_review_duplicate: Вы уже оставили отзыв по этой заявке' using errcode = '23505', hint = 'review_duplicate';
end
$$;

-- The author changes their review within 7 days.
create or replace function public.update_shop_review(p_id uuid, p_rating integer, p_text text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _v public.shop_reviews;
  _text text;
begin
  select * into _v from public.shop_reviews v where v.id = p_id and v.user_id = _uid for update;
  if not found then
    raise exception 'shop_review_not_found: Отзыв не найден' using errcode = 'P0002', hint = 'review_not_found';
  end if;
  if _v.created_at < now() - interval '7 days' then
    raise exception 'shop_review_edit_too_late: Срок, когда можно изменить отзыв, истёк'
      using errcode = '42501', hint = 'review_edit_too_late';
  end if;
  _text := public.shop_review_check(p_rating, p_text);
  update public.shop_reviews set rating = p_rating, text = _text, updated_at = now() where id = p_id;
end
$$;

-- Anyone signed in reports a review that is on the site: once, with a reason
-- («other» needs a comment).
create or replace function public.report_shop_review(p_id uuid, p_reason text, p_comment text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _comment text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  if not exists (select 1 from public.shop_reviews v where v.id = p_id and v.status = 'published') then
    raise exception 'shop_review_not_found: Отзыв не найден' using errcode = 'P0002', hint = 'review_not_found';
  end if;
  if p_reason is null or p_reason not in ('insult', 'spam', 'off_topic', 'other') then
    raise exception 'shop_report_invalid_reason: Выберите причину жалобы' using errcode = '22023', hint = 'report_invalid_reason';
  end if;
  if p_reason = 'other' and _comment is null then
    raise exception 'shop_report_comment_required: Опишите, что не так' using errcode = '22023', hint = 'report_comment_required';
  end if;
  if char_length(coalesce(_comment, '')) > 1000 then
    raise exception 'shop_report_comment_too_long: Комментарий слишком длинный' using errcode = '22023', hint = 'report_comment_too_long';
  end if;
  insert into public.shop_review_reports (review_id, reporter_id, reason, comment)
  values (p_id, _uid, p_reason, _comment);
exception when unique_violation then
  raise exception 'shop_report_duplicate: Вы уже пожаловались на этот отзыв' using errcode = '23505', hint = 'report_duplicate';
end
$$;

-- ---------- «Мой магазин» → «Отзывы» ----------
-- The shop's reviews that are on the site, the newest first, with the
-- author's first name and whether this account has reported each.
create or replace function public.seller_shop_reviews()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _s public.shop_sellers := public.shop_my_seller(false);
begin
  return jsonb_build_object(
    'rating_avg', _s.rating_avg,
    'rating_count', _s.rating_count,
    'reviews', coalesce((
      select jsonb_agg(public.shop_review_json(x.r) || jsonb_build_object(
        'reported', exists (select 1 from public.shop_review_reports p
          where p.review_id = (x.r).id and p.reporter_id = auth.uid())
      ) order by (x.r).created_at desc, (x.r).id)
      from (
        select r from public.shop_reviews r
        where r.seller_id = _s.id and r.status = 'published'
        order by r.created_at desc, r.id
        limit 300
      ) x
    ), '[]'::jsonb));
end
$$;

-- The shop answers a review of its own: once, 1–1000 characters.
create or replace function public.seller_reply_shop_review(p_id uuid, p_reply text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _s public.shop_sellers := public.shop_my_seller(true);
  _v public.shop_reviews;
  _reply text := btrim(coalesce(p_reply, ''));
begin
  select * into _v from public.shop_reviews v
  where v.id = p_id and v.seller_id = _s.id and v.status = 'published'
  for update;
  if not found then
    raise exception 'shop_review_not_found: Отзыв не найден' using errcode = 'P0002', hint = 'review_not_found';
  end if;
  if _v.reply is not null then
    raise exception 'shop_reply_duplicate: Ответ на этот отзыв уже есть' using errcode = '23505', hint = 'reply_duplicate';
  end if;
  if char_length(_reply) < 1 or char_length(_reply) > 1000 then
    raise exception 'shop_reply_invalid_text: Ответ — от 1 до 1000 символов' using errcode = '22023', hint = 'reply_invalid_text';
  end if;
  update public.shop_reviews set reply = _reply, replied_at = now(), updated_at = now() where id = p_id;
end
$$;

-- ---------- the staff: administrators and moderators ----------
-- What waits in /admin/shop: travellers' requests nobody answered, sellers'
-- applications, things for moderation and reports on reviews. Zeros for
-- anyone else.
create or replace function public.staff_shop_counts()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when coalesce(public.is_moderator(), false) then jsonb_build_object(
    'requests', (select count(*) from public.shop_requests r where r.status = 'new'),
    'applications', (select count(*) from public.shop_seller_applications a where a.status = 'new'),
    'items', (select count(*) from public.shop_items i where i.status = 'pending' or i.edit_status = 'pending'),
    'reports', (select count(*) from public.shop_review_reports p where p.status = 'new'))
  else jsonb_build_object('requests', 0, 'applications', 0, 'items', 0, 'reports', 0) end
$$;

-- Everything /admin/shop shows: the shops, the categories and the things,
-- hidden ones too, and how much waits.
create or replace function public.admin_shop_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
begin
  return jsonb_build_object(
    'sellers', coalesce((
      select jsonb_agg(to_jsonb(s) || jsonb_build_object(
        'items', (select count(*) from public.shop_items i where i.seller_id = s.id),
        'account', (select coalesce('@' || p.username, u.email::text)
          from public.profiles p join auth.users u on u.id = p.id where p.id = s.user_id),
        'telegram_ready', coalesce(s.telegram_chat_id, public.shop_chat_of(s.user_id)) is not null
      ) order by s.sort_order, s.name)
      from public.shop_sellers s), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(to_jsonb(c) || jsonb_build_object(
        'items', (select count(*) from public.shop_items i where i.category_id = c.id)
      ) order by c.sort_order, c.name_ru)
      from public.shop_categories c), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(to_jsonb(i) || jsonb_build_object(
        'seller_name', s.name, 'seller_slug', s.slug, 'category_name', c.name_ru,
        'views_30', (select coalesce(sum(d.views), 0) from public.shop_daily_stats d
          where d.item_id = i.id and d.day > current_date - 30),
        'requests_30', (select coalesce(sum(d.requests), 0) from public.shop_daily_stats d
          where d.item_id = i.id and d.day > current_date - 30),
        'whatsapp_30', (select coalesce(sum(d.whatsapp), 0) from public.shop_daily_stats d
          where d.item_id = i.id and d.day > current_date - 30)
      ) order by s.sort_order, s.name, i.sort_order, i.created_at desc)
      from public.shop_items i
      join public.shop_sellers s on s.id = i.seller_id
      join public.shop_categories c on c.id = i.category_id), '[]'::jsonb),
    'new_requests', (select count(*) from public.shop_requests r where r.status = 'new'),
    'new_applications', (select count(*) from public.shop_seller_applications a where a.status = 'new'),
    'pending_items', (select count(*) from public.shop_items i where i.status = 'pending' or i.edit_status = 'pending'),
    'new_reports', (select count(*) from public.shop_review_reports p where p.status = 'new')
  );
end
$$;

-- Reports on reviews, new ones first: all or of one status. Each with its
-- review (hidden or not), the shop and who reported.
create or replace function public.staff_shop_review_reports(p_status text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id,
      'status', p.status,
      'reason', p.reason,
      'comment', p.comment,
      'created_at', p.created_at,
      'reporter', (select coalesce(nullif(btrim(coalesce(u.name, '')), ''), '@' || u.username)
        from public.profiles u where u.id = p.reporter_id),
      'review', public.shop_review_json(v) || jsonb_build_object('status', v.status),
      'seller_name', s.name,
      'seller_slug', s.slug
    ) order by (p.status = 'new') desc, p.created_at desc, p.id)
    from (
      select x.* from public.shop_review_reports x
      where p_status is null or x.status = p_status
      order by (x.status = 'new') desc, x.created_at desc, x.id
      limit 300
    ) p
    join public.shop_reviews v on v.id = p.review_id
    join public.shop_sellers s on s.id = v.seller_id
  ), '[]'::jsonb);
end
$$;

-- Hides a review (its new reports are resolved) or shows it again. A hidden
-- review leaves the site and the shop's rating.
create or replace function public.staff_set_shop_review_hidden(p_id uuid, p_hidden boolean, p_comment text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _v public.shop_reviews;
  _new text := case when p_hidden then 'hidden' else 'published' end;
  _comment text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  select * into _v from public.shop_reviews v where v.id = p_id for update;
  if not found or p_hidden is null then
    raise exception 'shop_review_not_found: Отзыв не найден' using errcode = 'P0002', hint = 'review_not_found';
  end if;
  if char_length(coalesce(_comment, '')) > 500 then
    raise exception 'shop_comment_too_long: Комментарий — не больше 500 символов' using errcode = '22023', hint = 'invalid_comment';
  end if;
  if _v.status = _new then
    raise exception 'shop_review_same_status: У отзыва уже этот статус. Обновите страницу'
      using errcode = '22023', hint = 'review_same_status';
  end if;
  update public.shop_reviews set status = _new, updated_at = now() where id = p_id;
  if p_hidden then
    update public.shop_review_reports
    set status = 'resolved', resolved_by = _uid, resolved_at = now()
    where review_id = p_id and status = 'new';
  end if;
  perform public.log_admin_action(
    case when p_hidden then 'shop.review.hide' else 'shop.review.show' end, 'shop_review', p_id,
    jsonb_build_object('status', _v.status),
    jsonb_strip_nulls(jsonb_build_object('status', _new, 'comment', _comment)));
end
$$;

-- Dismisses a report: the review stays on the site.
create or replace function public.staff_dismiss_shop_review_report(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _p public.shop_review_reports;
begin
  select * into _p from public.shop_review_reports p where p.id = p_id for update;
  if not found then
    raise exception 'shop_report_not_found: Жалоба не найдена' using errcode = 'P0002', hint = 'report_not_found';
  end if;
  if _p.status <> 'new' then
    raise exception 'shop_report_handled: Жалоба уже рассмотрена. Обновите страницу'
      using errcode = '22023', hint = 'report_handled';
  end if;
  update public.shop_review_reports
  set status = 'dismissed', resolved_by = _uid, resolved_at = now()
  where id = p_id;
  perform public.log_admin_action('shop.report.dismiss', 'shop_review_report', p_id,
    jsonb_build_object('status', _p.status, 'review_id', _p.review_id, 'reason', _p.reason),
    jsonb_build_object('status', 'dismissed'));
end
$$;

-- ---------- rights ----------
revoke all on function public.shop_rating_recalc(uuid) from public, anon, authenticated;
revoke all on function public.shop_reviews_recalc() from public, anon, authenticated;
revoke all on function public.shop_review_json(public.shop_reviews) from public, anon, authenticated;
revoke all on function public.shop_review_check(integer, text) from public, anon, authenticated;
revoke all on function public.shop_item_card(public.shop_items, public.shop_sellers, public.shop_categories, text) from public, anon, authenticated;
revoke all on function public.shop_seller_card(public.shop_sellers, text) from public, anon, authenticated;
revoke all on function public.shop_request_json(public.shop_requests, text, boolean) from public, anon, authenticated;

revoke all on function public.get_shop_seller(text, text) from public;
grant execute on function public.get_shop_seller(text, text) to anon, authenticated, service_role;

revoke all on function public.submit_shop_review(uuid, integer, text, text) from public, anon;
revoke all on function public.update_shop_review(uuid, integer, text) from public, anon;
revoke all on function public.report_shop_review(uuid, text, text) from public, anon;
revoke all on function public.seller_shop_reviews() from public, anon;
revoke all on function public.seller_reply_shop_review(uuid, text) from public, anon;
revoke all on function public.staff_shop_counts() from public, anon;
revoke all on function public.admin_shop_overview() from public, anon;
revoke all on function public.staff_shop_review_reports(text) from public, anon;
revoke all on function public.staff_set_shop_review_hidden(uuid, boolean, text) from public, anon;
revoke all on function public.staff_dismiss_shop_review_report(uuid) from public, anon;
grant execute on function public.submit_shop_review(uuid, integer, text, text) to authenticated;
grant execute on function public.update_shop_review(uuid, integer, text) to authenticated;
grant execute on function public.report_shop_review(uuid, text, text) to authenticated;
grant execute on function public.seller_shop_reviews() to authenticated;
grant execute on function public.seller_reply_shop_review(uuid, text) to authenticated;
grant execute on function public.staff_shop_counts() to authenticated;
grant execute on function public.admin_shop_overview() to authenticated;
grant execute on function public.staff_shop_review_reports(text) to authenticated;
grant execute on function public.staff_set_shop_review_hidden(uuid, boolean, text) to authenticated;
grant execute on function public.staff_dismiss_shop_review_report(uuid) to authenticated;
