import { createFileRoute } from "@tanstack/react-router";
import { ShopPage } from "@/components/shop/ShopPage";
import { fetchShopHome, fetchShopItems, parseShopSearch, type ShopSearch } from "@/lib/shop";
import { shopHead } from "@/lib/shopSeo";

// The English «Всё для туристов» page (docs/shop.md), rendered with its cards on the
// server. category, mode, city, q and from (a tour's slug) are in the address.
export const Route = createFileRoute("/en/shop/")({
  validateSearch: (s: Record<string, unknown>): ShopSearch => parseShopSearch(s),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const [home, items] = await Promise.all([
      fetchShopHome("en").catch(() => null),
      fetchShopItems("en", deps).catch(() => null),
    ]);
    return { home, items };
  },
  head: ({ loaderData, match }) => shopHead("en", match.search, loaderData),
  component: Shop,
});

function Shop() {
  const navigate = Route.useNavigate();
  return (
    <ShopPage
      search={Route.useSearch()}
      initial={Route.useLoaderData()}
      // Empty values are dropped, so the address stays clean.
      onSearch={(patch) =>
        void navigate({
          search: (prev) => parseShopSearch({ ...prev, ...patch }),
          replace: true,
          resetScroll: false,
        })
      }
    />
  );
}
