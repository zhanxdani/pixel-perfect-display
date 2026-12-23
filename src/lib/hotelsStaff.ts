import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  HostHotel,
  HostHotelRequest,
  HotelApplication,
  HotelRequestStatus,
  HotelStatus,
} from "@/lib/hotelCabinet";
import { rpc } from "@/lib/rpc";
import { kickTelegramNotifications } from "@/lib/telegram";

/*
 * «Отели» for the team (docs/hotels-plan.md, О4): the applications «Отельный
 * бизнес», the properties waiting for a check, the guests' requests, the
 * reports on reviews and the owners. Administrators and moderators do the
 * same; every decision goes to the journal (hotels.*). The staff_* functions
 * work whatever the flag says. For an owner the team works with the owner's
 * own functions (src/lib/hotelCabinet.ts, `host`).
 */

/** Under the cabinet's keys: what is done in an owner's form refreshes the lists too. */
const keys = {
  all: ["hotel-cabinet"] as const,
  counts: ["hotel-cabinet", "staff", "counts"] as const,
  applications: (status: string) => ["hotel-cabinet", "staff", "applications", status] as const,
  items: (status: string) => ["hotel-cabinet", "staff", "items", status] as const,
  requests: (status: string) => ["hotel-cabinet", "staff", "requests", status] as const,
  reports: (status: string) => ["hotel-cabinet", "staff", "reports", status] as const,
  hosts: ["hotel-cabinet", "staff", "hosts"] as const,
};
const orNull = (status: string) => (status === "all" ? null : status);

/** A decision of the team: everything is read again, those it concerns hear of it in Telegram. */
function useStaffAction<V, R = null>(fn: (v: V) => Promise<R>, notify = false) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      if (notify) kickTelegramNotifications();
    },
    // A refusal often means that someone else has decided already.
    onSettled: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
}

/* ---------------- Counts ---------------- */

/**
 * staff_hotel_counts(): what waits — for the menu's badge, «Ждут решения» and
 * the tabs. `requests` are only those the team itself has to answer.
 */
export type StaffHotelCounts = {
  applications: number;
  hotels: number;
  requests: number;
  reports: number;
};
const NO_COUNTS: StaffHotelCounts = { applications: 0, hotels: 0, requests: 0, reports: 0 };

export function useStaffHotelCounts() {
  return useQuery({
    queryKey: keys.counts,
    staleTime: 30_000,
    // A database without the migration: nothing waits.
    queryFn: () =>
      rpc<StaffHotelCounts | null>("staff_hotel_counts")
        .then((c) => c ?? NO_COUNTS)
        .catch(() => NO_COUNTS),
  });
}

export const hotelCountsTotal = (c: StaffHotelCounts | undefined) =>
  c ? c.applications + c.hotels + c.requests + c.reports : 0;

/* ---------------- Applications ---------------- */

export const HOTEL_APPLICATION_FILTERS = ["new", "approved", "rejected", "all"] as const;
export type HotelApplicationFilter = (typeof HOTEL_APPLICATION_FILTERS)[number];

export type StaffHotelApplication = HotelApplication & {
  user_id: string;
  applicant_name: string | null;
  account: string | null;
  region: string | null;
  reviewer: string | null;
  /** The cabinet of this account, once there is one. */
  host_id: string | null;
};

export function useStaffHotelApplications(status: HotelApplicationFilter) {
  return useQuery({
    queryKey: keys.applications(status),
    queryFn: () =>
      rpc<StaffHotelApplication[]>("staff_hotel_applications", { p_status: orNull(status) }),
  });
}

export const useReviewHotelApplication = () =>
  useStaffAction(
    (v: { id: string; approve: boolean; reason: string }) =>
      rpc<null>("staff_review_hotel_application", {
        p_id: v.id,
        p_approve: v.approve,
        p_reason: v.reason || null,
      }),
    true,
  );

/* ---------------- Properties ---------------- */

/** «На проверке» also holds the published ones their owners have edited. */
export const HOTEL_ITEM_FILTERS = ["pending", "published", "rejected", "draft", "all"] as const;
export type HotelItemFilter = (typeof HOTEL_ITEM_FILTERS)[number];

/** staff_hotels(): the whole property with its places, its owner and who checked it. */
export type StaffHotel = HostHotel & {
  status: HotelStatus;
  region: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  updated_at: string;
  host: {
    id: string;
    name: string;
    whatsapp: string | null;
    is_active: boolean;
    account: string | null;
  };
  reviewer: string | null;
  requests: number;
};

export function useStaffHotels(status: HotelItemFilter) {
  return useQuery({
    queryKey: keys.items(status),
    queryFn: () => rpc<StaffHotel[]>("staff_hotels", { p_status: orNull(status) }),
  });
}

export const useReviewHotel = () =>
  useStaffAction(
    (v: { id: string; approve: boolean; reason: string; seen: string }) =>
      rpc<null>("staff_review_hotel", {
        p_id: v.id,
        p_approve: v.approve,
        p_reason: v.reason || null,
        // The owner has changed it since it was read: the database refuses.
        p_updated_at: v.seen,
      }),
    true,
  );

/* ---------------- Guests' requests ---------------- */

export type StaffHotelRequest = HostHotelRequest & {
  host: {
    id: string;
    name: string;
    whatsapp: string | null;
    has_telegram: boolean;
    is_active: boolean;
    /** The owner will not see it: the team answers. */
    needs_staff: boolean;
  };
};

export function useStaffHotelRequests(status: HotelRequestStatus | "all") {
  return useQuery({
    queryKey: keys.requests(status),
    queryFn: () => rpc<StaffHotelRequest[]>("staff_hotel_requests", { p_status: orNull(status) }),
  });
}

/* ---------------- Reports on reviews ---------------- */

export const HOTEL_REPORT_FILTERS = ["new", "resolved", "dismissed", "all"] as const;
export type HotelReportFilter = (typeof HOTEL_REPORT_FILTERS)[number];

export type StaffHotelReport = {
  id: string;
  reason: "insult" | "spam" | "off_topic" | "other";
  comment: string | null;
  status: Exclude<HotelReportFilter, "all">;
  created_at: string;
  reporter: string | null;
  review: {
    id: string;
    rating: number;
    text: string | null;
    reply: string | null;
    status: "published" | "hidden";
    created_at: string;
    author: string | null;
  };
  hotel: { id: string; slug: string; title: string };
};

export function useStaffHotelReports(status: HotelReportFilter) {
  return useQuery({
    queryKey: keys.reports(status),
    queryFn: () =>
      rpc<StaffHotelReport[]>("staff_hotel_review_reports", { p_status: orNull(status) }),
  });
}

export const useSetHotelReviewHidden = () =>
  useStaffAction((v: { id: string; hidden: boolean; comment?: string }) =>
    rpc<null>("staff_set_hotel_review_hidden", {
      p_id: v.id,
      p_hidden: v.hidden,
      p_comment: v.comment || null,
    }),
  );

export const useDismissHotelReport = () =>
  useStaffAction((id: string) => rpc<null>("staff_dismiss_hotel_review_report", { p_id: id }));

/* ---------------- Owners ---------------- */

export type StaffHotelHost = {
  id: string;
  user_id: string | null;
  name: string;
  /** Empty only when the account was deleted. */
  whatsapp: string | null;
  region_id: string | null;
  is_active: boolean;
  created_at: string;
  /** «@nickname», an email or a name; null — made by the team without an account. */
  account: string | null;
  account_blocked: boolean | null;
  has_telegram: boolean;
  region: string | null;
  hotels: number;
  requests_new: number;
};

/** The owners, found by a name, a nickname, an email or a number. */
export function useStaffHotelHosts(query: string) {
  return useQuery({
    queryKey: [...keys.hosts, query],
    queryFn: () => rpc<StaffHotelHost[]>("staff_hotel_hosts", { p_query: query || null }),
  });
}

/**
 * One owner, for their page. The database lists the last 300 owners; one found
 * by a search before them is remembered from that list. Null: there is none.
 */
export function useStaffHotelHost(id: string) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: [...keys.hosts, "one", id],
    queryFn: async (): Promise<StaffHotelHost | null> => {
      const find = (rows: StaffHotelHost[] | undefined) => rows?.find((h) => h.id === id);
      const fresh = find(await rpc<StaffHotelHost[]>("staff_hotel_hosts", { p_query: null }));
      if (fresh) return fresh;
      const known = qc
        .getQueriesData<StaffHotelHost[] | StaffHotelHost>({ queryKey: keys.hosts })
        .flatMap(([, data]) => data ?? [])
        .find((h) => h.id === id);
      if (!known) return null;
      return (
        find(await rpc<StaffHotelHost[]>("staff_hotel_hosts", { p_query: known.name })) ?? null
      );
    },
  });
}

export type StaffHotelHostPayload = {
  name: string;
  whatsapp: string;
  region_id: string;
  is_active: boolean;
  /** «@nickname» or an email; "" — no account; left out — as it was. */
  account?: string;
};

/** Makes an owner (id null) or saves one; gives the owner's id. */
export const useSaveStaffHotelHost = () =>
  useStaffAction((v: { id: string | null; payload: StaffHotelHostPayload }) =>
    rpc<string>("staff_save_hotel_host", { p: { ...v.payload, ...(v.id ? { id: v.id } : {}) } }),
  );
