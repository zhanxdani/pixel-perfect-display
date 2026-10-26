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
    profile: "/account/profile",
  },
  en: {
    home: "/en/account",
    bookings: "/en/account/bookings",
    completed: "/en/account/completed",
    reviews: "/en/account/reviews",
    contests: "/en/account/contests",
    profile: "/en/account/profile",
  },
  ky: {
    home: "/ky/account",
    bookings: "/ky/account/bookings",
    completed: "/ky/account/completed",
    reviews: "/ky/account/reviews",
    contests: "/ky/account/contests",
    profile: "/ky/account/profile",
  },
} as const;

export type AccountSection = keyof (typeof PATHS)["ru"];

/** A page of the traveller's cabinet in the page's language. */
export const accountPath = <S extends AccountSection>(lang: SiteLang, section: S) =>
  PATHS[lang][section];
