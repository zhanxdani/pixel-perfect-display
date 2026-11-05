import type { Robots } from "@/lib/seo";
import type { CatalogTour } from "@/lib/tours";
import { fold, isAllInclusive, isWorldContinent, type WorldContinent } from "@/lib/world";
import type { TourCardFormat } from "@/types/carousels";

/**
 * Catalog URL parameters (/tours?…) and filtering.
 *
 * Besides q, region and sort, the home carousels' «see all» links
 * (see_all_query from get_home_feed) use category, max_hours, min_reviews,
 * promoted and sort=rating, and region can list several ids. The /tours page
 * reads all of them through parseCatalogSearch + filterCatalogTours, so a
 * «see all» link shows the same tours as its carousel (docs/carousels.md).
 * The catalog's own filters add min_hours, price_min / price_max, format and
 * min_rating (docs/catalog.md); trips abroad («Вокруг света») — continent,
 * country, city, activity, flight and meals (docs/world-tours.md).
 */

export type CatalogSort = "new" | "price_asc" | "price_desc" | "rating" | "popular";

export type CatalogSearch = {
  /** Text search in the title, short description and location names. */
  q?: string;
  /** Region ids, comma-separated in the URL: region=<id>,<id>. */
  region?: string;
  /** Category id. */
  category?: string;
  /** Duration from this many hours (2–3 days: 25). */
  min_hours?: number;
  /** Duration up to this many hours (one-day trips: 24). */
  max_hours?: number;
  /** Price per person from / up to, in som. */
  price_min?: number;
  price_max?: number;
  format?: TourCardFormat;
  /** Average rating from this value (4.5); tours without reviews are left out. */
  min_rating?: number;
  /** At least this many reviews. */
  min_reviews?: number;
  /** Active promotions only. */
  promoted?: boolean;
  /** Trips abroad: parts of the world, comma-separated (asia,europe). */
  continent?: string;
  /** Country codes, comma-separated: country=TR,GE. */
  country?: string;
  /** Reference city slugs, comma-separated: city=istanbul,antalya. */
  city?: string;
  /** Activity slugs, comma-separated: activity=beach,shopping. */
  activity?: string;
  /** With the flight included. */
  flight?: boolean;
  /** "ai": all inclusive (ultra too). */
  meals?: "ai";
  sort?: CatalogSort;
};

const SORTS: readonly CatalogSort[] = ["new", "price_asc", "price_desc", "rating", "popular"];

const positiveInt = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

const positiveNumber = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/**
 * The duration choices of the catalog's filters (docs/catalog.md): each sets
 * min_hours / max_hours. A «see all» link's max_hours=24 is «one day».
 */
export const DURATIONS = [
  { id: "short", max_hours: 4 },
  { id: "day", max_hours: 24 },
  { id: "days", min_hours: 25, max_hours: 72 },
  { id: "long", min_hours: 73 },
] as const;

export type DurationId = (typeof DURATIONS)[number]["id"];

/** The duration choice the search matches exactly, or null. */
export function durationOf(s: CatalogSearch): DurationId | null {
  const d = DURATIONS.find(
    (d) =>
      ("min_hours" in d ? d.min_hours : undefined) === s.min_hours &&
      ("max_hours" in d ? d.max_hours : undefined) === s.max_hours,
  );
  return d ? d.id : null;
}

/** The search change for a duration choice (null: any duration). */
export function durationPatch(
  id: DurationId | null,
): Pick<CatalogSearch, "min_hours" | "max_hours"> {
  const d = DURATIONS.find((d) => d.id === id);
  return {
    min_hours: d && "min_hours" in d ? d.min_hours : undefined,
    max_hours: d && "max_hours" in d ? d.max_hours : undefined,
  } as Pick<CatalogSearch, "min_hours" | "max_hours">;
}

/** A change to the search: undefined takes a parameter out of the URL. */
export type CatalogSearchPatch = { [K in keyof CatalogSearch]?: CatalogSearch[K] | undefined };

/** The region ids of a search (region=<id>,<id>). */
export const regionIds = (s: CatalogSearch) =>
  (s.region ?? "")
    .split(",")
    .map((r) => r.trim())
    .filter(Boolean);

/** Region ids with one added or taken away; undefined when none is left. */
export function toggleRegion(s: CatalogSearch, id: string): string | undefined {
  const ids = regionIds(s);
  const next = ids.includes(id) ? ids.filter((r) => r !== id) : [...ids, id];
  return next.length ? next.join(",") : undefined;
}

/** The values of a comma-separated parameter. */
export const listParam = (v: string | undefined) =>
  (v ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/** A comma-separated parameter with a value added or taken away; undefined when none is left. */
export function toggleListParam(v: string | undefined, value: string): string | undefined {
  const list = listParam(v);
  const next = list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
  return next.length ? next.join(",") : undefined;
}

/** The filters of trips abroad off (leaving «Вокруг света»). */
export const clearWorld = (): CatalogSearchPatch => ({
  continent: undefined,
  country: undefined,
  city: undefined,
  activity: undefined,
  flight: undefined,
  meals: undefined,
});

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
  const minHours = positiveInt(raw["min_hours"]);
  if (minHours) out.min_hours = minHours;
  const maxHours = positiveInt(raw["max_hours"]);
  if (maxHours) out.max_hours = maxHours;
  const priceMin = positiveInt(raw["price_min"]);
  if (priceMin) out.price_min = priceMin;
  const priceMax = positiveInt(raw["price_max"]);
  if (priceMax) out.price_max = priceMax;
  const format = raw["format"];
  if (format === "group" || format === "individual") out.format = format;
  const minRating = positiveNumber(raw["min_rating"]);
  if (minRating && minRating <= 5) out.min_rating = minRating;
  const minReviews = positiveInt(raw["min_reviews"]);
  if (minReviews) out.min_reviews = minReviews;
  if (raw["promoted"] === "1" || raw["promoted"] === 1 || raw["promoted"] === true)
    out.promoted = true;
  const continents = listParam(str("continent")).filter(isWorldContinent);
  if (continents.length) out.continent = [...new Set(continents)].join(",");
  const countries = listParam(str("country")?.toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c));
  if (countries.length) out.country = [...new Set(countries)].join(",");
  const slugs = (k: string) => [
    ...new Set(listParam(str(k)?.toLowerCase()).filter((c) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(c))),
  ];
  const cities = slugs("city");
  if (cities.length) out.city = cities.join(",");
  const activities = slugs("activity");
  if (activities.length) out.activity = activities.join(",");
  if (raw["flight"] === "1" || raw["flight"] === 1 || raw["flight"] === true) out.flight = true;
  if (raw["meals"] === "ai") out.meals = "ai";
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

/** The catalog's filters, each of them one or a few search parameters. */
export type CatalogFilter =
  | "q"
  | "region"
  | "category"
  | "continent"
  | "country"
  | "city"
  | "activity"
  | "flight"
  | "meals"
  | "duration"
  | "price"
  | "format"
  | "rating"
  | "reviews"
  | "promoted";

/** What each filter keeps in the URL (to remove one: set these to undefined). */
export const FILTER_PARAMS: Record<CatalogFilter, (keyof CatalogSearch)[]> = {
  q: ["q"],
  region: ["region"],
  category: ["category"],
  continent: ["continent"],
  country: ["country"],
  city: ["city"],
  activity: ["activity"],
  flight: ["flight"],
  meals: ["meals"],
  duration: ["min_hours", "max_hours"],
  price: ["price_min", "price_max"],
  format: ["format"],
  rating: ["min_rating"],
  reviews: ["min_reviews"],
  promoted: ["promoted"],
};

/** The filters a search uses, in the order the page shows them. */
export function activeFilters(s: CatalogSearch): CatalogFilter[] {
  return (Object.keys(FILTER_PARAMS) as CatalogFilter[]).filter((f) =>
    FILTER_PARAMS[f].some((k) => s[k] !== undefined && s[k] !== ""),
  );
}

/** The search without some filters. */
export function withoutFilters(s: CatalogSearch, filters: CatalogFilter[]): CatalogSearch {
  const out: CatalogSearch = { ...s };
  for (const f of filters) for (const k of FILTER_PARAMS[f]) delete out[k];
  return out;
}

/** Every filter's parameters set to undefined (the search text stays). */
export function clearAll(): CatalogSearchPatch {
  return {
    region: undefined,
    category: undefined,
    min_hours: undefined,
    max_hours: undefined,
    price_min: undefined,
    price_max: undefined,
    format: undefined,
    min_rating: undefined,
    min_reviews: undefined,
    promoted: undefined,
    ...clearWorld(),
  };
}

/** Whether a tour passes the search's filters (all of them, or all but `except`). */
export function tourMatches(t: CatalogTour, s: CatalogSearch, except?: CatalogFilter): boolean {
  const on = (f: CatalogFilter) => f !== except;
  const q = on("q") ? (s.q ?? "").trim().toLowerCase() : "";
  const regions = on("region") ? regionIds(s) : [];
  const continents = on("continent") ? listParam(s.continent) : [];
  const countries = on("country") ? listParam(s.country) : [];
  const cities = on("city") ? listParam(s.city) : [];
  const activities = on("activity") ? listParam(s.activity) : [];
  const stops = t.world?.stops ?? [];
  return (
    (regions.length === 0 || t.region_ids.some((id) => regions.includes(id))) &&
    (continents.length === 0 || stops.some((x) => continents.includes(x.continent))) &&
    (countries.length === 0 || stops.some((x) => countries.includes(x.country))) &&
    (cities.length === 0 || stops.some((x) => !!x.city && cities.includes(x.city))) &&
    (activities.length === 0 ||
      (t.world?.activities ?? []).some((a) => !!a.slug && activities.includes(a.slug))) &&
    (!on("flight") || !s.flight || !!t.world?.flight) &&
    (!on("meals") || !s.meals || isAllInclusive(t.world?.meals)) &&
    (!on("category") || !s.category || t.category_ids.includes(s.category)) &&
    (!on("duration") ||
      ((!s.min_hours || (t.duration_hours !== null && t.duration_hours >= s.min_hours)) &&
        (!s.max_hours || (t.duration_hours !== null && t.duration_hours <= s.max_hours)))) &&
    (!on("price") ||
      ((!s.price_min || t.price_kgs >= s.price_min) &&
        (!s.price_max || t.price_kgs <= s.price_max))) &&
    (!on("format") || !s.format || t.format === s.format) &&
    (!on("rating") || !s.min_rating || (t.total_reviews > 0 && t.average_rating >= s.min_rating)) &&
    (!on("reviews") || !s.min_reviews || t.total_reviews >= s.min_reviews) &&
    (!on("promoted") || !s.promoted || t.is_promoted) &&
    (!q ||
      t.title.toLowerCase().includes(q) ||
      (t.short_description ?? "").toLowerCase().includes(q) ||
      t.location_names.some((n) => n.toLowerCase().includes(q)) ||
      worldMatches(t, q))
  );
}

/** A trip abroad's countries, cities and activities match the search text. */
function worldMatches(t: CatalogTour, q: string) {
  if (!t.world) return false;
  const f = fold(q);
  return (
    t.world.stops.some(
      (x) => fold(x.country_name).includes(f) || (!!x.city_name && fold(x.city_name).includes(f)),
    ) || t.world.activities.some((a) => fold(a.name).includes(f))
  );
}

/** Names of the catalog's countries, cities and activities, for chips (in the page's language). */
export type WorldNames = {
  countries: Map<string, { name: string; continent: WorldContinent }>;
  cities: Map<string, { name: string; country: string }>;
  activities: Map<string, { name: string; icon: string | null }>;
};

export function worldNames(tours: readonly CatalogTour[]): WorldNames {
  const out: WorldNames = { countries: new Map(), cities: new Map(), activities: new Map() };
  for (const t of tours) {
    for (const x of t.world?.stops ?? []) {
      if (!out.countries.has(x.country))
        out.countries.set(x.country, { name: x.country_name, continent: x.continent });
      if (x.city && x.city_name && !out.cities.has(x.city))
        out.cities.set(x.city, { name: x.city_name, country: x.country });
    }
    for (const a of t.world?.activities ?? [])
      if (a.slug && !out.activities.has(a.slug))
        out.activities.set(a.slug, { name: a.name, icon: a.icon });
  }
  return out;
}

/**
 * Counts for the filters (docs/catalog.md): how many tours each category and
 * each region would show with the other filters as they are, and how many
 * more each active filter hides (for «few results» hints). `tours` — the
 * catalog, already narrowed by the server search where there is one.
 */
export function catalogFacets(tours: readonly CatalogTour[], s: CatalogSearch) {
  const byCategory = new Map<string, number>();
  for (const t of tours) {
    if (!tourMatches(t, s, "category")) continue;
    for (const id of t.category_ids) byCategory.set(id, (byCategory.get(id) ?? 0) + 1);
  }
  const byRegion = new Map<string, number>();
  for (const t of tours) {
    if (!tourMatches(t, s, "region")) continue;
    for (const id of new Set(t.region_ids)) byRegion.set(id, (byRegion.get(id) ?? 0) + 1);
  }
  // Trips abroad: each count with the other filters as they are.
  const tally = (f: CatalogFilter, keys: (t: CatalogTour) => (string | null)[]) => {
    const m = new Map<string, number>();
    for (const t of tours) {
      if (!tourMatches(t, s, f)) continue;
      for (const k of new Set(keys(t))) if (k) m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  };
  const byContinent = tally("continent", (t) => (t.world?.stops ?? []).map((x) => x.continent));
  const byCountry = tally("country", (t) => (t.world?.stops ?? []).map((x) => x.country));
  const byCity = tally("city", (t) => (t.world?.stops ?? []).map((x) => x.city));
  const byActivity = tally("activity", (t) => (t.world?.activities ?? []).map((a) => a.slug));
  const withFlight = tours.filter((t) => tourMatches(t, s, "flight") && t.world?.flight).length;
  const allInclusive = tours.filter(
    (t) => tourMatches(t, s, "meals") && isAllInclusive(t.world?.meals),
  ).length;
  const total = tours.filter((t) => tourMatches(t, s)).length;
  const hidden = new Map<CatalogFilter, number>();
  for (const f of activeFilters(s)) {
    if (f === "q") continue;
    hidden.set(f, tours.filter((t) => tourMatches(t, s, f)).length - total);
  }
  return {
    total,
    /** Tours of the whole catalog in each category (with no filters). */
    allByCategory: tours.reduce((m, t) => {
      for (const id of t.category_ids) m.set(id, (m.get(id) ?? 0) + 1);
      return m;
    }, new Map<string, number>()),
    byCategory,
    byRegion,
    byContinent,
    byCountry,
    byCity,
    byActivity,
    withFlight,
    allInclusive,
    hidden,
  };
}

/** Price per person of the catalog: the cheapest and the dearest tour. */
export function priceRange(tours: readonly CatalogTour[]): { min: number; max: number } | null {
  if (tours.length === 0) return null;
  const prices = tours.map((t) => t.price_kgs);
  return { min: Math.min(...prices), max: Math.max(...prices) };
}

/** What «Популярные» orders by (get_featured, docs/top-picks.md «👍 и Популярное»). */
export type CatalogPopularity = {
  popular: readonly string[];
  likes: ReadonlyMap<string, number>;
};

/**
 * The tours matching the search, in its order (default: newest first, as
 * loaded). «Популярные»: «Популярное» first in its order, then the most 👍,
 * then by rating.
 */
export function filterCatalogTours(
  tours: readonly CatalogTour[],
  s: CatalogSearch,
  popularity?: CatalogPopularity,
): CatalogTour[] {
  const list = tours.filter((t) => tourMatches(t, s));
  if (s.sort === "popular") {
    const rank = new Map((popularity?.popular ?? []).map((id, i) => [id, i]));
    const likes = (id: string) => popularity?.likes.get(id) ?? 0;
    const last = Number.MAX_SAFE_INTEGER;
    return [...list].sort(
      (a, b) =>
        (rank.get(a.id) ?? last) - (rank.get(b.id) ?? last) ||
        likes(b.id) - likes(a.id) ||
        byRating(a, b),
    );
  }
  if (s.sort === "price_asc") return [...list].sort((a, b) => a.price_kgs - b.price_kgs);
  if (s.sort === "price_desc") return [...list].sort((a, b) => b.price_kgs - a.price_kgs);
  if (s.sort === "rating") return [...list].sort(byRating);
  return list;
}
