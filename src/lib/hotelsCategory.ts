import { useFlag } from "@/lib/siteFlags";

/**
 * «Отели» among the kinds of tours (docs/hotels-plan.md): the category
 * `type-hotels` is the place of the future section of hotels, not a kind of
 * tour. No tour can be put into it
 * (supabase/migrations/20261222130000_cc_hotels_replace_homes.sql,
 * category_is_hotels), so the tour form and the catalog leave it out, and the
 * tile of the home page leads to /hotels while the flag `hotels` is on. A
 * module of its own, like src/lib/shopCategory.ts.
 */
export const HOTELS_CATEGORY_SLUG = "type-hotels";

export const isHotelsCategory = (c: { slug?: string | null } | null | undefined) =>
  c?.slug === HOTELS_CATEGORY_SLUG;

/** «Отели» are shown to the one looking: the links, the tile, the tab. */
export const useHotelsOn = (): boolean => useFlag("hotels");
