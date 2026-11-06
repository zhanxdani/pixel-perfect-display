/*
 * «AI Agents Building» — the one hook of the demo overlay (docs: see
 * src/demo/agents-overlay.ts). The dev server only, or a build made with
 * `vite build --mode demo`: in a production build the whole branch is dead
 * code and the overlay's chunk is not even emitted. Starts with ?demo=1 in
 * the address or Shift+D; the engine itself is loaded on demand.
 */
import type { DemoHandle } from "./agents-overlay";

let handle: Promise<DemoHandle> | null = null;

const load = () => (handle ??= import("./agents-overlay").then((m) => m.mountAgentsDemo()));

function inField(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
}

/** Call once from the root component's effect; returns the cleanup. */
export function startDemoOverlay(): (() => void) | undefined {
  if (!import.meta.env.DEV && import.meta.env.MODE !== "demo") return undefined;
  if (typeof window === "undefined") return undefined;

  const onKey = (e: KeyboardEvent) => {
    if (!e.shiftKey || e.code !== "KeyD" || e.metaKey || e.ctrlKey || e.altKey || inField(e))
      return;
    e.preventDefault();
    void load().then((h) => h.toggle());
  };
  window.addEventListener("keydown", onKey);
  if (new URLSearchParams(window.location.search).get("demo") === "1")
    void load().then((h) => h.start());

  return () => {
    window.removeEventListener("keydown", onKey);
    void handle?.then((h) => h.destroy());
    handle = null;
  };
}
