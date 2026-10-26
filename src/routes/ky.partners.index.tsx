import { createFileRoute } from "@tanstack/react-router";
import { PartnersPage } from "@/components/partners/PartnersPage";
import ky from "@/i18n/ky";
import { fetchPartners } from "@/lib/partners";
import { alternates, seo } from "@/lib/seo";

// The Kyrgyz partners page (docs/partners.md), rendered with its cards on the server.
export const Route = createFileRoute("/ky/partners/")({
  loader: async () => ({ partners: await fetchPartners().catch(() => null) }),
  head: () => ({
    meta: seo({
      title: `${ky.partners.pageTitle} — Tourricon`,
      description: ky.partners.metaDescription,
      path: "/ky/partners",
      lang: "ky",
    }),
    links: alternates("/partners", "ky"),
  }),
  component: Partners,
});

function Partners() {
  return <PartnersPage initial={Route.useLoaderData().partners} />;
}
