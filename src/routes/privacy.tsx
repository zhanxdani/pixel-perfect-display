import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/LegalPage";
import ru from "@/i18n/ru";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: seo({
      title: "Политика конфиденциальности — Tourricon",
      description: ru.pages.privacy.description,
      path: "/privacy",
    }),
    links: alternates("/privacy", "ru"),
  }),
  component: () => <LegalPage doc="privacy" />,
});
