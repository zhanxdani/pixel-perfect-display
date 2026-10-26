import { createFileRoute } from "@tanstack/react-router";
import { TourEditor } from "@/components/tours/TourEditor";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/organizer/_cabinet/tours/new")({
  head: () => ({
    meta: [{ title: `${ru.tourEditor.newTitle} — Tourricon` }, noindex()],
  }),
  component: () => <TourEditor tour={null} />,
});
