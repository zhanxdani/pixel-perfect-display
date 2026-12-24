import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { LegalPage } from "@/components/LegalPage";
import privacy from "@/i18n/legal/privacy.ru";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: seo({
      title: "Политика конфиденциальности — Tourricon",
      description: dictionary("ru").pages.privacy.description,
      path: "/privacy",
    }),
    links: alternates("/privacy", "ru"),
  }),
  component: () => <LegalPage doc="privacy" sections={privacy} />,
});
