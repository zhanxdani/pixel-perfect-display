import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { emailRedirectUrl, safeRedirect } from "@/lib/auth";

/**
 * Sign-in with Google.
 *
 * Google sends the user back to /login with the session in the URL. What the
 * user chose before leaving (the starting mode on /register) is kept in
 * localStorage for that trip: a new organizer then goes to the organizer
 * setup. The database needs nothing else — Google confirms the email and
 * passes the name, and a new account starts as a traveller.
 */
export type OAuthIntent = { mode: "tourist" | "organizer"; at: number };

const INTENT_KEY = "tourricon:oauth-intent";
const INTENT_TTL_MS = 15 * 60 * 1000;

export async function signInWithGoogle({
  mode = "tourist",
  redirect,
}: { mode?: OAuthIntent["mode"]; redirect?: string | undefined } = {}) {
  try {
    const intent: OAuthIntent = { mode, at: Date.now() };
    localStorage.setItem(INTENT_KEY, JSON.stringify(intent));
  } catch {
    // Storage blocked: the user simply lands in their cabinet.
  }
  const back = safeRedirect(redirect);
  return supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: emailRedirectUrl(back ? `/login?redirect=${encodeURIComponent(back)}` : "/login"),
    },
  });
}

/** The intent saved before going to Google, if it is fresh. */
export function readOAuthIntent(): OAuthIntent | null {
  try {
    const raw = localStorage.getItem(INTENT_KEY);
    if (!raw) return null;
    const intent = JSON.parse(raw) as OAuthIntent;
    return Date.now() - intent.at < INTENT_TTL_MS ? intent : null;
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

/** Whether Google sign-in is enabled for the project (the button hides otherwise). */
export function useGoogleEnabled() {
  return useQuery({
    queryKey: ["auth-settings", "google"],
    staleTime: 10 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      const url = import.meta.env["VITE_SUPABASE_URL"] as string | undefined;
      const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined;
      if (!url || !key) return false;
      const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } });
      if (!res.ok) return false;
      const settings = (await res.json()) as { external?: Record<string, boolean> };
      return settings.external?.["google"] === true;
    },
  });
}
