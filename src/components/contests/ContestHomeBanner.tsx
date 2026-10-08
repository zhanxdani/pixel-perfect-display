import { Link } from "@tanstack/react-router";
import { ArrowRight, Trophy } from "lucide-react";
import {
  ContestCountdown,
  ContestImage,
  ContestStatusBadge,
} from "@/components/contests/ContestBits";
import { useLang, useT } from "@/i18n";
import { useContestBanner } from "@/lib/contests";

/** A slim strip on the home page while a contest is announced, open or voting. */
export function ContestHomeBanner() {
  const lang = useLang();
  const t = useT().contests.banner;
  const banner = useContestBanner(lang);
  const c = banner.data;
  if (!c) return null;

  const cta = c.status === "accepting" ? t.participate : c.status === "voting" ? t.vote : t.more;
  const en = lang === "en";

  return (
    <section className="container-page py-4 md:py-6" aria-label={t.label}>
      <Link
        to={
          c.status === "accepting"
            ? en
              ? "/en/contests/$slug/submit"
              : "/contests/$slug/submit"
            : en
              ? "/en/contests/$slug"
              : "/contests/$slug"
        }
        params={{ slug: c.slug }}
        {...(c.status === "voting" ? { hash: "contest-gallery" } : {})}
        className="group flex items-center gap-4 rounded-[16px] border border-border bg-card p-3 shadow-[var(--shadow-card)] transition-shadow duration-150 hover:shadow-[var(--shadow-card-hover)] sm:p-4"
      >
        <div className="relative aspect-square w-20 shrink-0 overflow-hidden rounded-[12px] bg-muted sm:aspect-[16/9] sm:w-40">
          {c.cover_url ? (
            <ContestImage
              url={c.cover_url}
              alt=""
              sizes="(min-width: 640px) 160px, 80px"
              widths={[160, 320]}
              className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-primary">
              <Trophy className="h-6 w-6" />
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t.label}
            </span>
            <ContestStatusBadge status={c.status} className="py-0.5 text-[12px]" />
          </div>
          <p className="line-clamp-2 text-[16px] font-bold leading-snug text-foreground sm:text-[18px]">
            {c.title}
          </p>
          <ContestCountdown contest={c} className="text-[14px] text-muted-foreground" />
        </div>
        <span className="hidden h-11 shrink-0 items-center gap-2 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 group-hover:bg-primary/90 sm:inline-flex">
          {cta}
          <ArrowRight className="h-4 w-4" />
        </span>
        <ArrowRight className="h-5 w-5 shrink-0 text-primary sm:hidden" aria-hidden />
      </Link>
    </section>
  );
}
