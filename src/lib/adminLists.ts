/**
 * What the admin panel's addresses may say (?status=, ?role=, ?source=). A
 * route checks its address in the bundle every visitor loads, so these lists
 * are apart from src/lib/admin.ts, which brings the panel's texts.
 */
import type { TourStatus } from "@/lib/organizer";
import type { UserRole } from "@/lib/auth";

export type UserStatus = "active" | "blocked";

/** A tour status, or "deleted" for soft-deleted tours. */
export type AdminTourStatus = TourStatus | "deleted";

export const USER_ROLES: UserRole[] = ["tourist", "organizer", "admin"];
/** The «Тип» filter of /admin/users: the derived roles plus the moderator flag. */
export type UserFilterRole = UserRole | "moderator";
export const USER_FILTER_ROLES: UserFilterRole[] = [...USER_ROLES, "moderator"];
export const USER_STATUSES: UserStatus[] = ["active", "blocked"];
export const ADMIN_TOUR_STATUSES: AdminTourStatus[] = [
  "pending_review",
  "published",
  "hidden",
  "rejected",
  "draft",
  "deleted",
];

export const UNANSWERED_HOURS = [24, 48] as const;
export type UnansweredHours = (typeof UNANSWERED_HOURS)[number];

export const XP_SOURCES = [
  "booking",
  "review",
  "contest_entry",
  "contest_result",
  "claim",
  "manual",
  "achievement",
  "invite",
  "group_trip",
  "backfill",
  "game",
] as const;
export type XpSource = (typeof XP_SOURCES)[number];
