/*
 * The iOS app (docs/ios-app.md): tourricon.com inside the app's own web view
 * (ios/, WKWebView). The app names itself in the user agent, so the site knows
 * it on every page, not only on the start address /?source=ios, and talks to
 * it through one message handler.
 */

/** What the app adds to the web view's user agent (ios/Tourricon/AppConfig.swift). */
const APP_USER_AGENT = /\bTourriconApp\/\d/;

type AppBridge = { postMessage: (message: unknown) => void };

const bridge = (): AppBridge | null =>
  (window as Window & { webkit?: { messageHandlers?: { tourricon?: AppBridge } } }).webkit
    ?.messageHandlers?.tourricon ?? null;

export function isIosApp(): boolean {
  return typeof navigator !== "undefined" && APP_USER_AGENT.test(navigator.userAgent);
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
