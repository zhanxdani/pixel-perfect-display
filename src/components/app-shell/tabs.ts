import {
  Home,
  Inbox,
  LayoutDashboard,
  Map as MapIcon,
  Search,
  Star,
  Ticket,
  Trophy,
  type LucideIcon,
} from "lucide-react";
import { hasTranslatedPage, localePath, type SiteLang } from "@/i18n";
import type { ActiveMode } from "@/lib/auth";
import type { FileRouteTypes } from "@/routeTree.gen";

/*
 * The bottom tab bar (docs/app-shell.md): one component, the mode decides the
 * set. Positions are fixed; «Профиль» is always last.
 */

export type TabId =
  | "home"
  | "explore"
  | "trips"
  | "contests"
  | "overview"
  | "tours"
  | "requests"
  | "reviews"
  | "profile";

export type TabDef = {
  id: TabId;
  /** The tab's page, without the language prefix. */
  path: string;
  /** Other sections that belong to the tab. */
  also?: readonly string[];
  /** null — the user's avatar. */
  icon: LucideIcon | null;
  /**
   * «Поездки»: bookings changed since the last visit and group trip
   * invitations; «Заявки»: new bookings; «Профиль»: friend requests
   * (docs/social.md).
   */
  badge?: "trips" | "requests" | "friends";
};

export const TABS: Record<ActiveMode, readonly TabDef[]> = {
  tourist: [
    { id: "home", path: "/", icon: Home },
    { id: "explore", path: "/tours", also: ["/organizers"], icon: Search },
    { id: "trips", path: "/account/bookings", icon: Ticket, badge: "trips" },
    { id: "contests", path: "/contests", icon: Trophy },
    // «Мой магазин» (docs/shop.md) and «Отельный бизнес» (docs/hotels-plan.md)
    // are reached from the profile.
    {
      id: "profile",
      path: "/account",
      also: ["/shop-cabinet", "/hotel-cabinet"],
      icon: null,
      badge: "friends",
    },
  ],
  organizer: [
    { id: "overview", path: "/organizer", icon: LayoutDashboard },
    { id: "tours", path: "/organizer/tours", icon: MapIcon },
    { id: "requests", path: "/organizer/bookings", icon: Inbox, badge: "requests" },
    { id: "reviews", path: "/organizer/reviews", icon: Star },
    // «Профиль» is one page in both modes: the account's two sides (ProfileHub,
    // docs/app-shell.md); the operator's form and plan open from it.
    {
      id: "profile",
      path: "/account",
      also: ["/organizer/profile", "/organizer/plan", "/shop-cabinet", "/hotel-cabinet"],
      icon: null,
    },
  ],
};

/** The first tab of a mode: where switching the mode lands. */
export const firstTabPath = (mode: ActiveMode) => TABS[mode][0]!.path;

/** `path` is `prefix` or a page inside it ("/" matches only the home page). */
function within(path: string, prefix: string) {
  return path === prefix || (prefix !== "/" && path.startsWith(`${prefix}/`));
}

/** The active tab: the longest matching prefix; -1 when no tab matches. */
export function activeTabIndex(tabs: readonly TabDef[], path: string): number {
  let best = -1;
  let bestLength = -1;
  tabs.forEach((tab, i) => {
    for (const prefix of [tab.path, ...(tab.also ?? [])]) {
      if (within(path, prefix) && prefix.length > bestLength) {
        best = i;
        bestLength = prefix.length;
      }
    }
  });
  return best;
}

/** The pages of both modes' tabs: the header shows the logo there, a back arrow elsewhere. */
export function isTabRoot(path: string) {
  const clean = path.length > 1 ? path.replace(/\/+$/, "") : path;
  return TABS.tourist.some((t) => t.path === clean) || TABS.organizer.some((t) => t.path === clean);
}

/** Pages without the bar: sign-in, onboarding, the tour wizard, the admin panel. */
const NO_TAB_BAR = [
  /^\/(login|register|forgot-password|reset-password)\/?$/,
  /^\/organizer\/onboarding\/?$/,
  /^\/organizer\/tours\/new\/?$/,
  /^\/organizer\/tours\/[^/]+\/edit\/?$/,
  /^\/admin(\/|$)/,
];

/** Whether the page (path without the language prefix) has the tab bar. */
export const pageHasTabBar = (path: string) => !NO_TAB_BAR.some((re) => re.test(path));

type To = FileRouteTypes["to"];

/** The tab's link in the page's language: /en/… or /ky/… when the page is translated. */
export function tabTo(lang: SiteLang, path: string): To {
  return (hasTranslatedPage(path) ? localePath(lang, path) : path) as To;
}
