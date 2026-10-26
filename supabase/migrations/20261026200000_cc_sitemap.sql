-- ============ seo: public pages and their languages ============
-- docs/seo.md, «Sitemap» и «Непереведённые страницы». One read for the
-- sitemaps and for the hreflang / robots of a tour, organizer, partner or
-- contest page: which public pages there are, when they last changed, and
-- which languages each one exists in — the language its text was written in
-- and every language it has a translation for (by the organizer or
-- automatic). A language whose text would fall back to another one is not a
-- page of its own. Security definer: guests cannot read
-- organizer_profiles.original_language. Read-only; data is not changed.

-- The languages of a page: the original first, then the translated ones in
-- the site's order (ru, en, ky). Without a text to translate, every language.
create or replace function public.seo_page_langs(
  p_original text, p_translated text[], p_has_text boolean
)
returns text[]
language sql
immutable
set search_path = public
as $$
  select array_agg(l order by l <> coalesce(p_original, 'ru'), array_position(array['ru', 'en', 'ky'], l))
  from unnest(array['ru', 'en', 'ky']) as l
  where l = coalesce(p_original, 'ru')
     or not coalesce(p_has_text, true)
     or l = any(coalesce(p_translated, '{}'))
$$;

-- Public pages of one kind ('tour', 'organizer', 'partner', 'contest') or of
-- all, or one page by slug. The same visibility as for a guest: published
-- tours of active organizers, active organizers (in the full list only those
-- with a published tour), shown partners, contests that are not drafts.
create or replace function public.sitemap_entries(p_kind text default null, p_slug text default null)
returns table (kind text, slug text, updated_at timestamptz, is_demo boolean, langs text[])
language sql
stable
security definer
set search_path = public
as $$
  select 'tour', t.slug,
    greatest(t.updated_at, max(tt.updated_at)), t.is_demo,
    public.seo_page_langs(t.original_language, array_agg(tt.lang) filter (where tt.lang is not null), true)
  from public.tours t
  left join public.tour_translations tt on tt.tour_id = t.id
  where coalesce(p_kind, 'tour') = 'tour'
    and (p_slug is null or t.slug = p_slug)
    and t.status = 'published' and t.deleted_at is null
    and public.is_active_organizer(t.organizer_id)
  group by t.id

  union all

  select 'organizer', o.slug,
    greatest(o.updated_at, max(ot.updated_at)), o.is_demo,
    public.seo_page_langs(
      o.original_language,
      array_agg(ot.lang) filter (where nullif(btrim(ot.description), '') is not null),
      nullif(btrim(o.description), '') is not null
    )
  from public.organizer_profiles o
  left join public.organizer_translations ot on ot.organizer_id = o.id
  where coalesce(p_kind, 'organizer') = 'organizer'
    and (p_slug is null or o.slug = p_slug)
    and public.is_active_user(o.user_id)
    and (p_slug is not null or exists (
      select 1 from public.tours t
      where t.organizer_id = o.id and t.status = 'published' and t.deleted_at is null
    ))
  group by o.id

  union all

  -- An empty description shows the Russian one (partnerDescription in src/lib/partners.ts).
  select 'partner', p.slug, p.updated_at, false,
    public.seo_page_langs(
      'ru',
      array_remove(array[
        case when nullif(btrim(p.description_en), '') is not null then 'en' end,
        case when nullif(btrim(p.description_ky), '') is not null then 'ky' end
      ], null),
      nullif(btrim(p.description_ru), '') is not null
    )
  from public.partners p
  where coalesce(p_kind, 'partner') = 'partner'
    and (p_slug is null or p.slug = p_slug)
    and p.is_active

  union all

  select 'contest', c.slug,
    greatest(c.updated_at, max(ct.updated_at)), c.is_demo,
    public.seo_page_langs(c.original_language, array_agg(ct.lang) filter (where ct.lang is not null), true)
  from public.contests c
  left join public.contest_translations ct on ct.contest_id = c.id
  where coalesce(p_kind, 'contest') = 'contest'
    and (p_slug is null or c.slug = p_slug)
    and c.status <> 'draft'
  group by c.id
$$;

revoke all on function public.sitemap_entries(text, text) from public;
grant execute on function public.sitemap_entries(text, text) to anon, authenticated;
