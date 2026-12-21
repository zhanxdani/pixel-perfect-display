import { supabase } from "@/integrations/supabase/client";
import { safeRedirect } from "@/lib/auth";
import { isSiteLang, type SiteLang } from "@/i18n";
import { iosAppGoogleSignIn, isIosApp } from "@/lib/iosApp";
import { PRODUCTION_ORIGIN } from "@/lib/site";

/**
 * Sign-in with Google (the project's own Google OAuth client,
 * docs/dual-mode.md, «Вход через Google»). Two ways, the same account:
 *
 * 1. Straight to Google and back to the site's own /auth/google. Google's
 *    screen then says «tourricon.com» — with Supabase's callback it shows the
 *    project's address at supabase.co, which looks like someone else's site.
 *    Google answers with an ID token in the fragment (OpenID Connect,
 *    response_type=id_token); the page hands it to Supabase Auth
 *    (signInWithIdToken), which checks Google's signature, the client and the
 *    nonce, and opens the session. Only where the address is registered as a
 *    redirect URI in Google Cloud: VITE_GOOGLE_CLIENT_ID is set and the origin
 *    is in VITE_GOOGLE_DIRECT_ORIGINS (the production site by default).
 * 2. Everywhere else (previews, localhost) — through Supabase Auth: the
 *    browser comes back to the home page already signed in, Supabase returns
 *    the session in the address and the client picks it up.
 *
 * In the iOS app (docs/ios-app.md) only the first way works, and Google's
 * address opens in the system sign-in window, not in the app's web view:
 * Google refuses web views. The app brings the answer back to /auth/google in
 * the web view, where the nonce and the state are kept.
 *
 * What the user chose before (the starting mode on /register, the page to
 * return to) is kept in localStorage for the trip, and <OAuthReturn /> or
 * the return page sends them on: a new organizer to the organizer setup,
 * everyone else back where they came from or to their cabinet.
 *
 * The database needs nothing else: Google confirms the email and passes the
 * name, and a new account starts as a traveller.
 */
export type OAuthIntent = {
  mode: "tourist" | "organizer";
  redirect?: string;
  /** The language of the page the sign-in started on: the cabinet opens in it. */
  lang?: SiteLang;
  at: number;
  /** The direct way only: what Google's answer is checked against. */
  nonce?: string;
  state?: string;
};

/** Where Google sends the browser back on the direct way. */
export const GOOGLE_RETURN_PATH = "/auth/google";

const GOOGLE_CLIENT_ID = String(import.meta.env["VITE_GOOGLE_CLIENT_ID"] ?? "");
/** Tests: a stand-in for Google's authorization endpoint. */
const GOOGLE_AUTH_URL =
  String(import.meta.env["VITE_GOOGLE_AUTH_URL"] ?? "") ||
  "https://accounts.google.com/o/oauth2/v2/auth";
/** The origins registered in Google Cloud as «<origin>/auth/google». */
const GOOGLE_DIRECT_ORIGINS = (
  String(import.meta.env["VITE_GOOGLE_DIRECT_ORIGINS"] ?? "") || PRODUCTION_ORIGIN
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const canGoDirect = (origin: string) =>
  GOOGLE_CLIENT_ID !== "" &&
  GOOGLE_DIRECT_ORIGINS.includes(origin) &&
  typeof crypto !== "undefined" &&
  !!crypto.subtle;

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

function randomToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return hex(bytes);
}

/** Supabase Auth compares the token's nonce with the SHA-256 of the one it is given. */
async function sha256Hex(text: string) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
}

const INTENT_KEY = "tourricon:oauth-intent";
const INTENT_TTL_MS = 15 * 60 * 1000;

export type GoogleSignInResult =
  { status: "redirected" } | { status: "cancelled" } | { status: "failed" };

export async function signInWithGoogle({
  mode = "tourist",
  redirect,
  lang = "ru",
}: {
  mode?: OAuthIntent["mode"];
  redirect?: string | undefined;
  lang?: SiteLang;
} = {}): Promise<GoogleSignInResult> {
  const back = safeRedirect(redirect);
  const intent: OAuthIntent = {
    mode,
    ...(back ? { redirect: back } : {}),
    lang,
    at: Date.now(),
  };

  const inApp = isIosApp();
  if (canGoDirect(window.location.origin)) {
    try {
      const nonce = randomToken();
      const state = randomToken();
      // Without storage the answer could not be checked: the other way then.
      localStorage.setItem(INTENT_KEY, JSON.stringify({ ...intent, nonce, state }));
      const params = new URLSearchParams({
        client_id: GOOGLE_CLIENT_ID,
        redirect_uri: `${window.location.origin}${GOOGLE_RETURN_PATH}`,
        response_type: "id_token",
        scope: "openid email profile",
        nonce: await sha256Hex(nonce),
        state,
      });
      const url = `${GOOGLE_AUTH_URL}?${params.toString()}`;
      if (inApp) {
        const status = await iosAppGoogleSignIn(url);
        clearOAuthIntent();
        return { status };
      }
      window.location.assign(url);
      return { status: "redirected" };
    } catch {
      // Falls through to Supabase's own callback.
    }
  }
  // Supabase's callback would leave the app for the browser and sign in there.
  if (inApp) {
    clearOAuthIntent();
    return { status: "failed" };
  }

  try {
    localStorage.setItem(INTENT_KEY, JSON.stringify(intent));
  } catch {
    // Storage blocked: the user simply lands in their cabinet.
  }

  try {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });
    if (!error) return { status: "redirected" };
    clearOAuthIntent();
    return { status: /cancel/i.test(error.message) ? "cancelled" : "failed" };
  } catch {
    clearOAuthIntent();
    return { status: "failed" };
  }
}

/** The intent saved before going to Google, if it is fresh. */
export function readOAuthIntent(): OAuthIntent | null {
  try {
    const raw = localStorage.getItem(INTENT_KEY);
    if (!raw) return null;
    const intent = JSON.parse(raw) as OAuthIntent;
    if (!(Date.now() - intent.at < INTENT_TTL_MS)) return null;
    // Only the site's own languages: anything else in storage means Russian.
    return { ...intent, lang: isSiteLang(intent.lang) ? intent.lang : "ru" };
  } catch {
    return null;
  }
}

export function clearOAuthIntent() {
  try {
    localStorage.removeItem(INTENT_KEY);
  } catch {
    // nothing to clear
  }
}

/**
 * Whether this page load is the return from Google: the URL carried
 * a session or an error. Captured when the module loads, before the Supabase
 * client strips those parameters from the address.
 */
export const oauthLanding: { returned: boolean; error: boolean } = (() => {
  if (typeof window === "undefined") return { returned: false, error: false };
  // The direct way has its own page, which reads Google's answer itself.
  if (window.location.pathname === GOOGLE_RETURN_PATH) return { returned: false, error: false };
  const href = window.location.href;
  return {
    returned: /[#&?](access_token|code|error)=/.test(href),
    error: /[#&?]error=/.test(href),
  };
})();

/** What Google put in the fragment of /auth/google. */
export type GoogleReturn = { idToken: string | null; state: string | null; error: string | null };

export function readGoogleReturn(hash: string): GoogleReturn {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  return { idToken: p.get("id_token"), state: p.get("state"), error: p.get("error") };
}

/**
 * Google's ID token becomes a session. Supabase Auth checks the signature,
 * that the token was issued to this site's client, and the nonce: a token
 * taken from someone else's address bar is useless without the nonce kept
 * in this browser.
 */
export async function finishGoogleSignIn(idToken: string, nonce: string) {
  try {
    const { error } = await supabase.auth.signInWithIdToken({
      provider: "google",
      token: idToken,
      nonce,
    });
    return !error;
  } catch {
    return false;
  }
}
