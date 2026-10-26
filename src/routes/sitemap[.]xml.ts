import { createFileRoute } from "@tanstack/react-router";
import { sitemapResponse } from "@/lib/sitemap";

// /sitemap.xml (docs/seo.md, «Sitemap»).
export const Route = createFileRoute("/sitemap.xml")({
  server: { handlers: { GET: sitemapResponse("index") } },
});
