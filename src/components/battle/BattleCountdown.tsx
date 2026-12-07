import { useEffect, useState } from "react";
import { Odometer } from "@/components/battle/Odometer";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";

const two = (n: number) => String(n).padStart(2, "0");

/**
 * Days, hours, minutes and seconds to the season's end, on rolling drums. The
 * clock is the visitor's: the server draws the boxes with «--» and the browser
 * fills them after hydration — the same geometry, nothing moves. While `live`
 * is false (off screen, a hidden tab) the clock does not tick.
 */
export function BattleCountdown({
  endsAt,
  live,
  size = "md",
  fill,
  className,
}: {
  endsAt: string;
  live: boolean;
  size?: "md" | "sm";
  /** Four equal boxes across the row (phones). */
  fill?: boolean;
  className?: string | undefined;
}) {
  const t = useT().battle.live;
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!live) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [live]);

  const left = now === null ? null : Math.max(0, Math.floor((Date.parse(endsAt) - now) / 1000));
  const units: [string, number | null][] = [
    [t.days, left === null ? null : Math.floor(left / 86_400)],
    [t.hours, left === null ? null : Math.floor(left / 3600) % 24],
    [t.minutes, left === null ? null : Math.floor(left / 60) % 60],
    [t.seconds, left === null ? null : left % 60],
  ];
  return (
    <div
      className={cn("battle-cd", className)}
      data-size={size}
      data-fill={fill || undefined}
      data-testid="battle-countdown"
      role="timer"
      aria-label={t.untilEnd}
    >
      {units.map(([label, value]) => (
        <div key={label} className="battle-cd-unit">
          <span className="battle-cd-num">
            {value === null ? <span aria-hidden>--</span> : <Odometer text={two(value)} />}
          </span>
          <span className="battle-cd-label">{label}</span>
        </div>
      ))}
    </div>
  );
}
