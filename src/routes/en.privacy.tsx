import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { LegalPage } from "@/components/LegalPage";
import privacy from "@/i18n/legal/privacy.en";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/en/privacy")({
  head: () => ({
    meta: seo({
      title: "Privacy policy — Tourricon",
      description: dictionary("en").pages.privacy.description,
      path: "/en/privacy",
      lang: "en",
    }),
    links: alternates("/privacy", "en"),
  }),
  component: () => <LegalPage doc="privacy" sections={privacy} />,
});
