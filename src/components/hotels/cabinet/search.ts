import { HOTEL_REQUEST_STATUSES, type HotelRequestStatus } from "@/lib/hotelCabinet";

/*
 * The address of /hotel-cabinet. Apart from the page: a route's validateSearch is
 * in the bundle every visitor loads, the cabinet is not.
 */

export const HOTEL_STEPS = ["what", "where", "units", "photos", "rules"] as const;
export type HotelStep = (typeof HOTEL_STEPS)[number];

export const HOTEL_CABINET_TABS = ["items", "requests", "calendar", "reviews", "profile"] as const;
export type HotelCabinetTab = (typeof HOTEL_CABINET_TABS)[number];
export type HotelRequestFilter = HotelRequestStatus | "all";
export const HOTEL_REQUEST_FILTERS: readonly HotelRequestFilter[] = [
  ...HOTEL_REQUEST_STATUSES,
  "all",
];

/** The cabinet's address: «Объекты» and the new requests are left out of it. */
export type HotelCabinetSearch = {
  tab?: Exclude<HotelCabinetTab, "items">;
  status?: Exclude<HotelRequestFilter, "new">;
  /** The form: a new property or this one; on the calendar — whose places. */
  hotel?: string;
  step?: HotelStep;
  /** The place on the calendar. */
  unit?: string;
};

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const oneOf = <V extends string>(list: readonly V[], v: unknown): V | null =>
  list.find((x) => x === v) ?? null;

export function validateHotelCabinetSearch(s: Record<string, unknown>): HotelCabinetSearch {
  const tab = oneOf(HOTEL_CABINET_TABS, s["tab"]);
  const status = oneOf(HOTEL_REQUEST_FILTERS, s["status"]);
  const step = oneOf(HOTEL_STEPS, s["step"]);
  const hotel = s["hotel"];
  return {
    ...(tab && tab !== "items" ? { tab } : {}),
    ...(tab === "requests" && status && status !== "new" ? { status } : {}),
    ...(isId(hotel) || (hotel === "new" && !(tab && tab !== "items")) ? { hotel } : {}),
    ...(step ? { step } : {}),
    ...(isId(s["unit"]) ? { unit: s["unit"] } : {}),
  };
}

export type GoTo = (search: HotelCabinetSearch, replace?: boolean) => void;
