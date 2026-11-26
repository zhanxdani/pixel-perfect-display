import type { PackKind, PackNight, PackSeason } from "./kochkor";

/*
 * Opening the ram from elsewhere on the site (docs/kochkor-helper.md): the tour
 * page asks for its own packing list. The helper in the root picks the request
 * up, opens and answers.
 */

export type KochkorTour = {
  id: string;
  title: string;
  extra: string[];
  /** yyyy-MM-dd: the departure whose season the list is for (none — the season now). */
  departure?: string;
};
export type KochkorRequest = {
  t: "tourPack";
  tour: KochkorTour;
  pack: { kind: PackKind; season: PackSeason; night: PackNight };
};

let pending: KochkorRequest | null = null;
const listeners = new Set<() => void>();

export function openKochkor(request: KochkorRequest) {
  pending = request;
  for (const l of listeners) l();
}

/** The waiting request, once. */
export function takeKochkorRequest(): KochkorRequest | null {
  const r = pending;
  pending = null;
  return r;
}

export function onKochkorRequest(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
