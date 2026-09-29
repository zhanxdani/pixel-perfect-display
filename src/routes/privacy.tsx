import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/LegalPage";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Политика конфиденциальности — Tourricon" },
      { name: "description", content: ru.pages.privacy.description },
      { property: "og:title", content: "Политика конфиденциальности — Tourricon" },
      { property: "og:description", content: ru.pages.privacy.description },
    ],
  }),
  component: () => <LegalPage title={ru.pages.privacy.title} sections={ru.legal.privacy} />,
});
