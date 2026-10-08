import { createFileRoute } from "@tanstack/react-router";
import { SubmitEntryPage } from "@/components/contests/SubmitEntryPage";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/contests/$slug_/submit")({
  head: () => ({
    meta: [
      { title: `${ru.contests.submit.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Submit,
});

function Submit() {
  const { slug } = Route.useParams();
  return <SubmitEntryPage slug={slug} />;
}
