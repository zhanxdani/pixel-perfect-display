import type { QueryClient } from "@tanstack/react-query";
import type { SiteLang } from "@/i18n";
import { loadGuides, type Guide } from "@/lib/hikeGuides";
import { staticHead } from "@/lib/pageSeo";
import { loadSiteFlags } from "@/lib/siteFlags";

/** What the loader of /guides gives the page and its head. */
export type GuidesLoaderData = {
  guides: Guide[] | null;
  /** The flag «hike_guides» is open to every visitor in this language. */
  open: boolean;
};

/**
 * The loader of /guides (docs/hike-guides.md): the articles for the page drawn
 * on the server, and whether the page is open to everyone — until then it
 * stays out of search.
 */
export async function loadGuidesPage(
  lang: SiteLang,
  queryClient?: QueryClient,
): Promise<GuidesLoaderData> {
  const [flags, guides] = await Promise.all([
    loadSiteFlags(queryClient),
    loadGuides(lang, queryClient),
  ]);
  const flag = flags.hike_guides;
  const open = flag?.audience === "all" && (!flag.langs?.length || flag.langs.includes(lang));
  return { guides, open };
}

/** head() of /guides: noindex while the flag is not open to everyone. */
export const guidesHead = (lang: SiteLang, data: GuidesLoaderData | undefined) =>
  staticHead(lang, "guides", "/guides", data?.open ? {} : { robots: "noindex,follow" });
