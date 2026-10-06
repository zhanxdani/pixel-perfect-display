/**
 * English UI texts: the same keys as ru.ts (type Dict, src/i18n/index.ts).
 *
 * Translated so far: the public pages of the first English release (home,
 * catalog, header, footer, errors). Sections taken from ru are not
 * translated yet — the tour page, booking and sign-in come next; the
 * organizer cabinet and the admin panel stay Russian for now.
 */
import type { Dict } from "@/i18n";
import ru from "@/i18n/ru";

export const en: Dict = {
  ...ru,
  brand: {
    name: "Tourricon",
    tagline: "Tourricon — tours in Kyrgyzstan with local guides",
  },
  nav: {
    tours: "Tours",
    destinations: "Destinations",
    forOrganizers: "For tour operators",
    login: "Sign in",
    register: "Sign up",
    openMenu: "Open menu",
    closeMenu: "Close menu",
    cabinet: "My account",
    logout: "Sign out",
    userMenu: "User menu",
    adminPanel: "Admin panel",
    becomeOrganizer: "Become a tour operator",
    toOrganizerMode: "Tour operator mode",
    toTouristMode: "Traveller mode",
    modeTourist: "I travel",
    modeOrganizer: "I run tours",
    modeLabel: "Mode",
    nowOrganizer: "You are in tour operator mode",
    nowTourist: "You are in traveller mode",
    switchError: "Could not switch the mode",
    switchMode: "Switch",
    badgeTourist: "Traveller mode",
    badgeOrganizer: "Tour operator mode",
    needOrganizerProfile: "Fill in your tour operator profile first",
  },
  home: {
    title: "Tours in Kyrgyzstan",
    subtitle:
      "Find a tour from local guides and companies. Compare ratings and reviews, then send a request.",
    cta: "Browse tours",
    destinationsTitle: "Popular destinations",
    reviewsTitle: "What travellers say",
    toursCount: "{n} {word}",
    reviewAnonymous: "Traveller",
    moodsLabel: "Trip mood",
  },
  gallery: {
    showAll: "Show all photos",
    close: "Close",
    photo: "Photo {n}",
    similar: "Similar tours",
  },
  carousel: {
    seeAll: "See all",
    prev: "Previous",
    next: "Next",
  },
  common: {
    inDevelopment: "Coming soon",
    backHome: "Back to home",
    loading: "Loading…",
    loadError: "Could not load the data.",
    retry: "Try again",
    skipToContent: "Skip to content",
  },
  pages: {
    ...ru.pages,
    tours: {
      title: "Tours",
      description: "Tours in Kyrgyzstan with filters by region, season and length.",
    },
  },
  catalog: {
    title: "Tours in Kyrgyzstan",
    subtitle: "Tours from local guides and companies. You pay the tour operator directly.",
    search: "Search by tour or place",
    allRegions: "All regions",
    region: "Region",
    sort: "Sort by",
    sortNew: "Newest first",
    sortPriceAsc: "Price: low to high",
    sortPriceDesc: "Price: high to low",
    sortRating: "Highest rated",
    found: "Tours found: {count}",
    emptyTitle: "No tours yet",
    emptyText: "Tours from local operators will appear here soon.",
    emptyFiltered: "Nothing matches your search. Try changing the filters.",
    reset: "Clear filters",
    from: "{price} som",
    perPerson: "per person",
    individual: "Private",
    group: "Group",
    homeTitle: "New tours",
    homeAll: "All tours",
    promoted: "Recommended",
  },
  notFound: {
    title: "Looks like this route hasn't been mapped yet",
    text: "Page not found — the link may be out of date, or there is a typo in the address.",
    home: "Back to home",
    tours: "All tours",
    imageAlt: "Mountains of Kyrgyzstan",
  },
  footer: {
    forTourists: "For travellers",
    forOrganizers: "For tour operators",
    about: "About",
    terms: "Terms of use",
    privacy: "Privacy policy",
    copyright: "© 2026 Tourricon",
    links: {
      tours: "All tours",
      destinations: "Destinations",
      how: "How it works",
      publish: "List a tour",
      pricing: "Terms for operators",
      aboutUs: "About us",
      contacts: "Contacts",
    },
  },
};

export default en;
