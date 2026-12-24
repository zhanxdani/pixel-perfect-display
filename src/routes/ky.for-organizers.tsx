import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { ForOrganizersPage } from "@/components/pages/ForOrganizersPage";
import { faqPage } from "@/lib/jsonld";
import { staticHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/ky/for-organizers")({
  head: () =>
    staticHead("ky", "forOrganizers", "/for-organizers", {
      nodes: [faqPage("ky", dictionary("ky").forOrganizers.faq)],
    }),
  component: ForOrganizersPage,
});
