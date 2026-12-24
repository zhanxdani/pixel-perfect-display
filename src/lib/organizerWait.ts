import staffTexts from "@/i18n/staffTexts";

const tw = staffTexts.organizer.home.response;
const DAY_MINUTES = 24 * 60;

/** A time to answer: «45 мин», «3 ч 20 мин», «1 д 4 ч» (ResponseTimeCard, the tour statistics). */
export function formatWait(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return tw.minutes.replace("{n}", String(m));
  if (m < DAY_MINUTES) {
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return [tw.hours.replace("{n}", String(h)), rest ? tw.minutes.replace("{n}", String(rest)) : ""]
      .filter(Boolean)
      .join(" ");
  }
  const d = Math.floor(m / DAY_MINUTES);
  const h = Math.floor((m % DAY_MINUTES) / 60);
  return [tw.days.replace("{n}", String(d)), h ? tw.hours.replace("{n}", String(h)) : ""]
    .filter(Boolean)
    .join(" ");
}
