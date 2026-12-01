/**
 * The participants of a departure (docs/departures.md, «Участники выезда»):
 * who goes, their phones, how many people and, on the day, who came. The list
 * of a departure (organizer_departure_participants) or of a date without one
 * (organizer_date_participants: «Другая дата», an individual tour), the marks
 * «Пришёл» / «Не пришёл» (organizer_mark_attendance), the CSV file and the
 * copy kept in the browser for a trip without the network.
 * supabase/migrations/20261201190000_cc_departure_participants.sql
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { csvText } from "@/lib/csv";
import { rpc } from "@/lib/rpc";

export type Attendance = "present" | "no_show";

/** A group trip (docs/social.md): the friends' first names, no contacts. */
export type ParticipantGroup = {
  people: number;
  names: string[];
  without_account: number;
  supplement: boolean;
};

export type Participant = {
  id: string;
  status: "new" | "accepted" | "completed";
  contact_name: string;
  /** Empty for a deleted account (docs/account-deletion.md). */
  contact_phone: string;
  contact_email: string | null;
  participants_count: number;
  comment: string | null;
  language: string;
  created_at: string;
  group: ParticipantGroup | null;
  attendance: Attendance | null;
  marked_at: string | null;
};

export type ParticipantsList = {
  tour: {
    id: string;
    title: string;
    slug: string;
    status: string;
    format: string;
    start_point: string | null;
    max_participants: number | null;
  };
  /** null — a date without a departure. */
  departure: {
    id: string;
    starts_on: string;
    seats: number;
    taken: number;
    status: "open" | "closed" | "cancelled";
  } | null;
  /** yyyy-MM-dd */
  date: string;
  /** The day has come (Asia/Bishkek): marks are allowed. */
  can_mark: boolean;
  generated_at: string;
  /** Confirmed (accepted and completed), with their marks. */
  accepted: Participant[];
  /** New requests, waiting for an answer. */
  new: Participant[];
  /** People in the confirmed bookings: «едет N человек». */
  going: number;
  waiting: number;
  present: number;
  no_show: number;
};

/** The list as the page shows it: fresh, or the browser's copy without the network. */
export type ParticipantsView = {
  list: ParticipantsList;
  /** When the copy was saved; null — the list is fresh. */
  savedAt: string | null;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The page's key: a departure's id or a date (yyyy-MM-dd) without a departure. */
export const isDateKey = (key: string) => DATE_RE.test(key);

export const participantsKeys = {
  list: (uid: string | null, tourId: string, key: string) =>
    ["participants", uid, tourId, key] as const,
};

/* ---------------- the copy in the browser ---------------- */

const STORE_PREFIX = "tourricon:participants:";
/** Lists kept per browser; the oldest go first. */
const STORE_LIMIT = 10;

type Stored = { saved_at: string; list: ParticipantsList };

const storeKey = (uid: string, tourId: string, key: string) =>
  `${STORE_PREFIX}${uid}:${tourId}:${key}`;

function readStored(uid: string, tourId: string, key: string): Stored | null {
  try {
    const raw = window.localStorage.getItem(storeKey(uid, tourId, key));
    if (!raw) return null;
    const v = JSON.parse(raw) as Stored;
    return v && typeof v.saved_at === "string" && v.list ? v : null;
  } catch {
    return null;
  }
}

function writeStored(uid: string, tourId: string, key: string, list: ParticipantsList) {
  try {
    const ls = window.localStorage;
    ls.setItem(
      storeKey(uid, tourId, key),
      JSON.stringify({ saved_at: new Date().toISOString(), list } satisfies Stored),
    );
    // Only the last lists: phones of travellers do not pile up on a device.
    const kept: { k: string; at: string }[] = [];
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (!k?.startsWith(STORE_PREFIX)) continue;
      try {
        kept.push({ k, at: (JSON.parse(ls.getItem(k) ?? "{}") as Stored).saved_at ?? "" });
      } catch {
        kept.push({ k, at: "" });
      }
    }
    kept
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(STORE_LIMIT)
      .forEach(({ k }) => ls.removeItem(k));
  } catch {
    // Private mode or a full storage: the page works without the copy.
  }
}

/**
 * The database answered with its own error (a code in the hint: no list,
 * not the owner) — not the network. Only a network failure shows the copy.
 */
function isDbError(error: unknown) {
  return !!(error as { hint?: string } | null)?.hint;
}

/* ---------------- the list ---------------- */

/**
 * The participants of a departure (`key` — its id) or of a date without one
 * (`key` — yyyy-MM-dd). Every fresh answer is kept in the browser; without
 * the network the last copy is shown with the time it was saved.
 */
export function useParticipants(tourId: string, key: string, enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: participantsKeys.list(uid, tourId, key),
    enabled: enabled && !!uid,
    // Offline the query still runs (and falls back to the copy) instead of pausing.
    networkMode: "always",
    retry: (count, error) => !isDbError(error) && count < 1 && navigator.onLine !== false,
    queryFn: async (): Promise<ParticipantsView> => {
      try {
        const list = isDateKey(key)
          ? await rpc<ParticipantsList>("organizer_date_participants", {
              p_tour_id: tourId,
              p_date: key,
            })
          : await rpc<ParticipantsList>("organizer_departure_participants", {
              p_departure_id: key,
            });
        if (list.tour.id !== tourId) throw Object.assign(new Error("tour"), { hint: "tour" });
        writeStored(uid!, tourId, key, list);
        return { list, savedAt: null };
      } catch (error) {
        const stored = isDbError(error) ? null : readStored(uid!, tourId, key);
        if (stored) return { list: stored.list, savedAt: stored.saved_at };
        throw error;
      }
    },
  });
}

/** «Пришёл», «Не пришёл» or null — the mark taken back. */
export function useMarkAttendance(tourId: string, key: string) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { bookingId: string; status: Attendance | null }) =>
      rpc<{ booking_id: string; status: Attendance | null; marked_at: string | null }>(
        "organizer_mark_attendance",
        { p_booking_id: v.bookingId, p_status: v.status },
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: participantsKeys.list(uid, tourId, key) }),
  });
}

/* ---------------- calls, WhatsApp, CSV ---------------- */

/** tel: for «Позвонить»; null without a phone. */
export function telLink(phone: string) {
  const p = phone.replace(/[^\d+]/g, "");
  return p ? `tel:${p}` : null;
}

export const CSV_HEADER = [
  "№",
  "Статус",
  "Имя",
  "Человек",
  "Телефон",
  "Email",
  "Язык",
  "Поездка с друзьями",
  "Комментарий",
  "Отметка",
] as const;

const STATUS_RU: Record<Participant["status"], string> = {
  new: "Новая заявка",
  accepted: "Подтверждена",
  completed: "Тур состоялся",
};
const MARK_RU: Record<Attendance, string> = { present: "Пришёл", no_show: "Не пришёл" };

/** The friends of a group trip in one line: «Айгуль, Бек +1». */
export function groupNames(g: ParticipantGroup) {
  return g.names.join(", ") + (g.without_account > 0 ? ` +${g.without_account}` : "");
}

/** The list as CSV for Excel: the confirmed bookings, then the new ones. */
export function participantsCsv(list: ParticipantsList): string {
  const rows = [...list.accepted, ...list.new].map((p, i) => [
    i + 1,
    STATUS_RU[p.status],
    p.contact_name,
    p.participants_count,
    p.contact_phone,
    p.contact_email ?? "",
    p.language,
    p.group ? groupNames(p.group) : "",
    p.comment ?? "",
    p.attendance ? MARK_RU[p.attendance] : "",
  ]);
  return csvText([CSV_HEADER, ...rows]);
}

/** uchastniki-<slug>-2026-12-05.csv */
export const participantsFileName = (list: ParticipantsList) =>
  `uchastniki-${list.tour.slug}-${list.date}.csv`;
