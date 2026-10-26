import { createFileRoute } from "@tanstack/react-router";
import { PartnersPageView } from "@/components/partners/PartnerViews";
import en from "@/i18n/en";
import { fetchPartnersSafe, usePartners } from "@/lib/partners";
import { alternates, seo } from "@/lib/seo";

// Tourricon's partners (docs/partners.md).
export const Route = createFileRoute("/en/partners/")({
  loader: async () => ({ partners: await fetchPartnersSafe() }),
  head: () => ({
    meta: seo({
      title: `${en.partners.pageTitle} — Tourricon`,
      description: en.partners.pageLead,
      path: "/en/partners",
      lang: "en",
    }),
    links: alternates("/partners", "en"),
  }),
  component: PartnersPage,
});

function PartnersPage() {
  return <PartnersPageView partners={usePartners(Route.useLoaderData().partners)} />;
}
