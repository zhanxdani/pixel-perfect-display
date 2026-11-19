import { createFileRoute, notFound } from "@tanstack/react-router";
import { NotFoundPage } from "@/components/NotFoundPage";
import { ShopItemPage } from "@/components/shop/ShopItemPage";
import { fetchShopItem, parseShopSearch, useShopItem, type ShopMode } from "@/lib/shop";
import { shopItemHead } from "@/lib/shopSeo";

// A thing's Kyrgyz page in «Всё для туристов» (docs/shop.md): read on the server for
// search engines and link previews. A hidden or unknown thing: 404 (an admin still sees it).
// ?from=<a tour's slug>: the traveller came from that tour; ?mode=buy opens the form on «Купить».
export const Route = createFileRoute("/ky/shop/$seller/$item")({
  validateSearch: (s: Record<string, unknown>): { from?: string; mode?: ShopMode } => {
    const { from, mode } = parseShopSearch(s);
    return { ...(from ? { from } : {}), ...(mode ? { mode } : {}) };
  },
  loader: async ({ params }) => {
    const item = await fetchShopItem(params.seller, params.item, "ky").catch(() => undefined);
    if (item === null) throw notFound();
    return { item };
  },
  head: ({ loaderData, params }) => shopItemHead("ky", params, loaderData),
  component: Item,
  notFoundComponent: ItemNotFound,
});

function Item() {
  const { seller, item } = Route.useParams();
  const { from, mode } = Route.useSearch();
  return (
    <ShopItemPage
      seller={seller}
      slug={item}
      initial={Route.useLoaderData().item}
      mode={mode}
      from={from}
    />
  );
}

function ItemNotFound() {
  const { seller, item } = Route.useParams();
  const found = useShopItem(seller, item, "ky").data;
  return found ? (
    <ShopItemPage seller={seller} slug={item} initial={found} />
  ) : (
    <NotFoundPage kind="shopItem" />
  );
}
