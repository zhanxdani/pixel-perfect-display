import type { Session, User } from "@supabase/supabase-js";
import type React from "react";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { SiteLang } from "@/i18n";
import { routeTo } from "@/i18n";

export type UserRole = "tourist" | "organizer" | "admin";

export type ActiveMode = "tourist" | "organizer";

export type Profile = {
  id: string;
  is_admin: boolean;
  active_mode: ActiveMode;
  /** Id of the user's organizer profile, or null — the user is an organizer iff set. */
  organizer_id: string | null;
  name: string | null;
  avatar_url: string | null;
  phone: string | null;
  status: string;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  profile_completed_at: string | null;
};

/** First name, last name, nickname and a photo (profile_is_complete() in the database). */
/**
 * An account made by Telegram without an email gets tg<id>@users.tourricon.app: a service
 * address nobody reads, never mailed (docs/telegram.md, the privacy policy). Not offered as
 * a contact anywhere.
 */
export function isServiceEmail(email: string | null | undefined): boolean {
  return !!email && /@users\.tourricon\.app$/i.test(email.trim());
}

export function isProfileComplete(profile: Profile | null): boolean {
  return !!profile?.first_name && !!profile.last_name && !!profile.username && !!profile.avatar_url;
}

type AuthState = {
  /** true until the initial session (and profile) has been resolved on the client */
  loading: boolean;
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  signOut: () => Promise<void>;
  /** Re-read the current user's profile row (after the user edits it). */
  refreshProfile: () => Promise<void>;
};

// Keep a single context instance across hot reloads; otherwise a re-evaluated
// module creates a new context that the already-mounted provider doesn't supply.
const globalForAuth = globalThis as unknown as {
  __tourriconAuthContext?: React.Context<AuthState | null>;
};
const AuthContext =
  globalForAuth.__tourriconAuthContext ??
  (globalForAuth.__tourriconAuthContext = createContext<AuthState | null>(null));

/** The mode the interface shows: the organizer mode needs an organizer profile. */
export function shownMode(profile: Profile | null): ActiveMode {
  return profile?.organizer_id && profile.active_mode === "organizer" ? "organizer" : "tourist";
}

/**
 * Cabinet of the current mode. The organizer mode without an organizer
 * profile (signed up as an organizer) leads to /organizer, which sends the
 * user to the onboarding.
 */
/**
 * The cabinet of the active mode. The traveller's cabinet exists in every
 * site language (/en/account, /ky/account); the tour operator's is in
 * Russian only.
 */
export function cabinetPath(
  profile: Profile | null,
  lang: SiteLang = "ru",
): "/account" | "/en/account" | "/ky/account" | "/organizer" {
  if (profile?.active_mode === "organizer") return "/organizer";
  return routeTo(lang, "/account");
}

/** Only allow same-origin relative paths as post-login redirect targets. */
export function safeRedirect(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return undefined;
  return value;
}

export async function fetchProfile(userId: string): Promise<Profile | null> {
  const [profileRes, orgRes] = await Promise.all([
    supabase
      .from("profiles")
      .select(
        "id, is_admin, active_mode, name, avatar_url, phone, status, username, first_name, last_name, profile_completed_at",
      )
      .eq("id", userId)
      .maybeSingle(),
    supabase.rpc("current_organizer_id"),
  ]);
  if (profileRes.error || !profileRes.data) {
    if (profileRes.error) console.error("[auth] failed to load profile", profileRes.error);
    return null;
  }
  const d = profileRes.data;
  return {
    ...d,
    active_mode: d.active_mode === "organizer" ? "organizer" : "tourist",
    organizer_id: (orgRes.data as string | null) ?? null,
  };
}

export function emailRedirectUrl(path: string) {
  return `${window.location.origin}${path}`;
}

export async function resendConfirmation(email: string) {
  return supabase.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: emailRedirectUrl("/login") },
  });
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  useEffect(() => {
    let active = true;
    let currentUserId: string | null | undefined;
    let profileRequest: Promise<Profile | null> = Promise.resolve(null);

    const apply = async (next: Session | null) => {
      const nextUserId = next?.user.id ?? null;
      setSession(next);
      if (nextUserId !== currentUserId) {
        currentUserId = nextUserId;
        profileRequest = nextUserId ? fetchProfile(nextUserId) : Promise.resolve(null);
      }
      const p = await profileRequest;
      if (!active || currentUserId !== nextUserId) return;
      setProfile(p);
      setLoading(false);
    };

    // Subscribe first so no event between getSession() and subscribe is lost.
    // Supabase calls into the callback while holding its auth lock, so defer
    // any further supabase calls out of it.
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      // Mark as loading synchronously on user change so that pages navigating
      // right after sign-in wait for the new profile instead of seeing stale state.
      if ((next?.user.id ?? null) !== currentUserId) setLoading(true);
      setTimeout(() => void apply(next), 0);
    });
    void supabase.auth.getSession().then(({ data }) => apply(data.session));

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  const userId = session?.user.id ?? null;
  const refreshProfile = useCallback(async () => {
    if (!userId) return;
    const p = await fetchProfile(userId);
    if (p) setProfile(p);
  }, [userId]);

  return (
    <AuthContext.Provider
      value={{ loading, session, user: session?.user ?? null, profile, signOut, refreshProfile }}
    >
      {children}
    </AuthContext.Provider>
  );
}

const fallbackAuth: AuthState = {
  loading: true,
  session: null,
  user: null,
  profile: null,
  signOut: async () => {
    await supabase.auth.signOut();
  },
  refreshProfile: async () => {},
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    // Can happen transiently during hot reload; render a loading state instead of crashing.
    if (import.meta.env.DEV) console.warn("[auth] useAuth called outside <AuthProvider>");
    return fallbackAuth;
  }
  return ctx;
}
