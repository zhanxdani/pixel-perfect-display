import { createFileRoute } from "@tanstack/react-router";
import { SubmitEntryPage } from "@/components/contests/SubmitEntryPage";
import en from "@/i18n/en";

export const Route = createFileRoute("/en/contests/$slug_/submit")({
  head: () => ({
    meta: [
      { title: `${en.contests.submit.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Submit,
});

function Submit() {
  const { slug } = Route.useParams();
  return <SubmitEntryPage slug={slug} />;
}
