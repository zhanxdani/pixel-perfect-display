// The reasons a moderator rejects a tour for (docs/moderators.md, «Причины
// отказа»): the short titles telegram-notify and booking-emails put into
// «Тур не прошёл модерацию», and the step of the organizer's form each one
// leads to. The list is _tour_rejection_codes() in
// supabase/migrations/20261201100000_cc_tour_rejection.sql; the site's own
// copy, with the hints «как исправить», is src/lib/tourRejection.ts and
// tourEditor.rejection in src/i18n. Kyrgyz: to be proofread by a native speaker.

export type RejectionLang = "ru" | "en" | "ky";

export type RejectionCode =
  | "no_program"
  | "photos"
  | "description"
  | "price"
  | "included"
  | "contacts"
  | "misleading_title"
  | "wrong_kind_place"
  | "translation"
  | "duplicate"
  | "rules"
  | "other";

/** The step of the form (?step=, docs/tour-wizard.md), «translation» — the translation tab. */
export const REJECTION_STEP: Record<RejectionCode, string | null> = {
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

export const REJECTION_TITLES: Record<RejectionLang, Record<RejectionCode, string>> = {
  ru: {
    no_program: "Нет программы по дням",
    photos: "Мало фото или они плохого качества",
    description: "Описание короткое или непонятное",
    price: "Цена не указана или непонятна",
    included: "Не указано, что входит в цену",
    contacts: "Контакты в тексте",
    misleading_title: "Название вводит в заблуждение",
    wrong_kind_place: "Неверный вид тура или место",
    translation: "Перевод неполный или неверный",
    duplicate: "Такой тур уже есть",
    rules: "Нарушает правила платформы",
    other: "Другое",
  },
  en: {
    no_program: "No day-by-day program",
    photos: "Too few photos, or poor ones",
    description: "The description is too short or unclear",
    price: "The price is missing or unclear",
    included: "What the price includes is not stated",
    contacts: "Contacts in the text",
    misleading_title: "The title is misleading",
    wrong_kind_place: "Wrong tour type or place",
    translation: "The translation is incomplete or wrong",
    duplicate: "This tour is already on the site",
    rules: "Breaks the platform's rules",
    other: "Other",
  },
  ky: {
    no_program: "Күн боюнча программа жок",
    photos: "Сүрөт аз же сапаты начар",
    description: "Сүрөттөмө кыска же түшүнүксүз",
    price: "Баасы көрсөтүлгөн эмес же түшүнүксүз",
    included: "Баага эмне кирери көрсөтүлгөн эмес",
    contacts: "Тексте байланыштар бар",
    misleading_title: "Аталышы адаштырат",
    wrong_kind_place: "Тур түрү же жери туура эмес",
    translation: "Котормо толук эмес же туура эмес",
    duplicate: "Мындай тур мурунтан бар",
    rules: "Платформанын эрежелерин бузат",
    other: "Башка",
  },
};

/** The codes a job carries that this version knows, in the list's order. */
export function knownCodes(codes: unknown): RejectionCode[] {
  if (!Array.isArray(codes)) return [];
  const all = Object.keys(REJECTION_STEP) as RejectionCode[];
  return all.filter((c) => codes.includes(c));
}

/** The titles of the codes in the recipient's language. */
export function rejectionTitles(codes: unknown, lang: RejectionLang): string[] {
  const titles = REJECTION_TITLES[lang] ?? REJECTION_TITLES.ru;
  return knownCodes(codes).map((c) => titles[c]);
}

/**
 * «Исправить»: the organizer's form at the step of the first reason that has
 * one (the cabinet has no language prefix: the form follows the site's
 * remembered language, docs/tour-wizard.md).
 */
export function fixTourUrl(siteUrl: string, tourId: string, codes: unknown): string {
  const base = `${siteUrl.replace(/\/+$/, "")}/organizer/tours/${encodeURIComponent(tourId)}/edit`;
  const step = knownCodes(codes)
    .map((c) => REJECTION_STEP[c])
    .find(Boolean);
  if (!step) return base;
  return step === "translation" ? `${base}?tab=translation` : `${base}?step=${step}`;
}
