import { createFileRoute } from "@tanstack/react-router";
import { CatalogPage } from "@/components/tours/CatalogPage";
import {
  catalogRobots,
  filterCatalogTours,
  parseCatalogSearch,
  type CatalogSearch,
} from "@/lib/catalog";
import { loadCatalogPage } from "@/lib/catalogPage";
import { breadcrumbs, itemList } from "@/lib/jsonld";
import { staticHead, trail } from "@/lib/pageSeo";

// The English catalog: the same page and URL parameters as /tours, cards in
// English, the search box through search_tours (docs/i18n.md).
export const Route = createFileRoute("/en/tours/")({
  validateSearch: (s: Record<string, unknown>): CatalogSearch => parseCatalogSearch(s),
  loader: ({ context }) => loadCatalogPage(context.queryClient, "en"),
  head: ({ loaderData, match }) => {
    const robots = catalogRobots(match.search);
    // The cards the page shows, in its order (indexable addresses only).
    const tours =
      robots === "index,follow" ? filterCatalogTours(loaderData?.tours ?? [], match.search) : [];
    return staticHead("en", "tours", "/tours", {
      robots,
      nodes: [
        itemList(
          "en",
          tours.slice(0, 100).map((t) => ({ name: t.title, path: `/tours/${t.slug}` })),
        ),
        breadcrumbs("en", trail("en")),
      ],
    });
  },
  component: EnglishCatalog,
});

function EnglishCatalog() {
  const navigate = Route.useNavigate();
  return (
    <CatalogPage
      search={Route.useSearch()}
      initial={Route.useLoaderData()}
      onSearch={(patch) =>
        void navigate({
          search: (prev) => parseCatalogSearch({ ...prev, ...patch }),
          replace: true,
        })
      }
    />
  );
}
