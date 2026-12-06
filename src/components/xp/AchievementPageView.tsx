import { useQuery } from "@tanstack/react-query";
import { Share2, Swords } from "lucide-react";
import { useState } from "react";
import { NotFoundPage } from "@/components/NotFoundPage";
import { localePath, LOCALES, useLang, useT, type SiteLang } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { drawAchievementImage, xpImageFile } from "@/lib/xpImage";
import { fetchAchievementPage, type AchievementPage } from "@/lib/xpSocial";
import { AchievementBadge } from "./AchievementBadge";
import { LeagueBadge } from "./LeagueBadge";
import { ShareSheet } from "./ShareSheet";
import { put } from "./text";

/**
 * The signed-in visitor's own reading of the page: get_achievement_page()
 * again with their session — a block or a closed account answers null and the
 * page turns into the same 404 (Review Focus 3). Before that, and for a guest,
 * what the server read as a guest.
 */
function useViewerPage(
  username: string,
  code: string,
  lang: SiteLang,
  initial: AchievementPage | null,
) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: ["xp", "achievement-page", username.toLowerCase(), code, lang, uid],
    enabled: !!uid,
    queryFn: () => fetchAchievementPage(username, code, lang),
    initialData: uid ? undefined : initial,
  });
}

/** /u/<ник>/a/<код> (docs/xp.md, «Страница достижения»). */
export function AchievementPageView({
  username,
  code,
  initial,
}: {
  username: string;
  code: string;
  initial: AchievementPage | null;
}) {
  const lang = useLang();
  const { user, loading } = useAuth();
  const q = useViewerPage(username, code, lang, initial);
  const page = user && q.data !== undefined ? q.data : initial;
  if (!page) {
    // Still asking with the viewer's session: an empty space, not a 404 that blinks away.
    if (loading || (user && q.data === undefined)) return <div className="min-h-[60vh]" />;
    return <NotFoundPage />;
  }
  return <AchievementCard page={page} lang={lang} />;
}

function AchievementCard({ page, lang }: { page: AchievementPage; lang: SiteLang }) {
  const d = useT();
  const t = d.xpSocial.page;
  const nick = page.username;
  const date = new Intl.DateTimeFormat(LOCALES[lang], {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Bishkek",
  }).format(new Date(page.unlocked_at));
  const profile = localePath(lang, `/u/${encodeURIComponent(nick)}`);
  return (
    <div className="container-page py-10 md:py-16" data-testid="achievement-page">
      <article className="mx-auto flex max-w-xl flex-col items-center gap-5 rounded-[24px] border border-border bg-card p-6 text-center shadow-[var(--shadow-card)] md:p-10">
        <p className="text-[14px] font-medium text-muted-foreground">{put(t.by, "nick", nick)}</p>
        <AchievementBadge
          code={page.code}
          rarity={page.rarity}
          title={d.xpSocial.page.share}
          size="lg"
          className="scale-125 md:scale-150 my-4 md:my-6"
        />
        <div className="flex flex-col items-center gap-2">
          <h1 className="h2-display text-foreground" data-testid="achievement-name">
            {page.name}
          </h1>
          <span className="text-[13px] font-semibold text-muted-foreground">
            {d.xp.rarity[page.rarity]}
            {page.bonus ? ` · +${page.bonus} XP` : null}
          </span>
        </div>
        {page.description ? (
          <p className="max-w-md text-[16px] text-foreground/85">{page.description}</p>
        ) : null}
        {page.share_text ? (
          <p className="max-w-md text-[15px] italic text-muted-foreground">{page.share_text}</p>
        ) : null}
        <p className="text-[13px] text-muted-foreground">{put(t.unlocked, "date", date)}</p>
        <OwnerShare page={page} lang={lang} />
        <a
          href={profile}
          className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-muted"
          data-testid="achievement-profile"
        >
          {page.avatar_url ? (
            <img src={page.avatar_url} alt="" className="h-6 w-6 rounded-full object-cover" />
          ) : null}
          <span>{put(t.profile, "nick", nick)}</span>
          <LeagueBadge league={page.league} size="sm" showName={false} />
        </a>
        <div className="mt-2 flex w-full flex-col items-center gap-3 border-t border-border pt-6">
          <p className="max-w-sm text-[15px] text-muted-foreground">{t.cta}</p>
          {/* /battle comes with the battle itself (docs/xp.md): a plain link, not a typed route. */}
          <a
            href={localePath(lang, "/battle")}
            className="inline-flex h-11 items-center gap-2 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-opacity duration-150 hover:opacity-90"
            data-testid="achievement-join"
          >
            <Swords className="h-4 w-4" aria-hidden="true" />
            {t.join}
          </a>
        </div>
      </article>
    </div>
  );
}

/**
 * The owner's own page: «Поделиться» with the picture of task 3 (stories
 * format, docs/xp-share.md). The link is this page — its preview is the
 * picture drawn in advance; the QR on the picture is the owner's invitation
 * link /u/<ник>?ref=1 (docs/xp.md, «Приглашения»).
 */
function OwnerShare({ page, lang }: { page: AchievementPage; lang: SiteLang }) {
  const { profile } = useAuth();
  const d = useT();
  const [open, setOpen] = useState(false);
  if (!profile?.username || profile.username.toLowerCase() !== page.username.toLowerCase()) {
    return null;
  }
  const origin = typeof window === "undefined" ? "https://tourricon.com" : window.location.origin;
  const nick = encodeURIComponent(page.username);
  const url = `${origin}${localePath(lang, `/u/${nick}/a/${encodeURIComponent(page.code)}`)}`;
  const inviteUrl = `${origin}${localePath(lang, `/u/${nick}`)}?ref=1`;
  const text = page.share_text || page.name;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-10 items-center gap-2 rounded-[12px] border border-input bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-muted"
        data-testid="achievement-share"
      >
        <Share2 className="h-4 w-4" aria-hidden="true" />
        {d.xpShare.share}
      </button>
      <ShareSheet
        open={open}
        onOpenChange={setOpen}
        title={d.xpSocial.page.share}
        text={text}
        url={url}
        analytics={{ type: "achievement" }}
        files={async () => [
          xpImageFile(
            await drawAchievementImage({
              format: "story",
              lang,
              code: page.code,
              name: page.name,
              shareText: text,
              rarity: page.rarity,
              nick: page.username,
              league: page.league,
              inviteUrl,
            }),
            "achievement",
            page.code,
            "story",
          ),
        ]}
      />
    </>
  );
}
