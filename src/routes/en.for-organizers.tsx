import { createFileRoute } from "@tanstack/react-router";
import { ForOrganizersPage } from "@/components/pages/ForOrganizersPage";
import en from "@/i18n/en";
import { faqPage } from "@/lib/jsonld";
import { staticHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/en/for-organizers")({
  head: () =>
    staticHead("en", "forOrganizers", "/for-organizers", {
      nodes: [faqPage("en", en.forOrganizers.faq)],
    }),
  component: ForOrganizersPage,
});
