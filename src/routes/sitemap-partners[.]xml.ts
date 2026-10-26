import { createFileRoute } from "@tanstack/react-router";
import { sitemapResponse } from "@/lib/sitemap";

// /sitemap-partners.xml (docs/seo.md, «Sitemap»).
export const Route = createFileRoute("/sitemap-partners.xml")({
  server: { handlers: { GET: sitemapResponse("partners") } },
});
