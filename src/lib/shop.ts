import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dictionary, formatDate, formatNumberIn, type SiteLang } from "@/i18n";
import { dbErrorMessage } from "@/i18n/errors";
import { useAuth } from "@/lib/auth";
import { SITE_MEDIA_BUCKET } from "@/lib/hero";
import { uploadSiteMedia } from "@/lib/livingHome";
import { kickTelegramNotifications } from "@/lib/telegram";
import { preparePhoto, untypedSupabase } from "@/lib/tours";

/*
 * «Всё для туристов» (docs/shop.md): gear for rent and for sale from partner
 * shops. Everything is read through database functions that return only what
 * is public (supabase/migrations/20261119180000_cc_shop.sql); a traveller
 * writes through submit_shop_request / cancel_shop_request, an admin through
 * the admin_* functions. Photos and logos live in site-media under shop/.
 */

/**
 * The section is linked from the header, the footer and the profile, and its
 * pages go to search engines, once VITE_SHOP=on (the repo's .env). Until then
 * the pages open by their address only: the staff fill the shop window first.
 */
export const SHOP_ON = import.meta.env["VITE_SHOP"] === "on";

/** The «Новое» mark by the header link is shown until this day. */
export const SHOP_NEW_UNTIL = "2026-12-31";
export const shopIsNew = (now = new Date()) => now.toISOString().slice(0, 10) <= SHOP_NEW_UNTIL;

export type ShopMode = "rent" | "buy";
export type ShopSellerKind = "shop" | "rental" | "both";
export type ShopRequestStatus = "new" | "accepted" | "rejected" | "done" | "cancelled";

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
  city: string | null;
};

/** A shop as everyone sees it. */
export type ShopSeller = {
  id: string;
  slug: string;
  name: string;
  kind: ShopSellerKind;
  city: string | null;
  address: string | null;
  logo_url: string | null;
  description: string | null;
  /** Digits for wa.me. */
  whatsapp: string | null;
  hours: string | null;
  partner_slug: string | null;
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
  /** Hidden from the site: only an admin gets the page. */
  hidden: boolean;
  langs: SiteLang[];
  updated_at: string;
  similar: ShopCard[];
};

export type ShopSellerPage = ShopSeller & {
  hidden: boolean;
  langs: SiteLang[];
  updated_at: string;
  items: ShopCard[];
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

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await untypedSupabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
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
  adminNew: ["admin", "shop", "new"] as const,
};

const STALE = 60_000;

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
) {
  return useQuery({
    queryKey: keys.items(lang, search, limit),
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
  };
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
  seller_name: string;
  seller_slug: string;
  category_name: string;
  views_30: number;
  requests_30: number;
  whatsapp_30: number;
};

export type AdminShopOverview = {
  sellers: AdminShopSeller[];
  categories: AdminShopCategory[];
  items: AdminShopItem[];
  new_requests: number;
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

/** The badge in the panel's menu; a database without the migration yet: none. */
export function useAdminShopNew(enabled: boolean) {
  return useQuery({
    queryKey: keys.adminNew,
    enabled,
    staleTime: STALE,
    queryFn: () => rpc<number>("admin_shop_new_count").catch(() => 0),
  });
}

function useInvalidateShop() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: keys.admin });
    void qc.invalidateQueries({ queryKey: ["shop"] });
  };
}

/** The path inside site-media of a shop file's URL; null for any other URL. */
export function shopMediaPath(url: string | null | undefined): string | null {
  const m = /\/storage\/v1\/object\/public\/site-media\/(shop\/[^?#]+)/.exec(url ?? "");
  return m ? decodeURIComponent(m[1]!) : null;
}

/** Removes shop files from site-media; a file left behind is harmless, so this never fails. */
export async function removeShopMedia(urls: readonly (string | null | undefined)[]) {
  const paths = [...new Set(urls.map(shopMediaPath).filter((p): p is string => !!p))];
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from(SITE_MEDIA_BUCKET).remove(paths);
  if (error) console.warn("[shop] could not remove files", paths, error);
}

export const SHOP_PHOTO_LIMITS = {
  types: ["image/png", "image/webp", "image/jpeg"] as readonly string[],
  maxBytes: 10 * 1024 * 1024,
  maxSide: 1600,
  maxPhotos: 8,
};

/** A friendly Russian message for a file that does not fit. */
export class ShopFileError extends Error {}

/** Checks a photo or a logo, resizes it to 1600 px and uploads it to site-media/shop/. Returns its URL. */
export async function uploadShopPhoto(file: File): Promise<string> {
  if (!SHOP_PHOTO_LIMITS.types.includes(file.type)) {
    throw new ShopFileError("Фото — только JPG, PNG или WebP.");
  }
  if (file.size > SHOP_PHOTO_LIMITS.maxBytes) {
    throw new ShopFileError("Фото весит больше 10 МБ — уменьшите файл.");
  }
  try {
    const blob = await preparePhoto(file, SHOP_PHOTO_LIMITS.maxSide);
    return await uploadSiteMedia(blob, "shop");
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
  rent_price_day: num(i.rent_price_day),
  rent_deposit: num(i.rent_deposit),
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

/** Deletes an item, then its photo files (the function returns which). */
export function useDeleteShopItem() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async (id: string) => {
      const photos = await rpc<string[] | null>("admin_delete_shop_item", { p_id: id });
      await removeShopMedia(photos ?? []);
    },
    onSettled: invalidate,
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
