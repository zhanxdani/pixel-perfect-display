import { createFileRoute } from "@tanstack/react-router";
import { sitemapResponse } from "@/lib/sitemap";

// /sitemap-hotels.xml (docs/seo.md, «Sitemap»; docs/hotels-plan.md).
export const Route = createFileRoute("/sitemap-hotels.xml")({
  server: { handlers: { GET: sitemapResponse("hotels") } },
});
