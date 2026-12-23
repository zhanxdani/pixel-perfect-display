/*
 * The iOS app (docs/ios-app.md): tourricon.com inside the app's own web view
 * (ios/, WKWebView). The app names itself in the user agent, so the site knows
 * it on every page, not only on the start address /?source=ios, and talks to
 * it through one message handler. The Android app (android/, WebBridge.kt)
 * names itself the same way and gives its pages the same handler, so all of
 * this is true of it too.
 */

/** What the app adds to the web view's user agent (ios/Tourricon/AppConfig.swift). */
const APP_USER_AGENT = /\bTourriconApp\/\d/;

/**
 * The app that draws the tabs itself and keeps the session (step 0 of
 * docs/ios-native-plan.md) adds this after its name. The first shell, which
 * only showed the site, did not.
 */
const NATIVE_TABS = /\bTourriconApp\/\d\S* NativeTabs\/\d/;

// The app answers a message: postMessage returns a promise there.
type AppBridge = { postMessage: (message: unknown) => unknown };

const bridge = (): AppBridge | null =>
  (window as Window & { webkit?: { messageHandlers?: { tourricon?: AppBridge } } }).webkit
    ?.messageHandlers?.tourricon ?? null;

export function isIosApp(): boolean {
  return typeof navigator !== "undefined" && APP_USER_AGENT.test(navigator.userAgent);
}

/**
 * Inside the app with its own tab bar: the site's pages are screens of the
 * app (WebScreen), so the site draws no tab bar of its own, «Назад» may close
 * the screen, and the session is the app's (src/lib/iosAppSession.ts).
 */
export function hasNativeTabs(): boolean {
  return typeof navigator !== "undefined" && NATIVE_TABS.test(navigator.userAgent);
}

/**
 * The iPhone app, not the Android one: it sells nothing (docs/ios-native-plan.md),
 * so src/components/app-shell/glass.css hides the links to eSIM and the shop.
 */
export function isIphoneApp(): boolean {
  return hasNativeTabs() && !/\bAndroid\b/.test(navigator.userAgent);
}

/**
 * Asks the app and waits for its answer. Rejects when there is no app to ask,
 * the app does not know the question, or it cannot answer now (no network).
 */
export async function askApp<T>(message: { type: string } & Record<string, unknown>): Promise<T> {
  const app = bridge();
  if (!app) throw new Error("no app");
  return (await app.postMessage(message)) as T;
}

/**
 * «Назад» with no page of the site to go back to: the app closes the screen
 * the page is shown on, when it is one opened on top of a tab. False: the
 * page is a tab's own, and the site goes back its usual way.
 */
export async function iosAppBack(): Promise<boolean> {
  try {
    return (await askApp<boolean>({ type: "back" })) === true;
  } catch {
    return false;
  }
}

/** The app's answer when Google's window closed without a sign-in. */
const GOOGLE_EVENT = "tourricon:google-sign-in";

/**
 * Google refuses to sign people in inside an app's web view, so the app opens
 * Google's address in the system sign-in window (ASWebAuthenticationSession)
 * and loads the site's own /auth/google with Google's answer back into the
 * web view. Resolves only when that did not happen: the window was closed
 * («cancelled») or could not open («failed»). After a sign-in the page is
 * replaced and nothing resolves.
 */
export function iosAppGoogleSignIn(url: string): Promise<"cancelled" | "failed"> {
  return new Promise((resolve) => {
    const app = bridge();
    if (!app) return resolve("failed");
    window.addEventListener(
      GOOGLE_EVENT,
      (e) => resolve((e as CustomEvent<string>).detail === "cancelled" ? "cancelled" : "failed"),
      { once: true },
    );
    try {
      app.postMessage({ type: "googleSignIn", url });
    } catch {
      resolve("failed");
    }
  });
}
