import { createFileRoute } from "@tanstack/react-router";
import { ContestPageView } from "@/components/contests/ContestPageView";
import ky from "@/i18n/ky";
import { fetchContestPage } from "@/lib/contests";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/ky/contests/$slug")({
  // A guest's view on the server, for link previews; the page reads it again
  // with the user's session.
  loader: async ({ params }) => {
    try {
      return { page: await fetchContestPage(params.slug, "ky") };
    } catch {
      return { page: null };
    }
  },
  head: ({ loaderData, params }) => {
    const c = loaderData?.page?.contest;
    return {
      meta: seo({
        title: c ? `${c.title} — Tourricon` : `${ky.contests.title}`,
        description: c?.short_description || ky.contests.metaDescription,
        path: `/ky/contests/${params.slug}`,
        image: c?.cover_url ?? null,
        type: "article",
        lang: "ky",
      }),
      links: alternates(`/contests/${params.slug}`, "ky"),
    };
  },
  component: Contest,
});

function Contest() {
  const { slug } = Route.useParams();
  return <ContestPageView slug={slug} initial={Route.useLoaderData().page} />;
}
