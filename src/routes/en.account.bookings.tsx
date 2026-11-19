import { createFileRoute } from "@tanstack/react-router";
import { BookingsPage } from "@/components/account/pages/BookingsPage";
import en from "@/i18n/en";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/en/account/bookings")({
  // ?id= highlights a booking; ?tab=gear opens «Снаряжение» (docs/shop.md).
  validateSearch: (search: Record<string, unknown>): { id?: string; tab?: "gear" } => ({
    ...(typeof search["id"] === "string" ? { id: search["id"] } : {}),
    ...(search["tab"] === "gear" ? { tab: "gear" as const } : {}),
  }),
  head: () => ({
    meta: [{ title: `${en.cabinet.account.bookings.title} — Tourricon` }, noindex()],
  }),
  component: BookingsPage,
});
