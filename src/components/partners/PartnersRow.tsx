import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Marquee } from "@/components/marquee/Marquee";
import { BecomePartnerArt } from "@/components/partners/BecomePartnerCard";
import { PartnerPicture } from "@/components/partners/PartnerPicture";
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

/** A card of the row: a partner, or the «Станьте партнёром» card that always ends it. */
type RowItem = { kind: "partner"; partner: Partner } | { kind: "become" };
const BECOME: RowItem = { kind: "become" };

const CARD =
  "relative flex h-[140px] w-[280px] items-center justify-center overflow-hidden rounded-[16px] border bg-card shadow-[0_12px_28px_-14px_rgba(16,24,40,0.45)] transition-[border-color,box-shadow,transform] duration-150 hover:-translate-y-0.5 hover:shadow-[0_18px_36px_-16px_rgba(16,24,40,0.5)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-[180px] md:w-[360px]";

/** The row moves once its pictures have loaded, or after this long whatever has not. */
const READY_CAP_MS = 4000;
/** Further down a page, the pictures start loading this far before the row comes into view. */
const NEAR_MARGIN = "800px 0px";

/**
 * «Наши партнёры» right under the home hero (docs/partners.md): the shown
 * partners' pictures moving in a row from one edge of the screen to the other
 * (Marquee: it can be dragged by hand, stops under the mouse and for 3 s
 * after a touch, stands still with reduced motion). A card is a 2:1 banner:
 * a wide picture fills it, a logo sits in the middle with room around it.
 * Every card opens the partner's page. The row always ends with the
 * «Станьте партнёром» card (BecomePartnerCard), which opens /partnership.
 * Nothing at all while there are no partners (/partners still shows the card).
 *
 * The pictures load all at once — with the page when the row is `eager` (the
 * home, right under the hero), else once the row is near the screen — not
 * card by card as each comes into view (the browser waited for a card off to
 * the right, and on 4G it stood white for a second or two). The row stands
 * still until they have loaded: a card that is still loading shimmers, then
 * its picture fades in, and only then does the row start moving (READY_CAP_MS
 * at most).
 */

export function PartnersRow({
  initial,
  eager = false,
}: {
  initial?: Partner[] | null | undefined;
  /** Load the pictures with the page (the row is on the first screen). */
  eager?: boolean;
}) {
  const lang = useLang();
  const t = useT().partners;
  const partners = usePartners(initial).data ?? [];
  const sectionRef = useRef<HTMLElement>(null);
  const [near, setNear] = useState(eager);
  useEffect(() => {
    const el = sectionRef.current;
    if (near || !el) return;
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      { rootMargin: NEAR_MARGIN },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [near, partners.length]);
  const [settled, setSettled] = useState<ReadonlySet<string>>(() => new Set());
  const onSettled = useCallback(
    (src: string) => setSettled((prev) => (prev.has(src) ? prev : new Set(prev).add(src))),
    [],
  );
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!near) return;
    const timer = window.setTimeout(() => setWaited(true), READY_CAP_MS);
    return () => window.clearTimeout(timer);
  }, [near]);
  const ready = waited || partners.every((p) => settled.has(p.logo_url));
  if (partners.length === 0) return null;
  const items: RowItem[] = [
    ...partners.map((partner): RowItem => ({ kind: "partner", partner })),
    BECOME,
  ];

  return (
    <section
      ref={sectionRef}
      aria-labelledby="partners-title"
      className="container-page pt-8 md:pt-12"
    >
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
        items={items}
        getKey={(item) => (item.kind === "partner" ? item.partner.id : "become-partner")}
        ariaLabel={t.rowLabel}
        speed={32}
        gap={20}
        paused={!ready}
        renderItem={(item, { hidden }) => {
          if (item.kind === "become") return <BecomeCard eager={near} hidden={hidden} />;
          const p = item.partner;
          return (
            <Link
              to={routeTo(lang, "/partners/$slug")}
              params={{ slug: p.slug }}
              // Repeats are for the eye only: out of the tab order, no name to read twice.
              tabIndex={hidden ? -1 : undefined}
              draggable={false}
              className={cn(CARD, HIGHLIGHT_FRAME[p.highlight ?? "none"])}
            >
              <PartnerPicture
                src={p.logo_url}
                alt={hidden ? "" : p.name}
                name={p.name}
                lazy={!near}
                lowPriority
                draggable={false}
                onSettled={onSettled}
              />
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
          );
        }}
      />
    </section>
  );
}

/** «Станьте партнёром»: the last card of the row, leads to /partnership. */
function BecomeCard({ eager, hidden }: { eager: boolean; hidden: boolean }) {
  const lang = useLang();
  const t = useT().partners.become;
  return (
    <Link
      to={routeTo(lang, "/partnership")}
      tabIndex={hidden ? -1 : undefined}
      draggable={false}
      aria-label={hidden ? undefined : t.cardLabel}
      data-testid={hidden ? undefined : "become-partner-card"}
      className={cn(CARD, "border-primary/40")}
    >
      <BecomePartnerArt eager={eager} />
    </Link>
  );
}
