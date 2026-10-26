import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { EntryPageView } from "@/components/contests/EntryPageView";
import { NotFoundPage } from "@/components/NotFoundPage";
import { localePath } from "@/i18n";
import { parseEntrySearch } from "@/lib/contestSearch";
import { fetchContestEntry, useContestEntry } from "@/lib/contests";
import { fetchPageFactsOrNull } from "@/lib/pageLangs";
import { entryHead } from "@/lib/pageSeo";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createFileRoute("/en/contests/$slug_/entries/$entryId")({
  validateSearch: parseEntrySearch,
  // A guest's view on the server: the photo and title for search engines and
  // link previews. Unknown entry: 404 (its author still sees one on
  // moderation); under another contest's address: 301 to its own.
  loader: async ({ params }) => {
    if (!UUID.test(params.entryId)) throw notFound();
    const [entry, facts] = await Promise.all([
      fetchContestEntry(params.entryId, "en").catch(() => undefined),
      fetchPageFactsOrNull("contest", params.slug),
    ]);
    if (entry === null) throw notFound();
    if (entry && entry.contest.slug !== params.slug) {
      throw redirect({
        href: localePath("en", `/contests/${entry.contest.slug}/entries/${params.entryId}`),
        statusCode: 301,
      });
    }
    return { entry: entry ?? null, facts };
  },
  head: ({ loaderData, params }) => entryHead("en", params, loaderData),
  component: Entry,
  notFoundComponent: EntryNotFound,
});

function Entry() {
  const { slug, entryId } = Route.useParams();
  const search = Route.useSearch();
  return (
    <EntryPageView
      slug={slug}
      entryId={entryId}
      sort={search.sort ?? "new"}
      seed={search.seed ?? 0}
      initial={Route.useLoaderData().entry}
    />
  );
}

function EntryNotFound() {
  const { slug, entryId } = Route.useParams();
  const search = Route.useSearch();
  const sort = search.sort ?? "new";
  const seed = search.seed ?? 0;
  const entry = useContestEntry(entryId, "en", sort, seed).data;
  return entry ? (
    <EntryPageView slug={slug} entryId={entryId} sort={sort} seed={seed} initial={entry} />
  ) : (
    <NotFoundPage kind="entry" />
  );
}
