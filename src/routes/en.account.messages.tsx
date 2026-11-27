import { createFileRoute } from "@tanstack/react-router";
import { MessagesPage } from "@/components/social/MessagesPage";
import en from "@/i18n/en";
import { noindex } from "@/lib/seo";

// Messages between friends (docs/friend-chat.md): ?with=<nickname> opens a conversation.
export const Route = createFileRoute("/en/account/messages")({
  validateSearch: (search: Record<string, unknown>): { with?: string } =>
    typeof search["with"] === "string" && search["with"] ? { with: search["with"] } : {},
  head: () => ({
    meta: [{ title: `${en.social.messages.title} — Tourricon` }, noindex()],
  }),
  component: MessagesPage,
});
