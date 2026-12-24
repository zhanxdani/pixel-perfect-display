import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { ForOrganizersPage } from "@/components/pages/ForOrganizersPage";
import { faqPage } from "@/lib/jsonld";
import { staticHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/for-organizers")({
  head: () =>
    staticHead("ru", "forOrganizers", "/for-organizers", {
      nodes: [faqPage("ru", dictionary("ru").forOrganizers.faq)],
    }),
  component: ForOrganizersPage,
});
