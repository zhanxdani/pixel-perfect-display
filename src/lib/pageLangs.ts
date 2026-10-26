import { isSiteLang, SITE_LANGS, type SiteLang } from "@/i18n";
import { INDEX_DEMO_CONTENT, type Robots } from "@/lib/seo";
import { untypedSupabase } from "@/lib/tours";

/*
 * Which languages a tour, organizer, partner or contest page exists in
 * (docs/seo.md, «Непереведённые страницы»). One place for hreflang, the
 * robots tag of a page and the sitemaps: a language whose text fell back to
 * another one is not a page of its own.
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

/**
 * The original language, then every language with a translation (by the
 * organizer or automatic). A page with no text to translate exists in
 * every language: only the interface around it changes.
 */
export function pageLangs(
  original: string | null | undefined,
  translated: Iterable<string>,
  hasText = true,
): SiteLang[] {
  const first: SiteLang = isSiteLang(original) ? original : "ru";
  const own = new Set<string>(hasText ? translated : SITE_LANGS);
  return [first, ...SITE_LANGS.filter((l) => l !== first && own.has(l))];
}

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

type Row = Record<string, unknown>;
type Translation = { lang: string; updated_at?: string; description?: string | null };

const latest = (...dates: (string | null | undefined)[]) =>
  dates
    .filter((d): d is string => !!d)
    .sort()
    .at(-1) ?? null;

const filled = (v: unknown) => typeof v === "string" && v.trim() !== "";

/**
 * What each kind reads (as a guest: RLS leaves only what is public) and how
 * a row becomes PageFacts. Organizers are listed only with a published tour.
 */
const KINDS: Record<
  PageKind,
  { table: string; select: string; listSelect?: string; facts: (r: Row) => PageFacts }
> = {
  tour: {
    table: "tours",
    select: "slug, updated_at, is_demo, original_language, tour_translations(lang, updated_at)",
    facts: (r) => {
      const tr = (r["tour_translations"] as Translation[] | null) ?? [];
      return {
        slug: String(r["slug"]),
        langs: pageLangs(
          r["original_language"] as string,
          tr.map((t) => t.lang),
        ),
        isDemo: r["is_demo"] === true,
        updatedAt: latest(r["updated_at"] as string, ...tr.map((t) => t.updated_at)),
      };
    },
  },
  organizer: {
    table: "organizer_profiles",
    select:
      "slug, updated_at, is_demo, original_language, description, organizer_translations(lang, description, updated_at)",
    listSelect:
      "slug, updated_at, is_demo, original_language, description, organizer_translations(lang, description, updated_at), tours!inner(id)",
    facts: (r) => {
      const tr = ((r["organizer_translations"] as Translation[] | null) ?? []).filter((t) =>
        filled(t.description),
      );
      return {
        slug: String(r["slug"]),
        langs: pageLangs(
          r["original_language"] as string,
          tr.map((t) => t.lang),
          filled(r["description"]),
        ),
        isDemo: r["is_demo"] === true,
        updatedAt: latest(r["updated_at"] as string, ...tr.map((t) => t.updated_at)),
      };
    },
  },
  partner: {
    table: "partners",
    select: "slug, updated_at, description_ru, description_en, description_ky",
    // Descriptions per language; an empty one shows the Russian text (partnerDescription).
    facts: (r) => ({
      slug: String(r["slug"]),
      langs: pageLangs(
        "ru",
        SITE_LANGS.filter((l) => filled(r[`description_${l}`])),
        filled(r["description_ru"]),
      ),
      isDemo: false,
      updatedAt: (r["updated_at"] as string | null) ?? null,
    }),
  },
  contest: {
    table: "contests",
    select: "slug, updated_at, is_demo, original_language, contest_translations(lang, updated_at)",
    facts: (r) => {
      const tr = (r["contest_translations"] as Translation[] | null) ?? [];
      return {
        slug: String(r["slug"]),
        langs: pageLangs(
          r["original_language"] as string,
          tr.map((t) => t.lang),
        ),
        isDemo: r["is_demo"] === true,
        updatedAt: latest(r["updated_at"] as string, ...tr.map((t) => t.updated_at)),
      };
    },
  },
};

/** The facts of one page; null when it is not public. Throws when the read fails. */
export async function fetchPageFacts(kind: PageKind, slug: string): Promise<PageFacts | null> {
  const k = KINDS[kind];
  const { data, error } = await untypedSupabase
    .from(k.table)
    .select(k.select)
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw error;
  return data ? k.facts(data as unknown as Row) : null;
}

/** The same, never throwing: null when the read fails (the page stays indexable). */
export const fetchPageFactsOrNull = (kind: PageKind, slug: string) =>
  fetchPageFacts(kind, slug).catch(() => null);

const PAGE = 1000;

/** Every public page of a kind, for the sitemaps (read in pages of 1000 rows). */
export async function listPageFacts(kind: PageKind): Promise<PageFacts[]> {
  const k = KINDS[kind];
  const out: PageFacts[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await untypedSupabase
      .from(k.table)
      .select(k.listSelect ?? k.select)
      .order("slug")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const rows = (data ?? []) as unknown as Row[];
    out.push(...rows.map(k.facts));
    if (rows.length < PAGE) return out;
  }
}
