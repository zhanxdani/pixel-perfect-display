import { createFileRoute } from "@tanstack/react-router";
import { FriendsPage } from "@/components/social/FriendsPage";
import en from "@/i18n/en";
import { noindex } from "@/lib/seo";

// Friends and the feed (docs/social.md).
export const Route = createFileRoute("/en/account/friends")({
  validateSearch: (search: Record<string, unknown>): { tab?: "feed" | "friends" | "blocked" } =>
    search["tab"] === "friends" || search["tab"] === "blocked" || search["tab"] === "feed"
      ? { tab: search["tab"] }
      : {},
  head: () => ({
    meta: [{ title: `${en.social.friends.title} — Tourricon` }, noindex()],
  }),
  component: FriendsPage,
});
