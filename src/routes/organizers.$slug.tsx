import { createFileRoute } from "@tanstack/react-router";
import { PlaceholderPage } from "@/components/PlaceholderPage";
import ru from "@/i18n/ru";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/organizers/$slug")({
  head: ({ params }) => ({
    meta: seo({
      title: "Организатор туров — Tourricon",
      description: ru.pages.organizer.description,
      path: `/organizers/${params.slug}`,
    }),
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
