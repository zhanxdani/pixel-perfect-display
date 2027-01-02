import { useSyncExternalStore } from "react";
import { track } from "@/lib/analytics";
import { isIosApp, isIphoneApp } from "@/lib/iosApp";

/*
 * Installed mode (docs/app-shell.md): the service worker (public/sw.js),
 * «Доступно обновление», the browser's install prompt and the analytics of
 * installing and opening the installed app.
 */

/** Chrome / Android: the install prompt the page may show later. */
export type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

type PwaState = {
  /** Chrome's install prompt, kept for the «Установить» button. */
  installEvent: InstallPromptEvent | null;
  /** The app was just installed (appinstalled). */
  installed: boolean;
  /** The server has a newer build than this page. */
  updateReady: boolean;
};

const SERVER_STATE: PwaState = { installEvent: null, installed: false, updateReady: false };
let state = SERVER_STATE;
const listeners = new Set<() => void>();

function setState(patch: Partial<PwaState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePwa(): PwaState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => SERVER_STATE,
  );
}

const isBrowser = typeof window !== "undefined";

/**
 * Opened as an app: from the home screen (display-mode standalone, or
 * navigator.standalone on iOS) or inside the iOS app (docs/ios-app.md).
 */
export function isStandalone(): boolean {
  if (!isBrowser) return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    isIosApp()
  );
}

/** A browser on an Android phone: it can install the app from the site (docs/android-app.md). */
export function isAndroid(): boolean {
  return isBrowser && /\bAndroid\b/.test(navigator.userAgent);
}

/** iPhone / iPad Safari (other iOS browsers have no «На экран „Домой“» of their own). */
export function isIosSafari(): boolean {
  if (!isBrowser) return false;
  const ua = navigator.userAgent;
  const ios =
    /iPhone|iPad|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return ios && /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|YaBrowser/.test(ua);
}

/** Once per browser session (sessionStorage), e.g. an analytics event. */
export function oncePerSession(key: string): boolean {
  try {
    if (window.sessionStorage.getItem(key)) return false;
    window.sessionStorage.setItem(key, "1");
    return true;
  } catch {
    return true;
  }
}

// Set up as soon as the app code runs: Chrome may offer installing right after the load.
if (isBrowser) {
  document.documentElement.classList.toggle("is-standalone", isStandalone());
  document.documentElement.classList.toggle("is-iphone-app", isIphoneApp());
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // our own card offers it (InstallPrompt)
    setState({ installEvent: e as InstallPromptEvent });
  });
  window.addEventListener("appinstalled", () => {
    track("pwa_installed");
    setState({ installed: true, installEvent: null });
  });
}

/* ---------------- Service worker and updates ---------------- */

/** This page's build: its entry file, /assets/index-<hash>.js (null in development). */
function currentBuild(): string | null {
  const link = document.querySelector<HTMLLinkElement>(
    'link[rel="modulepreload"][href*="/assets/index-"]',
  );
  return link?.getAttribute("href")?.match(/\/assets\/index-[\w-]+\.js/)?.[0] ?? null;
}

/**
 * The service worker is on in production builds, not inside frames (an
 * editor's preview), and in development only when asked (e2e:
 * localStorage tourricon:sw = on).
 */
function serviceWorkerEnabled(): boolean {
  if (!("serviceWorker" in navigator) || window.top !== window.self) return false;
  if (import.meta.env.PROD) return true;
  try {
    return window.localStorage.getItem("tourricon:sw") === "on";
  } catch {
    return false;
  }
}

const UPDATE_CHECK_MS = 30 * 60 * 1000;
let lastUpdateCheck = 0;

/** Compares this page's build with the one the server sends now. */
export async function checkForUpdate(force = false) {
  const current = currentBuild();
  if (!current || state.updateReady) return;
  if (!force && Date.now() - lastUpdateCheck < 5 * 60 * 1000) return;
  lastUpdateCheck = Date.now();
  try {
    const res = await fetch("/", { cache: "no-store", credentials: "same-origin" });
    if (!res.ok) return;
    const latest = (await res.text()).match(/\/assets\/index-[\w-]+\.js/)?.[0];
    if (latest && latest !== current) setState({ updateReady: true });
  } catch {
    // Offline: try again later.
  }
}

/** «Обновить»: the page loads again from the network, the new worker takes over. */
export function applyUpdate() {
  window.location.reload();
}

let started = false;

/** Called once by the root route after hydration. */
export function startPwa() {
  if (!isBrowser || started) return;
  started = true;

  if (isStandalone() && oncePerSession("tourricon:opened-standalone")) {
    track("app_opened_standalone", {
      // The apps also open on a link's own address, without ?source=ios. The
      // Android one names itself the same way (docs/android-app.md).
      source: isIosApp()
        ? /\bAndroid\b/.test(navigator.userAgent)
          ? "android"
          : "ios"
        : new URL(window.location.href).searchParams.get("source"),
    });
  }

  // A long-open app (installed apps stay open for days) learns about a new build
  // when it comes back to the screen, goes online, or every half hour.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void checkForUpdate();
  });
  window.addEventListener("online", () => void checkForUpdate());
  window.setInterval(() => {
    if (document.visibilityState === "visible") void checkForUpdate(true);
  }, UPDATE_CHECK_MS);

  if (!serviceWorkerEnabled()) return;
  const build = currentBuild()?.replace(/^\/assets\/|\.js$/g, "") ?? "dev";
  // The Android app has its own «Нет соединения», in the phone's language.
  const app = isIosApp() ? "&app=1" : "";
  void navigator.serviceWorker
    .register(`/sw.js?v=${encodeURIComponent(build)}${app}`, { scope: "/" })
    .catch((err: unknown) => console.warn("[pwa] service worker not registered", err));
}
