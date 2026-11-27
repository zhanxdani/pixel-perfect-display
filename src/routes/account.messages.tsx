import { createFileRoute } from "@tanstack/react-router";
import { MessagesPage } from "@/components/social/MessagesPage";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

// Messages between friends (docs/friend-chat.md): ?with=<nickname> opens a conversation.
export const Route = createFileRoute("/account/messages")({
  validateSearch: (search: Record<string, unknown>): { with?: string } =>
    typeof search["with"] === "string" && search["with"] ? { with: search["with"] } : {},
  head: () => ({
    meta: [{ title: `${ru.social.messages.title} — Tourricon` }, noindex()],
  }),
  component: MessagesPage,
});
