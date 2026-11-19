import { createFileRoute } from "@tanstack/react-router";
import { sitemapResponse } from "@/lib/sitemap";

// /sitemap-shop.xml (docs/seo.md, «Sitemap»; docs/shop.md).
export const Route = createFileRoute("/sitemap-shop.xml")({
  server: { handlers: { GET: sitemapResponse("shop") } },
});
