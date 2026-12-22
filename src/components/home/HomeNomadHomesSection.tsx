import { CarouselArrows, CarouselRow, SeeAllLink } from "@/components/CarouselSection";
import { NomadHomeCard } from "@/components/homes/HomeCard";
import { useCarouselControls } from "@/hooks/use-carousel-controls";
import { usePageIdle } from "@/hooks/use-page-idle";
import { useReveal } from "@/hooks/use-reveal";
import { localePath, useLang, useT } from "@/i18n";
import { useHomesOn } from "@/lib/homes";
import { useHomesStrip } from "@/lib/nomadHomes";

/** A home's card is the shop's size: more of them in a row than tours. */
const HOME_ITEM = "basis-[62%] pl-3 sm:basis-[38%] md:basis-[30%] lg:basis-1/4 lg:pl-6";

/**
 * «Дом кочевника» on the home page, under «Подборки за границей»
 * (docs/nomad-homes.md, «Полоса на главной»): the first homes of
 * /nomad-homes (samples last) as a carousel with «Смотреть все». Below the
 * hero it waits for the page to be idle; nothing while the section is closed
 * for the one looking (the flag `nomad_homes`) or has no homes.
 */
export function HomeNomadHomesSection() {
  const lang = useLang();
  const t = useT().homes.strip;
  const on = useHomesOn();
  const idle = usePageIdle();
  const controls = useCarouselControls();
  const revealRef = useReveal<HTMLElement>();
  const page = useHomesStrip(lang, on && idle).data;
  const items = page?.open ? page.items : [];
  if (!on || items.length === 0) return null;
  return (
    <section
      ref={revealRef}
      aria-labelledby="home-homes-title"
      className="container-page py-6 md:py-10"
      data-testid="home-nomad-homes"
    >
      <div className="flex items-end justify-between gap-4">
        <div className="reveal-title min-w-0">
          <h2 id="home-homes-title" className="h2-display text-foreground max-lg:text-[22px]">
            {t.title}
          </h2>
          <p className="mt-1 text-[15px] text-muted-foreground">{t.subtitle}</p>
        </div>
        <div className="flex shrink-0 items-center gap-4">
          <SeeAllLink href={localePath(lang, "/nomad-homes")} />
          <CarouselArrows controls={controls} />
        </div>
      </div>
      <CarouselRow
        label={t.title}
        items={items}
        sectionKey="nomad-homes"
        controls={controls}
        itemClassName={HOME_ITEM}
        getKey={(x) => x.id}
        renderItem={(x) => <NomadHomeCard home={x} />}
        className="mt-4"
      />
    </section>
  );
}
