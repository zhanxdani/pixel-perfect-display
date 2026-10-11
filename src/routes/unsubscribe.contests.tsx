import { createFileRoute } from "@tanstack/react-router";
import { UnsubscribePage } from "@/components/contests/UnsubscribePage";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/unsubscribe/contests")({
  validateSearch: (s: Record<string, unknown>): { token?: string } =>
    typeof s["token"] === "string" && s["token"] ? { token: s["token"] } : {},
  head: () => ({
    meta: [
      { title: `${ru.contests.unsubscribe.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Unsubscribe,
});

function Unsubscribe() {
  const { token } = Route.useSearch();
  return <UnsubscribePage token={token} />;
}
