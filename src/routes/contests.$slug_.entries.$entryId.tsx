import { createFileRoute } from "@tanstack/react-router";
import { EntryPageView } from "@/components/contests/EntryPageView";
import { parseEntrySearch } from "@/lib/contestSearch";
import ru from "@/i18n/ru";
import { contestPhotoUrl, fetchContestEntry } from "@/lib/contests";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/contests/$slug_/entries/$entryId")({
  validateSearch: parseEntrySearch,
  // A guest's view on the server: the photo and title for link previews.
  loader: async ({ params }) => {
    try {
      return { entry: await fetchContestEntry(params.entryId, "ru") };
    } catch {
      return { entry: null };
    }
  },
  head: ({ loaderData, params }) => {
    const p = loaderData?.entry;
    const title = p
      ? `${p.entry.title || ru.contests.gallery.untitled} — ${p.contest.title}`
      : ru.contests.entry.notFound;
    return {
      meta: seo({
        title,
        description: p?.entry.story || p?.contest.short_description || ru.contests.metaDescription,
        path: `/contests/${params.slug}/entries/${params.entryId}`,
        image: p ? contestPhotoUrl(p.entry) : null,
        imageAlt: title,
        type: "article",
      }),
    };
  },
  component: Entry,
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
