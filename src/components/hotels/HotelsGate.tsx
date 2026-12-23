import { Link } from "@tanstack/react-router";
import { BedDouble } from "lucide-react";
import type { ReactNode } from "react";
import { routeTo, useLang, useT } from "@/i18n";
import { useHotelsOpen } from "@/lib/hotelCabinet";

/**
 * The pages of «Отели» while the flag `hotels` is off for the one looking
 * (docs/hotels-plan.md): a visitor sees that the section is closed for now.
 */
export function HotelsGate({ children }: { children: ReactNode }) {
  return useHotelsOpen() ? children : <HotelsClosed />;
}

export function HotelsClosed() {
  const lang = useLang();
  const t = useT().hotels.closed;
  return (
    <div className="container-page py-16 md:py-24" data-testid="hotels-closed">
      <div className="mx-auto flex max-w-xl flex-col items-center text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-[16px] bg-secondary text-primary">
          <BedDouble className="h-7 w-7" aria-hidden />
        </span>
        <h1 className="h2-display mt-5 text-foreground">{t.title}</h1>
        <p className="mt-3 text-[17px] text-muted-foreground">{t.text}</p>
        <Link
          to={routeTo(lang, "/tours")}
          className="mt-8 inline-flex h-12 items-center justify-center rounded-[12px] bg-primary px-6 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {t.tours}
        </Link>
      </div>
    </div>
  );
}
