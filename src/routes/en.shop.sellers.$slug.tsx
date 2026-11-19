import { createFileRoute, notFound } from "@tanstack/react-router";
import { NotFoundPage } from "@/components/NotFoundPage";
import { ShopSellerPage } from "@/components/shop/ShopSellerPage";
import { fetchShopSeller, useShopSeller } from "@/lib/shop";
import { shopSellerHead } from "@/lib/shopSeo";

// A shop's English page in «Всё для туристов» (docs/shop.md): read on the server for
// search engines and link previews. A hidden or unknown shop: 404 (an admin still sees it).
export const Route = createFileRoute("/en/shop/sellers/$slug")({
  loader: async ({ params }) => {
    const seller = await fetchShopSeller(params.slug, "en").catch(() => undefined);
    if (seller === null) throw notFound();
    return { seller };
  },
  head: ({ loaderData, params }) => shopSellerHead("en", params.slug, loaderData),
  component: Seller,
  notFoundComponent: SellerNotFound,
});

function Seller() {
  const { slug } = Route.useParams();
  return <ShopSellerPage slug={slug} initial={Route.useLoaderData().seller} />;
}

function SellerNotFound() {
  const { slug } = Route.useParams();
  const found = useShopSeller(slug, "en").data;
  return found ? (
    <ShopSellerPage slug={slug} initial={found} />
  ) : (
    <NotFoundPage kind="shopSeller" />
  );
}
