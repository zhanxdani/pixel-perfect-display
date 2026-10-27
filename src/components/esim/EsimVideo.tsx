import { Play, PlayCircle } from "lucide-react";
import { useState } from "react";
import { useT } from "@/i18n";
import { youtubeId } from "@/lib/esim";

/**
 * «Как установить eSIM» on /esim (docs/extra.md): an MP4 uploaded in
 * /admin/esim, a YouTube video (loaded only on «Смотреть», from
 * youtube-nocookie.com), or — until there is one — its place.
 */
export function EsimVideo({ url }: { url: string | null | undefined }) {
  const t = useT().esim.shop.guide;
  const [playing, setPlaying] = useState(false);
  const yt = url ? youtubeId(url) : null;
  const frame = "relative aspect-video w-full overflow-hidden rounded-[16px] border border-border";

  return (
    <figure className="m-0">
      <figcaption className="mb-3 text-[16px] font-semibold text-foreground">
        {t.videoTitle}
      </figcaption>
      {!url ? (
        <div
          className={`${frame} flex flex-col items-center justify-center gap-3 bg-secondary p-6 text-center`}
        >
          <PlayCircle className="h-12 w-12 text-primary/40" aria-hidden />
          <p className="max-w-[260px] text-[14px] text-muted-foreground">{t.videoSoon}</p>
        </div>
      ) : yt ? (
        playing ? (
          <div className={frame}>
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&rel=0`}
              title={t.videoTitle}
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
              className="absolute inset-0 h-full w-full"
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setPlaying(true)}
            className={`${frame} flex flex-col items-center justify-center gap-3 bg-foreground text-background transition-opacity duration-150 hover:opacity-90`}
          >
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-primary text-primary-foreground">
              <Play className="h-7 w-7 translate-x-0.5" aria-hidden />
            </span>
            <span className="text-[15px] font-semibold">{t.videoPlay}</span>
          </button>
        )
      ) : (
        <video
          src={url}
          controls
          playsInline
          preload="metadata"
          className={`${frame} bg-black`}
          aria-label={t.videoTitle}
        />
      )}
    </figure>
  );
}
