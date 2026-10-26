import { createFileRoute } from "@tanstack/react-router";
import { UnsubscribePage } from "@/components/contests/UnsubscribePage";
import ky from "@/i18n/ky";

export const Route = createFileRoute("/ky/unsubscribe/contests")({
  validateSearch: (s: Record<string, unknown>): { token?: string } =>
    typeof s["token"] === "string" && s["token"] ? { token: s["token"] } : {},
  head: () => ({
    meta: [
      { title: `${ky.contests.unsubscribe.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Unsubscribe,
});

function Unsubscribe() {
  const { token } = Route.useSearch();
  return <UnsubscribePage token={token} />;
}
