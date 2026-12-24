import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { SubmitEntryPage } from "@/components/contests/SubmitEntryPage";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/en/contests/$slug_/submit")({
  head: () => ({
    meta: [{ title: `${dictionary("en").contests.submit.title} — Tourricon` }, noindex()],
  }),
  component: Submit,
});

function Submit() {
  const { slug } = Route.useParams();
  return <SubmitEntryPage slug={slug} />;
}
