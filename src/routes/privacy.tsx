import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/LegalPage";
import ru from "@/i18n/ru";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: seo({
      title: "Политика конфиденциальности — Tourricon",
      description: ru.pages.privacy.description,
      path: "/privacy",
    }),
  }),
  component: () => <LegalPage title={ru.pages.privacy.title} sections={ru.legal.privacy} />,
});
