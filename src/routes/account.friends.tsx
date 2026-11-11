import { createFileRoute } from "@tanstack/react-router";
import { FriendsPage } from "@/components/social/FriendsPage";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

// Friends and the feed (docs/social.md).
export const Route = createFileRoute("/account/friends")({
  validateSearch: (search: Record<string, unknown>): { tab?: "feed" | "friends" | "blocked" } =>
    search["tab"] === "friends" || search["tab"] === "blocked" || search["tab"] === "feed"
      ? { tab: search["tab"] }
      : {},
  head: () => ({
    meta: [{ title: `${ru.social.friends.title} — Tourricon` }, noindex()],
  }),
  component: FriendsPage,
});
