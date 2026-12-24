import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dictionary, formatDate, formatNumberIn, type SiteLang } from "@/i18n";
import { dbErrorMessage } from "@/i18n/errors";
import { useAuth } from "@/lib/auth";
import { SITE_MEDIA_BUCKET } from "@/lib/hero";
import { kickTelegramNotifications } from "@/lib/telegram";
import { preparePhoto, untypedSupabase } from "@/lib/tours";
import { rpc } from "@/lib/rpc";
import { serverCached } from "@/lib/serverCache";
import {
  loadSiteFlags,
  useSiteFlagsQuery,
  type SiteFlags,
  type SiteFlagsAnswer,
} from "@/lib/siteFlags";

/*
 * «Всё для туристов» (docs/shop.md): gear for rent and for sale from partner
 * shops. Everything is read through database functions that return only what
 * is public (supabase/migrations/20261119180000_cc_shop.sql); a traveller
 * writes through submit_shop_request / cancel_shop_request, the staff
 * (administrators and moderators) through the admin_* and staff_* functions,
 * a shop through its cabinet (src/lib/shopCabinet.ts). Photos and logos live
 * in the shop-media bucket, each account in its own folder; the first ones
 * are in site-media under shop/.
 */

/**
 * The section is linked from the header, the footer and the profile, and its
 * pages go to search engines, once VITE_SHOP=on (the repo's .env). Until then
 * the pages open by their address only: the staff fill the shop window first.
 */
export const SHOP_ON = import.meta.env["VITE_SHOP"] === "on";

/** The «Новое» mark by the header link is shown until this day. */
export const SHOP_NEW_UNTIL = "2026-12-19";
export const shopIsNew = (now = new Date()) => now.toISOString().slice(0, 10) <= SHOP_NEW_UNTIL;

/**
 * A sample shop (docs/shop.md, «Пробные магазины»): its slug starts with
 * demo-. The site marks it and its things «Пример», takes no requests for
 * them and keeps their pages out of search (INDEX_DEMO_CONTENT in seo.ts).
 */
export const isSampleShop = (slug: string | null | undefined) => !!slug && slug.startsWith("demo-");

export type ShopMode = "rent" | "buy";
export type ShopSellerKind = "shop" | "rental" | "both";
export type ShopRequestStatus = "new" | "accepted" | "rejected" | "done" | "cancelled";
/** A thing of a shop waits for the staff before the site shows it. */
export type ShopItemStatus = "draft" | "pending" | "published" | "rejected";

/** An item in a list. */
export type ShopCard = {
  id: string;
  slug: string;
  title: string;
  photo: string | null;
  rent_price_day: number | null;
  sale_price: number | null;
  category: string;
  seller_slug: string;
  seller_name: string;
  /** The @nickname of the shop's account: «Перевал · @pereval_kg». */
  seller_username?: string | null;
  /** The shop's rating: the average of its reviews and how many there are («★ 4,8»). */
  seller_rating?: number | null;
  seller_reviews?: number | null;
  city: string | null;
};

/** A shop as everyone sees it. */
export type ShopSeller = {
  id: string;
  slug: string;
  name: string;
  /** The @nickname of the shop's account; a shop the staff keep has none. */
  username?: string | null;
  kind: ShopSellerKind;
  city: string | null;
  address: string | null;
  logo_url: string | null;
  description: string | null;
  /** Digits for wa.me. */
  whatsapp: string | null;
  hours: string | null;
  /** The average of the reviews on the site and their number; none yet — «Новый продавец». */
  rating_avg?: number | null;
  rating_count?: number | null;
  partner_slug: string | null;
};

/** A traveller's review of a shop, as the site shows it. */
export type ShopReview = {
  id: string;
  rating: number;
  text: string | null;
  /** The shop's answer: written once. */
  reply: string | null;
  replied_at: string | null;
  created_at: string;
  /** The thing the request was for. */
  item_title: string;
  lang: SiteLang;
  /** The author's first name. */
  author: string | null;
};

export type ShopCategory = { slug: string; name: string; icon: string; items: number };

export type ShopHome = {
  categories: ShopCategory[];
  sellers: (ShopSeller & { items: number })[];
  cities: string[];
  total: number;
};

export type ShopItem = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  photos: string[];
  rent_price_day: number | null;
  rent_deposit: number | null;
  rent_min_days: number;
  sale_price: number | null;
  sizes: string[];
  quantity: number | null;
  category: { slug: string; name: string };
  seller: ShopSeller;
  /** Not on the site: only the staff and the thing's own shop get the page. */
  hidden: boolean;
  status?: ShopItemStatus;
  langs: SiteLang[];
  updated_at: string;
  similar: ShopCard[];
};

export type ShopSellerPage = ShopSeller & {
  hidden: boolean;
  langs: SiteLang[];
  updated_at: string;
  items: ShopCard[];
  /** The newest first, up to 100. */
  reviews?: ShopReview[];
};

/** What /shop is filtered by; all of it is in the address. */
export type ShopSearch = {
  category?: string;
  mode?: ShopMode;
  city?: string;
  q?: string;
  /** The tour the traveller came from (its slug): its dates go into the request. */
  from?: string;
};

const text = (v: unknown, max: number) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined;

/** The address's parameters, tidy: unknown ones and empty ones are dropped. */
export function parseShopSearch(s: Record<string, unknown>): ShopSearch {
  const out: ShopSearch = {};
  const category = text(s["category"], 40);
  if (category && /^[a-z0-9-]+$/.test(category)) out.category = category;
  if (s["mode"] === "rent" || s["mode"] === "buy") out.mode = s["mode"];
  const city = text(s["city"], 80);
  if (city) out.city = city;
  const q = text(s["q"], 80);
  if (q) out.q = q;
  const from = text(s["from"], 120);
  if (from && /^[a-z0-9-]+$/.test(from)) out.from = from;
  return out;
}

/* ---------------- Public reads ---------------- */

export const SHOP_PAGE_SIZE = 24;
/** search_shop_items never returns more at once. */
export const SHOP_MAX_ITEMS = 240;

export const fetchShopHome = (lang: SiteLang) => rpc<ShopHome>("get_shop_home", { p_lang: lang });

export type ShopItems = { total: number; items: ShopCard[] };

export const fetchShopItems = (lang: SiteLang, search: ShopSearch, limit = SHOP_PAGE_SIZE) =>
  rpc<ShopItems>("search_shop_items", {
    p_lang: lang,
    p_category: search.category ?? null,
    p_mode: search.mode ?? null,
    p_city: search.city ?? null,
    p_query: search.q ?? null,
    p_limit: limit,
    p_offset: 0,
  });

export const fetchShopItem = (seller: string, item: string, lang: SiteLang) =>
  rpc<ShopItem | null>("get_shop_item", {
    p_seller_slug: seller,
    p_item_slug: item,
    p_lang: lang,
  });

export const fetchShopSeller = (slug: string, lang: SiteLang) =>
  rpc<ShopSellerPage | null>("get_shop_seller", { p_slug: slug, p_lang: lang });

const keys = {
  home: (lang: SiteLang) => ["shop", "home", lang] as const,
  items: (lang: SiteLang, s: ShopSearch, limit: number) =>
    [
      "shop",
      "items",
      lang,
      s.category ?? "",
      s.mode ?? "",
      s.city ?? "",
      s.q ?? "",
      limit,
    ] as const,
  item: (seller: string, item: string, lang: SiteLang) =>
    ["shop", "item", seller, item, lang] as const,
  seller: (slug: string, lang: SiteLang) => ["shop", "seller", slug, lang] as const,
  mine: (uid: string | null, lang: SiteLang) => ["shop", "mine", uid, lang] as const,
  admin: ["admin", "shop"] as const,
  adminRequests: (status: string) => ["admin", "shop", "requests", status] as const,
  adminCounts: ["admin", "shop", "counts"] as const,
  adminApplications: (status: string) => ["admin", "shop", "applications", status] as const,
  adminModeration: ["admin", "shop", "moderation"] as const,
  adminReports: (status: string) => ["admin", "shop", "reports", status] as const,
};

const STALE = 60_000;

/**
 * For the loader of /shop (health audit HA-0022). The showcase — kinds, shops,
 * cities — is the same for every visitor and does not depend on the filters:
 * on the server through its short memory (src/lib/serverCache.ts), in the
 * browser from the query cache, so a click on a filter does not read it again.
 */
export function loadShopHome(queryClient: QueryClient, lang: SiteLang) {
  return queryClient.ensureQueryData({
    queryKey: keys.home(lang),
    queryFn: () => serverCached(`shop-home:${lang}`, () => fetchShopHome(lang)),
  });
}

/** The list for the filters in the address; a filter seen before comes from the cache. */
export function loadShopItems(queryClient: QueryClient, lang: SiteLang, search: ShopSearch) {
  return queryClient.ensureQueryData({
    queryKey: keys.items(lang, search, SHOP_PAGE_SIZE),
    queryFn: () => fetchShopItems(lang, search, SHOP_PAGE_SIZE),
  });
}

/** `initial` from a loader (null: it failed, read now). */
export function useShopHome(lang: SiteLang, initial?: ShopHome | null) {
  return useQuery({
    queryKey: keys.home(lang),
    staleTime: STALE,
    ...(initial ? { initialData: initial } : {}),
    queryFn: () => fetchShopHome(lang),
  });
}

export function useShopItems(
  lang: SiteLang,
  search: ShopSearch,
  limit: number,
  initial?: ShopItems | null,
  enabled = true,
) {
  return useQuery({
    queryKey: keys.items(lang, search, limit),
    enabled,
    staleTime: STALE,
    ...(initial ? { initialData: initial } : {}),
    placeholderData: (previous) => previous,
    queryFn: () => fetchShopItems(lang, search, limit),
  });
}

/** `initial`: null — not found, undefined — read now. */
export function useShopItem(
  seller: string,
  item: string,
  lang: SiteLang,
  initial?: ShopItem | null,
) {
  return useQuery({
    queryKey: keys.item(seller, item, lang),
    staleTime: STALE,
    ...(initial !== undefined ? { initialData: initial } : {}),
    queryFn: () => fetchShopItem(seller, item, lang),
  });
}

export function useShopSeller(slug: string, lang: SiteLang, initial?: ShopSellerPage | null) {
  return useQuery({
    queryKey: keys.seller(slug, lang),
    staleTime: STALE,
    ...(initial !== undefined ? { initialData: initial } : {}),
    queryFn: () => fetchShopSeller(slug, lang),
  });
}

/** Counts a page view or a WhatsApp click (anonymous, once a day per visitor). Never fails. */
export function trackShop(itemId: string, kind: "view" | "whatsapp") {
  void untypedSupabase.rpc("track_shop", { p_item_id: itemId, p_kind: kind }).then(
    () => undefined,
    () => undefined,
  );
}

/** The dates of a tour's accepted or new booking of this traveller, to offer for the rent. */
export type TourDates = { from: string; to: string; title: string };

/* ---------------- Prices ---------------- */

/** «от 300 сом/день», «2 500 сом» — what a card shows. */
export function shopPriceLabel(
  lang: SiteLang,
  item: { rent_price_day: number | null; sale_price: number | null },
  mode?: ShopMode,
): string {
  const t = dictionary(lang).shop;
  const rent =
    item.rent_price_day != null
      ? t.price.perDay.replace("{price}", formatNumberIn(lang, item.rent_price_day))
      : null;
  const buy =
    item.sale_price != null
      ? t.price.som.replace("{price}", formatNumberIn(lang, item.sale_price))
      : null;
  if (mode === "buy") return buy ?? rent ?? "";
  return rent ?? buy ?? "";
}

/** The som behind shopPriceLabel, for the estimate in another currency beside it. */
export function shopPriceSom(
  item: { rent_price_day: number | null; sale_price: number | null },
  mode?: ShopMode,
): number | null {
  if (mode === "buy") return item.sale_price ?? item.rent_price_day;
  return item.rent_price_day ?? item.sale_price;
}

/** Both days count: «12–14 июля» is three days. 0 when the dates are not a range. */
export function rentDays(from: string, to: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return 0;
  const days = Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5,
  );
  return days >= 0 ? days + 1 : 0;
}

/** «12 июля» / "July 12" / «12-июль» for a yyyy-MM-dd day. */
export const shopDay = (lang: SiteLang, iso: string) =>
  formatDate(lang, new Date(`${iso}T00:00:00`), { day: "numeric", month: "long" });

/** yyyy-MM-dd of a local day `plus` days from today. */
export function isoDay(plus = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + plus);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/* ---------------- A traveller's requests ---------------- */

export type ShopRequest = {
  id: string;
  status: ShopRequestStatus;
  mode: ShopMode;
  date_from: string | null;
  date_to: string | null;
  quantity: number;
  size: string | null;
  comment: string | null;
  price: number;
  deposit: number | null;
  total: number;
  seller_note: string | null;
  created_at: string;
  updated_at: string;
  item: { title: string; slug: string | null; photo: string | null };
  seller: {
    slug: string;
    name: string;
    city: string | null;
    address: string | null;
    hours: string | null;
    whatsapp: string | null;
    /** The staff deleted the shop (docs/shop.md, «Удалить магазин»). */
    deleted?: boolean;
  };
  /** The traveller's review by this request. */
  review?: {
    id: string;
    rating: number;
    text: string | null;
    reply: string | null;
    status: "published" | "hidden";
    created_at: string;
    /** For 7 days after it was written. */
    can_edit: boolean;
  } | null;
  /** «Выдано» not more than 60 days ago and no review yet. */
  can_review?: boolean;
};

export function useMyShopRequests(lang: SiteLang, enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.mine(uid, lang),
    enabled: !!uid && enabled,
    queryFn: () => rpc<ShopRequest[]>("my_shop_requests", { p_lang: lang }),
  });
}

export type ShopRequestInput = {
  item: string;
  mode: ShopMode;
  dateFrom: string | null;
  dateTo: string | null;
  quantity: number;
  size: string | null;
  name: string;
  phone: string;
  comment: string;
  tourSlug: string | null;
  lang: SiteLang;
};

export function useSubmitShopRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ShopRequestInput) =>
      rpc<string>("submit_shop_request", {
        p_item: input.item,
        p_mode: input.mode,
        p_date_from: input.mode === "rent" ? input.dateFrom : null,
        p_date_to: input.mode === "rent" ? input.dateTo : null,
        p_quantity: input.quantity,
        p_size: input.size,
        p_name: input.name,
        p_phone: input.phone,
        p_comment: input.comment,
        p_tour_slug: input.tourSlug,
        p_lang: input.lang,
      }),
    onSuccess: () => {
      kickTelegramNotifications();
      void qc.invalidateQueries({ queryKey: ["shop", "mine"] });
    },
  });
}

export function useCancelShopRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => rpc<null>("cancel_shop_request", { p_id: id }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["shop", "mine"] }),
  });
}

/* ---------------- Reviews of a shop ---------------- */

export const SHOP_REVIEW_MIN = 20;
export const SHOP_REVIEW_MAX = 2000;
export const SHOP_REPLY_MAX = 1000;
export type ShopReportReason = "insult" | "spam" | "off_topic" | "other";

/** A review changes the shop's rating everywhere it is shown. */
function useInvalidateReviews() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["shop"] });
    void qc.invalidateQueries({ queryKey: keys.admin });
  };
}

/** Stars (1–5) and, if the traveller wishes, a text of 20–2000 characters. */
export function useSubmitShopReview() {
  const invalidate = useInvalidateReviews();
  return useMutation({
    mutationFn: (input: { request: string; rating: number; text: string; lang: SiteLang }) =>
      rpc<string>("submit_shop_review", {
        p_request: input.request,
        p_rating: input.rating,
        p_text: input.text.trim() || null,
        p_lang: input.lang,
      }),
    onSuccess: kickTelegramNotifications,
    onSettled: invalidate,
  });
}

export function useUpdateShopReview() {
  const invalidate = useInvalidateReviews();
  return useMutation({
    mutationFn: (input: { id: string; rating: number; text: string }) =>
      rpc<null>("update_shop_review", {
        p_id: input.id,
        p_rating: input.rating,
        p_text: input.text.trim() || null,
      }),
    onSettled: invalidate,
  });
}

export function useReportShopReview() {
  const invalidate = useInvalidateReviews();
  return useMutation({
    mutationFn: (input: { id: string; reason: ShopReportReason; comment: string }) =>
      rpc<null>("report_shop_review", {
        p_id: input.id,
        p_reason: input.reason,
        p_comment: input.comment.trim() || null,
      }),
    onSettled: invalidate,
  });
}

/** The shop functions' errors: Russian by `hint`, other languages by the stable code. */
export function shopErrorMessage(error: unknown, lang: SiteLang = "ru"): string {
  const t = dictionary(lang);
  return dbErrorMessage(error, lang, t.shop.errors, t.auth.errors.generic);
}

/* ---------------- Admin ---------------- */

export type AdminShopSeller = {
  id: string;
  slug: string;
  name: string;
  kind: ShopSellerKind;
  /** false: the staff switched rent off for the whole shop. A database without the switch: on. */
  rent_allowed?: boolean;
  city: string | null;
  address: string | null;
  region_id: string | null;
  logo_url: string | null;
  description_ru: string | null;
  description_en: string | null;
  description_ky: string | null;
  phone: string | null;
  whatsapp: string | null;
  telegram_chat_id: number | null;
  hours: string | null;
  partner_id: string | null;
  user_id: string | null;
  is_active: boolean;
  sort_order: number;
  items: number;
  /** The shop's own account: «@nickname» or its email. */
  account: string | null;
  /** «Новая заявка» has a chat to go to. */
  telegram_ready: boolean;
  /**
   * Deleted by the staff: in the trash for 14 days (docs/shop.md, «Удалить
   * магазин»). purged_at — wiped out, only the name is left for travellers'
   * requests. A database without the deletion: absent.
   */
  deleted_at?: string | null;
  deleted_reason?: string | null;
  purged_at?: string | null;
};

export type AdminShopCategory = {
  id: string;
  slug: string;
  name_ru: string;
  name_en: string | null;
  name_ky: string | null;
  icon: string;
  sort_order: number;
  is_active: boolean;
  items: number;
};

export type AdminShopItem = {
  id: string;
  seller_id: string;
  category_id: string;
  slug: string;
  /** The staff switched rent off for this thing. */
  rent_blocked?: boolean;
  /** The rent price kept aside while rent is off (for the thing, its shop or the site). */
  rent_price_saved?: number | null;
  /** The deposit kept aside with it. */
  rent_deposit_saved?: number | null;
  title_ru: string;
  title_en: string | null;
  title_ky: string | null;
  description_ru: string | null;
  description_en: string | null;
  description_ky: string | null;
  photos: string[];
  rent_price_day: number | null;
  rent_deposit: number | null;
  rent_min_days: number;
  sale_price: number | null;
  sizes: string[];
  quantity: number | null;
  pack_items: string[];
  match_words: string[];
  is_active: boolean;
  sort_order: number;
  /** A database without the shop mode yet has no status: every thing is published. */
  status?: ShopItemStatus;
  /** Why the thing (rejected) or its changes (edit_status rejected) were not accepted. */
  reject_reason?: string | null;
  /** The changes of a published thing that wait for the staff. */
  pending_edit?: ShopItemEdit | null;
  edit_status?: "pending" | "rejected" | null;
  submitted_at?: string | null;
  updated_at?: string;
  seller_name: string;
  seller_slug: string;
  category_name: string;
  views_30: number;
  requests_30: number;
  whatsapp_30: number;
};

/** What of a thing the staff check: the rest changes at once. */
export type ShopItemEdit = {
  title_ru: string;
  title_en: string | null;
  title_ky: string | null;
  description_ru: string | null;
  description_en: string | null;
  description_ky: string | null;
  photos: string[];
  category_id: string;
  match_words: string[];
  pack_items: string[];
};

export type AdminShopOverview = {
  sellers: AdminShopSeller[];
  categories: AdminShopCategory[];
  items: AdminShopItem[];
  new_requests: number;
  new_applications?: number;
  pending_items?: number;
  new_reports?: number;
};

export type AdminShopRequest = ShopRequest & {
  name: string;
  phone: string;
  lang: SiteLang;
  seller_phone: string | null;
  tour: { slug: string; title: string } | null;
};

export function useAdminShop() {
  return useQuery({
    queryKey: keys.admin,
    queryFn: () => rpc<AdminShopOverview>("admin_shop_overview"),
  });
}

export function useAdminShopRequests(status: ShopRequestStatus | "all") {
  return useQuery({
    queryKey: keys.adminRequests(status),
    queryFn: () =>
      rpc<AdminShopRequest[]>("admin_shop_requests", {
        p_status: status === "all" ? null : status,
      }),
  });
}

export type StaffShopCounts = {
  requests: number;
  applications: number;
  items: number;
  /** Reports on reviews; a database without the rating yet has none. */
  reports?: number;
};

/**
 * What waits in /admin/shop — travellers' requests, sellers' applications,
 * things for moderation — for the badge in the panel's menu. A database
 * without the migration yet: nothing.
 */
export function useStaffShopCounts(enabled: boolean) {
  return useQuery({
    queryKey: keys.adminCounts,
    enabled,
    staleTime: STALE,
    queryFn: () =>
      rpc<StaffShopCounts>("staff_shop_counts").catch((): StaffShopCounts => ({
        requests: 0,
        applications: 0,
        items: 0,
      })),
  });
}

/* ---------------- The section's switches ---------------- */
// The switches of the whole site live in ./siteFlags.ts; here is what the
// section «Всё для туристов» makes of them.

/** What a loader of the section knows of the switches (one read of get_site_flags). */
export type ShopSwitches = {
  /** «Всё для туристов» open to visitors: SHOP_ON and the «shop» switch. */
  shopOpen: boolean;
  /** Every switch, for the page drawn on the server (ShopGate hands them to the pages). */
  flags: Partial<SiteFlags>;
};

/**
 * For a loader: the switches, so that the page drawn on the server already
 * knows whether the section is hidden and whether rent is on (health audit
 * HA-0020: rent was known only after the browser asked again).
 */
export async function fetchShopSwitches(queryClient?: QueryClient): Promise<ShopSwitches> {
  // Not read — as a database without the switches: the section is open.
  const flags = (await loadSiteFlags(queryClient)) ?? {};
  return { shopOpen: isShopOpen(flags), flags };
}

/** The section is open to visitors, by the switches as the database has them. */
export const isShopOpen = (flags: SiteFlagsAnswer) => SHOP_ON && flags.shop !== false;

/**
 * «Всё для туристов» open to visitors. `initial` is the loader's answer, used
 * until the switches are read in the browser (the page is drawn on the server).
 */
export function useShopOpen(initial = true): boolean {
  const shop = useSiteFlagsQuery().data?.shop;
  return SHOP_ON && (shop ?? initial);
}

/** Rent on or off: for a thing, for a shop (with its id) or for the whole site. */
export function useSetShopRent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { scope: "item" | "seller" | "site"; id?: string; on: boolean }) =>
      rpc<number>("staff_set_shop_rent", { p_scope: v.scope, p_id: v.id ?? null, p_on: v.on }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["site-flags"] });
      void qc.invalidateQueries({ queryKey: keys.admin });
      void qc.invalidateQueries({ queryKey: ["shop"] });
    },
  });
}

export function useInvalidateShop() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: keys.admin });
    void qc.invalidateQueries({ queryKey: ["shop"] });
  };
}

/** Photos of things and logos: each account uploads to its own folder. */
export const SHOP_MEDIA_BUCKET = "shop-media";

/**
 * Where a shop file's URL lives: shop-media («<user id>/…») or, for the first
 * files the admins uploaded, site-media under shop/. null for any other URL.
 */
export function shopMediaPath(
  url: string | null | undefined,
): { bucket: string; path: string } | null {
  const own = /\/storage\/v1\/object\/public\/shop-media\/([^?#]+)/.exec(url ?? "");
  if (own) return { bucket: SHOP_MEDIA_BUCKET, path: decodeURIComponent(own[1]!) };
  const old = /\/storage\/v1\/object\/public\/site-media\/(shop\/[^?#]+)/.exec(url ?? "");
  return old ? { bucket: SITE_MEDIA_BUCKET, path: decodeURIComponent(old[1]!) } : null;
}

/**
 * Removes shop files. Storage itself keeps a file that a thing or a shop
 * still carries (the bucket's policy), so asking for too much is safe; a file
 * left behind is harmless, so this never fails.
 */
export async function removeShopMedia(urls: readonly (string | null | undefined)[]) {
  const byBucket = new Map<string, Set<string>>();
  for (const url of urls) {
    const file = shopMediaPath(url);
    if (!file) continue;
    byBucket.set(file.bucket, (byBucket.get(file.bucket) ?? new Set()).add(file.path));
  }
  for (const [bucket, paths] of byBucket) {
    const { error } = await supabase.storage.from(bucket).remove([...paths]);
    if (error) console.warn("[shop] could not remove files", bucket, [...paths], error);
  }
}

export const SHOP_PHOTO_LIMITS = {
  types: ["image/png", "image/webp", "image/jpeg"] as readonly string[],
  maxBytes: 10 * 1024 * 1024,
  maxSide: 1600,
  maxPhotos: 8,
};

/** A friendly Russian message for a file that does not fit. */
export class ShopFileError extends Error {}

/**
 * Checks a photo or a logo, resizes it to 1600 px and uploads it to the
 * person's own folder of shop-media (a shop's account or a staff member's).
 * Returns its URL.
 */
export async function uploadShopPhoto(file: File): Promise<string> {
  if (!SHOP_PHOTO_LIMITS.types.includes(file.type)) {
    throw new ShopFileError("Фото — только JPG, PNG или WebP.");
  }
  if (file.size > SHOP_PHOTO_LIMITS.maxBytes) {
    throw new ShopFileError("Фото весит больше 10 МБ — уменьшите файл.");
  }
  try {
    const { data } = await supabase.auth.getSession();
    const session = data.session;
    if (!session) throw new Error("auth_required");
    const blob = await preparePhoto(file, SHOP_PHOTO_LIMITS.maxSide);
    const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
    const path = `${session.user.id}/${crypto.randomUUID()}.${ext}`;
    // The file itself as the body, its type in the header: Storage records the
    // type the database then checks (shop_media_check), as with site-media.
    const res = await fetch(
      `${import.meta.env["VITE_SUPABASE_URL"] as string}/storage/v1/object/${SHOP_MEDIA_BUCKET}/${path}`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${session.access_token}`,
          apikey: import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string,
          "content-type": blob.type,
          "cache-control": "max-age=31536000",
          "x-upsert": "false",
        },
        body: blob,
      },
    );
    if (!res.ok) throw new Error(await res.text());
    return supabase.storage.from(SHOP_MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;
  } catch {
    throw new ShopFileError("Фото не загрузилось. Попробуйте ещё раз.");
  }
}

export type ShopSellerPayload = {
  name: string;
  kind: ShopSellerKind;
  city: string;
  address: string;
  region_id: string;
  logo_url: string;
  description_ru: string;
  description_en: string;
  description_ky: string;
  phone: string;
  whatsapp: string;
  telegram_chat_id: string;
  hours: string;
  partner_id: string;
  account: string;
  slug: string;
  is_active: boolean;
};

export const shopSellerPayload = (s: AdminShopSeller): ShopSellerPayload => ({
  name: s.name,
  kind: s.kind,
  city: s.city ?? "",
  address: s.address ?? "",
  region_id: s.region_id ?? "",
  logo_url: s.logo_url ?? "",
  description_ru: s.description_ru ?? "",
  description_en: s.description_en ?? "",
  description_ky: s.description_ky ?? "",
  phone: s.phone ?? "",
  whatsapp: s.whatsapp ?? "",
  telegram_chat_id: s.telegram_chat_id == null ? "" : String(s.telegram_chat_id),
  hours: s.hours ?? "",
  partner_id: s.partner_id ?? "",
  account: s.account ?? "",
  slug: s.slug,
  is_active: s.is_active,
});

export function useSaveShopSeller() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async ({
      id,
      payload,
      previousLogo,
    }: {
      id: string | null;
      payload: ShopSellerPayload;
      previousLogo?: string | null;
    }) => {
      const saved = await rpc<string>("admin_save_shop_seller", { p_id: id, p_data: payload });
      if (previousLogo && previousLogo !== payload.logo_url) await removeShopMedia([previousLogo]);
      return saved;
    },
    onSettled: invalidate,
  });
}

export type ShopCategoryPayload = {
  name_ru: string;
  name_en: string;
  name_ky: string;
  icon: string;
  slug: string;
  is_active: boolean;
};

export const shopCategoryPayload = (c: AdminShopCategory): ShopCategoryPayload => ({
  name_ru: c.name_ru,
  name_en: c.name_en ?? "",
  name_ky: c.name_ky ?? "",
  icon: c.icon,
  slug: c.slug,
  is_active: c.is_active,
});

export function useSaveShopCategory() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string | null; payload: ShopCategoryPayload }) =>
      rpc<string>("admin_save_shop_category", { p_id: id, p_data: payload }),
    onSettled: invalidate,
  });
}

export type ShopItemPayload = {
  seller_id: string;
  category_id: string;
  title_ru: string;
  title_en: string;
  title_ky: string;
  description_ru: string;
  description_en: string;
  description_ky: string;
  photos: string[];
  rent_price_day: string;
  rent_deposit: string;
  rent_min_days: string;
  sale_price: string;
  sizes: string[];
  quantity: string;
  pack_items: string[];
  match_words: string[];
  slug: string;
  is_active: boolean;
};

const num = (n: number | null) => (n == null ? "" : String(n));

export const shopItemPayload = (i: AdminShopItem): ShopItemPayload => ({
  seller_id: i.seller_id,
  category_id: i.category_id,
  title_ru: i.title_ru,
  title_en: i.title_en ?? "",
  title_ky: i.title_ky ?? "",
  description_ru: i.description_ru ?? "",
  description_en: i.description_en ?? "",
  description_ky: i.description_ky ?? "",
  photos: i.photos,
  // While rent is off the price and the deposit are kept aside (the gate of
  // 20261121100000_cc_shop_staff_only.sql puts them there again on saving).
  // Sent empty, they read as «not for rent»: the minimum days went back to 1,
  // and a thing with rent only could not be saved at all.
  rent_price_day: num(i.rent_price_day ?? i.rent_price_saved ?? null),
  rent_deposit: num(i.rent_deposit ?? i.rent_deposit_saved ?? null),
  rent_min_days: num(i.rent_min_days),
  sale_price: num(i.sale_price),
  sizes: i.sizes,
  quantity: num(i.quantity),
  pack_items: i.pack_items,
  match_words: i.match_words,
  slug: i.slug,
  is_active: i.is_active,
});

export function useSaveShopItem() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async ({
      id,
      payload,
      previousPhotos = [],
    }: {
      id: string | null;
      payload: ShopItemPayload;
      previousPhotos?: readonly string[];
    }) => {
      const saved = await rpc<string>("admin_save_shop_item", { p_id: id, p_data: payload });
      await removeShopMedia(previousPhotos.filter((p) => !payload.photos.includes(p)));
      return saved;
    },
    onSettled: invalidate,
  });
}

/**
 * Deletes an item: it goes to the trash with its photos (docs/trash.md). The
 * function returns files to remove — none since the trash; an older database
 * still names them.
 */
export function useDeleteShopItem() {
  const invalidate = useInvalidateShop();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const photos = await rpc<string[] | null>("admin_delete_shop_item", { p_id: id });
      await removeShopMedia(photos ?? []);
    },
    onSettled: () => {
      void invalidate();
      void qc.invalidateQueries({ queryKey: ["trash"] });
    },
  });
}

/**
 * «Удалить магазин» (docs/shop.md): to the trash for 14 days, its open
 * requests closed. Resolves with how many requests were closed.
 */
export function useDeleteShop() {
  const invalidate = useInvalidateShop();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; reason: string }) =>
      rpc<number>("staff_delete_shop", { p_id: input.id, p_reason: input.reason }),
    onSuccess: () => kickTelegramNotifications(),
    onSettled: () => {
      void invalidate();
      void qc.invalidateQueries({ queryKey: ["trash"] });
    },
  });
}

export function useSetShopRequestStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; status: ShopRequestStatus; note?: string }) =>
      rpc<null>("admin_set_shop_request_status", {
        p_id: input.id,
        p_status: input.status,
        p_note: input.note ?? null,
      }),
    onSuccess: kickTelegramNotifications,
    onSettled: () => qc.invalidateQueries({ queryKey: keys.admin }),
  });
}

/* ---------------- Staff: sellers' applications and moderation ---------------- */

export type ShopApplicationStatus = "new" | "approved" | "rejected";

/** «Стать продавцом» as the staff see it. */
export type StaffShopApplication = {
  id: string;
  user_id: string;
  name: string;
  kind: ShopSellerKind;
  city: string;
  address: string;
  hours: string;
  whatsapp: string;
  about: string;
  /** The document in the private bucket; opened by a signed link. */
  document_path: string | null;
  /** The file is still there (a rejected application's is removed). */
  document_exists: boolean;
  lang: SiteLang;
  status: ShopApplicationStatus;
  reject_reason: string | null;
  created_at: string;
  reviewed_at: string | null;
  applicant_name: string | null;
  username: string | null;
  /** «@nickname» or the email of the applicant's account. */
  account: string | null;
  reviewer: string | null;
  seller_slug: string | null;
};

/** The documents of «Стать продавцом»: private, personal data. */
export const SHOP_DOCUMENTS_BUCKET = "shop-documents";

export function useStaffShopApplications(status: ShopApplicationStatus | "all") {
  return useQuery({
    queryKey: keys.adminApplications(status),
    queryFn: () =>
      rpc<StaffShopApplication[]>("staff_shop_applications", {
        p_status: status === "all" ? null : status,
      }),
  });
}

/** A link to an application's document for the staff, valid for 10 minutes. */
export async function shopDocumentLink(path: string): Promise<string> {
  const { data, error } = await supabase.storage
    .from(SHOP_DOCUMENTS_BUCKET)
    .createSignedUrl(path, 600);
  if (error || !data?.signedUrl) throw error ?? new Error("no link");
  return data.signedUrl;
}

/**
 * Removes documents: the staff — of rejected applications (personal data is
 * not kept), an applicant — a file no application carries yet. Storage keeps
 * any other file; never fails.
 */
export async function removeShopDocuments(paths: readonly (string | null | undefined)[]) {
  const list = [...new Set(paths.filter((p): p is string => !!p))];
  if (list.length === 0) return;
  const { error } = await supabase.storage.from(SHOP_DOCUMENTS_BUCKET).remove(list);
  if (error) console.warn("[shop] could not remove documents", error);
}

/** Approves an application (the account gets a shop) or rejects it with a reason; a rejected one loses its document. */
export function useReviewShopApplication() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async (input: { id: string; approve: boolean; reason?: string }) => {
      const out = await rpc<{ document?: string | null; seller_id?: string; slug?: string }>(
        "staff_review_shop_application",
        { p_id: input.id, p_approve: input.approve, p_reason: input.reason ?? null },
      );
      await removeShopDocuments([out.document]);
      return out;
    },
    onSuccess: kickTelegramNotifications,
    onSettled: invalidate,
  });
}

/** A thing that waits for the staff: a new one or the changes of a published one. */
export type StaffShopModerationItem = AdminShopItem & {
  status: ShopItemStatus;
  updated_at: string;
  seller_username: string | null;
  /** The category the changes move the thing to. */
  edit_category_name: string | null;
};

export function useStaffShopModeration() {
  return useQuery({
    queryKey: keys.adminModeration,
    queryFn: () => rpc<StaffShopModerationItem[]>("staff_shop_moderation"),
  });
}

/**
 * Approves or rejects a thing or its changes. `seen`: the thing's updated_at
 * on the screen — a thing its shop changed since is not judged unseen. Photos
 * the thing does not carry any more are removed.
 */
export function useReviewShopItem() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async (input: { id: string; approve: boolean; reason?: string; seen: string }) => {
      const out = await rpc<{ removed?: string[] }>("staff_review_shop_item", {
        p_id: input.id,
        p_approve: input.approve,
        p_reason: input.reason ?? null,
        p_seen: input.seen,
      });
      await removeShopMedia(out.removed ?? []);
      return out;
    },
    onSuccess: kickTelegramNotifications,
    onSettled: invalidate,
  });
}

/* ---------------- Staff: reports on reviews ---------------- */

export type ShopReportStatus = "new" | "resolved" | "dismissed";

export type StaffShopReviewReport = {
  id: string;
  status: ShopReportStatus;
  reason: ShopReportReason;
  comment: string | null;
  created_at: string;
  reporter: string | null;
  review: ShopReview & { status: "published" | "hidden" };
  seller_name: string;
  seller_slug: string;
};

export function useStaffShopReviewReports(status: ShopReportStatus | "all") {
  return useQuery({
    queryKey: keys.adminReports(status),
    queryFn: () =>
      rpc<StaffShopReviewReport[]>("staff_shop_review_reports", {
        p_status: status === "all" ? null : status,
      }),
  });
}

/** Hides a review (it leaves the site and the rating; its reports are resolved) or shows it again. */
export function useSetShopReviewHidden() {
  const invalidate = useInvalidateReviews();
  return useMutation({
    mutationFn: (input: { id: string; hidden: boolean; comment?: string }) =>
      rpc<null>("staff_set_shop_review_hidden", {
        p_id: input.id,
        p_hidden: input.hidden,
        p_comment: input.comment ?? null,
      }),
    onSettled: invalidate,
  });
}

/** Dismisses a report: the review stays. */
export function useDismissShopReviewReport() {
  const invalidate = useInvalidateReviews();
  return useMutation({
    mutationFn: (id: string) => rpc<null>("staff_dismiss_shop_review_report", { p_id: id }),
    onSettled: invalidate,
  });
}

/** Keys of the ram's packing list an item can cover (src/components/kochkor/kochkor.ts). */
export const SHOP_PACK_KEYS = [
  "boots",
  "shoes",
  "pants",
  "thermal",
  "fleece",
  "jacket",
  "hat",
  "rain",
  "sun",
  "backpack",
  "sleeping",
  "torch",
  "bottle",
  "power",
  "sunscreen",
  "meds",
  "plasters",
  "motion",
  "mosquito",
] as const;
