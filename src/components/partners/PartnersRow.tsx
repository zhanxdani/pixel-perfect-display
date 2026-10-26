import { Link } from "@tanstack/react-router";
import { Marquee } from "@/components/marquee/Marquee";
import { routeTo, useLang, useT } from "@/i18n";
import { usePartners, type Partner } from "@/lib/partners";

/**
 * «Наши партнёры» right under the home hero (docs/partners.md): the shown
 * partners' logos moving in a row from one edge of the screen to the other
 * (Marquee: it can be dragged by hand, stops under the mouse and for 3 s
 * after a touch, stands still with reduced motion). Every logo opens the
 * partner's page. Nothing at all while there are no partners.
 */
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
        gap={16}
        renderItem={(p, { hidden }) => (
          <Link
            to={routeTo(lang, "/partners/$slug")}
            params={{ slug: p.slug }}
            // Repeats are for the eye only: out of the tab order, no name to read twice.
            tabIndex={hidden ? -1 : undefined}
            draggable={false}
            className="flex h-20 w-40 items-center justify-center rounded-[14px] border border-border bg-card px-4 py-3 shadow-[var(--shadow-card)] transition-[border-color,box-shadow] duration-150 hover:border-primary/40 hover:shadow-[var(--shadow-card-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-24 md:w-48"
          >
            <img
              src={p.logo_url}
              alt={hidden ? "" : p.name}
              loading="lazy"
              decoding="async"
              draggable={false}
              className="max-h-full max-w-full object-contain"
            />
          </Link>
        )}
      />
    </section>
  );
}
