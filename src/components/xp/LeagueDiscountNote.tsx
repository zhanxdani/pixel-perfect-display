import { BadgePercent } from "lucide-react";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { formatPrice } from "@/lib/organizer";
import type { LeagueDiscountSnapshot } from "@/lib/leagueRewards";
import { put } from "./text";

const t = staffTexts.leagueDiscounts;

/**
 * The lines of a booking's league discount, as the organizer reads them in
 * the booking, the email and Telegram (spec 10.2): «Скидка лиги Золото −7%:
 * 9 300 сом вместо 10 000». One line per person with a discount; a total when
 * the booking is for more than one person.
 */
function leagueDiscountLines(s: LeagueDiscountSnapshot): string[] {
  const lines = s.lines.map((l) =>
    put(
      put(
        put(put(t.line, "league", ru.xp.leagues[l.league]), "percent", String(l.percent)),
        "price",
        formatPrice(l.discounted_kgs),
      ),
      "old",
      formatPrice(l.price_kgs),
    ),
  );
  if (s.participants > 1)
    lines.push(
      put(
        put(t.total, "price", formatPrice(s.total_discounted_kgs)),
        "old",
        formatPrice(s.total_kgs),
      ),
    );
  return lines;
}

/** The discount in the organizer's booking (the cabinet is Russian). */
export function LeagueDiscountNote({
  snapshot,
  compact = false,
}: {
  snapshot: LeagueDiscountSnapshot;
  compact?: boolean;
}) {
  const lines = leagueDiscountLines(snapshot);
  if (compact)
    return (
      <p
        data-testid="league-discount"
        className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-primary"
      >
        <BadgePercent className="h-4 w-4 shrink-0" aria-hidden />
        {/* A group: its total; one person: the line. */}
        {lines[lines.length - 1]}
      </p>
    );
  return (
    <div
      data-testid="league-discount"
      className="rounded-[12px] border border-primary/30 bg-primary/5 px-4 py-3"
    >
      <p className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-foreground">
        <BadgePercent className="h-4 w-4 shrink-0 text-primary" aria-hidden />
        {t.bookingTitle}
      </p>
      <ul className="mt-1 flex flex-col gap-0.5 text-[14px] text-foreground">
        {lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
      <p className="mt-1 text-[13px] text-muted-foreground">{t.bookingNote}</p>
    </div>
  );
}
