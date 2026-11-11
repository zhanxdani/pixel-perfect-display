import { createFileRoute } from "@tanstack/react-router";
import { FriendsPage } from "@/components/social/FriendsPage";
import ky from "@/i18n/ky";
import { noindex } from "@/lib/seo";

// Friends and the feed (docs/social.md).
export const Route = createFileRoute("/ky/account/friends")({
  validateSearch: (search: Record<string, unknown>): { tab?: "feed" | "friends" | "blocked" } =>
    search["tab"] === "friends" || search["tab"] === "blocked" || search["tab"] === "feed"
      ? { tab: search["tab"] }
      : {},
  head: () => ({
    meta: [{ title: `${ky.social.friends.title} — Tourricon` }, noindex()],
  }),
  component: FriendsPage,
});
