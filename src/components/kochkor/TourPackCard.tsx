import { useRouterState } from "@tanstack/react-router";
import { Backpack } from "lucide-react";
import { useEffect, useState } from "react";
import { useT } from "@/i18n";
import type { PublicTour } from "@/lib/booking";
import { useTourDepartures } from "@/lib/departures";
import { isMiniApp } from "@/lib/tma";
import { WORLD_CATEGORY_SLUG } from "@/lib/world";
import { bishkekNoon, kochkorHiddenOn, packDeparture, tourPackGuess } from "./kochkor";
import { openKochkor } from "./open";

/**
 * «Что взять в этот тур» on the tour page (docs/kochkor-helper.md): the ram
 * opens with the tour's own list, no questions — the kind of trip and the
 * night are guessed from the tour, the season is that of the nearest
 * departure (docs/departures.md), or now when the tour has none. Not for trips abroad,
 * and only where the ram itself is (not in previews in the admin or the
 * tour wizard, not inside the Telegram Mini App).
 */
export function TourPackCard({ tour, className }: { tour: PublicTour; className?: string }) {
  const t = useT().ram.tourPack;
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [inMiniApp, setInMiniApp] = useState(false);
  useEffect(() => setInMiniApp(isMiniApp()), []);
  const available =
    tour.status === "published" &&
    !inMiniApp &&
    !kochkorHiddenOn(pathname) &&
    !(tour.categories ?? []).some((c) => c.slug === WORLD_CATEGORY_SLUG);
  // The same query as the booking card above: no request of its own.
  const departures = useTourDepartures(tour.id, available && tour.format === "group").data;
  const departure = packDeparture(departures?.departures);
  const start = () =>
    openKochkor({
      t: "tourPack",
      tour: {
        id: tour.id,
        title: tour.title,
        extra: tour.what_to_bring.slice(0, 30),
        ...(departure ? { departure } : {}),
      },
      pack: tourPackGuess(tour, departure ? bishkekNoon(departure) : undefined),
    });
  // The button «🎒 Что взять с собой» in Telegram opens the tour with ?pack=1:
  // the list right away, and the address without it (a reload does not repeat it).
  useEffect(() => {
    if (!available) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("pack") !== "1") return;
    url.searchParams.delete("pack");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [available, tour.id]);
  if (!available) return null;
  // Phones: the icon and the text side by side, the button under the text
  // (in one row the text got ~70 px at 360 px). From sm: all three in one row.
  return (
    <section
      className={`grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-3 rounded-[16px] border border-primary/30 bg-primary/5 p-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center ${className ?? ""}`}
      data-testid="tour-pack-card"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-primary/15 text-primary">
        <Backpack className="h-5 w-5" aria-hidden />
      </span>
      <div className="min-w-0">
        <h2 className="text-[16px] font-bold text-foreground">{t.title}</h2>
        <p className="text-[14px] text-muted-foreground">{t.text}</p>
      </div>
      <button
        type="button"
        onClick={start}
        className="press col-start-2 justify-self-start rounded-full bg-primary px-4 py-2.5 text-[14px] font-semibold text-primary-foreground hover:bg-primary/90 sm:col-start-auto"
      >
        {t.button}
      </button>
    </section>
  );
}
