import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { HomeKind, HomeRequestStatus, HomeStatus } from "@/lib/homes";
import { rpc } from "@/lib/rpc";
import { kickTelegramNotifications } from "@/lib/telegram";

/*
 * «Дом кочевника» for the staff (docs/nomad-homes.md, «Модерация»): the
 * applications «Сдавать дом кочевника», the homes waiting for a check, the
 * guests' requests and the reports on reviews. Administrators and moderators
 * do the same; every decision goes to the journal (homes.*). The staff_*
 * functions work whatever the flag says.
 */

const STALE = 30_000;

const keys = {
  all: ["admin", "homes"] as const,
  counts: ["admin", "homes", "counts"] as const,
  applications: (status: string) => ["admin", "homes", "applications", status] as const,
  homes: (status: string) => ["admin", "homes", "homes", status] as const,
  requests: (status: string) => ["admin", "homes", "requests", status] as const,
  reports: (status: string) => ["admin", "homes", "reports", status] as const,
};

function useInvalidateHomes() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: keys.all });
    // The host's and the guests' lists, open in another tab of the same browser.
    void qc.invalidateQueries({ queryKey: ["homes"] });
    void qc.invalidateQueries({ queryKey: ["nomad-homes"] });
  };
}

/* ---------------- Counts ---------------- */

/** staff_home_counts(): what waits — for the menu's badge and «Ждут решения». */
export type StaffHomeCounts = { applications: number; homes: number; reports: number };

const NO_COUNTS: StaffHomeCounts = { applications: 0, homes: 0, reports: 0 };

export function useStaffHomeCounts(enabled: boolean) {
  return useQuery({
    queryKey: keys.counts,
    enabled,
    staleTime: STALE,
    // A database without the migration: nothing waits.
    queryFn: () =>
      rpc<StaffHomeCounts | null>("staff_home_counts")
        .then((c) => c ?? NO_COUNTS)
        .catch(() => NO_COUNTS),
  });
}

export const homeCountsTotal = (c: StaffHomeCounts | undefined) =>
  c ? c.applications + c.homes + c.reports : 0;

/* ---------------- Hosts' applications ---------------- */

export type HomeApplicationStatus = "new" | "approved" | "rejected";

/** staff_home_host_applications(): a row of nomad_home_applications with who sent it. */
export type StaffHomeApplication = {
  id: string;
  user_id: string;
  organizer_id: string | null;
  region_id: string | null;
  region: string | null;
  place: string;
  about: string;
  whatsapp: string;
  photos: string[];
  lang: "ru" | "en" | "ky";
  status: HomeApplicationStatus;
  reject_reason: string | null;
  reviewed_at: string | null;
  created_at: string;
  applicant_name: string | null;
  account: string | null;
  organizer_name: string | null;
  organizer_slug: string | null;
  reviewer: string | null;
  homes: number;
};

export function useStaffHomeApplications(status: HomeApplicationStatus | "all") {
  return useQuery({
    queryKey: keys.applications(status),
    queryFn: () =>
      rpc<StaffHomeApplication[]>("staff_home_host_applications", {
        p_status: status === "all" ? null : status,
      }),
  });
}

export function useReviewHomeApplication() {
  const invalidate = useInvalidateHomes();
  return useMutation({
    mutationFn: (input: { id: string; approve: boolean; reason?: string }) =>
      rpc<null>("staff_review_home_host_application", {
        p_id: input.id,
        p_approve: input.approve,
        p_reason: input.reason ?? null,
      }),
    // The organizer learns of it in Telegram.
    onSuccess: kickTelegramNotifications,
    onSettled: invalidate,
  });
}

/* ---------------- Homes ---------------- */

/** «На проверке» also holds published homes edited since the last check. */
export type StaffHomesFilter = "pending" | "published" | "rejected" | "draft" | "all";

/** staff_homes(): the whole row of nomad_homes with its organizer. */
export type StaffHome = {
  id: string;
  organizer_id: string;
  slug: string;
  kind: HomeKind;
  title: string;
  title_en: string | null;
  title_ky: string | null;
  description: string;
  description_en: string | null;
  description_ky: string | null;
  region_id: string;
  region: string | null;
  place: string | null;
  address: string | null;
  whatsapp: string | null;
  photos: string[];
  max_guests: number;
  rooms: number;
  price_night: number;
  min_nights: number;
  amenities: string[];
  check_in_time: string;
  check_out_time: string;
  kids_ok: boolean;
  pets_ok: boolean;
  rules: string | null;
  season_months: number[];
  status: HomeStatus;
  reject_reason: string | null;
  edited_after_review: boolean;
  is_active: boolean;
  is_sample: boolean;
  submitted_at: string | null;
  reviewed_at: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  organizer_name: string | null;
  organizer_slug: string | null;
  account: string | null;
  reviewer: string | null;
  requests: number;
};

export function useStaffHomes(status: StaffHomesFilter) {
  return useQuery({
    queryKey: keys.homes(status),
    queryFn: () => rpc<StaffHome[]>("staff_homes", { p_status: status === "all" ? null : status }),
  });
}

export function useReviewHome() {
  const invalidate = useInvalidateHomes();
  return useMutation({
    mutationFn: (input: { id: string; approve: boolean; reason?: string; seen: string }) =>
      rpc<null>("staff_review_home", {
        p_id: input.id,
        p_approve: input.approve,
        p_reason: input.reason ?? null,
        // The host changed the home after it was opened: the database refuses.
        p_updated_at: input.seen,
      }),
    onSuccess: kickTelegramNotifications,
    onSettled: invalidate,
  });
}

/* ---------------- Guests' requests ---------------- */

/** staff_home_requests(): the host's view of a request, with the home and its organizer. */
export type StaffHomeRequest = {
  id: string;
  home_id: string;
  home_slug: string;
  home_title: string;
  organizer_name: string | null;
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
  name: string;
  phone: string;
  comment: string | null;
  lang: "ru" | "en" | "ky";
};

export function useStaffHomeRequests(status: HomeRequestStatus | "all") {
  return useQuery({
    queryKey: keys.requests(status),
    queryFn: () =>
      rpc<StaffHomeRequest[]>("staff_home_requests", {
        p_status: status === "all" ? null : status,
      }),
  });
}

/* ---------------- Reports on reviews ---------------- */

export type HomeReportStatus = "new" | "resolved" | "dismissed";

export type StaffHomeReviewReport = {
  id: string;
  reason: "insult" | "spam" | "off_topic" | "other";
  comment: string | null;
  status: HomeReportStatus;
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
  home: { id: string; slug: string; title: string };
};

export function useStaffHomeReviewReports(status: HomeReportStatus | "all") {
  return useQuery({
    queryKey: keys.reports(status),
    queryFn: () =>
      rpc<StaffHomeReviewReport[]>("staff_home_review_reports", {
        p_status: status === "all" ? null : status,
      }),
  });
}

export function useSetHomeReviewHidden() {
  const invalidate = useInvalidateHomes();
  return useMutation({
    mutationFn: (input: { id: string; hidden: boolean; comment?: string }) =>
      rpc<null>("staff_set_home_review_hidden", {
        p_id: input.id,
        p_hidden: input.hidden,
        p_comment: input.comment ?? null,
      }),
    onSettled: invalidate,
  });
}

export function useDismissHomeReviewReport() {
  const invalidate = useInvalidateHomes();
  return useMutation({
    mutationFn: (id: string) => rpc<null>("staff_dismiss_home_review_report", { p_id: id }),
    onSettled: invalidate,
  });
}
