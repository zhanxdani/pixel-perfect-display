import { createFileRoute } from "@tanstack/react-router";
import { PartnersPage } from "@/components/partners/PartnersPage";
import ru from "@/i18n/ru";
import { fetchPartners } from "@/lib/partners";
import { alternates, seo } from "@/lib/seo";

// The partners page (docs/partners.md), rendered with its cards on the server.
export const Route = createFileRoute("/partners/")({
  loader: async () => ({ partners: await fetchPartners().catch(() => null) }),
  head: () => ({
    meta: seo({
      title: `${ru.partners.pageTitle} — Tourricon`,
      description: ru.partners.metaDescription,
      path: "/partners",
    }),
    links: alternates("/partners", "ru"),
  }),
  component: Partners,
});

function Partners() {
  return <PartnersPage initial={Route.useLoaderData().partners} />;
}
