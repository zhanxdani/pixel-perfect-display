import { createFileRoute } from "@tanstack/react-router";
import { ShopPage } from "@/components/shop/ShopPage";
import { ShopGate } from "@/components/shop/ShopGate";
import {
  loadShopHome,
  loadShopItems,
  fetchShopSwitches,
  parseShopSearch,
  type ShopSearch,
} from "@/lib/shop";
import { shopHead } from "@/lib/shopSeo";

// The English «Всё для туристов» page (docs/shop.md), rendered with its cards on the
// server. category, mode, city, q and from (a tour's slug) are in the address.
export const Route = createFileRoute("/en/shop/")({
  validateSearch: (s: Record<string, unknown>): ShopSearch => parseShopSearch(s),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps, context }) => {
    const [home, items, switches] = await Promise.all([
      loadShopHome(context.queryClient, "en").catch(() => null),
      loadShopItems(context.queryClient, "en", deps).catch(() => null),
      // Hidden by an administrator: visitors see «закрыт» (docs/shop.md, «Скрыть раздел»).
      fetchShopSwitches(context.queryClient),
    ]);
    return { home, items, ...switches };
  },
  head: ({ loaderData, match }) => shopHead("en", match.search, loaderData),
  component: Shop,
});

function Shop() {
  const navigate = Route.useNavigate();
  const data = Route.useLoaderData();
  return (
    <ShopGate open={data.shopOpen} flags={data.flags}>
      <ShopPage
        search={Route.useSearch()}
        initial={data}
        // Empty values are dropped, so the address stays clean.
        onSearch={(patch) =>
          void navigate({
            search: (prev) => parseShopSearch({ ...prev, ...patch }),
            replace: true,
            resetScroll: false,
          })
        }
      />
    </ShopGate>
  );
}
