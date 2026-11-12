import { createFileRoute } from "@tanstack/react-router";
import { PartnershipPage } from "@/components/partners/PartnershipPage";
import { dictionary } from "@/i18n";
import { staticHead } from "@/lib/pageSeo";

// «Станьте партнёром» (docs/partners.md): the request form behind the card in the partners row.
export const Route = createFileRoute("/ky/partnership")({
  head: () =>
    staticHead("ky", "partnership", "/partnership", {
      image: {
        url: "/partners/become-partner-og.jpg",
        width: 1200,
        height: 742,
        alt: dictionary("ky").partners.become.cardLabel,
      },
    }),
  component: PartnershipPage,
});
