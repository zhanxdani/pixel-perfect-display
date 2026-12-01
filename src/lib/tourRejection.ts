import type { WizardStep } from "@/lib/ramTips";

/**
 * The reasons a moderator rejects a tour for (docs/moderators.md, «Причины
 * отказа»), in the order the dialog and the organizer see them. The database's
 * list is _tour_rejection_codes() (supabase/migrations/20261201100000_cc_tour_rejection.sql);
 * telegram-notify and booking-emails keep their own titles in
 * supabase/functions/_shared/tour-rejection.ts. Texts: tourEditor.rejection.reasons.
 */
export const REJECTION_CODES = [
  "no_program",
  "photos",
  "description",
  "price",
  "included",
  "contacts",
  "misleading_title",
  "wrong_kind_place",
  "translation",
  "duplicate",
  "rules",
  "other",
] as const;
export type RejectionCode = (typeof REJECTION_CODES)[number];

/** Where the organizer fixes it: a step of the form, the translation tab, or nowhere in particular. */
export const REJECTION_TARGET: Record<RejectionCode, WizardStep | "translation" | null> = {
  no_program: "program",
  photos: "photos",
  description: "program",
  price: "price",
  included: "program",
  contacts: "program",
  misleading_title: "main",
  wrong_kind_place: "main",
  translation: "translation",
  duplicate: null,
  rules: null,
  other: null,
};

/** The codes of a tour this site knows, in the list's order (an older or a newer list may differ). */
export function rejectionCodesOf(value: unknown): RejectionCode[] {
  if (!Array.isArray(value)) return [];
  return REJECTION_CODES.filter((c) => value.includes(c));
}
