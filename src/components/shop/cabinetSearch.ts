/*
 * The address of /shop-cabinet. Apart from the page: a route's validateSearch is
 * in the bundle every visitor loads, the cabinet is not (docs/seo.md, «Скорость»).
 */
import type { ShopRequestStatus } from "@/lib/shop";

export const SHOP_CABINET_TABS = ["items", "requests", "reviews", "profile", "stats"] as const;
export type ShopCabinetTab = (typeof SHOP_CABINET_TABS)[number];
export type ShopCabinetStatus = ShopRequestStatus | "all";

const STATUSES = ["accepted", "done", "rejected", "cancelled", "all"] as const;

/** «Вещи» and the new requests are left out of the address. */
export type ShopCabinetSearch = {
  tab?: Exclude<ShopCabinetTab, "items">;
  status?: Exclude<ShopCabinetStatus, "new">;
};

const oneOf = <V extends string>(list: readonly V[], v: unknown): V | null =>
  list.find((x) => x === v) ?? null;

export function validateShopCabinetSearch(s: Record<string, unknown>): ShopCabinetSearch {
  const tab = oneOf(SHOP_CABINET_TABS, s["tab"]);
  const status = oneOf(STATUSES, s["status"]);
  return { ...(tab && tab !== "items" ? { tab } : {}), ...(status ? { status } : {}) };
}
