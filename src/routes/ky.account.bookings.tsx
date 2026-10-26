import { createFileRoute } from "@tanstack/react-router";
import { BookingsPage } from "@/components/account/pages/BookingsPage";
import ky from "@/i18n/ky";

export const Route = createFileRoute("/ky/account/bookings")({
  validateSearch: (search: Record<string, unknown>): { id?: string } =>
    typeof search["id"] === "string" ? { id: search["id"] } : {},
  head: () => ({
    meta: [
      { title: `${ky.cabinet.account.bookings.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: BookingsPage,
});
