import { createFileRoute } from "@tanstack/react-router";
import { BookingsPage } from "@/components/account/pages/BookingsPage";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/account/bookings")({
  validateSearch: (search: Record<string, unknown>): { id?: string } =>
    typeof search["id"] === "string" ? { id: search["id"] } : {},
  head: () => ({
    meta: [
      { title: `${ru.cabinet.account.bookings.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: BookingsPage,
});
