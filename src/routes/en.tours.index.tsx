import { createFileRoute } from "@tanstack/react-router";
import { CatalogPage } from "@/components/tours/CatalogPage";
import en from "@/i18n/en";
import { catalogRobots, parseCatalogSearch, type CatalogSearch } from "@/lib/catalog";
import { catalogKey, fetchCatalogTours } from "@/lib/tours";
import { alternates, seo } from "@/lib/seo";

// The English catalog: the same page and URL parameters as /tours, cards in
// English, the search box through search_tours (docs/i18n.md).
export const Route = createFileRoute("/en/tours/")({
  validateSearch: (s: Record<string, unknown>): CatalogSearch => parseCatalogSearch(s),
  loader: async ({ context }) => ({
    tours: await context.queryClient
      .ensureQueryData({ queryKey: catalogKey("en"), queryFn: () => fetchCatalogTours("en") })
      .catch(() => null),
  }),
  head: ({ match }) => ({
    meta: seo({
      title: "Tours in Kyrgyzstan — Tourricon",
      description: en.catalog.subtitle,
      path: "/en/tours",
      robots: catalogRobots(match.search),
      lang: "en",
    }),
    links: alternates("/tours", "en"),
  }),
  component: EnglishCatalog,
});

function EnglishCatalog() {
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
