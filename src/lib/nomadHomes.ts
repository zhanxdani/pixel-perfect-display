import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { dictionary, type SiteLang } from "@/i18n";
import { dbErrorMessage } from "@/i18n/errors";
import { useAuth } from "@/lib/auth";
import {
  HOME_KINDS,
  type HomeCard,
  type HomeKind,
  type HomeRequestStatus,
  type HomeStatus,
} from "@/lib/homes";
import { fetchRegions, regionsKey, type RegionRow } from "@/lib/organizer";
import { rpc } from "@/lib/rpc";
import { kickTelegramNotifications } from "@/lib/telegram";

/*
 * «Дом кочевника» (docs/nomad-homes.md, «Гостям»): the list /nomad-homes, a
 * home's page, the guest's requests in «Мои поездки», reviews and reports.
 * Every read and write goes through the database's functions; the host's side
 * is src/lib/homes.ts.
 */

/* ---------------- The list ---------------- */

/** The filters in the address: ?region=<slug>&guests=4&price=5000&kind=yurt. */
export type HomesSearch = {
  region?: string;
  guests?: number;
  price?: number;
  kind?: HomeKind;
};

/** The guests' chips: «от 2», «от 4»… */
export const HOMES_GUEST_OPTIONS = [2, 4, 6, 8] as const;
/** The price chips: «до 3 000 сом»… */
export const HOMES_PRICE_OPTIONS = [3000, 5000, 8000, 12000] as const;
/** Cards a page of the list shows (the database gives at most 60). */
export const HOMES_PAGE = 24;

const positive = (v: unknown, max: number): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : Number.NaN;
  return Number.isInteger(n) && n > 0 && n <= max ? n : undefined;
};

/** Keeps the filters the page knows; empty and odd values go. */
export function parseHomesSearch(s: Record<string, unknown>): HomesSearch {
  const region =
    typeof s["region"] === "string" && /^[a-z0-9-]{1,60}$/.test(s["region"])
      ? s["region"]
      : undefined;
  const guests = positive(s["guests"], 30);
  const price = positive(s["price"], 1_000_000);
  const kind = HOME_KINDS.includes(s["kind"] as HomeKind) ? (s["kind"] as HomeKind) : undefined;
  return {
    ...(region ? { region } : {}),
    ...(guests ? { guests } : {}),
    ...(price ? { price } : {}),
    ...(kind ? { kind } : {}),
  };
}

export const hasHomesFilters = (s: HomesSearch) => !!(s.region || s.guests || s.price || s.kind);

/** get_nomad_homes: `open` — the section is open for the one looking. */
export type NomadHomesPage = { open: boolean; total: number; items: HomeCard[] };

const CLOSED: NomadHomesPage = { open: false, total: 0, items: [] };

const keys = {
  all: ["nomad-homes"] as const,
  list: (lang: SiteLang, s: HomesSearch, regionId: string | null, on: boolean) =>
    [
      "nomad-homes",
      "list",
      lang,
      on,
      s.region ?? null,
      regionId,
      s.guests ?? null,
      s.price ?? null,
      s.kind ?? null,
    ] as const,
  strip: (lang: SiteLang) => ["nomad-homes", "strip", lang] as const,
  home: (lang: SiteLang, slug: string) => ["nomad-homes", "home", lang, slug] as const,
  mine: (uid: string | null, lang: SiteLang) => ["nomad-homes", "mine", uid, lang] as const,
};

/** The region of the filter by its slug (null — every region or an unknown slug). */
export function homesRegionId(regions: readonly RegionRow[] | undefined, slug?: string) {
  if (!slug) return null;
  return regions?.find((r) => r.slug === slug)?.id ?? null;
}

export async function fetchNomadHomes(
  lang: SiteLang,
  s: HomesSearch,
  regionId: string | null,
  offset = 0,
  limit = HOMES_PAGE,
): Promise<NomadHomesPage> {
  // An unknown region finds nothing rather than every home.
  if (s.region && !regionId) return { open: true, total: 0, items: [] };
  const page = await rpc<NomadHomesPage | null>("get_nomad_homes", {
    p_lang: lang,
    p_region: regionId,
    p_guests: s.guests ?? null,
    p_max_price: s.price ?? null,
    p_kind: s.kind ?? null,
    p_limit: limit,
    p_offset: offset,
  });
  return page ?? CLOSED;
}

/** The list page's loader: the regions (for the filter) and the first page. */
export async function loadNomadHomes(qc: QueryClient, lang: SiteLang, s: HomesSearch) {
  const regions = await qc
    .ensureQueryData({ queryKey: regionsKey, queryFn: fetchRegions })
    .catch(() => [] as RegionRow[]);
  const page = await fetchNomadHomes(lang, s, homesRegionId(regions, s.region));
  return { page, regions };
}

/**
 * The list with «Показать ещё». `initial` is the loader's first page for the
 * same filters; `on` — the flag in the browser: a staff member signed in sees
 * the list read again (the server read it as a guest).
 */
export function useNomadHomes(
  lang: SiteLang,
  s: HomesSearch,
  regionId: string | null,
  on: boolean,
  initial?: NomadHomesPage | null,
) {
  return useInfiniteQuery({
    queryKey: keys.list(lang, s, regionId, on),
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchNomadHomes(lang, s, regionId, pageParam),
    getNextPageParam: (last, pages) => {
      const shown = pages.reduce((n, p) => n + p.items.length, 0);
      return last.items.length > 0 && shown < last.total ? shown : undefined;
    },
    staleTime: 60_000,
    placeholderData: (prev) => prev,
    ...(initial ? { initialData: { pages: [initial], pageParams: [0] } } : {}),
  });
}

/**
 * The home page's strip (docs/nomad-homes.md, «Полоса на главной»): the first
 * homes, samples last. `enabled`: the section is open for the one looking.
 */
export function useHomesStrip(lang: SiteLang, enabled: boolean) {
  return useQuery({
    queryKey: keys.strip(lang),
    enabled,
    staleTime: 5 * 60_000,
    queryFn: () => fetchNomadHomes(lang, {}, null, 0, 12),
  });
}

/* ---------------- A home ---------------- */

export type HomeReviewPublic = {
  id: string;
  rating: number;
  text: string | null;
  reply: string | null;
  replied_at: string | null;
  created_at: string;
  author: string;
  nights: number;
  /** yyyy-MM: the month of the stay. */
  stay_month: string;
};

/** get_nomad_home: a card and the page's details. No address: a guest gets it once accepted. */
export type NomadHome = HomeCard & {
  /** Not on the site: the host or the staff look at it. */
  preview: boolean;
  status: HomeStatus | null;
  own: boolean;
  description: string;
  photos: string[];
  location: {
    id: string;
    name: string;
    lat: number | null;
    lng: number | null;
    altitude: number | null;
  } | null;
  check_in_time: string;
  check_out_time: string;
  kids_ok: boolean;
  pets_ok: boolean;
  rules: string | null;
  /** yyyy-MM-dd nights taken from today on. */
  busy_days: string[];
  host: {
    name: string;
    slug: string;
    logo_url: string | null;
    is_demo: boolean;
    rating: number | null;
  };
  reviews: HomeReviewPublic[];
};

export const fetchNomadHome = (lang: SiteLang, slug: string) =>
  rpc<NomadHome | null>("get_nomad_home", { p_slug: slug, p_lang: lang });

export function loadNomadHome(qc: QueryClient, lang: SiteLang, slug: string) {
  return qc.fetchQuery({
    queryKey: keys.home(lang, slug),
    queryFn: () => fetchNomadHome(lang, slug),
    staleTime: 60_000,
  });
}

export function useNomadHome(lang: SiteLang, slug: string, initial?: NomadHome | null) {
  const { user } = useAuth();
  return useQuery({
    // The host and the staff see a home that is not on the site: the answer
    // depends on who asks.
    queryKey: [...keys.home(lang, slug), user?.id ?? null],
    staleTime: 60_000,
    queryFn: () => fetchNomadHome(lang, slug),
    ...(initial ? { initialData: initial } : {}),
  });
}

/* ---------------- Requests ---------------- */

export const HOME_REQUEST_LIMITS = {
  nights: 30,
  daysAhead: 365,
  comment: 500,
  name: 120,
  phoneDigits: [7, 15] as const,
};

export type HomeRequestPayload = {
  home: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  name: string;
  phone: string;
  comment: string;
  lang: SiteLang;
};

export function useSubmitHomeRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: HomeRequestPayload) =>
      rpc<string>("submit_home_request", {
        p_home: p.home,
        p_check_in: p.checkIn,
        p_check_out: p.checkOut,
        p_guests: p.guests,
        p_name: p.name.trim(),
        p_phone: p.phone.trim(),
        p_comment: p.comment.trim() || null,
        p_lang: p.lang,
      }),
    onSuccess: () => {
      // The host learns of it in Telegram.
      kickTelegramNotifications();
      void qc.invalidateQueries({ queryKey: [...keys.all, "mine"] });
    },
  });
}

export type MyHomeRequestReview = {
  id: string;
  rating: number;
  text: string | null;
  reply: string | null;
  status: "published" | "hidden";
  created_at: string;
};

/** A request in «Мои поездки» (my_home_requests). */
export type MyHomeRequest = {
  id: string;
  home_id: string;
  home_title: string;
  check_in: string;
  check_out: string;
  nights: number;
  guests: number;
  price_night: number;
  total: number;
  status: HomeRequestStatus;
  cancelled_by: "host" | "guest" | null;
  host_message: string | null;
  status_at: string | null;
  created_at: string;
  review: MyHomeRequestReview | null;
  /** The home's card now (null: the home is gone). */
  home: HomeCard | null;
  can_cancel: boolean;
  can_review: boolean;
  /** The address and the host's contacts: once accepted. */
  contacts: {
    address: string | null;
    place: string | null;
    whatsapp: string | null;
    phone: string | null;
    host_name: string | null;
    check_in_time: string;
    check_out_time: string;
  } | null;
};

/** The guest's requests on homes. `enabled`: false where the tab is not shown. */
export function useMyHomeRequests(lang: SiteLang, enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.mine(uid, lang),
    enabled: !!uid && enabled,
    queryFn: async () =>
      (await rpc<MyHomeRequest[] | null>("my_home_requests", { p_lang: lang })) ?? [],
  });
}

function useInvalidateMine() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: keys.all });
}

export function useCancelHomeRequest() {
  const invalidate = useInvalidateMine();
  return useMutation({
    mutationFn: (id: string) => rpc<null>("cancel_home_request", { p_id: id }),
    onSuccess: kickTelegramNotifications,
    onSettled: invalidate,
  });
}

/* ---------------- Reviews ---------------- */

export const HOME_REVIEW_LIMITS = { min: 20, max: 2000, editDays: 7 };
export const HOME_REPORT_REASONS = ["insult", "spam", "off_topic", "other"] as const;
export type HomeReportReason = (typeof HOME_REPORT_REASONS)[number];

/** The guest may change the review for a week (update_home_review). */
export function canEditHomeReview(review: { created_at: string }, now = Date.now()) {
  return now - new Date(review.created_at).getTime() < HOME_REVIEW_LIMITS.editDays * 86_400_000;
}

/** The text the database takes: none, or 20–2000 characters. */
export function homeReviewTextValid(text: string) {
  const n = text.trim().length;
  return n === 0 || (n >= HOME_REVIEW_LIMITS.min && n <= HOME_REVIEW_LIMITS.max);
}

export function useSubmitHomeReview() {
  const invalidate = useInvalidateMine();
  return useMutation({
    mutationFn: (p: { request: string; rating: number; text: string; lang: SiteLang }) =>
      rpc<string>("submit_home_review", {
        p_request: p.request,
        p_rating: p.rating,
        p_text: p.text.trim() || null,
        p_lang: p.lang,
      }),
    onSuccess: kickTelegramNotifications,
    onSettled: invalidate,
  });
}

export function useUpdateHomeReview() {
  const invalidate = useInvalidateMine();
  return useMutation({
    mutationFn: (p: { id: string; rating: number; text: string }) =>
      rpc<null>("update_home_review", {
        p_id: p.id,
        p_rating: p.rating,
        p_text: p.text.trim() || null,
      }),
    onSettled: invalidate,
  });
}

export function useReportHomeReview() {
  return useMutation({
    mutationFn: (p: { id: string; reason: HomeReportReason; comment: string }) =>
      rpc<null>("report_home_review", {
        p_id: p.id,
        p_reason: p.reason,
        p_comment: p.comment.trim() || null,
      }),
  });
}

/* ---------------- Words ---------------- */

/** A message for a database error of the guest's pages, in the page's language. */
export function guestHomeErrorMessage(error: unknown, lang: SiteLang): string {
  const d = dictionary(lang);
  return dbErrorMessage(error, lang, d.homes.errors, d.auth.errors.generic);
}
