import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/LegalPage";
import ru from "@/i18n/ru";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: seo({
      title: "Пользовательское соглашение — Tourricon",
      description: ru.pages.terms.description,
      path: "/terms",
    }),
  }),
  component: () => <LegalPage title={ru.pages.terms.title} sections={ru.legal.terms} />,
});
