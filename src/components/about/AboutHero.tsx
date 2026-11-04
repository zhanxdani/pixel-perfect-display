import { MapPin } from "lucide-react";
import { MountainsImage } from "@/components/MountainsImage";
import { pluralWord, UNITS, useLang, useT } from "@/i18n";
import type { AboutPageData, PublicStats } from "@/lib/about";
import { getImageUrl } from "@/lib/images";
import { keepWords } from "@/lib/typography";

/**
 * The first screen: a rounded photo card (the admin's, or the site's
 * mountain lake) with a badge, the page's only <h1> and the lead over a
 * dark gradient — and, when the numbers are allowed, three live-stats tiles
 * overlapping its bottom edge.
 */
export function AboutHero({ data }: { data: AboutPageData }) {
  const t = useT().about;
  const title = data.hero.title ?? t.title;
  const lead = data.hero.lead ?? t.lead;
  const badge = data.hero.badge ?? t.heroBadge;
  const alt = data.hero.imageAlt ?? t.heroImageAlt;
  return (
    <section id="story" className="container-page scroll-mt-32 pt-3 md:pt-6">
      <div className="relative isolate aspect-[4/5] max-h-[640px] min-h-[440px] w-full overflow-hidden rounded-[24px] bg-muted sm:aspect-[16/9] md:rounded-[28px]">
        {data.hero.image ? (
          <img
            src={getImageUrl(data.hero.image, { width: 1600 })}
            srcSet={`${getImageUrl(data.hero.image, { width: 800 })} 800w, ${getImageUrl(data.hero.image, { width: 1600 })} 1600w, ${getImageUrl(data.hero.image, { width: 2000 })} 2000w`}
            sizes="(min-width: 1200px) 1160px, 100vw"
            alt={alt}
            width={2000}
            height={1250}
            decoding="async"
            loading="eager"
            fetchPriority="high"
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <MountainsImage
            alt={alt}
            priority
            sizes="(min-width: 1200px) 1160px, 100vw"
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}
        <div
          aria-hidden
          className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-black/5"
        />
        <div className="absolute inset-x-0 bottom-0 p-5 pb-8 text-white md:p-10 md:pb-14">
          <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3 text-[13px] font-semibold backdrop-blur-sm">
            <MapPin className="h-3.5 w-3.5" />
            {badge}
          </span>
          <h1 className="h1-display mt-4 max-w-3xl text-white">{keepWords(title)}</h1>
          <p className="mt-3 max-w-2xl text-[16px] leading-relaxed text-white/85 md:text-[19px]">
            {lead}
          </p>
        </div>
      </div>
      {data.stats ? <StatsRow stats={data.stats} /> : null}
    </section>
  );
}

function StatsRow({ stats }: { stats: PublicStats }) {
  const lang = useLang();
  const t = useT().about;
  const items = [
    { n: stats.tours, label: pluralWord(lang, stats.tours, UNITS.tour) },
    { n: stats.organizers, label: pluralWord(lang, stats.organizers, UNITS.organizer) },
    { n: stats.regions, label: pluralWord(lang, stats.regions, UNITS.region) },
  ];
  return (
    <dl
      aria-label={t.statsLabel}
      className="-mt-9 grid grid-cols-3 gap-2 px-3 md:-mt-10 md:gap-4 md:px-8"
    >
      {items.map((it) => (
        <div
          key={it.label}
          className="rounded-[16px] border border-border bg-card px-2 py-4 text-center shadow-[var(--shadow-card)] md:py-5"
        >
          <dd className="text-[26px] font-bold leading-none tabular-nums text-primary md:text-[34px]">
            {it.n}
          </dd>
          <dt className="mt-1.5 text-[12px] font-medium text-muted-foreground md:text-[14px]">
            {it.label}
          </dt>
        </div>
      ))}
    </dl>
  );
}
