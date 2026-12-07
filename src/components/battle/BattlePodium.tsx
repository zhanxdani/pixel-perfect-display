import { Crown } from "lucide-react";
import { useRef, type CSSProperties } from "react";
import { Odometer } from "@/components/battle/Odometer";
import { count, formatNumberIn, UNITS, useLang, useT } from "@/i18n";
import { useFlip } from "@/hooks/use-flip";
import type { BattleFeedRegion } from "@/lib/battleFeed";
import { cn } from "@/lib/utils";

/** The step's height by rank, in px; the tallest is the box of every step. */
const STEP = [96, 68, 48] as const;
/** Second, first, third: the leader stands in the middle. */
const SLOTS = [1, 0, 2] as const;
const STEP_TONE = [
  "bg-[linear-gradient(180deg,var(--battle-gold),oklch(0.7_0.14_75))] text-battle-gold-foreground",
  "bg-[linear-gradient(180deg,oklch(0.86_0.015_220),oklch(0.68_0.02_225))] text-[oklch(0.25_0.02_230)]",
  "bg-[linear-gradient(180deg,oklch(0.7_0.1_55),oklch(0.55_0.1_50))] text-white",
] as const;

/**
 * The three best regions. Each stands on a step as high as its place; when
 * the places change, the columns swap by FLIP and the steps grow or sink by
 * scaleY — transforms only, the block keeps its height (h-[196px]).
 */
export function BattlePodium({
  regions,
  className,
}: {
  /** In place order (get_battle_feed). */
  regions: BattleFeedRegion[];
  className?: string | undefined;
}) {
  const lang = useLang();
  const t = useT().battle;
  const ref = useRef<HTMLOListElement>(null);
  const top = regions.filter((r) => r.points > 0).slice(0, 3);
  const slots = SLOTS.map((rank) => ({ rank, r: top[rank] }));
  useFlip(ref, slots.map((s) => s.r?.code ?? "-").join(","));

  return (
    <ol
      ref={ref}
      className={cn("grid h-[196px] grid-cols-3 items-end gap-2", className)}
      data-testid="battle-podium"
      aria-label={t.live.podium}
    >
      {top.length === 0 ? (
        <li className="col-span-3 self-center text-center text-[14px] text-arena-muted">
          {t.noPoints}
        </li>
      ) : (
        slots.map(({ rank, r }) =>
          r ? (
            <li
              key={r.code}
              data-flip={r.code}
              data-rank={rank + 1}
              aria-label={`${rank + 1}. ${t.short[r.code]}, ${count(lang, r.points, UNITS.point)}`}
              className="relative flex h-full min-w-0 flex-col justify-end"
            >
              <div
                className="flex flex-col items-center px-0.5 pb-2 text-center transition-transform duration-[900ms] ease-[var(--ease-out)] motion-reduce:transition-none"
                style={{ transform: `translateY(${STEP[0] - STEP[rank]!}px)` }}
                aria-hidden
              >
                <Crown
                  className={cn(
                    "h-5 w-5 text-battle-gold",
                    rank === 0 ? "battle-podium-crown fill-current" : "invisible",
                  )}
                />
                <span className="max-w-full truncate text-[13px] max-[360px]:text-[11.5px] max-[360px]:tracking-tight font-bold leading-tight text-arena-text sm:text-[14px]">
                  {t.short[r.code]}
                </span>
                <span className="text-[17px] font-extrabold leading-tight text-white sm:text-[19px]">
                  <Odometer text={formatNumberIn(lang, r.points)} />
                </span>
                <span className="max-w-full truncate text-[11px] leading-tight text-arena-muted">
                  {count(lang, r.participants, UNITS.participant)}
                </span>
              </div>
              <div className="relative shrink-0" style={{ height: STEP[0] }} aria-hidden>
                <div
                  className={cn(
                    "absolute inset-0 origin-bottom rounded-t-[12px] rounded-b-[4px] transition-transform duration-[900ms] ease-[var(--ease-out)] motion-reduce:transition-none",
                    STEP_TONE[rank],
                  )}
                  style={{ transform: `scaleY(${STEP[rank]! / STEP[0]})` } as CSSProperties}
                />
                <span
                  className={cn(
                    "absolute inset-x-0 bottom-0 grid place-items-start justify-center pt-1.5 text-[20px] font-extrabold",
                    STEP_TONE[rank].split(" ").at(-1),
                  )}
                  style={{ height: STEP[rank] }}
                >
                  {rank + 1}
                </span>
              </div>
            </li>
          ) : (
            <li key={`empty-${rank}`} aria-hidden />
          ),
        )
      )}
    </ol>
  );
}
