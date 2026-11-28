import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { dictionary, formatDate, type SiteLang } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { errorCode } from "@/lib/errors";
import { rpc } from "@/lib/rpc";
import { kickChatNotifications } from "@/lib/telegram";

/*
 * Reporting a chat and moderation (docs/chat-safety.md, шаг 2): a participant
 * reports a booking's chat or the messages with a friend; the database
 * attaches the last 50 messages; the team decides — no violation, a warning,
 * no writing for 7 or 30 days, a blocked account. Everything goes through
 * database functions (supabase/migrations/20261128000000_cc_chat_reports.sql).
 */

export type ChatReportKind = "booking" | "friend";
export const CHAT_REPORT_REASONS = [
  "fraud",
  "drugs",
  "harassment",
  "spam",
  "offensive",
  "other",
] as const;
export type ChatReportReason = (typeof CHAT_REPORT_REASONS)[number];

/** Whether reporting is open yet, and whether I may write. */
export type ChatSafetyState = {
  reports_from: string;
  reports_open: boolean;
  muted_until: string | null;
  muted_auto: boolean;
  warned_at: string | null;
};

/** My state's query: read again after a refusal (a pause may have started). */
export const chatSafetyKey = (uid: string | null) => ["chat-safety", uid] as const;

const keys = {
  state: chatSafetyKey,
  staff: (status: string) => ["chat-reports", "staff", status] as const,
};

/** My state; a database without step 2: null (no reporting, no limits). */
export function useChatSafety() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.state(uid),
    enabled: !!uid,
    staleTime: 60_000,
    queryFn: () => rpc<ChatSafetyState | null>("my_chat_safety").catch(() => null),
  });
}

export function useReportChat() {
  return useMutation({
    mutationFn: (v: {
      kind: ChatReportKind;
      ref: string;
      reason: ChatReportReason;
      comment: string | null;
    }) =>
      rpc<{ id: string }>("report_chat", {
        p_kind: v.kind,
        p_ref: v.ref,
        p_reason: v.reason,
        p_comment: v.comment,
      }),
    // «Жалоба на переписку» to the team waits in the queue: start the mailer.
    onSuccess: kickChatNotifications,
  });
}

/** The database's refusal of a report, in the page's language. */
export function chatReportErrorMessage(error: unknown, lang: SiteLang, from?: string): string {
  const t = dictionary(lang).chatSafety.report.errors;
  switch (errorCode(error)) {
    case "chat_reports_not_yet":
      return t.notYet.replace(
        "{date}",
        from
          ? formatDate(lang, new Date(from), {
              day: "numeric",
              month: "long",
              timeZone: "Asia/Bishkek",
            })
          : "",
      );
    case "chat_report_duplicate":
    case "duplicate":
      return t.duplicate;
    case "chat_report_empty":
      return t.empty;
    case "chat_report_limit":
      return t.limit;
    case "report_comment_required":
    case "comment_required":
      return t.commentRequired;
    case "chat_not_found":
      return t.notFound;
    default:
      return t.generic;
  }
}

/* ---------------- the team ---------------- */

export type StaffChatMessage = {
  from: "reporter" | "target";
  body: string;
  created_at: string;
  flags: string[];
};

export type StaffChatReport = {
  id: string;
  kind: ChatReportKind;
  booking_id: string | null;
  context: string | null;
  reason: ChatReportReason;
  comment: string | null;
  messages: StaffChatMessage[];
  status: "new" | "resolved";
  resolution: string | null;
  note: string | null;
  created_at: string;
  resolved_at: string | null;
  reporter: { id: string | null; name: string | null };
  target: { id: string | null; name: string | null; status: string | null; staff: boolean };
  reports: number;
  muted_until: string | null;
  muted_auto: boolean;
};

export type ChatReportAction = "dismiss" | "warn" | "mute_7" | "mute_30" | "block";

/** Open reports for the team; a database without step 2: none. */
export function useStaffChatReports(status: "new" | "resolved" = "new") {
  return useQuery({
    queryKey: keys.staff(status),
    refetchInterval: 60_000,
    queryFn: () =>
      rpc<StaffChatReport[]>("staff_chat_reports", { p_status: status }).then(
        (x) => x ?? [],
        () => [],
      ),
  });
}

export function useResolveChatReport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; action: ChatReportAction; note: string | null }) =>
      rpc<null>("staff_resolve_chat_report", { p_id: v.id, p_action: v.action, p_note: v.note }),
    // The warning or the ban is told in Telegram.
    onSuccess: kickChatNotifications,
    onSettled: () => void qc.invalidateQueries({ queryKey: ["chat-reports"] }),
  });
}

/* ---------------- the automatic filter (шаг 3) ---------------- */

export type ChatSignalKind = "banned" | "suspicious" | "mass" | "blocked_often";

/** What the filter noticed about a person — never the text of a message. */
export type StaffChatSignal = {
  id: string;
  kind: ChatSignalKind;
  categories: string[];
  count: number;
  first_at: string;
  last_at: string;
  status: "new" | "resolved";
  resolution: string | null;
  note: string | null;
  user: { id: string; name: string | null; status: string | null; staff: boolean | null };
  muted_until: string | null;
  muted_auto: boolean;
};

/** The filter's categories, as the team's pages name them (Russian only). */
export const CHAT_FILTER_CATEGORIES: Record<string, string> = {
  drugs: "наркотики",
  sex: "интим-услуги",
  weapons: "оружие",
  fraud: "мошенничество",
  other: "другое",
};

export type ChatFilterMode = "block" | "signal";
export type ChatFilterCategory = "drugs" | "sex" | "weapons" | "fraud" | "other";
export type ChatFilterTerm = {
  id: string;
  term: string;
  mode: ChatFilterMode;
  category: ChatFilterCategory;
  active: boolean;
  note: string | null;
  updated_at: string;
};

export function useStaffChatSignals(status: "new" | "resolved" = "new") {
  return useQuery({
    queryKey: ["chat-reports", "signals", status],
    refetchInterval: 60_000,
    queryFn: () =>
      rpc<StaffChatSignal[]>("staff_chat_signals", { p_status: status }).then(
        (x) => x ?? [],
        () => [],
      ),
  });
}

export function useResolveChatSignal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; action: ChatReportAction; note: string | null }) =>
      rpc<null>("staff_resolve_chat_signal", { p_id: v.id, p_action: v.action, p_note: v.note }),
    onSuccess: kickChatNotifications,
    onSettled: () => void qc.invalidateQueries({ queryKey: ["chat-reports"] }),
  });
}

const termsKey = ["chat-reports", "terms"] as const;

export function useChatFilterTerms() {
  return useQuery({
    queryKey: termsKey,
    queryFn: () => rpc<ChatFilterTerm[]>("staff_chat_filter_terms").then((x) => x ?? []),
  });
}

export function useSaveChatFilterTerm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: {
      id: string | null;
      term: string;
      mode: ChatFilterMode;
      category: ChatFilterCategory;
      active: boolean;
      note: string | null;
    }) =>
      rpc<string>("staff_save_chat_filter_term", {
        p_id: v.id,
        p_term: v.term,
        p_mode: v.mode,
        p_category: v.category,
        p_active: v.active,
        p_note: v.note,
      }),
    onSettled: () => void qc.invalidateQueries({ queryKey: termsKey }),
  });
}

export function useDeleteChatFilterTerm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => rpc<null>("staff_delete_chat_filter_term", { p_id: id }),
    onSettled: () => void qc.invalidateQueries({ queryKey: termsKey }),
  });
}
