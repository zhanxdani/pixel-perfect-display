import { createFileRoute } from "@tanstack/react-router";
import { PlaceholderPage } from "@/components/PlaceholderPage";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "О проекте — Tourricon" },
      { name: "description", content: ru.pages.about.description },
      { property: "og:title", content: "О проекте — Tourricon" },
      { property: "og:description", content: ru.pages.about.description },
    ],
  }),
  component: () => (
    <PlaceholderPage title={ru.pages.about.title} description={ru.pages.about.description} />
  ),
});
