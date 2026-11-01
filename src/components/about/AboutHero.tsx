import { MountainsImage } from "@/components/MountainsImage";
import { count, UNITS, useLang, useT } from "@/i18n";
import type { AboutPageData, PublicStats } from "@/lib/about";
import { getImageUrl } from "@/lib/images";

/**
 * The first screen: a full-bleed photo (the admin's, or the site's mountain
 * lake), a badge, the page's only <h1>, the lead — and, when the numbers
 * are allowed, the live stats row overlapping the bottom edge.
 */
export function AboutHero({ data }: { data: AboutPageData }) {
  const t = useT().about;
  const title = data.hero.title ?? t.title;
  const lead = data.hero.lead ?? t.lead;
  const badge = data.hero.badge ?? t.heroBadge;
  const alt = data.hero.imageAlt ?? t.heroImageAlt;
  return (
    <section id="story" className="scroll-mt-32">
      <div className="relative isolate aspect-[4/5] max-h-[640px] min-h-[420px] w-full overflow-hidden bg-muted sm:aspect-[16/9] lg:rounded-b-[28px]">
        {data.hero.image ? (
          <img
            src={getImageUrl(data.hero.image, { width: 1600 })}
            srcSet={`${getImageUrl(data.hero.image, { width: 800 })} 800w, ${getImageUrl(data.hero.image, { width: 1600 })} 1600w, ${getImageUrl(data.hero.image, { width: 2000 })} 2000w`}
            sizes="100vw"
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
            sizes="100vw"
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}
        <div
          aria-hidden
          className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/30 to-black/10"
        />
        <div className="container-page absolute inset-x-0 bottom-0 pb-10 pt-16 text-white md:pb-16">
          <span className="inline-flex h-8 items-center rounded-full border border-white/30 bg-white/15 px-3 text-[13px] font-semibold backdrop-blur-sm">
            {badge}
          </span>
          <h1 className="h1-display mt-4 max-w-3xl text-white">{title}</h1>
          <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-white/90 md:text-[19px]">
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
    { n: stats.tours, label: count(lang, stats.tours, UNITS.tour) },
    { n: stats.organizers, label: count(lang, stats.organizers, UNITS.organizer) },
    { n: stats.regions, label: count(lang, stats.regions, UNITS.region) },
  ];
  return (
    <div className="container-page -mt-7 md:-mt-9">
      <dl
        aria-label={t.statsLabel}
        className="grid grid-cols-3 divide-x divide-border rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)]"
      >
        {items.map((it) => (
          <div key={it.label} className="px-2 py-4 text-center md:py-5">
            <dd className="text-[24px] font-bold leading-none tabular-nums text-foreground md:text-[32px]">
              {it.n}
            </dd>
            <dt className="mt-1.5 text-[12px] font-medium text-muted-foreground md:text-[14px]">
              {it.label.replace(/^\d+\s/, "")}
            </dt>
          </div>
        ))}
      </dl>
    </div>
  );
}
