import { Link } from "@tanstack/react-router";
import { ArrowLeft, BedDouble, Check, EyeOff, Images, MapPin, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ApproxPrice } from "@/components/ApproxPrice";
import { HotelRating, SampleBadge } from "@/components/hotels/guest/HotelCard";
import { HotelRequestForm } from "@/components/hotels/guest/HotelRequestForm";
import type { HotelsPatch } from "@/components/hotels/guest/StayFields";
import { HotelReviewReport } from "@/components/hotels/HotelReviewReport";
import { noteClass, panelClass, secondaryButtonClass, warnClass } from "@/components/hotels/styles";
import { Lightbox } from "@/components/Lightbox";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { Stars } from "@/components/organizer/ReviewCard";
import { count, formatDateIn, formatNumberIn, routeTo, UNITS, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import {
  hotelPlace,
  hotelWhere,
  offeredUnit,
  placesLeft,
  stayProblem,
  useHotel,
  type HotelPage,
  type HotelPageReview,
  type HotelPageUnit,
  type HotelsSearch,
  type StayProblem,
} from "@/lib/hotels";
import { monthsText } from "@/lib/season";
import { cn } from "@/lib/utils";

/**
 * /hotels/<address> (docs/hotels-plan.md, О5): the photos, the description, the
 * amenities, the approximate place, the places with their prices, the reviews
 * and the request. The exact address and the owner's WhatsApp are not here for
 * anyone: they come with an accepted request.
 */
export function HotelGuestPage({
  slug,
  search,
  initial,
  onSearch,
}: {
  slug: string;
  search: HotelsSearch;
  initial: HotelPage | null | undefined;
  onSearch: (patch: HotelsPatch) => void;
}) {
  const lang = useLang();
  const all = useT();
  const dict = all.hotels;
  const t = dict.page;
  const query = useHotel(slug, lang, search, initial);
  const h = query.data;
  const [picked, setPicked] = useState<string | null>(null);

  // Back from the sign-in, or from «Выбрать»: to the form.
  useEffect(() => {
    if (h && window.location.hash === "#hotel-request") toForm();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [h?.id]);

  const back = (
    <Link
      to={routeTo(lang, "/hotels")}
      search={search}
      className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-primary hover:underline"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      {t.back}
    </Link>
  );
  if (query.isPending) {
    return (
      <div className="container-page section-y">
        <LoadingBlock />
      </div>
    );
  }
  if (query.isError && !h) {
    return (
      <div className="container-page section-y">
        <ErrorBlock onRetry={() => void query.refetch()} />
      </div>
    );
  }
  if (!h) {
    return (
      <section className="container-page section-y">
        {back}
        <h1 className="h2-display mt-6 text-foreground">{t.notFound}</h1>
        <p className="mt-3 max-w-xl text-[17px] text-muted-foreground">{t.notFoundText}</p>
      </section>
    );
  }

  const guests = search.guests ?? 1;
  const unit = h.units.find((u) => u.id === picked) ?? offeredUnit(h.units, guests) ?? h.units[0];
  const note = h.preview ? t.preview : null;
  const refusal = h.is_sample ? dict.request.sample : h.own ? dict.request.own : null;
  const facts = [
    t.arrival.replace("{from}", h.check_in_time).replace("{to}", h.check_out_time),
    h.kids_ok ? t.kidsYes : t.kidsNo,
    h.pets_ok ? t.petsYes : t.petsNo,
  ];
  const season =
    h.season_months.length < 12
      ? t.season.replace("{months}", monthsText(h.season_months, all.tourPage.weather.months))
      : null;

  return (
    <div className="container-page section-y">
      {back}
      {note ? (
        <p className={cn(warnClass, "mt-3")} data-testid="hotel-preview">
          <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
          {note}
        </p>
      ) : null}
      <div className="mt-4 grid gap-8 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-x-10">
        <div className="min-w-0 lg:col-start-1">
          <Gallery key={h.id} hotel={h} />
          <p className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] text-muted-foreground">
            <span>{dict.kinds[h.kind]}</span>
            <HotelRating hotel={h} />
            {h.is_sample ? <SampleBadge /> : null}
          </p>
          <h1 className="h1-display mt-1 text-foreground [overflow-wrap:anywhere]">{h.title}</h1>
          <p className="mt-2 flex items-start gap-2 text-[16px] text-foreground [overflow-wrap:anywhere]">
            <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
            {hotelPlace(h)}
          </p>
          <ul className="mt-4 flex flex-wrap gap-2 text-[14px] text-foreground">
            {facts.map((f) => (
              <li key={f} className="rounded-full bg-secondary px-3 py-1.5">
                {f}
              </li>
            ))}
            {season ? (
              <li data-testid="hotel-season" className="rounded-full bg-secondary px-3 py-1.5">
                {season}
              </li>
            ) : null}
          </ul>
        </div>

        <aside className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <div
            id="hotel-request"
            className={cn(panelClass, "scroll-mt-28 md:p-6 lg:sticky lg:top-28")}
          >
            <h2 className="mb-4 text-[20px] font-bold text-foreground">{dict.request.title}</h2>
            {refusal ? (
              <p className={noteClass}>{refusal}</p>
            ) : h.preview || !unit ? (
              <p className={noteClass}>{h.preview ? t.preview : t.busy}</p>
            ) : (
              <HotelRequestForm
                key={h.id}
                hotel={h}
                search={search}
                unit={unit}
                onUnit={setPicked}
                onSearch={onSearch}
                updating={query.isPlaceholderData}
                problem={stayProblem(h, unit, guests)}
              />
            )}
          </div>
        </aside>

        <div className="flex min-w-0 flex-col gap-10 lg:col-start-1">
          <section>
            <h2 className="text-[20px] font-bold text-foreground">{t.units}</h2>
            <ul className="mt-4 flex flex-col gap-4">
              {h.units.map((u) => (
                <li key={u.id}>
                  <UnitCard
                    unit={u}
                    dated={!!h.dates}
                    guests={guests}
                    problem={h.dates ? stayProblem(h, u, guests) : null}
                    chosen={u.id === unit?.id}
                    onChoose={
                      refusal || h.preview
                        ? undefined
                        : () => {
                            setPicked(u.id);
                            toForm();
                          }
                    }
                  />
                </li>
              ))}
            </ul>
          </section>

          {h.description ? (
            <section>
              <h2 className="text-[20px] font-bold text-foreground">{t.about}</h2>
              <p
                dir="auto"
                className="mt-3 max-w-2xl whitespace-pre-line text-[16px] leading-relaxed text-foreground [overflow-wrap:anywhere]"
              >
                {h.description}
              </p>
            </section>
          ) : null}

          {h.amenities.length ? (
            <section>
              <h2 className="text-[20px] font-bold text-foreground">{t.amenities}</h2>
              <Amenities items={h.amenities} className="mt-3 text-[16px]" />
            </section>
          ) : null}

          <section>
            <h2 className="text-[20px] font-bold text-foreground">{t.where}</h2>
            <p
              data-testid="hotel-where"
              className="mt-3 text-[16px] text-foreground [overflow-wrap:anywhere]"
            >
              {hotelWhere(h)}
              {h.location?.altitude
                ? ` · ${t.altitude.replace("{n}", formatNumberIn(lang, h.location.altitude))}`
                : null}
            </p>
            <p className="mt-1 text-[15px] text-muted-foreground">{t.addressLater}</p>
            {h.point ? (
              <a
                href={`https://www.google.com/maps?q=${h.point.lat},${h.point.lng}`}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(secondaryButtonClass, "mt-3")}
              >
                <MapPin className="h-4 w-4" aria-hidden />
                {t.map}
              </a>
            ) : null}
          </section>

          {h.rules ? (
            <section>
              <h2 className="text-[20px] font-bold text-foreground">{t.rules}</h2>
              <p
                dir="auto"
                className="mt-3 max-w-2xl whitespace-pre-line text-[16px] text-foreground [overflow-wrap:anywhere]"
              >
                {h.rules}
              </p>
            </section>
          ) : null}

          <section data-testid="hotel-reviews">
            <h2 className="text-[20px] font-bold text-foreground">{t.reviews}</h2>
            {h.reviews.length ? (
              <ul className="mt-4 flex flex-col gap-4">
                {h.reviews.map((r) => (
                  <li key={r.id}>
                    <Review review={r} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-[16px] text-muted-foreground">{t.noReviews}</p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

const toForm = () =>
  document.getElementById("hotel-request")?.scrollIntoView({ behavior: "smooth", block: "start" });

function Gallery({ hotel: h }: { hotel: HotelPage }) {
  const t = useT().hotels.page;
  const [index, setIndex] = useState(0);
  const photo = h.photos[index] ?? h.photos[0];
  const alt = (i: number) => t.photoAlt.replace("{title}", h.title).replace("{n}", String(i + 1));
  return (
    <div>
      <div className="image-placeholder relative aspect-[4/3] overflow-hidden rounded-[20px] border border-border sm:aspect-[16/10]">
        {photo ? (
          <img src={photo} alt={alt(index)} className="h-full w-full object-cover" />
        ) : (
          <span className="flex h-full w-full items-center justify-center bg-secondary text-primary">
            <BedDouble className="h-14 w-14" aria-hidden />
          </span>
        )}
      </div>
      {h.photos.length > 1 ? (
        <ul className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {h.photos.map((p, i) => (
            <li key={p} className="shrink-0">
              <button
                type="button"
                aria-label={alt(i)}
                aria-pressed={i === index}
                onClick={() => setIndex(i)}
                className={cn(
                  "block h-16 w-20 overflow-hidden rounded-[10px] border-2 transition-colors duration-150",
                  i === index ? "border-primary" : "border-transparent hover:border-border",
                )}
              >
                <img src={p} alt="" loading="lazy" className="h-full w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Amenities({ items, className }: { items: HotelPage["amenities"]; className?: string }) {
  const t = useT().hotels.amenities;
  return (
    <ul className={cn("flex flex-wrap gap-x-5 gap-y-2 text-foreground", className)}>
      {items.map((a) => (
        <li key={a} className="flex items-center gap-2">
          <Check className="h-4 w-4 shrink-0 text-success" aria-hidden />
          {t[a]}
        </li>
      ))}
    </ul>
  );
}

/** A place: the price of a night, the meals, how many are left on the dates. */
function UnitCard({
  unit: u,
  dated,
  guests,
  problem,
  chosen,
  onChoose,
}: {
  unit: HotelPageUnit;
  dated: boolean;
  guests: number;
  problem: StayProblem | null;
  chosen: boolean;
  onChoose?: (() => void) | undefined;
}) {
  const lang = useLang();
  const dict = useT().hotels;
  const t = dict.page;
  const left = t.left.replace("{n}", String(placesLeft(u)));
  const state = {
    short: t.tooShort.replace("{nights}", count(lang, u.min_nights, UNITS.night)),
    season: t.closedDates,
    busy: t.busy,
    few: `${left}, ${t.tooFew.replace("{guests}", count(lang, guests, UNITS.person))}`,
  };
  return (
    <article
      data-testid="hotel-unit"
      className={cn(
        "rounded-[16px] border bg-card p-4 sm:p-5",
        chosen && onChoose ? "border-primary" : "border-border",
      )}
    >
      <div className="flex flex-col gap-4 sm:flex-row">
        {u.photos.length ? <UnitPhotos photos={u.photos} title={u.title} /> : null}
        <div className="min-w-0 flex-1">
          <h3 className="text-[17px] font-semibold text-foreground [overflow-wrap:anywhere]">
            {u.title}
          </h3>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-muted-foreground">
            <span>{dict.unitKinds[u.kind]}</span>
            <span className="inline-flex items-center gap-1">
              <Users className="h-4 w-4" aria-hidden />
              {t.upTo.replace("{n}", String(u.max_guests))}
            </span>
            <span>{dict.meals[u.meals]}</span>
            {u.min_nights > 1 ? (
              <span>{t.minNights.replace("{nights}", count(lang, u.min_nights, UNITS.night))}</span>
            ) : null}
          </p>
          <p className="mt-2 text-[17px] font-bold text-foreground">
            {(u.price_basis === "person" ? t.perPerson : t.perNight).replace(
              "{price}",
              formatNumberIn(lang, u.price),
            )}
            <ApproxPrice som={u.price} className="ml-1.5 text-[13px] font-normal" />
          </p>
          {u.description ? (
            <p
              dir="auto"
              className="mt-2 whitespace-pre-line text-[15px] text-foreground [overflow-wrap:anywhere]"
            >
              {u.description}
            </p>
          ) : null}
          {u.amenities.length ? (
            <Amenities items={u.amenities} className="mt-3 text-[14px]" />
          ) : null}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {onChoose ? (
              <button
                type="button"
                aria-pressed={chosen}
                disabled={!!problem}
                onClick={onChoose}
                className={secondaryButtonClass}
              >
                {chosen ? t.chosen : t.choose}
              </button>
            ) : null}
            {dated ? (
              <span className={cn("text-[14px]", problem ? "text-destructive" : "text-success")}>
                {problem ? state[problem] : left}
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </article>
  );
}

/** A place's first photo; a tap opens all of them over the screen. */
function UnitPhotos({ photos, title }: { photos: string[]; title: string }) {
  const t = useT().gallery;
  const [index, setIndex] = useState<number | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={opener}
        type="button"
        aria-label={photos.length > 1 ? t.showAll : t.photo.replace("{n}", "1")}
        onClick={() => setIndex(0)}
        className="relative h-40 w-full shrink-0 overflow-hidden rounded-[12px] sm:h-28 sm:w-36"
      >
        <img
          src={photos[0]}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover transition-opacity duration-150 hover:opacity-90"
        />
        {photos.length > 1 ? (
          <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-foreground/70 px-2 py-0.5 text-[12px] font-semibold text-card">
            <Images className="h-3.5 w-3.5" aria-hidden />
            {photos.length}
          </span>
        ) : null}
      </button>
      <Lightbox
        photos={photos}
        title={title}
        index={index}
        onIndex={setIndex}
        returnFocus={opener}
      />
    </>
  );
}

function Review({ review: r }: { review: HotelPageReview }) {
  const lang = useLang();
  const { user } = useAuth();
  const t = useT().hotels.page;
  return (
    <article className="rounded-[16px] border border-border bg-card p-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-3">
          <Stars value={r.rating} />
          <span className="text-[15px] font-semibold text-foreground">{r.author}</span>
        </span>
        <span className="flex items-center gap-2">
          <time dateTime={r.created_at} className="text-[14px] text-muted-foreground">
            {formatDateIn(lang, r.created_at)}
          </time>
          {user ? <HotelReviewReport reviewId={r.id} /> : null}
        </span>
      </header>
      <p className="mt-2 text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
        {r.unit_title} · {count(lang, r.nights, UNITS.night)}
      </p>
      {r.text ? (
        <p
          dir="auto"
          className="mt-3 whitespace-pre-line text-[15px] text-foreground [overflow-wrap:anywhere]"
        >
          {r.text}
        </p>
      ) : null}
      {r.reply ? (
        <div className="mt-4 rounded-[12px] bg-secondary px-4 py-3">
          <p className="text-[13px] font-semibold text-primary">{t.reply}</p>
          <p
            dir="auto"
            className="mt-1 whitespace-pre-line text-[15px] text-foreground [overflow-wrap:anywhere]"
          >
            {r.reply}
          </p>
        </div>
      ) : null}
    </article>
  );
}
