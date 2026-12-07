import { ChevronDown, MapPin } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { secondaryBtn } from "@/components/social/ProfileActions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Switch } from "@/components/ui/switch";
import { put } from "@/components/xp/text";
import { count, UNITS, useT, type SiteLang } from "@/i18n";
import {
  battleError,
  regionName,
  regionNameFor,
  useBattleVisibility,
  useChangeBattleRegion,
  useLeaveBattle,
  type BattleMe as Me,
  type BattleRegion,
  type BattleRegionScore,
} from "@/lib/battle";
import { cn } from "@/lib/utils";

type Joined = Extract<Me, { joined: true }>;

/**
 * «Моя область» (spec 8.4): the region, my place in it and my points; the
 * settings — who sees me and my town, a change of region (once a season),
 * leaving the battle.
 */
export function BattleMe({
  lang,
  me,
  region,
  regions,
}: {
  lang: SiteLang;
  me: Joined;
  region: BattleRegionScore;
  regions: BattleRegionScore[];
}) {
  const t = useT().battle;
  const [open, setOpen] = useState(false);
  const [leave, setLeave] = useState(false);
  const [target, setTarget] = useState<BattleRegion | "">("");
  const id = useId();
  const visibility = useBattleVisibility();
  const change = useChangeBattleRegion();
  const leaveBattle = useLeaveBattle();

  const fail = (e: unknown) => toast.error(battleError(e, lang));
  const setVisible = (a: { showCity?: boolean; showInRanking?: boolean }) =>
    visibility.mutate(a, { onSuccess: () => toast.success(t.me.saved), onError: fail });

  const parts = [
    regionName(region, lang),
    me.region_place ? put(t.me.place, "place", String(me.region_place)) : null,
    count(lang, me.points, UNITS.point),
  ].filter(Boolean);
  const others = regions.filter((r) => r.code !== me.region);

  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
          {t.me.title}
        </p>
        <p className="mt-1 text-[18px] font-bold text-foreground" data-testid="battle-me-line">
          {parts.join(" · ")}
        </p>
        {me.city && (
          <p className="mt-0.5 flex items-center gap-1 text-[14px] text-muted-foreground">
            <MapPin aria-hidden className="h-3.5 w-3.5" />
            {put(t.me.city, "city", me.city)}
          </p>
        )}
        {!me.show_in_ranking && (
          <p className="mt-1 text-[14px] text-muted-foreground">{t.me.hidden}</p>
        )}
      </div>

      <div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((v) => !v)}
          className="group inline-flex min-h-11 items-center gap-1.5 text-[14px] font-semibold text-primary"
          data-testid="battle-settings"
        >
          {t.me.settings}
          <ChevronDown
            aria-hidden
            className="h-4 w-4 transition-transform group-aria-expanded:rotate-180"
          />
        </button>
        {open && (
          <div
            id={id}
            className="mt-2 flex flex-col gap-4 rounded-[12px] bg-secondary/60 p-3 sm:p-4"
          >
            <label className="flex items-center justify-between gap-3 text-[15px] text-foreground">
              {t.me.showInRanking}
              <Switch
                checked={me.show_in_ranking}
                disabled={visibility.isPending}
                onCheckedChange={(v) => setVisible({ showInRanking: v })}
                data-testid="battle-show-in-ranking"
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-[15px] text-foreground">
              {t.me.showCity}
              <Switch
                checked={me.show_city}
                disabled={visibility.isPending}
                onCheckedChange={(v) => setVisible({ showCity: v })}
                data-testid="battle-show-city"
              />
            </label>

            <div className="flex flex-col gap-2">
              <p className="text-[15px] font-semibold text-foreground">{t.me.changeRegion}</p>
              <p className="text-[13px] text-muted-foreground">
                {me.can_change_region ? t.me.changeRegionHint : t.me.changeRegionUsed}
              </p>
              {me.can_change_region && (
                <div className="flex flex-wrap gap-2">
                  <select
                    aria-label={t.me.changeRegion}
                    value={target}
                    onChange={(e) => setTarget(e.target.value as BattleRegion | "")}
                    className="h-11 min-w-0 flex-1 rounded-[10px] border border-input bg-card px-3 text-[15px] text-foreground"
                    data-testid="battle-change-region"
                  >
                    <option value="">—</option>
                    {others.map((r) => (
                      <option key={r.code} value={r.code}>
                        {regionName(r, lang)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!target || change.isPending}
                    className={secondaryBtn}
                    onClick={() => {
                      if (!target) return;
                      const to = regions.find((r) => r.code === target);
                      change.mutate(target, {
                        onSuccess: () => {
                          setTarget("");
                          toast.success(
                            put(t.me.changed, "region", to ? regionNameFor(to, lang) : target),
                          );
                        },
                        onError: fail,
                      });
                    }}
                  >
                    {target
                      ? put(
                          t.me.changeTo,
                          "region",
                          regionNameFor(regions.find((r) => r.code === target) ?? region, lang),
                        )
                      : t.me.changeRegion}
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setLeave(true)}
              className={cn(
                "self-start text-[14px] font-semibold text-destructive underline-offset-2 hover:underline",
                "min-h-11",
              )}
              data-testid="battle-leave"
            >
              {t.me.leave}
            </button>
          </div>
        )}
      </div>

      <AlertDialog open={leave} onOpenChange={setLeave}>
        <AlertDialogContent>
          <AlertDialogTitle>{t.me.leave}</AlertDialogTitle>
          <AlertDialogDescription>{t.me.leaveConfirm}</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.join.cancel}</AlertDialogCancel>
            <AlertDialogAction
              data-testid="battle-leave-confirm"
              onClick={() =>
                leaveBattle.mutate(undefined, {
                  onSuccess: () => toast.success(t.me.left),
                  onError: fail,
                })
              }
            >
              {t.me.leave}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
