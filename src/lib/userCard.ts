import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { rpc } from "@/lib/rpc";

/*
 * The risk card of a person (docs/moderators.md, «Карточка пользователя»):
 * everything the team needs to decide a disputed case, from one database
 * function, staff_user_card (supabase/migrations/20261201120000_cc_staff_user_card.sql).
 * Read-only; hints, never decisions. No message of any chat is in it.
 */

export type CountMap = Record<string, number>;

export type UserCardReport = {
  id: string;
  reason: string;
  comment: string | null;
  status: "new" | "resolved";
  created_at: string;
  resolved_at: string | null;
  reporter_name: string | null;
};

export type UserCardChatReport = UserCardReport & {
  kind: "booking" | "friend";
  context: string | null;
  resolution: string | null;
  note: string | null;
};

export type UserCardSignal = {
  id: string;
  kind: string;
  categories: string[];
  count: number;
  first_at: string;
  last_at: string;
  status: "new" | "resolved";
  resolution: string | null;
  note: string | null;
};

export type UserCardHistory = {
  id: string;
  action: string;
  created_at: string;
  old_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  by: string | null;
};

export type UserCard = {
  account: {
    id: string;
    name: string | null;
    username: string | null;
    avatar_url: string | null;
    email: string | null;
    email_confirmed: boolean;
    created_at: string;
    last_sign_in_at: string | null;
    status: string;
    is_admin: boolean;
    is_moderator: boolean;
    can_edit_tours: boolean;
    is_organizer: boolean;
    organizer_name: string | null;
    organizer_slug: string | null;
    telegram: boolean;
    contests_banned_until: string | null;
  };
  tourist: {
    requests: number;
    by_status: CountMap;
    cancelled_by_self: number;
    cancel_share: number | null;
    /** Null until booking_attendance (O1) exists. */
    no_shows: number | null;
  };
  organizer: {
    organizer_id: string;
    name: string;
    slug: string;
    tours: number;
    tours_by_status: CountMap;
    rejections: number;
    rejected_tours: number;
    requests_by_status: CountMap;
    response: {
      requests: number;
      answered: number;
      avg_minutes: number | null;
      median_minutes: number | null;
      waiting_over_day: number;
    };
    average_rating: number;
    total_reviews: number;
  } | null;
  safety: {
    reports_30d: number;
    chat_reports: {
      total: number;
      open: number;
      by_reason: CountMap;
      by_resolution: CountMap;
      recent: UserCardChatReport[];
    };
    profile_reports: {
      total: number;
      open: number;
      by_reason: CountMap;
      recent: UserCardReport[];
    };
    restriction: {
      muted_until: string | null;
      auto: boolean;
      warned_at: string | null;
      reason: string | null;
      updated_at: string;
    } | null;
    blocked_by: number;
    signals: UserCardSignal[];
    filter_hits_30d: CountMap;
  };
  history: UserCardHistory[];
  flags: {
    reports_30d: boolean;
    new_account: boolean;
    rejected_tours: boolean;
    cancels: boolean;
  };
};

/** The card of one person; nothing is asked while `userId` is null. */
export function useUserCard(userId: string | null) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: ["admin", uid, "user-card", userId],
    enabled: !!uid && !!userId,
    queryFn: () => rpc<UserCard>("staff_user_card", { p_user_id: userId as string }),
  });
}
