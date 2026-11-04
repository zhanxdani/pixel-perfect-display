import type { QueryClient } from "@tanstack/react-query";
import type { SiteLang } from "@/i18n";
import { fetchRegions, regionsKey, type RegionRow } from "@/lib/organizer";
import { serverCached } from "@/lib/serverCache";
import {
  catalogCategoriesKey,
  catalogKey,
  fetchCatalogCategories,
  fetchCatalogTours,
  type CatalogCategory,
  type CatalogTour,
} from "@/lib/tours";

export type CatalogLoaderData = {
  tours: CatalogTour[] | null;
  regions: RegionRow[] | null;
  categories: CatalogCategory[] | null;
};

/**
 * The catalog routes' loader (/tours, /en/tours, /ky/tours): the cards, the
 * regions of the schematic and the tour types of the chips, on the server
 * with the page, so nothing appears or moves after it loads (docs/catalog.md).
 * From the query cache on later visits; a failed read — null, the page reads it.
 */
export async function loadCatalogPage(
  queryClient: QueryClient,
  lang: SiteLang,
): Promise<CatalogLoaderData> {
  const [tours, regions, categories] = await Promise.all([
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
  ]);
  return { tours, regions, categories };
}
