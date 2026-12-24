import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { MessagesPage } from "@/components/social/MessagesPage";
import { noindex } from "@/lib/seo";

// Messages between friends (docs/friend-chat.md): ?with=<nickname> opens a conversation.
export const Route = createFileRoute("/en/account/messages")({
  validateSearch: (search: Record<string, unknown>): { with?: string } =>
    typeof search["with"] === "string" && search["with"] ? { with: search["with"] } : {},
  head: () => ({
    meta: [{ title: `${dictionary("en").social.messages.title} — Tourricon` }, noindex()],
  }),
  component: MessagesPage,
});
