import { useEffect, useState } from "react";
import type { HeroCategory } from "@/types/living";

/* The hero's category rows (docs/living-home.md): the split and the pause. */

const ROWS_PAUSED_KEY = "tourricon:hero-rows-paused";
const SPLIT_FROM = 8;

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
export function useRowsPaused() {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    try {
      setPaused(sessionStorage.getItem(ROWS_PAUSED_KEY) === "1");
    } catch {
      // storage is off: the rows move
    }
  }, []);
  const set = (value: boolean) => {
    setPaused(value);
    try {
      if (value) sessionStorage.setItem(ROWS_PAUSED_KEY, "1");
      else sessionStorage.removeItem(ROWS_PAUSED_KEY);
    } catch {
      // storage is off: the choice lasts until the page is left
    }
  };
  return [paused, set] as const;
}
