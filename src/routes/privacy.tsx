import { createFileRoute } from "@tanstack/react-router";
import { PlaceholderPage } from "@/components/PlaceholderPage";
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
  component: () => (
    <PlaceholderPage title={ru.pages.privacy.title} description={ru.pages.privacy.description} />
  ),
});
