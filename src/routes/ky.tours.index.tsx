import { createFileRoute } from "@tanstack/react-router";
import { CatalogPage } from "@/components/tours/CatalogPage";
import ky from "@/i18n/ky";
import { catalogRobots, parseCatalogSearch, type CatalogSearch } from "@/lib/catalog";
import { catalogKey, fetchCatalogTours } from "@/lib/tours";
import { alternates, seo } from "@/lib/seo";

// The Kyrgyz catalog: the same page and URL parameters as /tours, cards in
// Kyrgyz, the search box through search_tours (docs/i18n.md).
export const Route = createFileRoute("/ky/tours/")({
  validateSearch: (s: Record<string, unknown>): CatalogSearch => parseCatalogSearch(s),
  loader: async ({ context }) => ({
    tours: await context.queryClient
      .ensureQueryData({ queryKey: catalogKey("ky"), queryFn: () => fetchCatalogTours("ky") })
      .catch(() => null),
  }),
  head: ({ match }) => ({
    meta: seo({
      title: "Кыргызстан боюнча турлар — Tourricon",
      description: ky.catalog.subtitle,
      path: "/ky/tours",
      robots: catalogRobots(match.search),
      lang: "ky",
    }),
    links: alternates("/tours", "ky"),
  }),
  component: KyrgyzCatalog,
});

function KyrgyzCatalog() {
  const navigate = Route.useNavigate();
  return (
    <CatalogPage
      search={Route.useSearch()}
      initialTours={Route.useLoaderData().tours}
      onSearch={(patch) =>
        void navigate({
          search: (prev) => parseCatalogSearch({ ...prev, ...patch }),
          replace: true,
        })
      }
    />
  );
}
