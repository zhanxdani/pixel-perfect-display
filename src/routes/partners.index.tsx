import { createFileRoute } from "@tanstack/react-router";
import { PartnersPageView } from "@/components/partners/PartnerViews";
import ru from "@/i18n/ru";
import { fetchPartnersSafe, usePartners } from "@/lib/partners";
import { alternates, seo } from "@/lib/seo";

// Tourricon's partners (docs/partners.md).
export const Route = createFileRoute("/partners/")({
  loader: async () => ({ partners: await fetchPartnersSafe() }),
  head: () => ({
    meta: seo({
      title: `${ru.partners.pageTitle} — Tourricon`,
      description: ru.partners.pageLead,
      path: "/partners",
    }),
    links: alternates("/partners", "ru"),
  }),
  component: PartnersPage,
});

function PartnersPage() {
  return <PartnersPageView partners={usePartners(Route.useLoaderData().partners)} />;
}
