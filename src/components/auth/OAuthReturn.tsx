import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { loadDictionary } from "@/i18n";
import { cabinetPath, useAuth, type Profile } from "@/lib/auth";
import { clearOAuthIntent, oauthLanding, readOAuthIntent, type OAuthIntent } from "@/lib/oauth";

/** Where to go after signing in with Google. */
export function oauthTarget(intent: OAuthIntent | null, profile: Profile) {
  if (intent?.redirect) return intent.redirect;
  if (intent?.mode === "organizer" && !profile.organizer_id) return "/organizer/onboarding";
  return cabinetPath(profile, intent?.lang ?? "ru");
}

/**
 * Back from Google on the site: Supabase returns to the home page with the
 * session, and this sends the user on (see src/lib/oauth.ts). Does nothing on
 * ordinary page loads.
 */
export function OAuthReturn() {
  const { loading, user, profile } = useAuth();
  const navigate = useNavigate();
  const done = useRef(false);

  useEffect(() => {
    if (done.current || !oauthLanding.returned || loading) return;
    const intent = readOAuthIntent();
    if (!intent) return;
    if (user && profile) {
      done.current = true;
      clearOAuthIntent();
      void navigate({ href: oauthTarget(intent, profile), replace: true });
    } else if (!user && oauthLanding.error) {
      done.current = true;
      clearOAuthIntent();
      void loadDictionary(intent.lang ?? "ru").then(
        (texts) => toast.error(texts.auth.google.cancelled),
        () => undefined,
      );
      // Supabase returns the refusal in the query and in the fragment: the
      // address goes back to the plain page, so a reload or a shared link
      // does not carry it.
      void navigate({ href: window.location.pathname, replace: true });
    }
  }, [loading, user, profile, navigate]);

  return null;
}
