import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { LegalPage } from "@/components/LegalPage";
import privacy from "@/i18n/legal/privacy.ky";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/ky/privacy")({
  head: () => ({
    meta: seo({
      title: "Купуялык саясаты — Tourricon",
      description: dictionary("ky").pages.privacy.description,
      path: "/ky/privacy",
      lang: "ky",
    }),
    links: alternates("/privacy", "ky"),
  }),
  component: () => <LegalPage doc="privacy" sections={privacy} />,
});
