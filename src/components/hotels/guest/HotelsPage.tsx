import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { ErrorBlock } from "@/components/LoadingBlock";
import { HotelCard } from "@/components/hotels/guest/HotelCard";
import { StayFields, useStayDates, type HotelsPatch } from "@/components/hotels/guest/StayFields";
import { SelectBox } from "@/components/hotels/SelectBox";
import { primaryButtonClass, secondaryButtonClass, selectClass } from "@/components/hotels/styles";
import { ListSkeleton } from "@/components/Skeletons";
import { formatNumberIn, routeTo, useLang, useT } from "@/i18n";
import { HOTEL_KINDS } from "@/lib/hotelCabinet";
import {
  HOTELS_MAX_ITEMS,
  HOTELS_PAGE_SIZE,
  regionName,
  useHotels,
  type HotelsList,
  type HotelsSearch,
} from "@/lib/hotels";
import { useRegions, type RegionRow } from "@/lib/organizer";
import { cn } from "@/lib/utils";

const MAX_PRICES = [1000, 2000, 3000, 5000, 10_000, 20_000];

/**
 * /hotels, /en/hotels, /ky/hotels (docs/hotels-plan.md, О5): the dates and the
 * guests, the kinds, the region and the price, then the properties. With dates
 * only those with free places. Every filter is in the address.
 */
export function HotelsPage({
  search,
  initial,
  onSearch,
}: {
  search: HotelsSearch;
  initial: { list: HotelsList | null; regions: RegionRow[] | null };
  onSearch: (patch: HotelsPatch) => void;
}) {
  const lang = useLang();
  const dict = useT().hotels;
  const t = dict.guest;
  const regions = useRegions(initial.regions).data ?? [];
  // «Показать ещё» holds for the filters it was pressed with.
  const key = JSON.stringify(search);
  const [more, setMore] = useState<string | null>(null);
  const limit = more === key ? HOTELS_MAX_ITEMS : HOTELS_PAGE_SIZE;
  const list = useHotels(lang, search, limit, limit === HOTELS_PAGE_SIZE ? initial.list : null);
  const items = list.data?.items ?? [];
  const stay = useStayDates(search, onSearch);
  const filtered = Object.keys(search).length > 0;
  const prices = [...new Set([...MAX_PRICES, ...(search.max ? [search.max] : [])])].sort(
    (a, b) => a - b,
  );

  return (
    <div className="container-page section-y">
      <section className="rounded-[24px] bg-secondary px-5 py-8 sm:px-8 md:px-12 md:py-12">
        <h1 className="h1-display text-foreground">{t.title}</h1>
        <p className="mt-2 max-w-2xl text-[16px] text-muted-foreground md:text-[18px]">
          {t.subtitle}
        </p>
        <div className="mt-6 max-w-xl rounded-[16px] bg-card p-4 shadow-[var(--shadow-card)] sm:p-5">
          <StayFields
            id="hotels"
            stay={stay}
            guests={search.guests ?? 1}
            onGuests={(n) => onSearch({ guests: n })}
          />
          {search.in ? (
            <button
              type="button"
              onClick={() => onSearch({ in: undefined, out: undefined })}
              className="mt-2 inline-flex min-h-11 items-center text-[15px] font-semibold text-primary hover:underline"
            >
              {t.clearDates}
            </button>
          ) : null}
        </div>
      </section>

      <div
        role="group"
        aria-label={t.kindsLabel}
        className="-mx-4 mt-6 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0"
      >
        {[undefined, ...HOTEL_KINDS].map((kind) => (
          <button
            key={kind ?? "all"}
            type="button"
            aria-pressed={search.kind === kind}
            onClick={() => onSearch({ kind: search.kind === kind ? undefined : kind })}
            className={cn(
              "press inline-flex h-11 shrink-0 items-center whitespace-nowrap rounded-full border px-4 text-[14px] font-semibold transition-colors duration-150",
              search.kind === kind
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            {kind ? dict.kinds[kind] : t.allKinds}
          </button>
        ))}
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-[minmax(0,260px)_minmax(0,220px)_1fr] sm:items-end">
        <label className="flex min-w-0 flex-col gap-1.5 text-[14px] font-semibold text-foreground">
          {t.region}
          <SelectBox>
            <select
              value={search.region ?? ""}
              onChange={(e) => onSearch({ region: e.target.value || undefined })}
              className={selectClass}
            >
              <option value="">{t.regionAll}</option>
              {regions.map((r) => (
                <option key={r.id} value={r.id}>
                  {regionName(r, lang)}
                </option>
              ))}
            </select>
          </SelectBox>
        </label>
        <label className="flex min-w-0 flex-col gap-1.5 text-[14px] font-semibold text-foreground">
          {t.maxPrice}
          <SelectBox>
            <select
              value={search.max ?? ""}
              onChange={(e) => onSearch({ max: Number(e.target.value) || undefined })}
              className={selectClass}
            >
              <option value="">{t.maxPriceAny}</option>
              {prices.map((p) => (
                <option key={p} value={p}>
                  {t.maxPriceUpTo.replace("{price}", formatNumberIn(lang, p))}
                </option>
              ))}
            </select>
          </SelectBox>
        </label>
        {items.length ? (
          <p className="text-[14px] text-muted-foreground sm:text-right" data-testid="hotels-found">
            {t.found.replace("{n}", String(list.data?.total ?? 0))}
          </p>
        ) : null}
      </div>

      <section className="mt-6" aria-busy={list.isFetching}>
        {list.isError ? (
          <ErrorBlock onRetry={() => void list.refetch()} />
        ) : !list.data ? (
          <ListSkeleton />
        ) : items.length === 0 ? (
          <div className="rounded-[16px] border border-dashed border-border bg-card px-5 py-10 text-center">
            <p className="text-[16px] text-foreground" data-testid="hotels-empty">
              {t.empty}
            </p>
            {filtered ? (
              <button
                type="button"
                onClick={() =>
                  onSearch({
                    in: undefined,
                    out: undefined,
                    guests: undefined,
                    kind: undefined,
                    region: undefined,
                    max: undefined,
                  })
                }
                className={cn(secondaryButtonClass, "mt-4")}
              >
                {t.reset}
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <ul
              className={cn(
                "grid gap-4 transition-opacity duration-150 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3",
                // The cards of the former dates or filters, until the answer comes.
                list.isPlaceholderData && "opacity-60",
              )}
            >
              {items.map((h, i) => (
                <li key={h.id} className="min-w-0">
                  <HotelCard hotel={h} search={search} dates={list.data.dates} eager={i < 3} />
                </li>
              ))}
            </ul>
            {(list.data.total ?? 0) > items.length && limit < HOTELS_MAX_ITEMS ? (
              <div className="mt-8 flex justify-center">
                <button
                  type="button"
                  disabled={list.isFetching}
                  onClick={() => setMore(key)}
                  className={secondaryButtonClass}
                >
                  {t.more}
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>

      <section className="mt-14 flex flex-col items-start gap-4 rounded-[20px] border border-primary/30 bg-card p-6 shadow-[var(--shadow-card)] md:flex-row md:items-center md:justify-between md:p-8">
        <div className="min-w-0">
          <h2 className="text-[20px] font-bold leading-snug text-foreground md:text-[22px]">
            {t.owner.title}
          </h2>
          <p className="mt-1.5 max-w-2xl text-[15px] text-muted-foreground">{t.owner.text}</p>
        </div>
        <Link to={routeTo(lang, "/hotel-business")} className={cn(primaryButtonClass, "shrink-0")}>
          {t.owner.cta}
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      </section>
    </div>
  );
}
