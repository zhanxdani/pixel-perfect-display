import { createFileRoute } from "@tanstack/react-router";
import { MessagesPage } from "@/components/social/MessagesPage";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

// «Сообщения» in the organizer's cabinet (docs/team-chat.md): the same page as
// /account/messages — the chat with the Tourricon team on top, then friends.
export const Route = createFileRoute("/organizer/_cabinet/messages")({
  validateSearch: (search: Record<string, unknown>): { with?: string } =>
    typeof search["with"] === "string" && search["with"] ? { with: search["with"] } : {},
  head: () => ({
    meta: [{ title: `${ru.social.messages.title} — Tourricon` }, noindex()],
  }),
  component: () => <MessagesPage base="organizer" />,
});
