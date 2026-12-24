import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { LegalPage } from "@/components/LegalPage";
import terms from "@/i18n/legal/terms.en";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/en/terms")({
  head: () => ({
    meta: seo({
      title: "Terms of use — Tourricon",
      description: dictionary("en").pages.terms.description,
      path: "/en/terms",
      lang: "en",
    }),
    links: alternates("/terms", "en"),
  }),
  component: () => <LegalPage doc="terms" sections={terms} />,
});
