import { createFileRoute } from "@tanstack/react-router";
import { sitemapResponse } from "@/lib/sitemap";

// /sitemap-pages.xml (docs/seo.md, «Sitemap»).
export const Route = createFileRoute("/sitemap-pages.xml")({
  server: { handlers: { GET: sitemapResponse("pages") } },
});
