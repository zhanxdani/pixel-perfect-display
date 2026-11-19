import { createFileRoute } from "@tanstack/react-router";
import { ShopSellPage } from "@/components/shop/ShopSellPage";
import { shopSellHead } from "@/lib/shopSeo";

// «Стать продавцом» (docs/shop.md, «Режим магазина»): the application of a shop or a rental.
export const Route = createFileRoute("/shop/sell")({
  head: () => shopSellHead("ru"),
  component: ShopSellPage,
});
