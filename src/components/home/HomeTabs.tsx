import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useReveal } from "@/hooks/use-reveal";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { cn } from "@/lib/utils";

export type HomeTab = {
  key: string;
  /** The pill's text. */
  label: string;
  /**
   * The panel. `shown` — it is the one on screen; the others stay in the
   * HTML (hidden) and may render a lighter version of the same links.
   */
  content: (shown: boolean) => ReactNode;
};

/** The new panel crossfades in over this long (motion.css, home-tab-in). */
const IN_MS = 180;

function readStored(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string) {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Private mode or storage off: the tab is simply not remembered.
  }
}

/**
 * A home page block with tabs (docs/carousels.md, «Главная»): a title, a row
 * of pills under it with one solid pill sliding to the chosen one, and the
 * panels. A click swaps the panels at once and the new one crossfades in
 * from the side of the move (180 ms, no stagger); the arrow keys swap with
 * no animation at all. The chosen tab is remembered for the session
 * (`storageKey`); it is read after hydration, so the server's HTML and the
 * first render match. With one tab there is no row of pills.
 *
 * The WAI-ARIA tabs pattern comes from Radix (src/components/ui/tabs.tsx):
 * tablist, tab, tabpanel, aria-selected, arrow keys. Every panel is in the
 * HTML; the ones not shown are `hidden`. Styles: src/components/motion/motion.css.
 */
export function HomeTabs({
  id,
  title,
  tabs,
  defaultKey,
  storageKey,
  onChange,
  headerExtra,
}: {
  id: string;
  title: string;
  tabs: HomeTab[];
  defaultKey?: string;
  storageKey: string;
  /** The user chose a tab (not the default, not one restored from storage). */
  onChange?: (key: string) => void;
  /** Next to the title, for the chosen tab: «Смотреть все», arrows, a pause button. */
  headerExtra?: (activeKey: string) => ReactNode;
}) {
  const keys = tabs.map((t) => t.key);
  const keysId = keys.join("|");
  const first = defaultKey && keys.includes(defaultKey) ? defaultKey : (keys[0] ?? "");
  // `selected` — the chosen pill; `shown` — the panel on screen (lags while the old one fades).
  const [selected, setSelected] = useState(first);
  const [shown, setShown] = useState(first);
  const [phase, setPhase] = useState<"idle" | "in">("idle");
  const [dir, setDir] = useState<1 | -1>(1);
  const [minHeight, setMinHeight] = useState<number | undefined>(undefined);
  const [pill, setPill] = useState<{ x: number; w: number } | null>(null);
  const reduced = useReducedMotion();
  const listRef = useRef<HTMLDivElement>(null);
  const panelsRef = useRef<HTMLDivElement>(null);
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  const timers = useRef<number[]>([]);
  const restored = useRef(false);
  const userChose = useRef(false);
  // How the last tab was chosen: a tap animates, the arrow keys do not
  // (keyboard actions are repeated often and must feel instant).
  const viaPointer = useRef(false);
  const revealRef = useReveal<HTMLElement>();

  // A tab that is gone (its data went away) gives way to the first one.
  const current = keys.includes(selected) ? selected : first;
  const visible = keys.includes(shown) ? shown : current;
  // The tab on screen as of the last choice. Radix may report one choice
  // twice within one event — focus, then the press itself, before the next
  // render (@radix-ui/react-tabs 1.2 focuses the tab on mousedown) — and the
  // second report must find the first one's key here, not the render's `current`.
  const chosen = useRef(current);
  useLayoutEffect(() => {
    chosen.current = current;
  }, [current]);

  // The solid pill under the chosen tab: its place and width from the tab itself.
  const measure = useCallback(() => {
    const el = triggers.current.get(current);
    if (!el) return;
    setPill((p) =>
      p && p.x === el.offsetLeft && p.w === el.offsetWidth
        ? p
        : { x: el.offsetLeft, w: el.offsetWidth },
    );
  }, [current]);

  // The remembered tab first, once it exists (a block's tabs may come after
  // hydration); only then the pill is placed, so it never slides there on load.
  useLayoutEffect(() => {
    if (!restored.current && !userChose.current) {
      const stored = readStored(storageKey);
      if (stored && keys.includes(stored)) {
        restored.current = true;
        if (stored !== current) {
          setSelected(stored);
          setShown(stored);
          return;
        }
      }
    }
    measure();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keysId stands for keys
  }, [measure, keysId, storageKey]);
  useEffect(() => {
    const list = listRef.current;
    if (!list || typeof ResizeObserver === "undefined") return;
    // Fonts and resizes change the pills' widths.
    const ro = new ResizeObserver(measure);
    ro.observe(list);
    return () => ro.disconnect();
  }, [measure, keysId]);

  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const select = (key: string) => {
    if (key === chosen.current) return;
    chosen.current = key;
    userChose.current = true;
    writeStored(storageKey, key);
    onChange?.(key);
    setDir(keys.indexOf(key) > keys.indexOf(current) ? 1 : -1);
    setSelected(key);
    // A pill partly off the row scrolls into view.
    triggers.current.get(key)?.scrollIntoView({
      inline: "nearest",
      block: "nearest",
      behavior: reduced ? "instant" : "smooth",
    });

    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    if (reduced || !viaPointer.current || key === visible) {
      setShown(key);
      setPhase("idle");
      setMinHeight(undefined);
      return;
    }
    // The block keeps its height while the cards change.
    setMinHeight(panelsRef.current?.offsetHeight);
    setShown(key);
    setPhase("in");
    timers.current.push(
      window.setTimeout(() => {
        setPhase("idle");
        setMinHeight(undefined);
      }, IN_MS),
    );
  };

  const withTabs = tabs.length > 1;
  const panelStyle = { "--tab-dx": `${dir * 8}px` } as CSSProperties;

  return (
    <section
      ref={revealRef}
      aria-labelledby={`${id}-title`}
      className="container-page py-6 md:py-10"
    >
      <Tabs value={current} onValueChange={select} activationMode="automatic">
        <div className="flex items-end justify-between gap-4">
          <h2
            id={`${id}-title`}
            className="reveal-title h2-display min-w-0 text-foreground max-lg:text-[22px]"
          >
            {title}
          </h2>
          {headerExtra ? (
            <div className="flex shrink-0 items-center gap-4">{headerExtra(current)}</div>
          ) : null}
        </div>

        {withTabs ? (
          <TabsList
            ref={listRef}
            data-pill={pill ? "ready" : "pending"}
            onPointerDown={() => (viaPointer.current = true)}
            onKeyDown={() => (viaPointer.current = false)}
            className="home-tabs-list reveal-title"
          >
            {pill ? (
              <span
                aria-hidden
                className="home-tabs-pill"
                style={{ transform: `translate3d(${pill.x}px, 0, 0)`, width: pill.w }}
              />
            ) : null}
            {tabs.map((tab) => (
              <TabsTrigger
                key={tab.key}
                value={tab.key}
                ref={(el) => {
                  if (el) triggers.current.set(tab.key, el);
                  else triggers.current.delete(tab.key);
                }}
                className="home-tab"
              >
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
        ) : null}

        <div
          ref={panelsRef}
          className={withTabs ? "mt-1" : "mt-4"}
          style={minHeight ? { minHeight } : undefined}
        >
          {withTabs
            ? tabs.map((tab) => {
                const on = tab.key === visible;
                return (
                  <TabsContent
                    key={tab.key}
                    value={tab.key}
                    forceMount
                    hidden={!on}
                    tabIndex={-1}
                    data-phase={on ? phase : undefined}
                    style={on ? panelStyle : undefined}
                    className={cn("home-tab-panel mt-0 focus-visible:ring-0")}
                  >
                    {tab.content(on)}
                  </TabsContent>
                );
              })
            : tabs[0]?.content(true)}
        </div>
      </Tabs>
    </section>
  );
}
