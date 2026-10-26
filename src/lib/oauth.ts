import { lovable } from "@/integrations/lovable/index";
import { safeRedirect } from "@/lib/auth";
import { isSiteLang, type SiteLang } from "@/i18n";

/**
 * Sign-in with Google through Lovable Cloud's OAuth broker.
 *
 * On the site itself the browser leaves for Google and comes back to the home
 * page already signed in; in the Lovable preview (an iframe) Google opens in
 * a popup and the session arrives without leaving the page. Either way, what
 * the user chose before (the starting mode on /register, the page to return
 * to) is kept in localStorage for the trip, and <OAuthReturn /> or the caller
 * sends them on: a new organizer to the organizer setup, everyone else back
 * where they came from or to their cabinet.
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
};

const INTENT_KEY = "tourricon:oauth-intent";
const INTENT_TTL_MS = 15 * 60 * 1000;

export type GoogleSignInResult =
  | { status: "redirected" }
  | { status: "signed_in" }
  | { status: "cancelled" }
  | { status: "failed" };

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
  try {
    const intent: OAuthIntent = {
      mode,
      ...(back ? { redirect: back } : {}),
      lang,
      at: Date.now(),
    };
    localStorage.setItem(INTENT_KEY, JSON.stringify(intent));
  } catch {
    // Storage blocked: the user simply lands in their cabinet.
  }

  const result = await lovable.auth.signInWithOAuth("google", {
    redirect_uri: window.location.origin,
  });
  if ("redirected" in result && result.redirected) return { status: "redirected" };
  if (result.error) {
    clearOAuthIntent();
    return { status: /cancel/i.test(result.error.message) ? "cancelled" : "failed" };
  }
  return { status: "signed_in" };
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
 * Whether this page load is the return from the OAuth broker: the URL carried
 * a session or an error. Captured when the module loads, before the Supabase
 * client strips those parameters from the address.
 */
export const oauthLanding: { returned: boolean; error: boolean } = (() => {
  if (typeof window === "undefined") return { returned: false, error: false };
  const href = window.location.href;
  return {
    returned: /[#&?](access_token|code|error)=/.test(href),
    error: /[#&?]error=/.test(href),
  };
})();
