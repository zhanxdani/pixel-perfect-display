import { createFileRoute } from "@tanstack/react-router";
import { CatalogPage } from "@/components/tours/CatalogPage";
import ru from "@/i18n/ru";
import { catalogRobots, parseCatalogSearch, type CatalogSearch } from "@/lib/catalog";
import { catalogKey, fetchCatalogTours } from "@/lib/tours";
import { alternates, seo } from "@/lib/seo";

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
  head: ({ match }) => ({
    meta: seo({
      title: "Туры по Кыргызстану — Tourricon",
      description: ru.catalog.subtitle,
      path: "/tours",
      robots: catalogRobots(match.search),
    }),
    links: alternates("/tours", "ru"),
  }),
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
