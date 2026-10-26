import { useEffect, useState } from "react";
import { localePath, type SiteLang } from "@/i18n";
import type { HeroCategory } from "@/types/living";

/* The hero's categories (docs/living-home.md): the split, the pause and where a category leads. */

const ROWS_PAUSED_KEY = "tourricon:hero-rows-paused";
/** The live feed's «Пауза» (LiveFeedSection). */
export const FEED_PAUSED_KEY = "tourricon:live-feed-paused";
const SPLIT_FROM = 8;

/** The catalog filtered by the category, in the page's language. */
export const categoryCatalogHref = (lang: SiteLang, c: HeroCategory) =>
  `${localePath(lang, "/tours")}?${c.catalog_query}`;

export function splitRows(categories: readonly HeroCategory[]) {
  if (categories.length < SPLIT_FROM) {
    return { top: categories, bottom: [...categories].reverse(), repeated: true };
  }
  return {
    top: categories.filter((_, i) => i % 2 === 0),
    bottom: categories.filter((_, i) => i % 2 === 1),
    repeated: false,
  };
}

/** «Пауза» of the rows, kept for the session (sessionStorage can be off). */
export function useRowsPaused(key = ROWS_PAUSED_KEY) {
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
