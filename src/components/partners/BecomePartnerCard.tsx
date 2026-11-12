import { useT } from "@/i18n";
import { cn } from "@/lib/utils";

/*
 * «Станьте партнёром» (docs/partners.md, «Стать партнёром»): the card that
 * always stands in the partners row and on /partners, and the hero of
 * /partnership. Built from the owner's mockup (the ram with the backpack
 * pointing at «Здесь может быть ваш логотип!»): the ram is cut out of it
 * (public/partners/become-partner-ram-*.webp) on the card's own background,
 * the words are text, so they follow the page's language.
 */

/** The background of the mockup's card: the ram's picture sits on it seamlessly. */
export const BECOME_PARTNER_BG = "#FAFBF5";
const RAM_360 = "/partners/become-partner-ram-360.webp";
const RAM_720 = "/partners/become-partner-ram-720.webp";
/** The picture's width to height (570 × 720). */
const RAM_RATIO = 570 / 720;

/** The ram, as tall as its box, standing in the bottom right corner. */
export function BecomePartnerRam({
  className,
  sizes,
  eager = false,
}: {
  className?: string;
  /** How wide the picture is shown, for srcset. */
  sizes: string;
  eager?: boolean;
}) {
  return (
    <img
      src={RAM_360}
      srcSet={`${RAM_360} ${Math.round(360 * RAM_RATIO)}w, ${RAM_720} ${Math.round(720 * RAM_RATIO)}w`}
      sizes={sizes}
      alt=""
      aria-hidden
      draggable={false}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      className={cn("pointer-events-none select-none", className)}
    />
  );
}

/**
 * The 2:1 picture of the card: the call on the left, the ram on the right.
 * It fills its box (`relative`, a 2:1 frame); sizes follow the box's width
 * (container units), so the same picture works at 280 px in the row on a
 * phone and wider on /partners.
 */
export function BecomePartnerArt({ eager = false }: { eager?: boolean }) {
  const t = useT().partners.become;
  return (
    <div
      className="@container absolute inset-0 overflow-hidden"
      style={{ backgroundColor: BECOME_PARTNER_BG }}
    >
      <BecomePartnerRam
        eager={eager}
        sizes="(min-width: 768px) 143px, 111px"
        className="absolute bottom-0 right-0 h-full w-auto"
      />
      <div className="relative flex h-full w-[62%] flex-col justify-center gap-[4cqw] pl-[6cqw]">
        <p className="text-[6.2cqw] font-extrabold leading-[1.08] tracking-[-0.01em] text-[#1d1f1c]">
          {t.cardTitle}
        </p>
        <span className="inline-flex self-start whitespace-nowrap rounded-full bg-primary px-[4.6cqw] py-[2.2cqw] text-[3.9cqw] font-semibold leading-none text-primary-foreground shadow-sm">
          {t.cardCta}
        </span>
      </div>
    </div>
  );
}

/** The dashed «Ваш логотип» box of the mockup (the hero of /partnership). */
export function LogoPlaceholder({ className }: { className?: string }) {
  const t = useT().partners.become;
  return (
    <div
      aria-hidden
      className={cn(
        "flex shrink-0 flex-col items-center justify-center gap-1 rounded-[18px] border-2 border-dashed border-[#9a9a94] text-center text-[#8d8d87]",
        className,
      )}
    >
      <span className="text-[32px] font-light leading-none">+</span>
      <span className="px-2 text-[13px] font-medium uppercase leading-tight tracking-wide">
        {t.logoPlaceholder}
      </span>
    </div>
  );
}
