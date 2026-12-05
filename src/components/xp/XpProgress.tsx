import { formatNumberIn, useLang, useT } from "@/i18n";
import {
  DEFAULT_LEAGUES,
  leagueColorVar,
  leagueFgVar,
  leagueProgress,
  type LeagueDef,
} from "@/lib/leagues";
import { cn } from "@/lib/utils";

type Props = {
  total: number;
  /** The catalog's leagues (the admin may change thresholds); spec section 6 until it loads. */
  leagues?: readonly LeagueDef[];
  className?: string;
};

/**
 * The line to the next league (spec 9.1): «▓▓▓░░ до Платины 1 080 XP»; the
 * last league shows «Высшая лига» and a full line.
 */
export function XpProgress({ total, leagues = DEFAULT_LEAGUES, className }: Props) {
  const t = useT();
  const lang = useLang();
  const { current, next, toNext, ratio } = leagueProgress(total, leagues);
  // Floor: the line is full only in the last league.
  const percent = Math.floor(ratio * 100);
  // «до Платины» needs the name's case (ru genitive, ky dative): the dictionary has it.
  const label = next
    ? t.xp.toNext
        .replace("{to}", t.xp.toLeague[next.code])
        .replace("{xp}", formatNumberIn(lang, toNext))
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
        className="h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none"
          style={{
            width: `${percent}%`,
            backgroundColor: leagueColorVar(current.code),
            // Silver and platinum are pale: a thin edge keeps the fill visible on the track.
            boxShadow: `inset 0 0 0 1px color-mix(in oklch, ${leagueFgVar(current.code)} 22%, transparent)`,
          }}
        />
      </div>
      <p className="text-xs leading-snug text-muted-foreground">{label}</p>
    </div>
  );
}
