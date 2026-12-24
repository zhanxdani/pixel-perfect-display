import { useQuery, type QueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { SiteLang } from "@/i18n";
import { continentOf, type Continent } from "@/lib/esimContinents";
import { isIphoneApp } from "@/lib/iosApp";
import { loaderRead } from "@/lib/loaderRead";
import { serverCached } from "@/lib/serverCache";

/*
 * Trips abroad — the «Вокруг света» tour type (docs/world-tours.md): the
 * route (countries and cities, nights in a city), activities and what the
 * package includes. The operator fills them in the tour form («Куда едем»);
 * the site shows them on the card and the tour page and filters the catalog
 * by them; the reference (countries, cities, activities) comes from
 * get_world_reference().
 */

const db = supabase as unknown as SupabaseClient;

/** The «Вокруг света» tour type: its slug did not change when it was renamed. */
export const WORLD_CATEGORY_SLUG = "type-agencies";

export const isWorldCategory = (c: { slug?: string | null } | null | undefined) =>
  c?.slug === WORLD_CATEGORY_SLUG;

/** Icon keys a moderator can give an activity (drawn by components/world/ActivityIcon). */
export const ACTIVITY_ICON_KEYS = [
  "beach",
  "sightseeing",
  "shopping",
  "food",
  "ski",
  "diving",
  "safari",
  "cruise",
  "theme-parks",
  "kids",
  "honeymoon",
  "wellness",
  "pilgrimage",
  "study",
  "business",
  "festivals",
  "nature",
  "sports",
  "other",
] as const;
export type ActivityIconKey = (typeof ACTIVITY_ICON_KEYS)[number];

export type MealPlan = "ro" | "bb" | "hb" | "fb" | "ai" | "uai";
export const MEAL_PLANS: readonly MealPlan[] = ["ro", "bb", "hb", "fb", "ai", "uai"];
/** «Всё включено» in the catalog and collections: ultra all inclusive counts too. */
export const isAllInclusive = (m: MealPlan | null | undefined) => m === "ai" || m === "uai";

/** The parts of the world, as on the catalog's schematic (the eSIM catalogue's grouping). */
export const WORLD_CONTINENTS = [
  "northAmerica",
  "europe",
  "asia",
  "southAmerica",
  "africa",
  "oceania",
] as const satisfies readonly Exclude<Continent, "regions">[];
export type WorldContinent = (typeof WORLD_CONTINENTS)[number];
export const isWorldContinent = (v: unknown): v is WorldContinent =>
  typeof v === "string" && (WORLD_CONTINENTS as readonly string[]).includes(v);

/** One stop of the route, in the page's language. */
export type WorldStop = {
  country: string;
  country_name: string;
  continent: WorldContinent;
  /** The reference city's slug; null — the operator's own city, or the country alone. */
  city: string | null;
  city_name: string | null;
  nights: number | null;
};

/** slug null: the operator's own activity, shown as typed. */
export type WorldActivity = { slug: string | null; icon: string | null; name: string };

/** tour_card.world and get_tour_page().world; null for a tour without any of it. */
export type TourWorld = {
  stops: WorldStop[];
  activities: WorldActivity[];
  flight: boolean;
  hotel_stars: number | null;
  meals: MealPlan | null;
  transfer: boolean;
  insurance: boolean;
};

/** The route by country, in order: «Турция — Стамбул (3), Каппадокия (2); Грузия». */
export type RouteCountry = {
  country: string;
  country_name: string;
  continent: WorldContinent;
  cities: { slug: string | null; name: string; nights: number | null }[];
};

export function routeByCountry(stops: readonly WorldStop[]): RouteCountry[] {
  const out: RouteCountry[] = [];
  for (const s of stops) {
    let last = out[out.length - 1];
    if (!last || last.country !== s.country) {
      last = {
        country: s.country,
        country_name: s.country_name,
        continent: s.continent,
        cities: [],
      };
      out.push(last);
    }
    if (s.city_name) last.cities.push({ slug: s.city, name: s.city_name, nights: s.nights });
  }
  return out;
}

/** The route's countries, once each, in order. */
export const routeCountries = (w: TourWorld | null | undefined): string[] => [
  ...new Set((w?.stops ?? []).map((s) => s.country)),
];

/** Nights of the whole route, when every city has them; null otherwise. */
export function totalNights(w: TourWorld | null | undefined): number | null {
  const stops = (w?.stops ?? []).filter((s) => s.city_name);
  if (stops.length === 0 || stops.some((s) => s.nights === null)) return null;
  return stops.reduce((n, s) => n + (s.nights ?? 0), 0);
}

/** 🇹🇷 for «TR». */
export function countryFlag(code: string): string {
  if (!/^[A-Za-z]{2}$/.test(code)) return "🌍";
  const base = 0x1f1e6 - 65;
  return String.fromCodePoint(...[...code.toUpperCase()].map((c) => base + c.charCodeAt(0)));
}

/** A country's part of the world (the catalog's schematic); null for an unknown code. */
export function worldContinentOf(code: string): WorldContinent | null {
  const c = continentOf(code);
  return isWorldContinent(c) ? c : null;
}

/** The card's and the page's world data, made safe (arrays never null, numbers as numbers). */
export function toTourWorld(raw: unknown): TourWorld | null {
  if (!raw || typeof raw !== "object") return null;
  const w = raw as Partial<TourWorld>;
  return {
    stops: (w.stops ?? []).map((s) => ({
      ...s,
      continent: isWorldContinent(s.continent)
        ? s.continent
        : (worldContinentOf(s.country) ?? "asia"),
      nights: s.nights === null || s.nights === undefined ? null : Number(s.nights),
    })),
    activities: w.activities ?? [],
    flight: !!w.flight,
    hotel_stars: w.hotel_stars ? Number(w.hotel_stars) : null,
    meals: (MEAL_PLANS as readonly string[]).includes(w.meals ?? "") ? (w.meals as MealPlan) : null,
    transfer: !!w.transfer,
    insurance: !!w.insurance,
  };
}

/* ---------------- The reference ---------------- */

export type WorldCountry = {
  code: string;
  name: string;
  name_en: string;
  continent: WorldContinent;
  /** Place in «Популярные»; null — not there. */
  popular: number | null;
  synonyms: string[];
};

export type WorldCity = {
  id: string;
  slug: string;
  country: string;
  name: string;
  name_en: string;
  popular: number | null;
  synonyms: string[];
};

export type WorldActivityRef = { id: string; slug: string; icon: string; name: string };

export type WorldReference = {
  countries: WorldCountry[];
  cities: WorldCity[];
  activities: WorldActivityRef[];
};

export const worldReferenceKey = (lang: SiteLang) => ["world-reference", lang] as const;

export function useWorldReference(lang: SiteLang = "ru", enabled = true) {
  return useQuery({
    queryKey: worldReferenceKey(lang),
    enabled,
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<WorldReference> => {
      const { data, error } = await db.rpc("get_world_reference", { p_lang: lang });
      if (error) throw error;
      return data as WorldReference;
    },
  });
}

/** Lower case, «ё» as «е», no extra spaces: for matching what people type. */
export const fold = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();

/* ---------------- The tour form ---------------- */

export type WorldDraftCity = { id: string | null; name: string; nights: string };
export type WorldDraftCountry = { code: string; cities: WorldDraftCity[] };

/** The form's «Куда едем»: countries in the route's order, each with its cities. */
export type WorldDraft = {
  countries: WorldDraftCountry[];
  activities: string[];
  custom_activities: string[];
  flight: boolean;
  transfer: boolean;
  insurance: boolean;
  /** "" or "1"–"5". */
  hotel_stars: string;
  meals: MealPlan | "";
};

export const emptyWorldDraft: WorldDraft = {
  countries: [],
  activities: [],
  custom_activities: [],
  flight: false,
  transfer: false,
  insurance: false,
  hotel_stars: "",
  meals: "",
};

/** save_tour's `world` key: a country without cities is one stop of its own. */
export function worldPayload(d: WorldDraft) {
  const stops = d.countries.flatMap((c) =>
    c.cities.length === 0
      ? [{ country: c.code }]
      : c.cities.map((city) => ({
          country: c.code,
          city_id: city.id,
          city: city.id ? null : city.name.trim(),
          nights: city.nights.trim() === "" ? null : Number(city.nights),
        })),
  );
  return {
    stops,
    activities: d.activities,
    custom_activities: d.custom_activities,
    flight: d.flight,
    transfer: d.transfer,
    insurance: d.insurance,
    hotel_stars: d.hotel_stars ? Number(d.hotel_stars) : null,
    meals: d.meals || null,
  };
}

/** Everything off: what a tour that is not «Вокруг света» sends. */
export const noWorldPayload = () => worldPayload(emptyWorldDraft);

type StopRow = {
  position: number;
  country_code: string;
  city_id: string | null;
  custom_city: string | null;
  nights: number | null;
  world_cities: { name_ru: string } | null;
};

/** The saved route, activities and package of a tour, for the form. */
export async function fetchWorldDraft(
  tourId: string,
  tour: Record<string, unknown>,
): Promise<WorldDraft> {
  const [stops, acts] = await Promise.all([
    db
      .from("tour_stops")
      .select("position, country_code, city_id, custom_city, nights, world_cities(name_ru)")
      .eq("tour_id", tourId)
      .order("position"),
    db.from("tour_activities").select("travel_activities(slug)").eq("tour_id", tourId),
  ]);
  if (stops.error) throw stops.error;
  if (acts.error) throw acts.error;
  const countries: WorldDraftCountry[] = [];
  for (const s of (stops.data ?? []) as unknown as StopRow[]) {
    let last = countries[countries.length - 1];
    if (!last || last.code !== s.country_code) {
      last = { code: s.country_code, cities: [] };
      countries.push(last);
    }
    const name = s.world_cities?.name_ru ?? s.custom_city;
    if (name)
      last.cities.push({
        id: s.city_id,
        name,
        nights: s.nights === null ? "" : String(s.nights),
      });
  }
  const meals = String(tour["meal_plan"] ?? "");
  return {
    countries,
    activities: ((acts.data ?? []) as unknown as { travel_activities: { slug: string } | null }[])
      .map((a) => a.travel_activities?.slug)
      .filter((s): s is string => !!s),
    custom_activities: (tour["custom_activities"] as string[] | null) ?? [],
    flight: !!tour["includes_flight"],
    transfer: !!tour["includes_transfer"],
    insurance: !!tour["includes_insurance"],
    hotel_stars: tour["hotel_stars"] ? String(tour["hotel_stars"]) : "",
    meals: (MEAL_PLANS as readonly string[]).includes(meals) ? (meals as MealPlan) : "",
  };
}

/* ---------------- eSIM for the route ---------------- */

/** An eSIM of the /esim catalogue for one of the route's countries. */
export type EsimOffer = { code: string; name: string; from_usd: number };

type EsimDestinations = {
  enabled: boolean;
  destinations: { code: string; packages: number; from_usd: number; countries: number }[];
};

/**
 * eSIMs for the route's countries, in its order, with their lowest price:
 * esim_destinations() — the same query (and cache) as the /esim page. Empty
 * while sales are off, still loading, or no country has one, and always in the
 * iPhone app: it sells nothing.
 */
export function useEsimOffers(stops: readonly WorldStop[]): EsimOffer[] {
  const codes = [...new Map(stops.map((s) => [s.country, s.country_name])).entries()];
  const q = useQuery({
    queryKey: ["esim", "destinations"],
    enabled: codes.length > 0 && !isIphoneApp(),
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("esim_destinations");
      if (error) throw error;
      return data as EsimDestinations;
    },
  });
  const data = q.data;
  if (!data?.enabled || isIphoneApp()) return [];
  return codes.flatMap(([code, name]) => {
    const d = data.destinations.find((x) => x.code.toUpperCase() === code && x.packages > 0);
    return d ? [{ code, name, from_usd: Number(d.from_usd) }] : [];
  });
}

/* ---------------- The admin preview ---------------- */

type PreviewStopRow = {
  country_code: string;
  custom_city: string | null;
  nights: number | null;
  world_countries: { name_ru: string; continent: string } | null;
  world_cities: { slug: string; name_ru: string } | null;
};

/**
 * A tour's route, activities and package in Russian, read from the tables
 * (the admin preview, fetchPublicTour); null when it has none of them.
 */
export async function fetchTourWorld(tourId: string): Promise<TourWorld | null> {
  const [row, stops, acts] = await Promise.all([
    db
      .from("tours")
      .select(
        "custom_activities, includes_flight, hotel_stars, meal_plan, includes_transfer, includes_insurance",
      )
      .eq("id", tourId)
      .maybeSingle(),
    db
      .from("tour_stops")
      .select(
        "country_code, custom_city, nights, world_countries(name_ru, continent), world_cities(slug, name_ru)",
      )
      .eq("tour_id", tourId)
      .order("position"),
    db
      .from("tour_activities")
      .select("travel_activities(slug, icon, name_ru, sort_order, is_active)")
      .eq("tour_id", tourId),
  ]);
  if (row.error) throw row.error;
  if (stops.error) throw stops.error;
  if (acts.error) throw acts.error;
  const tour = (row.data ?? {}) as Record<string, unknown>;
  type ActRow = {
    travel_activities: {
      slug: string;
      icon: string;
      name_ru: string;
      sort_order: number;
      is_active: boolean;
    } | null;
  };
  const activities: WorldActivity[] = [
    ...((acts.data ?? []) as unknown as ActRow[])
      .map((a) => a.travel_activities)
      .filter((a): a is NonNullable<typeof a> => !!a && a.is_active)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((a) => ({ slug: a.slug, icon: a.icon, name: a.name_ru })),
    ...((tour["custom_activities"] as string[] | null) ?? []).map((name) => ({
      slug: null,
      icon: null,
      name,
    })),
  ];
  const world = toTourWorld({
    stops: ((stops.data ?? []) as unknown as PreviewStopRow[]).map((s) => ({
      country: s.country_code,
      country_name: s.world_countries?.name_ru ?? s.country_code,
      continent: s.world_countries?.continent,
      city: s.world_cities?.slug ?? null,
      city_name: s.world_cities?.name_ru ?? s.custom_city,
      nights: s.nights,
    })),
    activities,
    flight: tour["includes_flight"],
    hotel_stars: tour["hotel_stars"],
    meals: tour["meal_plan"],
    transfer: tour["includes_transfer"],
    insurance: tour["includes_insurance"],
  });
  const empty =
    world &&
    world.stops.length === 0 &&
    world.activities.length === 0 &&
    !world.flight &&
    !world.transfer &&
    !world.insurance &&
    !world.hotel_stars &&
    !world.meals;
  return empty ? null : world;
}

/* ---------------- The home page's collections ---------------- */

export type WorldCollection = {
  id: string;
  /** The «Вокруг света» tour type: the collection's link filters the catalog by it. */
  category_id: string | null;
  name: string;
  emoji: string | null;
  countries: string[];
  continents: string[];
  activities: string[];
  flight: boolean;
  all_inclusive: boolean;
  tours_count: number;
  cover_url: string | null;
};

export const worldCollectionsKey = (lang: SiteLang) => ["world-collections", lang] as const;

export async function fetchWorldCollections(lang: SiteLang): Promise<WorldCollection[]> {
  const { data, error } = await db.rpc("get_world_collections", { p_lang: lang });
  if (error) throw error;
  return toWorldCollections(data);
}

/** get_world_collections' JSON with numbers as numbers (also from get_home_page). */
export function toWorldCollections(data: unknown): WorldCollection[] {
  return ((data ?? []) as WorldCollection[]).map((c) => ({
    ...c,
    tours_count: Number(c.tours_count ?? 0),
  }));
}

const COLLECTIONS_TIMEOUT_MS = 1500;
const COLLECTIONS_STALE_MS = 5 * 60_000;

/** For the home page's loader: the collections in the server's HTML; null — the page reads them. */
export async function loadWorldCollections(
  lang: SiteLang,
  queryClient?: QueryClient,
): Promise<WorldCollection[] | null> {
  return loaderRead({
    queryClient,
    queryKey: worldCollectionsKey(lang),
    read: () => serverCached(`world-collections:${lang}`, () => fetchWorldCollections(lang)),
    timeoutMs: COLLECTIONS_TIMEOUT_MS,
    label: "collections",
  });
}

export function useWorldCollections(
  lang: SiteLang,
  initial?: WorldCollection[] | null | undefined,
) {
  return useQuery({
    queryKey: worldCollectionsKey(lang),
    queryFn: () => fetchWorldCollections(lang),
    staleTime: COLLECTIONS_STALE_MS,
    ...(initial ? { initialData: initial } : {}),
  });
}

/** The catalog search a collection opens: «Вокруг света» and its rule. */
export function collectionSearch(c: WorldCollection) {
  const list = (v: string[]) => (v.length ? v.join(",") : undefined);
  const search: Record<string, string | boolean | undefined> = {
    category: c.category_id ?? undefined,
    continent: list(c.continents),
    country: list(c.countries),
    activity: list(c.activities),
    flight: c.flight || undefined,
    meals: c.all_inclusive ? "ai" : undefined,
  };
  return Object.fromEntries(Object.entries(search).filter(([, v]) => v !== undefined)) as {
    category?: string;
    continent?: string;
    country?: string;
    activity?: string;
    flight?: boolean;
    meals?: "ai";
  };
}
