import { createFileRoute } from "@tanstack/react-router";
import { ShopGate } from "@/components/shop/ShopGate";
import { ShopSellPage } from "@/components/shop/ShopSellPage";
import { fetchShopSwitches } from "@/lib/shop";
import { shopSellHead } from "@/lib/shopSeo";

// «Стать продавцом» in English (docs/shop.md, «Как магазин появляется»): the
// application of a shop or a rental; the team approves it. While the section
// is hidden, visitors see that it is closed.
export const Route = createFileRoute("/en/shop/sell")({
  loader: ({ context }) => fetchShopSwitches(context.queryClient),
  head: ({ loaderData }) => shopSellHead("en", loaderData),
  component: Sell,
});

function Sell() {
  const data = Route.useLoaderData();
  return (
    <ShopGate open={data.shopOpen} flags={data.flags}>
      <ShopSellPage />
    </ShopGate>
  );
}
