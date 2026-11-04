import { useEffect, useState } from "react";

type IdleWindow = Window & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  cancelIdleCallback?: (id: number) => void;
};

/**
 * A slow picture must not hold everything back: the load event waits for every
 * picture the page loads up front (the partners' banners on the home, one
 * that hangs), so after this long the page counts as loaded anyway.
 */
const LOAD_WAIT_MAX_MS = 3500;

/**
 * false until the page has loaded (or LOAD_WAIT_MAX_MS have passed) and the
 * browser is idle (at most `timeout` ms later). For work that must not compete
 * with the first paint and the page's scripts: moving rows, a background video.
 */
export function usePageIdle(timeout = 2000) {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    const w = window as IdleWindow;
    let handle: number | undefined;
    let timer: number | undefined;
    let cap: number | undefined;
    let gone = false;
    const go = () => {
      if (gone) return;
      gone = true;
      window.removeEventListener("load", go);
      window.clearTimeout(cap);
      if (w.requestIdleCallback) handle = w.requestIdleCallback(() => setIdle(true), { timeout });
      else timer = window.setTimeout(() => setIdle(true), 300);
    };
    if (document.readyState === "complete") go();
    else {
      window.addEventListener("load", go, { once: true });
      cap = window.setTimeout(go, LOAD_WAIT_MAX_MS);
    }
    return () => {
      window.removeEventListener("load", go);
      window.clearTimeout(cap);
      if (handle !== undefined) w.cancelIdleCallback?.(handle);
      window.clearTimeout(timer);
    };
  }, [timeout]);
  return idle;
}
