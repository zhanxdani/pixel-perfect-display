import { useEffect, useState } from "react";
import { localePath, type SiteLang } from "@/i18n";
import type { HeroCategory } from "@/types/living";

/* The hero's categories (docs/living-home.md): the split and where a category leads. */

/** The live feed's «Пауза» (LiveFeedSection). */
export const FEED_PAUSED_KEY = "tourricon:live-feed-paused";
const SPLIT_FROM = 8;

/** The catalog filtered by the category, in the page's language. */
export const categoryCatalogHref = (lang: SiteLang, c: HeroCategory) =>
  `${localePath(lang, "/tours")}?${c.catalog_query}`;

/**
 * The rows stand still and scroll sideways, so fewer than SPLIT_FROM categories
 * are one row (a second row would only repeat them); from SPLIT_FROM on the
 * 1st, 3rd, 5th… go on top and the 2nd, 4th… below, so the most viewed stay
 * at the start of both rows.
 */
export function splitRows(categories: readonly HeroCategory[]) {
  if (categories.length < SPLIT_FROM) return { top: categories, bottom: [] };
  return {
    top: categories.filter((_, i) => i % 2 === 0),
    bottom: categories.filter((_, i) => i % 2 === 1),
  };
}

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
