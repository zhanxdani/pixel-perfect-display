/**
 * The next edition of the Privacy Policy and the Terms of Use
 * (docs/chat-safety.md, «Новая редакция»): announced in advance with a
 * banner, in force from this day in Bishkek. Until then the policy pages show
 * what it adds apart («С 5 декабря добавляется»), then as part of the text.
 * The database opens reporting a chat on the same day:
 * chat_reports_from() in supabase/migrations/20261128000000_cc_chat_reports.sql.
 */
export const NEXT_EDITION = "2026-12-05";

/** The banner stays this long after the edition comes into force. */
const BANNER_AFTER_DAYS = 14;
const DAY = 86_400_000;

/** The day the next edition comes into force: midnight in Bishkek (UTC+6). */
export const nextEditionDate = () => new Date(`${NEXT_EDITION}T00:00:00+06:00`);

export function nextEditionInForce(now: Date = new Date()): boolean {
  return now.getTime() >= nextEditionDate().getTime();
}

/** Whether the «the policy changes» banner is still worth showing. */
export function legalBannerDue(now: Date = new Date()): boolean {
  return now.getTime() < nextEditionDate().getTime() + BANNER_AFTER_DAYS * DAY;
}
