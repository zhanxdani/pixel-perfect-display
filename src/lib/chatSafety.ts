import { dictionary, type SiteLang } from "@/i18n";
import { errorCode } from "@/lib/errors";

/*
 * Warnings under a risky message (docs/chat-safety.md). The database finds
 * the risk (_chat_flags in supabase/migrations/20261127235000_cc_chat_safety.sql)
 * and sends it with each of the other side's messages; here it becomes at most
 * two warnings, the gravest first. The wording about money differs: in a
 * booking's chat the operator is paid directly, between friends a request for
 * money is how a stolen account works.
 */

export type ChatKind = "booking" | "friend";
export type ChatFlag = "link" | "card" | "crypto" | "code" | "money" | "away" | "staff";
export type ChatWarning =
  "code" | "staff" | "crypto" | "payBooking" | "payFriend" | "link" | "away";

const MAX = 2;

export function chatWarnings(flags: readonly string[] | undefined, kind: ChatKind): ChatWarning[] {
  if (!flags?.length) return [];
  const has = (f: ChatFlag) => flags.includes(f);
  const out: ChatWarning[] = [];
  if (has("code")) out.push("code");
  if (has("staff")) out.push("staff");
  if (has("crypto")) out.push("crypto");
  if (has("card") || has("money")) out.push(kind === "booking" ? "payBooking" : "payFriend");
  if (has("link")) out.push("link");
  if (has("away")) out.push("away");
  return out.slice(0, MAX);
}

/* ---------------- what the database refused (шаг 3) ---------------- */

/**
 * A message the database did not store: a word from the team's list (its
 * category) or the same text to many people («mass»). The send functions
 * answer {blocked} instead of an error, so that the attempt is counted.
 */
export class ChatBlocked extends Error {
  constructor(readonly reason: string) {
    super(`chat_blocked: ${reason}`);
    this.name = "ChatBlocked";
  }
}

/** The send function's answer: the message, or the refusal as an error. */
export function sentOrBlocked<T>(answer: T | { blocked: string }): T {
  if (answer && typeof answer === "object" && "blocked" in answer)
    throw new ChatBlocked(String(answer.blocked));
  return answer as T;
}

/** Refusals both chats share, in the page's language; null — not one of them. */
export function chatSafetyError(error: unknown, lang: SiteLang): string | null {
  const t = dictionary(lang).chatSafety;
  if (error instanceof ChatBlocked) {
    if (error.reason === "mass") return t.blocked.mass;
    const key = (Object.keys(t.blocked) as (keyof typeof t.blocked)[]).find(
      (k) => k === error.reason && k !== "mass",
    );
    return `${t.blocked[key ?? "other"]} ${t.blockedNote}`;
  }
  switch (errorCode(error)) {
    case "chat_restricted":
      return t.restrictedError;
    case "chat_new_account_limit":
      return t.newAccount;
    default:
      return null;
  }
}
