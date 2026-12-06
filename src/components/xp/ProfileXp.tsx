import { useState } from "react";
import { toast } from "sonner";
import { VisibilityChip } from "@/components/social/SocialBits";
import { formatDateIn, formatNumberIn, useLang, useT } from "@/i18n";
import { socialErrorMessage, useSavePrivacy, type Visibility } from "@/lib/social";
import type { TravellerXp, XpCatalog } from "@/lib/xp";
import { cn } from "@/lib/utils";
import { AchievementBadge } from "./AchievementBadge";
import { LeagueBadge } from "./LeagueBadge";
import { put } from "./text";

const VIS_ORDER: Visibility[] = ["everyone", "friends", "only_me"];

/** The league and the experience in the profile's header (spec 9.2). */
export function ProfileXpLine({ xp, catalog }: { xp: TravellerXp; catalog?: XpCatalog | null }) {
  const lang = useLang();
  const dict = useT();
  const t = dict.xp.me;
  const name =
    catalog?.leagues.find((l) => l.code === xp.league)?.names[lang] ?? dict.xp.leagues[xp.league];
  return (
    <p className="mt-2 flex flex-wrap items-center gap-2" data-testid="profile-xp">
      <LeagueBadge league={xp.league} name={name} size="sm" />
      <span className="text-[14px] font-semibold text-foreground tabular-nums">
        {put(t.xp, "xp", formatNumberIn(lang, xp.total))}
      </span>
    </p>
  );
}

/**
 * «Достижения» on /u/<ник> (spec 9.2): the badges, earned ones in color with
 * their date, the rest as silhouettes with their condition. Shown only when
 * get_traveller_xp gave the achievements (the section's privacy: everyone,
 * friends, only me — docs/xp.md); the owner changes who sees it with the chip.
 * A badge is a button: the line under the grid tells its condition or its
 * date — a title alone cannot be opened on a phone.
 */
export function ProfileAchievements({
  xp,
  catalog,
  owner,
  visibility,
}: {
  xp: TravellerXp;
  catalog: XpCatalog;
  owner: boolean;
  /** The owner's saved setting; null for anyone else. */
  visibility: Visibility | null;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.xp.me;
  const save = useSavePrivacy();
  const [picked, setPicked] = useState<string | null>(null);
  if (!xp.achievements) return null;
  const got = new Map(xp.achievements.map((a) => [a.code, a.unlocked_at]));
  const list = [
    ...catalog.achievements.filter((a) => got.has(a.code)),
    ...catalog.achievements.filter((a) => !got.has(a.code)),
  ];
  const chosen = list.find((a) => a.code === picked);
  const chosenAt = chosen ? got.get(chosen.code) : undefined;
  const cycle = () => {
    if (!visibility) return;
    const next = VIS_ORDER[(VIS_ORDER.indexOf(visibility) + 1) % VIS_ORDER.length]!;
    save.mutate(
      { achievements: next },
      {
        onSuccess: () =>
          toast(dict.social.visibilityToast.replace("{who}", dict.social.visibilityWho[next])),
        onError: (e) => toast.error(socialErrorMessage(e, lang)),
      },
    );
  };
  return (
    <section
      className="rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]"
      aria-labelledby="profile-achievements-title"
      data-testid="profile-achievements"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="profile-achievements-title" className="h3-display text-foreground">
          {t.achievements}
        </h2>
        <div className="flex items-center gap-3">
          <span className="text-[14px] text-muted-foreground">
            {put(put(t.achievementsCount, "n", String(got.size)), "total", String(list.length))}
          </span>
          {owner && visibility ? (
            <VisibilityChip
              value={visibility}
              onClick={cycle}
              disabled={save.isPending}
              testId="achievements-visibility"
            />
          ) : null}
        </div>
      </div>
      <ul className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-6">
        {list.map((a) => {
          const at = got.get(a.code);
          return (
            <li key={a.code}>
              <button
                type="button"
                aria-pressed={picked === a.code}
                aria-controls="profile-achievement-detail"
                onClick={() => setPicked((p) => (p === a.code ? null : a.code))}
                className={cn(
                  "flex w-full flex-col items-center gap-1 rounded-[12px] p-1.5 text-center transition-colors duration-150 hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                  picked === a.code && "bg-secondary",
                )}
              >
                <AchievementBadge
                  code={a.code}
                  rarity={a.rarity}
                  locked={!at}
                  title={
                    at
                      ? `${a.names[lang]} · ${put(t.unlockedOn, "date", formatDateIn(lang, at))}`
                      : a.descriptions[lang]
                  }
                  name={a.names[lang]}
                  size="md"
                />
                <span
                  className={cn(
                    "line-clamp-2 text-[12px] leading-tight",
                    at ? "font-semibold text-foreground" : "text-muted-foreground",
                  )}
                >
                  {a.names[lang]}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {/* The chosen badge's condition or date; the height kept, so the page does not jump. */}
      <p
        id="profile-achievement-detail"
        aria-live="polite"
        data-testid="profile-achievement-detail"
        className="mt-3 flex min-h-[44px] items-center rounded-[12px] bg-secondary px-3 py-2 text-[14px] leading-snug"
      >
        {chosen ? (
          <span>
            <span className="font-semibold text-foreground">{chosen.names[lang]}</span>
            <span className="text-muted-foreground">
              {" — "}
              {chosenAt
                ? put(t.unlockedOn, "date", formatDateIn(lang, chosenAt))
                : chosen.descriptions[lang]}
            </span>
          </span>
        ) : (
          <span className="text-muted-foreground">{t.pickHint}</span>
        )}
      </p>
    </section>
  );
}
