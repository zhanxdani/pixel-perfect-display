import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/LegalPage";
import ky from "@/i18n/ky";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/ky/terms")({
  head: () => ({
    meta: seo({
      title: "Колдонуу шарттары — Tourricon",
      description: ky.pages.terms.description,
      path: "/ky/terms",
      lang: "ky",
    }),
    links: alternates("/terms", "ky"),
  }),
  component: () => <LegalPage doc="terms" />,
});
