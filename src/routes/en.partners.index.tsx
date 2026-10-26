import { createFileRoute } from "@tanstack/react-router";
import { PartnersPage } from "@/components/partners/PartnersPage";
import en from "@/i18n/en";
import { fetchPartners } from "@/lib/partners";
import { alternates, seo } from "@/lib/seo";

// The English partners page (docs/partners.md), rendered with its cards on the server.
export const Route = createFileRoute("/en/partners/")({
  loader: async () => ({ partners: await fetchPartners().catch(() => null) }),
  head: () => ({
    meta: seo({
      title: `${en.partners.pageTitle} — Tourricon`,
      description: en.partners.metaDescription,
      path: "/en/partners",
      lang: "en",
    }),
    links: alternates("/partners", "en"),
  }),
  component: Partners,
});

function Partners() {
  return <PartnersPage initial={Route.useLoaderData().partners} />;
}
