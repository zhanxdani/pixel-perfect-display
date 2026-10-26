import { isSiteLang, type SiteLang } from "@/i18n";
import { INDEX_DEMO_CONTENT, type Robots } from "@/lib/seo";
import { untypedSupabase } from "@/lib/tours";

/*
 * Which languages a tour, organizer, partner or contest page exists in
 * (docs/seo.md, «Непереведённые страницы»): sitemap_entries() in the
 * database (supabase/migrations/20261026200000_cc_sitemap.sql) — the
 * original language and every language with a translation. One answer for
 * hreflang, the robots tag of a page and the sitemaps: a language whose text
 * fell back to another one is not a page of its own.
 */

export type PageKind = "tour" | "organizer" | "partner" | "contest";

export type PageFacts = {
  slug: string;
  /** The languages the page exists in, its original language first. */
  langs: SiteLang[];
  isDemo: boolean;
  /** The latest change of the entity or of one of its translations. */
  updatedAt: string | null;
};

type Row = {
  kind: string;
  slug: string;
  updated_at: string | null;
  is_demo: boolean;
  langs: string[] | null;
};

/** Partners have no is_demo: the sample ones (cc_partners_demo) have slugs starting with demo-. */
const SAMPLE_PARTNER = /^demo-/;

const toFacts = (r: Row): PageFacts => {
  const langs = (r.langs ?? []).filter(isSiteLang);
  return {
    slug: r.slug,
    langs: langs.length ? langs : ["ru"],
    isDemo: r.is_demo || (r.kind === "partner" && SAMPLE_PARTNER.test(r.slug)),
    updatedAt: r.updated_at,
  };
};

/** index,follow — or noindex,follow for a language the page is not in, or hidden demo content. */
export function pageRobots(facts: PageFacts | null | undefined, lang: SiteLang): Robots {
  if (!facts) return "index,follow";
  if (!facts.langs.includes(lang)) return "noindex,follow";
  if (facts.isDemo && !INDEX_DEMO_CONTENT) return "noindex,follow";
  return "index,follow";
}

/** Whether a page in a language goes into the sitemaps. */
export const isListed = (facts: PageFacts, lang: SiteLang) =>
  pageRobots(facts, lang) === "index,follow";

/** The facts of one public page; null when there is no such public page. Throws when the read fails. */
export async function fetchPageFacts(kind: PageKind, slug: string): Promise<PageFacts | null> {
  const { data, error } = await untypedSupabase.rpc("sitemap_entries", {
    p_kind: kind,
    p_slug: slug,
  });
  if (error) throw error;
  const row = (data as Row[] | null)?.[0];
  return row ? toFacts(row) : null;
}

/**
 * The same, never throwing: null when the read fails (the page then stays
 * indexable in every language, as before the facts existed).
 */
export const fetchPageFactsOrNull = (kind: PageKind, slug: string) =>
  fetchPageFacts(kind, slug).catch(() => null);

const PAGE = 1000;

/** Every public page of a kind, for the sitemaps (read in pages of 1000 rows). */
export async function listPageFacts(kind: PageKind): Promise<PageFacts[]> {
  const out: PageFacts[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await untypedSupabase
      .rpc("sitemap_entries", { p_kind: kind })
      .order("slug")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const rows = (data ?? []) as Row[];
    out.push(...rows.map(toFacts));
    if (rows.length < PAGE) return out;
  }
}
