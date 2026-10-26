import { createFileRoute } from "@tanstack/react-router";
import { sitemapResponse } from "@/lib/sitemap";

// /sitemap-organizers.xml (docs/seo.md, «Sitemap»).
export const Route = createFileRoute("/sitemap-organizers.xml")({
  server: { handlers: { GET: sitemapResponse("organizers") } },
});
