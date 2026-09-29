import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/LegalPage";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Пользовательское соглашение — Tourricon" },
      { name: "description", content: ru.pages.terms.description },
      { property: "og:title", content: "Пользовательское соглашение — Tourricon" },
      { property: "og:description", content: ru.pages.terms.description },
    ],
  }),
  component: () => <LegalPage title={ru.pages.terms.title} sections={ru.legal.terms} />,
});
