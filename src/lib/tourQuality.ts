/**
 * «Проверка перед модерацией» (docs/moderators.md, «Подсказки в редакторе»):
 * plain rules over the tour's form. Hints only — nothing here stops a save or
 * a submit; a warning is what a moderator would most likely send back, a tip
 * is what makes a tour sell better.
 */
export type QualityLevel = "warn" | "tip";
export type QualityHintId =
  | "testTitle"
  | "dayTitle"
  | "titleCaps"
  | "fewPhotos"
  | "morePhotos"
  | "noShort"
  | "shortDescription"
  | "noProgram"
  | "noPlaces"
  | "noIncluded"
  | "noBring"
  | "lowPrice";
export type QualityHint = { id: QualityHintId; level: QualityLevel };

export type TourForQuality = {
  title: string;
  short_description: string;
  description: string;
  duration_hours: string;
  price_kgs: string;
  included: string;
  what_to_bring: string;
  days: { title: string; description: string }[];
  photos: string[];
  location_ids: string[];
};

/** «Тест», «test», «тестовый», «проба», «demo» as a word of the title. */
const TEST_WORD = /(^|[^\p{L}])(тест\p{L}*|test\p{L}*|проба|demo|sample)([^\p{L}]|$)/iu;
/** A day of a program: «Day 3: …», «День 2 —», «3-күн», «2 день». */
const DAY_TITLE = /^\s*((day|день|күн)\s*\d+|\d+\s*[-‑]?\s*(day|день|күн))\b/iu;

export function tourQuality(t: TourForQuality, opts: { abroad?: boolean } = {}): QualityHint[] {
  const hints: QualityHint[] = [];
  const add = (id: QualityHintId, level: QualityLevel) => hints.push({ id, level });
  const title = t.title.trim();
  if (title && TEST_WORD.test(title)) add("testTitle", "warn");
  if (title && DAY_TITLE.test(title)) add("dayTitle", "warn");
  const letters = title.replace(/[^\p{L}]/gu, "");
  if (letters.length >= 8 && letters === letters.toUpperCase() && letters !== letters.toLowerCase())
    add("titleCaps", "tip");
  if (t.photos.length < 3) add("fewPhotos", "warn");
  else if (t.photos.length < 5) add("morePhotos", "tip");
  if (t.short_description.trim().length < 40) add("noShort", "warn");
  if (t.description.trim().length < 150) add("shortDescription", "tip");
  const hours = Number(t.duration_hours || 0);
  const program = t.days.some((d) => d.title.trim() || d.description.trim());
  if (hours > 24 && !program) add("noProgram", "warn");
  if (!opts.abroad && t.location_ids.length === 0) add("noPlaces", "warn");
  if (!t.included.trim()) add("noIncluded", "tip");
  if (!t.what_to_bring.trim()) add("noBring", "tip");
  const price = Number(t.price_kgs || 0);
  if (price > 0 && price < 500) add("lowPrice", "tip");
  // Warnings first.
  return [...hints.filter((h) => h.level === "warn"), ...hints.filter((h) => h.level === "tip")];
}

/** The tour as the site shows it (the moderation screen) in the form's shape. */
export function qualityOfPublicTour(p: {
  title: string;
  short_description: string | null;
  description: string | null;
  duration_hours: number | null;
  price_kgs: number;
  included: string[];
  what_to_bring: string[];
  days: { title: string | null; description: string | null }[];
  photos: string[];
  locations: string[];
}): TourForQuality {
  return {
    title: p.title,
    short_description: p.short_description ?? "",
    description: p.description ?? "",
    duration_hours: p.duration_hours ? String(p.duration_hours) : "",
    price_kgs: String(p.price_kgs),
    included: p.included.join("\n"),
    what_to_bring: p.what_to_bring.join("\n"),
    days: p.days.map((d) => ({ title: d.title ?? "", description: d.description ?? "" })),
    photos: p.photos,
    // Place names stand in for ids: only whether there are any matters.
    location_ids: p.locations,
  };
}
