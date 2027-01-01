import { useQuery, type QueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { regionTile, type RegionTile } from "@/components/tours/catalog/regions";
import { refName, useLang, type SiteLang } from "@/i18n";
import { fetchRegions, regionsKey } from "@/lib/organizer";
import { ratesQuery, type Rates } from "@/lib/rates";
import {
  namesOtherMoney,
  searchBook,
  smartSearch,
  understand,
  type Found,
  type SearchBook,
} from "@/lib/smartSearch";
import {
  catalogCategoriesKey,
  fetchCatalogCategories,
  fetchLocations,
  fetchTourSearch,
  locationsKey,
  useTourSearch,
  type CatalogTour,
  type LocationRow,
} from "@/lib/tours";

const HOUR = 60 * 60 * 1000;
/** How long the search waits for its lists before it does without the missing one. */
const LISTS_MS = 4000;

/** Where the middle of each region lies from Bishkek, in degrees: for places without coordinates. */
const REGION_BEARING: Record<RegionTile, number> = {
  bishkek: 0,
  chuy: 100,
  issyk: 97,
  naryn: 150,
  osh: 212,
  osh_city: 212,
  batken: 235,
  jalal: 225,
  talas: 265,
};

/** The lists as the search reads them, in the language; a missing one — the search does without it. */
function bookIn(
  lang: SiteLang,
  lists: {
    locations: LocationRow[] | undefined;
    categories: Awaited<ReturnType<typeof fetchCatalogCategories>> | undefined;
    regions: Awaited<ReturnType<typeof fetchRegions>> | undefined;
    rates: Rates | null | undefined;
  },
): SearchBook {
  const named = <T extends Parameters<typeof refName>[1]>(rows: readonly T[] | undefined) =>
    (rows ?? []).map((r) => ({ ...r, name: refName(lang, r) }));
  return searchBook({
    locations: named(lists.locations),
    categories: named(lists.categories),
    regions: (lists.regions ?? []).map((r) => {
      const tile = regionTile(r);
      return {
        id: r.id,
        bearing: tile ? REGION_BEARING[tile] : null,
        nearBishkek: tile === "bishkek" || tile === "chuy",
      };
    }),
    rates: lists.rates ?? null,
  });
}

/**
 * The places, the kinds of trips and the regions as the search reads them;
 * null until they are here. `places` — read by the page's loader; null: it
 * could not read them, they are not waited for. `money` — the text has a sum
 * in dollars, euros…: the day's rates too.
 */
function useSearchBook(
  enabled: boolean,
  places: LocationRow[] | null | undefined,
  money: boolean,
): SearchBook | null {
  const lang = useLang();
  const locations = useQuery({
    queryKey: locationsKey,
    queryFn: fetchLocations,
    staleTime: HOUR,
    enabled,
    ...(places ? { initialData: places } : {}),
  });
  const categories = useQuery({
    queryKey: catalogCategoriesKey,
    queryFn: fetchCatalogCategories,
    staleTime: 60 * 1000,
    enabled,
  });
  const regions = useQuery({
    queryKey: regionsKey,
    queryFn: fetchRegions,
    staleTime: HOUR,
    enabled,
  });
  const rates = useQuery({ ...ratesQuery, retry: 1, enabled: enabled && money });
  // A list that is late or failed once: the search does without it until it comes.
  const missing = [
    places === null ? null : locations,
    categories,
    regions,
    money ? rates : null,
  ].some((q) => q?.isPending && !q.failureCount);
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!enabled || !missing) return;
    const timer = setTimeout(() => setLate(true), LISTS_MS);
    return () => clearTimeout(timer);
  }, [enabled, missing]);
  const waiting = !enabled || (missing && !late);
  return useMemo(() => {
    if (waiting) return null;
    return bookIn(lang, {
      locations: locations.data,
      categories: categories.data,
      regions: regions.data,
      rates: rates.data,
    });
  }, [waiting, locations.data, categories.data, regions.data, rates.data, lang]);
}

/** The value once it has stayed the same for `ms`; at once with 0. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return ms ? settled : value;
}

/**
 * The tours for what a visitor typed (docs/search.md): the home page's search
 * line and the catalog. Russian is read in the browser; other languages also
 * ask search_tours, which knows the translations and the full descriptions.
 */
export function useSmartSearch(
  text: string | undefined,
  tours: readonly CatalogTour[] | undefined,
  {
    enabled = true,
    locations,
    settle = 0,
  }: {
    enabled?: boolean;
    locations?: LocationRow[] | null;
    /** Milliseconds without a new letter before search_tours is asked. */
    settle?: number;
  } = {},
): { found: Found<CatalogTour> | null; pending: boolean; book: SearchBook | null } {
  const lang = useLang();
  const query = text?.trim() ?? "";
  const book = useSearchBook(enabled, locations, namesOtherMoney(query));
  const serverText = useMemo(
    () => (lang === "ru" || !book || !query ? "" : understand(query, book).serverText),
    [lang, book, query],
  );
  const askedText = useSettled(serverText, settle);
  const served = useTourSearch(askedText, lang);
  // Until its answer: what the browser finds; placeholderData is the answer to other words.
  const answered = askedText === serverText && !served.isPending && !served.isPlaceholderData;
  // A request that failed once is not waited for.
  const waits = !!serverText && !answered && !served.failureCount;
  const ids = serverText && answered ? served.data : null;
  const read = useMemo(
    () => (query && book && tours ? smartSearch(tours, query, book, ids) : null),
    [query, book, tours, ids],
  );
  // «Nothing» and «only the closest» are said once the server has answered too.
  const found = waits && !(read?.exact && read.tours.length > 0) ? null : read;
  return { found, pending: enabled && !!query && !found, book };
}

/** The value, or null when it fails or is later than the search waits. */
function inTime<T>(value: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<null>((done) => {
    timer = setTimeout(() => done(null), LISTS_MS);
  });
  return Promise.race([value.catch(() => null), late]).finally(() => clearTimeout(timer));
}

/**
 * The same answer outside a render: the ram's chat (docs/kochkor-helper.md),
 * whose language can differ from the page's. `tours` — in that language.
 */
export async function searchTours(
  client: QueryClient,
  lang: SiteLang,
  text: string,
  tours: readonly CatalogTour[],
): Promise<Found<CatalogTour>> {
  const query = text.trim();
  const [locations, categories, regions, rates] = await Promise.all([
    inTime(client.ensureQueryData({ queryKey: locationsKey, queryFn: fetchLocations })),
    inTime(
      client.ensureQueryData({ queryKey: catalogCategoriesKey, queryFn: fetchCatalogCategories }),
    ),
    inTime(client.ensureQueryData({ queryKey: regionsKey, queryFn: fetchRegions })),
    namesOtherMoney(query) ? inTime(client.ensureQueryData(ratesQuery)) : null,
  ]);
  const book = bookIn(lang, {
    locations: locations ?? undefined,
    categories: categories ?? undefined,
    regions: regions ?? undefined,
    rates,
  });
  const { serverText } = understand(query, book);
  const served =
    lang !== "ru" && serverText ? await inTime(fetchTourSearch(serverText, lang)) : null;
  return smartSearch(tours, query, book, served);
}
