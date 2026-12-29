import type { QueryClient } from "@tanstack/react-query";
import type { SiteLang } from "@/i18n";
import { fetchRegions, regionsKey, type RegionRow } from "@/lib/organizer";
import { serverCached } from "@/lib/serverCache";
import {
  catalogCategoriesKey,
  catalogKey,
  fetchCatalogCategories,
  fetchCatalogTours,
  fetchLocations,
  locationsKey,
  type CatalogCategory,
  type CatalogTour,
  type LocationRow,
} from "@/lib/tours";

export type CatalogLoaderData = {
  tours: CatalogTour[] | null;
  regions: RegionRow[] | null;
  categories: CatalogCategory[] | null;
  /** The places' names in every spelling, for the search (docs/search.md). */
  locations: LocationRow[] | null;
};

/**
 * The catalog routes' loader (/tours, /en/tours, /ky/tours): the cards, the
 * regions of the schematic, the tour types of the chips and the places the
 * search knows, on the server
 * with the page, so nothing appears or moves after it loads (docs/catalog.md).
 * From the query cache on later visits; a failed read — null, the page reads it.
 */
export async function loadCatalogPage(
  queryClient: QueryClient,
  lang: SiteLang,
): Promise<CatalogLoaderData> {
  const [tours, regions, categories, locations] = await Promise.all([
    queryClient
      .ensureQueryData({
        queryKey: catalogKey(lang),
        queryFn: () => serverCached(`catalog-tours:${lang}`, () => fetchCatalogTours(lang)),
      })
      .catch(() => null),
    queryClient
      .ensureQueryData({
        queryKey: regionsKey,
        queryFn: () => serverCached("catalog-regions", fetchRegions),
      })
      .catch(() => null),
    queryClient
      .ensureQueryData({
        queryKey: catalogCategoriesKey,
        queryFn: () => serverCached("catalog-categories", fetchCatalogCategories),
      })
      .catch(() => null),
    queryClient
      .ensureQueryData({
        queryKey: locationsKey,
        queryFn: () => serverCached("catalog-locations", fetchLocations),
      })
      .catch(() => null),
  ]);
  return { tours, regions, categories, locations };
}
