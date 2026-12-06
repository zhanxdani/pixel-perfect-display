/*
 * «Турист отметил тур состоявшимся» for the organizer (docs/xp.md, «Отметка
 * туриста»): the traveller's marks on the requests of the organizer's tours
 * and «Оспорить» — a disputed mark gives the traveller no experience
 * (supabase/migrations/20261207100000_cc_xp_auto.sql).
 *
 * The read is soft: before the owner applies the migration the function is
 * missing, and the cabinet shows no marks.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { isMissingFunction, rpc } from "@/lib/rpc";

/** organizer_xp_marks(): one traveller's mark on a request. */
export type OrganizerXpMark = {
  booking_id: string;
  marked_at: string;
  /** Until this moment the organizer can dispute the mark. */
  award_after: string;
  disputed_at: string | null;
  can_dispute: boolean;
};

export const xpMarkKeys = {
  all: (uid: string | null) => ["xp-marks", uid] as const,
};

/** The traveller's marks on the requests of my tours, by request. */
export function useOrganizerXpMarks(enabled: boolean) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: xpMarkKeys.all(uid),
    enabled: enabled && !!uid,
    staleTime: 60_000,
    queryFn: async () => {
      try {
        const rows = await rpc<OrganizerXpMark[]>("organizer_xp_marks", {});
        return new Map((rows ?? []).map((r) => [r.booking_id, r]));
      } catch (e) {
        if (isMissingFunction(e)) return new Map<string, OrganizerXpMark>();
        throw e;
      }
    },
  });
}

/** «Оспорить»: the traveller gets no experience for this mark. */
export function useDisputeXpMark() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useMutation({
    mutationFn: (v: { bookingId: string; note: string | null }) =>
      rpc<void>("organizer_xp_dispute", { p_booking_id: v.bookingId, p_note: v.note }),
    onSettled: () => qc.invalidateQueries({ queryKey: xpMarkKeys.all(uid) }),
  });
}

/** The codes organizer_xp_dispute() answers with (the text before «:»). */
export type XpDisputeError =
  | "xp_dispute_too_late"
  | "xp_dispute_already"
  | "xp_dispute_not_allowed"
  | "xp_dispute_note_too_long"
  | "booking_not_found";

export function xpDisputeErrorCode(error: unknown): XpDisputeError | null {
  const message = String((error as { message?: unknown } | null)?.message ?? "");
  const code = message.split(":")[0]?.trim();
  switch (code) {
    case "xp_dispute_too_late":
    case "xp_dispute_already":
    case "xp_dispute_not_allowed":
    case "xp_dispute_note_too_long":
    case "booking_not_found":
      return code;
    default:
      return null;
  }
}
