import type { QueryClient } from "@tanstack/react-query";
import type { SiteLang } from "@/i18n";
import { loadGuides, type Guide } from "@/lib/hikeGuides";
import { flaggedHead } from "@/lib/pageSeo";
import { loadSiteFlags, searchLangs } from "@/lib/siteFlags";

/** What the loader of /guides gives the page and its head. */
export type GuidesLoaderData = {
  guides: Guide[] | null;
  /** The languages search may show the page in: those the flag «hike_guides» is open to every visitor in. */
  langs: readonly SiteLang[];
};

/**
 * The loader of /guides (docs/hike-guides.md): the articles for the page drawn
 * on the server, and the languages the page is open to everyone in — in the
 * others it stays out of search.
 */
export async function loadGuidesPage(
  lang: SiteLang,
  queryClient?: QueryClient,
): Promise<GuidesLoaderData> {
  const [flags, guides] = await Promise.all([
    loadSiteFlags(queryClient),
    loadGuides(lang, queryClient),
  ]);
  return { guides, langs: searchLangs(flags, "hike_guides") };
}

/** head() of /guides: noindex while the flag is not open to everyone. */
export const guidesHead = (lang: SiteLang, data: GuidesLoaderData | undefined) =>
  flaggedHead(lang, "guides", "/guides", data?.langs ?? []);
