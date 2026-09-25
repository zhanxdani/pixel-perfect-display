import { createFileRoute } from "@tanstack/react-router";
import { TourEditor } from "@/components/tours/TourEditor";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/organizer/_cabinet/tours/new")({
  head: () => ({
    meta: [
      { title: `${ru.tourEditor.newTitle} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => <TourEditor tour={null} />,
});
