/**
 * Database errors in the page's language (docs/i18n.md, «Коды ошибок»).
 *
 * Every error a person can see starts with a stable code («own_tour_booking:
 * Нельзя оставить заявку на собственный тур»). Russian pages keep showing the
 * messages they always did (per-function maps by `hint`); English and Kyrgyz
 * translate by the code, then by the hint, then fall back to a generic text.
 */
import { dictionary, type Dict, type SiteLang } from "@/i18n";
import { errorCode } from "@/lib/errors";
import type { DbErrorCode } from "@/types/i18n";

/**
 * Kyrgyz texts of the codes a visitor can meet on the Kyrgyz site: sign-in,
 * requests, reviews, reports, contests. The tour operator's cabinet and the
 * admin panel are Russian only; a code missing here shows the Russian text.
 */

/** The codes whose text is in xpClaims.errors, in every language. */
export type XpClaimErrorCode = Extract<DbErrorCode, keyof Dict["xpClaims"]["errors"]>;

const GENERIC: Record<SiteLang, string> = {
  ru: "Что-то пошло не так. Попробуйте ещё раз.",
  en: "Something went wrong. Please try again.",
  ky: "Бир нерсе туура эмес болуп калды. Кайра аракет кылыңыз.",
};

/** The text of a stable error code in a language other than Russian, if there is one. */
export function dbErrorByCode(lang: SiteLang, error: unknown): string | null {
  if (lang === "ru") return null;
  const code = errorCode(error);
  if (!code) return null;
  // The texts come with their language (dbErrors.en.ts, dbErrors.ky.ts).
  const { dbErrors, xpClaims } = dictionary(lang);
  const hikeClaims: Partial<Record<string, string>> = xpClaims.errors;
  return dbErrors[code as DbErrorCode] || hikeClaims[code] || null;
}

/**
 * The message for a database error: Russian — by hint (as always); other
 * languages — by the stable code, then by the hint, then a generic text.
 */
export function dbErrorMessage(
  error: unknown,
  lang: SiteLang,
  byHint: Readonly<Record<string, string>>,
  generic: string = GENERIC[lang],
): string {
  const hint = (error as { hint?: string } | null)?.hint ?? "";
  if (lang === "ru") return byHint[hint] ?? generic;
  return dbErrorByCode(lang, error) || byHint[hint] || generic;
}
