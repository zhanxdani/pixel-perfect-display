/**
 * The language of the tour operator's own pages (docs/i18n.md, «Кабинет
 * организатора на трёх языках»): the tour editor (the wizard, its steps, the
 * ram's tips, the preview), the profile and the first «Расскажите о себе».
 * The rest of the cabinet and the admin panel stay Russian.
 *
 * These pages have no language prefix: /organizer/tours/new is one address.
 * The language is the one the person reads the site in — the remembered
 * language (cookie, src/i18n/index.ts) — and the globe in the header changes
 * it right on the page. Cabinet pages are drawn in the browser only (they
 * need a signed-in person), so the server always renders Russian and nothing
 * differs on hydration.
 */
import { useRouterState } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import {
  langFromCookie,
  loadDictionary,
  rememberLang,
  useDictionary,
  type Dict,
  type SiteLang,
} from "@/i18n";

/** Cabinet pages that speak the person's language. */
const CABINET_LANG_PAGES = [
  /^\/organizer\/tours\/new\/?$/,
  /^\/organizer\/tours\/[^/]+\/edit\/?$/,
  /^\/organizer\/profile\/?$/,
  /^\/organizer\/onboarding\/?$/,
];
export const hasCabinetLang = (path: string) => CABINET_LANG_PAGES.some((re) => re.test(path));

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function remembered(): SiteLang {
  try {
    return langFromCookie(document.cookie) ?? "ru";
  } catch {
    return "ru";
  }
}

/** Switches the cabinet pages to a language without leaving the page, and remembers it. */
export function setCabinetLang(lang: SiteLang) {
  rememberLang(lang);
  // The page changes when the texts are here; without them it stays as it is.
  void loadDictionary(lang).then(
    () => {
      for (const listener of listeners) listener();
    },
    () => undefined,
  );
}

/** The language of the open page: the remembered one on the cabinet's translated pages, Russian elsewhere. */
export function useCabinetLang(): SiteLang {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const lang = useSyncExternalStore(subscribe, remembered, () => "ru" as SiteLang);
  return hasCabinetLang(path) ? lang : "ru";
}

/**
 * The language the person reads the site in (the remembered one) on any
 * cabinet page, the Russian ones too: the starter reply templates speak it
 * (docs/booking-chat.md, «Шаблоны ответов»). Russian on the server.
 */
export function useRememberedLang(): SiteLang {
  return useSyncExternalStore(subscribe, remembered, () => "ru" as SiteLang);
}

/** The UI texts of the cabinet page (useT() for pages without a language prefix). */
export function useCabinetT(): Dict {
  return useDictionary(useCabinetLang());
}
