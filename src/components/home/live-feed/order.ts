import { useState } from "react";

/** A row with fewer items is not shown (docs/living-home.md, «Живая лента»). */
export const FEED_ROW_MIN = 4;

/**
 * Keeps the order a moving row already has when its data is refetched: items
 * that are still there stay where they are, new ones join at the end (the
 * Marquee fades them in), gone ones leave. The row never jumps.
 */
export function useStableOrder<T>(items: readonly T[], getKey: (item: T) => string): T[] {
  const [state, setState] = useState(() => ({ items, order: items.map(getKey) }));
  let order = state.order;
  if (state.items !== items) {
    const present = new Set(items.map(getKey));
    const kept = state.order.filter((k) => present.has(k));
    const known = new Set(kept);
    order = [...kept, ...items.map(getKey).filter((k) => !known.has(k))];
    // New data: adjust during render (react.dev, «Storing information from previous renders»).
    setState({ items, order });
  }
  const byKey = new Map(items.map((item) => [getKey(item), item]));
  return order.flatMap((k) => byKey.get(k) ?? []);
}
