import { useRef, type CSSProperties } from "react";
import { Odometer } from "@/components/battle/Odometer";
import { put } from "@/components/xp/text";
import { count, formatNumberIn, UNITS, useT, type SiteLang } from "@/i18n";
import { useFlip } from "@/hooks/use-flip";
import { regionName, regionNameFor, type BattleRegion, type BattleRegionScore } from "@/lib/battle";
import { cn } from "@/lib/utils";

const PLACE_TONE = [
  "bg-[var(--league-gold)] text-[var(--league-gold-fg)]",
  "bg-[var(--league-silver)] text-[var(--league-silver-fg)]",
  "bg-[var(--league-bronze)] text-[var(--league-bronze-fg)]",
] as const;

/**
 * «Гонка областей»: the regions in place order, each with a bar to the
 * leader's points. The bar is one element scaled by scaleX from the left, the
 * points roll, and when places change the rows glide to the new ones (FLIP) —
 * nothing is laid out again per frame. A row is a button: it chooses the
 * region, as on the map; its highlight under the mouse comes at once — a row
 * is as wide as the card, too large a surface for a colour transition.
 */
export function BattleRace({
  lang,
  regions,
  mine,
  active,
  onPick,
}: {
  lang: SiteLang;
  /** In place order. */
  regions: BattleRegionScore[];
  mine: BattleRegion | null;
  active: BattleRegion | null;
  onPick: (code: BattleRegion) => void;
}) {
  const t = useT().battle;
  const ref = useRef<HTMLOListElement>(null);
  useFlip(ref, regions.map((r) => r.code).join(","));
  const max = Math.max(1, ...regions.map((r) => r.points));

  return (
    <ol ref={ref} className="mt-3 flex flex-col" data-testid="battle-regions">
      {regions.map((r) => {
        const scored = r.points > 0;
        return (
          <li key={r.code} data-flip={r.code} data-testid="battle-race-row" className="relative">
            <button
              type="button"
              onClick={() => onPick(r.code)}
              aria-pressed={active === r.code}
              data-region-row={r.code}
              className={cn(
                "press grid w-full grid-cols-[30px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-[14px] px-2 py-2 text-left transition-transform hover:bg-secondary sm:grid-cols-[30px_minmax(0,220px)_minmax(0,1fr)_96px] sm:gap-x-3.5",
                active === r.code && "bg-secondary",
                mine === r.code &&
                  "bg-[color-mix(in_oklch,var(--battle-gold)_16%,var(--card))] shadow-[inset_0_0_0_1.5px_color-mix(in_oklch,var(--battle-gold)_70%,var(--foreground))]",
              )}
            >
              <span
                className={cn(
                  "grid h-[30px] w-[30px] place-items-center rounded-full text-[14px] font-extrabold tabular-nums",
                  scored && r.place <= 3
                    ? PLACE_TONE[r.place - 1]
                    : "bg-muted text-muted-foreground",
                )}
              >
                {scored ? r.place : "—"}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-bold leading-snug text-foreground">
                  {regionName(r, lang)}
                </span>
                <span className="block truncate text-[12px] leading-snug text-muted-foreground">
                  {r.few
                    ? put(t.beFirst, "region", regionNameFor(r, lang))
                    : `${count(lang, r.participants, UNITS.participant)} · ${put(
                        t.avg,
                        "points",
                        formatNumberIn(lang, r.avg),
                      )}`}
                </span>
              </span>
              <span className="text-right text-[16px] font-extrabold tabular-nums text-foreground sm:order-last sm:text-[17px]">
                <Odometer text={formatNumberIn(lang, r.points)} />
              </span>
              <span
                className="battle-bar-track col-span-3 h-1.5 sm:col-span-1 sm:h-3.5"
                aria-hidden
              >
                <span
                  className="battle-bar bg-primary"
                  style={
                    {
                      "--bar": (r.points / max).toFixed(4),
                      opacity: scored ? 1 - Math.min(r.place - 1, 8) * 0.07 : 0,
                    } as CSSProperties
                  }
                />
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
