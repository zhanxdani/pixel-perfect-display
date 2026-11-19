import { createFileRoute } from "@tanstack/react-router";
import { ShopSellPage } from "@/components/shop/ShopSellPage";
import { shopSellHead } from "@/lib/shopSeo";

// «Стать продавцом» in English (docs/shop.md, «Режим магазина»).
export const Route = createFileRoute("/en/shop/sell")({
  head: () => shopSellHead("en"),
  component: ShopSellPage,
});
