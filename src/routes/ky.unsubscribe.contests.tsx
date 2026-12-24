import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { UnsubscribePage } from "@/components/contests/UnsubscribePage";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/ky/unsubscribe/contests")({
  validateSearch: (s: Record<string, unknown>): { token?: string } =>
    typeof s["token"] === "string" && s["token"] ? { token: s["token"] } : {},
  head: () => ({
    meta: [{ title: `${dictionary("ky").contests.unsubscribe.title} — Tourricon` }, noindex()],
  }),
  component: Unsubscribe,
});

function Unsubscribe() {
  const { token } = Route.useSearch();
  return <UnsubscribePage token={token} />;
}
