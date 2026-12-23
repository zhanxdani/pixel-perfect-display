import { validateHotelCabinetSearch } from "@/components/hotels/cabinet/search";
import type { HotelStep } from "@/components/hotels/cabinet/search";
import { HOTEL_REQUEST_STATUSES, type HotelRequestStatus } from "@/lib/hotelCabinet";
import {
  HOTEL_APPLICATION_FILTERS,
  HOTEL_ITEM_FILTERS,
  HOTEL_REPORT_FILTERS,
  type HotelApplicationFilter,
  type HotelItemFilter,
  type HotelReportFilter,
} from "@/lib/hotelsStaff";

/*
 * The address of /admin/hotels (docs/hotels-plan.md, О4). Two kinds of pages:
 * the queues (`tab` with its `status`) and an owner's page (`host`), where the
 * rest of the address is the owner's cabinet's: the form of a property or the
 * calendar.
 */

export const HOTELS_ADMIN_TABS = ["applications", "items", "requests", "reports", "hosts"] as const;
export type HotelsAdminTab = (typeof HOTELS_ADMIN_TABS)[number];

export const HOTEL_REQUEST_STAFF_FILTERS = [...HOTEL_REQUEST_STATUSES, "all"] as const;

/** Each queue's filters; the first is the one it opens with. */
const FILTERS = {
  applications: HOTEL_APPLICATION_FILTERS,
  items: HOTEL_ITEM_FILTERS,
  requests: HOTEL_REQUEST_STAFF_FILTERS,
  reports: HOTEL_REPORT_FILTERS,
  hosts: [],
} as const satisfies Record<HotelsAdminTab, readonly string[]>;

type Status = HotelApplicationFilter | HotelItemFilter | HotelRequestStatus | HotelReportFilter;

export type HotelsAdminSearch = {
  /** «Анкеты» are left out of the address, and so is a queue's first filter. */
  tab?: Exclude<HotelsAdminTab, "applications"> | "calendar";
  status?: Status;
  /** An owner's page. */
  host?: string;
  hotel?: string;
  step?: HotelStep;
  unit?: string;
};

const oneOf = <V extends string>(list: readonly V[], v: unknown): V | undefined =>
  list.find((x) => x === v);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The filter of a queue as the address has it. */
export function statusOf<T extends Exclude<HotelsAdminTab, "hosts">>(
  tab: T,
  status: string | undefined,
): (typeof FILTERS)[T][number] {
  const list: readonly (typeof FILTERS)[T][number][] = FILTERS[tab];
  return oneOf(list, status) ?? list[0]!;
}

export function validateHotelsAdminSearch(s: Record<string, unknown>): HotelsAdminSearch {
  const host = s["host"];
  if (typeof host === "string" && UUID.test(host)) {
    // Of the cabinet's tabs the team's page has the properties and the calendar.
    const { hotel, step, unit } = validateHotelCabinetSearch({
      ...s,
      tab: s["tab"] === "calendar" ? "calendar" : undefined,
    });
    return {
      host: host.toLowerCase(),
      ...(s["tab"] === "calendar" ? { tab: "calendar" as const } : {}),
      ...(hotel ? { hotel } : {}),
      ...(step ? { step } : {}),
      ...(unit ? { unit } : {}),
    };
  }
  const tab = oneOf(HOTELS_ADMIN_TABS, s["tab"]) ?? "applications";
  const list: readonly Status[] = FILTERS[tab];
  const status = oneOf(list, s["status"]);
  return {
    ...(tab !== "applications" ? { tab } : {}),
    ...(status && status !== list[0] ? { status } : {}),
  };
}

export type GoToAdmin = (search: HotelsAdminSearch, replace?: boolean) => void;
