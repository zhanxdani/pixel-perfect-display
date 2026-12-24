import { useEffect } from "react";
import { useAuth } from "@/lib/auth";
import { isMissingFunction, rpc } from "@/lib/rpc";

/**
 * The invitation link /u/<ник>?ref=1 (docs/xp.md, «Приглашения»), and the
 * same on an achievement's page, /u/<ник>/a/<код>?ref=1: the page remembers the inviter's nick in this browser, and the first signed-in
 * page after the sign-up sends it once — set_invited_by(nick). The database
 * decides: once, only in the first 24 hours of the account, not oneself. The
 * nick survives the sign-in and the sign-up, Google's and Telegram's round
 * trips included: they come back to this origin.
 */
const KEY = "tourricon:invite";
/** An invitation older than this is forgotten: the account would be too old anyway. */
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

/** ?ref=1 in the address: the link invites. */
export const parseInviteSearch = (s: Record<string, unknown>): { ref?: 1 } =>
  s["ref"] === 1 || s["ref"] === "1" ? { ref: 1 } : {};

type Stored = { nick: string; at: number };

export function rememberInvite(nick: string) {
  const clean = nick.trim().replace(/^@/, "").toLowerCase();
  if (!clean || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ nick: clean, at: Date.now() }));
  } catch {
    // Private mode: the invitation simply does not count.
  }
}

export function pendingInvite(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Stored>;
    if (typeof v.nick !== "string" || typeof v.at !== "number" || Date.now() - v.at > KEEP_MS) {
      window.localStorage.removeItem(KEY);
      return null;
    }
    return v.nick;
  } catch {
    return null;
  }
}

export function forgetInvite() {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing kept.
  }
}

/** Sends the remembered invitation; true when the database wrote it. */
export async function claimInvite(): Promise<boolean> {
  const nick = pendingInvite();
  if (!nick) return false;
  try {
    const ok = await rpc<boolean>("set_invited_by", { p_nick: nick });
    forgetInvite();
    return ok === true;
  } catch (e) {
    // The database answered with an error (not the missing function): the
    // link failed for good. No answer at all (offline, a network error) or the
    // function not applied yet: kept for the next page.
    if (isDatabaseError(e) && !isMissingFunction(e)) forgetInvite();
    return false;
  }
}

/** An error the database sent (PostgREST or Postgres code), not a failed request. */
const isDatabaseError = (e: unknown): boolean =>
  typeof (e as { code?: unknown } | null)?.code === "string" && (e as { code: string }).code !== "";

let sending: string | null = null;

/** Mounted once (__root): sends the invitation as soon as somebody is signed in. */
export function InviteClaim() {
  const { user, profile } = useAuth();
  const uid = user?.id ?? null;
  const ready = !!profile;
  useEffect(() => {
    if (!uid || !ready || sending === uid || !pendingInvite()) return;
    sending = uid;
    void claimInvite().finally(() => {
      sending = null;
    });
  }, [uid, ready]);
  return null;
}
