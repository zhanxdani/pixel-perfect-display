import { createFileRoute } from "@tanstack/react-router";
import { PartnershipPage } from "@/components/partners/PartnershipPage";
import { dictionary } from "@/i18n";
import { staticHead } from "@/lib/pageSeo";

// «Станьте партнёром» (docs/partners.md): the request form behind the card in the partners row.
export const Route = createFileRoute("/en/partnership")({
  head: () =>
    staticHead("en", "partnership", "/partnership", {
      image: {
        url: "/partners/become-partner-og.jpg",
        width: 1200,
        height: 742,
        alt: dictionary("en").partners.become.cardLabel,
      },
    }),
  component: PartnershipPage,
});
