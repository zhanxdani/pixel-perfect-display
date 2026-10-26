import { createFileRoute } from "@tanstack/react-router";
import { sitemapResponse } from "@/lib/sitemap";

// /sitemap-tours.xml (docs/seo.md, «Sitemap»).
export const Route = createFileRoute("/sitemap-tours.xml")({
  server: { handlers: { GET: sitemapResponse("tours") } },
});
