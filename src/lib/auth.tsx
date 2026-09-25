import type { Session, User } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";

export type UserRole = "tourist" | "organizer" | "admin";

export type Profile = {
  id: string;
  role: UserRole;
  name: string | null;
  avatar_url: string | null;
  phone: string | null;
  status: string;
};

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

const AuthContext = createContext<AuthState | null>(null);

export const cabinetPath: Record<UserRole, "/account" | "/organizer" | "/admin"> = {
  tourist: "/account",
  organizer: "/organizer",
  admin: "/admin",
};

/** Only allow same-origin relative paths as post-login redirect targets. */
export function safeRedirect(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return undefined;
  return value;
}

export async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, role, name, avatar_url, phone, status")
    .eq("id", userId)
    .maybeSingle();
  if (error) {
    console.error("[auth] failed to load profile", error);
    return null;
  }
  return data as Profile | null;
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

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
