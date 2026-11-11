import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import { Check, UserPlus } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import {
  TABS,
  activeTabIndex,
  firstTabPath,
  isTabRoot,
  pageHasTabBar,
  tabTo,
  type TabDef,
} from "@/components/app-shell/tabs";
import { InstallPrompt } from "@/components/app-shell/InstallPrompt";
import { useTabBarHiddenByLayer } from "@/components/app-shell/useTabBarHidden";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { stripLang, useLang, useT } from "@/i18n";
import { shownMode, useAuth, type ActiveMode } from "@/lib/auth";
import { useOrganizerNewBookingsCount, useTripsUpdatesCount } from "@/lib/booking";
import { useSwitchMode } from "@/lib/mode";
import { useSocialCounts } from "@/lib/social";
import { cn, nameInitials } from "@/lib/utils";
import { miniAppHaptic } from "@/lib/tma";

/*
 * The bottom tab bar (docs/app-shell.md): signed-in people, below 1024px, on
 * the user-facing pages. Fixed while the page scrolls; full-screen layers hide
 * it with useTabBarHidden(). Styles: glass.css.
 */

const LONG_PRESS_MS = 500;
const CROSS_FADE_MS = 150;

/** Scroll positions of the tab pages, restored when the person comes back by the tab. */
const tabScroll = new Map<string, number>();

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A short tick on Android; iOS has no vibration API and ignores it. Inside
 * Telegram the tick is Telegram's, on iPhones too (docs/telegram-mini-app.md).
 */
function vibrate() {
  if (miniAppHaptic("selection")) return;
  try {
    navigator.vibrate?.(10);
  } catch {
    // Not allowed here.
  }
}

export function AppTabBar() {
  const { user } = useAuth();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const enabled = !!user && pageHasTabBar(stripLang(pathname));

  // Page content ends above the bar: --tabbar-offset (styles.css).
  useEffect(() => {
    if (!enabled) return;
    const root = document.documentElement;
    root.classList.add("has-tabbar");
    return () => root.classList.remove("has-tabbar");
  }, [enabled]);

  return enabled ? <TabBar /> : null;
}

function TabBar() {
  const { profile } = useAuth();
  const lang = useLang();
  const t = useT();
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const path = stripLang(pathname);
  const mode = shownMode(profile);
  const tabs = TABS[mode];
  const active = activeTabIndex(tabs, path);
  const hidden = useTabBarHiddenByLayer();
  const narrow = useNarrowScreen();
  const requests = useOrganizerNewBookingsCount().data ?? 0;
  const social = useSocialCounts().data;
  // Group trip invitations count in «Поездки», friend requests on «Профиль» (docs/social.md).
  const trips =
    (useTripsUpdatesCount(narrow && mode === "tourist").data ?? 0) +
    (mode === "tourist" ? (social?.invites ?? 0) : 0);
  const friendRequests = mode === "tourist" ? (social?.requests ?? 0) : 0;
  const { switchTo, pending } = useSwitchMode();
  const navRef = useRef<HTMLElement>(null);
  const profileRef = useRef<HTMLAnchorElement>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [pressed, setPressed] = useState<string | null>(null);
  const press = useRef<{ timer: number; x: number; y: number; long: boolean } | null>(null);
  const restore = useRef<{ path: string; y: number } | null>(null);
  const fadingOut = useCrossFade(mode);
  const refraction = useRefraction(navRef);
  useVisualViewportGap();
  usePageTransition();

  // Remember where each tab page was scrolled to before leaving it.
  useEffect(
    () =>
      router.subscribe("onBeforeNavigate", (e) => {
        const from = stripLang(e.fromLocation?.pathname ?? "");
        if (isTabRoot(from)) tabScroll.set(from, window.scrollY);
      }),
    [router],
  );

  // Back on a tab page by its tab: put the page where it was.
  useEffect(
    () =>
      router.subscribe("onRendered", (e) => {
        const target = restore.current;
        if (!target || stripLang(e.toLocation.pathname) !== target.path) return;
        restore.current = null;
        restoreScroll(target.y);
      }),
    [router],
  );

  useEffect(() => {
    if (hidden) setSheetOpen(false);
  }, [hidden]);

  const count = (tab: TabDef) =>
    tab.badge === "trips"
      ? trips
      : tab.badge === "requests"
        ? requests
        : tab.badge === "friends"
          ? friendRequests
          : 0;

  const onTabClick = (e: MouseEvent<HTMLAnchorElement>, tab: TabDef, isActive: boolean) => {
    if (press.current?.long) {
      // The long press opened the mode sheet; this is its click.
      e.preventDefault();
      press.current = null;
      return;
    }
    if (isActive && path === tab.path) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: reducedMotion() ? "instant" : "smooth" });
      return;
    }
    if (!isActive) vibrate();
    const y = tabScroll.get(tab.path);
    restore.current = y === undefined ? null : { path: tab.path, y };
  };

  const onPointerDown = (e: PointerEvent<HTMLAnchorElement>, tab: TabDef) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    setPressed(tab.id);
    if (tab.id !== "profile") return;
    const timer = window.setTimeout(() => {
      if (press.current) press.current.long = true;
      setPressed(null);
      vibrate();
      setSheetOpen(true);
    }, LONG_PRESS_MS);
    press.current = { timer, x: e.clientX, y: e.clientY, long: false };
  };

  const onPointerMove = (e: PointerEvent<HTMLAnchorElement>) => {
    const p = press.current;
    if (!p || p.long) return;
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) {
      window.clearTimeout(p.timer);
      press.current = null;
      setPressed(null);
    }
  };

  const endPress = () => {
    setPressed(null);
    const p = press.current;
    if (!p) return;
    if (!p.long) {
      window.clearTimeout(p.timer);
      press.current = null;
      return;
    }
    // After a long press some browsers send no click: forget it shortly.
    window.setTimeout(() => {
      if (press.current === p) press.current = null;
    }, 400);
  };

  const pickMode = (next: ActiveMode) => {
    setSheetOpen(false);
    profileRef.current?.focus();
    if (next === mode) return;
    void switchTo(next, tabTo(lang, firstTabPath(next)));
  };

  const renderSet = (setMode: ActiveMode, phase: "in" | "out" | undefined) => {
    const setTabs = TABS[setMode];
    const setActive = activeTabIndex(setTabs, path);
    const out = phase === "out";
    return (
      <ul
        key={setMode}
        className="app-tabbar-set relative grid h-full p-1.5"
        style={{ gridTemplateColumns: `repeat(${setTabs.length}, minmax(0, 1fr))` }}
        data-phase={phase}
        aria-hidden={out || undefined}
        inert={out || undefined}
      >
        {setTabs.map((tab, i) => {
          const isActive = i === setActive;
          const n = count(tab);
          const label = t.appShell.tabs[tab.id];
          const badgeText = (
            tab.badge === "trips"
              ? t.appShell.badgeTrips
              : tab.badge === "friends"
                ? t.appShell.badgeFriends
                : t.appShell.badgeRequests
          ).replace("{count}", String(n));
          const Icon = tab.icon;
          return (
            <li key={tab.id} className="min-w-0">
              <Link
                ref={tab.id === "profile" && !out ? profileRef : undefined}
                to={tabTo(lang, tab.path)}
                // The router marks only the exact page; nested pages get aria-current from activeTabIndex.
                activeOptions={{ exact: true, includeSearch: false }}
                resetScroll={!tabScroll.has(tab.path)}
                aria-label={n > 0 ? `${label}, ${badgeText}` : label}
                aria-current={isActive ? "page" : undefined}
                data-pressed={pressed === tab.id || undefined}
                onClick={(e) => onTabClick(e, tab, isActive)}
                onPointerDown={(e) => onPointerDown(e, tab)}
                onPointerMove={onPointerMove}
                onPointerUp={endPress}
                onPointerCancel={endPress}
                onPointerLeave={endPress}
                onContextMenu={(e) => {
                  // Long press (Android), right click, the menu key: the mode sheet.
                  if (tab.id !== "profile") return;
                  e.preventDefault();
                  setSheetOpen(true);
                }}
                className="app-tab flex h-full min-h-12 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="app-tab-content flex flex-col items-center gap-1">
                  <span className="relative flex h-6 w-6 items-center justify-center">
                    {Icon ? (
                      <Icon className="h-6 w-6" strokeWidth={1.75} aria-hidden />
                    ) : (
                      <ProfileAvatar active={isActive} />
                    )}
                    {n > 0 ? (
                      <span
                        aria-hidden
                        className="app-tab-badge absolute -right-2.5 -top-1.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none"
                      >
                        {n > 9 ? "9+" : n}
                      </span>
                    ) : null}
                  </span>
                  <span className="max-w-full truncate px-0.5 text-[11px] font-semibold leading-[14px]">
                    {label}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <>
      {refraction ? <RefractionFilter width={refraction.width} height={refraction.height} /> : null}
      <nav
        ref={navRef}
        aria-label={t.appShell.label}
        data-hidden={hidden}
        aria-hidden={hidden || undefined}
        inert={hidden || undefined}
        className={cn("glass app-tabbar", refraction && "glass-refract")}
      >
        <span
          aria-hidden
          className="app-tabbar-indicator"
          data-active={active >= 0}
          style={
            {
              "--tab-index": Math.max(active, 0),
              "--tab-count": tabs.length,
            } as CSSProperties
          }
        />
        {fadingOut ? renderSet(fadingOut, "out") : null}
        {renderSet(mode, fadingOut ? "in" : undefined)}
      </nav>
      <InstallPrompt hidden={hidden || sheetOpen} />
      {sheetOpen ? (
        <ModeSheet
          mode={mode}
          isOrganizer={!!profile?.organizer_id}
          pending={pending}
          onPick={pickMode}
          onClose={() => {
            setSheetOpen(false);
            profileRef.current?.focus();
          }}
        />
      ) : null}
    </>
  );
}

function ProfileAvatar({ active }: { active: boolean }) {
  const { user, profile } = useAuth();
  const name = profile?.name?.trim() || user?.email || "";
  return (
    <Avatar
      aria-hidden
      className={cn(
        "h-6 w-6 border",
        active ? "border-[var(--tab-active)]" : "border-[var(--tab-inactive)]/40",
      )}
    >
      {profile?.avatar_url ? (
        <AvatarImage src={profile.avatar_url} alt="" className="object-cover" />
      ) : null}
      <AvatarFallback className="bg-secondary text-[10px] font-bold text-primary">
        {nameInitials(name)}
      </AvatarFallback>
    </Avatar>
  );
}

/** «Путешествую» / «Организую туры» (or «Стать организатором»), above the bar. */
function ModeSheet({
  mode,
  isOrganizer,
  pending,
  onPick,
  onClose,
}: {
  mode: ActiveMode;
  isOrganizer: boolean;
  pending: boolean;
  onPick: (mode: ActiveMode) => void;
  onClose: () => void;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("[role^='menuitem']")?.focus();
    const onDown = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    // Not the pointer that opened the sheet: listen from the next frame.
    const frame = requestAnimationFrame(() => document.addEventListener("pointerdown", onDown));
    document.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const item =
    "flex min-h-12 w-full items-center gap-2.5 rounded-[14px] px-3 text-left text-[15px] font-semibold text-foreground outline-none transition-colors duration-150 hover:bg-[var(--tab-pill)] focus-visible:bg-[var(--tab-pill)] disabled:opacity-60";

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={t.appShell.modeSheet}
      className="glass app-mode-sheet fixed z-40 w-[232px] rounded-[20px] p-1.5 lg:hidden"
      style={{
        bottom: "calc(var(--tabbar-gap) + var(--safe-bottom) + var(--vv-gap, 0px) + 64px + 8px)",
        right: "max(12px, calc((100vw - 520px) / 2))",
      }}
    >
      <ModeItem
        className={item}
        checked={mode === "tourist"}
        disabled={pending}
        label={t.nav.modeTourist}
        onSelect={() => onPick("tourist")}
      />
      {isOrganizer ? (
        <ModeItem
          className={item}
          checked={mode === "organizer"}
          disabled={pending}
          label={t.nav.modeOrganizer}
          onSelect={() => onPick("organizer")}
        />
      ) : (
        <Link role="menuitem" to="/organizer/onboarding" onClick={onClose} className={item}>
          <UserPlus className="h-4 w-4 text-primary" aria-hidden />
          {t.nav.becomeOrganizer}
        </Link>
      )}
    </div>
  );
}

function ModeItem({
  className,
  checked,
  disabled,
  label,
  onSelect,
}: {
  className: string;
  checked: boolean;
  disabled: boolean;
  label: string;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={checked}
      disabled={disabled}
      onClick={onSelect}
      className={className}
    >
      <Check className={cn("h-4 w-4 text-primary", !checked && "opacity-0")} aria-hidden />
      <span className={cn(checked && "text-primary")}>{label}</span>
    </button>
  );
}

/**
 * Page changes feel like an app: a 150ms fade between tabs, a 200ms slide in
 * from the right for a nested page (tour, booking, contest entry). The main
 * column animates — no remount, so page state and scroll stay.
 */
function usePageTransition() {
  const path = useRouterState({ select: (s) => s.resolvedLocation?.pathname ?? null });
  const previous = useRef(path);
  useLayoutEffect(() => {
    const from = previous.current;
    previous.current = path;
    if (!from || !path || from === path) return;
    if (reducedMotion() || !window.matchMedia("(width < 1024px)").matches) return;
    const main = document.getElementById("main");
    if (!main) return;
    const to = stripLang(path);
    const deeper = !isTabRoot(to) && !stripLang(from).startsWith(`${to}/`);
    main.animate(
      deeper
        ? [
            { transform: "translateX(40px)", opacity: 0 },
            { transform: "none", opacity: 1 },
          ]
        : [{ opacity: 0 }, { opacity: 1 }],
      { duration: deeper ? 200 : 150, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
    );
  }, [path]);
}

/** The previous mode's tab set while it fades out (150ms) after a mode switch. */
function useCrossFade(mode: ActiveMode): ActiveMode | null {
  const last = useRef(mode);
  const [fadingOut, setFadingOut] = useState<ActiveMode | null>(null);
  useEffect(() => {
    if (last.current === mode) return;
    setFadingOut(last.current);
    last.current = mode;
    const timer = window.setTimeout(() => setFadingOut(null), CROSS_FADE_MS);
    return () => window.clearTimeout(timer);
  }, [mode]);
  return fadingOut;
}

function useNarrowScreen() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(width < 1024px)");
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return narrow;
}

/**
 * iOS 26 Safari: the toolbar floats over the page. When the visible viewport
 * ends above the layout viewport, lift the bar by that gap (never for the
 * keyboard or a pinch zoom); 0 everywhere else.
 */
function useVisualViewportGap() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    const update = () => {
      const gap = window.innerHeight - vv.height - vv.offsetTop;
      const typing = document.activeElement?.matches(
        "input, textarea, select, [contenteditable='true']",
      );
      const ok = Math.abs(vv.scale - 1) < 0.01 && !typing && gap > 0 && gap < 120;
      root.style.setProperty("--vv-gap", `${ok ? Math.round(gap) : 0}px`);
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      root.style.removeProperty("--vv-gap");
    };
  }, []);
}

/** Scrolls to y once the page is tall enough (data may still be arriving), for up to 1s. */
function restoreScroll(y: number) {
  const start = performance.now();
  const step = () => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    window.scrollTo({ top: Math.min(y, Math.max(max, 0)), behavior: "instant" });
    if (max < y && performance.now() - start < 1000) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

type UAData = { brands?: { brand: string }[] };

/**
 * The refraction at the capsule edges: Chromium only (the engine, from
 * navigator.userAgentData — @supports cannot tell whether url() works in
 * backdrop-filter), on devices with room for it (8 GB, 8 cores): mid-range
 * phones keep the plain blur so scrolling stays smooth. Returns the bar's size.
 */
function useRefraction(navRef: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    const nav = navigator as Navigator & { userAgentData?: UAData; deviceMemory?: number };
    const chromium = !!nav.userAgentData?.brands?.some((b) => b.brand === "Chromium");
    const capable = (nav.deviceMemory ?? 0) >= 8 && (nav.hardwareConcurrency ?? 0) >= 8;
    const opaque = window.matchMedia("(prefers-reduced-transparency: reduce)").matches;
    const el = navRef.current;
    if (!chromium || !capable || opaque || !el) return;
    const observer = new ResizeObserver(() =>
      setSize({ width: Math.round(el.offsetWidth), height: Math.round(el.offsetHeight) }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [navRef]);
  return size;
}

/** Turbulence displaces the backdrop near the edges only (an edge mask), a few pixels. */
function RefractionFilter({ width, height }: { width: number; height: number }) {
  const inset = 10;
  const mask = `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}'><filter id='b'><feGaussianBlur stdDeviation='6'/></filter><rect width='100%' height='100%' fill='white'/><rect x='${inset}' y='${inset}' width='${width - 2 * inset}' height='${height - 2 * inset}' rx='${(height - 2 * inset) / 2}' fill='black' filter='url(#b)'/></svg>`;
  return (
    <svg aria-hidden width="0" height="0" className="pointer-events-none absolute">
      <filter
        id="app-tabbar-refraction"
        filterUnits="userSpaceOnUse"
        x="0"
        y="0"
        width={width}
        height={height}
        colorInterpolationFilters="sRGB"
      >
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.008 0.03"
          numOctaves={1}
          seed={3}
          result="noise"
        />
        <feImage
          href={`data:image/svg+xml,${encodeURIComponent(mask)}`}
          x="0"
          y="0"
          width={width}
          height={height}
          preserveAspectRatio="none"
          result="edge"
        />
        {/* 0.5 (no shift) in the middle, the noise at the edges */}
        <feComposite
          in="noise"
          in2="edge"
          operator="arithmetic"
          k1="1"
          k2="0"
          k3="-0.5"
          k4="0.5"
          result="mixed"
        />
        <feColorMatrix
          in="mixed"
          type="matrix"
          values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 0 1"
          result="map"
        />
        <feDisplacementMap
          in="SourceGraphic"
          in2="map"
          scale="12"
          xChannelSelector="R"
          yChannelSelector="G"
        />
      </filter>
    </svg>
  );
}
