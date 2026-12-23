import { createFileRoute } from "@tanstack/react-router";
import { BookingsPage } from "@/components/account/pages/BookingsPage";
import en from "@/i18n/en";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/en/account/bookings")({
  // ?id= highlights a booking; ?tab=gear opens «Снаряжение» (docs/shop.md),
  // ?tab=hotels — «Отели» (docs/hotels-plan.md),
  // ?chat= opens the chat of a booking (docs/booking-chat.md).
  validateSearch: (
    search: Record<string, unknown>,
  ): { id?: string; tab?: "gear" | "hotels"; chat?: string } => ({
    ...(typeof search["id"] === "string" ? { id: search["id"] } : {}),
    ...(search["tab"] === "gear" || search["tab"] === "hotels" ? { tab: search["tab"] } : {}),
    ...(typeof search["chat"] === "string" ? { chat: search["chat"] } : {}),
  }),
  head: () => ({
    meta: [{ title: `${en.cabinet.account.bookings.title} — Tourricon` }, noindex()],
  }),
  component: BookingsPage,
});
