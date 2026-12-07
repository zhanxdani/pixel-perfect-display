import { cn } from "@/lib/utils";

/**
 * The battle's icon, «Столкновение»: two balls — two regions — have met, a
 * spark between them. A 24 × 24 grid and a 2 px line, like the site's other
 * icons (lucide); the spark is the only coloured stroke (`plain` — the text's
 * colour, for the spark button). Inside a link or a button under the mouse the
 * balls part and collide and the spark flashes (battle.css); `play` runs it
 * once without the mouse.
 */
export function BattleIcon({
  className,
  plain,
  play,
}: {
  className?: string | undefined;
  plain?: boolean | undefined;
  play?: boolean | undefined;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      data-plain={plain || undefined}
      data-play={play || undefined}
      className={cn("battle-icon h-5 w-5", className)}
    >
      <circle className="bi-l" cx="7.2" cy="14.6" r="4.7" fill="currentColor" stroke="none" />
      <circle className="bi-r" cx="16.8" cy="14.6" r="3.7" />
      <g className="bi-spark">
        <path d="M12 7.4V4" />
        <path d="M9.2 8.2 7.4 5.9" />
        <path d="M14.8 8.2l1.8-2.3" />
      </g>
    </svg>
  );
}
