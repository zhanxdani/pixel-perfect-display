import { createFileRoute } from "@tanstack/react-router";
import { SubmitEntryPage } from "@/components/contests/SubmitEntryPage";
import ky from "@/i18n/ky";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/ky/contests/$slug_/submit")({
  head: () => ({
    meta: [{ title: `${ky.contests.submit.title} — Tourricon` }, noindex()],
  }),
  component: Submit,
});

function Submit() {
  const { slug } = Route.useParams();
  return <SubmitEntryPage slug={slug} />;
}
