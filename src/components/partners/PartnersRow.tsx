import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Marquee } from "@/components/marquee/Marquee";
import { routeTo, useLang, useT } from "@/i18n";
import { usePartners, type Partner } from "@/lib/partners";

/**
 * «Наши партнёры» right under the home hero (docs/partners.md): the shown
 * partners' pictures moving in a row from one edge of the screen to the other
 * (Marquee: it can be dragged by hand, stops under the mouse and for 3 s
 * after a touch, stands still with reduced motion). A card is a 2:1 banner:
 * a wide picture fills it, a logo sits in the middle with room around it.
 * Every card opens the partner's page. Nothing at all while there are no partners.
 */

/**
 * A banner fills the card: a raster picture at least 900 px wide with a
 * width-to-height ratio between 1.5 and 3 (uploads are resized to 1600 px).
 * Anything else is a logo — an SVG, a small file, a square mark, a wide
 * wordmark — and sits in the middle with room around it.
 */
const BANNER_MIN_WIDTH = 900;
const BANNER_RATIO_MIN = 1.5;
const BANNER_RATIO_MAX = 3;

function isBanner(src: string, width: number, height: number) {
  if (/\.svg(\?|#|$)/i.test(src) || !width || !height) return false;
  const ratio = width / height;
  return width >= BANNER_MIN_WIDTH && ratio >= BANNER_RATIO_MIN && ratio <= BANNER_RATIO_MAX;
}

function PartnerPicture({ src, alt }: { src: string; alt: string }) {
  const [fit, setFit] = useState<"cover" | "contain" | null>(null);
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      draggable={false}
      onLoad={(e) => {
        const img = e.currentTarget;
        setFit(isBanner(src, img.naturalWidth, img.naturalHeight) ? "cover" : "contain");
      }}
      className={
        fit === "cover"
          ? "h-full w-full object-cover"
          : "max-h-full max-w-full object-contain p-5 md:p-6"
      }
    />
  );
}
export function PartnersRow({ initial }: { initial?: Partner[] | null | undefined }) {
  const lang = useLang();
  const t = useT().partners;
  const partners = usePartners(initial).data ?? [];
  if (partners.length === 0) return null;

  return (
    <section aria-labelledby="partners-title" className="container-page pt-8 md:pt-12">
      <div className="flex items-end justify-between gap-4">
        <h2 id="partners-title" className="h2-display text-foreground">
          {t.title}
        </h2>
        <Link
          to={routeTo(lang, "/partners")}
          className="inline-flex min-h-10 shrink-0 items-center text-[15px] font-semibold text-primary hover:underline"
        >
          {t.all}
        </Link>
      </div>
      <Marquee
        // Edge to edge: the logos come in from behind the screen's edges.
        className="mx-[calc(50%-50vw)] mt-4 md:mt-6"
        items={partners}
        getKey={(p) => p.id}
        ariaLabel={t.rowLabel}
        speed={32}
        gap={20}
        renderItem={(p, { hidden }) => (
          <Link
            to={routeTo(lang, "/partners/$slug")}
            params={{ slug: p.slug }}
            // Repeats are for the eye only: out of the tab order, no name to read twice.
            tabIndex={hidden ? -1 : undefined}
            draggable={false}
            className="flex h-[140px] w-[280px] items-center justify-center overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)] transition-[border-color,box-shadow] duration-150 hover:border-primary/40 hover:shadow-[var(--shadow-card-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-[180px] md:w-[360px]"
          >
            <PartnerPicture src={p.logo_url} alt={hidden ? "" : p.name} />
          </Link>
        )}
      />
    </section>
  );
}
