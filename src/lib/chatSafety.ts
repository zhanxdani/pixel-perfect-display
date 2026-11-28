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
