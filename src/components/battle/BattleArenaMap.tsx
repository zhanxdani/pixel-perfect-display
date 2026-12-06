import { Zap } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { KyrgyzstanMap, mapPoint } from "@/components/battle/KyrgyzstanMap";
import { put } from "@/components/xp/text";
import { formatNumberIn, useLang, useT } from "@/i18n";
import { shortPoints, type BattleRegion } from "@/lib/battle";
import { hotLevel, type BattleHot, type BattleNews, type BattleOvertake } from "@/lib/battleFeed";
import { BATTLE_CITY_CODES, BATTLE_MAP } from "@/lib/battleMap";

/** A region on the arena's map: its place colours it, its points label it. */
export type ArenaRegion = { code: BattleRegion; points: number; place: number };

/**
 * The fill of a region by its place on the arena: the leader the brightest,
 * the last close to the arena itself. Regions without points keep the plain fill.
 */
function placeFill(place: number, of: number): string {
  const pct = Math.round(100 - ((place - 1) / Math.max(1, of - 1)) * 100);
  return `color-mix(in oklch, var(--battle-map-hi) ${pct}%, var(--battle-map-lo))`;
}

const CITIES: readonly BattleRegion[] = BATTLE_CITY_CODES;
/**
 * Where a region's pulse stands: the middle of a city's circle; for an oblast
 * a little above its label (BATTLE_MAP's label point is the region's middle).
 */
const PULSE_AT = Object.fromEntries(
  BATTLE_MAP.regions.map((r) => {
    if (CITIES.includes(r.code)) {
      const m = /^M(\d+) (\d+)/.exec(r.d);
      return [r.code, [Number(m?.[1]) + 40, Number(m?.[2])]];
    }
    return [r.code, [r.label[0], r.label[1] - 40]];
  }),
) as Record<BattleRegion, [number, number]>;

type Burst = { key: string; code: BattleRegion; points: number };

/**
 * The map on the arena (docs/battle.md, «Живая карта»). The drawing is static:
 * what moves are separate elements over it, on CSS keyframes — a pulse where
 * points were earned in the last 24 hours (the fresher, the more visible; a
 * calm dot after a few hours), and, when a poll brings a new award, a flash of
 * its region, three quick rings and «+N», once. «X обогнал Y» pops up over the
 * map for an overtake a poll brought. `live` false — a past season or no feed:
 * the map alone.
 */
export function BattleArenaMap({
  regions,
  hot,
  news,
  live,
  selected,
  highlight,
  onSelect,
  onHover,
  className,
}: {
  regions: ArenaRegion[];
  hot?: BattleHot[] | undefined;
  news?: BattleNews | undefined;
  live: boolean;
  selected?: BattleRegion | undefined;
  highlight?: BattleRegion | undefined;
  onSelect?: ((code: BattleRegion) => void) | undefined;
  onHover?: ((code: BattleRegion | null) => void) | undefined;
  className?: string | undefined;
}) {
  const lang = useLang();
  const t = useT().battle;
  const [bursts, setBursts] = useState<Burst[]>([]);
  const [toast, setToast] = useState<BattleOvertake | null>(null);

  // What the last poll brought: one burst per region, the overtake's toast.
  const tick = news?.tick ?? 0;
  useEffect(() => {
    if (!live || !news || tick === 0) return;
    const sums = new Map<BattleRegion, number>();
    for (const e of news.events) sums.set(e.region, (sums.get(e.region) ?? 0) + e.points);
    const fresh = [...sums].map(([code, points]) => ({ key: `${tick}-${code}`, code, points }));
    if (fresh.length > 0) setBursts((b) => [...b, ...fresh]);
    if (news.overtake) setToast(news.overtake);
    const clear = window.setTimeout(() => {
      setBursts((b) => b.filter((x) => !fresh.some((f) => f.key === x.key)));
    }, 3200);
    const hide = window.setTimeout(() => setToast(null), 5200);
    return () => {
      window.clearTimeout(clear);
      window.clearTimeout(hide);
    };
    // The tick names the answer: its events and overtake come with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, live]);

  const { fills, labels } = useMemo(() => {
    const fills: Partial<Record<BattleRegion, string>> = {};
    const labels: Partial<Record<BattleRegion, string>> = {};
    for (const r of regions) {
      if (r.points > 0) {
        fills[r.code] = placeFill(r.place, regions.length);
        labels[r.code] = shortPoints(lang, r.points, t.kilo);
      }
    }
    return { fills, labels };
  }, [regions, lang, t.kilo]);

  const pulses = live ? (hot ?? []) : [];
  const overlay =
    pulses.length > 0 || bursts.length > 0 ? (
      <>
        {pulses.map((h) => {
          const level = hotLevel(h.at);
          return (
            <span
              key={h.region}
              className="battle-pulse"
              data-level={level}
              data-testid="battle-map-pulse"
              data-region={h.region}
              style={mapPoint(PULSE_AT[h.region])}
            >
              {level !== "calm" && <span className="battle-pulse-ring" />}
              {level === "now" && <span className="battle-pulse-ring" />}
              <span className="battle-pulse-dot" />
            </span>
          );
        })}
        {bursts.map((b) => (
          <span key={b.key} className="battle-pulse" style={mapPoint(PULSE_AT[b.code])}>
            <span className="battle-pulse-burst" />
            <span className="battle-pulse-burst" />
            <span className="battle-pulse-burst" />
            <span className="battle-plus" data-testid="battle-map-plus">
              +{formatNumberIn(lang, b.points)}
            </span>
          </span>
        ))}
      </>
    ) : null;

  return (
    <div className={className} style={{ position: "relative" }}>
      <KyrgyzstanMap
        tone="arena"
        fills={fills}
        labels={labels}
        selected={selected}
        highlight={highlight}
        onSelect={onSelect}
        onHover={onHover}
        flashes={bursts}
        overlay={overlay}
        className="mx-auto"
      />
      {toast && live ? (
        <div
          className="battle-toast-zone pointer-events-none absolute inset-x-0 top-1 z-10 flex justify-center"
          role="status"
        >
          <span className="battle-toast" data-testid="battle-overtake-toast">
            <span className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full bg-spark text-spark-foreground">
              <Zap aria-hidden className="h-4 w-4 fill-current" />
            </span>
            <span className="min-w-0">
              {put(put(t.live.overtook, "a", t.short[toast.region]), "b", t.short[toast.passed])}
            </span>
          </span>
        </div>
      ) : null}
    </div>
  );
}
