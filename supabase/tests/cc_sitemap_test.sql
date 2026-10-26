-- Tests for the public pages and their languages:
-- supabase/migrations/20261026200000_cc_sitemap.sql (docs/seo.md).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_sitemap_test.sql
--
-- One transaction, rolled back at the end. Each check prints «PASS …».

begin;

create function pg_temp.act_as_anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.act_as_system() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.check(_ok boolean, _name text) returns void language plpgsql as $$
begin
  if _ok is distinct from true then
    raise exception 'FAIL: %', _name;
  end if;
  raise notice 'PASS %', _name;
end $$;

-- The languages of a page as a guest sees them; null when it is not listed.
create function pg_temp.langs(_kind text, _slug text, _one boolean default false) returns text
language sql as $$
  select array_to_string(langs, ',')
  from public.sitemap_entries(_kind, case when _one then _slug end)
  where slug = _slug
$$;

-- ---------- fixtures ----------
-- Organizers: A and B active, C blocked.
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('5e000000-0000-0000-0000-000000000001', 'org-a@cc-seo.kg', '{"name": "Орг А"}', now()),
  ('5e000000-0000-0000-0000-000000000002', 'org-b@cc-seo.kg', '{"name": "Орг Б"}', now()),
  ('5e000000-0000-0000-0000-000000000003', 'org-c@cc-seo.kg', '{"name": "Орг В"}', now());
update public.profiles set status = 'blocked' where id = '5e000000-0000-0000-0000-000000000003';

insert into public.organizer_profiles (id, user_id, slug, display_name, description) values
  ('5e100000-0000-0000-0000-000000000001', '5e000000-0000-0000-0000-000000000001', 'cc-seo-a', 'Орг А', 'Конные туры у Сон-Куля.'),
  ('5e100000-0000-0000-0000-000000000002', '5e000000-0000-0000-0000-000000000002', 'cc-seo-b', 'Орг Б', null),
  ('5e100000-0000-0000-0000-000000000003', '5e000000-0000-0000-0000-000000000003', 'cc-seo-c', 'Орг В', null);
-- A: an English description, a Kyrgyz one left empty.
insert into public.organizer_translations (organizer_id, lang, description) values
  ('5e100000-0000-0000-0000-000000000001', 'en', 'Horse treks near Son-Kul.'),
  ('5e100000-0000-0000-0000-000000000001', 'ky', '   ');

-- Tours of A: one without translations, one with an organizer's English and an
-- automatic Kyrgyz version, one written in English with a Kyrgyz version; a
-- draft and a deleted one. A published tour of the blocked C.
insert into public.tours (id, organizer_id, slug, title, price_kgs, status, published_at, deleted_at, original_language) values
  ('5e200000-0000-0000-0000-000000000001', '5e100000-0000-0000-0000-000000000001', 'cc-seo-plain', 'Тур', 1000, 'published', now(), null, 'ru'),
  ('5e200000-0000-0000-0000-000000000002', '5e100000-0000-0000-0000-000000000001', 'cc-seo-translated', 'Тур 2', 1000, 'published', now(), null, 'ru'),
  ('5e200000-0000-0000-0000-000000000003', '5e100000-0000-0000-0000-000000000001', 'cc-seo-english', 'Tour 3', 1000, 'published', now(), null, 'en'),
  ('5e200000-0000-0000-0000-000000000004', '5e100000-0000-0000-0000-000000000001', 'cc-seo-draft', 'Черновик', 1000, 'draft', null, null, 'ru'),
  ('5e200000-0000-0000-0000-000000000005', '5e100000-0000-0000-0000-000000000001', 'cc-seo-deleted', 'Удалён', 1000, 'published', now(), now(), 'ru'),
  ('5e200000-0000-0000-0000-000000000006', '5e100000-0000-0000-0000-000000000003', 'cc-seo-blocked', 'Тур В', 1000, 'published', now(), null, 'ru');
insert into public.tour_translations (tour_id, lang, title, source, updated_at) values
  ('5e200000-0000-0000-0000-000000000002', 'en', 'Tour 2', 'organizer', now() + interval '1 day'),
  ('5e200000-0000-0000-0000-000000000002', 'ky', 'Тур 2', 'auto', now()),
  ('5e200000-0000-0000-0000-000000000003', 'ky', 'Тур 3', 'organizer', now());

-- Partners: Russian and English descriptions; none; hidden; English only.
insert into public.partners (slug, name, logo_url, description_ru, description_en, description_ky, is_active, sort_order) values
  ('cc-seo-p-ru-en', 'P1', '/logo.png', 'Описание', 'Description', null, true, 901),
  ('cc-seo-p-empty', 'P2', '/logo.png', null, null, null, true, 902),
  ('cc-seo-p-hidden', 'P3', '/logo.png', 'Описание', null, null, false, 903),
  ('cc-seo-p-en', 'P4', '/logo.png', ' ', 'Description', null, true, 904);

-- Contests: an announced one with an English version, a draft.
insert into public.contests (id, slug, status, title, short_description, rules, prizes,
  announced_at, entries_open_at, entries_close_at, voting_open_at, voting_close_at, results_due_at,
  require_instagram_handle, min_photo_width, require_adult, premoderate_entries,
  min_voter_account_age_days, max_likes_per_user, comment_weight, min_comment_length)
select ('5e300000-0000-0000-0000-00000000000' || n)::uuid, 'cc-seo-c' || n, s, 'Конкурс ' || n, 'Кратко',
  'Правила', 'Призы', now(), now() + interval '1 day', now() + interval '5 days',
  now() + interval '5 days', now() + interval '10 days', now() + interval '12 days',
  false, 1600, false, true, 0, 5, 0.5, 20
from (values (1, 'announced'), (2, 'draft')) v(n, s);
insert into public.contest_translations (contest_id, lang, title) values
  ('5e300000-0000-0000-0000-000000000001', 'en', 'Contest 1');

select pg_temp.act_as_anon();

-- ---------- 1) who sees what ----------
select pg_temp.check(
  (select count(*) from public.sitemap_entries('tour') where slug like 'cc-seo-%') = 3,
  '1) a guest gets the three published tours of the active organizer');
select pg_temp.check(
  pg_temp.langs('tour', 'cc-seo-draft') is null and pg_temp.langs('tour', 'cc-seo-deleted') is null
    and pg_temp.langs('tour', 'cc-seo-blocked') is null,
  '1) no draft, deleted tour or tour of a blocked organizer');
select pg_temp.check(
  pg_temp.langs('organizer', 'cc-seo-a') is not null and pg_temp.langs('organizer', 'cc-seo-b') is null
    and pg_temp.langs('organizer', 'cc-seo-c') is null,
  '1) the list has organizers with a published tour, not the blocked one');
select pg_temp.check(
  pg_temp.langs('organizer', 'cc-seo-b', true) is not null and pg_temp.langs('organizer', 'cc-seo-c', true) is null,
  '1) one organizer by slug: also without tours, never the blocked one');
select pg_temp.check(
  pg_temp.langs('partner', 'cc-seo-p-hidden') is null and pg_temp.langs('partner', 'cc-seo-p-ru-en') is not null,
  '1) shown partners only');
select pg_temp.check(
  pg_temp.langs('contest', 'cc-seo-c1') is not null and pg_temp.langs('contest', 'cc-seo-c2') is null,
  '1) contests that are not drafts');
select pg_temp.check(
  (select count(distinct kind) from public.sitemap_entries() where slug like 'cc-seo-%') = 4
    and not exists (select 1 from public.sitemap_entries('tour') where kind <> 'tour'),
  '1) every kind without p_kind, one kind with it');
select pg_temp.check(
  (select count(*) from public.sitemap_entries('tour', 'cc-seo-plain')) = 1,
  '1) one page by kind and slug');

-- ---------- 2) languages ----------
select pg_temp.check(pg_temp.langs('tour', 'cc-seo-plain') = 'ru',
  '2) a tour without translations: its original language only');
select pg_temp.check(pg_temp.langs('tour', 'cc-seo-translated') = 'ru,en,ky',
  '2) organizer''s and automatic translations count');
select pg_temp.check(pg_temp.langs('tour', 'cc-seo-english') = 'en,ky',
  '2) the original language comes first');
select pg_temp.check(pg_temp.langs('organizer', 'cc-seo-a') = 'ru,en',
  '2) an organizer: the description and its non-empty translations');
select pg_temp.check(pg_temp.langs('organizer', 'cc-seo-b', true) = 'ru,en,ky',
  '2) an organizer without a description: every language');
select pg_temp.check(pg_temp.langs('partner', 'cc-seo-p-ru-en') = 'ru,en',
  '2) a partner: Russian and the filled descriptions');
select pg_temp.check(
  pg_temp.langs('partner', 'cc-seo-p-empty') = 'ru,en,ky' and pg_temp.langs('partner', 'cc-seo-p-en') = 'ru,en,ky',
  '2) a partner without a Russian description: nothing falls back, every language');
select pg_temp.check(pg_temp.langs('contest', 'cc-seo-c1') = 'ru,en',
  '2) a contest: its original and its translations');

-- ---------- 3) lastmod and demo ----------
select pg_temp.check(
  (select updated_at from public.sitemap_entries('tour', 'cc-seo-translated'))
    = (select max(updated_at) from public.tour_translations where tour_id = '5e200000-0000-0000-0000-000000000002'),
  '3) updated_at is the latest change of the tour or its translations');
select pg_temp.check(
  (select bool_and(not is_demo) from public.sitemap_entries() where slug like 'cc-seo-%'),
  '3) is_demo comes from the row');

-- ---------- 4) helper ----------
select pg_temp.act_as_system();
select pg_temp.check(public.seo_page_langs(null, null, true) = array['ru'],
  '4) no original language: Russian');
select pg_temp.check(public.seo_page_langs('ky', array['ru'], true) = array['ky', 'ru'],
  '4) the original first, then the site''s order');
select pg_temp.check(public.seo_page_langs('en', array['ky'], false) = array['en', 'ru', 'ky'],
  '4) no text to translate: every language');

rollback;
