import type { SiteLang } from "@/i18n";

/*
 * The traveller's cabinet in every site language (docs/i18n.md): /account/…
 * in Russian, /en/account/… in English, /ky/account/… in Kyrgyz. The tour
 * operator's cabinet is Russian only.
 */

const PATHS = {
  ru: {
    home: "/account",
    bookings: "/account/bookings",
    completed: "/account/completed",
    reviews: "/account/reviews",
    contests: "/account/contests",
    esim: "/account/esim",
    xp: "/account/xp",
    profile: "/account/profile",
    complete: "/account/complete",
    friends: "/account/friends",
    notifications: "/account/notifications",
    messages: "/account/messages",
    settings: "/account/settings",
    xpClaims: "/account/xp/claims",
    xpClaim: "/account/xp/claim",
  },
  en: {
    home: "/en/account",
    bookings: "/en/account/bookings",
    completed: "/en/account/completed",
    reviews: "/en/account/reviews",
    contests: "/en/account/contests",
    esim: "/en/account/esim",
    xp: "/en/account/xp",
    profile: "/en/account/profile",
    complete: "/en/account/complete",
    friends: "/en/account/friends",
    notifications: "/en/account/notifications",
    messages: "/en/account/messages",
    settings: "/en/account/settings",
    xpClaims: "/en/account/xp/claims",
    xpClaim: "/en/account/xp/claim",
  },
  ky: {
    home: "/ky/account",
    bookings: "/ky/account/bookings",
    completed: "/ky/account/completed",
    reviews: "/ky/account/reviews",
    contests: "/ky/account/contests",
    esim: "/ky/account/esim",
    xp: "/ky/account/xp",
    profile: "/ky/account/profile",
    complete: "/ky/account/complete",
    friends: "/ky/account/friends",
    notifications: "/ky/account/notifications",
    messages: "/ky/account/messages",
    settings: "/ky/account/settings",
    xpClaims: "/ky/account/xp/claims",
    xpClaim: "/ky/account/xp/claim",
  },
} as const;

export type AccountSection = keyof (typeof PATHS)["ru"];

/** A page of the traveller's cabinet in the page's language. */
export const accountPath = <S extends AccountSection>(lang: SiteLang, section: S) =>
  PATHS[lang][section];
