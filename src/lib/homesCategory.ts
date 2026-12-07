/**
 * «Дом кочевника» among the kinds of tours (docs/nomad-homes.md, «„Дом
 * кочевника“ — не вид тура»): the category `type-nomad-home` is the section of
 * homes, not a kind of tour. No tour can be put into it
 * (supabase/migrations/20261207223000_cc_nomad_homes.sql, category_is_homes),
 * so the tour form leaves it out. A module of its own, like
 * src/lib/shopCategory.ts: the form and the catalog import it without the
 * homes.
 */
export const HOMES_CATEGORY_SLUG = "type-nomad-home";

export const isHomesCategory = (c: { slug?: string | null } | null | undefined) =>
  c?.slug === HOMES_CATEGORY_SLUG;
