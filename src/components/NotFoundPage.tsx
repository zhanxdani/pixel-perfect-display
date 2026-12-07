import { Link } from "@tanstack/react-router";
import { MountainsImage } from "@/components/MountainsImage";
import { routeTo, useLang, useT, type Dict } from "@/i18n";

/** What was not found: its own heading and text («Тур не найден»); none — any page. */
export type NotFoundKind =
  "tour" | "organizer" | "partner" | "contest" | "entry" | "shopItem" | "shopSeller" | "home";

const KIND_TEXTS: Record<NotFoundKind, (d: Dict) => { title: string; text: string }> = {
  tour: (d) => ({ title: d.pages.tourDetail.notFound, text: d.pages.tourDetail.notFoundText }),
  organizer: (d) => ({ title: d.organizerPage.notFound, text: d.organizerPage.notFoundText }),
  partner: (d) => ({ title: d.partners.notFound, text: d.partners.notFoundText }),
  contest: (d) => ({ title: d.contests.notFound.title, text: d.contests.notFound.text }),
  entry: (d) => ({ title: d.contests.entry.notFound, text: d.contests.entry.notFoundText }),
  shopItem: (d) => ({ title: d.shop.item.notFound, text: d.shop.item.notFoundText }),
  shopSeller: (d) => ({ title: d.shop.sellers.notFound, text: d.shop.sellers.notFoundText }),
  home: (d) => ({ title: d.homes.page.notFound, text: d.homes.page.notFoundText }),
};

/**
 * «Page not found» (HTTP 404, docs/seo.md): unknown addresses, and tours,
 * organizers, partners, contests and entries the server could not find.
 */
export function NotFoundPage({ kind }: { kind?: NotFoundKind }) {
  const lang = useLang();
  const d = useT();
  const t = { ...d.notFound, ...(kind ? KIND_TEXTS[kind](d) : {}) };
  return (
    <div className="container-page py-10 md:py-16">
      <div className="relative isolate overflow-hidden rounded-[24px]">
        <MountainsImage
          alt={t.imageAlt}
          priority
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-foreground/80 via-foreground/45 to-foreground/15" />
        <div className="relative flex min-h-[460px] flex-col justify-end p-6 md:min-h-[560px] md:p-12">
          <span className="text-[15px] font-semibold text-card/80">404</span>
          <h1 className="h1-display mt-3 max-w-2xl text-card">{t.title}</h1>
          <p className="mt-4 max-w-lg text-[17px] text-card/85">{t.text}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              to={routeTo(lang, "/")}
              className="inline-flex h-12 items-center justify-center rounded-[12px] bg-card px-5 text-[15px] font-semibold text-primary transition-colors duration-150 hover:bg-card/90"
            >
              {t.home}
            </Link>
            <Link
              to={routeTo(lang, "/tours")}
              className="inline-flex h-12 items-center justify-center rounded-[12px] border border-card/60 px-5 text-[15px] font-semibold text-card transition-colors duration-150 hover:bg-card/10"
            >
              {t.tours}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
