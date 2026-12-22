import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Baby,
  CalendarDays,
  Check,
  EyeOff,
  Home,
  Info,
  MapPin,
  Mountain,
  PawPrint,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ApproxPrice } from "@/components/ApproxPrice";
import { HomeBadges, HomeRating } from "@/components/homes/HomeCard";
import { HomeRequestForm } from "@/components/homes/HomeRequestForm";
import { HomeReviews } from "@/components/homes/HomeReviews";
import { Bone } from "@/components/Skeletons";
import { count, formatNumberIn, routeTo, UNITS, useLang, useT } from "@/i18n";
import { useNomadHome, type NomadHome } from "@/lib/nomadHomes";
import { keepWords } from "@/lib/typography";
import { cn } from "@/lib/utils";

/**
 * A home's page (docs/nomad-homes.md, «Гостям»): the photos, what it is and
 * where, the facts, the amenities, the rules, the months it takes guests, the
 * host and the reviews; the request form beside (on a phone — below the facts,
 * with a bar that leads to it). No address: the guest gets it once accepted.
 */
export function NomadHomePage({ slug, initial }: { slug: string; initial: NomadHome | undefined }) {
  const lang = useLang();
  const d = useT();
  const t = d.homes;
  const query = useNomadHome(lang, slug, initial);
  const home = query.data ?? initial;
  if (!home) return <NomadHomeSkeleton />;
  const n = (v: number) => formatNumberIn(lang, v);
  const where = [home.place, home.location?.name, home.region]
    .filter((x, i, all): x is string => !!x && all.indexOf(x) === i)
    .join(", ");
  const months = d.tourPage.weather.monthsLong;
  const allYear = home.season_months.length >= 12;

  return (
    <div className="container-page section-y" data-testid="home-page">
      <Link
        to={routeTo(lang, "/nomad-homes")}
        className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-primary hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        {t.page.back}
      </Link>

      {home.preview ? (
        <p
          data-testid="home-preview"
          className="mt-4 flex items-center gap-2 rounded-[12px] border border-warning/30 bg-warning/10 px-4 py-3 text-[15px] text-foreground"
        >
          <EyeOff className="h-4 w-4 shrink-0 text-warning" />
          <span>
            {home.status ? <b className="font-semibold">{t.page.status[home.status]}. </b> : null}
            {t.page.preview}
          </span>
        </p>
      ) : null}
      {home.is_sample ? (
        <p
          data-testid="home-sample-note"
          className="mt-4 flex items-start gap-2 rounded-[12px] border border-border bg-secondary px-4 py-3 text-[15px] text-foreground"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
          {t.sampleNote}
        </p>
      ) : null}

      {/* A phone: the photos and the facts, the form, then the texts. From 1024 px
          the form is a column of its own that stays on screen. */}
      <div className="mt-5 grid gap-8 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-x-10">
        <div className="min-w-0 lg:col-start-1">
          <Gallery home={home} />

          <div className="mt-6">
            <HomeBadges home={home} />
            <h1 className="h1-display mt-3 text-foreground" data-testid="home-title">
              {keepWords(home.title)}
            </h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] text-muted-foreground">
              {where ? (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-4 w-4 shrink-0" aria-hidden />
                  {where}
                </span>
              ) : null}
              <HomeRating rating={home.rating_avg} reviews={home.rating_count} />
            </p>
          </div>

          <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="home-facts">
            <Fact
              label={t.page.facts.guests}
              value={t.upTo.replace("{guests}", count(lang, home.max_guests, UNITS.guestUpTo))}
            />
            <Fact label={t.page.facts.rooms} value={n(home.rooms)} />
            <Fact
              label={t.page.facts.checkIn}
              value={t.page.checkInFrom.replace("{time}", home.check_in_time)}
            />
            <Fact
              label={t.page.facts.checkOut}
              value={t.page.checkOutUntil.replace("{time}", home.check_out_time)}
            />
          </dl>
          {home.min_nights > 1 ? (
            <p className="mt-3 text-[15px] text-muted-foreground">
              {t.page.facts.minNights}: {count(lang, home.min_nights, UNITS.night)}
            </p>
          ) : null}
        </div>

        <aside className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <div
            id="home-request"
            className="scroll-mt-28 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] sm:p-6 lg:sticky lg:top-28"
          >
            <p className="text-[24px] font-bold text-foreground" data-testid="home-price">
              {n(home.price_night)} {d.seo.som}
              <span className="ml-1.5 text-[15px] font-normal text-muted-foreground">
                {t.request.perNight}
              </span>
              <ApproxPrice som={home.price_night} className="ml-2 text-[14px] font-normal" />
            </p>
            <h2 className="mt-3 text-[18px] font-bold text-foreground">{t.request.title}</h2>
            <p className="mb-4 mt-1 text-[14px] text-muted-foreground">{t.request.lead}</p>
            <HomeRequestForm key={home.id} home={home} />
          </div>
        </aside>

        <div className="min-w-0 space-y-9 lg:col-start-1">
          {home.description ? (
            <section>
              <h2 className="text-[20px] font-bold text-foreground">{t.page.about}</h2>
              <p className="mt-3 max-w-2xl whitespace-pre-line text-[16px] leading-relaxed text-foreground">
                {home.description}
              </p>
            </section>
          ) : null}

          {home.amenities.length ? (
            <section>
              <h2 className="text-[20px] font-bold text-foreground">{t.page.amenities}</h2>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2" data-testid="home-amenities">
                {home.amenities.map((a) => (
                  <li key={a} className="flex items-center gap-2 text-[16px] text-foreground">
                    <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                    {t.amenities[a]}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section>
            <h2 className="text-[20px] font-bold text-foreground">{t.page.rules}</h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              <Pill icon={Baby} on={home.kids_ok}>
                {home.kids_ok ? t.page.kidsOk : t.page.kidsNo}
              </Pill>
              <Pill icon={PawPrint} on={home.pets_ok}>
                {home.pets_ok ? t.page.petsOk : t.page.petsNo}
              </Pill>
            </ul>
            {home.rules ? (
              <p className="mt-3 max-w-2xl whitespace-pre-line text-[16px] leading-relaxed text-foreground">
                {home.rules}
              </p>
            ) : null}
          </section>

          <section>
            <h2 className="text-[20px] font-bold text-foreground">{t.page.season}</h2>
            <p
              className="mt-3 flex items-start gap-2 text-[16px] text-foreground"
              data-testid="home-season"
            >
              <CalendarDays className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
              {allYear
                ? t.page.allYear
                : [...home.season_months]
                    .sort((a, b) => a - b)
                    .map((m) => months[m - 1])
                    .join(", ")}
            </p>
          </section>

          <section>
            <h2 className="text-[20px] font-bold text-foreground">{t.page.where}</h2>
            {where ? (
              <p className="mt-3 flex items-start gap-2 text-[16px] text-foreground">
                <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                {where}
              </p>
            ) : null}
            {home.location?.altitude ? (
              <p className="mt-2 flex items-start gap-2 text-[15px] text-muted-foreground">
                <Mountain className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
                {t.page.altitude.replace("{m}", n(home.location.altitude))}
              </p>
            ) : null}
            {home.location?.lat != null && home.location.lng != null ? (
              <a
                href={`https://www.openstreetmap.org/?mlat=${home.location.lat}&mlon=${home.location.lng}#map=11/${home.location.lat}/${home.location.lng}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-block text-[15px] font-semibold text-primary hover:underline"
              >
                {t.page.map}
              </a>
            ) : null}
            <p className="mt-3 max-w-2xl text-[15px] text-muted-foreground">{t.page.addressNote}</p>
          </section>

          <section>
            <h2 className="text-[20px] font-bold text-foreground">{t.page.host}</h2>
            <div className="mt-3 flex items-center gap-3 rounded-[16px] border border-border bg-card p-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-secondary text-primary">
                {home.host.logo_url ? (
                  <img src={home.host.logo_url} alt="" className="h-full w-full object-cover" />
                ) : (
                  <Home className="h-6 w-6" aria-hidden />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p
                  className="truncate text-[16px] font-semibold text-foreground"
                  data-testid="home-host"
                >
                  {home.host.name}
                </p>
                <Link
                  to={routeTo(lang, "/organizers/$slug")}
                  params={{ slug: home.host.slug }}
                  className="text-[14px] font-semibold text-primary hover:underline"
                >
                  {t.page.hostTours}
                </Link>
              </div>
            </div>
          </section>

          <HomeReviews home={home} />
        </div>
      </div>

      {home.is_sample || home.own || home.preview ? null : <RequestBar home={home} />}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[16px] border border-border bg-card p-3.5">
      <dt className="text-[13px] font-semibold text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-[16px] font-bold text-foreground">{value}</dd>
    </div>
  );
}

function Pill({ icon: Icon, on, children }: { icon: typeof Baby; on: boolean; children: string }) {
  return (
    <li
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-medium",
        on
          ? "border-primary/30 bg-secondary text-foreground"
          : "border-border bg-card text-muted-foreground",
      )}
    >
      <Icon className="h-4 w-4" aria-hidden />
      {children}
    </li>
  );
}

function Gallery({ home }: { home: NomadHome }) {
  const t = useT().homes.page;
  const [index, setIndex] = useState(0);
  const photos = home.photos;
  const photo = photos[index] ?? photos[0];
  const label = (i: number) =>
    t.photo.replace("{n}", String(i + 1)).replace("{total}", String(photos.length));
  return (
    <div>
      <div className="image-placeholder relative aspect-[4/3] overflow-hidden rounded-[20px] border border-border">
        {photo ? (
          <img
            src={photo}
            alt={`${home.title}. ${label(index)}`}
            className="h-full w-full object-cover"
            data-testid="home-photo"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center bg-secondary text-primary">
            <Home className="h-14 w-14" aria-hidden />
          </span>
        )}
      </div>
      {photos.length > 1 ? (
        <ul className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {photos.map((p, i) => (
            <li key={p} className="shrink-0">
              <button
                type="button"
                aria-label={t.showPhoto.replace("{n}", String(i + 1))}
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

/**
 * Phones: the price and «Выбрать даты» stay at hand while the form is off
 * screen; the button scrolls to it.
 */
function RequestBar({ home }: { home: NomadHome }) {
  const lang = useLang();
  const t = useT().homes;
  const [mounted, setMounted] = useState(false);
  const [formInView, setFormInView] = useState(true);
  const observed = useRef(false);
  useEffect(() => {
    setMounted(true);
    const el = document.getElementById("home-request");
    if (!el || typeof IntersectionObserver === "undefined" || observed.current) return;
    observed.current = true;
    const observer = new IntersectionObserver(([entry]) => setFormInView(!!entry?.isIntersecting));
    observer.observe(el);
    return () => {
      observed.current = false;
      observer.disconnect();
    };
  }, [home.id]);
  if (!mounted || formInView) return null;
  return createPortal(
    <div
      data-testid="home-request-bar"
      className="app-floating fixed z-30 flex items-center gap-3 rounded-[16px] border border-border bg-card py-2.5 pl-4 pr-2.5 shadow-[var(--shadow-card-hover)] lg:hidden"
      style={{ bottom: "max(var(--tabbar-offset), calc(12px + var(--safe-bottom)))" }}
    >
      <p className="min-w-0 flex-1 truncate text-[16px] font-bold text-foreground">
        {t.perNight.replace("{price}", formatNumberIn(lang, home.price_night))}
      </p>
      <button
        type="button"
        onClick={() =>
          document
            .getElementById("home-request")
            ?.scrollIntoView({ behavior: "smooth", block: "start" })
        }
        className="press inline-flex min-h-11 shrink-0 items-center justify-center rounded-[12px] bg-primary px-4 py-2 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90"
      >
        {t.request.cta}
      </button>
    </div>,
    document.body,
  );
}

export function NomadHomeSkeleton() {
  return (
    <div className="container-page section-y" aria-hidden>
      <Bone className="h-5 w-28" />
      <div className="mt-5 grid gap-8 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-x-10">
        <div className="min-w-0">
          <Bone className="aspect-[4/3] w-full rounded-[20px]" />
          <Bone className="mt-6 h-9 w-3/4" />
          <Bone className="mt-3 h-5 w-1/2" />
        </div>
        <Bone className="h-[420px] w-full rounded-[16px]" />
      </div>
    </div>
  );
}
