import { createFileRoute, notFound } from "@tanstack/react-router";
import { ContestPageView } from "@/components/contests/ContestPageView";
import { NotFoundPage } from "@/components/NotFoundPage";
import { fetchContestPage, useContestPage } from "@/lib/contests";
import { fetchPageFactsOrNull } from "@/lib/pageLangs";
import { contestHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/ky/contests/$slug")({
  // A guest's view on the server, for search engines and link previews; the
  // page reads it again with the user's session. Unknown or draft: 404.
  loader: async ({ params }) => {
    const [page, facts] = await Promise.all([
      fetchContestPage(params.slug, "ky").catch(() => undefined),
      fetchPageFactsOrNull("contest", params.slug),
    ]);
    if (page === null) throw notFound();
    return { page: page ?? null, facts };
  },
  head: ({ loaderData, params }) => contestHead("ky", params.slug, loaderData),
  component: Contest,
  notFoundComponent: ContestNotFound,
});

function Contest() {
  const { slug } = Route.useParams();
  return <ContestPageView slug={slug} initial={Route.useLoaderData().page} />;
}

/** 404 from the server; in the browser an admin still sees a draft. */
function ContestNotFound() {
  const { slug } = Route.useParams();
  const page = useContestPage(slug, "ky").data;
  return page ? <ContestPageView slug={slug} initial={page} /> : <NotFoundPage kind="contest" />;
}
