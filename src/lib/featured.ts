import { useQuery, type QueryClient } from "@tanstack/react-query";
import { loaderRead } from "@/lib/loaderRead";
import { untypedSupabase } from "@/lib/tours";
import { serverCached } from "@/lib/serverCache";

/*
 * «Топ-выбор» and golden categories (docs/top-picks.md), step 1: set by hand
 * by an admin or a moderator in /admin/featured. And the 👍 counts and
 * «Популярное» — by the score (docs/top-picks.md, «👍 и Популярное»).
 *
 * - A golden category: a gold ring in the home's story strip, a gold rim on
 *   its hero chip and catalog chip («Вокруг света» since 4 November 2026).
 * - A top pick tour: an orange «Топ-выбор» mark on its card; its categories
 *   get an orange ring and «ТОП-ВЫБОР» in the story strip (gold wins).
 *
 * One read, get_featured(), only what is on now. Before the migration is
 * applied (or when the read fails) nothing is marked.
 */

type FeaturedRow = {
  gold_categories: string[];
  top_categories: string[];
  top_tours: string[];
  /** 👍 of every tour on the site that has any. */
  likes: Record<string, number>;
  /** «Популярное», best first. */
  popular: string[];
};

export type Featured = {
  goldCategories: ReadonlySet<string>;
  topCategories: ReadonlySet<string>;
  topTours: ReadonlySet<string>;
  likes: ReadonlyMap<string, number>;
  popular: readonly string[];
};

export const featuredKey = ["featured"] as const;
/** Marks change rarely; also read again with the hero's live updates (useLiveHeroUpdates). */
export const FEATURED_STALE_MS = 60_000;
const FEATURED_TIMEOUT_MS = 1500;

const EMPTY: Featured = {
  goldCategories: new Set(),
  topCategories: new Set(),
  topTours: new Set(),
  likes: new Map(),
  popular: [],
};

/** get_featured(); throws when it fails (before the migration: no such function). */
export async function fetchFeatured(): Promise<FeaturedRow> {
  const { data, error } = await untypedSupabase.rpc("get_featured");
  if (error) throw error;
  return toFeaturedRow(data);
}

/** get_featured's JSON with every list present (also from get_home_page). */
export function toFeaturedRow(data: unknown): FeaturedRow {
  const row = (data ?? {}) as Partial<FeaturedRow>;
  return {
    gold_categories: row.gold_categories ?? [],
    top_categories: row.top_categories ?? [],
    top_tours: row.top_tours ?? [],
    likes: row.likes ?? {},
    popular: row.popular ?? [],
  };
}

/** For a page's loader: the marks in the server's HTML; null — the page reads them itself. */
export async function loadFeatured(queryClient?: QueryClient): Promise<FeaturedRow | null> {
  return loaderRead({
    queryClient,
    queryKey: featuredKey,
    read: () => serverCached("featured", fetchFeatured),
    timeoutMs: FEATURED_TIMEOUT_MS,
    label: "featured",
  });
}

const toSets = (row: FeaturedRow): Featured => ({
  goldCategories: new Set(row.gold_categories),
  topCategories: new Set(row.top_categories),
  topTours: new Set(row.top_tours),
  likes: new Map(Object.entries(row.likes)),
  popular: row.popular,
});

/**
 * The marks now. The page that has them from its loader passes `initial`
 * first (the home), so its server HTML and the first render agree; anything
 * under it reads the same cache.
 */
export function useFeatured(initial?: FeaturedRow | null): Featured {
  const { data } = useQuery({
    queryKey: featuredKey,
    queryFn: fetchFeatured,
    staleTime: FEATURED_STALE_MS,
    refetchInterval: FEATURED_STALE_MS,
    // Failing (the migration not applied yet): no marks, tried again next minute.
    retry: 1,
    ...(initial ? { initialData: initial } : {}),
    select: toSets,
  });
  return data ?? EMPTY;
}

export type { FeaturedRow };

/* ---------------- The counter (step 2 will use it) ---------------- */

const COUNTED_KEY = "tourricon:tour-counted";

/** The browser asks not to be tracked: «Do Not Track» or Global Privacy Control. */
function doNotTrack(): boolean {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  const win = window as Window & { doNotTrack?: string };
  return nav.doNotTrack === "1" || win.doNotTrack === "1" || nav.globalPrivacyControl === true;
}

/**
 * A tour page was opened (`view`), its card clicked (`click`) or «Написать в
 * WhatsApp» pressed (`whatsapp`, docs/whatsapp-button.md): track_tour
 * counts it once a day per visitor (docs/top-picks.md, «Счётчик»). Nothing
 * with «Do Not Track»; once per tab session per tour (the server would not
 * count it again anyway). Never waits and never fails the page.
 */
export function countTour(tourId: string, kind: "view" | "click" | "whatsapp") {
  if (typeof window === "undefined" || !tourId || doNotTrack()) return;
  const key = `${kind}:${tourId}`;
  try {
    const counted = JSON.parse(sessionStorage.getItem(COUNTED_KEY) ?? "[]") as string[];
    if (counted.includes(key)) return;
    sessionStorage.setItem(COUNTED_KEY, JSON.stringify([...counted, key].slice(-200)));
  } catch {
    // No session storage (a private window): count anyway, the server keeps it once a day.
  }
  void untypedSupabase.rpc("track_tour", { p_tour_id: tourId, p_kind: kind }).then(
    () => undefined,
    () => undefined,
  );
}
