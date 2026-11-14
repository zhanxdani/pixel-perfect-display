import { useEffect, useState } from "react";
import { localePath, type SiteLang } from "@/i18n";
import type { HeroCategory } from "@/types/living";

/* The hero's categories (docs/living-home.md): where a category leads; the live feed's pause. */

/** The live feed's «Пауза» (LiveFeedSection). */
export const FEED_PAUSED_KEY = "tourricon:live-feed-paused";

/** The catalog filtered by the category, in the page's language. */
export const categoryCatalogHref = (lang: SiteLang, c: HeroCategory) =>
  `${localePath(lang, "/tours")}?${c.catalog_query}`;

/** A «Пауза» kept for the session under `key` (sessionStorage can be off): the live feed's rows. */
export function useRowsPaused(key: string) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    try {
      setPaused(sessionStorage.getItem(key) === "1");
    } catch {
      // storage is off: the rows move
    }
  }, [key]);
  const set = (value: boolean) => {
    setPaused(value);
    try {
      if (value) sessionStorage.setItem(key, "1");
      else sessionStorage.removeItem(key);
    } catch {
      // storage is off: the choice lasts until the page is left
    }
  };
  return [paused, set] as const;
}
