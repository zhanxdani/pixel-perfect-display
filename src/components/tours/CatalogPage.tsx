import {
  ArrowUpDown,
  LayoutGrid,
  List,
  Map as MapIcon,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ErrorBlock } from "@/components/LoadingBlock";
import { Bone } from "@/components/Skeletons";
import { TourCatalogCard, type PhoneCardLayout } from "@/components/tours/TourCatalogCard";
import {
  ActiveChips,
  FewResultsHints,
  FilterPanel,
  TypeChips,
  type SetSearch,
} from "@/components/tours/catalog/CatalogFilters";
import { RegionMap } from "@/components/tours/catalog/RegionMap";
import { WorldWhere } from "@/components/tours/catalog/WorldFilters";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { count, refName, UNITS, useLang, useT } from "@/i18n";
import { trackCatalogFilter, trackCatalogView, trackTourCardClick } from "@/lib/analytics";
import {
  activeFilters,
  catalogFacets,
  clearAll,
  filterCatalogTours,
  priceRange,
  regionIds,
  toggleRegion,
  withoutFilters,
  worldNames,
  type CatalogSearch,
  type CatalogSearchPatch,
  type CatalogSort,
  listParam,
} from "@/lib/catalog";
import type { CatalogLoaderData } from "@/lib/catalogPage";
import { useRegions, type RegionRow } from "@/lib/organizer";
import {
  useCatalogCategories,
  useCatalogTours,
  useTourSearch,
  type CatalogCategory,
  type CatalogTour,
} from "@/lib/tours";
import { cn } from "@/lib/utils";
import { useFeatured } from "@/lib/featured";
import { isWorldCategory } from "@/lib/world";

/** A phone's view of the catalog (docs/catalog.md): the list, two in a row, or the region schematic. */
type PhoneView = "list" | "grid" | "regions";

const VIEW_KEY = "tourricon:catalog-view";
const REGIONS_KEY = "tourricon:catalog-regions";

/**
 * The phone's view: list or grid is remembered on the device, the region
 * schematic for the visit (back from a tour, it is still open). Read after
 * hydration — the server always draws the list.
 */
function usePhoneView(): [PhoneView, (v: PhoneView) => void] {
  const [view, setView] = useState<PhoneView>("list");
  useEffect(() => {
    try {
      if (sessionStorage.getItem(REGIONS_KEY) === "1") setView("regions");
      else if (localStorage.getItem(VIEW_KEY) === "grid") setView("grid");
    } catch {
      // Storage blocked (private mode): the list.
    }
  }, []);
  const change = (v: PhoneView) => {
    setView(v);
    trackCatalogView(v);
    try {
      if (v === "regions") sessionStorage.setItem(REGIONS_KEY, "1");
      else {
        sessionStorage.removeItem(REGIONS_KEY);
        localStorage.setItem(VIEW_KEY, v);
      }
    } catch {
      // Not remembered: fine.
    }
  };
  return [view, change];
}

/**
 * The catalog page (/tours, /en/tours, /ky/tours; docs/catalog.md): the
 * search and the tour types over the list; the region schematic, duration,
 * price, format and reviews in a sidebar from 1024 px and in a sheet on
 * phones; every filter in the URL. Russian matches the search text in the
 * browser; other languages ask search_tours, which also knows English names,
 * synonyms and the Russian original (docs/i18n.md).
 */
export function CatalogPage({
  search,
  onSearch,
  initial,
}: {
  search: CatalogSearch;
  /** Changes some search parameters (the route updates its URL). */
  onSearch: (patch: CatalogSearchPatch) => void;
  /** The route loader's data (server-side for the first page). */
  initial: CatalogLoaderData;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.catalog;
  const tours = useCatalogTours(initial.tours, lang);
  const regions = useRegions(initial.regions).data ?? [];
  const categories = useCatalogCategories(initial.categories).data ?? [];
  const serverSearch = lang !== "ru";
  const query = search.q?.trim() ?? "";
  const matches = useTourSearch(serverSearch ? search.q : undefined, lang);
  // «Популярные»: «Популярное» and the 👍 counts (get_featured).
  const featured = useFeatured();
  const [view, setView] = usePhoneView();
  const [sheetOpen, setSheetOpen] = useState(false);

  // The tours the text search lets through (other languages: the server's
  // search, best first), and the filters to apply to them.
  const { pool, rank, filters } = useMemo(() => {
    const all = tours.data ?? [];
    if (!serverSearch || !query) return { pool: all, rank: null, filters: search };
    // Not searched yet: nothing rather than unfiltered tours.
    const rank = new Map((matches.data ?? []).map((id, i) => [id, i]));
    return {
      pool: all.filter((tour) => rank.has(tour.id)),
      rank,
      filters: withoutFilters(search, ["q"]),
    };
  }, [tours.data, search, serverSearch, query, matches.data]);
  const facets = useMemo(() => catalogFacets(pool, filters), [pool, filters]);
  const visible = useMemo(() => {
    const found = filterCatalogTours(pool, filters, featured);
    // Best matches first, unless another order is chosen.
    return rank && !search.sort
      ? [...found].sort((a, b) => rank.get(a.id)! - rank.get(b.id)!)
      : found;
  }, [pool, filters, rank, search.sort, featured]);
  const prices = useMemo(() => priceRange(tours.data ?? []), [tours.data]);
  const searching = serverSearch && !!query && matches.isPending;
  const filterCount = activeFilters(search).filter((f) => f !== "q").length;
  // «Вокруг света» chosen (docs/world-tours.md): countries instead of the regions.
  const worldId = categories.find(isWorldCategory)?.id;
  const names = useMemo(() => worldNames(tours.data ?? []), [tours.data]);
  const world = !!worldId && search.category === worldId ? names : null;

  const set: SetSearch = (patch, track) => {
    onSearch(patch);
    if (track) trackCatalogFilter(track[0], track[1]);
  };
  const filterProps = { search, set, regions, categories, names } as const;
  const regionsView = view === "regions";
  const loading = tours.isPending || searching;

  return (
    <div className="container-page pb-28 pt-6 md:pt-10 lg:pb-14">
      <h1 className="text-[26px] font-bold leading-tight text-foreground md:text-[40px]">
        {world ? dict.world.catalog.title : t.title}
      </h1>
      <p className="mt-2 max-w-2xl text-[16px] text-muted-foreground max-sm:hidden md:text-[17px]">
        {world ? dict.world.catalog.subtitle : t.subtitle}
      </p>

      <div className="mt-4 flex gap-2 md:mt-6">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">{t.search}</span>
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={search.q ?? ""}
            onChange={(e) => set({ q: e.target.value })}
            placeholder={t.search}
            className="h-12 w-full rounded-[14px] border border-input bg-card pl-11 pr-4 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
          />
        </label>
        <FiltersButton
          count={filterCount}
          onClick={() => setSheetOpen(true)}
          className="h-12 w-12 rounded-[14px] lg:hidden"
        />
      </div>

      <div className="mt-3">
        <TypeChips categories={categories} facets={facets} selected={search.category} set={set} />
      </div>

      <div className="mt-5 lg:mt-7 lg:grid lg:grid-cols-[320px_minmax(0,1fr)] lg:items-start lg:gap-8">
        <aside
          aria-labelledby="catalog-filters"
          className="sticky top-24 hidden max-h-[calc(100dvh-7rem)] overflow-y-auto rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)] [scrollbar-width:thin] lg:block"
        >
          <div className="mb-4 flex items-center justify-between">
            <h2 id="catalog-filters" className="text-[17px] font-extrabold text-foreground">
              {t.filters}
            </h2>
            {filterCount > 0 ? (
              <button
                type="button"
                onClick={() => set(clearAll(), ["all", "reset"])}
                className="text-[14px] font-bold text-primary hover:underline"
              >
                {t.resetAll}
              </button>
            ) : null}
          </div>
          <FilterPanel {...filterProps} facets={facets} prices={prices} world={world} />
        </aside>

        <div className="min-w-0">
          {regionsView ? (
            <RegionsView
              {...filterProps}
              facets={facets}
              visible={visible}
              loading={loading}
              world={world}
              onList={() => setView("list")}
            />
          ) : null}

          <section aria-labelledby="catalog-results" className={cn(regionsView && "max-lg:hidden")}>
            <div className="flex items-center gap-2">
              <h2
                id="catalog-results"
                aria-live="polite"
                className="mr-auto text-[17px] font-extrabold text-foreground"
              >
                {loading ? <Bone className="h-5 w-24" /> : count(lang, visible.length, UNITS.tour)}
              </h2>
              <SortSelect
                value={search.sort}
                onChange={(sort) => set({ sort }, ["sort", sort ?? "new"])}
              />
              <ViewToggle view={view} onChange={setView} />
            </div>
            <div className="mt-3 empty:hidden">
              <ActiveChips {...filterProps} />
            </div>

            <div className="mt-4">
              <Results
                tours={tours}
                visible={visible}
                loading={loading}
                phone={view === "grid" ? "tile" : "row"}
                empty={
                  <EmptyFiltered
                    onReset={() => set({ ...clearAll(), q: undefined }, ["all", "reset"])}
                  />
                }
              />
            </div>
            <div className="mt-5 empty:hidden">
              <FewResultsHints {...filterProps} facets={facets} />
            </div>
          </section>
        </div>
      </div>

      <PhoneBar
        view={view}
        world={!!world}
        filterCount={filterCount}
        total={visible.length}
        onFilters={() => setSheetOpen(true)}
        onView={setView}
      />

      <Drawer open={sheetOpen} onOpenChange={setSheetOpen} shouldScaleBackground={false}>
        <DrawerContent className="max-h-[94dvh] rounded-t-[24px] border-0 bg-card lg:hidden">
          <div className="flex h-[52px] items-center justify-between border-b border-border pl-1 pr-2">
            <button
              type="button"
              aria-label={t.close}
              onClick={() => setSheetOpen(false)}
              className="flex h-11 w-11 items-center justify-center text-foreground"
            >
              <X className="h-5 w-5" />
            </button>
            <DrawerTitle className="text-[17px] font-extrabold">{t.filters}</DrawerTitle>
            <button
              type="button"
              onClick={() => set(clearAll(), ["all", "reset"])}
              className="h-11 px-3 text-[14px] font-bold text-primary disabled:text-muted-foreground"
              disabled={filterCount === 0}
            >
              {t.resetAll}
            </button>
          </div>
          <DrawerDescription className="sr-only">{t.whereHint}</DrawerDescription>
          <div className="overflow-y-auto overscroll-contain px-5 pb-4 pt-4">
            <FilterPanel {...filterProps} facets={facets} prices={prices} world={world} />
          </div>
          <div className="border-t border-border px-5 pb-[calc(16px+env(safe-area-inset-bottom))] pt-3">
            <button
              type="button"
              onClick={() => {
                setSheetOpen(false);
                if (regionsView) setView("list");
              }}
              className={cn(
                "flex h-[52px] w-full items-center justify-center rounded-[14px] text-[16px] font-extrabold text-primary-foreground transition-colors duration-150",
                facets.total > 0
                  ? "bg-primary shadow-[0_4px_12px_rgb(15_110_116/0.3)] hover:bg-primary/90"
                  : "bg-muted-foreground",
              )}
            >
              {facets.total > 0
                ? t.showTours.replace("{tours}", count(lang, facets.total, UNITS.tour))
                : t.nothingFound}
            </button>
          </div>
        </DrawerContent>
      </Drawer>
    </div>
  );
}

/** The filters button: an icon with how many filters are on. */
function FiltersButton({
  count: n,
  onClick,
  className,
}: {
  count: number;
  onClick: () => void;
  className?: string;
}) {
  const t = useT().catalog;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={n > 0 ? `${t.filters}: ${n}` : t.filters}
      className={cn(
        "relative flex shrink-0 items-center justify-center border transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        n > 0
          ? "border-primary bg-secondary text-primary"
          : "border-input bg-card text-foreground hover:border-primary/50",
        className,
      )}
    >
      <SlidersHorizontal className="h-5 w-5" />
      {n > 0 ? (
        <span
          aria-hidden
          className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold text-primary-foreground"
        >
          {n}
        </span>
      ) : null}
    </button>
  );
}

function SortSelect({
  value,
  onChange,
}: {
  value: CatalogSort | undefined;
  onChange: (v: CatalogSort | undefined) => void;
}) {
  const t = useT().catalog;
  return (
    <label className="relative inline-flex h-9 max-w-[min(42vw,240px)] items-center rounded-full border border-border bg-card pl-3 pr-3 text-[14px] font-semibold text-foreground focus-within:border-primary hover:border-primary/50">
      <span className="sr-only">{t.sort}</span>
      <ArrowUpDown aria-hidden className="mr-1.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <select
        value={value ?? "new"}
        onChange={(e) =>
          onChange(e.target.value === "new" ? undefined : (e.target.value as CatalogSort))
        }
        className="min-w-0 cursor-pointer appearance-none truncate border-0 bg-transparent p-0 outline-none"
      >
        <option value="new">{t.sortNew}</option>
        <option value="popular">{t.sortPopular}</option>
        <option value="rating">{t.sortRating}</option>
        <option value="price_asc">{t.sortPriceAsc}</option>
        <option value="price_desc">{t.sortPriceDesc}</option>
      </select>
    </label>
  );
}

/** List or two in a row: phones only (from 640 px the cards are a grid anyway). */
function ViewToggle({ view, onChange }: { view: PhoneView; onChange: (v: PhoneView) => void }) {
  const t = useT().catalog;
  const button = (v: "list" | "grid", label: string, icon: ReactNode) => (
    <button
      type="button"
      aria-label={label}
      aria-pressed={view === v}
      onClick={() => onChange(v)}
      className={cn(
        "flex h-8 w-8 items-center justify-center rounded-full transition-colors duration-150",
        view === v ? "bg-primary text-primary-foreground" : "text-[#4A5568] hover:bg-muted",
      )}
    >
      {icon}
    </button>
  );
  return (
    <div
      role="group"
      aria-label={t.viewLabel}
      className="flex shrink-0 gap-0.5 rounded-full border border-border bg-card p-0.5 sm:hidden"
    >
      {button("list", t.viewList, <List className="h-4 w-4" />)}
      {button("grid", t.viewGrid, <LayoutGrid className="h-4 w-4" />)}
    </div>
  );
}

function Results({
  tours,
  visible,
  loading,
  phone,
  empty,
}: {
  tours: ReturnType<typeof useCatalogTours>;
  visible: CatalogTour[];
  loading: boolean;
  phone: PhoneCardLayout;
  empty: ReactNode;
}) {
  const t = useT().catalog;
  if (loading) return <ResultsSkeleton phone={phone} />;
  if (tours.isError) return <ErrorBlock onRetry={() => void tours.refetch()} />;
  if (tours.data?.length === 0)
    return (
      <div className="flex flex-col items-start gap-4 rounded-[16px] border border-border bg-card p-8 shadow-[var(--shadow-card)] md:p-10">
        <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
          <MapIcon className="h-6 w-6" />
        </span>
        <div>
          <p className="h2-display text-foreground">{t.emptyTitle}</p>
          <p className="mt-2 max-w-md text-[15px] text-muted-foreground">{t.emptyText}</p>
        </div>
      </div>
    );
  if (visible.length === 0) return empty;
  return (
    <ul
      className={cn(
        // Columns of minmax(0, 1fr): a long line in a card (places, a title)
        // is cut with «…» instead of making the column wider than the screen.
        "grid sm:grid-cols-2 sm:gap-5 xl:grid-cols-3",
        phone === "tile" ? "grid-cols-2 gap-3" : "grid-cols-1 gap-2.5",
      )}
    >
      {visible.map((tour, i) => (
        // Every tour stays in the HTML (search engines read the catalog), but the
        // browser lays out and paints the cards past the second screen only as
        // they come near: a long list no longer costs the first paint.
        <li
          key={tour.id}
          className={
            i >= 24 ? "[content-visibility:auto] [contain-intrinsic-size:auto_400px]" : undefined
          }
        >
          <TourCatalogCard
            tour={tour}
            phone={phone}
            sizes={
              phone === "tile"
                ? "(min-width: 1280px) 30vw, (min-width: 640px) 50vw, 50vw"
                : "(min-width: 1280px) 30vw, (min-width: 640px) 50vw, 104px"
            }
            // The first cards are on screen at once: their photos load right away,
            // the first one (the page's largest image from 640 px) first of all.
            imagePriority={i === 0 ? "high" : i < 4 ? "eager" : "lazy"}
            onClick={() =>
              trackTourCardClick({ tourId: tour.id, source: "catalog", position: i + 1 })
            }
          />
        </li>
      ))}
    </ul>
  );
}

/** Shaped like the cards: rows on a phone, the grid from 640 px. */
function ResultsSkeleton({ phone }: { phone: PhoneCardLayout }) {
  const t = useT();
  return (
    <div
      role="status"
      aria-busy
      className={cn(
        "grid sm:grid-cols-2 sm:gap-5 xl:grid-cols-3",
        phone === "tile" ? "grid-cols-2 gap-3" : "grid-cols-1 gap-2.5",
      )}
    >
      <span className="sr-only">{t.common.loading}</span>
      {Array.from({ length: 6 }, (_, i) => (
        <div
          key={i}
          className={cn(
            "flex flex-col overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)]",
            phone === "row" && "max-sm:flex-row max-sm:gap-3 max-sm:rounded-[14px] max-sm:p-2.5",
          )}
        >
          <Bone
            className={cn(
              "aspect-[4/3] rounded-none",
              phone === "row" && "max-sm:aspect-square max-sm:w-[104px] max-sm:rounded-[10px]",
            )}
          />
          <div
            className={cn(
              "flex flex-1 flex-col gap-3 p-5",
              phone === "row" && "max-sm:gap-2 max-sm:p-0 max-sm:py-1",
              phone === "tile" && "max-sm:p-3",
            )}
          >
            <Bone className="h-3.5 w-1/3" />
            <Bone className="h-5 w-4/5" />
            <Bone className="h-4 w-full" />
            <Bone className="mt-auto h-6 w-2/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

function EmptyFiltered({ onReset }: { onReset: () => void }) {
  const t = useT().catalog;
  return (
    <div className="flex flex-col items-start gap-4 rounded-[16px] border border-dashed border-border bg-card p-6">
      <p className="text-[15px] text-muted-foreground">{t.emptyFiltered}</p>
      <button
        type="button"
        onClick={onReset}
        className="text-[15px] font-semibold text-primary hover:underline"
      >
        {t.reset}
      </button>
    </div>
  );
}

/**
 * The phone's region view (below 1024 px): the schematic large, then the
 * first tours of what is chosen and «all as a list» — or why there are none.
 */
function RegionsView({
  search,
  set,
  regions,
  categories,
  names,
  facets,
  visible,
  loading,
  world,
  onList,
}: {
  search: CatalogSearch;
  set: SetSearch;
  regions: readonly RegionRow[];
  categories: readonly CatalogCategory[];
  names: ReturnType<typeof worldNames>;
  facets: ReturnType<typeof catalogFacets>;
  visible: CatalogTour[];
  loading: boolean;
  /** «Вокруг света» chosen: parts of the world and countries instead (docs/world-tours.md). */
  world: ReturnType<typeof worldNames> | null;
  onList: () => void;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.catalog;
  const chosenNames = world
    ? [
        ...listParam(search.continent).map(
          (c) => (dict.world.continents as Record<string, string>)[c] ?? c,
        ),
        ...listParam(search.country).map((c) => world.countries.get(c)?.name ?? c),
      ]
    : regionIds(search)
        .map((id) => regions.find((r) => r.id === id))
        .filter((r): r is NonNullable<typeof r> => !!r)
        .map((r) => refName(lang, r));
  return (
    <section aria-labelledby="catalog-regions" className="lg:hidden">
      <h2 id="catalog-regions" className="text-[17px] font-extrabold text-foreground">
        {world ? dict.world.catalog.continents : t.regionMap}
      </h2>
      <p className="mt-1 text-[13px] text-muted-foreground">
        {world ? dict.world.catalog.whereHint : t.regionMapHint}
      </p>
      {world ? (
        <div className="mx-auto mt-3 max-w-[560px]">
          <WorldWhere search={search} set={set} facets={facets} names={world} size="lg" />
        </div>
      ) : (
        <RegionMap
          size="lg"
          className="mx-auto mt-3 max-w-[560px]"
          regions={regions}
          counts={facets.byRegion}
          selected={regionIds(search)}
          onToggle={(id) => {
            const r = regions.find((x) => x.id === id);
            set({ region: toggleRegion(search, id) }, ["region", r?.slug ?? id]);
          }}
        />
      )}
      {chosenNames.length > 0 && !loading ? (
        <div className="mx-auto mt-5 max-w-[560px]">
          <p className="text-[15px] font-extrabold text-foreground">
            {chosenNames.join(", ")}
            <span className="font-semibold text-muted-foreground">
              {" · "}
              {count(lang, visible.length, UNITS.tour)}
            </span>
          </p>
          {visible.length > 0 ? (
            <>
              <ul className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {visible.slice(0, 3).map((tour, i) => (
                  <li key={tour.id}>
                    <TourCatalogCard
                      tour={tour}
                      phone="row"
                      sizes="(min-width: 640px) 50vw, 104px"
                      onClick={() =>
                        trackTourCardClick({
                          tourId: tour.id,
                          source: "catalog:regions",
                          position: i + 1,
                        })
                      }
                    />
                  </li>
                ))}
              </ul>
              {visible.length > 3 ? (
                <button
                  type="button"
                  onClick={onList}
                  className="mt-3 flex h-11 w-full items-center justify-center rounded-[12px] border border-primary text-[15px] font-bold text-primary transition-colors duration-150 hover:bg-secondary"
                >
                  {t.listAll.replace("{tours}", count(lang, visible.length, UNITS.tour))}
                </button>
              ) : null}
            </>
          ) : (
            <p className="mt-2 text-[14px] text-muted-foreground">{t.regionEmpty}</p>
          )}
          <div className="mt-4 empty:hidden">
            <FewResultsHints
              search={search}
              set={set}
              regions={regions}
              categories={categories}
              facets={facets}
              names={names}
            />
          </div>
        </div>
      ) : null}
    </section>
  );
}

/**
 * Phones and tablets: «Фильтры» and the region schematic / the list stay at
 * hand above the tab bar. In <body>, so page transitions do not move it.
 */
function PhoneBar({
  view,
  world,
  filterCount,
  total,
  onFilters,
  onView,
}: {
  view: PhoneView;
  /** «Вокруг света» chosen: the schematic is of the parts of the world. */
  world: boolean;
  filterCount: number;
  total: number;
  onFilters: () => void;
  onView: (v: PhoneView) => void;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.catalog;
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  const regionsView = view === "regions";
  const item =
    "flex h-11 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[14px] font-bold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
  return createPortal(
    <div
      data-catalog-bar
      // Never wider than the screen (the Kyrgyz labels at 320 px): the count hides first.
      className="fixed left-1/2 z-30 flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-1 rounded-full border border-border bg-card p-1 shadow-[var(--shadow-card-hover)] lg:hidden"
      style={{ bottom: "max(var(--tabbar-offset), calc(12px + env(safe-area-inset-bottom)))" }}
    >
      <button
        type="button"
        onClick={onFilters}
        className={cn(item, "text-foreground hover:bg-muted")}
      >
        <SlidersHorizontal className="h-[18px] w-[18px]" />
        {t.filters}
        {filterCount > 0 ? (
          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] text-primary-foreground">
            {filterCount}
          </span>
        ) : null}
      </button>
      <button
        type="button"
        onClick={() => onView(regionsView ? "list" : "regions")}
        className={cn(item, "bg-primary text-primary-foreground hover:bg-primary/90")}
      >
        {regionsView ? (
          <>
            <List className="h-[18px] w-[18px]" />
            {t.showList}
            <span className="font-semibold opacity-80 max-[379px]:hidden">
              {count(lang, total, UNITS.tour)}
            </span>
          </>
        ) : (
          <>
            <MapIcon className="h-[18px] w-[18px]" />
            {world ? dict.world.catalog.showMap : t.showMap}
          </>
        )}
      </button>
    </div>,
    document.body,
  );
}
