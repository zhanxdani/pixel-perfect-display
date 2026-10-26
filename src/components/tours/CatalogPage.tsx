import { ChevronDown, Map as MapIcon, Search } from "lucide-react";
import { useMemo } from "react";
import { ErrorBlock } from "@/components/LoadingBlock";
import { CardGridSkeleton } from "@/components/Skeletons";
import { TourCatalogCard } from "@/components/tours/TourCatalogCard";
import { LOCALES, refName, useLang, useT } from "@/i18n";
import { trackTourCardClick } from "@/lib/analytics";
import { filterCatalogTours, type CatalogSearch, type CatalogSort } from "@/lib/catalog";
import { useRegions } from "@/lib/organizer";
import { useCatalogTours, useTourSearch, type CatalogTour } from "@/lib/tours";

const fieldClass =
  "h-11 w-full rounded-[12px] border border-input bg-card text-[15px] text-foreground transition-colors duration-150 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20";

export type CatalogSearchPatch = { [K in keyof CatalogSearch]?: CatalogSearch[K] | undefined };

/**
 * The catalog page (/tours, /en/tours): filters in the URL, cards from
 * get_tour_cards in the page's language. Russian matches the search text in
 * the browser as before; other languages ask search_tours, which also knows
 * English names, synonyms and the Russian original (docs/i18n.md).
 */
export function CatalogPage({
  search,
  onSearch,
  initialTours,
}: {
  search: CatalogSearch;
  /** Changes some search parameters (the route updates its URL). */
  onSearch: (patch: CatalogSearchPatch) => void;
  /** The route loader's list (server-side for the first page). */
  initialTours: CatalogTour[] | null | undefined;
}) {
  const lang = useLang();
  const t = useT().catalog;
  const tours = useCatalogTours(initialTours, lang);
  const regions = useRegions();
  const set = onSearch;
  const serverSearch = lang !== "ru";
  const matches = useTourSearch(serverSearch ? search.q : undefined, lang);

  const visible = useMemo(() => {
    const all = tours.data ?? [];
    if (!serverSearch || !search.q?.trim()) return filterCatalogTours(all, search);
    // Not searched yet: nothing to show rather than unfiltered tours.
    if (!matches.data) return [];
    const rank = new Map(matches.data.map((id, i) => [id, i]));
    const { q: _q, ...filters } = search;
    const found = filterCatalogTours(
      all.filter((tour) => rank.has(tour.id)),
      filters,
    );
    // Best matches first, unless another order is chosen.
    return search.sort ? found : [...found].sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  }, [tours.data, search, serverSearch, matches.data]);
  const searching = serverSearch && !!search.q?.trim() && matches.isPending;

  const filtered = !!(
    search.q ||
    search.region ||
    search.category ||
    search.max_hours ||
    search.min_reviews ||
    search.promoted
  );

  return (
    <div className="container-page py-10 md:py-14">
      <h1 className="h1-display text-foreground">{t.title}</h1>
      <p className="mt-3 max-w-2xl text-[17px] text-muted-foreground">{t.subtitle}</p>

      <div className="mt-8 grid gap-3 md:grid-cols-[minmax(0,1fr)_240px_220px]">
        <label className="relative">
          <span className="sr-only">{t.search}</span>
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={search.q ?? ""}
            onChange={(e) => set({ q: e.target.value })}
            placeholder={t.search}
            className={`${fieldClass} pl-11 pr-4 placeholder:text-muted-foreground`}
          />
        </label>
        <label className="relative">
          <span className="sr-only">{t.region}</span>
          <select
            value={search.region ?? ""}
            onChange={(e) => set({ region: e.target.value })}
            className={`${fieldClass} appearance-none px-4 pr-11`}
          >
            <option value="">{t.allRegions}</option>
            {(regions.data ?? [])
              .map((r) => ({ id: r.id, name: refName(lang, r) }))
              .sort((a, b) => a.name.localeCompare(b.name, LOCALES[lang]))
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
        </label>
        <label className="relative">
          <span className="sr-only">{t.sort}</span>
          <select
            value={search.sort ?? "new"}
            onChange={(e) =>
              set({ sort: e.target.value === "new" ? undefined : (e.target.value as CatalogSort) })
            }
            className={`${fieldClass} appearance-none px-4 pr-11`}
          >
            <option value="new">{t.sortNew}</option>
            <option value="price_asc">{t.sortPriceAsc}</option>
            <option value="price_desc">{t.sortPriceDesc}</option>
            <option value="rating">{t.sortRating}</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
        </label>
      </div>

      <div className="mt-8">
        {tours.isPending || searching ? (
          <CardGridSkeleton />
        ) : tours.isError ? (
          <ErrorBlock onRetry={() => void tours.refetch()} />
        ) : tours.data.length === 0 ? (
          <div className="flex flex-col items-start gap-4 rounded-[16px] border border-border bg-card p-8 shadow-[var(--shadow-card)] md:p-10">
            <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
              <MapIcon className="h-6 w-6" />
            </span>
            <div>
              <h2 className="h2-display text-foreground">{t.emptyTitle}</h2>
              <p className="mt-2 max-w-md text-[15px] text-muted-foreground">{t.emptyText}</p>
            </div>
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-start gap-4 rounded-[16px] border border-dashed border-border bg-card p-6">
            <p className="text-[15px] text-muted-foreground">{t.emptyFiltered}</p>
            <button
              type="button"
              onClick={() =>
                set({
                  q: undefined,
                  region: undefined,
                  category: undefined,
                  max_hours: undefined,
                  min_reviews: undefined,
                  promoted: undefined,
                })
              }
              className="text-[15px] font-semibold text-primary hover:underline"
            >
              {t.reset}
            </button>
          </div>
        ) : (
          <>
            {/* The list's heading: card titles are h3 (docs/seo.md, «Заголовки»). */}
            <h2
              className={
                filtered ? "mb-4 text-[14px] font-normal text-muted-foreground" : "sr-only"
              }
            >
              {filtered ? t.found.replace("{count}", String(visible.length)) : t.allTours}
            </h2>
            <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {visible.map((tour, i) => (
                <li key={tour.id}>
                  <TourCatalogCard
                    tour={tour}
                    // The first row is on screen at once: its photos load right away,
                    // the first card's (the page's largest image) first of all.
                    imagePriority={i === 0 ? "high" : i < 3 ? "eager" : "lazy"}
                    onClick={() =>
                      trackTourCardClick({ tourId: tour.id, source: "catalog", position: i + 1 })
                    }
                  />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
