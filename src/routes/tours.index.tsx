import { createFileRoute } from "@tanstack/react-router";
import { ChevronDown, Map, Search } from "lucide-react";
import { useMemo } from "react";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { TourCatalogCard } from "@/components/tours/TourCatalogCard";
import ru from "@/i18n/ru";
import { useRegions } from "@/lib/organizer";
import { useCatalogTours } from "@/lib/tours";

type Sort = "new" | "price_asc" | "price_desc";
type Search = { q?: string; region?: string; sort?: Sort };

export const Route = createFileRoute("/tours/")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(typeof s["q"] === "string" && s["q"] ? { q: s["q"] } : {}),
    ...(typeof s["region"] === "string" && s["region"] ? { region: s["region"] } : {}),
    ...(s["sort"] === "price_asc" || s["sort"] === "price_desc" ? { sort: s["sort"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Туры по Кыргызстану — Tourricon" },
      { name: "description", content: ru.catalog.subtitle },
      { property: "og:title", content: "Туры по Кыргызстану — Tourricon" },
      { property: "og:description", content: ru.catalog.subtitle },
    ],
  }),
  component: CatalogPage,
});

const t = ru.catalog;

const fieldClass =
  "h-11 w-full rounded-[12px] border border-input bg-card text-[15px] text-foreground transition-colors duration-150 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20";

function CatalogPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const tours = useCatalogTours();
  const regions = useRegions();

  const set = (patch: { [K in keyof Search]?: Search[K] | undefined }) =>
    void navigate({
      search: (prev) => {
        // Drop empty values so the URL stays clean (and exactOptionalPropertyTypes holds).
        const merged: Record<string, string | undefined> = { ...prev, ...patch };
        const next: Search = {};
        if (merged["q"]) next.q = merged["q"];
        if (merged["region"]) next.region = merged["region"];
        if (merged["sort"]) next.sort = merged["sort"] as Sort;
        return next;
      },
      replace: true,
    });

  const visible = useMemo(() => {
    const q = (search.q ?? "").trim().toLowerCase();
    const list = (tours.data ?? []).filter(
      (tour) =>
        (!search.region || tour.region_ids.includes(search.region)) &&
        (!q ||
          tour.title.toLowerCase().includes(q) ||
          (tour.short_description ?? "").toLowerCase().includes(q) ||
          tour.location_names.some((n) => n.toLowerCase().includes(q))),
    );
    if (search.sort === "price_asc") return [...list].sort((a, b) => a.price_kgs - b.price_kgs);
    if (search.sort === "price_desc") return [...list].sort((a, b) => b.price_kgs - a.price_kgs);
    return list;
  }, [tours.data, search.q, search.region, search.sort]);

  const filtered = !!(search.q || search.region);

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
            {(regions.data ?? []).map((r) => (
              <option key={r.id} value={r.id}>
                {r.name_ru}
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
              set({ sort: e.target.value === "new" ? undefined : (e.target.value as Sort) })
            }
            className={`${fieldClass} appearance-none px-4 pr-11`}
          >
            <option value="new">{t.sortNew}</option>
            <option value="price_asc">{t.sortPriceAsc}</option>
            <option value="price_desc">{t.sortPriceDesc}</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
        </label>
      </div>

      <div className="mt-8">
        {tours.isPending ? (
          <LoadingBlock />
        ) : tours.isError ? (
          <ErrorBlock onRetry={() => void tours.refetch()} />
        ) : tours.data.length === 0 ? (
          <div className="flex flex-col items-start gap-4 rounded-[16px] border border-border bg-card p-8 shadow-[var(--shadow-card)] md:p-10">
            <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
              <Map className="h-6 w-6" />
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
              onClick={() => set({ q: undefined, region: undefined })}
              className="text-[15px] font-semibold text-primary hover:underline"
            >
              {t.reset}
            </button>
          </div>
        ) : (
          <>
            {filtered ? (
              <p className="mb-4 text-[14px] text-muted-foreground">
                {t.found.replace("{count}", String(visible.length))}
              </p>
            ) : null}
            <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {visible.map((tour) => (
                <li key={tour.id}>
                  <TourCatalogCard tour={tour} />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
