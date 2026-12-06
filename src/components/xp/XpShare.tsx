import { Share2 } from "lucide-react";
import { useState } from "react";
import { useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import type { LeagueCode } from "@/lib/leagues";
import { achievementShareText, xpInviteUrl, type XpAchievement } from "@/lib/xp";
import { cn } from "@/lib/utils";
import { ShareSheet } from "./ShareSheet";
import { put } from "./text";

/** What is shared: an achievement, or the league reached with the total. */
export type XpShareSubject =
  | { kind: "achievement"; achievement: XpAchievement; league: LeagueCode }
  | {
      kind: "league";
      league: LeagueCode;
      leagueName: string;
      total: number;
      nextThreshold: number | null;
    };

/**
 * «Поделиться» of an achievement or a league (spec 10.3, task 9): task 3's
 * ShareSheet with the picture for stories (drawAchievementImage,
 * drawLeagueImage). The drawing code is loaded when the window opens, not
 * with the page. The link and the QR: xpInviteUrl.
 */
export function XpShareSheet({
  subject,
  open,
  onOpenChange,
}: {
  subject: XpShareSubject;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const lang = useLang();
  const t = useT().xp.share;
  const { profile } = useAuth();
  const nick = profile?.username ?? "";
  const url = xpInviteUrl(profile?.username);

  if (subject.kind === "achievement") {
    const a = subject.achievement;
    const text = achievementShareText(a, lang);
    return (
      <ShareSheet
        open={open}
        onOpenChange={onOpenChange}
        title={t.achievementTitle}
        text={text}
        url={url}
        analytics={{ type: "achievement" }}
        files={async () => {
          const m = await import("@/lib/xpImage");
          const blob = await m.drawAchievementImage({
            format: "story",
            lang,
            code: a.code,
            name: a.names[lang],
            shareText: text,
            rarity: a.rarity,
            nick,
            league: subject.league,
            inviteUrl: url,
          });
          return [m.xpImageFile(blob, "achievement", a.code, "story")];
        }}
      />
    );
  }

  const text = put(t.leagueText, "league", subject.leagueName);
  return (
    <ShareSheet
      open={open}
      onOpenChange={onOpenChange}
      title={t.leagueTitle}
      text={text}
      url={url}
      analytics={{ type: "league" }}
      files={async () => {
        const m = await import("@/lib/xpImage");
        const blob = await m.drawLeagueImage({
          format: "story",
          lang,
          league: subject.league,
          leagueName: subject.leagueName,
          total: subject.total,
          nextThreshold: subject.nextThreshold,
          nick,
          inviteUrl: url,
        });
        return [m.xpImageFile(blob, "league", subject.league, "story")];
      }}
    />
  );
}

/** The button «Поделиться» with its window. */
export function XpShareButton({
  subject,
  className,
  label,
}: {
  subject: XpShareSubject;
  className?: string;
  /** For screen readers when the button sits by a name: «Поделиться: Первый тур». */
  label?: string;
}) {
  const t = useT().xp.share;
  const [open, setOpen] = useState(false);
  // Mounted from the first tap on: a page of badges does not keep a window per badge.
  const [used, setUsed] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setUsed(true);
          setOpen(true);
        }}
        aria-label={label}
        className={cn(
          "press inline-flex h-11 items-center gap-1.5 rounded-[12px] px-3 text-[14px] font-semibold text-primary transition-colors duration-150 hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
          className,
        )}
      >
        <Share2 className="h-4 w-4" aria-hidden />
        {t.button}
      </button>
      {used ? <XpShareSheet subject={subject} open={open} onOpenChange={setOpen} /> : null}
    </>
  );
}
