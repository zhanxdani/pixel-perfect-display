import { createFileRoute } from "@tanstack/react-router";
import { PlaceholderPage } from "@/components/PlaceholderPage";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/for-organizers")({
  head: () => ({
    meta: [
      { title: "Организаторам — Tourricon" },
      { name: "description", content: ru.pages.forOrganizers.description },
      { property: "og:title", content: "Организаторам — Tourricon" },
      { property: "og:description", content: ru.pages.forOrganizers.description },
    ],
  }),
  component: () => (
    <PlaceholderPage
      title={ru.pages.forOrganizers.title}
      description={ru.pages.forOrganizers.description}
    />
  ),
});
