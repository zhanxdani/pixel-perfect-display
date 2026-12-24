import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { LegalPage } from "@/components/LegalPage";
import terms from "@/i18n/legal/terms.ky";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/ky/terms")({
  head: () => ({
    meta: seo({
      title: "Колдонуу шарттары — Tourricon",
      description: dictionary("ky").pages.terms.description,
      path: "/ky/terms",
      lang: "ky",
    }),
    links: alternates("/terms", "ky"),
  }),
  component: () => <LegalPage doc="terms" sections={terms} />,
});
