import { useEffect, useState } from "react";

type IdleWindow = Window & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  cancelIdleCallback?: (id: number) => void;
};

/**
 * false until the page has loaded and the browser is idle (at most `timeout`
 * ms later). For work that must not compete with the first paint and the
 * page's scripts: moving rows, a background video.
 */
export function usePageIdle(timeout = 2000) {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    const w = window as IdleWindow;
    let handle: number | undefined;
    let timer: number | undefined;
    const go = () => {
      if (w.requestIdleCallback) handle = w.requestIdleCallback(() => setIdle(true), { timeout });
      else timer = window.setTimeout(() => setIdle(true), 300);
    };
    if (document.readyState === "complete") go();
    else window.addEventListener("load", go, { once: true });
    return () => {
      window.removeEventListener("load", go);
      if (handle !== undefined) w.cancelIdleCallback?.(handle);
      window.clearTimeout(timer);
    };
  }, [timeout]);
  return idle;
}
