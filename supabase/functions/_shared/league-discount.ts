// The league discount of a booking in the organizer's «new booking» and its
// reminders (docs/xp.md, «Награды»): one line per person with a discount,
// «Скидка лиги Золото −7%: 9 300 сом вместо 10 000», and a total when the
// booking is for more than one person. The queue trigger
// booking_queue_league_discount (20261207150000_cc_xp_rewards.sql) puts the
// booking's snapshot and the leagues' names into the job's data; the email
// (booking-emails/templates.ts) and Telegram (telegram-notify/templates.ts)
// read it here, so both say the same.

type Lang = "ru" | "en" | "ky";

export type LeagueDiscountData =
  | {
      participants?: number;
      lines?: { league?: string; percent?: number; price_kgs?: number; discounted_kgs?: number }[];
      total_kgs?: number;
      total_discounted_kgs?: number;
      league_names?: Record<string, Record<string, string> | undefined>;
    }
  | null
  | undefined;

const L: Record<
  Lang,
  {
    line: (league: string, percent: number, price: string, old: string) => string;
    total: (price: string, old: string) => string;
  }
> = {
  ru: {
    line: (league, percent, price, old) =>
      `Скидка лиги ${league} −${percent}%: ${price} сом вместо ${old}`,
    total: (price, old) => `Итого со скидками лиг: ${price} сом вместо ${old}`,
  },
  en: {
    line: (league, percent, price, old) =>
      `League discount ${league} −${percent}%: ${price} som instead of ${old}`,
    total: (price, old) => `Total with league discounts: ${price} som instead of ${old}`,
  },
  ky: {
    line: (league, percent, price, old) =>
      `Лига арзандатуусу ${league} −${percent}%: ${old} ордуна ${price} сом`,
    total: (price, old) => `Лига арзандатуулары менен баары: ${old} ордуна ${price} сом`,
  },
};

const money = (n: number) => new Intl.NumberFormat("ru-RU").format(n);

/** The lines of the discount; none when the booking has no discount. */
export function leagueDiscountLines(d: LeagueDiscountData, lang: Lang): string[] {
  if (!d || !Array.isArray(d.lines)) return [];
  const total = Number(d.total_kgs);
  const discounted = Number(d.total_discounted_kgs);
  if (!Number.isFinite(total) || !Number.isFinite(discounted) || discounted >= total) return [];
  const t = L[lang] ?? L.ru;
  const lines = d.lines
    .filter((l) => l && typeof l.percent === "number" && l.percent > 0)
    .map((l) => {
      const code = String(l.league ?? "");
      const names = d.league_names?.[code];
      const name = names?.[lang] ?? names?.["ru"] ?? code;
      return t.line(
        name,
        l.percent ?? 0,
        money(Number(l.discounted_kgs)),
        money(Number(l.price_kgs)),
      );
    });
  if (!lines.length) return [];
  if ((d.participants ?? 1) > 1) lines.push(t.total(money(discounted), money(total)));
  return lines;
}
