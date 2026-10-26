import type { Robots } from "@/lib/seo";
import type { CatalogTour } from "@/lib/tours";

/**
 * Catalog URL parameters (/tours?…) and filtering.
 *
 * Besides q, region and sort, the home carousels' «see all» links
 * (see_all_query from get_home_feed) use category, max_hours, min_reviews,
 * promoted and sort=rating, and region can list several ids. The /tours page
 * reads all of them through parseCatalogSearch + filterCatalogTours, so a
 * «see all» link shows the same tours as its carousel (docs/carousels.md).
 */

export type CatalogSort = "new" | "price_asc" | "price_desc" | "rating";

export type CatalogSearch = {
  /** Text search in the title, short description and location names. */
  q?: string;
  /** Region ids, comma-separated in the URL: region=<id>,<id>. */
  region?: string;
  /** Category id. */
  category?: string;
  /** Duration up to this many hours (one-day trips: 24). */
  max_hours?: number;
  /** At least this many reviews. */
  min_reviews?: number;
  /** Active promotions only. */
  promoted?: boolean;
  sort?: CatalogSort;
};

const SORTS: readonly CatalogSort[] = ["new", "price_asc", "price_desc", "rating"];

const positiveInt = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

/** For the /tours route's validateSearch: unknown or invalid values are dropped. */
export function parseCatalogSearch(raw: Record<string, unknown>): CatalogSearch {
  const out: CatalogSearch = {};
  const str = (k: string) => {
    const v = raw[k];
    return typeof v === "string" && v.trim() ? v.trim() : undefined;
  };
  // As typed (the search box updates the URL on every key, spaces included).
  const q = raw["q"];
  if (typeof q === "string" && q.trim()) out.q = q;
  const region = str("region");
  if (region) out.region = region;
  const category = str("category");
  if (category) out.category = category;
  const maxHours = positiveInt(raw["max_hours"]);
  if (maxHours) out.max_hours = maxHours;
  const minReviews = positiveInt(raw["min_reviews"]);
  if (minReviews) out.min_reviews = minReviews;
  if (raw["promoted"] === "1" || raw["promoted"] === 1 || raw["promoted"] === true)
    out.promoted = true;
  const sort = raw["sort"];
  if (typeof sort === "string" && (SORTS as readonly string[]).includes(sort))
    out.sort = sort as CatalogSort;
  return out;
}

/**
 * robots of a catalog address (docs/seo.md, «Каталог»): the clean /tours, or
 * one region or one category, may be indexed (their canonical is /tours all
 * the same); search results and any other filter or combination are
 * noindex,follow, so filters never make an endless set of pages to index.
 */
export function catalogRobots(s: CatalogSearch): Robots {
  if (s.q) return "noindex,follow";
  const used = Object.keys(s).filter((k) => s[k as keyof CatalogSearch] !== undefined);
  if (used.length === 0) return "index,follow";
  const single =
    used.length === 1 &&
    ((used[0] === "region" && !s.region?.includes(",")) || used[0] === "category");
  return single ? "index,follow" : "noindex,follow";
}

/** Turns a see_all_query («min_reviews=3&sort=rating») into catalog search params. */
export function catalogSearchFromQuery(query: string): CatalogSearch {
  return parseCatalogSearch(Object.fromEntries(new URLSearchParams(query)));
}

const byRating = (a: CatalogTour, b: CatalogTour) =>
  b.average_rating - a.average_rating ||
  b.total_reviews - a.total_reviews ||
  (b.published_at ?? "").localeCompare(a.published_at ?? "");

/** The tours matching the search, in its order (default: newest first, as loaded). */
export function filterCatalogTours(tours: readonly CatalogTour[], s: CatalogSearch): CatalogTour[] {
  const q = (s.q ?? "").trim().toLowerCase();
  const regions = (s.region ?? "")
    .split(",")
    .map((r) => r.trim())
    .filter(Boolean);
  const list = tours.filter(
    (t) =>
      (regions.length === 0 || t.region_ids.some((id) => regions.includes(id))) &&
      (!s.category || t.category_ids.includes(s.category)) &&
      (!s.max_hours || (t.duration_hours !== null && t.duration_hours <= s.max_hours)) &&
      (!s.min_reviews || t.total_reviews >= s.min_reviews) &&
      (!s.promoted || t.is_promoted) &&
      (!q ||
        t.title.toLowerCase().includes(q) ||
        (t.short_description ?? "").toLowerCase().includes(q) ||
        t.location_names.some((n) => n.toLowerCase().includes(q))),
  );
  if (s.sort === "price_asc") return [...list].sort((a, b) => a.price_kgs - b.price_kgs);
  if (s.sort === "price_desc") return [...list].sort((a, b) => b.price_kgs - a.price_kgs);
  if (s.sort === "rating") return [...list].sort(byRating);
  return list;
}
