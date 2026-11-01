import { createFileRoute } from "@tanstack/react-router";
import { TelegramReturnPage } from "@/components/auth/pages/TelegramReturnPage";
import { noindex } from "@/lib/seo";

// Back from Telegram (docs/telegram.md): the session arrives in the fragment.
export const Route = createFileRoute("/en/auth/telegram")({
  head: () => ({ meta: [{ title: "Telegram — Tourricon" }, noindex()] }),
  component: TelegramReturnPage,
});
