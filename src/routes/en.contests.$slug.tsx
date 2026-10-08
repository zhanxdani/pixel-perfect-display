import { createFileRoute } from "@tanstack/react-router";
import { ContestPageView } from "@/components/contests/ContestPageView";
import en from "@/i18n/en";
import { fetchContestPage } from "@/lib/contests";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/en/contests/$slug")({
  // A guest's view on the server, for link previews; the page reads it again
  // with the user's session.
  loader: async ({ params }) => {
    try {
      return { page: await fetchContestPage(params.slug, "en") };
    } catch {
      return { page: null };
    }
  },
  head: ({ loaderData, params }) => {
    const c = loaderData?.page?.contest;
    return {
      meta: seo({
        title: c ? `${c.title} — Tourricon` : `${en.contests.title}`,
        description: c?.short_description || en.contests.metaDescription,
        path: `/en/contests/${params.slug}`,
        image: c?.cover_url ?? null,
        type: "article",
        lang: "en",
      }),
      links: alternates(`/contests/${params.slug}`, "en"),
    };
  },
  component: Contest,
});

function Contest() {
  const { slug } = Route.useParams();
  return <ContestPageView slug={slug} initial={Route.useLoaderData().page} />;
}
