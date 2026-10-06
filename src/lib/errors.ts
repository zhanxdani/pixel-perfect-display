/**
 * Errors from database functions start with a stable code, then the Russian
 * text: «own_tour_booking: Нельзя оставить заявку на собственный тур». The
 * code is for translating the error (all codes: docs/i18n.md); `hint` still
 * carries the older, per-function code.
 */

const CODED = /^([a-z][a-z0-9_]*): ([\s\S]*)$/;

type DbError = { message?: string | null; hint?: string | null } | null | undefined;

/** The stable code of a database error, or null if the message has none. */
export function errorCode(error: unknown): string | null {
  const m = CODED.exec((error as DbError)?.message ?? "");
  return m ? m[1]! : null;
}

/** The error's text for people, without the code. */
export function errorText(error: unknown): string {
  const message = (error as DbError)?.message ?? "";
  const m = CODED.exec(message);
  return m ? m[2]! : message;
}
