import { createFileRoute } from "@tanstack/react-router";
import { ContestPageView } from "@/components/contests/ContestPageView";
import ru from "@/i18n/ru";
import { fetchContestPage } from "@/lib/contests";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/contests/$slug")({
  // A guest's view on the server, for link previews; the page reads it again
  // with the user's session.
  loader: async ({ params }) => {
    try {
      return { page: await fetchContestPage(params.slug, "ru") };
    } catch {
      return { page: null };
    }
  },
  head: ({ loaderData, params }) => {
    const c = loaderData?.page?.contest;
    return {
      meta: seo({
        title: c ? `${c.title} — Tourricon` : `${ru.contests.title}`,
        description: c?.short_description || ru.contests.metaDescription,
        path: `/contests/${params.slug}`,
        image: c?.cover_url ?? null,
        type: "article",
      }),
      links: alternates(`/contests/${params.slug}`, "ru"),
    };
  },
  component: Contest,
});

function Contest() {
  const { slug } = Route.useParams();
  return <ContestPageView slug={slug} initial={Route.useLoaderData().page} />;
}
