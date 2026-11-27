import { createFileRoute } from "@tanstack/react-router";
import { MessagesPage } from "@/components/social/MessagesPage";
import ky from "@/i18n/ky";
import { noindex } from "@/lib/seo";

// Messages between friends (docs/friend-chat.md): ?with=<nickname> opens a conversation.
export const Route = createFileRoute("/ky/account/messages")({
  validateSearch: (search: Record<string, unknown>): { with?: string } =>
    typeof search["with"] === "string" && search["with"] ? { with: search["with"] } : {},
  head: () => ({
    meta: [{ title: `${ky.social.messages.title} — Tourricon` }, noindex()],
  }),
  component: MessagesPage,
});
