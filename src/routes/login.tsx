import { createFileRoute } from "@tanstack/react-router";
import { PlaceholderPage } from "@/components/PlaceholderPage";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Войти — Tourricon" },
      { name: "description", content: ru.pages.login.description },
      { property: "og:title", content: "Войти — Tourricon" },
      { property: "og:description", content: ru.pages.login.description },
    ],
  }),
  component: () => (
    <PlaceholderPage title={ru.pages.login.title} description={ru.pages.login.description} />
  ),
});
