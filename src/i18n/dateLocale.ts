/**
 * date-fns locales of the site languages, for the booking calendar.
 * date-fns has no Kyrgyz locale: Kyrgyz uses the Russian one (weeks from
 * Monday) with Kyrgyz month and day names, as in CLDR (Intl "ky").
 */
import type { Locale } from "date-fns";
import { enUS, ru } from "date-fns/locale";
import type { SiteLang } from "@/i18n";

const KY_MONTHS = [
  "январь",
  "февраль",
  "март",
  "апрель",
  "май",
  "июнь",
  "июль",
  "август",
  "сентябрь",
  "октябрь",
  "ноябрь",
  "декабрь",
];
const KY_DAYS = ["жекшемби", "дүйшөмбү", "шейшемби", "шаршемби", "бейшемби", "жума", "ишемби"];
const KY_DAYS_SHORT = ["жк", "дш", "шш", "шр", "бш", "жм", "иш"];

const ky: Locale = {
  ...ru,
  code: "ky",
  localize: {
    ...ru.localize,
    month: (month) => KY_MONTHS[month] ?? "",
    day: (day, options) =>
      (options?.width === "short" || options?.width === "narrow" ? KY_DAYS_SHORT : KY_DAYS)[day] ??
      "",
  },
};

export const DATE_LOCALES: Record<SiteLang, Locale> = { ru, en: enUS, ky };

/** The chosen date in the booking form: «5 октября 2026, понедельник». */
export const LONG_DATE_FORMAT: Record<SiteLang, string> = {
  ru: "d MMMM yyyy, EEEE",
  en: "EEEE, MMMM d, yyyy",
  ky: "yyyy-'ж.', d-MMMM, EEEE",
};
