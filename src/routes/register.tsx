import { createFileRoute } from "@tanstack/react-router";
import { PlaceholderPage } from "@/components/PlaceholderPage";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/register")({
  head: () => ({
    meta: [
      { title: "Регистрация — Tourricon" },
      { name: "description", content: ru.pages.register.description },
      { property: "og:title", content: "Регистрация — Tourricon" },
      { property: "og:description", content: ru.pages.register.description },
    ],
  }),
  component: () => (
    <PlaceholderPage title={ru.pages.register.title} description={ru.pages.register.description} />
  ),
});
