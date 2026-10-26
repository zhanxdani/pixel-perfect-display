import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/LegalPage";
import en from "@/i18n/en";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/en/privacy")({
  head: () => ({
    meta: seo({
      title: "Privacy policy — Tourricon",
      description: en.pages.privacy.description,
      path: "/en/privacy",
      lang: "en",
    }),
    links: alternates("/privacy", "en"),
  }),
  component: () => <LegalPage doc="privacy" />,
});
