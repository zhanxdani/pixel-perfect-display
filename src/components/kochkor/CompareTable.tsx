import { useQueries, useQuery } from "@tanstack/react-query";
import type { MouseEvent, ReactNode } from "react";
import { ApproxPrice } from "@/components/ApproxPrice";
import {
  formatDurationIn,
  formatNumberIn,
  formatRatingIn,
  localePath,
  type SiteLang,
  useDictionary,
} from "@/i18n";
import { fetchPublicTour, fetchTourPage, type PublicTour } from "@/lib/booking";
import { catalogKey, fetchCatalogTours } from "@/lib/tours";
import { cn } from "@/lib/utils";

/**
 * «⚖️ Сравнить» (docs/kochkor-helper.md, «Сравнить туры»): two or three tours
 * side by side — price, duration, rating, format, difficulty, region, what is
 * included. The cheapest and the best rated are marked. Texts in the chat's
 * language (`lang`); the rating and the region from the catalog's cards.
 */
export function CompareTable({
  slugs,
  lang,
  onLink,
}: {
  slugs: string[];
  lang: SiteLang;
  onLink: (e: MouseEvent<HTMLAnchorElement>, href: string) => void;
}) {
  const dict = useDictionary(lang);
  const t = dict.ram.compare;
  const pages = useQueries({
    queries: slugs.map((slug) => ({
      queryKey: ["kochkor-compare", lang, slug],
      staleTime: 5 * 60 * 1000,
      queryFn: () => (lang === "ru" ? fetchPublicTour({ slug }) : fetchTourPage(slug, lang)),
    })),
  });
  const catalog = useQuery({ queryKey: catalogKey(lang), queryFn: () => fetchCatalogTours(lang) });

  if (pages.some((q) => q.isPending)) {
    return (
      <div
        className="h-40 animate-pulse rounded-[14px] border border-border bg-card"
        aria-busy="true"
      />
    );
  }
  const tours = pages.map((q) => q.data).filter((x): x is PublicTour => !!x);
  if (tours.length < 2) return <p className="text-[14px] text-muted-foreground">{t.unavailable}</p>;

  const card = (id: string) => catalog.data?.find((c) => c.id === id);
  const minPrice = Math.min(...tours.map((x) => x.price_kgs));
  const rated = tours.map((x) => card(x.id)).filter((c) => c && c.total_reviews > 0);
  const bestRating = rated.length ? Math.max(...rated.map((c) => c!.average_rating)) : null;

  const rows: { label: string; cells: { value: ReactNode; best?: boolean }[] }[] = [
    {
      label: t.rows.price,
      cells: tours.map((x) => ({
        value: (
          <>
            {dict.ram.price.replace("{price}", formatNumberIn(lang, x.price_kgs))}
            <ApproxPrice som={x.price_kgs} lang={lang} className="block text-[12px] font-normal" />
          </>
        ),
        best: tours.length > 1 && x.price_kgs === minPrice,
      })),
    },
    {
      label: t.rows.duration,
      cells: tours.map((x) => ({
        value: x.duration_hours ? formatDurationIn(lang, x.duration_hours) : "—",
      })),
    },
    {
      label: t.rows.rating,
      cells: tours.map((x) => {
        const c = card(x.id);
        return c && c.total_reviews > 0
          ? {
              value: `${formatRatingIn(lang, c.average_rating)} ★ (${c.total_reviews})`,
              best: bestRating !== null && c.average_rating === bestRating && rated.length > 1,
            }
          : { value: t.noReviews };
      }),
    },
    {
      label: t.rows.format,
      cells: tours.map((x) => ({
        value:
          x.format === "individual"
            ? dict.catalog.individual
            : x.max_participants
              ? t.groupUpTo.replace("{n}", String(x.max_participants))
              : dict.catalog.group,
      })),
    },
    {
      label: t.rows.difficulty,
      cells: tours.map((x) => ({
        value:
          dict.tourPage.difficulty[x.difficulty as keyof typeof dict.tourPage.difficulty] ?? "—",
      })),
    },
    {
      label: t.rows.region,
      cells: tours.map((x) => ({ value: card(x.id)?.region_name ?? x.regions?.[0]?.name ?? "—" })),
    },
    {
      label: t.rows.included,
      cells: tours.map((x) => ({
        value: x.included.length
          ? `${x.included.slice(0, 3).join(", ")}${x.included.length > 3 ? ` +${x.included.length - 3}` : ""}`
          : "—",
      })),
    },
  ];

  return (
    <div
      className="overflow-x-auto rounded-[14px] border border-border bg-card"
      data-testid="kochkor-compare"
    >
      <table className="w-full table-fixed border-collapse text-left text-[13px]">
        <thead>
          <tr>
            {/* The empty corner: a cell, not a header (an empty <th> is a nameless column header). */}
            <td className="w-[84px] p-2" />
            {tours.map((x) => {
              const href = localePath(lang, `/tours/${x.slug}`);
              return (
                <th key={x.id} scope="col" className="p-2 align-top">
                  <a
                    href={href}
                    onClick={(e) => onLink(e, href)}
                    className="line-clamp-3 font-semibold leading-snug text-primary hover:underline"
                  >
                    {x.title}
                  </a>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-t border-border">
              <th scope="row" className="p-2 align-top font-medium text-muted-foreground">
                {r.label}
              </th>
              {r.cells.map((c, i) => (
                <td
                  key={i}
                  className={cn(
                    "p-2 align-top text-foreground [overflow-wrap:anywhere]",
                    c.best && "font-bold text-success",
                  )}
                  {...(c.best ? { "data-best": "" } : {})}
                >
                  {c.value}
                  {c.best ? <span className="sr-only"> · {t.best}</span> : null}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
