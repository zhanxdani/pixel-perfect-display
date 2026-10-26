import { createFileRoute } from "@tanstack/react-router";
import { PartnersPageView } from "@/components/partners/PartnerViews";
import ky from "@/i18n/ky";
import { fetchPartnersSafe, usePartners } from "@/lib/partners";
import { alternates, seo } from "@/lib/seo";

// Tourricon's partners (docs/partners.md).
export const Route = createFileRoute("/ky/partners/")({
  loader: async () => ({ partners: await fetchPartnersSafe() }),
  head: () => ({
    meta: seo({
      title: `${ky.partners.pageTitle} — Tourricon`,
      description: ky.partners.pageLead,
      path: "/ky/partners",
      lang: "ky",
    }),
    links: alternates("/partners", "ky"),
  }),
  component: PartnersPage,
});

function PartnersPage() {
  return <PartnersPageView partners={usePartners(Route.useLoaderData().partners)} />;
}
