import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/LegalPage";
import en from "@/i18n/en";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/en/terms")({
  head: () => ({
    meta: seo({
      title: "Terms of use — Tourricon",
      description: en.pages.terms.description,
      path: "/en/terms",
      lang: "en",
    }),
    links: alternates("/terms", "en"),
  }),
  component: () => <LegalPage doc="terms" />,
});
