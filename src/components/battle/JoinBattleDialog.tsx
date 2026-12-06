import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import { toast } from "sonner";
import { KyrgyzstanMap } from "@/components/battle/KyrgyzstanMap";
import { primaryBtn, secondaryBtn } from "@/components/social/ProfileActions";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { put } from "@/components/xp/text";
import { routeTo, useT, type SiteLang } from "@/i18n";
import { track } from "@/lib/analytics";
import {
  battleError,
  regionName,
  regionNameFor,
  useJoinBattle,
  type BattleRegion,
  type BattleRegionScore,
} from "@/lib/battle";
import { cn } from "@/lib/utils";

const CITY_MAX = 60;

/**
 * «Выйти на батл» (spec 8.2): a nick first; then the region (map or list), a
 * town if wanted, who sees me and my town, and the rules.
 */
export function JoinBattleDialog({
  lang,
  open,
  onOpenChange,
  regions,
  initialRegion,
  hasNick,
}: {
  lang: SiteLang;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  regions: BattleRegionScore[];
  initialRegion: BattleRegion | null;
  hasNick: boolean;
}) {
  const t = useT().battle.join;
  const join = useJoinBattle();
  const [region, setRegion] = useState<BattleRegion | null>(initialRegion);
  const [city, setCity] = useState("");
  const [showCity, setShowCity] = useState(false);
  const [showInRanking, setShowInRanking] = useState(true);
  const [accepted, setAccepted] = useState(false);
  const [rules, setRules] = useState(false);
  const ids = { city: useId(), rules: useId(), accept: useId() };
  // The list in the order of names, not of places: a choice, not a ranking.
  const sorted = [...regions].sort((a, b) =>
    regionName(a, lang).localeCompare(regionName(b, lang), lang),
  );

  const submit = () => {
    if (!region || !accepted) return;
    join.mutate(
      { region, city, showCity, showInRanking },
      {
        onSuccess: () => {
          track("battle_join", { region });
          const r = regions.find((x) => x.code === region);
          toast.success(put(t.done, "region", r ? regionNameFor(r, lang) : region));
          onOpenChange(false);
        },
        onError: (e) => toast.error(battleError(e, lang)),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[92dvh] max-w-[560px] overflow-y-auto rounded-[20px] bg-card"
        data-testid="battle-join-dialog"
      >
        {!hasNick ? (
          <div className="flex flex-col gap-3">
            <DialogTitle className="h3-display text-foreground">{t.nickTitle}</DialogTitle>
            <DialogDescription className="text-[15px] text-muted-foreground">
              {t.nickText}
            </DialogDescription>
            <Link to={routeTo(lang, "/account/profile")} className={cn(primaryBtn, "self-start")}>
              {t.nickCta}
            </Link>
          </div>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <div>
              <DialogTitle className="h3-display text-foreground">{t.title}</DialogTitle>
              <DialogDescription className="mt-1 text-[14px] text-muted-foreground">
                {t.regionHint}
              </DialogDescription>
            </div>

            <fieldset className="flex flex-col gap-3">
              <legend className="mb-2 text-[15px] font-semibold text-foreground">{t.region}</legend>
              <KyrgyzstanMap
                selected={region ?? undefined}
                onSelect={setRegion}
                className="mx-auto max-w-[420px]"
              />
              <div
                className="grid grid-cols-1 gap-1.5 sm:grid-cols-2"
                role="radiogroup"
                aria-label={t.region}
              >
                {sorted.map((r) => (
                  <label
                    key={r.code}
                    className={cn(
                      "flex min-h-11 cursor-pointer items-center gap-2 rounded-[10px] border px-3 text-[14px] transition-colors duration-150",
                      region === r.code
                        ? "border-primary bg-secondary font-semibold text-primary"
                        : "border-border text-foreground hover:bg-secondary",
                    )}
                  >
                    <input
                      type="radio"
                      name="battle-region"
                      value={r.code}
                      checked={region === r.code}
                      onChange={() => setRegion(r.code)}
                      className="accent-[var(--color-primary)]"
                    />
                    {regionName(r, lang)}
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="flex flex-col gap-1.5">
              <label htmlFor={ids.city} className="text-[15px] font-semibold text-foreground">
                {t.city}
              </label>
              <input
                id={ids.city}
                value={city}
                maxLength={CITY_MAX}
                onChange={(e) => setCity(e.target.value)}
                autoComplete="address-level2"
                className="h-11 w-full rounded-[10px] border border-input bg-card px-3 text-[16px] text-foreground focus-visible:border-primary focus-visible:outline-none"
                data-testid="battle-join-city"
              />
              <p className="text-[13px] text-muted-foreground">{t.cityHint}</p>
            </div>

            <label className="flex items-center justify-between gap-3 text-[15px] text-foreground">
              {t.showCity}
              <Switch checked={showCity} onCheckedChange={setShowCity} />
            </label>
            <div>
              <label className="flex items-center justify-between gap-3 text-[15px] text-foreground">
                {t.showInRanking}
                <Switch checked={showInRanking} onCheckedChange={setShowInRanking} />
              </label>
              <p className="mt-1 text-[13px] text-muted-foreground">{t.showInRankingHint}</p>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-start gap-2">
                <Checkbox
                  id={ids.accept}
                  checked={accepted}
                  onCheckedChange={(v) => setAccepted(v === true)}
                  className="mt-0.5"
                  data-testid="battle-join-rules"
                />
                <label htmlFor={ids.accept} className="text-[15px] text-foreground">
                  {t.rules.split("{rules}").map((part, i) =>
                    i === 0 ? (
                      part
                    ) : (
                      <span key={i}>
                        <button
                          type="button"
                          aria-expanded={rules}
                          aria-controls={ids.rules}
                          onClick={(e) => {
                            e.preventDefault();
                            setRules((v) => !v);
                          }}
                          className="font-semibold text-primary underline underline-offset-2"
                        >
                          {t.rulesLink}
                        </button>
                        {part}
                      </span>
                    ),
                  )}
                </label>
              </div>
              {rules && (
                <p
                  id={ids.rules}
                  className="rounded-[10px] bg-secondary/60 p-3 text-[14px] text-foreground"
                >
                  {t.rulesText}
                </p>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={secondaryBtn} onClick={() => onOpenChange(false)}>
                {t.cancel}
              </button>
              <button
                type="submit"
                className={primaryBtn}
                disabled={!region || !accepted || join.isPending}
                data-testid="battle-join-submit"
              >
                {t.submit}
              </button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
