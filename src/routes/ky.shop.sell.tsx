import { createFileRoute } from "@tanstack/react-router";
import { ShopSellPage } from "@/components/shop/ShopSellPage";
import { shopSellHead } from "@/lib/shopSeo";

// «Стать продавцом» in Kyrgyz (docs/shop.md, «Режим магазина»).
export const Route = createFileRoute("/ky/shop/sell")({
  head: () => shopSellHead("ky"),
  component: ShopSellPage,
});
