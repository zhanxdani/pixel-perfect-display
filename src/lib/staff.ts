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

/**
 * The panel's groups (docs/admin-redesign/README.md, «Новая структура»): the
 * owner's tasks. The start page «Пульт» shows one tile per group; inside a
 * group its sections are the tabs under the bar.
 */
export type AdminGroupId =
  "today" | "moderation" | "catalog" | "demand" | "people" | "shop" | "content" | "system";

export const ADMIN_GROUPS: readonly AdminGroupId[] = [
  "today",
  "moderation",
  "catalog",
  "demand",
  "people",
  "shop",
  "content",
  "system",
];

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
    | "homes"
    | "about"
    | "tutorials"
    | "hikeGuides"
    | "esim"
    | "whatsapp"
    | "trash"
    | "log"
    | "xpClaims"
    | "xp"
    | "xpLedger"
    | "xpSeasons"
    | "xpSettings"
    | "switches";
  access: StaffLevel;
  exact: boolean;
  group: AdminGroupId;
};

/** The panel's sections, group by group, with who may open them. */
export const ADMIN_SECTIONS: readonly AdminSection[] = [
  // «Пульт»: the tiles of the groups and what waits for a decision.
  { to: "/admin", key: "overview", access: "moderator", exact: true, group: "today" },

  // The queues a moderator clears.
  {
    to: "/admin/moderation",
    key: "moderation",
    access: "moderator",
    exact: false,
    group: "moderation",
  },
  { to: "/admin/reviews", key: "reviews", access: "moderator", exact: false, group: "moderation" },
  {
    to: "/admin/contests",
    key: "contests",
    access: "moderator",
    exact: false,
    group: "moderation",
  },
  // Hike claims for experience (docs/xp-claims.md): shown while the flag
  // xp_claims is on or claims still wait (src/routes/admin.tsx).
  {
    to: "/admin/xp/claims",
    key: "xpClaims",
    access: "moderator",
    exact: false,
    group: "moderation",
  },
  // Deleted tours and shop items, 14 days before they are wiped out (docs/trash.md).
  { to: "/admin/trash", key: "trash", access: "moderator", exact: false, group: "moderation" },

  // What travellers see in the catalog.
  { to: "/admin/tours", key: "tours", access: "moderator", exact: false, group: "catalog" },
  { to: "/admin/featured", key: "featured", access: "moderator", exact: false, group: "catalog" },
  { to: "/admin/world", key: "world", access: "moderator", exact: false, group: "catalog" },
  { to: "/admin/references", key: "references", access: "admin", exact: false, group: "catalog" },

  // Demand and conversations.
  { to: "/admin/bookings", key: "bookings", access: "admin", exact: false, group: "demand" },
  // Chats with the team (docs/team-chat.md), reports about chats, the filter's signals, its word list (docs/chat-safety.md).
  { to: "/admin/chat", key: "chat", access: "moderator", exact: false, group: "demand" },
  // Views → bookings → confirmations → trips (docs/funnel.md).
  { to: "/admin/funnel", key: "funnel", access: "admin", exact: false, group: "demand" },

  // Accounts and what they earn: experience, leagues, the battle (docs/xp.md, «Персонал»):
  // the summary, the settings and the seasons are the admin's; the ledger — moderators' too.
  { to: "/admin/users", key: "users", access: "moderator", exact: false, group: "people" },
  { to: "/admin/xp", key: "xp", access: "admin", exact: true, group: "people" },
  { to: "/admin/xp/ledger", key: "xpLedger", access: "moderator", exact: false, group: "people" },
  { to: "/admin/xp/seasons", key: "xpSeasons", access: "admin", exact: false, group: "people" },
  { to: "/admin/xp/settings", key: "xpSettings", access: "admin", exact: false, group: "people" },

  // Sales outside tours.
  // «Всё для туристов» (docs/shop.md): requests, sellers' applications, the
  // moderation of things, shops. Administrators and moderators alike.
  { to: "/admin/shop", key: "shop", access: "moderator", exact: false, group: "shop" },
  // «Дом кочевника» (docs/nomad-homes.md, «Модерация»): hosts' applications, homes,
  // guests' requests, reports. Shown while the flag nomad_homes is not off or
  // something waits (src/components/admin/AdminNav.tsx).
  { to: "/admin/homes", key: "homes", access: "moderator", exact: false, group: "shop" },
  { to: "/admin/esim", key: "esim", access: "admin", exact: false, group: "shop" },
  // Requests from /partnership (docs/partners.md, «Стать партнёром»): moderators too.
  {
    to: "/admin/partner-requests",
    key: "partnerRequests",
    access: "moderator",
    exact: false,
    group: "shop",
  },
  { to: "/admin/partners", key: "partners", access: "admin", exact: false, group: "shop" },

  // The site's content, the admin's alone.
  { to: "/admin/home", key: "home", access: "admin", exact: false, group: "content" },
  { to: "/admin/hero", key: "hero", access: "admin", exact: false, group: "content" },
  // The link preview of tourricon.com in messengers (docs/share-preview.md).
  { to: "/admin/share", key: "share", access: "admin", exact: false, group: "content" },
  { to: "/admin/about", key: "about", access: "admin", exact: false, group: "content" },
  { to: "/admin/tutorials", key: "tutorials", access: "admin", exact: false, group: "content" },
  // The articles of the app's «В походе» tab (docs/hike-guides.md).
  { to: "/admin/hike-guides", key: "hikeGuides", access: "admin", exact: false, group: "content" },

  // Queues, workers, pg_cron, the error log, the alerts (docs/health.md).
  { to: "/admin/health", key: "health", access: "admin", exact: false, group: "system" },
  // The site's switches and the rollout of new functions (docs/flags.md).
  { to: "/admin/switches", key: "switches", access: "admin", exact: false, group: "system" },
  { to: "/admin/log", key: "log", access: "admin", exact: false, group: "system" },
  { to: "/admin/whatsapp", key: "whatsapp", access: "admin", exact: false, group: "system" },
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
  ADMIN_SECTIONS.filter((s) => hasLevel(profile, s.access));

/** The section a path belongs to (the longest match), among the given ones. */
export function currentSection<S extends AdminSection>(
  sections: readonly S[],
  pathname: string,
): S | undefined {
  const path = pathname.replace(/\/+$/, "") || "/";
  return sections
    .filter((s) => path === s.to || (!s.exact && path.startsWith(`${s.to}/`)))
    .sort((a, b) => b.to.length - a.to.length)[0];
}

/** Where a moderator lands when a page is not theirs. */
export const MODERATOR_HOME = "/admin/moderation" as const;
