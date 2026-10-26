import { createFileRoute } from "@tanstack/react-router";
import { CatalogPage } from "@/components/tours/CatalogPage";
import {
  catalogRobots,
  filterCatalogTours,
  parseCatalogSearch,
  type CatalogSearch,
} from "@/lib/catalog";
import { catalogKey, fetchCatalogTours } from "@/lib/tours";
import { breadcrumbs, itemList } from "@/lib/jsonld";
import { staticHead, trail } from "@/lib/pageSeo";

export const Route = createFileRoute("/tours/")({
  // q, region (one id or several, comma-separated), category, max_hours,
  // min_reviews, promoted, sort — the «see all» links of the home carousels
  // use them too (docs/carousels.md).
  validateSearch: (s: Record<string, unknown>): CatalogSearch => parseCatalogSearch(s),
  // Loaded on the server for the first page, so the cards (and the first
  // photo) are in the HTML; on later visits the cached list is reused.
  loader: async ({ context }) => ({
    tours: await context.queryClient
      .ensureQueryData({ queryKey: catalogKey("ru"), queryFn: () => fetchCatalogTours("ru") })
      .catch(() => null),
  }),
  head: ({ loaderData, match }) => {
    const robots = catalogRobots(match.search);
    // The cards the page shows, in its order (indexable addresses only).
    const tours =
      robots === "index,follow" ? filterCatalogTours(loaderData?.tours ?? [], match.search) : [];
    return staticHead("ru", "tours", "/tours", {
      robots,
      nodes: [
        itemList(
          "ru",
          tours.slice(0, 100).map((t) => ({ name: t.title, path: `/tours/${t.slug}` })),
        ),
        breadcrumbs("ru", trail("ru")),
      ],
    });
  },
  component: RussianCatalog,
});

function RussianCatalog() {
  const navigate = Route.useNavigate();
  return (
    <CatalogPage
      search={Route.useSearch()}
      initialTours={Route.useLoaderData().tours}
      // Drop empty values so the URL stays clean (and exactOptionalPropertyTypes holds).
      onSearch={(patch) =>
        void navigate({
          search: (prev) => parseCatalogSearch({ ...prev, ...patch }),
          replace: true,
        })
      }
    />
  );
}
