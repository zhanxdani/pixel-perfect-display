import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { SiteLang } from "@/i18n";
import { useAuth } from "@/lib/auth";
import {
  removeShopDocuments,
  removeShopMedia,
  SHOP_DOCUMENTS_BUCKET,
  type AdminShopItem,
  type AdminShopRequest,
  type ShopApplicationStatus,
  type ShopItemPayload,
  type ShopItemStatus,
  type ShopRequestStatus,
  type ShopReview,
  type ShopSellerKind,
} from "@/lib/shop";
import { kickTelegramNotifications } from "@/lib/telegram";
import { untypedSupabase } from "@/lib/tours";

/*
 * The shop mode of «Всё для туристов» (docs/shop.md, «Режим магазина»):
 * «Стать продавцом» — an application with a document, and «Мой магазин» —
 * the cabinet of an approved shop: its things (new ones and changes of the
 * title, texts and photos wait for the staff), the travellers' requests, the
 * profile and the numbers. Everything goes through database functions that
 * check whose shop it is (supabase/migrations/20261120100000_cc_shop_sellers.sql).
 */

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await untypedSupabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

const keys = {
  state: (uid: string | null) => ["shop", "seller-state", uid] as const,
  cabinet: (uid: string | null) => ["shop", "cabinet", uid] as const,
  requests: (uid: string | null, status: string) =>
    ["shop", "cabinet", uid, "requests", status] as const,
};

/* ---------------- «Стать продавцом» ---------------- */

/** What the account has: its shop and its last application. */
export type MyShopState = {
  seller: { id: string; slug: string; name: string; is_active: boolean } | null;
  application: {
    id: string;
    status: ShopApplicationStatus;
    name: string;
    reject_reason: string | null;
    created_at: string;
    reviewed_at: string | null;
  } | null;
};

const NO_SHOP: MyShopState = { seller: null, application: null };

/**
 * The account's shop and application: the menu and the profile show «Мой
 * магазин» by it. A database without the migration yet: nothing.
 */
export function useMyShopState() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.state(uid),
    enabled: !!uid,
    staleTime: 5 * 60_000,
    queryFn: () =>
      rpc<MyShopState | null>("my_shop_state").then(
        (s) => s ?? NO_SHOP,
        () => NO_SHOP,
      ),
  });
}

/* ---------------- «Мой магазин» ---------------- */

/** A thing in the cabinet: everything the staff see of it, without the shop's name. */
export type SellerItem = Omit<AdminShopItem, "seller_name" | "seller_slug"> & {
  status: ShopItemStatus;
  updated_at: string;
};

export type SellerShop = {
  seller: {
    id: string;
    slug: string;
    name: string;
    kind: ShopSellerKind;
    city: string | null;
    address: string | null;
    logo_url: string | null;
    description_ru: string | null;
    description_en: string | null;
    description_ky: string | null;
    whatsapp: string | null;
    hours: string | null;
    /** Switched off by the staff: the cabinet is for reading. */
    is_active: boolean;
    username: string | null;
  };
  /** Requests reach the shop in Telegram. */
  telegram_ready: boolean;
  categories: { id: string; slug: string; name: string; is_active: boolean }[];
  items: SellerItem[];
  new_requests: number;
};

export function useSellerShop(enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.cabinet(uid),
    enabled: !!uid && enabled,
    queryFn: () => rpc<SellerShop>("seller_shop_overview"),
  });
}

function useInvalidateCabinet() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["shop"] });
  };
}

export type SellerSaveResult = {
  id: string;
  status: ShopItemStatus;
  edit_status: "pending" | "rejected" | null;
  /** Photos nothing carries any more. */
  removed: string[];
};

/**
 * Saves a thing of the shop. A new one is a draft; of a published one prices,
 * sizes and the stock change at once, the title, texts and photos wait for
 * the staff. `submit` also sends a draft or a rejected thing to the staff.
 */
export function useSellerSaveItem() {
  const invalidate = useInvalidateCabinet();
  return useMutation({
    mutationFn: async (input: {
      id: string | null;
      payload: ShopItemPayload;
      submit?: boolean;
    }) => {
      const saved = await rpc<SellerSaveResult>("seller_save_shop_item", {
        p_id: input.id,
        p_data: input.payload,
      });
      await removeShopMedia(saved.removed ?? []);
      if (input.submit) {
        await rpc<null>("seller_submit_shop_item", { p_id: saved.id });
        return { ...saved, status: "pending" as ShopItemStatus };
      }
      return saved;
    },
    onSettled: invalidate,
  });
}

export function useSellerSubmitItem() {
  const invalidate = useInvalidateCabinet();
  return useMutation({
    mutationFn: (id: string) => rpc<null>("seller_submit_shop_item", { p_id: id }),
    onSettled: invalidate,
  });
}

export function useSellerSetItemActive() {
  const invalidate = useInvalidateCabinet();
  return useMutation({
    mutationFn: (input: { id: string; active: boolean }) =>
      rpc<null>("seller_set_shop_item_active", { p_id: input.id, p_active: input.active }),
    onSettled: invalidate,
  });
}

/** Deletes a thing, then its photo files (the function returns which). */
export function useSellerDeleteItem() {
  const invalidate = useInvalidateCabinet();
  return useMutation({
    mutationFn: async (id: string) => {
      const photos = await rpc<string[] | null>("seller_delete_shop_item", { p_id: id });
      await removeShopMedia(photos ?? []);
    },
    onSettled: invalidate,
  });
}

export type SellerProfilePayload = {
  city: string;
  address: string;
  hours: string;
  whatsapp: string;
  logo_url: string;
  description_ru: string;
  description_en: string;
  description_ky: string;
};

export const sellerProfilePayload = (s: SellerShop["seller"]): SellerProfilePayload => ({
  city: s.city ?? "",
  address: s.address ?? "",
  hours: s.hours ?? "",
  whatsapp: s.whatsapp ?? "",
  logo_url: s.logo_url ?? "",
  description_ru: s.description_ru ?? "",
  description_en: s.description_en ?? "",
  description_ky: s.description_ky ?? "",
});

export function useSellerSaveProfile() {
  const invalidate = useInvalidateCabinet();
  return useMutation({
    mutationFn: async (payload: SellerProfilePayload) => {
      const out = await rpc<{ removed?: string[] }>("seller_save_shop_profile", {
        p_data: payload,
      });
      await removeShopMedia(out.removed ?? []);
    },
    onSettled: invalidate,
  });
}

/* ---------------- Reviews ---------------- */

export type SellerReviews = {
  rating_avg: number;
  rating_count: number;
  /** The shop's reviews that are on the site; `reported`: this account has reported it. */
  reviews: (ShopReview & { reported: boolean })[];
};

export function useSellerReviews(enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: [...keys.cabinet(uid), "reviews"] as const,
    enabled: !!uid && enabled,
    queryFn: () => rpc<SellerReviews>("seller_shop_reviews"),
  });
}

/** The shop answers a review: once. */
export function useSellerReplyReview() {
  const invalidate = useInvalidateCabinet();
  return useMutation({
    mutationFn: (input: { id: string; reply: string }) =>
      rpc<null>("seller_reply_shop_review", { p_id: input.id, p_reply: input.reply }),
    onSettled: invalidate,
  });
}

/** The shop's requests with the travellers' contacts. */
export function useSellerRequests(status: ShopRequestStatus | "all", enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.requests(uid, status),
    enabled: !!uid && enabled,
    queryFn: () =>
      rpc<AdminShopRequest[]>("seller_shop_requests", {
        p_status: status === "all" ? null : status,
      }),
  });
}

export function useSellerSetRequestStatus() {
  const invalidate = useInvalidateCabinet();
  return useMutation({
    mutationFn: (input: { id: string; status: ShopRequestStatus; note?: string }) =>
      rpc<null>("seller_set_shop_request_status", {
        p_id: input.id,
        p_status: input.status,
        p_note: input.note ?? null,
      }),
    onSuccess: kickTelegramNotifications,
    onSettled: invalidate,
  });
}
