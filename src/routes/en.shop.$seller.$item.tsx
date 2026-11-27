import { createFileRoute, notFound } from "@tanstack/react-router";
import { NotFoundPage } from "@/components/NotFoundPage";
import { ShopGate } from "@/components/shop/ShopGate";
import { ShopItemPage } from "@/components/shop/ShopItemPage";
import {
  fetchShopItem,
  fetchShopSwitches,
  parseShopSearch,
  useShopItem,
  type ShopMode,
} from "@/lib/shop";
import { shopItemHead } from "@/lib/shopSeo";

// A thing's English page in «Всё для туристов» (docs/shop.md): read on the server for
// search engines and link previews. A hidden or unknown thing: 404 (an admin still sees it).
// ?from=<a tour's slug>: the traveller came from that tour; ?mode=buy opens the form on «Купить».
export const Route = createFileRoute("/en/shop/$seller/$item")({
  validateSearch: (s: Record<string, unknown>): { from?: string; mode?: ShopMode } => {
    const { from, mode } = parseShopSearch(s);
    return { ...(from ? { from } : {}), ...(mode ? { mode } : {}) };
  },
  loader: async ({ params, context }) => {
    const [item, switches] = await Promise.all([
      fetchShopItem(params.seller, params.item, "en").catch(() => undefined),
      fetchShopSwitches(context.queryClient),
    ]);
    if (item === null) throw notFound();
    return { item, ...switches };
  },
  head: ({ loaderData, params }) => shopItemHead("en", params, loaderData),
  component: Item,
  notFoundComponent: ItemNotFound,
});

function Item() {
  const { seller, item } = Route.useParams();
  const { from, mode } = Route.useSearch();
  const data = Route.useLoaderData();
  return (
    <ShopGate open={data.shopOpen} flags={data.flags}>
      <ShopItemPage seller={seller} slug={item} initial={data.item} mode={mode} from={from} />
    </ShopGate>
  );
}

function ItemNotFound() {
  const { seller, item } = Route.useParams();
  const found = useShopItem(seller, item, "en").data;
  return found ? (
    <ShopItemPage seller={seller} slug={item} initial={found} />
  ) : (
    <NotFoundPage kind="shopItem" />
  );
}
