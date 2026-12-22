import { createFileRoute } from "@tanstack/react-router";
import { sitemapResponse } from "@/lib/sitemap";

// /sitemap-nomad-homes.xml (docs/seo.md, «Sitemap»; docs/nomad-homes.md).
export const Route = createFileRoute("/sitemap-nomad-homes.xml")({
  server: { handlers: { GET: sitemapResponse("nomad-homes") } },
});
