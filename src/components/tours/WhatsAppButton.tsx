import { WhatsAppLogo } from "@/components/auth/WhatsAppSignIn";
import { localePath, useLang, useT } from "@/i18n";
import { waLink } from "@/lib/contactLinks";
import { countTour } from "@/lib/featured";
import { absolute } from "@/lib/seo";
import { cn } from "@/lib/utils";

/**
 * «Написать в WhatsApp» (docs/whatsapp-button.md): the organizer's chat with a
 * ready message naming the tour and its link. A tour's click is counted
 * (track_tour 'whatsapp'); the organizer sees the number in «Мои туры».
 */
export function WhatsAppButton({
  digits,
  message,
  tourId,
  compact = false,
  className,
}: {
  digits: string;
  message: string;
  /** Count the click for this tour. */
  tourId?: string | undefined;
  /** Icon only (the phone's booking bar). */
  compact?: boolean | undefined;
  className?: string | undefined;
}) {
  const label = useT().tourPage.whatsapp;
  return (
    <a
      href={waLink(digits, message)}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="whatsapp-button"
      aria-label={compact ? label : undefined}
      title={compact ? label : undefined}
      onClick={() => (tourId ? countTour(tourId, "whatsapp") : undefined)}
      className={cn(
        "press inline-flex items-center justify-center gap-2 rounded-[12px] border border-border bg-card text-[15px] font-semibold text-foreground hover:bg-secondary active:bg-secondary",
        compact ? "h-11 w-11 shrink-0" : "h-12 w-full px-5",
        className,
      )}
    >
      <WhatsAppLogo className={compact ? "h-6 w-6" : "h-5 w-5"} />
      {compact ? null : label}
    </a>
  );
}

/** The tour page's button: null when the tour has no number. */
export function TourWhatsAppButton({
  tour,
  compact,
  className,
}: {
  tour: { id: string; slug: string; title: string; whatsapp?: string | null | undefined };
  compact?: boolean | undefined;
  className?: string | undefined;
}) {
  const lang = useLang();
  const t = useT().tourPage;
  if (!tour.whatsapp) return null;
  const url = absolute(localePath(lang, `/tours/${tour.slug}`));
  const message = t.whatsappMessage.replace("{title}", tour.title).replace("{url}", url);
  return (
    <WhatsAppButton
      digits={tour.whatsapp}
      message={message}
      tourId={tour.id}
      compact={compact}
      className={className}
    />
  );
}
