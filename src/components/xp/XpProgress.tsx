import { formatNumberIn, useLang, useT } from "@/i18n";
import { leagueColorVar, leagueEdgeVar, leagueProgress, type LeagueDef } from "@/lib/leagues";
import { cn } from "@/lib/utils";
import { put } from "./text";

type Props = {
  total: number;
  /** The catalog's leagues (the admin may change thresholds); an empty list — spec 6's. */
  leagues: readonly LeagueDef[];
  className?: string;
};

/**
 * The line to the next league (spec 9.1): «▓▓▓░░ до Платины 1 080 XP»; the
 * last league shows «Высшая лига» and a full line.
 */
export function XpProgress({ total, leagues, className }: Props) {
  const t = useT();
  const lang = useLang();
  const { current, next, toNext, ratio } = leagueProgress(total, leagues);
  // Floor: the line is full only in the last league.
  const percent = Math.floor(ratio * 100);
  // «до Платины» needs the name's case (ru genitive, ky dative): the dictionary has it.
  const label = next
    ? put(put(t.xp.toNext, "to", t.xp.toLeague[next.code]), "xp", formatNumberIn(lang, toNext))
    : t.xp.topLeague;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div
        role="progressbar"
        aria-label={t.xp.progress}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={label}
        className="h-2 w-full overflow-hidden rounded-full"
        // The track from the text color: light on a light page, and in a .dark container too.
        style={{ backgroundColor: "color-mix(in oklch, currentColor 10%, transparent)" }}
      >
        <div
          className="h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none"
          style={{
            width: `${percent}%`,
            backgroundColor: leagueColorVar(current.code),
            // Silver and platinum are pale: the edge (≥ 3:1 on the page) keeps the fill visible.
            boxShadow: `inset 0 0 0 1px ${leagueEdgeVar(current.code)}`,
          }}
        />
      </div>
      <p className="text-xs leading-snug opacity-75">{label}</p>
    </div>
  );
}
