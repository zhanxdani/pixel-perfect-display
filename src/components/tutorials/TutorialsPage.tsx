import { Link } from "@tanstack/react-router";
import { Clapperboard, Play } from "lucide-react";
import { useState } from "react";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { routeTo, useT, type SiteLang } from "@/i18n";
import { youtubeId } from "@/lib/esim";
import {
  formatDuration,
  tutorialHasVideo,
  tutorialText,
  useTutorials,
  type TutorialAudience,
  type TutorialVideo,
} from "@/lib/tutorials";
import { cn } from "@/lib/utils";

/**
 * «Как пользоваться Tourricon» (docs/tutorials.md): /tutorials, /en/tutorials,
 * /ky/tutorials. Two sections — for travellers and for organizers — of
 * vertical video cards. A card without a video is the skeleton («Скоро»)
 * the admin fills in at /admin/tutorials.
 */
export function TutorialsPage({
  lang,
  initial,
}: {
  lang: SiteLang;
  initial: TutorialVideo[] | null;
}) {
  const t = useT().tutorials;
  const tutorials = useTutorials(initial);
  const rows = tutorials.data ?? [];
  const sections = (["tourist", "organizer"] as const).filter((a) =>
    rows.some((r) => r.audience === a),
  );

  return (
    <section className="container-page section-y">
      <h1 className="h1-display max-w-3xl text-foreground">{t.title}</h1>
      <p className="mt-4 max-w-2xl text-[18px] text-muted-foreground">{t.lead}</p>

      <div className="mt-10 flex flex-col gap-14">
        {tutorials.isPending && !initial ? (
          <LoadingBlock />
        ) : tutorials.isError && rows.length === 0 ? (
          <ErrorBlock onRetry={() => void tutorials.refetch()} />
        ) : rows.length === 0 ? (
          <p className="text-[17px] text-muted-foreground">{t.empty}</p>
        ) : (
          sections.map((audience) => (
            <TutorialSection
              key={audience}
              audience={audience}
              lang={lang}
              items={rows.filter((r) => r.audience === audience)}
              offset={rows.findIndex((r) => r.audience === audience)}
            />
          ))
        )}
      </div>

      <p className="mt-14 text-[16px] text-muted-foreground">
        {t.help}{" "}
        <Link
          to={routeTo(lang, "/about")}
          hash="contacts"
          className="font-semibold text-primary hover:underline"
        >
          {t.helpLink}
        </Link>
      </p>
    </section>
  );
}

function TutorialSection({
  audience,
  lang,
  items,
  offset,
}: {
  audience: TutorialAudience;
  lang: SiteLang;
  items: TutorialVideo[];
  offset: number;
}) {
  const t = useT().tutorials;
  return (
    <section aria-labelledby={`tutorials-${audience}`}>
      <h2 id={`tutorials-${audience}`} className="h2-display text-foreground">
        {t.sections[audience]}
      </h2>
      <ul className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((v, i) => (
          <li key={v.id} id={v.slug} className="scroll-mt-28">
            <TutorialCard video={v} lang={lang} number={offset + i + 1} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One video: a vertical poster with a play button, the player on tap. */
export function TutorialCard({
  video: v,
  lang,
  number,
}: {
  video: TutorialVideo;
  lang: SiteLang;
  number: number;
}) {
  const t = useT().tutorials;
  const [playing, setPlaying] = useState(false);
  const title = tutorialText(v, "title", lang) ?? "";
  const description = tutorialText(v, "description", lang);
  const has = tutorialHasVideo(v);
  const yt = !v.video_url && v.youtube_url ? youtubeId(v.youtube_url) : null;
  const duration = formatDuration(v.duration_seconds);
  const frame =
    "relative mx-auto aspect-[9/16] w-full max-w-[300px] overflow-hidden rounded-[20px] border border-border";

  return (
    <article className="flex h-full flex-col rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)]">
      {!has ? (
        <div
          className={cn(
            frame,
            "flex flex-col items-center justify-center gap-3 border-dashed bg-secondary/60 p-6 text-center",
          )}
          data-testid="tutorial-soon"
        >
          <Clapperboard className="h-10 w-10 text-primary/40" aria-hidden />
          <span className="rounded-full bg-background px-3 py-1 text-[13px] font-semibold text-muted-foreground">
            {t.soon}
          </span>
          <p className="text-[14px] text-muted-foreground">{t.soonText}</p>
        </div>
      ) : playing && yt ? (
        <div className={cn(frame, "bg-black")}>
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&rel=0&playsinline=1`}
            title={title}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            className="absolute inset-0 h-full w-full"
          />
        </div>
      ) : playing && v.video_url ? (
        <video
          src={v.video_url}
          poster={v.poster_url ?? undefined}
          controls
          autoPlay
          playsInline
          preload="metadata"
          className={cn(frame, "bg-black object-contain")}
          aria-label={title}
        />
      ) : (
        <button
          type="button"
          onClick={() => setPlaying(true)}
          aria-label={t.playTitle.replace("{title}", title)}
          className={cn(
            frame,
            "group block bg-foreground text-background transition-opacity duration-150 hover:opacity-95",
          )}
          data-testid="tutorial-play"
        >
          {v.poster_url ? (
            <img
              src={v.poster_url}
              alt=""
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : null}
          <span className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform duration-150 group-hover:scale-105">
              <Play className="h-7 w-7 translate-x-0.5" aria-hidden />
            </span>
          </span>
          <span className="absolute inset-x-0 bottom-0 flex items-center justify-between p-4 text-[14px] font-semibold text-white">
            <span>{t.play}</span>
            {duration ? (
              <span className="rounded-full bg-black/50 px-2.5 py-1 text-[13px]" aria-hidden>
                {duration}
              </span>
            ) : null}
          </span>
        </button>
      )}
      <div className="mt-4 flex items-start gap-3">
        <span
          className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary text-[13px] font-bold text-primary"
          aria-label={t.stepOf.replace("{n}", String(number))}
        >
          {number}
        </span>
        <div>
          <h3 className="text-[19px] font-bold leading-snug text-foreground">{title}</h3>
          {description ? (
            <p className="mt-1.5 whitespace-pre-line text-[15px] text-muted-foreground">
              {description}
            </p>
          ) : null}
          {duration ? <p className="sr-only">{t.duration.replace("{time}", duration)}</p> : null}
        </div>
      </div>
    </article>
  );
}
