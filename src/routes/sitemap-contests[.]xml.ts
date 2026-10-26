import { createFileRoute } from "@tanstack/react-router";
import { sitemapResponse } from "@/lib/sitemap";

// /sitemap-contests.xml (docs/seo.md, «Sitemap»).
export const Route = createFileRoute("/sitemap-contests.xml")({
  server: { handlers: { GET: sitemapResponse("contests") } },
});
