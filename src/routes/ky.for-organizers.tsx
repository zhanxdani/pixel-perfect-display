import { createFileRoute } from "@tanstack/react-router";
import { ForOrganizersPage } from "@/components/pages/ForOrganizersPage";
import ky from "@/i18n/ky";
import { faqPage } from "@/lib/jsonld";
import { staticHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/ky/for-organizers")({
  head: () =>
    staticHead("ky", "forOrganizers", "/for-organizers", {
      nodes: [faqPage("ky", ky.forOrganizers.faq)],
    }),
  component: ForOrganizersPage,
});
