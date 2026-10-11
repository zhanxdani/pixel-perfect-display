import { createFileRoute } from "@tanstack/react-router";
import { UnsubscribePage } from "@/components/contests/UnsubscribePage";
import en from "@/i18n/en";

export const Route = createFileRoute("/en/unsubscribe/contests")({
  validateSearch: (s: Record<string, unknown>): { token?: string } =>
    typeof s["token"] === "string" && s["token"] ? { token: s["token"] } : {},
  head: () => ({
    meta: [
      { title: `${en.contests.unsubscribe.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Unsubscribe,
});

function Unsubscribe() {
  const { token } = Route.useSearch();
  return <UnsubscribePage token={token} />;
}
