import { useEffect, useSyncExternalStore } from "react";

/*
 * Full-screen layers (photo lightbox, sheets, dialogs, the contest submit
 * form) hide the bottom tab bar while they are open: each one that is mounted
 * and active counts as one request; the bar is hidden while any is left.
 */

let requests = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => requests > 0;
const getServerSnapshot = () => false;

/** Hides the tab bar while the calling component is mounted (and `active`). */
export function useTabBarHidden(active = true) {
  useEffect(() => {
    if (!active) return;
    requests += 1;
    emit();
    return () => {
      requests -= 1;
      emit();
    };
  }, [active]);
}

/** True while some layer asks to hide the tab bar. */
export function useTabBarHiddenByLayer(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
