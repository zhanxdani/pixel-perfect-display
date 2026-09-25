import { createFileRoute } from "@tanstack/react-router";
import { PlaceholderPage } from "@/components/PlaceholderPage";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/tours/")({
  head: () => ({
    meta: [
      { title: "Туры по Кыргызстану — Tourricon" },
      { name: "description", content: ru.pages.tours.description },
      { property: "og:title", content: "Туры по Кыргызстану — Tourricon" },
      { property: "og:description", content: ru.pages.tours.description },
    ],
  }),
  component: () => (
    <PlaceholderPage title={ru.pages.tours.title} description={ru.pages.tours.description} />
  ),
});
