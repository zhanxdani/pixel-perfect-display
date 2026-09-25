import { createFileRoute } from "@tanstack/react-router";
import { PlaceholderPage } from "@/components/PlaceholderPage";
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
  component: () => (
    <PlaceholderPage title={ru.pages.terms.title} description={ru.pages.terms.description} />
  ),
});
