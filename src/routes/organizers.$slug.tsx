import { createFileRoute } from "@tanstack/react-router";
import { PlaceholderPage } from "@/components/PlaceholderPage";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/organizers/$slug")({
  head: () => ({
    meta: [
      { title: "Организатор туров — Tourricon" },
      { name: "description", content: ru.pages.organizer.description },
      { property: "og:title", content: "Организатор туров — Tourricon" },
      { property: "og:description", content: ru.pages.organizer.description },
    ],
  }),
  component: OrganizerPage,
});

function OrganizerPage() {
  const { slug } = Route.useParams();
  return (
    <PlaceholderPage
      eyebrow={slug}
      title={ru.pages.organizer.title}
      description={ru.pages.organizer.description}
    />
  );
}
