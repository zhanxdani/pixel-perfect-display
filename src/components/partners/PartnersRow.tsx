import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Marquee } from "@/components/marquee/Marquee";
import { routeTo, useLang, useT } from "@/i18n";
import { cn } from "@/lib/utils";
import { usePartners, type Partner, type PartnerHighlight } from "@/lib/partners";

/** The frame and the tag of a marked partner (docs/partners.md, «Выделение»). */
const HIGHLIGHT_FRAME: Record<PartnerHighlight, string> = {
  none: "border-border",
  brand: "border-primary ring-2 ring-primary/35",
  gold: "border-[#C9A227] ring-2 ring-[#C9A227]/40",
};
const HIGHLIGHT_TAG: Record<Exclude<PartnerHighlight, "none">, string> = {
  brand: "bg-primary text-primary-foreground",
  gold: "bg-[#C9A227] text-[#1f1a05]",
};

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
            className={cn(
              "relative flex h-[140px] w-[280px] items-center justify-center overflow-hidden rounded-[16px] border bg-card shadow-[0_12px_28px_-14px_rgba(16,24,40,0.45)] transition-[border-color,box-shadow,transform] duration-150 hover:-translate-y-0.5 hover:shadow-[0_18px_36px_-16px_rgba(16,24,40,0.5)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-[180px] md:w-[360px]",
              HIGHLIGHT_FRAME[p.highlight ?? "none"],
            )}
          >
            <PartnerPicture src={p.logo_url} alt={hidden ? "" : p.name} />
            {p.highlight && p.highlight !== "none" ? (
              <span
                aria-hidden={hidden}
                className={cn(
                  "absolute left-2.5 top-2.5 rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide shadow-sm",
                  HIGHLIGHT_TAG[p.highlight],
                )}
              >
                {t.badge[p.highlight]}
              </span>
            ) : null}
          </Link>
        )}
      />
    </section>
  );
}
