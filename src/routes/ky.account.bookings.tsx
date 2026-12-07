import { createFileRoute } from "@tanstack/react-router";
import { BookingsPage } from "@/components/account/pages/BookingsPage";
import ky from "@/i18n/ky";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/ky/account/bookings")({
  // ?id= highlights a booking; ?tab=gear opens «Снаряжение» (docs/shop.md),
  // ?tab=homes — «Дома» (docs/nomad-homes.md);
  // ?chat= opens the chat of a booking (docs/booking-chat.md).
  validateSearch: (
    search: Record<string, unknown>,
  ): { id?: string; tab?: "gear" | "homes"; chat?: string } => ({
    ...(typeof search["id"] === "string" ? { id: search["id"] } : {}),
    ...(search["tab"] === "gear" || search["tab"] === "homes" ? { tab: search["tab"] } : {}),
    ...(typeof search["chat"] === "string" ? { chat: search["chat"] } : {}),
  }),
  head: () => ({
    meta: [{ title: `${ky.cabinet.account.bookings.title} — Tourricon` }, noindex()],
  }),
  component: BookingsPage,
});
