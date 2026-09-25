import { createFileRoute } from "@tanstack/react-router";
import { PlaceholderPage } from "@/components/PlaceholderPage";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/tours/$slug")({
  head: () => ({
    meta: [
      { title: "Тур — Tourricon" },
      { name: "description", content: ru.pages.tourDetail.description },
      { property: "og:title", content: "Тур — Tourricon" },
      { property: "og:description", content: ru.pages.tourDetail.description },
    ],
  }),
  component: TourDetail,
});

function TourDetail() {
  const { slug } = Route.useParams();
  return (
    <PlaceholderPage
      eyebrow={slug}
      title={ru.pages.tourDetail.title}
      description={ru.pages.tourDetail.description}
    />
  );
}
