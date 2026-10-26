import { createFileRoute } from "@tanstack/react-router";
import { BookingsPage } from "@/components/account/pages/BookingsPage";
import en from "@/i18n/en";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/en/account/bookings")({
  validateSearch: (search: Record<string, unknown>): { id?: string } =>
    typeof search["id"] === "string" ? { id: search["id"] } : {},
  head: () => ({
    meta: [{ title: `${en.cabinet.account.bookings.title} — Tourricon` }, noindex()],
  }),
  component: BookingsPage,
});
