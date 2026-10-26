import { createFileRoute } from "@tanstack/react-router";
import { ForOrganizersPage } from "@/components/pages/ForOrganizersPage";
import ru from "@/i18n/ru";
import { faqPage } from "@/lib/jsonld";
import { staticHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/for-organizers")({
  head: () =>
    staticHead("ru", "forOrganizers", "/for-organizers", {
      nodes: [faqPage("ru", ru.forOrganizers.faq)],
    }),
  component: ForOrganizersPage,
});
