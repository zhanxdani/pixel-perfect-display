import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { ForOrganizersPage } from "@/components/pages/ForOrganizersPage";
import { faqPage } from "@/lib/jsonld";
import { staticHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/en/for-organizers")({
  head: () =>
    staticHead("en", "forOrganizers", "/for-organizers", {
      nodes: [faqPage("en", dictionary("en").forOrganizers.faq)],
    }),
  component: ForOrganizersPage,
});
