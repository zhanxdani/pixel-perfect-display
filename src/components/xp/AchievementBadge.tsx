import { Lock } from "lucide-react";
import { useT } from "@/i18n";
import { rarityColorVar, type AchievementRarity } from "@/lib/leagues";
import { cn } from "@/lib/utils";
import { achievementIcon } from "./achievementIcons";
import { put } from "./text";

const SIZES = { sm: 40, md: 56, lg: 80 } as const;

type Props = {
  /** The achievement's code (spec section 7); an unknown one shows a generic medal. */
  code: string;
  rarity: AchievementRarity;
  /** Not earned yet: a grey silhouette, `title` is its condition (spec 9.2). */
  locked?: boolean;
  size?: keyof typeof SIZES;
  /** The name when earned, the condition when locked: the tooltip and the accessible name. */
  title: string;
  /** The achievement's name, when `title` is its condition: screen readers hear both. */
  name?: string;
  className?: string;
};

/**
 * An achievement's badge: its icon in the rarity's color and ring — or, while
 * locked, a grey silhouette with a lock and its condition in `title`.
 */
export function AchievementBadge({
  code,
  rarity,
  locked = false,
  size = "md",
  title,
  name,
  className,
}: Props) {
  const t = useT();
  const Icon = achievementIcon(code);
  const px = SIZES[size];
  const color = locked ? "var(--muted-foreground)" : rarityColorVar(rarity);
  const label = locked
    ? name
      ? put(put(t.xp.lockedNamed, "name", name), "title", title)
      : put(t.xp.locked, "title", title)
    : put(put(t.xp.unlocked, "title", title), "rarity", t.xp.rarity[rarity]);
  return (
    <span
      role="img"
      aria-label={label}
      title={title}
      data-achievement={code}
      data-rarity={rarity}
      data-locked={locked ? "true" : undefined}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-full",
        locked ? "border border-dashed" : "border-2",
        className,
      )}
      style={{
        width: px,
        height: px,
        color,
        ...(locked
          ? {
              // From the muted color, not --muted: right on a light page and in a .dark container.
              borderColor: "color-mix(in oklch, var(--muted-foreground) 45%, transparent)",
              backgroundColor: "color-mix(in oklch, var(--muted-foreground) 10%, transparent)",
            }
          : {
              borderColor: color,
              backgroundColor: `color-mix(in oklch, ${color} 12%, transparent)`,
              // Legendary wears a second, thin ring; the gap shows the page through.
              ...(rarity === "legendary"
                ? { outline: `1px solid ${color}`, outlineOffset: 2 }
                : {}),
            }),
      }}
    >
      <Icon
        style={{ width: px * 0.5, height: px * 0.5 }}
        className={locked ? "opacity-80" : undefined}
      />
      {locked && (
        <span
          aria-hidden="true"
          className="absolute -right-0.5 -bottom-0.5 inline-flex items-center justify-center rounded-full border border-border bg-card"
          style={{ width: px * 0.36, height: px * 0.36 }}
        >
          <Lock style={{ width: px * 0.2, height: px * 0.2 }} strokeWidth={2} />
        </span>
      )}
    </span>
  );
}
