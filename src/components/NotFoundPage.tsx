import { Link } from "@tanstack/react-router";
import { MountainsImage } from "@/components/MountainsImage";
import { routeTo, useLang, useT } from "@/i18n";

/**
 * «Page not found» (HTTP 404, docs/seo.md): unknown addresses, and tours,
 * organizers, partners, contests and entries the server could not find.
 */
export function NotFoundPage() {
  const lang = useLang();
  const t = useT().notFound;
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
