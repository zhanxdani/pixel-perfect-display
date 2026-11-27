/**
 * «Снаряжение» among the kinds of tours (docs/shop.md, «Снаряжение среди видов
 * туров»): the category `type-gear` (once «Все для туриста») is not a kind of
 * tour but the shop's place in the row — its tile on the home page and its
 * chip in the catalog lead to /shop. No tour can be put into it
 * (supabase/migrations/20261127100000_cc_gear_category.sql), and the tour
 * form and the catalog's filters leave it out. A module of its own: the home
 * page, the catalog and the tours' reference data import it without the shop.
 */
export const SHOP_CATEGORY_SLUG = "type-gear";

export const isShopCategory = (c: { slug?: string | null } | null | undefined) =>
  c?.slug === SHOP_CATEGORY_SLUG;
