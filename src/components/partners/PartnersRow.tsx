import { Link } from "@tanstack/react-router";
import { Marquee } from "@/components/marquee/Marquee";
import { routeTo, useLang, useT } from "@/i18n";
import { usePartners, type Partner } from "@/lib/partners";

/**
 * «Наши партнёры» under the home hero (docs/partners.md): the logos move in
 * an endless row; a click or a tap opens the partner's page. The row stops
 * under the mouse, on keyboard focus and for 3 s after a touch (Marquee), so
 * a logo is easy to hit on a phone. Not shown while there are no partners.
 */
export function PartnersRow({ initial }: { initial?: Partner[] | null | undefined }) {
  const lang = useLang();
  const t = useT();
  const partners = usePartners(initial).data ?? [];
  if (partners.length === 0) return null;

  return (
    <section
      aria-labelledby="partners-row-title"
      className="border-b border-border bg-card py-5 md:py-6"
    >
      <div className="container-page mb-3 flex items-baseline justify-between gap-4">
        <h2
          id="partners-row-title"
          className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground"
        >
          {t.partners.rowLabel}
        </h2>
        <Link
          to={routeTo(lang, "/partners")}
          className="inline-flex min-h-10 items-center text-[14px] font-semibold text-primary hover:underline"
        >
          {t.partners.all}
        </Link>
      </div>
      <Marquee
        items={partners}
        getKey={(p) => p.id}
        direction="left"
        speed={36}
        gap={16}
        ariaLabel={t.partners.rowLabel}
        renderItem={(p, { hidden }) => (
          <Link
            to={routeTo(lang, "/partners/$slug")}
            params={{ slug: p.slug }}
            tabIndex={hidden ? -1 : undefined}
            title={p.name}
            draggable={false}
            className="flex h-16 w-36 items-center justify-center rounded-[12px] border border-border bg-background px-4 transition-[border-color,box-shadow] duration-150 hover:border-primary/40 hover:shadow-[var(--shadow-card)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary md:h-20 md:w-44"
          >
            <img
              src={p.logo_url}
              alt={hidden ? "" : t.partners.logoAlt.replace("{name}", p.name)}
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
