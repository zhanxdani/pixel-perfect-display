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
import { rpc } from "@/lib/rpc";

/*
 * The shop mode of «Всё для туристов» (docs/shop.md, «Режим магазина»):
 * «Стать продавцом» — an application with a document, and «Мой магазин» —
 * the cabinet of an approved shop: its things (new ones and changes of the
 * title, texts and photos wait for the staff), the travellers' requests, the
 * profile and the numbers. Everything goes through database functions that
 * check whose shop it is (supabase/migrations/20261120100000_cc_shop_sellers.sql).
 */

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

export const SELLER_DOCUMENT = {
  /** By the extension and by the type the browser gives. */
  types: {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    pdf: "application/pdf",
  } as Record<string, string>,
  accept: ".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf",
  maxBytes: 10 * 1024 * 1024,
};
export const SELLER_ABOUT_MIN = 10;
export const SELLER_ABOUT_MAX = 1000;

const extension = (name: string) => /\.([a-z0-9]{2,5})$/i.exec(name)?.[1]?.toLowerCase() ?? "";

/** Why a file cannot be the document: its type or its size; null — it can. */
export function sellerDocumentProblem(file: File): "type" | "size" | null {
  const type = SELLER_DOCUMENT.types[extension(file.name)];
  if (!type || (file.type && file.type !== type)) return "type";
  if (file.size > SELLER_DOCUMENT.maxBytes) return "size";
  return null;
}

/** Where the document goes: the person's own folder of the private bucket. */
export function sellerDocumentPath(userId: string, fileName: string): string {
  const ext = extension(fileName);
  return `${userId}/${crypto.randomUUID()}.${ext === "jpeg" ? "jpg" : ext}`;
}

const documentUrl = (path: string) =>
  `${import.meta.env["VITE_SUPABASE_URL"] as string}/storage/v1/object/${SHOP_DOCUMENTS_BUCKET}/${path
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;

/** Uploads the document, reporting the share that is sent (0–100). */
export async function uploadSellerDocument(
  file: File,
  path: string,
  onProgress: (percent: number) => void,
): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("auth_required");
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", documentUrl(path));
    xhr.setRequestHeader("authorization", `Bearer ${token}`);
    xhr.setRequestHeader("apikey", import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string);
    xhr.setRequestHeader(
      "content-type",
      SELLER_DOCUMENT.types[extension(path)] ?? "application/octet-stream",
    );
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(xhr.responseText));
    xhr.onerror = () => reject(new Error("upload failed"));
    xhr.send(file);
  });
  onProgress(100);
}

/** Removes a document that was uploaded but not sent (the page is closing: no waiting). */
export function removeSellerDocumentOnExit(path: string, token: string) {
  void fetch(documentUrl(path), {
    method: "DELETE",
    keepalive: true,
    headers: {
      authorization: `Bearer ${token}`,
      apikey: import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string,
    },
  }).catch(() => undefined);
}

export const removeSellerDocument = (path: string) => removeShopDocuments([path]);

export type SellerApplicationInput = {
  name: string;
  kind: ShopSellerKind;
  city: string;
  address: string;
  hours: string;
  whatsapp: string;
  about: string;
  /** The path of the uploaded file in the documents bucket. */
  document: string;
  consent: boolean;
  lang: SiteLang;
};

export function useSubmitSellerApplication() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SellerApplicationInput) =>
      rpc<string>("submit_shop_seller_application", { p_data: input }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["shop", "seller-state"] }),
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

/**
 * The staff deleted this account's shop (docs/shop.md, «Удалить магазин»):
 * why and when it is wiped out. null — not deleted, or a database without it.
 */
export type ShopDeleted = { deleted_at: string; reason: string | null; purge_after: string | null };

export function useMyShopDeleted(enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: ["shop", "cabinet-deleted", uid],
    enabled: !!uid && enabled,
    queryFn: () =>
      rpc<ShopDeleted | null>("my_shop_deleted").then(
        (x) => x ?? null,
        () => null,
      ),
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

/**
 * Deletes a thing: it goes to «Удалённые» with its photos (docs/trash.md). The
 * function returns files to remove — none since the trash; an older database
 * still names them.
 */
export function useSellerDeleteItem() {
  const invalidate = useInvalidateCabinet();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const photos = await rpc<string[] | null>("seller_delete_shop_item", { p_id: id });
      await removeShopMedia(photos ?? []);
    },
    onSettled: () => {
      void invalidate();
      void qc.invalidateQueries({ queryKey: ["trash"] });
    },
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
