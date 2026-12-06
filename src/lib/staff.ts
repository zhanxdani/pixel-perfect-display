import type { Profile } from "@/lib/auth";

/*
 * Who is staff (docs/moderators.md): admins (profiles.is_admin) and
 * moderators (profiles.is_moderator). The admin panel's sections and their
 * access level live here once; the nav, the route guard and the header all
 * read this list. The database enforces the same matrix — the frontend only
 * hides what it would refuse anyway.
 */

export type StaffLevel = "moderator" | "admin";

export const isAdminProfile = (profile: Profile | null | undefined): boolean => !!profile?.is_admin;

/** An admin or a moderator: may open the panel. */
export const isStaff = (profile: Profile | null | undefined): boolean =>
  !!profile && (profile.is_admin || profile.is_moderator);

/** The level a profile has: admins pass every check, moderators the «moderator» ones. */
export const staffLevel = (profile: Profile | null | undefined): StaffLevel | null =>
  profile?.is_admin ? "admin" : profile?.is_moderator ? "moderator" : null;

export const hasLevel = (profile: Profile | null | undefined, need: StaffLevel): boolean =>
  need === "admin" ? isAdminProfile(profile) : isStaff(profile);

export type AdminSection = {
  to: string;
  /** The key of the label in ru.admin.nav. */
  key:
    | "overview"
    | "moderation"
    | "users"
    | "chat"
    | "tours"
    | "bookings"
    | "funnel"
    | "health"
    | "reviews"
    | "references"
    | "featured"
    | "world"
    | "contests"
    | "home"
    | "hero"
    | "share"
    | "partners"
    | "partnerRequests"
    | "shop"
    | "about"
    | "tutorials"
    | "esim"
    | "whatsapp"
    | "trash"
    | "log"
    | "xpClaims"
    | "xp"
    | "xpLedger";
  access: StaffLevel;
  exact: boolean;
  /** In the nav only for this level: the admin reaches the XP ledger from «Опыт». */
  navFor?: StaffLevel;
};

/** The panel's sections in nav order with who may open them. */
export const ADMIN_SECTIONS: readonly AdminSection[] = [
  { to: "/admin", key: "overview", access: "moderator", exact: true },
  // Queues, workers, pg_cron, the error log, the alerts (docs/health.md).
  { to: "/admin/health", key: "health", access: "admin", exact: false },
  { to: "/admin/moderation", key: "moderation", access: "moderator", exact: false },
  { to: "/admin/users", key: "users", access: "moderator", exact: false },
  // Chats with the team (docs/team-chat.md), reports about chats, the filter's signals, its word list (docs/chat-safety.md).
  { to: "/admin/chat", key: "chat", access: "moderator", exact: false },
  // Experience (docs/xp.md, «Персонал»): the summary and the settings are the
  // admin's; the ledger, manual awards and closed access — moderators' too.
  { to: "/admin/xp", key: "xp", access: "admin", exact: false },
  {
    to: "/admin/xp/ledger",
    key: "xpLedger",
    access: "moderator",
    exact: false,
    navFor: "moderator",
  },
  { to: "/admin/tours", key: "tours", access: "moderator", exact: false },
  { to: "/admin/featured", key: "featured", access: "moderator", exact: false },
  { to: "/admin/world", key: "world", access: "moderator", exact: false },
  { to: "/admin/bookings", key: "bookings", access: "admin", exact: false },
  // Views → bookings → confirmations → trips (docs/funnel.md).
  { to: "/admin/funnel", key: "funnel", access: "admin", exact: false },
  { to: "/admin/reviews", key: "reviews", access: "moderator", exact: false },
  { to: "/admin/references", key: "references", access: "admin", exact: false },
  { to: "/admin/contests", key: "contests", access: "moderator", exact: false },
  // Hike claims for experience (docs/xp-claims.md): shown while the flag
  // xp_claims is on or claims still wait (src/routes/admin.tsx).
  { to: "/admin/xp/claims", key: "xpClaims", access: "moderator", exact: false },
  { to: "/admin/home", key: "home", access: "admin", exact: false },
  { to: "/admin/hero", key: "hero", access: "admin", exact: false },
  // The link preview of tourricon.com in messengers (docs/share-preview.md).
  { to: "/admin/share", key: "share", access: "admin", exact: false },
  { to: "/admin/partners", key: "partners", access: "admin", exact: false },
  // Requests from /partnership (docs/partners.md, «Стать партнёром»): moderators too.
  { to: "/admin/partner-requests", key: "partnerRequests", access: "moderator", exact: false },
  // «Всё для туристов» (docs/shop.md): requests, sellers' applications, the
  // moderation of things, shops. Administrators and moderators alike.
  { to: "/admin/shop", key: "shop", access: "moderator", exact: false },
  { to: "/admin/about", key: "about", access: "admin", exact: false },
  { to: "/admin/tutorials", key: "tutorials", access: "admin", exact: false },
  { to: "/admin/esim", key: "esim", access: "admin", exact: false },
  { to: "/admin/whatsapp", key: "whatsapp", access: "admin", exact: false },
  // Deleted tours and shop items, 14 days before they are wiped out (docs/trash.md).
  { to: "/admin/trash", key: "trash", access: "moderator", exact: false },
  { to: "/admin/log", key: "log", access: "admin", exact: false },
];

/** Pages inside a «moderator» section that stay with the admin: contest settings. */
const ADMIN_ONLY_PAGES = [/^\/admin\/contests\/new\/?$/, /^\/admin\/contests\/[^/]+\/edit\/?$/];

/** The level a path under /admin needs; unknown paths need the admin. */
export function sectionAccess(pathname: string): StaffLevel {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (ADMIN_ONLY_PAGES.some((re) => re.test(path))) return "admin";
  const section = ADMIN_SECTIONS.filter(
    (s) => path === s.to || (!s.exact && path.startsWith(`${s.to}/`)),
  ).sort((a, b) => b.to.length - a.to.length)[0];
  return section?.access ?? "admin";
}

export const canOpen = (profile: Profile | null | undefined, pathname: string): boolean =>
  hasLevel(profile, sectionAccess(pathname));

/** The sections a profile sees in the nav. */
export const visibleSections = (profile: Profile | null | undefined): AdminSection[] =>
  ADMIN_SECTIONS.filter(
    (s) => hasLevel(profile, s.access) && (!s.navFor || staffLevel(profile) === s.navFor),
  );

/** Where a moderator lands when a page is not theirs. */
export const MODERATOR_HOME = "/admin/moderation" as const;
