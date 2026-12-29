import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { regionTile, type RegionTile } from "@/components/tours/catalog/regions";
import { refName, useLang } from "@/i18n";
import { fetchRegions, regionsKey } from "@/lib/organizer";
import {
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
  locationsKey,
  useTourSearch,
  type CatalogTour,
  type LocationRow,
} from "@/lib/tours";

const HOUR = 60 * 60 * 1000;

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

/** The places, the kinds of trips and the regions as the search reads them; null until they are here. */
export function useSearchBook(
  enabled = true,
  initial?: { locations?: LocationRow[] | null },
): SearchBook | null {
  const lang = useLang();
  const locations = useQuery({
    queryKey: locationsKey,
    queryFn: fetchLocations,
    staleTime: HOUR,
    enabled,
    ...(initial?.locations ? { initialData: initial.locations } : {}),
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
  // A list that could not be read: the search works without it.
  const waiting = [locations, categories, regions].some((q) => q.isPending);
  return useMemo(() => {
    if (waiting) return null;
    const named = <T extends Parameters<typeof refName>[1]>(rows: readonly T[] | undefined) =>
      (rows ?? []).map((r) => ({ ...r, name: refName(lang, r) }));
    return searchBook({
      locations: named(locations.data),
      categories: named(categories.data),
      regions: (regions.data ?? []).map((r) => {
        const tile = regionTile(r);
        return {
          id: r.id,
          bearing: tile ? REGION_BEARING[tile] : null,
          nearBishkek: tile === "bishkek" || tile === "chuy",
        };
      }),
    });
  }, [waiting, locations.data, categories.data, regions.data, lang]);
}

/**
 * The tours for what a visitor typed (docs/search.md): the home page's search
 * line and the catalog. Russian is read in the browser; other languages also
 * ask search_tours, which knows the translations and the full descriptions.
 */
export function useSmartSearch(
  text: string | undefined,
  tours: readonly CatalogTour[] | undefined,
  { enabled = true, locations }: { enabled?: boolean; locations?: LocationRow[] | null } = {},
): { found: Found<CatalogTour> | null; pending: boolean; book: SearchBook | null } {
  const lang = useLang();
  const query = text?.trim() ?? "";
  const book = useSearchBook(enabled, { locations: locations ?? null });
  const serverText = useMemo(
    () => (lang === "ru" || !book || !query ? "" : understand(query, book).serverText),
    [lang, book, query],
  );
  const served = useTourSearch(serverText, lang);
  // Until its answer: what the browser finds; placeholderData is the answer to other words.
  const waits = !!serverText && (served.isPending || served.isPlaceholderData);
  const ids = serverText && !waits ? served.data : null;
  const read = useMemo(
    () => (query && book && tours ? smartSearch(tours, query, book, ids) : null),
    [query, book, tours, ids],
  );
  // «Nothing» and «only the closest» are said once the server has answered too.
  const found = waits && !(read?.exact && read.tours.length > 0) ? null : read;
  return { found, pending: enabled && !!query && !found, book };
}
